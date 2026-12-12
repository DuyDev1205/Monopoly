// Phông nền tranh sơn dầu WLOP, Thế giới Hồ Huyền Quang 3D (midnight, sakura, wood, ocean) & Tinh Không Vũ Trụ 3D (cosmos):
// 4 quần thể kiến trúc & thuyền cổ Blender GLB độc bản, vòng sóng rẽ nước, đàn chim 3D vỗ cánh, kỳ quan chuyển động từng chủ đề,
// thế giới vũ trụ 3D không đáy (tinh tú 860 sao, 4 chòm sao phát sáng, 3 hành tinh có vành đai & vệ tinh, tiểu hành tinh pha lê, sao chổi).
import { THREE, ctx, canvas, texOf, wlop, toWlop, flat, glowTex, seeded, col, mixHex, SKIN_BASE } from './core.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const WATER_Y = -1.36;
const WATER_LANTERN_COUNT = 26;
const SKY_LANTERN_COUNT = 28;
const MAX_WAKES = 72;

let quad, water, petals, sanctumGrp, skyLanterns;
let noiseTex;
let activeTheme = 'midnight';
let isSpaceMode = false;
let lastTime = 0;
let animFrame = 0;

const worldGroups = {};
const worldBuilt = {};
let lakePropsBuilt = false;
let lastBackdropThemeKey = null;
const THEME_SEEDS = { midnight: 409, sakura: 503, wood: 617, ocean: 739, cosmos: 853 };

const backdropMountQueue = [];
let backdropMountScheduled = false;
function enqueueBackdropMount(fn) {
  backdropMountQueue.push(fn);
  if (backdropMountScheduled) return;
  backdropMountScheduled = true;
  const step = () => {
    backdropMountScheduled = false;
    const job = backdropMountQueue.shift();
    if (job) job();
    if (backdropMountQueue.length) {
      backdropMountScheduled = true;
      requestAnimationFrame(step);
    }
  };
  requestAnimationFrame(step);
}
const themeShips = { midnight: [], sakura: [], wood: [], ocean: [] };
const themeFlocks = { midnight: [], sakura: [], wood: [], ocean: [] };
let waterLanterns = [];
let waterLanternGlows = null;
let sharedLanternMat = null;
let sharedSkyLanternMat = null;
let sharedLotusPetalMat = null;
let sharedLanternGlowMat = null;
let baseLanternEmissiveIntensity = 1.35;

// Hệ thống vòng sóng rẽ nước Instanced pooled
let wakeMesh = null;
let wakeSlots = [];
let wakeCursor = 0;
let wakeEmitters = { midnight: [], sakura: [], wood: [], ocean: [] };
const WAKE_TINTS = {
  midnight: new THREE.Color('#ffd98a'),
  sakura: new THREE.Color('#ffd6ea'),
  wood: new THREE.Color('#ffca66'),
  ocean: new THREE.Color('#7cf6ee'),
};
const SKY_LANTERN_BASE = {
  midnight: new THREE.Color('#ffda85'),
  sakura: new THREE.Color('#ffd2e4'),
  wood: new THREE.Color('#ffca64'),
  ocean: new THREE.Color('#aefaf2'),
};

// Kỳ quan 3D chuyển động riêng từng chủ đề
const themeFX = {
  midnight: { astrolabes: [], meteors: [] },
  sakura: { petalInst: null, petals: [], ribbons: [], orbs: [], orbHalos: null },
  wood: { emberInst: null, embers: [], incenseInst: null, incenses: [], dragonLanterns: [] },
  ocean: { swimmers: [], shimmerInst: null },
  cosmos: {
    starField: null,
    starMat: null,
    starCount: 0,
    constellations: [],
    constellationStarCount: 0,
    planets: [],
    moonlet: null,
    asteroidInst: null,
    asteroids: [],
    comets: [],
  },
};

const texCache = {};
const petalTexCache = {};
const fxTexCache = {};
const texLoader = new THREE.TextureLoader();

// Biến tạm tái sử dụng mỗi khung hình (zero GC allocation trong updateBackdrop)
const dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();
const _tmpCol2 = new THREE.Color();
const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpVecC = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _xAxis = new THREE.Vector3(1, 0, 0);

// ======================= bộ nạp GLB môi trường có cache =======================
const gltfLoader = new GLTFLoader();
const glbCache = new Map();
function loadEnvGlb(file) {
  const path = `${SKIN_BASE}models3/env/${file}`;
  if (!glbCache.has(path)) {
    glbCache.set(path, gltfLoader.loadAsync(path).catch((e) => { console.warn('Không nạp được', path, e); return null; }));
  }
  return glbCache.get(path);
}

