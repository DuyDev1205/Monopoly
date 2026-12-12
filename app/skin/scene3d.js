// Bộ vẽ 3D bản app (Three.js r170) — phong cách WLOP (GhostBlade painterly PBR · rim light hoàng kim · ánh sáng kịch tính):
// ACES Filmic tone mapping + môi trường phản chiếu IBL + 3-point + rim backlight + mặt hồ gương soi bóng sàn đấu.
import { THREE, ctx, W, TH, tp, setMaxAni, loadFonts, createWlopEnv, wlopUniforms } from './d3/core.js';
import { createPainterlyPass } from './d3/painterly.js';
import { THEMES, themeOf } from './d3/themes.js';
import { buildBackdrop, setBackdropTheme, updateBackdrop, warmBackdropTextures, setBackdropQuality } from './d3/backdrop.js';
import * as B from './d3/board.js';
import * as P from './d3/pieces.js';

export function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

let renderer, scene, camera, clock, raycaster, host, painterly;
let hemi, key, rim, fill;
let stageEl = null, mode = 'home';
let appliedTheme = null;
let lastSizeW = 0, lastSizeH = 0, lastPR = 0;
let shadersCompiled = false;
let shaderCompileInFlight = false;
let shaderCompileStartAt = 0;
const shaderThemeWarmed = new Set();
let pendingFirstGameFrame = false;
let pendingStartT0 = 0;
let bgPausedUntil = 0;
let prewarmActive = false;
let prewarmDirty = false;
let bgTrickleStarted = false;
const envCache = new Map();

function ensurePerf() {
  if (typeof window === 'undefined') return null;
  const dbg = (window.__tdDebug = window.__tdDebug || {});
  if (!dbg.perf) {
    dbg.perf = {
      prewarmed: false,
      shadersCompiled: false,
      initMs: 0,
      boardBuildMs: 0,
      tileDraws: 0,
      tileSkips: 0,
      courtBuildMs: 0,
      standeeLoadMs: 0,
      standeeLoadedCount: 0,
      standeePrewarmedIds: [],
      houseGlbsLoaded: 0,
      lastStartClickAt: 0,
      lastStartClickHandlerMs: 0,
      lastStartMs: 0,
      startCount: 0,
      activeTheme: 'midnight',
      activeMap: 'vn',
    };
  }
  return dbg.perf;
}

const nextFrame = () => new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)));
const idleSlice = (delayMs = 0) => new Promise((resolve) => {
  const kick = () => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => resolve(), { timeout: 120 });
    } else {
      setTimeout(resolve, 0);
    }
  };
  if (delayMs > 0) setTimeout(kick, delayMs);
  else kick();
});
const rimWorldDir = new THREE.Vector3(-0.45, 0.55, -0.72).normalize();
const _tmpDir = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();
const _camDirVec = new THREE.Vector3();
const _tmpSize = new THREE.Vector2();
const _pickNdc = new THREE.Vector2();
const _projVec = new THREE.Vector3();
const _centerVec = new THREE.Vector3(0, 0.4, 0);
let _tileBodies = [];
const DEFAULT_FOV = 33;
const INSPECT_D = 2.48;

// Bộ điều phối chất lượng động & chống tụt FPS (Auto-FPS Governor + nhận diện Mobile tự tối ưu pin/GPU)
const IS_MOBILE = typeof window !== 'undefined' && (
  window.matchMedia?.('(pointer: coarse)')?.matches ||
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
);
const GFX_MODES = ['auto', 'high', 'balanced', 'smooth'];
const GFX_TIER_MAP = { high: 2, balanced: 1, smooth: 0 };
let gfxMode = (() => {
  try {
    const v = localStorage.getItem('ctp_gfx_mode');
    return GFX_MODES.includes(v) ? v : 'auto';
  } catch { return 'auto'; }
})();
let perfTier = gfxMode === 'auto' ? (IS_MOBILE ? 1 : 2) : GFX_TIER_MAP[gfxMode];
let lastLoopNow = 0;
let ewmaFrameMs = 16.67;
let slowStreak = 0;
let fastStreak = 0;
let gameEnteredAt = 0;
let shadowFrame = 0;

function applyPerfTier(tier, { refit = true } = {}) {
  const next = Math.max(0, Math.min(2, tier | 0));
  perfTier = next;
  ctx.perfTier = next;
  painterly?.setQuality?.(next);
  setBackdropQuality(next);
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('gfx-smooth', next === 0);
  }
  const pf = ensurePerf();
  if (pf) {
    pf.tier = next;
    pf.gfxMode = gfxMode;
  }
  if (refit && renderer) fitCamera();
}

export function setGraphicsMode(m) {
  const k = GFX_MODES.includes(m) ? m : 'auto';
  gfxMode = k;
  try { localStorage.setItem('ctp_gfx_mode', k); } catch {}
  slowStreak = 0;
  fastStreak = 0;
  applyPerfTier(k === 'auto' ? (IS_MOBILE ? 1 : 2) : GFX_TIER_MAP[k]);
  return gfxMode;
}
export const getGraphicsMode = () => gfxMode;
export const getPerfStats = () => ({
  fps: Math.round(1000 / Math.max(4, ewmaFrameMs)),
  frameMs: +ewmaFrameMs.toFixed(1),
  tier: perfTier,
  gfxMode,
});

// 3D Camera Trauma Shake + Cutscene Focus Director
const shakeState = { trauma: 0, startAt: 0, dur: 0 };
const cutsceneCam = { active: false, pid: -1, azOff: 0, el: 0.28, dist: 3.35, t0: 0 };

export function shakeCamera(intensity = 0.25, durMs = 420) {
  shakeState.trauma = Math.min(1.0, Math.max(shakeState.trauma, intensity));
  shakeState.startAt = performance.now();
  shakeState.dur = Math.max(120, durMs);
}
export function setMood(mood) {
  if (!painterly) return;
  if (!mood) painterly.resetMood?.();
  else painterly.setMood?.(mood);
}
export function focusCutscene(pid, { dist = 3.3, el = 0.27 } = {}) {
  if (inspectId >= 0) exitInspect();
  cutsceneCam.active = true;
  ctx.cutsceneActive = true;
  cutsceneCam.pid = pid;
  cutsceneCam.dist = dist;
  cutsceneCam.el = el;
  cutsceneCam.t0 = performance.now();
  const tk = P.tokens?.[pid];
  const wy = tk?.model?.wrap?.rotation?.y ?? (HERO.az + orbit.az);
  cutsceneCam.azOff = wy - HERO.az - 0.16;
  painterly?.setCutsceneFast?.(true);
  setMood({ desat: 0.62, crimson: 0.45, vignetteBoost: 0.42, exposureBoost: -0.06 });
}
export function releaseCutscene() {
  cutsceneCam.active = false;
  ctx.cutsceneActive = false;
  cutsceneCam.pid = -1;
  painterly?.setCutsceneFast?.(false);
  if (renderer) renderer.shadowMap.needsUpdate = true;
  setMood(null);
}

function computePixelRatio(w = innerWidth, h = innerHeight) {
  const dpr = window.devicePixelRatio || 1;
  const isSmall = IS_MOBILE || Math.min(w || 0, h || 0) <= 720;
  // Ngân sách điểm ảnh thông minh:
  // - Trên mobile (CSS px nhỏ ~390x844 nhưng màn hình Retina 2x–3x), giữ DPR Retina 2x–2.5x để mặt sân & chữ ô đất siêu sắc nét mà tổng số pixel vẫn nhẹ hơn 1080p desktop!
  // - Trên desktop màn lớn, giữ nguyên ngân sách 1x–1.5x để tối ưu GPU tích hợp 60 FPS.
  let desired, maxPixels;
  if (isSmall) {
    if (perfTier >= 2) {
      desired = Math.min(2.6, Math.max(1.5, dpr));
      maxPixels = 2200 * 1200;
    } else if (perfTier === 1) {
      desired = Math.min(2.25, Math.max(1.5, dpr));
      maxPixels = 1850 * 1000;
    } else {
      desired = Math.min(1.8, Math.max(1.25, dpr));
      maxPixels = 1360 * 768;
    }
  } else if (perfTier >= 2) {
    desired = Math.min(1.5, Math.max(1, dpr));
    maxPixels = 2560 * 1440;
  } else if (perfTier === 1) {
    desired = Math.min(1.2, Math.max(1, dpr));
    maxPixels = 1920 * 1080;
  } else {
    desired = 1.0;
    maxPixels = 1600 * 900;
  }
  const px = Math.max(1, (w || 1) * (h || 1));
  return Math.max(1, Math.min(desired, Math.sqrt(maxPixels / px)));
}

// ======================= khởi tạo =======================
export async function init({ stage } = {}) {
  const tInit0 = performance.now();
  const pf = ensurePerf();
  // Khởi động ngay Web Worker giải mã & premultiply 4 nhân vật ngoài luồng chính song song với tạo WebGL & tải font!
  P.kickstartActiveHeroes();
  stageEl = stage;
  host = document.createElement('canvas');
  host.id = 'gl';
  document.body.prepend(host);
  renderer = new THREE.WebGLRenderer({ canvas: host, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(computePixelRatio(innerWidth, innerHeight));
  setMaxAni(Math.min(16, renderer.capabilities.getMaxAnisotropy() || 4));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.setClearColor(0x000000, 0);
  painterly = createPainterlyPass(renderer, { isMobile: IS_MOBILE });
  applyPerfTier(perfTier, { refit: false });

  scene = new THREE.Scene();
  scene.environmentIntensity = 0.85;
  camera = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, 0.1, 400);
  camera.layers.enable(B.FX_LAYER);
  clock = new THREE.Clock();
  raycaster = new THREE.Raycaster();
  ctx.mode = mode;
  Object.assign(ctx, { renderer, scene, camera, project });

  // Ánh sáng WLOP: 1 đèn nắng chính ấm chếch trên-trái, 1 đèn rim backlight ngược sáng tạo viền hào quang,
  // 1 hemisphere twilight, và 1 fill nhẹ giữ chi tiết vùng tối.
  hemi = new THREE.HemisphereLight('#aebeff', '#141028', 1.15); scene.add(hemi);
  key = new THREE.DirectionalLight('#ffdfaf', 2.05);
  key.position.set(-7.5, 13.5, 8.0); key.castShadow = true;
  const shSize = IS_MOBILE ? 1024 : 1536;
  key.shadow.mapSize.set(shSize, shSize);
  Object.assign(key.shadow.camera, { left: -8.2, right: 8.2, top: 8.2, bottom: -8.2, near: 2.5, far: 36 });
  key.shadow.bias = -0.00028; key.shadow.normalBias = 0.016; key.shadow.radius = 2.6;
  scene.add(key, key.target);

  rim = new THREE.DirectionalLight('#ffd685', 2.65);
  rim.position.set(8.0, 9.5, -11.0);
  scene.add(rim);

  fill = new THREE.DirectionalLight('#6f66d9', 0.58);
  fill.position.set(10, 5, 7);
  scene.add(fill);

  const g = (name, parent = scene) => { const o = new THREE.Group(); o.name = name; parent.add(o); return o; };
  ctx.groups.board = g('board');
  ctx.groups.tiles = g('tiles', ctx.groups.board);
  ctx.groups.bld = g('bld', ctx.groups.board);
  ctx.groups.tokens = g('tokens', ctx.groups.board);
  ctx.groups.fx = g('fx', ctx.groups.board);

  buildBackdrop(scene);
  await loadFonts();
  const initTheme = (typeof document !== 'undefined' && document.documentElement?.dataset?.td) || ctx.theme || 'midnight';
  setTheme(initTheme);
  P.buildDice();
  P.buildMarker();
  bindOrbit();
  let resizeRaf = 0;
  const onViewportResize = () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; fitCamera(); });
  };
  addEventListener('resize', onViewportResize, { passive: true });
  addEventListener('orientationchange', onViewportResize, { passive: true });
  fitCamera();
  syncHidden();
  renderer.setAnimationLoop(loop);
  document.body.classList.add('gl');
  if (IS_MOBILE) document.body.classList.add('is-mobile');
  if (pf) pf.initMs = +(performance.now() - tInit0).toFixed(2);
  schedulePrewarm();
  return true;
}