function noise() {
  if (noiseTex) return noiseTex;
  const N = 256, [c, g] = canvas(N, N), img = g.createImageData(N, N), rand = seeded(7);
  const grid = (s) => { const a = new Float32Array(s * s); for (let i = 0; i < a.length; i++) a[i] = rand(); return a; };
  const oct = [[8, 0.5], [16, 0.25], [32, 0.15], [64, 0.1]].map(([s, w]) => ({ s, w, g: grid(s) }));
  const sm = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0;
    for (const o of oct) {
      const fx = (x / N) * o.s, fy = (y / N) * o.s, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sm(fx - x0), ty = sm(fy - y0);
      const at = (i, j) => o.g[((j % o.s + o.s) % o.s) * o.s + ((i % o.s + o.s) % o.s)];
      v += o.w * ((at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty);
    }
    const k = (y * N + x) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = Math.round(v * 255); img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  noiseTex = texOf(c, { srgb: false });
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  return noiseTex;
}

function bgArt(theme) {
  const k = `bg_${theme}`;
  if (!texCache[k]) {
    const t = texLoader.load(`${SKIN_BASE}art/${k}.webp`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.MirroredRepeatWrapping;
    t.wrapT = theme === 'cosmos' ? THREE.MirroredRepeatWrapping : THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    texCache[k] = t;
  }
  return texCache[k];
}

// ======================= texture thủ công có cache cho hiệu ứng 3D =======================
function wakeRingTex() {
  if (fxTexCache.wake) return fxTexCache.wake;
  const N = 256, [c, g] = canvas(N, N);
  const cx = N / 2, cy = N / 2;
  const rand = seeded(913);
  // Vòng sóng chính thanh mảnh phát sáng dịu + vòng sóng phụ lan tỏa mềm
  const drawRing = (r, width, alpha, breaks) => {
    g.save();
    g.translate(cx, cy);
    for (let i = 0; i < breaks; i++) {
      const a0 = (i / breaks) * Math.PI * 2 + rand() * 0.14;
      const span = ((Math.PI * 2) / breaks) * (0.62 + rand() * 0.34);
      const gr = g.createRadialGradient(0, 0, Math.max(1, r - width), 0, 0, r + width);
      gr.addColorStop(0, 'rgba(255,255,255,0)');
      gr.addColorStop(0.45, `rgba(255,255,255,${(alpha * 0.92).toFixed(3)})`);
      gr.addColorStop(0.55, `rgba(255,255,255,${alpha.toFixed(3)})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.strokeStyle = gr;
      g.lineWidth = width * 2;
      g.lineCap = 'round';
      g.beginPath();
      g.arc(0, 0, r, a0, a0 + span);
      g.stroke();
    }
    g.restore();
  };
  drawRing(92, 9.5, 0.92, 10);
  drawRing(64, 6.5, 0.56, 8);
  drawRing(111, 5.0, 0.34, 12);
  // Hào quang mịn bao quanh mép sóng
  const soft = g.createRadialGradient(cx, cy, 42, cx, cy, 122);
  soft.addColorStop(0, 'rgba(255,255,255,0)');
  soft.addColorStop(0.68, 'rgba(255,255,255,0.16)');
  soft.addColorStop(0.84, 'rgba(255,255,255,0.08)');
  soft.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = soft;
  g.fillRect(0, 0, N, N);
  return (fxTexCache.wake = texOf(c));
}

function astrolabeHaloTex() {
  if (fxTexCache.astrolabe) return fxTexCache.astrolabe;
  const N = 256, [c, g] = canvas(N, N);
  g.translate(128, 128);
  const ringGlow = g.createRadialGradient(0, 0, 74, 0, 0, 124);
  ringGlow.addColorStop(0, 'rgba(255,220,130,0)');
  ringGlow.addColorStop(0.35, 'rgba(255,224,142,0.38)');
  ringGlow.addColorStop(0.62, 'rgba(255,240,185,0.68)');
  ringGlow.addColorStop(0.84, 'rgba(255,210,115,0.22)');
  ringGlow.addColorStop(1, 'rgba(255,210,115,0)');
  g.fillStyle = ringGlow;
  g.beginPath(); g.arc(0, 0, 124, 0, Math.PI * 2); g.fill();

  g.strokeStyle = 'rgba(255,244,204,0.92)';
  g.lineWidth = 2.0;
  g.beginPath(); g.arc(0, 0, 108, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 1.2;
  g.beginPath(); g.arc(0, 0, 88, 0, Math.PI * 2); g.stroke();

  // Khắc vạch thiên văn và 8 ngôi sao định vị
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const major = i % 3 === 0;
    const r0 = major ? 84 : 92, r1 = major ? 114 : 104;
    g.strokeStyle = major ? 'rgba(255,248,215,0.95)' : 'rgba(255,222,140,0.58)';
    g.lineWidth = major ? 2.2 : 1.1;
    g.beginPath();
    g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    g.stroke();
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = Math.cos(a) * 98, y = Math.sin(a) * 98;
    g.fillStyle = 'rgba(255,252,232,1)';
    g.beginPath(); g.arc(x, y, 3.6, 0, Math.PI * 2); g.fill();
  }
  return (fxTexCache.astrolabe = texOf(c));
}

function shootingStarTex() {
  if (fxTexCache.meteor) return fxTexCache.meteor;
  const [c, g] = canvas(256, 64);
  const gr = g.createLinearGradient(0, 32, 256, 32);
  gr.addColorStop(0, 'rgba(130,180,255,0)');
  gr.addColorStop(0.28, 'rgba(195,215,255,0.16)');
  gr.addColorStop(0.68, 'rgba(255,232,168,0.68)');
  gr.addColorStop(0.91, 'rgba(255,252,235,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(4, 32);
  g.quadraticCurveTo(148, 22, 240, 26);
  g.quadraticCurveTo(254, 32, 240, 38);
  g.quadraticCurveTo(148, 42, 4, 32);
  g.closePath();
  g.fill();

  const head = g.createRadialGradient(236, 32, 1, 236, 32, 22);
  head.addColorStop(0, 'rgba(255,255,255,1)');
  head.addColorStop(0.45, 'rgba(255,238,182,0.75)');
  head.addColorStop(1, 'rgba(255,215,120,0)');
  g.fillStyle = head;
  g.beginPath(); g.arc(236, 32, 22, 0, Math.PI * 2); g.fill();
  return (fxTexCache.meteor = texOf(c));
}

function windRibbonTex() {
  if (fxTexCache.windRibbon) return fxTexCache.windRibbon;
  const [c, g] = canvas(256, 64);
  for (let x = 0; x < 256; x++) {
    const u = x / 256;
    const wave = 0.52 + 0.48 * Math.sin(u * Math.PI * 4) * Math.sin(u * Math.PI * 2 + 0.7);
    const gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, 'rgba(255,220,236,0)');
    gr.addColorStop(0.32, `rgba(255,214,234,${(0.32 * wave).toFixed(3)})`);
    gr.addColorStop(0.50, `rgba(255,244,250,${(0.78 * wave).toFixed(3)})`);
    gr.addColorStop(0.68, `rgba(255,204,228,${(0.32 * wave).toFixed(3)})`);
    gr.addColorStop(1, 'rgba(255,220,236,0)');
    g.fillStyle = gr;
    g.fillRect(x, 0, 1, 64);
  }
  const t = texOf(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return (fxTexCache.windRibbon = t);
}

function incenseTex() {
  if (fxTexCache.incense) return fxTexCache.incense;
  const [c, g] = canvas(128, 128);
  const gr = g.createRadialGradient(64, 68, 4, 64, 64, 58);
  gr.addColorStop(0, 'rgba(255,232,165,0.65)');
  gr.addColorStop(0.38, 'rgba(255,190,104,0.34)');
  gr.addColorStop(0.75, 'rgba(220,126,64,0.10)');
  gr.addColorStop(1, 'rgba(220,126,64,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.ellipse(64, 64, 38, 56, 0.25, 0, Math.PI * 2);
  g.fill();
  return (fxTexCache.incense = texOf(c));
}

function spiritFinTex() {
  if (fxTexCache.spiritFin) return fxTexCache.spiritFin;
  const [c, g] = canvas(128, 128);
  const gr = g.createLinearGradient(64, 120, 64, 8);
  gr.addColorStop(0, 'rgba(240,255,255,0.92)');
  gr.addColorStop(0.45, 'rgba(135,248,240,0.62)');
  gr.addColorStop(0.85, 'rgba(100,232,235,0.22)');
  gr.addColorStop(1, 'rgba(100,232,235,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(64, 122);
  g.bezierCurveTo(18, 92, 6, 36, 30, 10);
  g.quadraticCurveTo(64, 34, 98, 10);
  g.bezierCurveTo(122, 36, 110, 92, 64, 122);
  g.closePath();
  g.fill();
  // Tia vây lụa phát sáng
  g.strokeStyle = 'rgba(230,255,255,0.48)';
  g.lineWidth = 1.6;
  for (let i = -3; i <= 3; i++) {
    g.beginPath();
    g.moveTo(64, 118);
    g.quadraticCurveTo(64 + i * 11, 66, 64 + i * 16, 18 + Math.abs(i) * 4);
    g.stroke();
  }
  return (fxTexCache.spiritFin = texOf(c));
}

function cosmosStarTex() {
  if (fxTexCache.cosmosStar) return fxTexCache.cosmosStar;
  const N = 128, [c, g] = canvas(N, N);
  g.translate(64, 64);
  const halo = g.createRadialGradient(0, 0, 1, 0, 0, 58);
  halo.addColorStop(0.0, 'rgba(255,255,255,1)');
  halo.addColorStop(0.18, 'rgba(235,248,255,0.88)');
  halo.addColorStop(0.45, 'rgba(155,222,255,0.28)');
  halo.addColorStop(1.0, 'rgba(110,165,255,0)');
  g.fillStyle = halo;
  g.beginPath(); g.arc(0, 0, 58, 0, Math.PI * 2); g.fill();
  // Tia khúc xạ sao 4 cánh siêu mảnh
  g.fillStyle = 'rgba(255,252,240,0.82)';
  g.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const r = k % 2 === 0 ? 50 : 6.5;
    const px = Math.cos(a) * r, py = Math.sin(a) * r;
    if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.closePath();
  g.fill();
  return (fxTexCache.cosmosStar = texOf(c));
}

function saturnPlanetTex() {
  if (fxTexCache.saturnTex) return fxTexCache.saturnTex;
  const W = 512, H = 256, [c, g] = canvas(W, H);
  const rand = seeded(701);
  // Nền hành tinh khí khổng lồ với các dải mây xoáy tím lam · vàng champagne · ngọc trai
  const base = g.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0.00, '#141736');
  base.addColorStop(0.14, '#242958');
  base.addColorStop(0.28, '#464178');
  base.addColorStop(0.42, '#8b749e');
  base.addColorStop(0.50, '#d8be98');
  base.addColorStop(0.58, '#a687a4');
  base.addColorStop(0.72, '#4a4a84');
  base.addColorStop(0.86, '#232856');
  base.addColorStop(1.00, '#111430');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);

  // Các dải khí quyển lượn sóng mềm kiểu sơn dầu WLOP
  const bandPalette = [
    'rgba(244,218,168,0.22)', 'rgba(142,196,245,0.18)', 'rgba(186,138,224,0.20)',
    'rgba(48,44,96,0.28)', 'rgba(255,232,192,0.16)', 'rgba(98,130,205,0.18)',
  ];
  for (let b = 0; b < 34; b++) {
    const y0 = (b / 34) * H + (rand() - 0.5) * 8;
    const amp = 2.5 + rand() * 5.5;
    const freq = 1 + Math.floor(rand() * 3);
    const ph = rand() * Math.PI * 2;
    g.strokeStyle = bandPalette[b % bandPalette.length];
    g.lineWidth = 3 + rand() * 9;
    g.beginPath();
    for (let x = 0; x <= W; x += 8) {
      const yy = y0 + Math.sin((x / W) * Math.PI * 2 * freq + ph) * amp;
      if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
    }
    g.stroke();
  }
  // Xoáy bão hình bầu dục dịu nhẹ
  for (let s = 0; s < 5; s++) {
    const sx = 60 + rand() * (W - 120);
    const sy = 56 + rand() * (H - 112);
    const rx = 18 + rand() * 24, ry = 6 + rand() * 7;
    const gr = g.createRadialGradient(sx, sy, 1, sx, sy, rx);
    gr.addColorStop(0, 'rgba(255,232,188,0.34)');
    gr.addColorStop(0.55, 'rgba(190,152,216,0.18)');
    gr.addColorStop(1, 'rgba(190,152,216,0)');
    g.fillStyle = gr;
    g.save();
    g.translate(sx, sy);
    g.scale(1, ry / rx);
    g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  const t = texOf(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return (fxTexCache.saturnTex = t);
}

function saturnRingTex() {
  if (fxTexCache.saturnRing) return fxTexCache.saturnRing;
  const W = 512, H = 32, [c, g] = canvas(W, H);
  const rand = seeded(709);
  for (let x = 0; x < W; x++) {
    const u = x / (W - 1);
    let alpha = 0;
    let r = 215, gr = 195, b = 165;
    if (u > 0.04 && u < 0.24) {
      // Vành C tím sương mỏng bên trong
      const k = Math.sin(((u - 0.04) / 0.20) * Math.PI);
      alpha = 0.22 * k;
      r = 162; gr = 148; b = 228;
    } else if (u >= 0.24 && u < 0.62) {
      // Vành B vàng champagne phát sáng dịu với vân đồng tâm mảnh
      const k = Math.sin(((u - 0.24) / 0.38) * Math.PI);
      const rip = 0.72 + 0.28 * Math.sin(u * 145.0) * Math.cos(u * 62.0);
      alpha = (0.28 + 0.56 * Math.pow(k, 0.55)) * rip;
      r = 242; gr = 216; b = 164;
    } else if (u >= 0.62 && u < 0.69) {
      // Rãnh Cassini tối thanh thoát
      alpha = 0.05;
      r = 90; gr = 100; b = 155;
    } else if (u >= 0.69 && u < 0.96) {
      // Vành A lam băng & ngọc trai mờ dần ra biên ngoài
      const k = Math.sin(((u - 0.69) / 0.27) * Math.PI);
      const rip = 0.78 + 0.22 * Math.sin(u * 180.0);
      alpha = 0.52 * Math.pow(k, 0.7) * rip;
      r = 178; gr = 224; b = 250;
    }
    alpha *= 0.88 + 0.12 * rand();
    g.fillStyle = `rgba(${r},${gr},${b},${alpha.toFixed(3)})`;
    g.fillRect(x, 0, 1, H);
  }
  const t = texOf(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return (fxTexCache.saturnRing = t);
}

function icePlanetTex() {
  if (fxTexCache.icePlanet) return fxTexCache.icePlanet;
  const W = 512, H = 256, [c, g] = canvas(W, H);
  const rand = seeded(733);
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0.0, '#72c8ee');
  bg.addColorStop(0.18, '#1f4f85');
  bg.addColorStop(0.50, '#133163');
  bg.addColorStop(0.82, '#1f4f85');
  bg.addColorStop(1.0, '#6ec2ea');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Vân lục địa băng ngọc & tinh vân lam mềm
  for (let i = 0; i < 42; i++) {
    const x = rand() * W, y = 20 + rand() * (H - 40);
    const rx = 24 + rand() * 58, ry = 10 + rand() * 24;
    const gr = g.createRadialGradient(x, y, 2, x, y, rx);
    const bright = rand() > 0.45;
    gr.addColorStop(0, bright ? 'rgba(155,245,255,0.34)' : 'rgba(62,126,205,0.28)');
    gr.addColorStop(0.6, bright ? 'rgba(98,205,245,0.14)' : 'rgba(32,74,142,0.12)');
    gr.addColorStop(1, 'rgba(32,74,142,0)');
    g.fillStyle = gr;
    g.save();
    g.translate(x, y);
    g.scale(1, ry / rx);
    g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  // Rãnh băng pha lê phát sáng mảnh kiểu Europa
  g.strokeStyle = 'rgba(195,252,255,0.34)';
  g.lineWidth = 1.4;
  for (let k = 0; k < 18; k++) {
    let x = rand() * W, y = 30 + rand() * (H - 60);
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rand() - 0.35) * 48;
      y += (rand() - 0.5) * 26;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const t = texOf(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return (fxTexCache.icePlanet = t);
}

function amberDwarfTex() {
  if (fxTexCache.amberDwarf) return fxTexCache.amberDwarf;
  const W = 256, H = 128, [c, g] = canvas(W, H);
  const rand = seeded(761);
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0.0, '#2a162e');
  bg.addColorStop(0.32, '#5c2838');
  bg.addColorStop(0.55, '#8c443a');
  bg.addColorStop(0.80, '#4c2032');
  bg.addColorStop(1.0, '#241228');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  for (let i = 0; i < 24; i++) {
    const x = rand() * W, y = 14 + rand() * (H - 28);
    const rx = 14 + rand() * 34;
    const gr = g.createRadialGradient(x, y, 1, x, y, rx);
    gr.addColorStop(0, 'rgba(248,162,102,0.34)');
    gr.addColorStop(0.55, 'rgba(184,82,92,0.16)');
    gr.addColorStop(1, 'rgba(92,32,56,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, rx, 0, Math.PI * 2); g.fill();
  }
  // Mạch vàng hồng núi lửa ấm áp tạo chiều sâu dưới đáy không gian
  g.strokeStyle = 'rgba(255,196,126,0.32)';
  g.lineWidth = 1.2;
  for (let k = 0; k < 12; k++) {
    let x = rand() * W, y = 20 + rand() * (H - 40);
    g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (rand() - 0.35) * 32;
      y += (rand() - 0.5) * 18;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const t = texOf(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return (fxTexCache.amberDwarf = t);
}

function planetHaloTex(key, cInner, cMid, cOuter) {
  const k = `halo_${key}`;
  if (fxTexCache[k]) return fxTexCache[k];
  const N = 256, [c, g] = canvas(N, N);
  const gr = g.createRadialGradient(128, 128, 36, 128, 128, 126);
  gr.addColorStop(0.0, cInner);
  gr.addColorStop(0.45, cMid);
  gr.addColorStop(0.78, cOuter);
  gr.addColorStop(1.0, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, N, N);
  return (fxTexCache[k] = texOf(c));
}

// ---------- phông nền WLOP HD: cân bằng tương phản tập trung vào bàn cờ + chế độ Vũ Trụ 360° không chân trời ----------
const BG_FRAG = /* glsl */`
uniform sampler2D bgTex, noiseTex;
uniform vec2 viewSize; uniform float horizon, zoom, drift, wt, petalAmt, sunU, glint, rayAmt, isSpace;
uniform vec2 shiftPx, waterMix;
uniform vec3 deepCol, tintCol, mistCol, glintCol, petalCol, rayCol;
varying vec2 vUv;
const float TW = 2240.0, SKH = 1120.0;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 scenePx(float u, float y) {
  y = max(y, 0.5);
  float v = clamp(y / SKH, 0.003, 0.997);
  vec3 c = texture2D(bgTex, vec2(u, v)).rgb;
  // 3 tầng mây sương mềm trôi chầm chậm theo gió trên bầu trời tranh sơn dầu
  float mn = texture2D(noiseTex, vec2(u * 1.4 + drift * 1.05, v * 0.85)).r;
  float mn2 = texture2D(noiseTex, vec2(u * 2.6 - drift * 0.65, v * 1.5 + wt * 0.0012)).r;
  float mn3 = texture2D(noiseTex, vec2(u * 0.85 + drift * 0.42 + wt * 0.0018, v * 0.65 + 0.2)).r;
  float haze = smoothstep(0.0, 0.26, v) * (1.0 - smoothstep(0.45, 0.94, v)) * (mn * 0.52 + mn2 * 0.28 + mn3 * 0.20);
  c = mix(c, mix(c, mistCol * 1.12, 0.34), haze * 0.22);
  // dải sương mảnh + ánh chân trời dịu hòa mềm vào mặt hồ gương
  float horMist = exp(-v * 14.0);
  float horWave = texture2D(noiseTex, vec2(u * 4.5 + wt * 0.022, v * 6.0 - wt * 0.015)).r;
  float horShim = exp(-v * 24.0) * smoothstep(0.36, 0.84, horWave);
  c = mix(c, mistCol * 0.82, horMist * 0.28);
  c += mix(mistCol, glintCol, 0.56) * horShim * (0.10 + 0.10 * glint);
  return c;
}
float petalLayer(vec2 P, float seed, float amt) {
  vec2 id = floor(P), f = fract(P) - 0.5;
  float h = hash(id + seed);
  vec2 o = (vec2(hash(id + seed + 3.1), hash(id + seed + 7.7)) - 0.5) * 0.44;
  float ang = hash(id + seed + 1.3) * 6.283 + wt * 0.25 * (h - 0.5);
  vec2 g = f - o; g = vec2(g.x * cos(ang) - g.y * sin(ang), g.x * sin(ang) + g.y * cos(ang));
  float sz = mix(0.15, 0.27, hash(id + seed + 5.5));
  float e = length(g * vec2(1.0, 1.6)) / sz;
  return (1.0 - smoothstep(0.85, 1.15, e)) * step(h, amt);
}
void main() {
  vec3 col;
  vec2 vc = vUv - 0.5;
  float r2 = dot(vc, vc);

  if (isSpace > 0.5) {
    // Vũ trụ 360° liền mạch toàn màn hình — tuyệt đối không có đường chân trời hay mặt nước phản chiếu
    float viewAspect = viewSize.x / max(viewSize.y, 1.0);
    float imgAspect = 16.0 / 9.0;
    vec2 cov = viewAspect > imgAspect
      ? vec2(1.0, imgAspect / viewAspect)
      : vec2(viewAspect / imgAspect, 1.0);
    float zScale = 1.0 / clamp(0.92 + zoom * 0.12, 0.80, 1.24);
    vec2 suv = vc * cov * zScale + 0.5;
    // Thị sai không gian mượt theo góc xoay camera + trôi tinh vân cực chậm
    suv.x += (-shiftPx.x / max(viewSize.x, 1.0)) * 0.16 + drift * 0.14;
    suv.y += (horizon - 0.40) * 0.20 + sin(wt * 0.014) * 0.006;

    col = texture2D(bgTex, suv).rgb;

    // Hai tầng khí tinh vân trôi dịu tạo cảm giác không gian sâu thẳm sống động
    float neb1 = texture2D(noiseTex, suv * vec2(1.3, 1.1) + vec2(wt * 0.0020, -wt * 0.0012)).r;
    float neb2 = texture2D(noiseTex, suv * vec2(2.3, 1.9) - vec2(wt * 0.0016, wt * 0.0010)).r;
    float nebMask = smoothstep(0.30, 0.88, neb1 * 0.60 + neb2 * 0.40);
    col = mix(col, col + mistCol * 0.14, nebMask * 0.24);

    // Hai lớp bụi sao xa lấp lánh thủ tục (twinkling procedural distant star dust)
    vec2 sc1 = suv * vec2(86.0, 50.0);
    vec2 sid1 = floor(sc1), sf1 = fract(sc1) - 0.5;
    float sh1 = hash(sid1 + 11.7);
    vec2 so1 = (vec2(hash(sid1 + 3.3), hash(sid1 + 7.9)) - 0.5) * 0.62;
    float tw1 = 0.45 + 0.55 * sin(wt * (1.2 + sh1 * 2.6) + sh1 * 62.83);
    float st1 = smoothstep(0.11, 0.015, length(sf1 - so1)) * step(0.905, sh1) * tw1;

    vec2 sc2 = suv * vec2(148.0, 84.0) + vec2(17.3, 9.1);
    vec2 sid2 = floor(sc2), sf2 = fract(sc2) - 0.5;
    float sh2 = hash(sid2 + 29.4);
    vec2 so2 = (vec2(hash(sid2 + 5.1), hash(sid2 + 13.7)) - 0.5) * 0.58;
    float tw2 = 0.50 + 0.50 * sin(wt * (1.5 + sh2 * 3.0) + sh2 * 41.2);
    float st2 = smoothstep(0.10, 0.012, length(sf2 - so2)) * step(0.932, sh2) * tw2;

    vec3 starTint1 = mix(glintCol, vec3(0.74, 0.94, 1.0), fract(sh1 * 19.7));
    vec3 starTint2 = mix(vec3(0.86, 0.82, 1.0), vec3(1.0, 0.92, 0.76), fract(sh2 * 23.1));
    col += starTint1 * st1 * 0.46 + starTint2 * st2 * 0.30;

    // Màn chiều sâu khí quyển + nén vùng chói + vignette tinh vân sâu giúp bàn cờ 3D luôn là tâm điểm
    // (bg_cosmos.webp đã vẽ nền tối sâu ~0.12 nên giữ dải tối tinh vân giàu chi tiết, không làm bệt đen)
    col = col / (1.0 + col * 0.14);
    col *= 0.88;
    float centerCalm = 1.0 - exp(-r2 * 10.5) * 0.11;
    float spaceVig = 1.0 - smoothstep(0.18, 0.94, r2 * 1.32) * 0.18;
    col = mix(deepCol * 0.54, col, clamp(spaceVig, 0.78, 1.0)) * centerCalm;
  } else {
    vec2 px = vec2(vUv.x, 1.0 - vUv.y) * viewSize - shiftPx;
    float s = 0.94 * TW / viewSize.x / zoom;
    float hy = horizon * viewSize.y;
    float u = 0.5 + (px.x - 0.5 * viewSize.x) * s / TW;
    float y = (hy - px.y) * s;
    col = scenePx(u, y);

    if (y >= 0.0) {
      float v = clamp(y / SKH, 0.0, 1.0);
      float du = u - sunU;
      float rayAngle = atan(du, max(0.04, 1.0 - v * 0.65));
      float ray1 = pow(0.5 + 0.5 * sin(rayAngle * 14.0 + wt * 0.08), 3.0);
      float ray2 = pow(0.5 + 0.5 * sin(rayAngle * 23.0 - wt * 0.05 + 1.7), 4.0);
      float cone = exp(-du * du * 9.5) * smoothstep(0.0, 0.42, 1.0 - v * 0.45);
      col += rayCol * (ray1 * 0.55 + ray2 * 0.45) * cone * rayAmt * 0.54;
    }

    if (y < 0.0) {
      float d = -y;
      float dn = clamp(d / (0.62 * viewSize.y * s), 0.0, 1.0);
      float iz = 1.0 / (d + 22.0);
      vec2 P = vec2((px.x - 0.5 * viewSize.x) * s * iz * 9.5, 11000.0 * iz);
      float n1 = texture2D(noiseTex, P * vec2(0.016, 0.085) + vec2(wt * 0.008, wt * 0.016)).r;
      float n2 = texture2D(noiseTex, P * vec2(0.036, 0.180) + vec2(-wt * 0.012, wt * 0.024)).r;
      float w = (n1 + n2 * 0.6) / 1.6 - 0.5;
      float du = w * mix(0.0005, 0.0038, dn), dy = w * mix(0.8, 13.0, dn), sm = mix(1.0, 9.0, dn);
      float yr = d * 0.96 + dy;
      vec3 r = scenePx(u + du, yr) * 0.40 + scenePx(u + du * 0.6, yr - sm) * 0.22 + scenePx(u + du * 1.3, yr + sm) * 0.22
             + scenePx(u + du * 0.2, yr - sm * 2.0) * 0.08 + scenePx(u + du * 1.5, yr + sm * 2.0) * 0.08;
      vec3 wcol = mix(r * tintCol * 0.86, deepCol, mix(waterMix.x, waterMix.y, pow(dn, 0.70)));
      wcol *= 1.0 + w * mix(0.025, 0.07, dn);
      float sp = texture2D(noiseTex, P * vec2(0.085, 0.42) + vec2(wt * 0.035, -wt * 0.05)).r;
      float sp2 = texture2D(noiseTex, P * vec2(0.14, 0.68) - vec2(wt * 0.045, wt * 0.03)).r;
      float spark = pow(smoothstep(0.28, 0.85, sp * sp2 * 1.45), 3.0);
      float su = (u - sunU) / (0.034 + 0.086 * dn);
      float path = exp(-su * su) * (1.0 - 0.58 * dn);
      wcol += glintCol * spark * path * 0.84 * glint * smoothstep(4.0, 30.0, d);
      wcol += glintCol * path * 0.055 * glint;
      // gợn ánh chân trời mịn nối mặt hồ vào nền trời
      float wHorShim = exp(-d / 36.0) * smoothstep(0.35, 0.85, n1 * 0.6 + sp * 0.4);
      wcol += glintCol * wHorShim * 0.11 * (0.5 + 0.5 * glint);
      if (petalAmt > 0.001) {
        vec2 Pp = P + vec2(wt * 0.028 + w * 0.4, w * 0.3);
        float pt = petalLayer(Pp * 1.2, 0.0, petalAmt * 0.65);
        pt *= smoothstep(40.0, 180.0, d) * (1.0 - dn * 0.5);
        wcol = mix(wcol, petalCol * (0.93 + 0.12 * hash(floor(Pp))), clamp(pt, 0.0, 1.0) * 0.50);
      }
      wcol = mix(wcol, mistCol * 0.76, exp(-d / 48.0) * 0.52);
      col = wcol;
    }

    // Màn sương chiều sâu điện ảnh (Atmospheric Depth Veil): nén vùng sáng gắt & dịu nền ~0.75 + vignette 4 góc
    // để bàn cờ 3D, 32 ô đất, xí ngầu, công trình và 4 nhân vật luôn nổi bật tuyệt đối ở tiền cảnh.
    col = col / (1.0 + col * 0.22);
    float vig = 1.0 - smoothstep(0.14, 0.90, r2 * 1.38) * 0.28;
    col = mix(col, mix(deepCol, mistCol, 0.42), (1.0 - vig) * 0.22);
    col *= clamp(vig, 0.66, 1.0) * 0.76;
  }

  col += (hash(gl_FragCoord.xy + fract(wt) * 61.0) - 0.5) / 255.0 * 1.6;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const REFL_SHADER = {
  name: 'BoardReflection',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
    noiseTex: { value: null }, wt: { value: 0 }, tint: { value: new THREE.Color() }, reach: { value: new THREE.Vector2(6.5, 14.5) }, strength: { value: 0.66 } },
  vertexShader: /* glsl */`
    uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
    #include <common>
    void main() { vUv = textureMatrix * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, noiseTex; uniform float wt, strength; uniform vec3 tint; uniform vec2 reach;
    varying vec4 vUv; varying vec3 vW;
    void main() {
      float n = texture2D(noiseTex, vW.xz * vec2(0.06, 0.24) + vec2(wt * 0.014, wt * 0.032)).r - 0.5;
      float n2 = texture2D(noiseTex, vW.xz * vec2(0.15, 0.48) + vec2(-wt * 0.022, wt * 0.028)).r - 0.5;
      float r = mix(length(vW.xz), max(abs(vW.x), abs(vW.z)), 0.35);
      float fade = 1.0 - smoothstep(reach.x, reach.y, r);
      vec4 uv = vUv;
      uv.x += (n * 0.65 + n2 * 0.35) * 0.024 * uv.w * smoothstep(0.0, 0.3, fade);
      uv.y += n2 * 0.009 * uv.w * smoothstep(0.0, 0.3, fade);
      vec4 b = texture2DProj(tDiffuse, uv);
      float a = clamp(b.a * fade * strength, 0.0, 0.78);
      vec3 c = mix(b.rgb, tint, 0.36) * 0.80;
      gl_FragColor = vec4(c, a);
      #include <colorspace_fragment>
    }`,
};

// ======================= thế giới GLB 4 chủ đề quanh hồ gương =======================
const DIORAMA_LAYOUT = {
  midnight: {
    statics: [
      { file: 'env_midnight_citadel.glb', x: -10.8, z: 3.6, rotY: 0.92, sc: 0.92 },
      { file: 'env_midnight_citadel.glb', x: 3.6, z: -10.8, rotY: -0.68, sc: 0.92 },
      { file: 'env_midnight_citadel.glb', x: -8.6, z: -8.4, rotY: 0.78, sc: 0.86 },
    ],
    shipFile: 'env_midnight_barge.glb',
    ships: [
      { rad: 9.18, ang0: 2.35, spd: 0.032, sc: 0.95 },
      { rad: 9.28, ang0: 3.85, spd: -0.024, sc: 1.02 },
      { rad: 9.20, ang0: 5.25, spd: 0.028, sc: 0.92 },
    ],
  },
  sakura: {
    statics: [
      { file: 'env_sakura_grove.glb', x: -10.4, z: 3.5, rotY: 0.94, sc: 0.88 },
      { file: 'env_sakura_grove.glb', x: 3.5, z: -10.4, rotY: -0.64, sc: 0.88 },
      { file: 'env_sakura_bridge.glb', x: -9.2, z: -4.6, rotY: 0.42, sc: 0.78 },
      { file: 'env_sakura_bridge.glb', x: -4.6, z: -9.2, rotY: 1.15, sc: 0.78 },
    ],
    shipFile: null,
    ships: [],
  },
  wood: {
    statics: [
      { file: 'env_wood_palace.glb', x: -10.8, z: 3.6, rotY: 0.95, sc: 0.95 },
      { file: 'env_wood_palace.glb', x: 3.6, z: -10.8, rotY: -0.65, sc: 0.95 },
      { file: 'env_wood_palace.glb', x: -8.6, z: -8.4, rotY: 0.78, sc: 0.90 },
    ],
    shipFile: 'env_wood_dragonboat.glb',
    ships: [
      { rad: 9.18, ang0: 2.40, spd: 0.030, sc: 0.95 },
      { rad: 9.28, ang0: 3.92, spd: -0.022, sc: 1.02 },
      { rad: 9.20, ang0: 5.20, spd: 0.026, sc: 0.92 },
    ],
  },
  ocean: {
    statics: [
      { file: 'env_ocean_karst.glb', x: -10.8, z: 3.5, rotY: 0.72, sc: 0.96 },
      { file: 'env_ocean_karst.glb', x: 3.5, z: -10.8, rotY: -0.82, sc: 0.96 },
      { file: 'env_ocean_karst.glb', x: -8.6, z: -8.4, rotY: 0.78, sc: 0.92 },
    ],
    shipFile: 'env_ocean_junk.glb',
    ships: [
      { rad: 9.18, ang0: 2.30, spd: 0.031, sc: 0.94 },
      { rad: 9.28, ang0: 3.80, spd: -0.023, sc: 1.00 },
      { rad: 9.20, ang0: 5.30, spd: 0.027, sc: 0.92 },
    ],
  },
};

function styleBackdropGlb(root, themeKey) {
  const night = themeKey === 'midnight' || themeKey === 'ocean';
  toWlop(root, {
    rim: 0.58,
    rimPow: 2.5,
    shadow: 0.30,
    metalNames: ['Gold', 'Brass', 'Bronze'],
    clearcoatNames: ['Glass', 'Water'],
  });
  root.traverse((o) => {
    if (!o.isMesh) return;
    // Các quần thể kiến trúc & thuyền ở bán kính r=9..11 nằm ngoài shadow frustum [-8.2, 8.2] -> tắt castShadow/receiveShadow để cắt hàng nghìn draw-call shadow thừa mỗi frame!
    o.castShadow = false;
    o.receiveShadow = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((mt) => {
      if (!mt) return;
      if (mt.name === 'Mat_Theme_Glow' || mt.name === 'Mat_Lantern_Glow') {
        mt.emissiveIntensity = night ? 1.25 : 0.85;
      }
    });
  });
  return root;
}

// ======================= 1) Hệ thống Vòng Sóng Rẽ Nước (Pooled InstancedMesh) =======================
function buildWaterWakes() {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    map: wakeRingTex(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.92,
  });
  wakeMesh = new THREE.InstancedMesh(geo, mat, MAX_WAKES);
  wakeMesh.name = 'waterWakes';
  wakeMesh.frustumCulled = false;
  wakeMesh.renderOrder = -420;
  wakeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  wakeSlots = [];
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const black = new THREE.Color(0x000000);
  for (let i = 0; i < MAX_WAKES; i++) {
    wakeSlots.push({
      active: false, x: 0, z: 0, age: 0, life: 3.0,
      startSc: 0.5, endSc: 2.4, rot: 0, sx: 0.88, sz: 1.18, alpha: 0.72,
    });
    wakeMesh.setMatrixAt(i, zeroMat);
    wakeMesh.setColorAt(i, black);
  }
  wakeMesh.instanceMatrix.needsUpdate = true;
  if (wakeMesh.instanceColor) wakeMesh.instanceColor.needsUpdate = true;
  sanctumGrp.add(wakeMesh);

  // Thiết lập danh sách nguồn phát sóng theo từng theme
  Object.keys(DIORAMA_LAYOUT).forEach((k) => {
    const cfg = DIORAMA_LAYOUT[k];
    if (cfg.ships.length) {
      wakeEmitters[k] = cfg.ships.map((sp, idx) => ({
        kind: 'ship',
        rad: sp.rad, ang0: sp.ang0, spd: sp.spd, sc: sp.sc,
        accum: idx * 0.14, interval: 0.36,
      }));
    } else {
      // Sakura (không có thuyền): 3 dòng cánh hoa & gợn nước lan tỏa dưới cầu và quanh hồ sen
      wakeEmitters[k] = [
        { kind: 'current', rad: 8.65, ang0: 2.15, spd: 0.042, sc: 0.82, accum: 0.0, interval: 0.44 },
        { kind: 'current', rad: 9.15, ang0: 3.90, spd: -0.036, sc: 0.86, accum: 0.16, interval: 0.46 },
        { kind: 'current', rad: 8.85, ang0: 5.45, spd: 0.038, sc: 0.80, accum: 0.31, interval: 0.48 },
      ];
    }
  });
}

function spawnWakeRing(x, z, heading, startSc, endSc, life, alpha, sx = 0.88, sz = 1.18, initialAge = 0) {
  const slot = wakeSlots[wakeCursor];
  wakeCursor = (wakeCursor + 1) % MAX_WAKES;
  slot.active = true;
  slot.x = x;
  slot.z = z;
  slot.age = initialAge;
  slot.life = life;
  slot.startSc = startSc;
  slot.endSc = endSc;
  slot.rot = heading;
  slot.sx = sx;
  slot.sz = sz;
  slot.alpha = alpha;
}

function prewarmWakes(themeKey, t) {
  for (let i = 0; i < MAX_WAKES; i++) wakeSlots[i].active = false;
  wakeCursor = 0;
  const emitters = wakeEmitters[themeKey] || [];
  const life = themeKey === 'sakura' ? 3.4 : 3.2;
  for (let e = 0; e < emitters.length; e++) {
    const em = emitters[e];
    const steps = 6;
    for (let s = 0; s < steps; s++) {
      const backAge = (s + 0.35) * (life / steps);
      const tPast = t - backAge;
      const a = em.ang0 + tPast * em.spd;
      const x = Math.cos(a) * em.rad;
      const z = Math.sin(a) * em.rad;
      const vx = -Math.sin(a) * em.spd;
      const vz = Math.cos(a) * em.spd;
      const len = Math.hypot(vx, vz) || 1;
      const stern = em.kind === 'ship' ? 0.68 * em.sc : 0.0;
      const heading = Math.atan2(vx, vz);
      spawnWakeRing(
        x - (vx / len) * stern,
        z - (vz / len) * stern,
        heading,
        em.kind === 'ship' ? 0.52 * em.sc : 0.38,
        em.kind === 'ship' ? 2.55 * em.sc : 2.05,
        life,
        em.kind === 'ship' ? 0.68 : 0.56,
        em.kind === 'ship' ? 0.86 : 1.0,
        em.kind === 'ship' ? 1.22 : 1.0,
        backAge
      );
    }
  }
}

// ======================= 2) Đàn Chim / Hạc Tiên / Phượng Hoàng 3D vỗ cánh =======================
let birdGeos = null;
function buildBirdGeometries() {
  if (birdGeos) return birdGeos;

  // Thân hạc thon mượt + cổ vươn thanh thoát + mỏ + đuôi xòe rẻ quạt (có vertex color gradient)
  const buildBody = () => {
    const pos = [];
    const cols = [];
    const pushTri = (a, b, c, ca, cb, cc) => {
      pos.push(...a, ...b, ...c);
      cols.push(...ca, ...cb, ...cc);
    };
    const cCore = [0.88, 0.88, 0.90];
    const cTip = [1.0, 1.0, 1.0];
    const cAccent = [1.0, 0.95, 0.82];

    // Các tiết diện dọc trục Z (đuôi -> thân -> cổ -> đầu -> mỏ)
    const rings = [
      { z: -0.22, y: 0.01, rx: 0.028, ry: 0.022, col: cTip },
      { z: -0.08, y: 0.00, rx: 0.082, ry: 0.068, col: cCore },
      { z: 0.08, y: 0.008, rx: 0.088, ry: 0.072, col: cCore },
      { z: 0.20, y: 0.032, rx: 0.044, ry: 0.040, col: cTip },
      { z: 0.34, y: 0.086, rx: 0.024, ry: 0.024, col: cTip },
      { z: 0.42, y: 0.095, rx: 0.032, ry: 0.030, col: cAccent },
      { z: 0.54, y: 0.082, rx: 0.006, ry: 0.005, col: cAccent },
    ];
    const segs = 8;
    const ringPts = rings.map((r) => {
      const pts = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push([Math.cos(a) * r.rx, r.y + Math.sin(a) * r.ry, r.z]);
      }
      return { pts, col: r.col };
    });
    for (let k = 0; k < ringPts.length - 1; k++) {
      const A = ringPts[k], B = ringPts[k + 1];
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        pushTri(A.pts[i], B.pts[i], B.pts[j], A.col, B.col, B.col);
        pushTri(A.pts[i], B.pts[j], A.pts[j], A.col, B.col, A.col);
      }
    }
    // Đuôi rẻ quạt thanh mảnh bay lượn phía sau (-Z)
    const tRoot = [0, 0.012, -0.18];
    const tL = [-0.17, 0.042, -0.49];
    const tML = [-0.065, 0.028, -0.44];
    const tM = [0, 0.022, -0.52];
    const tMR = [0.065, 0.028, -0.44];
    const tR = [0.17, 0.042, -0.49];
    pushTri(tRoot, tL, tML, cCore, cAccent, cTip);
    pushTri(tRoot, tML, tM, cCore, cTip, cAccent);
    pushTri(tRoot, tM, tMR, cCore, cAccent, cTip);
    pushTri(tRoot, tMR, tR, cCore, cTip, cAccent);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.computeVertexNormals();
    return g;
  };

  // Cánh lượn hình trăng khuyết (side = +1 cánh trái, -1 cánh phải) với lông đầu cánh mềm
  const buildWing = (sign) => {
    const pos = [];
    const cols = [];
    const pushTri = (a, b, c, ca, cb, cc) => {
      if (sign > 0) {
        pos.push(...a, ...b, ...c);
        cols.push(...ca, ...cb, ...cc);
      } else {
        pos.push(...a, ...c, ...b);
        cols.push(...ca, ...cc, ...cb);
      }
    };
    const stations = [
      { x: 0.00, zLead: 0.13, zMid: -0.02, zTrail: -0.20, yLead: 0.018, yMid: 0.032, yTrail: 0.002, t: 0.0 },
      { x: 0.21, zLead: 0.18, zMid: 0.01, zTrail: -0.25, yLead: 0.038, yMid: 0.056, yTrail: 0.016, t: 0.28 },
      { x: 0.44, zLead: 0.15, zMid: -0.03, zTrail: -0.28, yLead: 0.046, yMid: 0.064, yTrail: 0.022, t: 0.56 },
      { x: 0.66, zLead: 0.04, zMid: -0.10, zTrail: -0.27, yLead: 0.040, yMid: 0.054, yTrail: 0.024, t: 0.80 },
      { x: 0.88, zLead: -0.16, zMid: -0.21, zTrail: -0.28, yLead: 0.052, yMid: 0.056, yTrail: 0.048, t: 1.0 },
    ];
    const colAt = (t) => [
      0.86 + 0.14 * t,
      0.85 + 0.15 * t,
      0.84 + 0.16 * t,
    ];
    for (let i = 0; i < stations.length - 1; i++) {
      const s0 = stations[i], s1 = stations[i + 1];
      const c0 = colAt(s0.t), c1 = colAt(s1.t);
      const l0 = [s0.x * sign, s0.yLead, s0.zLead];
      const m0 = [s0.x * sign, s0.yMid, s0.zMid];
      const r0 = [s0.x * sign, s0.yTrail, s0.zTrail];
      const l1 = [s1.x * sign, s1.yLead, s1.zLead];
      const m1 = [s1.x * sign, s1.yMid, s1.zMid];
      const r1 = [s1.x * sign, s1.yTrail, s1.zTrail];
      pushTri(l0, m0, l1, c0, c0, c1);
      pushTri(m0, m1, l1, c0, c1, c1);
      pushTri(m0, r0, m1, c0, c0, c1);
      pushTri(r0, r1, m1, c0, c1, c1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.computeVertexNormals();
    return g;
  };

  birdGeos = {
    body: buildBody(),
    wingL: buildWing(1),
    wingR: buildWing(-1),
  };
  return birdGeos;
}

const BIRD_THEME_STYLES = {
  midnight: {
    body: '#f7efd8', wing: '#fff5da', emissive: '#ffd275', emissiveIntensity: 0.72,
    rimTint: '#ffe59c', metalness: 0.34, roughness: 0.30,
  },
  sakura: {
    body: '#fff5f9', wing: '#ffe3ef', emissive: '#ffaac9', emissiveIntensity: 0.62,
    rimTint: '#ffdce8', metalness: 0.22, roughness: 0.32,
  },
  wood: {
    body: '#cf2b1d', wing: '#ffc94d', emissive: '#ff9626', emissiveIntensity: 0.86,
    rimTint: '#ffe07d', metalness: 0.42, roughness: 0.28,
  },
  ocean: {
    body: '#e6ffff', wing: '#b8faf5', emissive: '#6ef2e8', emissiveIntensity: 0.78,
    rimTint: '#b8ffff', metalness: 0.28, roughness: 0.24,
  },
};

function buildThemeFlock(themeKey, wg, rand) {
  const geos = buildBirdGeometries();
  const st = BIRD_THEME_STYLES[themeKey];
  const bodyMat = wlop(st.body, {
    emissive: col(st.emissive),
    emissiveIntensity: st.emissiveIntensity,
    metalness: st.metalness,
    roughness: st.roughness,
    rim: 1.15,
    rimTint: st.rimTint,
    vertexColors: true,
    side: THREE.DoubleSide,
    shared: false,
  });
  const wingMat = wlop(st.wing, {
    emissive: col(st.emissive),
    emissiveIntensity: st.emissiveIntensity * 1.12,
    metalness: st.metalness + 0.08,
    roughness: st.roughness * 0.9,
    rim: 1.25,
    rimTint: st.rimTint,
    vertexColors: true,
    side: THREE.DoubleSide,
    shared: false,
  });

  // 7 chim / hạc tiên mỗi theme chia thành 2 đàn bay vòng quanh các kỳ quan nền xa (-X / -Z)
  // (luôn giữ x <= -6.2 hoặc z <= -6.2, không bao giờ cắt ngang bàn cờ hay hành lang máy quay phía trước)
  const flockDefs = [
    // Đàn A: 4 con bay đội hình chữ V quanh kỳ quan bên trái & chính giữa phía xa (x luôn <= -6.2)
    { cx: -10.2, cz: -3.0, rx: 3.6, rz: 5.6, baseY: 2.75, ang0: 1.28, spd: 0.26, sc: 0.84, bobAmp: 0.22, flapSpd: 5.4 },
    { cx: -10.2, cz: -3.0, rx: 3.9, rz: 6.0, baseY: 2.95, ang0: 1.12, spd: 0.26, sc: 0.76, bobAmp: 0.20, flapSpd: 5.7 },
    { cx: -10.2, cz: -3.0, rx: 3.2, rz: 5.2, baseY: 2.58, ang0: 1.04, spd: 0.26, sc: 0.74, bobAmp: 0.18, flapSpd: 5.9 },
    { cx: -10.2, cz: -3.0, rx: 4.0, rz: 6.2, baseY: 3.18, ang0: 0.90, spd: 0.26, sc: 0.70, bobAmp: 0.22, flapSpd: 6.1 },
    // Đàn B: 3 con bay ngược chiều quanh kỳ quan bên phải & chính giữa phía xa (z luôn <= -6.2)
    { cx: -3.0, cz: -10.2, rx: 5.6, rz: 3.6, baseY: 2.62, ang0: 0.24, spd: -0.24, sc: 0.80, bobAmp: 0.20, flapSpd: 5.2 },
    { cx: -3.0, cz: -10.2, rx: 6.1, rz: 3.9, baseY: 2.86, ang0: 0.40, spd: -0.24, sc: 0.72, bobAmp: 0.19, flapSpd: 5.6 },
    { cx: -3.0, cz: -10.2, rx: 5.2, rz: 3.2, baseY: 2.48, ang0: 0.52, spd: -0.24, sc: 0.68, bobAmp: 0.18, flapSpd: 6.0 },
  ];

  const list = [];
  flockDefs.forEach((d, idx) => {
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    root.scale.setScalar(d.sc);

    const body = new THREE.Mesh(geos.body, bodyMat);
    const wingL = new THREE.Mesh(geos.wingL, wingMat);
    wingL.position.set(0.055, 0.022, 0.04);
    const wingR = new THREE.Mesh(geos.wingR, wingMat);
    wingR.position.set(-0.055, 0.022, 0.04);

    root.add(body, wingL, wingR);
    wg.add(root);

    list.push({
      root, body, wingL, wingR,
      cx: d.cx, cz: d.cz, rx: d.rx, rz: d.rz, baseY: d.baseY,
      ang0: d.ang0 + idx * 0.04,
      spd: d.spd,
      bobAmp: d.bobAmp,
      bobPh: rand() * Math.PI * 2,
      flapSpd: d.flapSpd,
      flapPh: rand() * Math.PI * 2,
      lastFlap: 0,
      lastYaw: 0,
    });
  });
  themeFlocks[themeKey] = list;
}

// ======================= 3A) Midnight: Vòng Thiên Văn Astrolabe 3D Thanh Mảnh & Sao Băng =======================
function buildMidnightFX(wg, rand) {
  // Vàng champagne cổ điển trong suốt nhẹ (opacity ~0.38–0.46) + bán kính dịu để tôn bàn cờ 3D ở tiền cảnh
  const goldOuterMat = wlop('#d9bc82', {
    metalness: 0.84, roughness: 0.26, emissive: col('#cfa454'), emissiveIntensity: 0.36,
    rim: 0.65, transparent: true, opacity: 0.46, depthWrite: false, shared: false,
  });
  const goldInnerMat = wlop('#ead3a2', {
    metalness: 0.78, roughness: 0.28, emissive: col('#dfb86c'), emissiveIntensity: 0.42,
    rim: 0.72, transparent: true, opacity: 0.42, depthWrite: false, shared: false,
  });
  const runeRingMat = new THREE.MeshBasicMaterial({
    color: '#e6ca8e',
    map: astrolabeHaloTex(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    opacity: 0.38,
  });

  const outerGeo = new THREE.TorusGeometry(1.76, 0.022, 10, 64);
  const midGeo = new THREE.TorusGeometry(1.32, 0.017, 10, 56);
  const nodeGeo = new THREE.OctahedronGeometry(0.060, 0);
  const runeGeo = new THREE.PlaneGeometry(2.64, 2.64);

  const citadelAnchors = [
    { x: -10.8, y: WATER_Y + 2.48, z: 3.6, sc: 0.92, spd: 0.24 },
    { x: 3.6, y: WATER_Y + 2.48, z: -10.8, sc: 0.92, spd: -0.22 },
    { x: -8.6, y: WATER_Y + 1.68, z: -8.4, sc: 1.00, spd: 0.20 },
  ];

  const astrolabes = [];
  citadelAnchors.forEach((anc, idx) => {
    const grp = new THREE.Group();
    grp.position.set(anc.x, anc.y, anc.z);
    grp.scale.setScalar(anc.sc);

    const outer = new THREE.Group();
    const outerRing = new THREE.Mesh(outerGeo, goldOuterMat);
    outerRing.rotation.x = Math.PI / 2;
    outer.add(outerRing);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const nd = new THREE.Mesh(nodeGeo, goldInnerMat);
      nd.position.set(Math.cos(a) * 1.76, 0, Math.sin(a) * 1.76);
      outer.add(nd);
    }
    outer.rotation.z = 0.22 * (idx % 2 === 0 ? 1 : -1);

    const mid = new THREE.Group();
    const midRing = new THREE.Mesh(midGeo, goldInnerMat);
    midRing.rotation.x = Math.PI / 2;
    mid.add(midRing);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const nd = new THREE.Mesh(nodeGeo, goldInnerMat);
      nd.scale.setScalar(0.8);
      nd.position.set(Math.cos(a) * 1.32, 0, Math.sin(a) * 1.32);
      mid.add(nd);
    }
    mid.rotation.x = 0.56;

    const rune = new THREE.Mesh(runeGeo, runeRingMat);
    rune.rotation.x = -Math.PI / 2;

    grp.add(outer, mid, rune);
    wg.add(grp);
    astrolabes.push({ grp, outer, mid, rune, baseY: anc.y, spd: anc.spd, ph: idx * 2.1 + rand() });
  });
  themeFX.midnight.astrolabes = astrolabes;

  // 4 Sao băng lướt vòng cung mềm mại ngang nền trời đêm xa
  const streakGeo = new THREE.PlaneGeometry(3.4, 0.19);
  const streakMat = new THREE.MeshBasicMaterial({
    color: '#f5e4bc',
    map: shootingStarTex(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    opacity: 0.72,
  });
  const headMat = new THREE.SpriteMaterial({
    map: glowTex(),
    color: '#faecc8',
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.76,
  });

  const meteorPaths = [
    { p0: [-13.2, 2.35, 1.8], pc: [-6.4, 2.55, -4.8], p1: [1.2, 1.55, -12.0], period: 5.2, dur: 2.1, off: 0.35 },
    { p0: [2.2, 2.40, -12.6], pc: [-4.8, 2.52, -5.8], p1: [-12.4, 1.50, 1.2], period: 6.0, dur: 2.3, off: 2.15 },
    { p0: [-11.5, 2.58, 3.2], pc: [-7.8, 2.35, -2.6], p1: [-3.2, 1.62, -9.2], period: 5.6, dur: 2.0, off: 3.70 },
    { p0: [3.4, 2.48, -10.4], pc: [-1.8, 2.28, -7.8], p1: [-8.2, 1.55, -3.6], period: 6.4, dur: 2.2, off: 4.85 },
  ];

  const meteors = meteorPaths.map((mp) => {
    const grp = new THREE.Group();
    const pA = new THREE.Mesh(streakGeo, streakMat);
    const pB = new THREE.Mesh(streakGeo, streakMat);
    pB.rotation.x = Math.PI / 2;
    const head = new THREE.Sprite(headMat);
    head.position.set(1.75, 0, 0);
    head.scale.set(0.55, 0.55, 1);
    grp.add(pA, pB, head);
    wg.add(grp);
    return {
      grp,
      p0: new THREE.Vector3(...mp.p0),
      pc: new THREE.Vector3(...mp.pc),
      p1: new THREE.Vector3(...mp.p1),
      period: mp.period,
      dur: mp.dur,
      off: mp.off,
      active: false,
    };
  });
  themeFX.midnight.meteors = meteors;
}

// ======================= 3B) Sakura: 2 Dải Xoắn Ốc Cánh Hoa Ngược Chiều & Cầu Đèn Lồng Nổi =======================
function buildSakuraPetal3DGeo() {
  // Cánh hoa anh đào 3D hơi khum mềm mại để lật sáng đẹp theo mọi góc xoắn
  const pos = new Float32Array([
    0.00, 0.00, -0.095,
    -0.072, 0.018, -0.01,
    0.00, 0.022, 0.015,
    0.072, 0.018, -0.01,
    -0.048, 0.004, 0.092,
    0.00, 0.008, 0.068,
    0.048, 0.004, 0.092,
  ]);
  const uv = new Float32Array([
    0.50, 0.04,
    0.12, 0.46,
    0.50, 0.56,
    0.88, 0.46,
    0.26, 0.96,
    0.50, 0.82,
    0.74, 0.96,
  ]);
  const idx = [0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2, 2, 5, 6, 2, 6, 3];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildHelixRibbonGeo(radiusBase, radiusAmp, yCenter, yAmp, turns, width, phaseOff) {
  const segs = 128;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const th = u * Math.PI * 2 + phaseOff;
    const r = radiusBase + Math.sin(th * 2.0 + phaseOff) * radiusAmp;
    const y = yCenter + Math.sin(th * turns + phaseOff) * yAmp;
    const x = Math.cos(th) * r;
    const z = Math.sin(th) * r;
    // Độ rộng mềm của dải lụa gió nghiêng theo chiều cao
    const tilt = Math.cos(th * turns + phaseOff) * 0.25;
    const hw = width * (0.65 + 0.35 * Math.sin(u * Math.PI * 4));
    pos.push(x * (1 - tilt * 0.03), y - hw, z * (1 - tilt * 0.03));
    pos.push(x * (1 + tilt * 0.03), y + hw, z * (1 + tilt * 0.03));
    uv.push(u * 4.0, 0);
    uv.push(u * 4.0, 1);
    if (i < segs) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildSakuraFX(wg, rand) {
  // 1) Hai dải lụa gió thanh mảnh xoay ngược chiều ôm gọn bên ngoài chu vi bàn cờ
  const ribbonTex = windRibbonTex();
  const ribMatA = new THREE.MeshBasicMaterial({
    color: '#f5aac9', map: ribbonTex, transparent: true, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, depthWrite: false, opacity: 0.18,
  });
  const ribMatB = new THREE.MeshBasicMaterial({
    color: '#f7d8e8', map: ribbonTex, transparent: true, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, depthWrite: false, opacity: 0.15,
  });
  const ribA = new THREE.Mesh(buildHelixRibbonGeo(10.05, 0.55, 0.32, 0.78, 2.0, 0.18, 0.0), ribMatA);
  const ribB = new THREE.Mesh(buildHelixRibbonGeo(9.48, 0.45, 0.48, 0.72, 3.0, 0.15, 1.8), ribMatB);
  ribA.renderOrder = 3;
  ribB.renderOrder = 3;
  wg.add(ribA, ribB);
  themeFX.sakura.ribbons = [
    { mesh: ribA, spd: 0.20, tex: ribbonTex },
    { mesh: ribB, spd: -0.17, tex: ribbonTex },
  ];

  // 2) 110 cánh hoa anh đào 3D cuốn thanh thoát dọc 2 dải ngoài chu vi bàn cờ
  const count = 110;
  const petalGeo = buildSakuraPetal3DGeo();
  const petalMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    map: particleTex('sakura'),
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    opacity: 0.78,
  });
  const petalInst = new THREE.InstancedMesh(petalGeo, petalMat, count);
  petalInst.frustumCulled = false;
  petalInst.renderOrder = 4;
  petalInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const palette = ['#ff9cc4', '#ffd8e9', '#fff4f9', '#ffb3d3', '#ffd2df'].map((h) => new THREE.Color(h));
  const pList = [];
  for (let i = 0; i < count; i++) {
    const dir = i % 2 === 0 ? 1 : -1; // 55 thuận chiều, 55 ngược chiều
    pList.push({
      dir,
      u0: (i / count) * Math.PI * 2 + rand() * 0.2,
      spd: dir * (0.24 + rand() * 0.12),
      rBase: dir > 0 ? 10.05 : 9.48,
      rAmp: dir > 0 ? 0.55 : 0.45,
      rJitter: (rand() - 0.5) * 0.72,
      yCenter: dir > 0 ? 0.32 : 0.48,
      yAmp: dir > 0 ? 0.78 : 0.72,
      yJitter: (rand() - 0.5) * 0.52,
      turns: dir > 0 ? 2.0 : 3.0,
      phOff: dir > 0 ? 0.0 : 1.8,
      rotSpd: 1.3 + rand() * 2.1,
      sw: rand() * Math.PI * 2,
      sc: 0.76 + rand() * 0.80,
    });
    petalInst.setColorAt(i, palette[i % palette.length]);
    petalInst.setMatrixAt(i, dummy.matrix);
  }
  petalInst.instanceMatrix.needsUpdate = true;
  if (petalInst.instanceColor) petalInst.instanceColor.needsUpdate = true;
  wg.add(petalInst);
  themeFX.sakura.petalInst = petalInst;
  themeFX.sakura.petals = pList;

  // 3) 14 Quả cầu đèn lồng hoa anh đào phát sáng dịu lơ lửng quanh rừng hoa & cầu gỗ
  const orbCount = 14;
  const orbGeo = new THREE.SphereGeometry(0.105, 12, 10);
  const orbMat = wlop('#f7d8e6', {
    emissive: col('#f28cb6'), emissiveIntensity: 1.05, roughness: 0.26, metalness: 0.1, rim: 0.9, shared: false,
  });
  const haloGeo = new THREE.PlaneGeometry(0.86, 0.86);
  const haloMat = new THREE.MeshBasicMaterial({
    color: '#f2aac8', map: glowTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.44,
  });
  const orbHalos = new THREE.InstancedMesh(haloGeo, haloMat, orbCount);
  orbHalos.frustumCulled = false;
  orbHalos.renderOrder = 5;
  orbHalos.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const orbs = [];
  for (let i = 0; i < orbCount; i++) {
    const a = (i / orbCount) * Math.PI * 2 + rand() * 0.22;
    const r = 8.1 + rand() * 3.1;
    let x0 = Math.cos(a) * r;
    let z0 = Math.sin(a) * r;
    if (Math.abs(x0) < 6.9 && Math.abs(z0) < 6.9) {
      const push = 7.1 / Math.max(Math.abs(x0), Math.abs(z0), 0.1);
      x0 *= push;
      z0 *= push;
    }
    const y0 = WATER_Y + 0.85 + rand() * 1.95;
    const mesh = new THREE.Mesh(orbGeo, orbMat);
    const sc = 0.78 + rand() * 0.52;
    mesh.scale.setScalar(sc);
    mesh.position.set(x0, y0, z0);
    wg.add(mesh);
    orbs.push({ mesh, x0, y0, z0, sc, ph: rand() * Math.PI * 2, spd: 0.45 + rand() * 0.45 });
    orbHalos.setMatrixAt(i, dummy.matrix);
  }
  orbHalos.instanceMatrix.needsUpdate = true;
  wg.add(orbHalos);
  themeFX.sakura.orbs = orbs;
  themeFX.sakura.orbHalos = orbHalos;
}

// ======================= 3C) Wood: Luồng Tàn Lửa Vàng & Khói Trầm Hương + Đèn Lồng Đu Đưa Trên Thuyền Rồng =======================
function buildWoodFX(wg, rand) {
  const palaceSources = [
    { x: -10.8, z: 3.6, r: 1.85 },
    { x: 3.6, z: -10.8, r: 1.85 },
    { x: -8.6, z: -8.4, r: 1.95 },
    { x: -9.4, z: -2.2, r: 1.25 },
    { x: -2.2, z: -9.4, r: 1.25 },
  ];

  // 1) 96 Hạt tàn lửa hoàng kim & tia trầm hương bốc xoáy quanh các hoàng cung
  const emberCount = 96;
  const emberGeo = new THREE.PlaneGeometry(0.14, 0.14);
  const emberMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    map: particleTex('wood'),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.94,
  });
  const emberInst = new THREE.InstancedMesh(emberGeo, emberMat, emberCount);
  emberInst.frustumCulled = false;
  emberInst.renderOrder = 5;
  emberInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const emberColors = ['#fff5be', '#ffc64a', '#ff8c2c', '#ffe285'].map((h) => new THREE.Color(h));
  const embers = [];
  for (let i = 0; i < emberCount; i++) {
    const src = palaceSources[i % palaceSources.length];
    const baseCol = emberColors[i % emberColors.length];
    embers.push({
      cx: src.x, cz: src.z,
      rad: 0.35 + rand() * src.r,
      ang0: rand() * Math.PI * 2,
      swirl: (rand() > 0.5 ? 1 : -1) * (0.45 + rand() * 0.65),
      y0: WATER_Y + 0.15,
      ySpan: 3.2 + rand() * 1.4,
      prog: rand(),
      spd: 0.14 + rand() * 0.15,
      sc: 0.55 + rand() * 1.05,
      twinkle: 3.5 + rand() * 4.5,
      ph: rand() * Math.PI * 2,
      baseCol,
    });
    emberInst.setColorAt(i, baseCol);
    emberInst.setMatrixAt(i, dummy.matrix);
  }
  emberInst.instanceMatrix.needsUpdate = true;
  if (emberInst.instanceColor) emberInst.instanceColor.needsUpdate = true;
  wg.add(emberInst);
  themeFX.wood.emberInst = emberInst;
  themeFX.wood.embers = embers;

  // 2) 24 Làn khói trầm hương ánh vàng uốn lượn bay lên quanh mái điện
  const incCount = 24;
  const incGeo = new THREE.PlaneGeometry(1.15, 1.55);
  const incMat = new THREE.MeshBasicMaterial({
    color: '#ffcf7d',
    map: incenseTex(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.34,
  });
  const incInst = new THREE.InstancedMesh(incGeo, incMat, incCount);
  incInst.frustumCulled = false;
  incInst.renderOrder = 4;
  incInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const incenses = [];
  const warmTint = new THREE.Color('#ffcf7d');
  for (let i = 0; i < incCount; i++) {
    const src = palaceSources[i % palaceSources.length];
    incenses.push({
      cx: src.x + (rand() - 0.5) * 1.4,
      cz: src.z + (rand() - 0.5) * 1.4,
      y0: WATER_Y + 0.45,
      ySpan: 3.4 + rand() * 1.0,
      prog: rand(),
      spd: 0.08 + rand() * 0.06,
      sc: 0.85 + rand() * 0.75,
      ph: rand() * Math.PI * 2,
    });
    incInst.setColorAt(i, warmTint);
    incInst.setMatrixAt(i, dummy.matrix);
  }
  incInst.instanceMatrix.needsUpdate = true;
  if (incInst.instanceColor) incInst.instanceColor.needsUpdate = true;
  wg.add(incInst);
  themeFX.wood.incenseInst = incInst;
  themeFX.wood.incenses = incenses;
}

let dragonLanternAssets = null;
function getDragonLanternAssets() {
  if (dragonLanternAssets) return dragonLanternAssets;
  dragonLanternAssets = {
    armGeo: new THREE.CylinderGeometry(0.012, 0.015, 0.24, 6),
    cordGeo: new THREE.CylinderGeometry(0.007, 0.007, 0.14, 5),
    bodyGeo: new THREE.SphereGeometry(0.115, 10, 8),
    capGeo: new THREE.CylinderGeometry(0.065, 0.065, 0.032, 8),
    tasselGeo: new THREE.ConeGeometry(0.032, 0.14, 6),
    bronzeMat: wlop('#6b3b1e', { metalness: 0.75, roughness: 0.34, shared: false }),
    goldMat: wlop('#f5cb5c', { metalness: 0.88, roughness: 0.22, emissive: col('#ffad33'), emissiveIntensity: 0.5, shared: false }),
    lanternMat: wlop('#ff542e', { emissive: col('#ff9e36'), emissiveIntensity: 1.65, roughness: 0.24, rim: 1.0, shared: false }),
    haloMat: new THREE.SpriteMaterial({
      map: glowTex(), color: '#ffc25c', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.72,
    }),
  };
  return dragonLanternAssets;
}

function attachDragonBoatLanterns(shipMesh, phase, localBox) {
  const A = getDragonLanternAssets();
  const sz = localBox.getSize(_tmpVecA);
  const ctr = localBox.getCenter(_tmpVecB);
  const alongZ = sz.z >= sz.x;
  const halfLen = (alongZ ? sz.z : sz.x) * 0.44;
  const topY = Math.max(0.45, localBox.max.y * 0.86);

  [-1, 1].forEach((end, i) => {
    const mount = new THREE.Group();
    if (alongZ) mount.position.set(ctr.x, topY, ctr.z + end * halfLen);
    else mount.position.set(ctr.x + end * halfLen, topY, ctr.z);

    const arm = new THREE.Mesh(A.armGeo, A.bronzeMat);
    arm.rotation.x = alongZ ? end * 0.55 : 0;
    arm.rotation.z = alongZ ? 0 : -end * 0.55;
    arm.position.set(alongZ ? 0 : end * 0.08, 0.08, alongZ ? end * 0.08 : 0);
    mount.add(arm);

    const pivot = new THREE.Group();
    pivot.position.set(alongZ ? 0 : end * 0.16, 0.16, alongZ ? end * 0.16 : 0);

    const cord = new THREE.Mesh(A.cordGeo, A.goldMat);
    cord.position.y = -0.07;

    const lantern = new THREE.Mesh(A.bodyGeo, A.lanternMat);
    lantern.scale.set(0.84, 1.24, 0.84);
    lantern.position.y = -0.24;

    const capTop = new THREE.Mesh(A.capGeo, A.goldMat);
    capTop.position.y = -0.11;
    const capBot = new THREE.Mesh(A.capGeo, A.goldMat);
    capBot.position.y = -0.37;

    const tassel = new THREE.Mesh(A.tasselGeo, A.goldMat);
    tassel.rotation.x = Math.PI;
    tassel.position.y = -0.46;

    const halo = new THREE.Sprite(A.haloMat);
    halo.position.y = -0.24;
    halo.scale.set(0.68, 0.68, 1);

    pivot.add(cord, lantern, capTop, capBot, tassel, halo);
    mount.add(pivot);
    shipMesh.add(mount);

    themeFX.wood.dragonLanterns.push({
      pivot, halo,
      ph: phase + i * 1.9,
      ampZ: 0.26,
      ampX: 0.14,
    });
  });
}

// ======================= 3D) Ocean: Cá Koi Linh Hồn & Cá Đuối Manta Phát Sáng Lượn Số 8 =======================
let oceanSwimmerGeos = null;
function buildOceanSwimmerGeos() {
  if (oceanSwimmerGeos) return oceanSwimmerGeos;

  // Thân cá Koi thon dài duyên dáng dọc trục Z (+Z là đầu, -Z là gốc đuôi)
  const buildKoiBody = () => {
    const pos = [], cols = [];
    const pushTri = (a, b, c, ca, cb, cc) => { pos.push(...a, ...b, ...c); cols.push(...ca, ...cb, ...cc); };
    const rings = [
      { z: 0.44, rx: 0.015, ry: 0.012, col: [1.0, 1.0, 1.0] },
      { z: 0.32, rx: 0.105, ry: 0.055, col: [0.95, 1.0, 1.0] },
      { z: 0.12, rx: 0.145, ry: 0.072, col: [0.82, 0.98, 1.0] },
      { z: -0.12, rx: 0.112, ry: 0.058, col: [0.76, 0.96, 1.0] },
      { z: -0.34, rx: 0.055, ry: 0.036, col: [0.90, 1.0, 1.0] },
      { z: -0.48, rx: 0.018, ry: 0.018, col: [1.0, 1.0, 1.0] },
    ];
    const segs = 10;
    const pts = rings.map((r) => {
      const a = [];
      for (let i = 0; i < segs; i++) {
        const th = (i / segs) * Math.PI * 2;
        a.push([Math.cos(th) * r.rx, Math.sin(th) * r.ry, r.z]);
      }
      return { pts: a, col: r.col };
    });
    for (let k = 0; k < pts.length - 1; k++) {
      const A = pts[k], B = pts[k + 1];
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        pushTri(A.pts[i], B.pts[j], B.pts[i], A.col, B.col, B.col);
        pushTri(A.pts[i], A.pts[j], B.pts[j], A.col, A.col, B.col);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.computeVertexNormals();
    return g;
  };

  // Vây ngực lụa phát sáng (dùng UV trực tiếp của spiritFinTex)
  const buildFin = (w, len) => {
    const g = new THREE.PlaneGeometry(w, len, 2, 2);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, -len * 0.45);
    return g;
  };

  // Cánh cá đuối Manta hình lưỡi liềm thanh thoát (sign = +1 trái, -1 phải)
  const buildMantaWing = (sign) => {
    const pos = [], cols = [];
    const pushTri = (a, b, c, ca, cb, cc) => {
      if (sign > 0) { pos.push(...a, ...b, ...c); cols.push(...ca, ...cb, ...cc); }
      else { pos.push(...a, ...c, ...b); cols.push(...ca, ...cc, ...cb); }
    };
    const st = [
      { x: 0.00, zL: 0.36, zT: -0.34, y: 0.025, t: 0.0 },
      { x: 0.28, zL: 0.28, zT: -0.26, y: 0.018, t: 0.35 },
      { x: 0.62, zL: 0.06, zT: -0.20, y: 0.010, t: 0.72 },
      { x: 0.92, zL: -0.22, zT: -0.28, y: 0.024, t: 1.0 },
    ];
    const colAt = (t) => [0.74 + 0.26 * t, 0.95 + 0.05 * t, 1.0];
    for (let i = 0; i < st.length - 1; i++) {
      const a = st[i], b = st[i + 1];
      const ca = colAt(a.t), cb = colAt(b.t);
      const l0 = [a.x * sign, a.y, a.zL], r0 = [a.x * sign, a.y * 0.5, a.zT];
      const l1 = [b.x * sign, b.y, b.zL], r1 = [b.x * sign, b.y * 0.5, b.zT];
      pushTri(l0, r0, l1, ca, ca, cb);
      pushTri(r0, r1, l1, ca, cb, cb);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.computeVertexNormals();
    return g;
  };

  oceanSwimmerGeos = {
    koiBody: buildKoiBody(),
    pectoralFin: buildFin(0.36, 0.44),
    tail1: buildFin(0.24, 0.32),
    tail2: buildFin(0.38, 0.42),
    tail3: buildFin(0.56, 0.54),
    mantaBody: new THREE.SphereGeometry(0.24, 12, 8),
    mantaWingL: buildMantaWing(1),
    mantaWingR: buildMantaWing(-1),
    whip1: buildFin(0.11, 0.48),
    whip2: buildFin(0.06, 0.52),
  };
  oceanSwimmerGeos.mantaBody.scale(1.0, 0.24, 1.75);
  return oceanSwimmerGeos;
}

function buildOceanFX(wg, rand) {
  const G = buildOceanSwimmerGeos();
  const finTex = spiritFinTex();

  const bodyMat = wlop('#b8fff8', {
    emissive: col('#4ff0e6'),
    emissiveIntensity: 1.32,
    roughness: 0.16,
    metalness: 0.12,
    rim: 1.25,
    rimTint: '#d4ffff',
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    vertexColors: true,
    side: THREE.DoubleSide,
    shared: false,
  });
  const mantaBodyMat = wlop('#9ef7f2', {
    emissive: col('#3ee3e8'),
    emissiveIntensity: 1.22,
    roughness: 0.18,
    metalness: 0.15,
    rim: 1.30,
    rimTint: '#c8ffff',
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
    side: THREE.DoubleSide,
    shared: false,
  });
  const finMat = new THREE.MeshBasicMaterial({
    color: '#9cfaf5',
    map: finTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    opacity: 0.72,
  });

  // 6 sinh vật linh hồn (4 Cá Koi + 2 Cá Đuối Manta) lượn số 8 trên các vịnh nước trống quanh bàn cờ
  const specs = [
    { kind: 'koi', cx: 8.2, cz: 1.4, ax: 2.05, az: 1.45, rot: Math.PI / 2, spd: 0.34, sc: 1.08, ph: 0.3 },
    { kind: 'koi', cx: 1.4, cz: 8.2, ax: 2.05, az: 1.45, rot: 0.0, spd: -0.32, sc: 1.04, ph: 1.9 },
    { kind: 'manta', cx: -8.3, cz: -2.0, ax: 1.95, az: 1.32, rot: Math.PI / 2, spd: 0.25, sc: 1.02, ph: 3.1 },
    { kind: 'manta', cx: -2.0, cz: -8.3, ax: 1.95, az: 1.32, rot: 0.0, spd: -0.24, sc: 0.98, ph: 4.5 },
    { kind: 'koi', cx: -7.4, cz: 7.5, ax: 1.75, az: 1.25, rot: -Math.PI / 4, spd: 0.36, sc: 0.94, ph: 2.4 },
    { kind: 'koi', cx: 7.5, cz: -7.4, ax: 1.75, az: 1.25, rot: -Math.PI / 4, spd: -0.35, sc: 0.96, ph: 5.2 },
  ];

  // Vầng ánh sáng ngọc lam lướt dưới mặt nước theo từng sinh vật
  const shimGeo = new THREE.PlaneGeometry(1.8, 2.6);
  shimGeo.rotateX(-Math.PI / 2);
  const shimMat = new THREE.MeshBasicMaterial({
    color: '#6af5ee',
    map: glowTex(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.42,
  });
  const shimmerInst = new THREE.InstancedMesh(shimGeo, shimMat, specs.length);
  shimmerInst.frustumCulled = false;
  shimmerInst.renderOrder = -410;
  shimmerInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const swimmers = specs.map((sp, idx) => {
    const root = new THREE.Group();
    root.scale.setScalar(sp.sc);

    let parts;
    if (sp.kind === 'koi') {
      const body = new THREE.Mesh(G.koiBody, bodyMat);
      const finL = new THREE.Mesh(G.pectoralFin, finMat);
      finL.position.set(0.11, 0.0, 0.14);
      finL.rotation.y = -0.82;
      const finR = new THREE.Mesh(G.pectoralFin, finMat);
      finR.position.set(-0.11, 0.0, 0.14);
      finR.rotation.y = 0.82;

      const tail1 = new THREE.Group();
      tail1.position.set(0, 0.0, -0.44);
      tail1.add(new THREE.Mesh(G.tail1, finMat));

      const tail2 = new THREE.Group();
      tail2.position.set(0, 0.0, -0.28);
      tail2.add(new THREE.Mesh(G.tail2, finMat));
      tail1.add(tail2);

      const tail3 = new THREE.Group();
      tail3.position.set(0, 0.0, -0.34);
      tail3.add(new THREE.Mesh(G.tail3, finMat));
      tail2.add(tail3);

      root.add(body, finL, finR, tail1);
      parts = { finL, finR, tail1, tail2, tail3 };
    } else {
      const body = new THREE.Mesh(G.mantaBody, mantaBodyMat);
      const wingL = new THREE.Mesh(G.mantaWingL, bodyMat);
      wingL.position.set(0.08, 0.0, 0.02);
      const wingR = new THREE.Mesh(G.mantaWingR, bodyMat);
      wingR.position.set(-0.08, 0.0, 0.02);

      const tail1 = new THREE.Group();
      tail1.position.set(0, 0.0, -0.38);
      tail1.add(new THREE.Mesh(G.whip1, finMat));

      const tail2 = new THREE.Group();
      tail2.position.set(0, 0.0, -0.42);
      tail2.add(new THREE.Mesh(G.whip2, finMat));
      tail1.add(tail2);

      root.add(body, wingL, wingR, tail1);
      parts = { wingL, wingR, tail1, tail2 };
    }

    wg.add(root);
    shimmerInst.setMatrixAt(idx, dummy.matrix);
    return {
      ...sp,
      root,
      parts,
      swimSpd: sp.kind === 'koi' ? (5.2 + rand() * 1.4) : (2.6 + rand() * 0.6),
      swimPh: rand() * Math.PI * 2,
      lastYaw: 0,
    };
  });

  shimmerInst.instanceMatrix.needsUpdate = true;
  wg.add(shimmerInst);
  themeFX.ocean.swimmers = swimmers;
  themeFX.ocean.shimmerInst = shimmerInst;
}

// ======================= 3E) Cosmos: Tinh Không Vũ Trụ 3D (860 Sao, 4 Chòm Sao, 3 Hành Tinh, Tiểu Hành Tinh & Sao Chổi) =======================
function createRadialRingGeo(innerR, outerR, segs = 96) {
  const geo = new THREE.RingGeometry(innerR, outerR, segs, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const span = Math.max(0.001, outerR - innerR);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const r = Math.hypot(x, y);
    const u = Math.max(0, Math.min(1, (r - innerR) / span));
    const v = Math.atan2(y, x) / (Math.PI * 2) + 0.5;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geo;
}

function createCrystalShardGeo() {
  // Mảnh pha lê / tiểu hành tinh 6 cạnh nhọn 2 đầu vát mặt bất đối xứng tự nhiên
  const pos = [];
  const pushTri = (a, b, c) => pos.push(...a, ...b, ...c);
  const top = [0.02, 0.34, -0.01];
  const bot = [-0.02, -0.30, 0.02];
  const segs = 6;
  const ringHi = [];
  const ringLo = [];
  const radiiHi = [0.16, 0.13, 0.18, 0.14, 0.17, 0.12];
  const radiiLo = [0.13, 0.17, 0.12, 0.16, 0.13, 0.15];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    ringHi.push([Math.cos(a) * radiiHi[i], 0.08 + (i % 2) * 0.03, Math.sin(a) * radiiHi[i]]);
    ringLo.push([Math.cos(a + 0.22) * radiiLo[i], -0.09 - ((i + 1) % 2) * 0.03, Math.sin(a + 0.22) * radiiLo[i]]);
  }
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    pushTri(top, ringHi[j], ringHi[i]);
    pushTri(ringHi[i], ringHi[j], ringLo[j]);
    pushTri(ringHi[i], ringLo[j], ringLo[i]);
    pushTri(bot, ringLo[i], ringLo[j]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function buildCosmosWorld(wg, rand) {
  // 1) Trường sao 3D lấp lánh 860 ngôi sao bao phủ cầu 360° (cả phía trên lẫn vực sâu dưới bàn cờ)
  const starCount = 860;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const starSize = new Float32Array(starCount);
  const starPhase = new Float32Array(starCount);
  const starSpeed = new Float32Array(starCount);
  const spectral = [
    new THREE.Color('#ffffff'),
    new THREE.Color('#8ff2ff'),
    new THREE.Color('#ffe5a4'),
    new THREE.Color('#cbb6ff'),
    new THREE.Color('#bfe3ff'),
  ];
  for (let i = 0; i < starCount; i++) {
    const u = rand() * 2 - 1;
    const th = rand() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const r = 24 + rand() * 34;
    starPos[i * 3] = r * s * Math.cos(th);
    starPos[i * 3 + 1] = r * u;
    starPos[i * 3 + 2] = r * s * Math.sin(th);
    const c = spectral[i % spectral.length];
    const dim = 0.72 + rand() * 0.28;
    starCol[i * 3] = c.r * dim;
    starCol[i * 3 + 1] = c.g * dim;
    starCol[i * 3 + 2] = c.b * dim;
    starSize[i] = rand() > 0.86 ? (5.2 + rand() * 3.4) : (2.1 + rand() * 2.5);
    starPhase[i] = rand() * Math.PI * 2;
    starSpeed[i] = 1.1 + rand() * 2.6;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starCol, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
  starGeo.setAttribute('aSpeed', new THREE.BufferAttribute(starSpeed, 1));

  const starMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(1.5, window.devicePixelRatio || 1) },
    },
    vertexShader: /* glsl */`
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = aColor;
        vTwinkle = 0.50 + 0.50 * sin(uTime * aSpeed + aPhase);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        float sz = aSize * (0.78 + 0.34 * vTwinkle) * uPixelRatio;
        gl_PointSize = clamp(sz * (34.0 / max(-mvPos.z, 1.0)), 1.6, 16.0);
        gl_Position = projectionMatrix * mvPos;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        if (d > 0.5) discard;
        float core = exp(-d * d * 26.0);
        float halo = exp(-d * 5.2) * 0.44;
        float spike = (exp(-abs(p.x) * 26.0) * exp(-abs(p.y) * 5.5) + exp(-abs(p.y) * 26.0) * exp(-abs(p.x) * 5.5)) * 0.26;
        float a = clamp(core + halo + spike, 0.0, 1.0) * (0.46 + 0.54 * vTwinkle);
        gl_FragColor = vec4(vColor * (0.86 + 0.42 * core), a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const starField = new THREE.Points(starGeo, starMat);
  starField.name = 'cosmosStarfield';
  starField.frustumCulled = false;
  starField.renderOrder = -600;
  wg.add(starField);
  themeFX.cosmos.starField = starField;
  themeFX.cosmos.starMat = starMat;
  themeFX.cosmos.starCount = starCount;

  // 2) 4 Chòm sao thần thoại 3D phát sáng nằm gọn trong các khoảng trống thiên hà quanh bàn cờ
  const starSpriteTex = cosmosStarTex();
  const cCyan = new THREE.Color('#76f2ff');
  const cGold = new THREE.Color('#f4d27c');
  const eRBase = new THREE.Vector3(0.7071, 0, -0.7071);
  const eUBase = new THREE.Vector3(-0.4662, 0.7518, -0.4662).normalize();
  const eNBase = new THREE.Vector3().crossVectors(eRBase, eUBase).normalize();

  const constellationDefs = [
    {
      name: 'celestial_dragon', // Thanh Long uốn lượn phía trên-trái bầu trời xa
      anchor: [-11.4, -2.0, -4.4],
      scale: 0.92,
      twist: 0.14,
      stars: [
        [-2.2, 0.15, 0.25, 1.05, true],
        [-1.4, 0.65, -0.15, 0.92, false],
        [-0.45, 0.42, 0.30, 1.15, true],
        [0.45, -0.10, -0.20, 0.95, false],
        [1.25, 0.35, 0.22, 1.08, true],
        [1.95, 0.78, -0.18, 0.88, false],
        [2.45, 0.48, 0.12, 0.84, false],
      ],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [4, 6]],
    },
    {
      name: 'imperial_crown', // Vương Miện Tinh Tú phía trên-phải bầu trời xa
      anchor: [-4.4, -2.0, -11.4],
      scale: 0.88,
      twist: -0.12,
      stars: [
        [-1.85, -0.25, 0.18, 0.92, false],
        [-1.05, 0.52, -0.22, 1.04, true],
        [0.0, 0.92, 0.32, 1.24, true],
        [1.05, 0.52, -0.18, 1.04, true],
        [1.85, -0.25, 0.22, 0.92, false],
        [0.0, -0.35, -0.10, 0.96, false],
      ],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 4], [2, 5]],
    },
    {
      name: 'orion_hunter', // Lạp Hộ ở vực sâu vũ trụ phía dưới-phải bên dưới bàn cờ nổi
      anchor: [6.4, -4.1, -6.6],
      scale: 0.82,
      twist: 0.08,
      stars: [
        [-0.95, 1.15, 0.20, 1.18, true],  // Betelgeuse
        [0.88, 1.02, -0.18, 1.05, false], // Bellatrix
        [-0.48, 0.08, 0.12, 0.98, false], // Belt 1
        [0.02, 0.00, 0.00, 1.06, true],   // Belt 2
        [0.52, -0.08, -0.12, 0.98, false],// Belt 3
        [-0.86, -1.10, -0.20, 0.94, false], // Saiph
        [0.98, -1.16, 0.24, 1.20, true],  // Rigel
      ],
      edges: [[0, 1], [0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6], [5, 6]],
    },
    {
      name: 'southern_cross', // Nam Thập Tự ở chân trời không gian bên trái xa
      anchor: [-10.4, -2.8, 4.9],
      scale: 0.78,
      twist: -0.18,
      stars: [
        [0.0, 1.25, 0.18, 1.16, true],
        [0.08, -1.25, -0.15, 1.10, false],
        [-0.95, 0.18, -0.22, 1.02, false],
        [0.96, -0.08, 0.24, 1.06, true],
        [0.44, -0.58, 0.08, 0.76, false],
      ],
      edges: [[0, 1], [2, 3], [0, 3], [3, 1], [1, 2], [2, 0]],
    },
  ];

  const constellations = [];
  let totalConstellationStars = 0;
  constellations.length = 0;

  constellationDefs.forEach((def, cIdx) => {
    const grp = new THREE.Group();
    grp.name = `constellation_${def.name}`;
    grp.position.set(def.anchor[0], def.anchor[1], def.anchor[2]);

    const cosT = Math.cos(def.twist), sinT = Math.sin(def.twist);
    const eR = eRBase.clone().multiplyScalar(cosT).addScaledVector(eUBase, sinT);
    const eU = eUBase.clone().multiplyScalar(cosT).addScaledVector(eRBase, -sinT);

    const starWorldLocal = def.stars.map(([u, v, zOff]) => (
      new THREE.Vector3()
        .addScaledVector(eR, u * def.scale)
        .addScaledVector(eU, v * def.scale)
        .addScaledVector(eNBase, zOff * def.scale)
    ));

    // Các đoạn đường nối chòm sao chuyển sắc lam-vàng dịu thanh mảnh
    const linePos = [];
    const lineCol = [];
    def.edges.forEach(([ia, ib], eIdx) => {
      const a = starWorldLocal[ia], b = starWorldLocal[ib];
      linePos.push(a.x, a.y, a.z, b.x, b.y, b.z);
      const ca = eIdx % 2 === 0 ? cCyan : cGold;
      const cb = eIdx % 2 === 0 ? cGold : cCyan;
      lineCol.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b);
    });
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    lineGeo.setAttribute('color', new THREE.Float32BufferAttribute(lineCol, 3));
    const lineMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(lineGeo, lineMat);
    lines.renderOrder = -420;
    grp.add(lines);

    // Các nút sao phát sáng nhấp nháy theo nhịp thở nhẹ
    const nodes = def.stars.map((st, sIdx) => {
      const spMat = new THREE.SpriteMaterial({
        map: starSpriteTex,
        color: st[4] ? '#ffeab5' : '#9cf6ff',
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.86,
      });
      const sp = new THREE.Sprite(spMat);
      sp.position.copy(starWorldLocal[sIdx]);
      const baseSc = 0.42 * st[3];
      sp.scale.set(baseSc, baseSc, 1);
      sp.renderOrder = -410;
      grp.add(sp);
      totalConstellationStars++;
      return { sprite: sp, mat: spMat, baseSc, ph: rand() * Math.PI * 2, spd: 1.6 + rand() * 1.8 };
    });

    wg.add(grp);
    constellations.push({
      name: def.name,
      grp,
      lineMat,
      nodes,
      basePos: new THREE.Vector3(def.anchor[0], def.anchor[1], def.anchor[2]),
      ph: cIdx * 1.55 + rand(),
      driftSpd: 0.28 + rand() * 0.14,
    });
  });
  themeFX.cosmos.constellations = constellations;
  themeFX.cosmos.constellationStarCount = totalConstellationStars;

  // 3) 3 Hành tinh 3D điêu khắc quay quanh trục & trôi nhẹ quanh bàn cờ nổi
  const planets = [];

  // 3A) Hành tinh khí khổng lồ có vành đai kiểu Sao Thổ (góc trên-trái, dưới thiên hà xoắn ốc & thẻ người chơi)
  {
    const pivot = new THREE.Group();
    pivot.name = 'planet_saturn';
    const basePos = new THREE.Vector3(-11.4, -1.5, 2.8);
    pivot.position.copy(basePos);

    const sphereMat = wlop('#ffffff', {
      map: saturnPlanetTex(),
      roughness: 0.62,
      metalness: 0.08,
      emissive: col('#261d54'),
      emissiveIntensity: 0.38,
      rim: 1.18,
      rimPow: 2.2,
      rimTint: '#a2c8ff',
      shadow: 0.36,
      shared: false,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1.16, 36, 24), sphereMat);
    sphere.rotation.z = 0.26;
    pivot.add(sphere);

    const ringTex = saturnRingTex();
    const ringMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: ringTex,
      emissive: col('#c2b2f5'),
      emissiveMap: ringTex,
      emissiveIntensity: 0.56,
      roughness: 0.62,
      metalness: 0.15,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(createRadialRingGeo(1.48, 2.52, 96), ringMat);
    ring.rotation.set(Math.PI / 2 - 0.38, 0.20, 0.32);
    ring.renderOrder = -360;
    pivot.add(ring);

    const haloMat = new THREE.SpriteMaterial({
      map: planetHaloTex('saturn', 'rgba(162,140,248,0.44)', 'rgba(112,182,255,0.22)', 'rgba(72,112,225,0.05)'),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.44,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.scale.set(3.45, 3.45, 1);
    halo.renderOrder = -380;
    pivot.add(halo);

    wg.add(pivot);
    planets.push({
      name: 'saturn_giant',
      pivot, sphere, ring,
      basePos,
      spinSpd: 0.14,
      driftSpd: 0.22,
      driftAmp: 0.32,
      ph: 0.4,
    });
  }

  // 3B) Hành tinh Băng Ngọc Lam Phát Sáng + Vệ tinh nhỏ quay quanh (góc trên-phải không gian xa)
  {
    const pivot = new THREE.Group();
    pivot.name = 'planet_sapphire_ice';
    const basePos = new THREE.Vector3(2.6, -1.2, -11.4);
    pivot.position.copy(basePos);

    const sphereMat = wlop('#ffffff', {
      map: icePlanetTex(),
      roughness: 0.42,
      metalness: 0.14,
      emissive: col('#144270'),
      emissiveIntensity: 0.44,
      rim: 1.28,
      rimPow: 2.1,
      rimTint: '#7ef5ff',
      shadow: 0.32,
      shared: false,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.90, 32, 22), sphereMat);
    sphere.rotation.z = -0.18;
    pivot.add(sphere);

    const haloMat = new THREE.SpriteMaterial({
      map: planetHaloTex('ice', 'rgba(124,244,255,0.48)', 'rgba(70,188,255,0.22)', 'rgba(38,118,220,0.05)'),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.48,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.scale.set(2.90, 2.90, 1);
    halo.renderOrder = -380;
    pivot.add(halo);

    // Quỹ đạo mảnh & vệ tinh phát sáng quay quanh hành tinh băng ngọc
    const orbitGrp = new THREE.Group();
    orbitGrp.rotation.set(0.36, 0.22, -0.28);
    const orbitTrack = new THREE.Mesh(
      new THREE.TorusGeometry(1.56, 0.008, 6, 72),
      new THREE.MeshBasicMaterial({
        color: '#8ef4ff', transparent: true, opacity: 0.24, blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    orbitTrack.rotation.x = Math.PI / 2;
    orbitGrp.add(orbitTrack);

    const moonPivot = new THREE.Group();
    const moonMat = wlop('#e0f8ff', {
      roughness: 0.34, metalness: 0.18, emissive: col('#7cf2ff'), emissiveIntensity: 0.85,
      rim: 1.15, rimTint: '#ffffff', shared: false,
    });
    const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), moonMat);
    const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex(), color: '#8ef5ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.65,
    }));
    moonGlow.scale.set(0.72, 0.72, 1);
    moonPivot.add(moonMesh, moonGlow);
    moonPivot.position.set(1.56, 0, 0);
    orbitGrp.add(moonPivot);
    pivot.add(orbitGrp);

    themeFX.cosmos.moonlet = { orbitGrp, moonPivot, orbitR: 1.56, spd: 0.62, ph: 1.1 };

    wg.add(pivot);
    planets.push({
      name: 'sapphire_ice',
      pivot, sphere, ring: null,
      basePos,
      spinSpd: -0.17,
      driftSpd: 0.25,
      driftAmp: 0.28,
      ph: 2.3,
    });
  }

  // 3C) Hành tinh lùn Hổ Phách - Hồng Hoàng Hôn ở vực sâu không gian BÊN DƯỚI bàn cờ nổi
  {
    const pivot = new THREE.Group();
    pivot.name = 'planet_amber_dwarf';
    const basePos = new THREE.Vector3(-7.0, -4.3, 6.2);
    pivot.position.copy(basePos);

    const sphereMat = wlop('#ffffff', {
      map: amberDwarfTex(),
      roughness: 0.66,
      metalness: 0.10,
      emissive: col('#5e222a'),
      emissiveIntensity: 0.44,
      rim: 1.08,
      rimPow: 2.3,
      rimTint: '#ffb67c',
      shadow: 0.36,
      shared: false,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.76, 28, 20), sphereMat);
    sphere.rotation.z = 0.22;
    pivot.add(sphere);

    const haloMat = new THREE.SpriteMaterial({
      map: planetHaloTex('amber', 'rgba(255,172,114,0.40)', 'rgba(204,94,116,0.18)', 'rgba(128,44,78,0.04)'),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.40,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.scale.set(2.35, 2.35, 1);
    halo.renderOrder = -380;
    pivot.add(halo);

    wg.add(pivot);
    planets.push({
      name: 'amber_dwarf',
      pivot, sphere, ring: null,
      basePos,
      spinSpd: 0.19,
      driftSpd: 0.20,
      driftAmp: 0.24,
      ph: 4.1,
    });
  }
  themeFX.cosmos.planets = planets;

  // 4) Vành đai 36 tiểu hành tinh & mảnh pha lê phát sáng xoay chậm ngoài chu vi bàn cờ (r = 10.8..16.2)
  const astCount = 36;
  const shardGeo = createCrystalShardGeo();
  const shardMat = wlop('#4d5c94', {
    roughness: 0.34,
    metalness: 0.42,
    emissive: col('#34589e'),
    emissiveIntensity: 0.46,
    rim: 0.95,
    rimTint: '#8ef0ff',
    flatShading: true,
    shared: false,
  });
  const asteroidInst = new THREE.InstancedMesh(shardGeo, shardMat, astCount);
  asteroidInst.name = 'cosmosAsteroids';
  asteroidInst.frustumCulled = false;
  asteroidInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const shardColors = ['#76f2ff', '#b28cff', '#f0c966', '#7292e6', '#a4e0ff'].map((h) => new THREE.Color(h));
  const asteroids = [];
  for (let i = 0; i < astCount; i++) {
    const a0 = (i / astCount) * Math.PI * 2 + (rand() - 0.5) * 0.16;
    const rad = 10.8 + rand() * 5.4;
    const baseY = -1.7 + (rand() - 0.5) * 2.2;
    const dir = i % 3 === 0 ? -1 : 1;
    asteroids.push({
      ang0: a0,
      rad,
      baseY,
      spd: dir * (0.022 + rand() * 0.026),
      scX: 0.62 + rand() * 0.85,
      scY: 0.72 + rand() * 1.05,
      scZ: 0.62 + rand() * 0.85,
      rx0: rand() * Math.PI * 2,
      ry0: rand() * Math.PI * 2,
      rz0: rand() * Math.PI * 2,
      tumbleX: (rand() - 0.5) * 0.65,
      tumbleY: (rand() - 0.5) * 0.75,
      tumbleZ: (rand() - 0.5) * 0.55,
      bobPh: rand() * Math.PI * 2,
    });
    asteroidInst.setColorAt(i, shardColors[i % shardColors.length]);
    asteroidInst.setMatrixAt(i, dummy.matrix);
  }
  asteroidInst.instanceMatrix.needsUpdate = true;
  if (asteroidInst.instanceColor) asteroidInst.instanceColor.needsUpdate = true;
  wg.add(asteroidInst);
  themeFX.cosmos.asteroidInst = asteroidInst;
  themeFX.cosmos.asteroids = asteroids;

  // 5) 4 Sao chổi phát sáng băng qua tinh không xa định kỳ (vệt đuôi lam-bạch kim êm dịu)
  const cometGeo = new THREE.PlaneGeometry(4.0, 0.21);
  const cometMat = new THREE.MeshBasicMaterial({
    color: '#b8f4ff',
    map: shootingStarTex(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    opacity: 0.78,
  });
  const cometHeadMat = new THREE.SpriteMaterial({
    map: glowTex(),
    color: '#e8fbff',
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.84,
  });
  const cometPaths = [
    { p0: [-15.2, 0.4, 2.6], pc: [-10.5, -0.6, -5.2], p1: [-3.8, -1.8, -13.6], period: 5.4, dur: 2.4, off: 0.25 },
    { p0: [3.2, -0.2, -14.8], pc: [-5.4, -1.0, -9.8], p1: [-14.2, -2.2, -0.8], period: 6.2, dur: 2.6, off: 1.85 },
    { p0: [-13.4, -3.4, 5.2], pc: [-8.8, -4.4, 0.2], p1: [-2.4, -5.2, -8.8], period: 5.8, dur: 2.3, off: 3.30 },
    { p0: [8.4, -3.2, -4.8], pc: [4.2, -4.2, -8.8], p1: [-2.8, -4.8, -12.4], period: 6.6, dur: 2.5, off: 4.70 },
  ];
  const comets = cometPaths.map((cp) => {
    const grp = new THREE.Group();
    const pA = new THREE.Mesh(cometGeo, cometMat);
    const pB = new THREE.Mesh(cometGeo, cometMat);
    pB.rotation.x = Math.PI / 2;
    const head = new THREE.Sprite(cometHeadMat);
    head.position.set(1.85, 0, 0);
    head.scale.set(0.56, 0.56, 1);
    grp.add(pA, pB, head);
    wg.add(grp);
    return {
      grp,
      p0: new THREE.Vector3(...cp.p0),
      pc: new THREE.Vector3(...cp.pc),
      p1: new THREE.Vector3(...cp.p1),
      period: cp.period,
      dur: cp.dur,
      off: cp.off,
      active: false,
    };
  });
  themeFX.cosmos.comets = comets;
}

// ======================= Khởi tạo lười theo từng thế giới 3D (chỉ dựng & tải GLB của chủ đề đang bật!) =======================
function ensureLakeProps() {
  if (lakePropsBuilt || !sanctumGrp) return;
  lakePropsBuilt = true;
  const rand = seeded(919);

  // 2) Hệ thống vòng sóng rẽ nước InstancedMesh dùng chung (ẩn khi ở cosmos)
  buildWaterWakes();

  // 3) 26 Hoa đăng sen bồng bềnh trên mặt hồ (y = WATER_Y) + vầng sáng bập bùng (ẩn khi ở cosmos)
  sharedLanternMat = wlop('#ffd688', { emissive: col('#ff9838'), emissiveIntensity: baseLanternEmissiveIntensity, roughness: 0.25, shared: false });
  sharedLotusPetalMat = wlop('#f5a6c2', { roughness: 0.48, metalness: 0.08, rim: 0.7, shared: false });
  sharedLanternGlowMat = new THREE.MeshBasicMaterial({
    color: '#ffce7a',
    map: glowTex(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.44,
  });
  const coreGeo = new THREE.CylinderGeometry(0.042, 0.032, 0.085, 8);
  const saucerGeo = new THREE.CylinderGeometry(0.11, 0.065, 0.026, 8);

  waterLanternGlows = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.46, 0.46), sharedLanternGlowMat, WATER_LANTERN_COUNT);
  waterLanternGlows.frustumCulled = false;
  waterLanternGlows.renderOrder = 3;
  waterLanternGlows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  for (let i = 0; i < WATER_LANTERN_COUNT; i++) {
    const ang = (i / WATER_LANTERN_COUNT) * Math.PI * 2 + rand() * 0.20;
    let rr = 6.9 + rand() * 5.6;
    let x = Math.cos(ang) * rr, z = Math.sin(ang) * rr;
    // Đảm bảo không chạm vào góc bệ bàn cờ (±6.35)
    if (Math.abs(x) < 6.55 && Math.abs(z) < 6.55) {
      const push = 6.65 / Math.max(Math.abs(x), Math.abs(z), 0.1);
      x *= push;
      z *= push;
    }
    const wl = new THREE.Group();
    const sc = 0.85 + rand() * 0.45;
    const saucer = new THREE.Mesh(saucerGeo, sharedLotusPetalMat);
    saucer.position.y = 0.013;
    const core = new THREE.Mesh(coreGeo, sharedLanternMat);
    core.position.y = 0.062;
    wl.add(saucer, core);
    wl.scale.setScalar(sc);
    wl.position.set(x, WATER_Y + 0.005, z);
    wl.userData = { x0: x, z0: z, ph: rand() * 6.28, sc, flickSpd: 3.2 + rand() * 3.0 };
    sanctumGrp.add(wl);
    waterLanterns.push(wl);
    waterLanternGlows.setMatrixAt(i, dummy.matrix);
  }
  waterLanternGlows.instanceMatrix.needsUpdate = true;
  sanctumGrp.add(waterLanternGlows);

  // 4) 28 Đèn thiên đăng bập bùng bay chầm chậm lên nền trời
  sharedSkyLanternMat = wlop('#ffd688', { emissive: col('#ff9838'), emissiveIntensity: baseLanternEmissiveIntensity, roughness: 0.25, shared: false });
  skyLanterns = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.085, 0.06, 0.16, 8), sharedSkyLanternMat, SKY_LANTERN_COUNT);
  skyLanterns.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const slData = [];
  const initCol = SKY_LANTERN_BASE[activeTheme] || SKY_LANTERN_BASE.midnight;
  for (let k = 0; k < SKY_LANTERN_COUNT; k++) {
    const a = (k / SKY_LANTERN_COUNT) * Math.PI * 2 + rand() * 0.35;
    const d = 8.8 + rand() * 6.8;
    slData.push({
      x: Math.cos(a) * d,
      y: WATER_Y + 0.55 + rand() * 4.4,
      z: Math.sin(a) * d,
      sp: 0.14 + rand() * 0.16,
      sw: rand() * 6.28,
      flick: 2.8 + rand() * 3.4,
      s: 0.72 + rand() * 0.68,
    });
    skyLanterns.setColorAt(k, initCol);
    skyLanterns.setMatrixAt(k, dummy.matrix);
  }
  skyLanterns.userData.data = slData;
  skyLanterns.frustumCulled = false;
  skyLanterns.instanceMatrix.needsUpdate = true;
  if (skyLanterns.instanceColor) skyLanterns.instanceColor.needsUpdate = true;
  sanctumGrp.add(skyLanterns);
}

function ensureWorldBuilt(key) {
  if (!sanctumGrp || worldBuilt[key]) return;
  worldBuilt[key] = true;
  const rand = seeded(THEME_SEEDS[key] || 409);

  if (key === 'cosmos') {
    const cosmosWg = new THREE.Group();
    cosmosWg.name = 'world_cosmos';
    cosmosWg.visible = (activeTheme === 'cosmos');
    worldGroups.cosmos = cosmosWg;
    sanctumGrp.add(cosmosWg);
    buildCosmosWorld(cosmosWg, rand);
    return;
  }

  const cfg = DIORAMA_LAYOUT[key];
  if (!cfg) return;
  ensureLakeProps();

  const wg = new THREE.Group();
  wg.name = `world_${key}`;
  wg.visible = (key === activeTheme);
  worldGroups[key] = wg;
  sanctumGrp.add(wg);

  // Chỉ nạp 1-2 file GLB môi trường của ĐÚNG chủ đề đang bật và gắn từng mô hình theo từng frame mượt mà
  const staticByFile = new Map();
  cfg.statics.forEach((st) => {
    if (!staticByFile.has(st.file)) staticByFile.set(st.file, []);
    staticByFile.get(st.file).push(st);
  });
  staticByFile.forEach((list, file) => {
    loadEnvGlb(file).then((gl) => {
      if (!gl) return;
      list.forEach((st) => {
        enqueueBackdropMount(() => {
          const m = styleBackdropGlb(gl.scene.clone(true), key);
          m.position.set(st.x, WATER_Y - 0.02, st.z);
          m.rotation.y = st.rotY;
          m.scale.setScalar(st.sc);
          wg.add(m);
        });
      });
    });
  });

  if (cfg.shipFile && cfg.ships.length) {
    loadEnvGlb(cfg.shipFile).then((gl) => {
      if (!gl) return;
      const localBox = new THREE.Box3().setFromObject(gl.scene);
      cfg.ships.forEach((sp, idx) => {
        const bobPhase = rand() * 6.28 + idx * 1.4;
        enqueueBackdropMount(() => {
          const m = styleBackdropGlb(gl.scene.clone(true), key);
          m.scale.setScalar(sp.sc);
          const a = sp.ang0;
          const x = Math.cos(a) * sp.rad, z = Math.sin(a) * sp.rad;
          const vx = -Math.sin(a) * sp.spd, vz = Math.cos(a) * sp.spd;
          m.position.set(x, WATER_Y - 0.015, z);
          m.rotation.y = Math.atan2(vx, vz);
          if (key === 'wood') {
            attachDragonBoatLanterns(m, bobPhase, localBox);
          }
          wg.add(m);
          themeShips[key].push({
            mesh: m,
            ang0: sp.ang0,
            rad: sp.rad,
            spd: sp.spd,
            sc: sp.sc,
            bob: bobPhase,
          });
        });
      });
    });
  }

  // Đàn chim / hạc / phượng 3D vỗ cánh riêng cho chủ đề này
  buildThemeFlock(key, wg, rand);

  // Kỳ quan chuyển động 3D đặc trưng cho chủ đề này
  if (key === 'midnight') buildMidnightFX(wg, rand);
  else if (key === 'sakura') buildSakuraFX(wg, rand);
  else if (key === 'wood') buildWoodFX(wg, rand);
  else if (key === 'ocean') buildOceanFX(wg, rand);
}

function buildSanctumWorld(scene) {
  sanctumGrp = new THREE.Group();
  sanctumGrp.name = 'sanctumWorld';
  waterLanterns = [];
  themeFX.wood.dragonLanterns = [];

  // Khởi tạo đối tượng telemetry tái sử dụng cho QA kiểm chứng chuyển động thời gian thực (cả 4 hồ gương + cosmos)
  sanctumGrp.userData.animStats = {
    theme: activeTheme,
    isSpace: isSpaceMode,
    time: 0,
    frame: 0,
    ships: { count: 0, samplePos: [0, 0, 0], sampleRotY: 0 },
    birds: { count: 0, samplePos: [0, 0, 0], sampleWingAngle: 0, sampleYaw: 0 },
    wakes: { poolSize: MAX_WAKES, activeCount: 0, samplePos: [0, 0, 0], sampleScale: 0 },
    waterLanterns: { count: WATER_LANTERN_COUNT, samplePos: [0, 0, 0] },
    skyLanterns: { count: SKY_LANTERN_COUNT, samplePos: [0, 0, 0] },
    themeFX: { type: '', count: 0, samplePos: [0, 0, 0], sampleAngle: 0, secondaryCount: 0, secondarySamplePos: [0, 0, 0] },
    cosmos: {
      planets: { count: 0, samplePos: [0, 0, 0], sampleRotY: 0, moonPos: [0, 0, 0] },
      constellations: { count: 0, starCount: 0, samplePulse: 0, samplePos: [0, 0, 0] },
      stars: { count: 0, sampleRotY: 0, sampleTime: 0 },
      asteroids: { count: 0, samplePos: [0, 0, 0], sampleRot: 0 },
      comets: { count: 0, activeCount: 0, samplePos: [0, 0, 0] },
    },
  };

  scene.add(sanctumGrp);
}

export function buildBackdrop(scene) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      bgTex: { value: null }, noiseTex: { value: noise() },
      viewSize: { value: new THREE.Vector2(1600, 900) }, horizon: { value: 0.4 }, zoom: { value: 1 }, drift: { value: Math.random() },
      wt: { value: 0 }, petalAmt: { value: 0.3 }, sunU: { value: 0.775 }, glint: { value: 1 }, rayAmt: { value: 0.3 }, isSpace: { value: 0.0 },
      shiftPx: { value: new THREE.Vector2() },
      waterMix: { value: new THREE.Vector2(0.18, 0.6) }, deepCol: { value: new THREE.Color() }, tintCol: { value: new THREE.Color() },
      mistCol: { value: new THREE.Color() }, glintCol: { value: new THREE.Color() }, petalCol: { value: new THREE.Color() }, rayCol: { value: new THREE.Color() },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: BG_FRAG, depthTest: false, depthWrite: false,
  });
  quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false; quad.renderOrder = -1000; quad.name = 'backdrop';
  scene.add(quad);

  buildSanctumWorld(scene);

  // Tối ưu 60 FPS: Reflector 512x512, multisample: 0, tự hạ nhịp còn 30Hz/20Hz (giảm ~40% draw calls 3D) và tắt ở mức Mượt/Vũ Trụ/Cutscene
  water = new Reflector(new THREE.PlaneGeometry(60, 60), {
    shader: REFL_SHADER, textureWidth: 512, textureHeight: 512, clipBias: 0.003, multisample: 0,
  });
  water.material.transparent = true; water.material.depthWrite = false;
  water.material.uniforms.noiseTex.value = noise();
  water.rotation.x = -Math.PI / 2; water.position.y = WATER_Y - 0.002; water.renderOrder = -500; water.name = 'lake';
  const orig = water.onBeforeRender;
  let reflFrame = 0;
  let reflHasPainted = false;
  const _reflHide = [null, null, null, null];
  const _reflVis = [false, false, false, false];
  water.onBeforeRender = function (renderer, sc, camera) {
    if (ctx.outlinePass || isSpaceMode || ctx.cutsceneActive) return;
    const tier = ctx.perfTier ?? 2;
    if (tier <= 0) return;
    // Mức Cao: cập nhật gương mặt hồ ở 30Hz (2 frame/lần); Mức Cân bằng: 20Hz (3 frame/lần) -> mắt không thấy khác biệt trên nước gợn sóng nhưng GPU nhẹ gần gấp đôi!
    const stride = tier >= 2 ? 2 : 3;
    if (reflHasPainted && (reflFrame++ % stride) !== 0) return;
    reflHasPainted = true;
    // Tái sử dụng mảng ẩn cố định (0 cấp phát GC mỗi frame)
    _reflHide[0] = quad;
    _reflHide[1] = petals;
    _reflHide[2] = wakeMesh;
    _reflHide[3] = themeFX.ocean.shimmerInst;
    for (let i = 0; i < 4; i++) {
      const o = _reflHide[i];
      if (o) { _reflVis[i] = o.visible; o.visible = false; }
    }
    ctx.inReflect = true;
    orig.call(this, renderer, sc, camera);
    ctx.inReflect = false;
    for (let i = 0; i < 4; i++) {
      const o = _reflHide[i];
      if (o) o.visible = _reflVis[i];
    }
  };
  scene.add(water);
  return { quad, water };
}

export function setBackdropQuality(tier = 2) {
  if (water) water.visible = !isSpaceMode && tier > 0;
}

export function setBackdropTheme(key, T) {
  if (key === lastBackdropThemeKey && worldBuilt[key]) return;
  lastBackdropThemeKey = key;
  activeTheme = key;
  const isSpace = Boolean(T?.isSpace) || key === 'cosmos';
  isSpaceMode = isSpace;

  ensureWorldBuilt(key);

  const u = quad.material.uniforms;
  u.bgTex.value = bgArt(key);
  u.isSpace.value = isSpace ? 1.0 : 0.0;
  u.deepCol.value.set(T.deep || '#030512');
  u.tintCol.value.set(T.tint || '#a8ccff');
  u.mistCol.value.set(T.mist || '#241e59');
  u.glintCol.value.set(T.glint || '#76f2ff');
  u.petalCol.value.set(T.petal || '#a875ff');
  u.rayCol.value.set(T.rayCol || T.glint || '#88f0ff');
  u.rayAmt.value = T.rayAmt ?? 0.3;
  u.petalAmt.value = T.petals ?? 0.0;
  u.sunU.value = T.sunU ?? 0.5;
  u.glint.value = T.glintAmt ?? 0.4;
  u.waterMix.value.set(...(T.waterMix || [0.4, 0.85]));
  if (water) {
    water.material.uniforms.tint.value.set(T.refl || '#3d4c9c');
    water.visible = !isSpace && (ctx.perfTier ?? 2) > 0;
  }

  Object.keys(worldGroups).forEach((k) => {
    worldGroups[k].visible = (k === key);
  });

  // Ẩn hoàn toàn mặt nước, hoa đăng sen, vòng sóng & thiên đăng khi ở Tinh Không Vũ Trụ (0 tốn GPU mặt nước)
  if (wakeMesh) wakeMesh.visible = !isSpace;
  if (waterLanternGlows) waterLanternGlows.visible = !isSpace;
  for (let i = 0; i < waterLanterns.length; i++) waterLanterns[i].visible = !isSpace;
  if (skyLanterns) skyLanterns.visible = !isSpace;

  if (!isSpace) {
    if (sharedLanternMat) {
      sharedLanternMat.color.set(T.lanternHi);
      sharedLanternMat.emissive.set(mixHex(T.lantern, T.lanternHi, 0.35));
      baseLanternEmissiveIntensity = (key === 'midnight' || key === 'ocean') ? 1.38 : 1.18;
      sharedLanternMat.emissiveIntensity = baseLanternEmissiveIntensity;
    }
    if (sharedSkyLanternMat) {
      sharedSkyLanternMat.color.set(T.lanternHi);
      sharedSkyLanternMat.emissive.set(mixHex(T.lantern, T.lanternHi, 0.35));
      sharedSkyLanternMat.emissiveIntensity = baseLanternEmissiveIntensity;
    }
    if (sharedLotusPetalMat) {
      const petalBase = key === 'sakura' ? '#ffd6e7' : key === 'wood' ? '#e88b5a' : key === 'ocean' ? '#8bf0e6' : '#e8d08e';
      sharedLotusPetalMat.color.set(petalBase);
    }
    if (sharedLanternGlowMat) {
      sharedLanternGlowMat.color.set(T.lanternHi || '#ffd884');
    }
    // Làm mới sẵn vòng sóng phù hợp ngay lập tức với chủ đề hồ gương mới (zero leak, dùng lại pool)
    if (lakePropsBuilt) prewarmWakes(key, lastTime);
  } else {
    for (let i = 0; i < wakeSlots.length; i++) wakeSlots[i].active = false;
  }

  if (petals) {
    petals.parent?.remove(petals);
    petals.geometry.dispose();
    petals.material.dispose();
    petals = null;
  }
  if (T.fallN > 0) petals = buildPetals(T, key);
  if (petals) ctx.scene.add(petals);

  // Đồng bộ vị trí khởi đầu & telemetry cho theme vừa chuyển
  if (sanctumGrp?.userData?.animStats) {
    updateAnimatedWorld(lastTime, 0);
  }
}

export function warmBackdropTextures(renderer) {
  if (!renderer?.initTexture) return;
  try {
    if (noiseTex) renderer.initTexture(noiseTex);
    const t = texCache[`bg_${activeTheme}`];
    if (t && t.image) renderer.initTexture(t);
  } catch {}
}

// ---------- hạt không khí riêng theo chủ đề (cánh hoa anh đào / lá vàng / bụi sao / bọt biển / bụi tinh tú) ----------
function particleTex(key) {
  if (petalTexCache[key]) return petalTexCache[key];
  if (key === 'cosmos') return (petalTexCache[key] = cosmosStarTex());
  const [c, g] = canvas(128, 128);
  g.translate(64, 64);
  if (key === 'sakura') {
    const gr = g.createRadialGradient(0, 0, 4, 0, 0, 52);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.75, 'rgba(255,220,235,0.92)');
    gr.addColorStop(1, 'rgba(255,180,210,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, -44);
    g.bezierCurveTo(32, -32, 34, 18, 0, 46);
    g.bezierCurveTo(-34, 18, -32, -32, 0, -44);
    g.fill();
  } else if (key === 'wood') {
    const gr = g.createRadialGradient(0, 0, 2, 0, 0, 48);
    gr.addColorStop(0, 'rgba(255,250,215,1)');
    gr.addColorStop(0.45, 'rgba(255,210,110,0.85)');
    gr.addColorStop(1, 'rgba(255,170,60,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, -44); g.lineTo(28, -4); g.lineTo(0, 44); g.lineTo(-28, 4); g.closePath(); g.fill();
  } else if (key === 'ocean') {
    const gr = g.createRadialGradient(0, 0, 2, 0, 0, 54);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.45, 'rgba(170,250,255,0.65)');
    gr.addColorStop(0.8, 'rgba(139,240,230,0.22)');
    gr.addColorStop(1, 'rgba(139,240,230,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 52, 0, Math.PI * 2); g.fill();
  } else {
    // midnight: tia sao 4 cánh lấp lánh
    const gr = g.createRadialGradient(0, 0, 2, 0, 0, 56);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,232,165,0.75)');
    gr.addColorStop(1, 'rgba(255,210,120,0)');
    g.fillStyle = gr;
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, r = k % 2 ? 12 : 54;
      const px = Math.cos(a) * r, py = Math.sin(a) * r;
      if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath(); g.fill();
  }
  return (petalTexCache[key] = texOf(c));
}

function buildPetals(T, key) {
  const n = T.fallN, rand = seeded(11);
  const isSakura = key === 'sakura';
  const isCosmos = key === 'cosmos';
  const sz = isSakura ? 0.12 : isCosmos ? 0.088 : key === 'wood' ? 0.10 : 0.092;
  const m = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(sz, sz),
    flat('#ffffff', {
      map: particleTex(key),
      transparent: true,
      blending: isSakura ? THREE.NormalBlending : THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      opacity: isSakura ? 0.74 : isCosmos ? 0.36 : 0.44,
    }),
    n
  );
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const cols = T.fall.map((h) => new THREE.Color(h));
  const data = [];
  for (let k = 0; k < n; k++) {
    let x = (rand() - 0.5) * 24;
    let z = (rand() - 0.5) * 24;
    let y = isCosmos ? (rand() * 11.5 - 5.2) : (rand() * 9.5 - 1.2);
    if (isCosmos && Math.abs(x) < 6.4 && Math.abs(z) < 6.4) {
      // Đẩy bụi tinh tú nhẹ ra ngoài rìa bàn cờ để bàn cờ nổi luôn trong trẻo
      const ang = rand() * Math.PI * 2;
      const rr = 7.4 + rand() * 7.0;
      x = Math.cos(ang) * rr;
      z = Math.sin(ang) * rr;
    }
    const vy = isSakura
      ? -(0.20 + rand() * 0.22)
      : isCosmos
        ? (rand() - 0.5) * 0.16
        : (key === 'wood' ? (k % 2 === 0 ? 0.18 : -0.14) : (k % 3 === 0 ? -0.16 : 0.16)) + (rand() - 0.5) * 0.14;
    const p = {
      x, y, z,
      vy, sw: rand() * 6.3, rs: (rand() - 0.5) * 2.4, s: 0.58 + rand() * 1.05,
    };
    data.push(p);
    m.setColorAt(k, cols[k % cols.length]);
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(p.s);
    dummy.updateMatrix();
    m.setMatrixAt(k, dummy.matrix);
  }
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.userData = { data, key };
  m.frustumCulled = false; m.renderOrder = 5; m.name = 'petals';
  return m;
}

// ======================= Cập nhật toàn bộ chuyển động sống động theo từng khung hình =======================
function setTriple(arr, x, y, z) {
  arr[0] = Math.round(x * 10000) / 10000;
  arr[1] = Math.round(y * 10000) / 10000;
  arr[2] = Math.round(z * 10000) / 10000;
}

function updateAnimatedWorld(t, dt) {
  const stats = sanctumGrp?.userData?.animStats;
  const qCam = ctx.camera ? ctx.camera.quaternion : _tmpQuat.identity();

  let shipSampleX = 0, shipSampleY = WATER_Y, shipSampleZ = 0, shipSampleRotY = 0;
  let activeWakes = 0, wakeSampleX = 0, wakeSampleZ = 0, wakeSampleSc = 0;
  let birdSampleX = 0, birdSampleY = 0, birdSampleZ = 0, birdSampleFlap = 0, birdSampleYaw = 0;
  let wlSampleX = 0, wlSampleY = WATER_Y, wlSampleZ = 0;
  let slSampleX = 0, slSampleY = 0, slSampleZ = 0;
  let fxType = '', fxCount = 0, fxX = 0, fxY = 0, fxZ = 0, fxAng = 0;
  let fxSecCount = 0, fxSecX = 0, fxSecY = 0, fxSecZ = 0;

  const ships = isSpaceMode ? [] : (themeShips[activeTheme] || []);
  const cfgShips = isSpaceMode ? [] : (DIORAMA_LAYOUT[activeTheme]?.ships || []);
  const flock = isSpaceMode ? [] : (themeFlocks[activeTheme] || []);

  if (!isSpaceMode) {
    // 1) Cập nhật thuyền của chủ đề hồ gương đang bật (luôn nổi êm trên mặt nước WATER_Y)
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i];
      const a = s.ang0 + t * s.spd;
      const x = Math.cos(a) * s.rad, z = Math.sin(a) * s.rad;
      const vx = -Math.sin(a) * s.spd, vz = Math.cos(a) * s.spd;
      const y = WATER_Y - 0.015 + Math.sin(t * 1.4 + s.bob) * 0.022;
      const rotY = Math.atan2(vx, vz);
      s.mesh.position.set(x, y, z);
      s.mesh.rotation.y = rotY;
      s.mesh.rotation.z = Math.sin(t * 1.1 + s.bob) * 0.032;
      s.mesh.rotation.x = Math.cos(t * 0.9 + s.bob) * 0.018;
      if (i === 0) {
        shipSampleX = x; shipSampleY = y; shipSampleZ = z; shipSampleRotY = rotY;
      }
    }
    if (ships.length === 0 && cfgShips.length > 0) {
      const s0 = cfgShips[0];
      const a = s0.ang0 + t * s0.spd;
      shipSampleX = Math.cos(a) * s0.rad;
      shipSampleZ = Math.sin(a) * s0.rad;
      shipSampleRotY = Math.atan2(-Math.sin(a) * s0.spd, Math.cos(a) * s0.spd);
    }

    // 2) Phát & cập nhật vòng sóng rẽ nước Instanced (WATER_Y + 0.004)
    if (wakeMesh) {
      const emitters = wakeEmitters[activeTheme] || [];
      for (let e = 0; e < emitters.length; e++) {
        const em = emitters[e];
        em.accum += dt;
        if (em.accum >= em.interval) {
          em.accum -= em.interval;
          const a = em.ang0 + t * em.spd;
          const x = Math.cos(a) * em.rad;
          const z = Math.sin(a) * em.rad;
          const vx = -Math.sin(a) * em.spd;
          const vz = Math.cos(a) * em.spd;
          const len = Math.hypot(vx, vz) || 1;
          const stern = em.kind === 'ship' ? 0.68 * em.sc : 0.0;
          const heading = Math.atan2(vx, vz);
          spawnWakeRing(
            x - (vx / len) * stern,
            z - (vz / len) * stern,
            heading,
            em.kind === 'ship' ? 0.50 * em.sc : 0.36,
            em.kind === 'ship' ? 2.55 * em.sc : 2.05,
            em.kind === 'ship' ? 3.2 : 3.4,
            em.kind === 'ship' ? 0.72 : 0.58,
            em.kind === 'ship' ? 0.86 : 1.0,
            em.kind === 'ship' ? 1.22 : 1.0
          );
        }
      }

      const baseTint = WAKE_TINTS[activeTheme] || WAKE_TINTS.midnight;
      for (let i = 0; i < MAX_WAKES; i++) {
        const sl = wakeSlots[i];
        if (sl.active) {
          sl.age += dt;
          if (sl.age >= sl.life) {
            sl.active = false;
          }
        }
        if (!sl.active) {
          dummy.position.set(0, WATER_Y - 10, 0);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          wakeMesh.setMatrixAt(i, dummy.matrix);
          wakeMesh.setColorAt(i, _tmpCol.setRGB(0, 0, 0));
          continue;
        }
        const u = sl.age / sl.life;
        const easeOut = 1 - (1 - u) * (1 - u);
        const sc = sl.startSc + (sl.endSc - sl.startSc) * easeOut;
        const fadeIn = Math.min(1, u / 0.14);
        const fadeOut = Math.pow(1 - u, 1.75);
        const brightness = fadeIn * fadeOut * sl.alpha;

        dummy.position.set(sl.x, WATER_Y + 0.004, sl.z);
        dummy.rotation.set(0, sl.rot, 0);
        dummy.scale.set(sc * sl.sx, 1, sc * sl.sz);
        dummy.updateMatrix();
        wakeMesh.setMatrixAt(i, dummy.matrix);
        _tmpCol.copy(baseTint).multiplyScalar(brightness);
        wakeMesh.setColorAt(i, _tmpCol);

        if (activeWakes === 0) {
          wakeSampleX = sl.x; wakeSampleZ = sl.z; wakeSampleSc = sc;
        }
        activeWakes++;
      }
      wakeMesh.instanceMatrix.needsUpdate = true;
      if (wakeMesh.instanceColor) wakeMesh.instanceColor.needsUpdate = true;
    }

    // 3) Đàn chim / hạc / phượng 3D bay lượn, vỗ cánh mềm & nghiêng cánh vào cua
    for (let i = 0; i < flock.length; i++) {
      const b = flock[i];
      const ang = b.ang0 + t * b.spd;
      const x = b.cx + Math.cos(ang) * b.rx;
      const z = b.cz + Math.sin(ang) * b.rz;
      const y = b.baseY + Math.sin(ang * 2.0 + b.bobPh) * b.bobAmp + Math.sin(t * 0.72 + b.bobPh) * 0.16;

      const vx = -Math.sin(ang) * b.rx * b.spd;
      const vz = Math.cos(ang) * b.rz * b.spd;
      const vy = Math.cos(ang * 2.0 + b.bobPh) * b.bobAmp * 2.0 * b.spd + Math.cos(t * 0.72 + b.bobPh) * 0.16 * 0.72;
      const horiz = Math.hypot(vx, vz) || 1;

      const yaw = Math.atan2(vx, vz);
      const pitch = -Math.atan2(vy, horiz) * 0.75;
      const bankSign = b.spd > 0 ? 1 : -1;
      const bank = bankSign * (0.28 + 0.12 * Math.sin(ang + b.bobPh));

      b.root.position.set(x, y, z);
      b.root.rotation.set(pitch, yaw, bank);

      const glide = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 0.68 + b.flapPh));
      const flapWave = Math.sin(t * b.flapSpd + b.flapPh);
      const flapAngle = flapWave * (0.62 * glide) + 0.10;
      const twist = Math.cos(t * b.flapSpd + b.flapPh) * 0.15 * glide;
      b.wingL.rotation.set(twist, 0, flapAngle);
      b.wingR.rotation.set(twist, 0, -flapAngle);
      b.body.position.y = -flapWave * 0.028 * glide;
      b.lastFlap = flapAngle;
      b.lastYaw = yaw;

      if (i === 0) {
        birdSampleX = x; birdSampleY = y; birdSampleZ = z;
        birdSampleFlap = flapAngle; birdSampleYaw = yaw;
      }
    }
  }

  // 4) Kỳ quan 3D chuyển động đặc trưng của chủ đề đang bật (4 hồ gương + Tinh Không Vũ Trụ)
  let cPlanetX = 0, cPlanetY = 0, cPlanetZ = 0, cPlanetRotY = 0;
  let cMoonX = 0, cMoonY = 0, cMoonZ = 0;
  let cConstPulse = 0, cConstX = 0, cConstY = 0, cConstZ = 0;
  let cStarRotY = 0;
  let cAstX = 0, cAstY = 0, cAstZ = 0, cAstRot = 0;
  let cCometActive = 0, cCometX = 0, cCometY = 0, cCometZ = 0;

  if (isSpaceMode) {
    fxType = 'cosmos_deep_space';
    const C = themeFX.cosmos;

    // 4A) Trường sao 3D 860 ngôi sao xoay chậm & nhấp nháy trực tiếp trên GPU
    if (C.starField && C.starMat) {
      C.starMat.uniforms.uTime.value = t;
      cStarRotY = t * 0.012;
      C.starField.rotation.y = cStarRotY;
      C.starField.rotation.x = Math.sin(t * 0.008) * 0.04;
    }

    // 4B) 4 Chòm sao phát sáng thở nhịp dịu nhẹ
    const consts = C.constellations;
    for (let i = 0; i < consts.length; i++) {
      const cs = consts[i];
      const by = cs.basePos.y + Math.sin(t * cs.driftSpd + cs.ph) * 0.18;
      const bx = cs.basePos.x + Math.cos(t * cs.driftSpd * 0.7 + cs.ph) * 0.12;
      cs.grp.position.set(bx, by, cs.basePos.z);
      cs.lineMat.opacity = 0.34 + 0.12 * Math.sin(t * 0.95 + cs.ph);
      for (let j = 0; j < cs.nodes.length; j++) {
        const nd = cs.nodes[j];
        const pulse = 0.78 + 0.30 * Math.sin(t * nd.spd + nd.ph);
        nd.sprite.scale.set(nd.baseSc * pulse, nd.baseSc * pulse, 1);
        nd.mat.opacity = 0.66 + 0.28 * (0.5 + 0.5 * Math.sin(t * nd.spd + nd.ph));
        if (i === 0 && j === 0) {
          cConstPulse = pulse;
          cConstX = bx; cConstY = by; cConstZ = cs.basePos.z;
        }
      }
    }

    // 4C) 3 Hành tinh 3D quay quanh trục, trôi nhẹ & vệ tinh quay quanh hành tinh băng ngọc
    const planets = C.planets;
    fxCount = planets.length;
    for (let i = 0; i < planets.length; i++) {
      const pl = planets[i];
      const dx = Math.cos(t * pl.driftSpd + pl.ph) * pl.driftAmp;
      const dy = Math.sin(t * pl.driftSpd * 1.3 + pl.ph) * (pl.driftAmp * 0.55);
      const dz = Math.sin(t * pl.driftSpd * 0.8 + pl.ph) * (pl.driftAmp * 0.65);
      const px = pl.basePos.x + dx;
      const py = pl.basePos.y + dy;
      const pz = pl.basePos.z + dz;
      pl.pivot.position.set(px, py, pz);
      pl.sphere.rotation.y = t * pl.spinSpd + pl.ph;
      if (pl.ring) {
        pl.ring.rotation.z = 0.32 + Math.sin(t * 0.18 + pl.ph) * 0.04;
      }
      if (i === 0) {
        cPlanetX = px; cPlanetY = py; cPlanetZ = pz;
        cPlanetRotY = pl.sphere.rotation.y;
        fxX = px; fxY = py; fxZ = pz; fxAng = pl.sphere.rotation.y;
      }
    }
    if (C.moonlet) {
      const m = C.moonlet;
      const ma = m.ph + t * m.spd;
      m.moonPivot.position.set(Math.cos(ma) * m.orbitR, 0, Math.sin(ma) * m.orbitR);
      m.moonPivot.getWorldPosition(_tmpVecC);
      cMoonX = _tmpVecC.x; cMoonY = _tmpVecC.y; cMoonZ = _tmpVecC.z;
    }

    // 4D) 36 Tiểu hành tinh / mảnh pha lê vũ trụ trôi theo vành đai nghiêng ngoài chu vi bàn cờ
    const astInst = C.asteroidInst;
    const asts = C.asteroids;
    if (astInst && asts.length) {
      for (let i = 0; i < asts.length; i++) {
        const a = asts[i];
        const ang = a.ang0 + t * a.spd;
        const cosA = Math.cos(ang), sinA = Math.sin(ang);
        const x = cosA * a.rad;
        const z = sinA * a.rad;
        // Mặt phẳng quỹ đạo nghiêng nhẹ để phía trước (+X/+Z) lặn xuống dưới bàn cờ, không chắn hành lang camera
        const y = a.baseY - (cosA + sinA) * 1.45 + Math.sin(t * 0.7 + a.bobPh) * 0.16;
        const rx = a.rx0 + t * a.tumbleX;
        const ry = a.ry0 + t * a.tumbleY;
        const rz = a.rz0 + t * a.tumbleZ;
        dummy.position.set(x, y, z);
        dummy.rotation.set(rx, ry, rz);
        dummy.scale.set(a.scX, a.scY, a.scZ);
        dummy.updateMatrix();
        astInst.setMatrixAt(i, dummy.matrix);
        if (i === 0) {
          cAstX = x; cAstY = y; cAstZ = z; cAstRot = ry;
        }
      }
      astInst.instanceMatrix.needsUpdate = true;
    }

    // 4E) 4 Sao chổi phát sáng băng qua tinh không sâu
    const comets = C.comets;
    for (let i = 0; i < comets.length; i++) {
      const cm = comets[i];
      const cyc = (t + cm.off) % cm.period;
      if (cyc <= cm.dur) {
        const u = cyc / cm.dur;
        const inv = 1 - u;
        _tmpVecA.set(
          inv * inv * cm.p0.x + 2 * inv * u * cm.pc.x + u * u * cm.p1.x,
          inv * inv * cm.p0.y + 2 * inv * u * cm.pc.y + u * u * cm.p1.y,
          inv * inv * cm.p0.z + 2 * inv * u * cm.pc.z + u * u * cm.p1.z
        );
        _tmpVecB.set(
          2 * inv * (cm.pc.x - cm.p0.x) + 2 * u * (cm.p1.x - cm.pc.x),
          2 * inv * (cm.pc.y - cm.p0.y) + 2 * u * (cm.p1.y - cm.pc.y),
          2 * inv * (cm.pc.z - cm.p0.z) + 2 * u * (cm.p1.z - cm.pc.z)
        ).normalize();
        cm.grp.visible = true;
        cm.grp.position.copy(_tmpVecA);
        _tmpQuat.setFromUnitVectors(_xAxis, _tmpVecB);
        cm.grp.quaternion.copy(_tmpQuat);
        const env = Math.sin(u * Math.PI);
        const lenSc = 0.48 + 0.86 * env;
        const widSc = 0.38 + 0.80 * env;
        cm.grp.scale.set(lenSc, widSc, widSc);
        cm.active = true;
        if (cCometActive === 0) {
          cCometX = _tmpVecA.x; cCometY = _tmpVecA.y; cCometZ = _tmpVecA.z;
          fxSecX = _tmpVecA.x; fxSecY = _tmpVecA.y; fxSecZ = _tmpVecA.z;
        }
        cCometActive++;
      } else {
        cm.grp.visible = false;
        cm.active = false;
      }
    }
    fxSecCount = cCometActive || asts.length;
    if (cCometActive === 0 && comets.length > 0) {
      cCometX = comets[0].p0.x; cCometY = comets[0].p0.y; cCometZ = comets[0].p0.z;
      fxSecX = cAstX; fxSecY = cAstY; fxSecZ = cAstZ;
    }
  } else if (activeTheme === 'midnight') {
    fxType = 'astrolabe+meteors';
    const astros = themeFX.midnight.astrolabes;
    fxCount = astros.length;
    for (let i = 0; i < astros.length; i++) {
      const a = astros[i];
      const y = a.baseY + Math.sin(t * 0.85 + a.ph) * 0.14;
      a.grp.position.y = y;
      a.outer.rotation.y = t * a.spd + a.ph;
      a.outer.rotation.x = Math.sin(t * 0.4 + a.ph) * 0.16;
      a.mid.rotation.y = -t * a.spd * 1.55 + a.ph;
      a.mid.rotation.x = 0.55 + Math.cos(t * 0.52 + a.ph) * 0.24;
      a.rune.rotation.z = t * a.spd * 2.1;
      if (i === 0) {
        fxX = a.grp.position.x; fxY = y; fxZ = a.grp.position.z;
        fxAng = a.outer.rotation.y;
      }
    }

    const meteors = themeFX.midnight.meteors;
    for (let i = 0; i < meteors.length; i++) {
      const m = meteors[i];
      const cyc = (t + m.off) % m.period;
      if (cyc <= m.dur) {
        const u = cyc / m.dur;
        const inv = 1 - u;
        _tmpVecA.set(
          inv * inv * m.p0.x + 2 * inv * u * m.pc.x + u * u * m.p1.x,
          inv * inv * m.p0.y + 2 * inv * u * m.pc.y + u * u * m.p1.y,
          inv * inv * m.p0.z + 2 * inv * u * m.pc.z + u * u * m.p1.z
        );
        _tmpVecB.set(
          2 * inv * (m.pc.x - m.p0.x) + 2 * u * (m.p1.x - m.pc.x),
          2 * inv * (m.pc.y - m.p0.y) + 2 * u * (m.p1.y - m.pc.y),
          2 * inv * (m.pc.z - m.p0.z) + 2 * u * (m.p1.z - m.pc.z)
        ).normalize();
        m.grp.visible = true;
        m.grp.position.copy(_tmpVecA);
        _tmpQuat.setFromUnitVectors(_xAxis, _tmpVecB);
        m.grp.quaternion.copy(_tmpQuat);
        const env = Math.sin(u * Math.PI);
        const lenSc = 0.45 + 0.85 * env;
        const widSc = 0.35 + 0.85 * env;
        m.grp.scale.set(lenSc, widSc, widSc);
        m.active = true;
        if (fxSecCount === 0) {
          fxSecX = _tmpVecA.x; fxSecY = _tmpVecA.y; fxSecZ = _tmpVecA.z;
        }
        fxSecCount++;
      } else {
        m.grp.visible = false;
        m.active = false;
      }
    }
    if (fxSecCount === 0 && meteors.length > 0) {
      fxSecX = meteors[0].p0.x; fxSecY = meteors[0].p0.y; fxSecZ = meteors[0].p0.z;
    }
  } else if (activeTheme === 'sakura') {
    fxType = 'sakura_ribbons+orbs';
    const ribs = themeFX.sakura.ribbons;
    for (let i = 0; i < ribs.length; i++) {
      ribs[i].mesh.rotation.y = t * ribs[i].spd;
      ribs[i].mesh.position.y = Math.sin(t * 0.65 + i * 2.2) * 0.14;
    }
    if (ribs[0]?.tex) {
      ribs[0].tex.offset.x = (t * 0.22) % 1;
    }

    const pInst = themeFX.sakura.petalInst;
    const pList = themeFX.sakura.petals;
    fxCount = pList.length;
    if (pInst) {
      for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        const th = p.u0 + t * p.spd;
        const r = p.rBase + Math.sin(th * 2.0 + p.phOff) * p.rAmp + Math.sin(t * 0.9 + p.sw) * 0.38 + p.rJitter;
        const x = Math.cos(th) * r;
        const z = Math.sin(th) * r;
        const y = p.yCenter + Math.sin(th * p.turns + p.phOff) * p.yAmp + Math.cos(t * 1.1 + p.sw) * 0.22 + p.yJitter;
        dummy.position.set(x, y, z);
        dummy.rotation.set(
          t * p.rotSpd + p.sw,
          th + t * 0.8 * p.dir,
          Math.sin(t * 1.9 + p.sw) * 0.9
        );
        dummy.scale.setScalar(p.sc);
        dummy.updateMatrix();
        pInst.setMatrixAt(i, dummy.matrix);
        if (i === 0) {
          fxX = x; fxY = y; fxZ = z; fxAng = th;
        }
      }
      pInst.instanceMatrix.needsUpdate = true;
    }

    const orbs = themeFX.sakura.orbs;
    const orbHalos = themeFX.sakura.orbHalos;
    fxSecCount = orbs.length;
    for (let i = 0; i < orbs.length; i++) {
      const o = orbs[i];
      const x = o.x0 + Math.sin(t * o.spd + o.ph) * 0.42;
      const y = o.y0 + Math.sin(t * o.spd * 1.35 + o.ph) * 0.32;
      const z = o.z0 + Math.cos(t * o.spd * 0.85 + o.ph) * 0.42;
      const pulse = 0.88 + 0.18 * Math.sin(t * 2.6 + o.ph);
      o.mesh.position.set(x, y, z);
      o.mesh.scale.setScalar(o.sc * pulse);
      if (orbHalos) {
        dummy.position.set(x, y, z);
        dummy.quaternion.copy(qCam);
        dummy.scale.setScalar(o.sc * (0.95 + 0.22 * Math.sin(t * 2.6 + o.ph)));
        dummy.updateMatrix();
        orbHalos.setMatrixAt(i, dummy.matrix);
      }
      if (i === 0) {
        fxSecX = x; fxSecY = y; fxSecZ = z;
      }
    }
    if (orbHalos) orbHalos.instanceMatrix.needsUpdate = true;
  } else if (activeTheme === 'wood') {
    fxType = 'ember_plumes+dragon_lanterns';
    const eInst = themeFX.wood.emberInst;
    const embers = themeFX.wood.embers;
    fxCount = embers.length;
    if (eInst) {
      for (let i = 0; i < embers.length; i++) {
        const e = embers[i];
        e.prog = (e.prog + e.spd * dt) % 1;
        const u = e.prog;
        const ang = e.ang0 + t * e.swirl + u * 2.4;
        const spread = e.rad * (0.65 + 0.55 * u);
        const x = e.cx + Math.cos(ang) * spread;
        const z = e.cz + Math.sin(ang) * spread;
        const y = e.y0 + u * e.ySpan;
        const fade = Math.sin(u * Math.PI);
        const tw = 0.65 + 0.35 * Math.sin(t * e.twinkle + e.ph);
        dummy.position.set(x, y, z);
        dummy.quaternion.copy(qCam);
        dummy.rotateZ(t * 1.4 + e.ph);
        dummy.scale.setScalar(e.sc * (0.45 + 0.75 * fade) * tw);
        dummy.updateMatrix();
        eInst.setMatrixAt(i, dummy.matrix);
        _tmpCol.copy(e.baseCol).multiplyScalar(fade * tw * 1.15);
        eInst.setColorAt(i, _tmpCol);
        if (i === 0) {
          fxX = x; fxY = y; fxZ = z; fxAng = ang;
        }
      }
      eInst.instanceMatrix.needsUpdate = true;
      if (eInst.instanceColor) eInst.instanceColor.needsUpdate = true;
    }

    const iInst = themeFX.wood.incenseInst;
    const incs = themeFX.wood.incenses;
    if (iInst) {
      for (let i = 0; i < incs.length; i++) {
        const p = incs[i];
        p.prog = (p.prog + p.spd * dt) % 1;
        const u = p.prog;
        const x = p.cx + Math.sin(t * 0.55 + u * 3.8 + p.ph) * 0.42;
        const z = p.cz + Math.cos(t * 0.48 + u * 3.2 + p.ph) * 0.42;
        const y = p.y0 + u * p.ySpan;
        const fade = Math.sin(u * Math.PI);
        dummy.position.set(x, y, z);
        dummy.quaternion.copy(qCam);
        dummy.rotateZ(Math.sin(t * 0.4 + p.ph) * 0.35);
        dummy.scale.setScalar(p.sc * (0.65 + 0.95 * u));
        dummy.updateMatrix();
        iInst.setMatrixAt(i, dummy.matrix);
        _tmpCol.setRGB(1.0, 0.81, 0.49).multiplyScalar(fade * 0.85);
        iInst.setColorAt(i, _tmpCol);
      }
      iInst.instanceMatrix.needsUpdate = true;
      if (iInst.instanceColor) iInst.instanceColor.needsUpdate = true;
    }

    const dLanterns = themeFX.wood.dragonLanterns;
    fxSecCount = dLanterns.length;
    for (let i = 0; i < dLanterns.length; i++) {
      const dl = dLanterns[i];
      dl.pivot.rotation.z = Math.sin(t * 2.55 + dl.ph) * dl.ampZ;
      dl.pivot.rotation.x = Math.cos(t * 1.95 + dl.ph) * dl.ampX;
      const sc = 0.62 + 0.16 * Math.sin(t * 4.2 + dl.ph);
      dl.halo.scale.set(sc, sc, 1);
      if (i === 0) {
        dl.pivot.getWorldPosition(_tmpVecC);
        fxSecX = _tmpVecC.x; fxSecY = _tmpVecC.y; fxSecZ = _tmpVecC.z;
      }
    }
    if (dLanterns.length === 0 && incs.length > 0) {
      fxSecCount = incs.length;
      fxSecX = incs[0].cx; fxSecY = incs[0].y0 + incs[0].prog * incs[0].ySpan; fxSecZ = incs[0].cz;
    }
  } else if (activeTheme === 'ocean') {
    fxType = 'spirit_koi_mantas';
    const swimmers = themeFX.ocean.swimmers;
    const shimInst = themeFX.ocean.shimmerInst;
    fxCount = swimmers.length;
    fxSecCount = swimmers.length;
    for (let i = 0; i < swimmers.length; i++) {
      const sw = swimmers[i];
      const u = sw.ph + t * sw.spd;
      const lx = Math.sin(u) * sw.ax;
      const lz = Math.sin(u) * Math.cos(u) * sw.az;
      const dlx = Math.cos(u) * sw.ax * sw.spd;
      const dlz = Math.cos(2 * u) * sw.az * sw.spd;

      const cosR = Math.cos(sw.rot), sinR = Math.sin(sw.rot);
      const x = sw.cx + lx * cosR - lz * sinR;
      const z = sw.cz + lx * sinR + lz * cosR;
      const vx = dlx * cosR - dlz * sinR;
      const vz = dlx * sinR + dlz * cosR;
      const y = WATER_Y + 0.025 + Math.sin(t * 1.6 + sw.swimPh) * 0.010;
      const yaw = Math.atan2(vx, vz);

      sw.root.position.set(x, y, z);
      sw.root.rotation.set(0, yaw, Math.sin(u) * 0.08);
      sw.lastYaw = yaw;

      const w = t * sw.swimSpd + sw.swimPh;
      if (sw.kind === 'koi') {
        sw.parts.tail1.rotation.y = Math.sin(w) * 0.28;
        sw.parts.tail2.rotation.y = Math.sin(w - 0.85) * 0.42;
        sw.parts.tail3.rotation.y = Math.sin(w - 1.70) * 0.54;
        sw.parts.finL.rotation.z = Math.sin(w * 0.5) * 0.22;
        sw.parts.finR.rotation.z = -Math.sin(w * 0.5) * 0.22;
      } else {
        const wingBeat = Math.sin(w) * 0.26;
        sw.parts.wingL.rotation.z = wingBeat;
        sw.parts.wingR.rotation.z = -wingBeat;
        sw.parts.tail1.rotation.y = Math.sin(w - 0.6) * 0.26;
        sw.parts.tail2.rotation.y = Math.sin(w - 1.5) * 0.40;
      }

      if (shimInst) {
        const pulse = 0.88 + 0.20 * Math.sin(t * 2.8 + sw.swimPh);
        dummy.position.set(x, WATER_Y + 0.008, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(sw.sc * pulse, 1, sw.sc * pulse);
        dummy.updateMatrix();
        shimInst.setMatrixAt(i, dummy.matrix);
      }

      if (i === 0) {
        fxX = x; fxY = y; fxZ = z; fxAng = yaw;
      } else if (i === 2) {
        fxSecX = x; fxSecY = y; fxSecZ = z;
      }
    }
    if (shimInst) shimInst.instanceMatrix.needsUpdate = true;
  }

  // 5 & 6) Hoa đăng sen & thiên đăng chỉ chạy ở 4 chủ đề hồ gương (bỏ qua 100% khi ở cosmos)
  if (!isSpaceMode) {
    if (sharedLanternMat) {
      const emberFlicker = 0.92 + 0.11 * Math.sin(t * 3.7) + 0.05 * Math.sin(t * 8.3);
      sharedLanternMat.emissiveIntensity = baseLanternEmissiveIntensity * emberFlicker;
      if (sharedSkyLanternMat) {
        sharedSkyLanternMat.emissiveIntensity = baseLanternEmissiveIntensity * (0.94 + 0.10 * Math.sin(t * 3.1 + 1.2));
      }
    }
    for (let i = 0; i < waterLanterns.length; i++) {
      const wl = waterLanterns[i], uW = wl.userData;
      const x = uW.x0 + Math.sin(t * 0.4 + uW.ph) * 0.15;
      const y = WATER_Y + 0.005 + Math.sin(t * 1.7 + uW.ph) * 0.015;
      const z = uW.z0 + Math.cos(t * 0.35 + uW.ph) * 0.15;
      wl.position.set(x, y, z);
      wl.rotation.y = t * 0.25 + uW.ph;

      if (waterLanternGlows) {
        const pulse = 0.82 + 0.24 * Math.sin(t * uW.flickSpd + uW.ph) + 0.08 * Math.sin(t * 7.1 + uW.ph);
        dummy.position.set(x, y + 0.095 * uW.sc, z);
        dummy.quaternion.copy(qCam);
        dummy.scale.setScalar(uW.sc * pulse);
        dummy.updateMatrix();
        waterLanternGlows.setMatrixAt(i, dummy.matrix);
      }
      if (i === 0) {
        wlSampleX = x; wlSampleY = y; wlSampleZ = z;
      }
    }
    if (waterLanternGlows) waterLanternGlows.instanceMatrix.needsUpdate = true;

    if (skyLanterns) {
      const slD = skyLanterns.userData.data;
      const baseSl = SKY_LANTERN_BASE[activeTheme] || SKY_LANTERN_BASE.midnight;
      for (let k = 0; k < slD.length; k++) {
        const p = slD[k];
        p.y += p.sp * dt;
        if (p.y > 4.2) p.y = WATER_Y + 0.45;
        const x = p.x + Math.sin(t * 0.6 + p.sw) * 0.38;
        const z = p.z + Math.cos(t * 0.5 + p.sw) * 0.38;
        const flicker = 0.84 + 0.20 * Math.sin(t * p.flick + p.sw) + 0.08 * Math.sin(t * 6.4 + p.sw);
        dummy.position.set(x, p.y, z);
        dummy.rotation.set(Math.sin(t + p.sw) * 0.06, t * 0.2 + p.sw, Math.cos(t + p.sw) * 0.06);
        dummy.scale.setScalar(p.s * (0.90 + 0.12 * flicker));
        dummy.updateMatrix();
        skyLanterns.setMatrixAt(k, dummy.matrix);
        _tmpCol2.copy(baseSl).multiplyScalar(flicker);
        skyLanterns.setColorAt(k, _tmpCol2);
        if (k === 0) {
          slSampleX = x; slSampleY = p.y; slSampleZ = z;
        }
      }
      skyLanterns.instanceMatrix.needsUpdate = true;
      if (skyLanterns.instanceColor) skyLanterns.instanceColor.needsUpdate = true;
    }
  }

  // 7) Cập nhật telemetry trực tiếp cho QA kiểm chứng tự động (cả 4 hồ gương & cosmos)
  if (stats) {
    stats.theme = activeTheme;
    stats.isSpace = isSpaceMode;
    stats.time = Math.round(t * 1000) / 1000;
    stats.frame = animFrame;
    stats.ships.count = isSpaceMode ? 0 : (ships.length || cfgShips.length);
    setTriple(stats.ships.samplePos, shipSampleX, shipSampleY, shipSampleZ);
    stats.ships.sampleRotY = Math.round(shipSampleRotY * 10000) / 10000;
    stats.birds.count = isSpaceMode ? 0 : flock.length;
    setTriple(stats.birds.samplePos, birdSampleX, birdSampleY, birdSampleZ);
    stats.birds.sampleWingAngle = Math.round(birdSampleFlap * 10000) / 10000;
    stats.birds.sampleYaw = Math.round(birdSampleYaw * 10000) / 10000;
    stats.wakes.activeCount = isSpaceMode ? 0 : activeWakes;
    setTriple(stats.wakes.samplePos, wakeSampleX, WATER_Y + 0.004, wakeSampleZ);
    stats.wakes.sampleScale = Math.round(wakeSampleSc * 10000) / 10000;
    stats.waterLanterns.count = isSpaceMode ? 0 : waterLanterns.length;
    setTriple(stats.waterLanterns.samplePos, wlSampleX, wlSampleY, wlSampleZ);
    stats.skyLanterns.count = isSpaceMode ? 0 : (skyLanterns ? skyLanterns.userData.data.length : 0);
    setTriple(stats.skyLanterns.samplePos, slSampleX, slSampleY, slSampleZ);
    stats.themeFX.type = fxType;
    stats.themeFX.count = fxCount;
    setTriple(stats.themeFX.samplePos, fxX, fxY, fxZ);
    stats.themeFX.sampleAngle = Math.round(fxAng * 10000) / 10000;
    stats.themeFX.secondaryCount = fxSecCount;
    setTriple(stats.themeFX.secondarySamplePos, fxSecX, fxSecY, fxSecZ);

    const cs = stats.cosmos;
    if (cs) {
      const C = themeFX.cosmos;
      cs.planets.count = isSpaceMode ? C.planets.length : 0;
      setTriple(cs.planets.samplePos, cPlanetX, cPlanetY, cPlanetZ);
      cs.planets.sampleRotY = Math.round(cPlanetRotY * 10000) / 10000;
      setTriple(cs.planets.moonPos, cMoonX, cMoonY, cMoonZ);
      cs.constellations.count = isSpaceMode ? C.constellations.length : 0;
      cs.constellations.starCount = isSpaceMode ? C.constellationStarCount : 0;
      cs.constellations.samplePulse = Math.round(cConstPulse * 10000) / 10000;
      setTriple(cs.constellations.samplePos, cConstX, cConstY, cConstZ);
      cs.stars.count = isSpaceMode ? C.starCount : 0;
      cs.stars.sampleRotY = Math.round(cStarRotY * 10000) / 10000;
      cs.stars.sampleTime = isSpaceMode ? Math.round(t * 1000) / 1000 : 0;
      cs.asteroids.count = isSpaceMode ? C.asteroids.length : 0;
      setTriple(cs.asteroids.samplePos, cAstX, cAstY, cAstZ);
      cs.asteroids.sampleRot = Math.round(cAstRot * 10000) / 10000;
      cs.comets.count = isSpaceMode ? C.comets.length : 0;
      cs.comets.activeCount = isSpaceMode ? cCometActive : 0;
      setTriple(cs.comets.samplePos, cCometX, cCometY, cCometZ);
    }
  }
}

export function updateBackdrop(t, dt, view) {
  if (!quad) return;
  const safeT = Number.isFinite(t) ? t : 0;
  const safeDt = Math.min(0.05, Math.max(0, Number.isFinite(dt) ? dt : 0.016));
  lastTime = safeT;
  animFrame++;

  const u = quad.material.uniforms;
  u.viewSize.value.set(innerWidth, innerHeight);
  u.wt.value = safeT % 3600;
  u.drift.value = (u.drift.value + safeDt * 0.00055) % 1;
  u.horizon.value = view.horizon; u.zoom.value = view.zoom; u.shiftPx.value.set(view.shiftX, view.shiftY);
  if (water && water.visible) {
    water.material.uniforms.wt.value = safeT % 3600;
  }

  updateAnimatedWorld(safeT, safeDt);

  if (petals) {
    const d = petals.userData.data;
    const isSakura = petals.userData.key === 'sakura';
    const isCosmos = petals.userData.key === 'cosmos';
    const qCam = ctx.camera.quaternion;
    for (let k = 0; k < d.length; k++) {
      const p = d[k];
      p.y += p.vy * safeDt;
      p.x += (Math.sin(safeT * 0.7 + p.sw) * (isSakura ? 0.48 : isCosmos ? 0.18 : 0.30) + (isSakura ? 0.24 : isCosmos ? 0.04 : 0.12)) * safeDt;
      p.z += (Math.cos(safeT * 0.5 + p.sw) * (isCosmos ? 0.14 : 0.20)) * safeDt;
      const yMin = isCosmos ? -5.8 : -1.32;
      const yMax = isCosmos ? 7.6 : 8.2;
      if (p.y < yMin) { p.y = yMax - 0.3; p.x = (Math.random() - 0.5) * 24; p.z = (Math.random() - 0.5) * 24; }
      else if (p.y > yMax) { p.y = yMin + 0.3; p.x = (Math.random() - 0.5) * 24; p.z = (Math.random() - 0.5) * 24; }
      dummy.position.set(p.x, p.y, p.z);
      dummy.quaternion.copy(qCam);
      if (isSakura) dummy.rotateZ(safeT * p.rs + p.sw);
      const pulse = isSakura ? 1.0 : (0.65 + 0.35 * Math.sin(safeT * 2.2 + p.sw));
      dummy.scale.setScalar(p.s * pulse);
      dummy.updateMatrix();
      petals.setMatrixAt(k, dummy.matrix);
    }
    petals.instanceMatrix.needsUpdate = true;
  }
}
export const glow = glowTex;