// ======================= làm ấm GPU / shader / standee không chặn luồng chính =======================
function startCompileShadersAsync() {
  if (!renderer || !scene || !camera || shaderCompileInFlight) return Promise.resolve();
  shaderCompileInFlight = true;
  shaderCompileStartAt = performance.now();

  // Gắn 1 standee nhỏ ẩn để trình biên dịch WebGL làm ấm luôn shader STANDEE_VERT/STANDEE_FRAG (giữ sống trong cache!)
  const warmHolder = P.getWarmupStandee();
  if (warmHolder?.mesh && !warmHolder.mesh.parent && ctx.groups.tokens) {
    warmHolder.mesh.visible = true;
    ctx.groups.tokens.add(warmHolder.mesh);
  } else if (warmHolder?.mesh) {
    warmHolder.mesh.visible = true;
  }

  // Đồng bộ kích thước RenderTarget trước để tránh cấp phát VRAM khi bấm Bắt đầu
  const db = renderer.getDrawingBufferSize(_tmpSize);
  painterly?.resize?.(db.x, db.y);

  // Biên dịch song song trên luồng nền GPU (KHR_parallel_shader_compile) với đúng toneMapping & Linear RT của painterly!
  let warmRT = null;
  const prevTM = renderer.toneMapping;
  const prevRT = renderer.getRenderTarget();
  let compilePromise;
  try {
    if (painterly?.enabled) {
      warmRT = new THREE.WebGLRenderTarget(2, 2, {
        type: painterly.state?.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
        format: THREE.RGBAFormat,
        depthBuffer: false,
        stencilBuffer: false,
      });
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setRenderTarget(warmRT);
    }
    if (typeof renderer.compileAsync === 'function') {
      compilePromise = renderer.compileAsync(scene, camera);
    } else {
      renderer.compile(scene, camera);
      compilePromise = Promise.resolve();
    }
  } catch {
    compilePromise = Promise.resolve();
  } finally {
    renderer.setRenderTarget(prevRT);
    renderer.toneMapping = prevTM;
  }

  return Promise.resolve(compilePromise).catch(() => {}).finally(() => {
    warmRT?.dispose();
    shaderCompileInFlight = false;
    shadersCompiled = true;
    shaderThemeWarmed.add(appliedTheme || ctx.theme || 'midnight');
    const pf = ensurePerf();
    if (pf) pf.shadersCompiled = true;
  });
}

async function runPrewarmPipeline() {
  if (prewarmActive || !renderer || !scene || !camera) return;
  prewarmActive = true;
  const yieldTick = () => (mode === 'game' ? nextFrame() : new Promise((r) => setTimeout(r, 0)));
  try {
    do {
      prewarmDirty = false;
      // 1) Nhường 1 nhịp ngắn để Trang chủ sơn xong frame đầu
      await yieldTick();

      // 2) Bắt đầu SONG SONG cả 3 luồng:
      //    (a) ANGLE GPU compiler thread: compileAsync ngay cho toàn bộ shader nền + bàn cờ + standee!
      //    (b) Web Worker thread: giải mã & premultiply 4 nhân vật đang chọn ngoài luồng chính (0ms chặn UI)!
      //    (c) Luồng chính: vẽ 32 ô đất theo từng lô nhẹ <=12ms + 6 mặt xúc xắc (không gọi initTexture tranh GPU)!
      const curTheme = appliedTheme || ctx.theme || 'midnight';
      const earlyCompile = (!shadersCompiled || !shaderThemeWarmed.has(curTheme))
        ? startCompileShadersAsync()
        : Promise.resolve();

      const activeHeroes = P.getActiveHeroIds();
      const heroPromises = activeHeroes.map((id) =>
        P.isStandeeReady(id) ? Promise.resolve(null) : P.prewarmHeroStandee(id, { priority: false, uploadGpu: false })
      );

      while (B.hasPendingTiles()) {
        const isGame = mode === 'game';
        B.paintNextTileBatch(isGame ? 8 : 6, isGame ? 14 : 12, { uploadGpu: false });
        await yieldTick();
      }

      while (!P.isDiceSkinReady()) {
        P.prewarmDiceFace(undefined, { uploadGpu: false, count: 2 });
        await yieldTick();
      }

      // Làm ấm texture phụ (hào quang đế, cổng lễ hội)
      P.prewarmPieceTextures();
      await yieldTick();
      B.prewarmGateAssets();
      await yieldTick();

      // Đợi Worker hoàn tất 4 nhân vật (chạy song song từ lúc init -> thường đã sẵn sàng 0ms!)
      await Promise.all(heroPromises);

      // Chờ lượt compileAsync đầu xong, rồi biên dịch bổ sung bất kỳ vật liệu GLB môi trường nào vừa tải kịp
      await earlyCompile;
      await startCompileShadersAsync();
      await yieldTick();

      // Đẩy 4 texture nhân vật lên GPU nhẹ nhàng từng cái sau khi compiler rảnh
      for (let i = 0; i < activeHeroes.length; i++) {
        await P.prewarmHeroStandee(activeHeroes[i], { priority: false, uploadGpu: true });
        await yieldTick();
      }
      warmBackdropTextures(renderer);

      if (mode === 'home' && !paused && renderer && scene && camera) {
        // 1 lượt vẽ âm thầm khi canvas #gl đang visibility:hidden -> làm ấm ShadowMap 2048 + Reflector + 3 shader Painterly!
        // Vì NUM_POINT_LIGHTS cố định = 4, 100% shader PBR trúng cache (không biên dịch lại!) -> chỉ mất ~10-20ms!
        const savedPos = camera.position.clone();
        const savedQuat = camera.quaternion.clone();
        camera.position.copy(camDir(HERO.az, HERO.el)).multiplyScalar(baseD);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        updateBackdrop(0, 0.016, backdropView());
        B.updateBoard(0, 0.016, performance.now());
        render();
        camera.position.copy(savedPos);
        camera.quaternion.copy(savedQuat);
        camera.updateMatrixWorld();
      }
      const warmHolder = P.getWarmupStandee();
      if (warmHolder?.mesh) warmHolder.mesh.visible = false;

      const pf = ensurePerf();
      if (pf) pf.prewarmed = true;
    } while (prewarmDirty);

    // Nền nhàn rỗi mức ưu tiên thấp: 4 nhân vật còn lại -> 13 nhà GLB (tạm dừng ngay khi người chơi bấm Bắt đầu!)
    if (!bgTrickleStarted) {
      bgTrickleStarted = true;
      runLowPriorityTrickle();
    }
  } finally {
    prewarmActive = false;
    if (prewarmDirty) schedulePrewarm();
  }
}

async function runLowPriorityTrickle() {
  const waitUntilQuiet = async (delayMs) => {
    await idleSlice(delayMs);
    while (performance.now() < bgPausedUntil || paused) {
      const wait = Math.max(250, bgPausedUntil - performance.now());
      await new Promise((r) => setTimeout(r, Math.min(wait, 1000)));
    }
  };

  // Nạp nốt 4 nhân vật dự bị (cho bảng chọn nhân vật hoặc khi đổi bản đồ)
  const allHeroes = P.getPreferredHeroIds();
  for (let i = 0; i < allHeroes.length; i++) {
    const id = allHeroes[i];
    if (P.isStandeeReady(id)) continue;
    await waitUntilQuiet(180);
    if (P.isStandeeReady(id)) continue;
    await P.prewarmHeroStandee(id, { priority: false, uploadGpu: true });
  }
  P.releaseStandeeScratch();

  // Chờ ổn định (~4s) rồi mới tải nhỏ giọt 13 công trình nhà GLB ở hậu trường (lượt 1 có 0 nhà -> không bao giờ cản khởi động!)
  await waitUntilQuiet(4000);
  const houses = P.getHouseGlbNames();
  for (let i = 0; i < houses.length; i++) {
    await waitUntilQuiet(320);
    await P.prewarmHouseGlbByName(houses[i]);
  }
}

function schedulePrewarm() {
  if (!renderer || !scene || !camera) return;
  if (prewarmActive) {
    prewarmDirty = true;
    return;
  }
  setTimeout(() => runPrewarmPipeline(), 0);
}

export function prewarmSetup() {
  if (!renderer) return;
  prewarmDirty = true;
  schedulePrewarm();
}

export function beginGameTransition(heroIds) {
  const now = performance.now();
  bgPausedUntil = now + 3500;
  const pf = ensurePerf();
  if (pf) pf.lastStartClickAt = now;
  if (Array.isArray(heroIds) && heroIds.length) {
    P.prioritizeHeroes(heroIds);
  }
}

// ======================= theme =======================
export function setTheme(name) {
  const k = THEMES[name] ? name : 'midnight';
  if (k === appliedTheme) return;
  appliedTheme = k;
  ctx.theme = k;
  const pf = ensurePerf();
  if (pf) pf.activeTheme = k;
  const T = themeOf(k);
  hemi.color.set(T.hemi[0]); hemi.groundColor.set(T.hemi[1]); hemi.intensity = T.hemi[2];
  key.color.set(T.key[0]); key.intensity = T.key[1];
  rim.color.set(T.rim[0]); rim.intensity = T.rim[1];
  fill.color.set(T.fill[0]); fill.intensity = T.fill[1];
  wlopUniforms.uWlopRimCol.value.set(T.rimCol);
  wlopUniforms.uWlopShadowTint.value.set(T.shadowTint);
  if (!envCache.has(k)) envCache.set(k, createWlopEnv(renderer, T.envTint));
  scene.environment = envCache.get(k);
  setBackdropTheme(k, T);
  B.setBoardTheme(T);
  P.setPiecesTheme?.(T);
  painterly?.setPreset?.(k === 'cosmos' ? 'cosmos' : 'luxury');
  if (renderer) renderer.shadowMap.needsUpdate = true;
  if (mode === 'home' && renderer && !shaderThemeWarmed.has(k)) {
    schedulePrewarm();
  }
}

// ======================= camera: xoay tự do 360° · zoom cận cảnh · Inspect nhân vật =======================
// Góc nhìn tabletop isometric chuẩn AAA (~38.1° pitch, FOV 33°): lấp đầy vùng trung tâm an toàn, nhân vật cao rõ & không cắt mép dưới
const HERO = { az: Math.PI / 4, el: 0.665 };
const orbit = { az: 0, el: 0, zoom: 1, inspectZoom: 1 };
const LIM = { elMin: 0.06, elMax: 1.32, zMin: 0.14, zMax: 1.45, iMin: 0.45, iMax: 2.25 };
let baseD = 21.5, inspectId = -1;
const baseOff = { x: 0, y: 0 };
const curOff = { x: 0, y: 0, appliedX: 0, appliedY: 0, w: 0, h: 0 };
let followOn = (() => { try { return JSON.parse(localStorage.getItem('ctp_follow') ?? 'true'); } catch { return true; } })();
export function setFollow(on) { followOn = !!on; try { localStorage.setItem('ctp_follow', JSON.stringify(followOn)); } catch {} }
export const getFollow = () => followOn;
export const getInspect = () => inspectId;
export function inspectPlayer(pid = -1) {
  const n = P.tokens?.length || 0;
  if (!n || pid < 0 || pid >= n || P.tokens[pid]?.out) {
    exitInspect();
    return -1;
  }
  const prev = inspectId;
  inspectId = pid;
  ctx.inspectId = pid;
  orbit.inspectZoom = 1;
  if (prev < 0) {
    // Khởi đầu hướng thẳng vào mặt trước tượng nhân vật đang đứng
    const tk = P.tokens[pid];
    const wy = tk?.model?.wrap?.rotation?.y ?? (HERO.az + orbit.az);
    orbit.az = wy - HERO.az;
    orbit.el = 0.22 - HERO.el;
  }
  P.emote(pid, 'victory');
  window.dispatchEvent(new CustomEvent('ctp-inspect', { detail: { pid, count: n } }));
  return pid;
}
export function exitInspect() {
  if (inspectId < 0) return;
  inspectId = -1;
  ctx.inspectId = -1;
  orbit.az = 0; orbit.el = 0; orbit.zoom = 1; orbit.inspectZoom = 1;
  window.dispatchEvent(new CustomEvent('ctp-inspect', { detail: { pid: -1, count: P.tokens?.length || 0 } }));
}
export function toggleInspect(pid) {
  if (inspectId >= 0 && (pid === undefined || pid === inspectId)) { exitInspect(); return -1; }
  const target = pid ?? (P.curPid >= 0 && P.curPid < (P.tokens?.length || 0) ? P.curPid : 0);
  return inspectPlayer(target);
}
export function pickToken(x, y) {
  if (!P.tokens?.length) return -1;
  _pickNdc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(_pickNdc, camera);
  let best = -1, bestD = Infinity;
  for (let idx = 0; idx < P.tokens.length; idx++) {
    const tk = P.tokens[idx];
    if (!tk || tk.out || !tk.grp.visible) continue;
    const hits = raycaster.intersectObject(tk.grp, true);
    if (hits.length && hits[0].distance < bestD) { bestD = hits[0].distance; best = idx; }
  }
  return best;
}
const camDir = (az, el) => _camDirVec.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
function applyViewOffset(ox, oy, Wv = innerWidth, Hv = innerHeight, force = false) {
  if (!force && Math.abs(ox - curOff.appliedX) < 0.08 && Math.abs(oy - curOff.appliedY) < 0.08 && Wv === curOff.w && Hv === curOff.h) return;
  curOff.appliedX = ox; curOff.appliedY = oy; curOff.w = Wv; curOff.h = Hv;
  if (Math.hypot(ox, oy) < 0.08) camera.clearViewOffset();
  else camera.setViewOffset(Wv, Hv, ox, oy, Wv, Hv);
  camera.updateProjectionMatrix();
}
function fitCamera() {
  if (!renderer) return;
  const Wv = innerWidth, Hv = innerHeight;
  const pr = computePixelRatio(Wv, Hv);
  if (Wv !== lastSizeW || Hv !== lastSizeH || pr !== lastPR) {
    lastSizeW = Wv; lastSizeH = Hv; lastPR = pr;
    renderer.setPixelRatio(pr);
    renderer.setSize(Wv, Hv, false);
    host.style.width = Wv + 'px'; host.style.height = Hv + 'px';
  }
  camera.aspect = Wv / Hv;
  const isCompact = IS_MOBILE || Math.min(Wv, Hv) <= 720;
  const isPortraitMobile = Wv <= 720 && Hv > Wv;
  HERO.el = isPortraitMobile ? 0.90 : 0.665;
  const db = renderer.getDrawingBufferSize(_tmpSize);
  painterly?.setCompact?.(isCompact);
  painterly?.resize?.(db.x, db.y);
  if (mode === 'debug') { camera.updateProjectionMatrix(); return; }
  camera.fov = DEFAULT_FOV;
  camera.clearViewOffset();
  if (mode !== 'game') {
    baseOff.x = 0; baseOff.y = 0; curOff.x = 0; curOff.y = 0; curOff.appliedX = 0; curOff.appliedY = 0; curOff.w = Wv; curOff.h = Hv;
    camera.updateProjectionMatrix();
    return;
  }
  // Vùng khung an toàn trung tâm thích ứng Desktop, Điện thoại dọc (Portrait) & Điện thoại ngang (Landscape)
  let topPad, botPad, sidePad;
  if (isPortraitMobile) {
    // Portrait mobile: góc nhìn dốc hơn (51.6°) để mặt ô đất cao to & rõ nét hơn +35%, chừa viền thoáng vừa khít mép vàng bàn cờ
    topPad = Math.max(152, Math.min(220, Hv * 0.20));
    botPad = Math.max(154, Math.min(212, Hv * 0.19));
    sidePad = Math.max(10, Wv * 0.028);
  } else if (Hv <= 500 && Wv > Hv) {
    // Landscape mobile: chừa 2 bên cho 4 thẻ người chơi gọn
    topPad = Math.max(54, Hv * 0.14);
    botPad = Math.max(38, Hv * 0.10);
    sidePad = Math.max(176, Wv * 0.22);
  } else {
    topPad = Math.max(108, Math.min(164, Hv * 0.156));
    botPad = Math.max(44, Math.min(72, Hv * 0.064));
    sidePad = Math.max(54, Wv * 0.055);
  }
  const rect = { x: sidePad, y: topPad, w: Math.max(120, Wv - sidePad * 2), h: Math.max(140, Hv - topPad - botPad) };
  const dir = camDir(HERO.az, HERO.el);
  const pts = [];
  const R = W / 2 + (isPortraitMobile ? 0.30 : 0.12);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => pts.push(new THREE.Vector3(sx * R, TH, sz * R))));
  let D = 22;
  for (let it = 0; it < 6; it++) {
    camera.position.copy(dir).multiplyScalar(D); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    pts.forEach((p) => { const v = p.clone().project(camera); minx = Math.min(minx, v.x); maxx = Math.max(maxx, v.x); miny = Math.min(miny, v.y); maxy = Math.max(maxy, v.y); });
    const pw = ((maxx - minx) / 2) * Wv, ph = ((maxy - miny) / 2) * Hv;
    D *= Math.max(pw / rect.w, ph / rect.h);
  }
  baseD = D;
  camera.position.copy(dir).multiplyScalar(D); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  pts.forEach((p) => {
    const v = p.clone().project(camera);
    const sx = (v.x + 1) / 2 * Wv, sy = (1 - v.y) / 2 * Hv;
    minx = Math.min(minx, sx); maxx = Math.max(maxx, sx); miny = Math.min(miny, sy); maxy = Math.max(maxy, sy);
  });
  // Căn theo trung điểm hình chiếu thực của 4 góc bàn cờ (khắc phục lỗi dồn góc Xuất Phát sát mép dưới do phối cảnh)
  baseOff.x = (minx + maxx) / 2 - (rect.x + rect.w / 2);
  baseOff.y = (miny + maxy) / 2 - (rect.y + rect.h / 2);
  const txOff = inspectId >= 0 ? 0 : baseOff.x;
  const tyOff = inspectId >= 0 ? 0 : baseOff.y;
  curOff.x = txOff; curOff.y = tyOff;
  applyViewOffset(txOff, tyOff, Wv, Hv, true);
}
export function resetView() { exitInspect(); orbit.az = 0; orbit.el = 0; orbit.zoom = 1; orbit.inspectZoom = 1; }
function placeCamera(t, dt) {
  if (mode === 'debug') return;
  const now = performance.now(), cam = ctx.cam;
  if (mode === 'home') {
    const a = t * 0.05 + HERO.az;
    camera.position.copy(camDir(a, 0.55)).multiplyScalar(baseD * 1.05); camera.lookAt(0, -0.4, 0); camera.updateMatrixWorld();
    return;
  }
  const s = orbit;
  s.cAz = (s.cAz ?? 0) + (s.az - (s.cAz ?? 0)) * Math.min(1, dt * 10);
  s.cEl = (s.cEl ?? 0) + (s.el - (s.cEl ?? 0)) * Math.min(1, dt * 10);
  s.cZ = (s.cZ ?? 1) + (s.zoom - (s.cZ ?? 1)) * Math.min(1, dt * 8);
  s.cIZ = (s.cIZ ?? 1) + (s.inspectZoom - (s.cIZ ?? 1)) * Math.min(1, dt * 9);

  // Cutscene camera override: dramatic low-angle dolly & slow orbit around eliminated token
  if (cutsceneCam.active) {
    const tk = P.tokens?.[cutsceneCam.pid];
    const p = tk?.grp?.position;
    const tx = p ? p.x : 0, tz = p ? p.z : 0, ty = TH + 0.56;
    const elapsed = (now - cutsceneCam.t0) / 1000;
    const k = 1 - Math.exp(-dt * 5.8);
    cam.tx += (tx - cam.tx) * k;
    cam.ty = (cam.ty ?? 0) + (ty - (cam.ty ?? 0)) * k;
    cam.tz += (tz - cam.tz) * k;
    cam.inspD = (cam.inspD ?? baseD) + (cutsceneCam.dist - (cam.inspD ?? baseD)) * k;
    const ko = 1 - Math.exp(-dt * 8.0);
    curOff.x += (0 - curOff.x) * ko;
    curOff.y += (0 - curOff.y) * ko;
    applyViewOffset(curOff.x, curOff.y);
    const az = HERO.az + cutsceneCam.azOff + elapsed * 0.24;
    const dir = camDir(az, cutsceneCam.el);
    camera.position.copy(dir).multiplyScalar(Math.max(1.8, cam.inspD)).add(_tmpVec.set(cam.tx, cam.ty, cam.tz));
    if (shakeState.trauma > 0.002) {
      const decay = shakeState.dur > 0 ? Math.max(0, 1 - (now - shakeState.startAt) / shakeState.dur) : 0;
      const sh = shakeState.trauma * decay * decay * 0.34;
      camera.position.x += Math.sin(now * 0.068) * sh;
      camera.position.y += Math.cos(now * 0.083) * sh * 0.85;
      camera.position.z += Math.sin(now * 0.055 + 1.3) * sh * 0.7;
      if (decay <= 0) shakeState.trauma = 0;
    }
    camera.lookAt(cam.tx, cam.ty, cam.tz);
    camera.updateMatrixWorld();
    return;
  }

  let tf = 1, tx = 0, ty = 0, tz = 0;
  if (inspectId >= 0 && P.tokens[inspectId] && !P.tokens[inspectId].out) {
    const p = P.tokens[inspectId].grp.position;
    tx = p.x; tz = p.z; ty = TH + 0.54;
    tf = (INSPECT_D * s.cIZ) / Math.max(baseD * Math.max(s.cZ, 0.14), 1e-4);
  } else {
    if (inspectId >= 0) exitInspect();
    const mover = P.tokens.findIndex((tk) => tk.from);
    if (mover >= 0) { cam.follow = mover; cam.until = now + 900; }
    if (followOn && !B.pickActive && cam.follow >= 0 && now < cam.until && P.tokens[cam.follow]) { const p = P.tokens[cam.follow].grp.position; tf = 0.78; tx = p.x * 0.42; tz = p.z * 0.42; } else cam.follow = -1;
    tf -= cam.punch;
  }
  const k = 1 - Math.exp(-dt * (inspectId >= 0 ? 6.5 : 2.6));
  cam.f += (tf - cam.f) * k; cam.tx += (tx - cam.tx) * k; cam.ty = (cam.ty ?? 0) + (ty - (cam.ty ?? 0)) * k; cam.tz += (tz - cam.tz) * k; cam.punch = Math.max(0, cam.punch - dt * 0.3);
  const tgtOffX = inspectId >= 0 ? 0 : baseOff.x;
  const tgtOffY = inspectId >= 0 ? 0 : baseOff.y;
  const ko = 1 - Math.exp(-dt * 8.0);
  curOff.x += (tgtOffX - curOff.x) * ko;
  curOff.y += (tgtOffY - curOff.y) * ko;
  applyViewOffset(curOff.x, curOff.y);
  const el = Math.min(LIM.elMax, Math.max(LIM.elMin, HERO.el + s.cEl));
  const dir = camDir(HERO.az + s.cAz, el);
  const dist = Math.max(1.2, baseD * cam.f * (inspectId >= 0 ? 1 : s.cZ));
  if (inspectId >= 0) {
    const dInsp = Math.max(1.15, INSPECT_D * s.cIZ);
    cam.inspD = (cam.inspD ?? baseD) + (dInsp - (cam.inspD ?? baseD)) * Math.min(1, dt * 6.5);
    camera.position.copy(dir).multiplyScalar(cam.inspD).add(_tmpVec.set(cam.tx, cam.ty, cam.tz));
  } else {
    cam.inspD = dist;
    camera.position.copy(dir).multiplyScalar(dist); camera.position.x += cam.tx; camera.position.y += cam.ty; camera.position.z += cam.tz;
  }
  if (shakeState.trauma > 0.002) {
    const decay = shakeState.dur > 0 ? Math.max(0, 1 - (now - shakeState.startAt) / shakeState.dur) : 0;
    const sh = shakeState.trauma * decay * decay * 0.42;
    camera.position.x += Math.sin(now * 0.068) * sh;
    camera.position.y += Math.cos(now * 0.083) * sh * 0.85;
    camera.position.z += Math.sin(now * 0.055 + 1.3) * sh * 0.7;
    if (decay <= 0) shakeState.trauma = 0;
  }
  camera.lookAt(cam.tx, cam.ty, cam.tz); camera.updateMatrixWorld();
}
function backdropView() {
  const s = orbit;
  const horizon = Math.min(0.78, Math.max(0.08, 0.345 - (s.cEl ?? 0) * 0.72));
  return { horizon, zoom: 1 + ((s.cZ ?? 1) * ctx.cam.f - 1) * -0.18, shiftX: -(s.cAz ?? 0) * innerWidth * 0.32, shiftY: 0 };
}
function bindOrbit() {
  let drag = null, moved = false, pinch = null;
  const activePtrs = new Map();
  const inStage = (e) => !cutsceneCam.active && mode === 'game' && stageEl && e.target.closest?.('.stage') && !e.target.closest('.hud > *, .topbar, .statusbar, .pc, .side-panel, .chat, button, input, select, a, .modal, .panel, #td-insp-bar');
  const ptrDist = () => {
    const it = activePtrs.values();
    const a = it.next().value, b = it.next().value;
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  addEventListener('pointerdown', (e) => {
    if (!inStage(e) || (e.pointerType === 'mouse' && e.button > 0)) return;
    activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePtrs.size === 1) {
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, az: orbit.az, el: orbit.el, touch: e.pointerType !== 'mouse' };
      pinch = null;
      moved = false;
    } else if (activePtrs.size === 2) {
      // Cảm ứng 2 ngón thu phóng (Pinch-to-Zoom) mượt trên Mobile & Tablet
      drag = null;
      moved = true;
      pinch = { dist: Math.max(20, ptrDist()), zoom: inspectId >= 0 ? orbit.inspectZoom : orbit.zoom };
    }
  }, true);
  addEventListener('pointermove', (e) => {
    if (activePtrs.has(e.pointerId)) activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && activePtrs.size >= 2) {
      const d = Math.max(20, ptrDist());
      const next = pinch.zoom * (pinch.dist / d);
      if (inspectId >= 0) orbit.inspectZoom = Math.max(LIM.iMin, Math.min(LIM.iMax, next));
      else orbit.zoom = Math.max(LIM.zMin, Math.min(LIM.zMax, next));
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < (drag.touch ? 8 : 6)) return;
    moved = true;
    const sens = drag.touch ? 0.0078 : 0.006;
    orbit.az = drag.az - dx * sens;
    orbit.el = Math.max(LIM.elMin - HERO.el, Math.min(LIM.elMax - HERO.el, drag.el + dy * (drag.touch ? 0.0062 : 0.005)));
  }, true);
  const endPtr = (e) => {
    activePtrs.delete(e.pointerId);
    if (drag && e.pointerId === drag.id) drag = null;
    if (activePtrs.size < 2) pinch = null;
  };
  addEventListener('pointerup', endPtr, true);
  addEventListener('pointercancel', endPtr, true);
  addEventListener('click', (e) => {
    if (!inStage(e)) { moved = false; return; }
    if (moved) { moved = false; e.stopPropagation(); e.preventDefault(); return; }
    if (mode === 'game' && !B.pickActive) {
      const pid = pickToken(e.clientX, e.clientY);
      if (pid >= 0) {
        inspectPlayer(pid);
        e.stopPropagation();
        e.preventDefault();
      }
    }
  }, true);
  addEventListener('wheel', (e) => {
    if (!inStage(e)) return;
    const factor = e.deltaY > 0 ? 1.09 : 1 / 1.09;
    if (inspectId >= 0) orbit.inspectZoom = Math.max(LIM.iMin, Math.min(LIM.iMax, orbit.inspectZoom * factor));
    else orbit.zoom = Math.max(LIM.zMin, Math.min(LIM.zMax, orbit.zoom * factor));
  }, { passive: true });
  addEventListener('dblclick', (e) => { if (inStage(e)) resetView(); });
  addEventListener('keydown', (e) => {
    if (mode !== 'game' || e.target.closest?.('input, textarea, select')) return;
    const k = e.key.toLowerCase();
    if (k === 'r') resetView();
    else if (e.key === 'Escape' && inspectId >= 0) exitInspect();
    else if (k === 'i') toggleInspect();
    else if (e.key === 'ArrowLeft') orbit.az -= 0.14;
    else if (e.key === 'ArrowRight') orbit.az += 0.14;
    else if (e.key === 'ArrowUp') orbit.el = Math.min(LIM.elMax - HERO.el, orbit.el + 0.08);
    else if (e.key === 'ArrowDown') orbit.el = Math.max(LIM.elMin - HERO.el, orbit.el - 0.08);
  });
}
const syncHidden = () => { if (host) host.style.visibility = (mode === 'game' || mode === 'debug') ? '' : 'hidden'; };
export function setMode(m) {
  const prev = mode;
  mode = m;
  ctx.mode = m;
  if (m !== 'game') resetView();
  fitCamera();
  syncHidden();
  if (m === 'game' && prev !== 'game' && renderer && scene && camera) {
    const now = performance.now();
    bgPausedUntil = now + 3500;
    gameEnteredAt = now;
    lastLoopNow = now;
    slowStreak = 0;
    fastStreak = 0;
    if (renderer) renderer.shadowMap.needsUpdate = true;
    const pf = ensurePerf();
    const clickAt = (pf && pf.lastStartClickAt && (now - pf.lastStartClickAt) < 1500)
      ? pf.lastStartClickAt
      : now;
    pendingStartT0 = clickAt;
    pendingFirstGameFrame = true;
    clock?.getDelta();
    // Nếu người chơi bấm Bắt đầu ngay (Cold Start) trước khi làm ấm xong shader, kích hoạt compileAsync ngay trên luồng nền GPU
    if (!shadersCompiled) {
      startCompileShadersAsync();
    }
    if (!pf?.lastStartClickHandlerMs || (now - clickAt) < 50) {
      queueMicrotask(() => {
        const pf2 = ensurePerf();
        if (pf2 && (!pf2.lastStartClickHandlerMs || (performance.now() - clickAt) < 100)) {
          pf2.lastStartClickHandlerMs = +(performance.now() - clickAt).toFixed(2);
        }
      });
    }
    // KHÔNG gọi renderNow() đồng bộ trong click handler để trình duyệt vẽ chuyển màn #home -> #game tức thì ở frame tiếp theo!
  } else if (m === 'home' && prev !== 'home') {
    schedulePrewarm();
  }
}
export function debugCam(p, t, fov = DEFAULT_FOV) { mode = 'debug'; ctx.mode = 'debug'; syncHidden(); curOff.appliedX = 0; curOff.appliedY = 0; camera.clearViewOffset(); camera.fov = fov; camera.position.set(...p); camera.lookAt(...t); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); }
export function debugOrbit(az = 0, el = 0, zoom = 1) { Object.assign(orbit, { az, el, zoom, cAz: az, cEl: el, cZ: zoom }); }

// ======================= vòng lặp =======================
let paused = false;
document.addEventListener('visibilitychange', () => { paused = document.hidden; });
function syncRimDir() {
  _tmpDir.copy(rimWorldDir).transformDirection(camera.matrixWorldInverse).normalize();
  wlopUniforms.uWlopRimDir.value.copy(_tmpDir);
}
function render() {
  syncRimDir();
  // Trong Cutscene đóng băng ShadowMap (nền tối & bị phủ vignette, tiết kiệm ~25% GPU); bình thường cập nhật thông minh 20-60Hz
  if (!cutsceneCam.active) {
    const animating = ctx.anims.size > 0 || P.tokens?.some?.((tk) => tk.from);
    const shStride = perfTier >= 2 ? (animating ? 1 : 2) : (perfTier === 1 ? 2 : 3);
    if (shadowFrame === 0 || (shadowFrame % shStride) === 0) {
      renderer.shadowMap.needsUpdate = true;
    }
    shadowFrame++;
  }
  if (painterly) painterly.render(scene, camera);
  else renderer.render(scene, camera);
}
function loop() {
  if (paused || (mode !== 'game' && mode !== 'debug')) return;
  // Trên Cold Start, nếu trình biên dịch shader song song GPU đang chạy, nhường ngắn tối đa 900ms để luồng chính luôn mượt 60 FPS
  if (mode === 'game' && !shadersCompiled && shaderCompileInFlight && (performance.now() - shaderCompileStartAt) < 900) {
    return;
  }
  const now = performance.now();
  const rawMs = lastLoopNow > 0 ? (now - lastLoopNow) : 16.67;
  lastLoopNow = now;
  // Theo dõi FPS thực tế & tự động hạ/nâng bậc đồ họa chống tụt FPS (Auto-FPS Governor)
  if (rawMs > 3 && rawMs < 200) {
    ewmaFrameMs = ewmaFrameMs * 0.92 + rawMs * 0.08;
    const pf = ensurePerf();
    if (pf) {
      pf.fps = Math.round(1000 / Math.max(4, ewmaFrameMs));
      pf.frameMs = +ewmaFrameMs.toFixed(1);
      pf.tier = perfTier;
      pf.gfxMode = gfxMode;
    }
    if (gfxMode === 'auto' && mode === 'game' && (now - gameEnteredAt) > 2600 && !cutsceneCam.active) {
      if (ewmaFrameMs > 22.5 && perfTier > 0) {
        slowStreak++;
        fastStreak = 0;
        if (slowStreak >= 85) {
          slowStreak = 0;
          applyPerfTier(perfTier - 1);
        }
      } else if (ewmaFrameMs < 15.2 && perfTier < 2) {
        fastStreak++;
        slowStreak = 0;
        if (fastStreak >= 320) {
          fastStreak = 0;
          applyPerfTier(perfTier + 1);
        }
      } else {
        slowStreak = Math.max(0, slowStreak - 1);
        fastStreak = 0;
      }
    }
  }
  const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
  placeCamera(t, dt);
  // Khi đang chạy Cutscene phóng cận nhân vật, tạm nghỉ hoạt ảnh hậu cảnh xa (chim, thuyền, sóng nước, hoa đăng) để dồn 100% GPU cho 60 FPS!
  if (!cutsceneCam.active) {
    updateBackdrop(t, dt, backdropView());
    B.updateBoard(t, dt, now);
  }
  P.updatePieces(t, dt, now);
  for (const f of ctx.anims) if (f(t, dt) === false) ctx.anims.delete(f);
  render();
  if (pendingFirstGameFrame && mode === 'game') {
    pendingFirstGameFrame = false;
    shadersCompiled = true;
    const pf = ensurePerf();
    if (pf) {
      pf.shadersCompiled = true;
      pf.lastStartMs = +(performance.now() - pendingStartT0).toFixed(2);
      pf.startCount++;
    }
  }
}
export function renderNow(t = clock?.elapsedTime ?? 0) {
  B.flushAllPendingTiles();
  placeCamera(t, 0.016);
  updateBackdrop(t, 0.016, backdropView());
  B.updateBoard(t, 0.016, performance.now());
  P.updatePieces(t, 0.016, performance.now());
  render();
}

// ======================= toạ độ màn hình + chọn ô (zero-alloc) =======================
function project(v) {
  _projVec.copy(v).project(camera);
  return [(_projVec.x + 1) / 2 * innerWidth, (1 - _projVec.y) / 2 * innerHeight];
}
export const tileScreen = (i) => project(tp(i, 0, 0.5, TH + 0.2));
export const centerScreen = () => project(_centerVec);
export function pickTile(x, y) {
  const n = B.tiles.length;
  if (!n) return -1;
  if (_tileBodies.length !== n || _tileBodies[0] !== B.tiles[0]?.body) {
    _tileBodies = B.tiles.map((T) => T.body);
  }
  _pickNdc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(_pickNdc, camera);
  const hit = raycaster.intersectObjects(_tileBodies, false)[0];
  return hit ? hit.object.userData.tile : -1;
}
export { W as BOARD_W };

export const { buildTiles, setBoardMap, syncTileLabels, updateTile, setPicks, setChosen, stepFlash, flashTile, setFestGates } = B;
export const {
  setBuilding, buildingKey, fxBurn, fxShake, collapse, setTokens, emote, placeToken, setCurrent,
  DICE_KEYS, setDiceSkin, getDiceSkin, showDice, rollDice, hideDice, fireworks, celebrate, setTarget, showPile, clearPile, setHouseStyle,
  bankruptToken, bankruptStrike, tileShockwave, warpPortal, doubleRollFx,
} = P;
export const setPiecesTheme = (T) => P.setPiecesTheme?.(T);
export const __dbg = () => ({ scene, camera, renderer, ctx, B, P, orbit, painterly, mode });
