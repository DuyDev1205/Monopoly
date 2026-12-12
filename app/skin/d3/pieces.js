// Quân cờ (8 tượng nhân vật flagship WLOP với shader Live2D 2.5D + 6 hoạt ảnh), công trình Việt Nam thích ứng 5 chủ đề,
// 12 bộ xúc xắc xa xỉ PBR (khảm vàng, chạm lõm bumpMap sắc nét, hào quang hạ cánh), phi thuyền đồng thau, kho báu, hiệu ứng.
import {
  THREE, ctx, TILE, TH, tp, faceNear, canvas, texOf, rr, FONT, wlop, flat, toWlop, contactShadow, glowTex, col, mixHex, ease, rnd, seeded, MAXANI, SKIN_BASE,
} from './core.js';
import { onFx, setTileTarget } from './board.js';
import {
  prewarmVfx3d, getSharedDebrisGeo, getSharedBeamGeo,
  impactFlash3d, shockwave3d, warpPortal3d, burst3d, bankruptVortex3d, orbitalStrike3d,
} from './vfx3d.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
const glbCache = new Map();
const houseGlbReady = new Set();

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

function glb(path) {
  if (!glbCache.has(path)) {
    glbCache.set(
      path,
      loader.loadAsync(path).then((gl) => {
        if (gl && path.includes('/houses/') && !houseGlbReady.has(path)) {
          houseGlbReady.add(path);
          const p = ensurePerf();
          if (p) p.houseGlbsLoaded = houseGlbReady.size;
        }
        return gl;
      }).catch((e) => { console.warn('không nạp được', path, e); return null; })
    );
  }
  return glbCache.get(path);
}

const maxAniso = () => Math.min(16, ctx.renderer?.capabilities?.getMaxAnisotropy?.() || MAXANI || 8);

// Exact sRGB <-> Linear LUTs for fast linear-space premultiplied alpha mipmapping (zero white/dark halo)
const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const s = i / 255;
  SRGB_TO_LIN[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}
const LIN_LUT_N = 4096;
const LIN_TO_SRGB = new Uint8Array(LIN_LUT_N + 1);
for (let i = 0; i <= LIN_LUT_N; i++) {
  const l = i / LIN_LUT_N;
  const s = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
  LIN_TO_SRGB[i] = Math.min(255, Math.max(0, Math.round(s * 255)));
}
const linToSrgbByte = (l) => LIN_TO_SRGB[l <= 0 ? 0 : l >= 1 ? LIN_LUT_N : (l * LIN_LUT_N + 0.5) | 0];
const IS_LE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

// Dedicated off-thread Web Worker for 3072x1152 linear-space premultiplied alpha processing (0ms main-thread freeze!)
const STANDEE_WORKER_SRC = `
const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const s = i / 255;
  SRGB_TO_LIN[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}
const LIN_LUT_N = 4096;
const LIN_TO_SRGB = new Uint8Array(LIN_LUT_N + 1);
for (let i = 0; i <= LIN_LUT_N; i++) {
  const l = i / LIN_LUT_N;
  const s = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
  LIN_TO_SRGB[i] = Math.min(255, Math.max(0, Math.round(s * 255)));
}
const linToSrgbByte = (l) => LIN_TO_SRGB[l <= 0 ? 0 : l >= 1 ? LIN_LUT_N : (l * LIN_LUT_N + 0.5) | 0];
const IS_LE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
let sc = null, sg = null;

self.onmessage = async (ev) => {
  const { id, url, release } = ev.data || {};
  if (release) {
    if (sc) { sc.width = 1; sc.height = 1; sc = null; sg = null; }
    return;
  }
  try {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const blob = await resp.blob();
    const bmp = await createImageBitmap(blob);
    const w = bmp.width, h = bmp.height;
    if (!w || !h) { bmp.close(); throw new Error('empty'); }
    if (!sc) { sc = new OffscreenCanvas(w, h); sg = sc.getContext('2d', { willReadFrequently: true }); }
    else if (sc.width !== w || sc.height !== h) { sc.width = w; sc.height = h; }
    sg.clearRect(0, 0, w, h);
    sg.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const src = sg.getImageData(0, 0, w, h).data;
    const out = new Uint8Array(w * h * 4);
    if (IS_LE && (src.byteOffset & 3) === 0) {
      const src32 = new Uint32Array(src.buffer, src.byteOffset, w * h);
      const out32 = new Uint32Array(out.buffer);
      for (let y = 0; y < h; y++) {
        const srcRow = y * w;
        const dstRow = (h - 1 - y) * w;
        for (let x = 0; x < w; x++) {
          const p = src32[srcRow + x];
          const a = p >>> 24;
          if (a < 5) continue;
          if (a === 255) { out32[dstRow + x] = p; }
          else {
            const af = a / 255;
            const pr = linToSrgbByte(SRGB_TO_LIN[p & 255] * af);
            const pg = linToSrgbByte(SRGB_TO_LIN[(p >>> 8) & 255] * af);
            const pb = linToSrgbByte(SRGB_TO_LIN[(p >>> 16) & 255] * af);
            out32[dstRow + x] = (pr | (pg << 8) | (pb << 16) | (a << 24)) >>> 0;
          }
        }
      }
    } else {
      const rowBytes = w * 4;
      for (let y = 0; y < h; y++) {
        const srcRow = y * rowBytes, dstRow = (h - 1 - y) * rowBytes;
        for (let x = 0; x < rowBytes; x += 4) {
          const si = srcRow + x, a = src[si + 3];
          if (a < 5) continue;
          const di = dstRow + x;
          if (a === 255) { out[di] = src[si]; out[di+1] = src[si+1]; out[di+2] = src[si+2]; out[di+3] = 255; }
          else {
            const af = a / 255;
            out[di] = linToSrgbByte(SRGB_TO_LIN[src[si]] * af);
            out[di+1] = linToSrgbByte(SRGB_TO_LIN[src[si+1]] * af);
            out[di+2] = linToSrgbByte(SRGB_TO_LIN[src[si+2]] * af);
            out[di+3] = a;
          }
        }
      }
    }
    self.postMessage({ id, ok: true, w, h, buf: out.buffer }, [out.buffer]);
  } catch (err) {
    self.postMessage({ id, ok: false, err: String(err) });
  }
};
`;

let _standeeWorker = null;
let _standeeWorkerBlobUrl = null;
let _standeeWorkerDisabled = false;
let _standeeWorkerSeq = 0;
const _standeeWorkerPend = new Map();

function getStandeeWorker() {
  if (_standeeWorkerDisabled) return null;
  if (_standeeWorker) return _standeeWorker;
  if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function' || typeof URL?.createObjectURL !== 'function') {
    _standeeWorkerDisabled = true;
    return null;
  }
  try {
    const blob = new Blob([STANDEE_WORKER_SRC], { type: 'application/javascript' });
    const wUrl = URL.createObjectURL(blob);
    _standeeWorkerBlobUrl = wUrl;
    const w = new Worker(wUrl);
    // KHÔNG revoke blob URL ngay lập tức (gây race condition với luồng Worker tải script!)
    w.onmessage = (ev) => {
      if (_standeeWorkerBlobUrl) {
        try { URL.revokeObjectURL(_standeeWorkerBlobUrl); } catch {}
        _standeeWorkerBlobUrl = null;
      }
      const { id, ok, w: iw, h: ih, buf } = ev.data || {};
      const p = _standeeWorkerPend.get(id);
      if (!p) return;
      _standeeWorkerPend.delete(id);
      clearTimeout(p.timer);
      p.res(ok ? { w: iw, h: ih, buf } : null);
    };
    w.onerror = () => {
      _standeeWorkerDisabled = true;
      _standeeWorker = null;
      if (_standeeWorkerBlobUrl) {
        try { URL.revokeObjectURL(_standeeWorkerBlobUrl); } catch {}
        _standeeWorkerBlobUrl = null;
      }
      for (const p of _standeeWorkerPend.values()) { clearTimeout(p.timer); p.res(null); }
      _standeeWorkerPend.clear();
    };
    _standeeWorker = w;
    return w;
  } catch {
    _standeeWorkerDisabled = true;
    return null;
  }
}

function makePremulDataTexture(out, w, h) {
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.premultiplyAlpha = false; // already accurately premultiplied in linear space
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = maxAniso();
  t.userData = { premultipliedLinear: true, width: w, height: h };
  t.needsUpdate = true;
  return t;
}

function loadStandeeViaWorker(path) {
  const w = getStandeeWorker();
  if (!w) return Promise.resolve(null);
  let absUrl;
  try {
    absUrl = new URL(path, (typeof document !== 'undefined' && document.baseURI) || location.href).href;
    if (!/^https?:|^tauri:/.test(absUrl)) return Promise.resolve(null);
  } catch {
    return Promise.resolve(null);
  }
  const id = ++_standeeWorkerSeq;
  return new Promise((res) => {
    const timer = setTimeout(() => {
      if (_standeeWorkerPend.has(id)) {
        _standeeWorkerPend.delete(id);
        res(null);
      }
    }, 4500);
    _standeeWorkerPend.set(id, { res, timer });
    try {
      w.postMessage({ id, url: absUrl });
    } catch {
      clearTimeout(timer);
      _standeeWorkerPend.delete(id);
      res(null);
    }
  }).then((msg) => {
    if (!msg?.buf) return null;
    const t0 = performance.now();
    const dt = makePremulDataTexture(new Uint8Array(msg.buf), msg.w, msg.h);
    const p = ensurePerf();
    if (p) p.standeeLoadMs = +(p.standeeLoadMs + (performance.now() - t0)).toFixed(2);
    return dt;
  });
}

// Single reusable software scratch canvas fallback (willReadFrequently avoids GPU->CPU readback stalls)
let _standeeScratch = null;
function getStandeeScratch(w, h) {
  if (!_standeeScratch) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    _standeeScratch = [c, g];
  } else if (_standeeScratch[0].width !== w || _standeeScratch[0].height !== h) {
    _standeeScratch[0].width = w;
    _standeeScratch[0].height = h;
  }
  return _standeeScratch;
}

export function releaseStandeeScratch() {
  if (_standeeScratch) {
    _standeeScratch[0].width = 1;
    _standeeScratch[0].height = 1;
    _standeeScratch = null;
  }
  if (_standeeWorker) {
    try { _standeeWorker.postMessage({ release: true }); } catch {}
  }
}

function buildPremulMipTexture(img) {
  const t0 = performance.now();
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return null;
  const [, g] = getStandeeScratch(w, h);
  g.clearRect(0, 0, w, h);
  g.drawImage(img, 0, 0, w, h);
  const src = g.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  if (IS_LE && (src.byteOffset & 3) === 0) {
    const src32 = new Uint32Array(src.buffer, src.byteOffset, w * h);
    const out32 = new Uint32Array(out.buffer);
    for (let y = 0; y < h; y++) {
      const srcRow = y * w;
      const dstRow = (h - 1 - y) * w; // flipY = false: row 0 -> bottom (v=0), row h-1 -> top (v=1)
      for (let x = 0; x < w; x++) {
        const p = src32[srcRow + x];
        const a = p >>> 24;
        if (a < 5) continue; // strict (0,0,0,0) exterior kills white halo across every mip level
        if (a === 255) {
          out32[dstRow + x] = p;
        } else {
          const af = a / 255;
          const pr = linToSrgbByte(SRGB_TO_LIN[p & 255] * af);
          const pg = linToSrgbByte(SRGB_TO_LIN[(p >>> 8) & 255] * af);
          const pb = linToSrgbByte(SRGB_TO_LIN[(p >>> 16) & 255] * af);
          out32[dstRow + x] = (pr | (pg << 8) | (pb << 16) | (a << 24)) >>> 0;
        }
      }
    }
  } else {
    const rowBytes = w * 4;
    for (let y = 0; y < h; y++) {
      const srcRow = y * rowBytes;
      const dstRow = (h - 1 - y) * rowBytes;
      for (let x = 0; x < rowBytes; x += 4) {
        const si = srcRow + x;
        const a = src[si + 3];
        if (a < 5) continue;
        const di = dstRow + x;
        if (a === 255) {
          out[di] = src[si];
          out[di + 1] = src[si + 1];
          out[di + 2] = src[si + 2];
          out[di + 3] = 255;
        } else {
          const af = a / 255;
          out[di] = linToSrgbByte(SRGB_TO_LIN[src[si]] * af);
          out[di + 1] = linToSrgbByte(SRGB_TO_LIN[src[si + 1]] * af);
          out[di + 2] = linToSrgbByte(SRGB_TO_LIN[src[si + 2]] * af);
          out[di + 3] = a;
        }
      }
    }
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.premultiplyAlpha = false; // already accurately premultiplied in linear space
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = maxAniso();
  t.userData = { premultipliedLinear: true, width: w, height: h };
  t.needsUpdate = true;
  const p = ensurePerf();
  if (p) p.standeeLoadMs = +(p.standeeLoadMs + (performance.now() - t0)).toFixed(2);
  return t;
}

const texLoader = new THREE.TextureLoader();
const standeeTexCache = new Map();
const standeeTexReady = new Map();
const standeeGpuUploaded = new WeakSet();
const standeeProcessQueue = [];
let standeeQueueScheduled = false;

function scheduleStandeeQueue() {
  if (standeeQueueScheduled || !standeeProcessQueue.length) return;
  standeeQueueScheduled = true;
  const runNext = () => {
    standeeQueueScheduled = false;
    const job = standeeProcessQueue.shift();
    if (job) job.fn();
    if (standeeProcessQueue.length) scheduleStandeeQueue();
  };
  const nextPriority = standeeProcessQueue[0]?.priority;
  if (nextPriority) {
    setTimeout(runNext, 0);
  } else if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(runNext);
  } else {
    setTimeout(runNext, 16);
  }
}

function enqueueStandeeProcess(path, fn, priority = false) {
  const job = { path, fn, priority: !!priority };
  if (priority) {
    let idx = 0;
    while (idx < standeeProcessQueue.length && standeeProcessQueue[idx].priority) idx++;
    standeeProcessQueue.splice(idx, 0, job);
  } else {
    standeeProcessQueue.push(job);
  }
  scheduleStandeeQueue();
}

function promoteStandeeProcess(path) {
  const i = standeeProcessQueue.findIndex((j) => j.path === path);
  if (i <= 0) return;
  const [job] = standeeProcessQueue.splice(i, 1);
  job.priority = true;
  let idx = 0;
  while (idx < standeeProcessQueue.length && standeeProcessQueue[idx].priority) idx++;
  standeeProcessQueue.splice(idx, 0, job);
}

function recordStandeeReady(path, tex) {
  if (!tex) return;
  standeeTexReady.set(path, tex);
  const p = ensurePerf();
  if (p) {
    p.standeeLoadedCount = standeeTexReady.size;
    const m = /sprite_c(\d+)\.webp/.exec(path);
    if (m) {
      const id = +m[1];
      if (!p.standeePrewarmedIds.includes(id)) {
        p.standeePrewarmedIds.push(id);
        p.standeePrewarmedIds.sort((a, b) => a - b);
      }
    }
  }
}

function uploadTextureGpu(tex) {
  if (!tex || standeeGpuUploaded.has(tex) || !ctx.renderer?.initTexture) return false;
  try {
    ctx.renderer.initTexture(tex);
    standeeGpuUploaded.add(tex);
    return true;
  } catch {
    return false;
  }
}

function loadStandeeTex(path, { priority = false } = {}) {
  if (standeeTexReady.has(path)) return Promise.resolve(standeeTexReady.get(path));
  if (priority) promoteStandeeProcess(path);
  if (!standeeTexCache.has(path)) {
    standeeTexCache.set(path, (async () => {
      // Ưu tiên xử lý 3072x1152 premul-alpha trên Web Worker riêng (0ms chặn luồng chính!)
      const workerTex = await loadStandeeViaWorker(path);
      if (workerTex) {
        recordStandeeReady(path, workerTex);
        return workerTex;
      }
      // Dự phòng luồng chính (trình duyệt cũ / file://)
      return new Promise((res) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.decoding = 'async';
        const fallbackLoad = () => {
          texLoader.load(
            path,
            (t) => {
              t.colorSpace = THREE.SRGBColorSpace;
              t.premultiplyAlpha = true;
              t.anisotropy = maxAniso();
              t.wrapS = THREE.ClampToEdgeWrapping;
              t.wrapT = THREE.ClampToEdgeWrapping;
              t.generateMipmaps = true;
              t.minFilter = THREE.LinearMipmapLinearFilter;
              t.magFilter = THREE.LinearFilter;
              t.needsUpdate = true;
              recordStandeeReady(path, t);
              res(t);
            },
            undefined,
            () => res(null)
          );
        };
        const onDecoded = () => {
          enqueueStandeeProcess(path, () => {
            try {
              const dt = buildPremulMipTexture(img);
              if (dt) {
                recordStandeeReady(path, dt);
                res(dt);
                return;
              }
            } catch {}
            fallbackLoad();
          }, priority);
        };
        img.src = path;
        if (typeof img.decode === 'function') {
          img.decode().then(onDecoded, () => {
            if (img.complete && img.naturalWidth > 0) onDecoded();
            else {
              img.onload = onDecoded;
              img.onerror = () => res(null);
            }
          });
        } else {
          img.onload = onDecoded;
          img.onerror = () => res(null);
        }
      });
    })());
  }
  return standeeTexCache.get(path);
}

export function getPreferredHeroIds() {
  const out = [];
  const add = (id) => {
    const n = (((id | 0) % 8) + 8) % 8;
    if (!out.includes(n)) out.push(n);
  };
  try {
    const raw = localStorage.getItem('ctp_setup');
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) arr.forEach((p, i) => add(Number.isInteger(p?.char) ? p.char : i));
    }
  } catch {}
  let isCosmosMap = false;
  try { isCosmosMap = JSON.parse(localStorage.getItem('ctp_map')) === 'cosmos'; } catch {}
  const fallback = isCosmosMap ? [4, 5, 6, 7, 0, 1, 2, 3] : [0, 1, 2, 3, 4, 5, 6, 7];
  fallback.forEach(add);
  return out;
}

export function getActiveHeroIds() {
  return getPreferredHeroIds().slice(0, 4);
}

export function isStandeeReady(id) {
  const n = (((id | 0) % 8) + 8) % 8;
  return standeeTexReady.has(`${SKIN_BASE}chars/sprite_c${n}.webp`);
}

export async function prewarmHeroStandee(id, { priority = false, uploadGpu = true } = {}) {
  const n = (((id | 0) % 8) + 8) % 8;
  const tex = await loadStandeeTex(`${SKIN_BASE}chars/sprite_c${n}.webp`, { priority });
  if (tex && uploadGpu && !standeeGpuUploaded.has(tex)) {
    await new Promise((r) => setTimeout(r, 0));
    uploadTextureGpu(tex);
  }
  return tex;
}

export function getHouseGlbNames() {
  return [...BUILD[1], ...BUILD.resort, ...BUILD[2], ...BUILD[3], ...BUILD[4]];
}

export function prewarmHouseGlbByName(name) {
  if (!name) return Promise.resolve(null);
  return glb(`${SKIN_BASE}models3/houses/${name}.glb`);
}

export function prewarmPieceTextures() {
  const t1 = filigreeHaloTex();
  const t2 = stepRippleTex();
  const t3 = diceHaloTex();
  prewarmVfx3d();
  if (ctx.renderer?.initTexture) {
    try {
      ctx.renderer.initTexture(t1);
      ctx.renderer.initTexture(t2);
      ctx.renderer.initTexture(t3);
    } catch {}
  }
}

export function kickstartActiveHeroes() {
  const active = getActiveHeroIds();
  active.forEach((id) => {
    const path = `${SKIN_BASE}chars/sprite_c${id}.webp`;
    if (!standeeTexReady.has(path)) loadStandeeTex(path, { priority: false });
  });
}

export function prioritizeHeroes(ids = []) {
  ids.forEach((id) => {
    const n = (((id | 0) % 8) + 8) % 8;
    loadStandeeTex(`${SKIN_BASE}chars/sprite_c${n}.webp`, { priority: true });
  });
}

// Backwards-compatible non-blocking entry: prewarms ONLY active 4 match heroes incrementally (never all 8 + 13 house GLBs at once!)
export const preloadModels = async () => {
  const active = getActiveHeroIds();
  const out = [];
  for (let i = 0; i < active.length; i++) {
    out.push(await prewarmHeroStandee(active[i], { priority: false, uploadGpu: true }));
  }
  return out;
};

// ======================= Business Tour Crisp Vector 4x1 Sprite GLSL Shader & VFX =======================
const STANDEE_VERT = /* glsl */`
uniform float uTime;
uniform float uPhase;
uniform float uWalkAmp;
uniform float uWalkPhase;
uniform float uLean;
uniform float uStretch;
uniform float uSway;
uniform float uCheerAmp;
uniform float uIsBack;
uniform float uFlipX;
uniform float uCharId;
uniform vec2 uSize;

varying vec2 vCellUv;
varying float vHeight;
varying float vCloakMask;

void main() {
  float symU = mix(uv.x, 1.0 - uv.x, uIsBack);
  vCellUv = vec2(symU, uv.y);
  float v = uv.y;
  vHeight = v;

  // Sign flip keeps mirrored back plane (rotation.y = PI) locked parallel behind front at every vertex
  float sx = mix(1.0, -1.0, uIsBack);
  float side = symU - 0.5;
  float absSide = abs(side);
  float sideSign = side >= 0.0 ? 1.0 : -1.0;

  // 1. Strict Feet Ground Lock: shoes at 7% bottom padding stay anchored cleanly on the floor/ring
  float groundLock = smoothstep(0.06, 0.16, v);

  float tAnim = uTime + uPhase;
  float idleWeight = 1.0 - 0.60 * uWalkAmp;
  vec3 disp = vec3(0.0);

  // 2. Crisp Elastic Squash & Stretch anchored at the feet (volume-preserving)
  disp.y += uStretch * v * uSize.y * 0.115 * groundLock;
  disp.x += -uStretch * side * uSize.x * 0.068 * groundLock;

  // 3. Subtle Crisp Idle Breathing (proportioned for 2:3 Business Tour silhouette; face strictly undistorted)
  float breathWave = sin(tAnim * 2.15) + 0.14 * sin(tAnim * 4.30 - 1.15);
  float chestD = (v - 0.54) / 0.12;
  float chestBell = exp(-(chestD * chestD));
  float chestWidthMask = chestBell * (1.0 - smoothstep(0.64, 0.70, v));

  disp.x += sideSign * smoothstep(0.04, 0.24, absSide) * chestWidthMask * (breathWave * 0.0055) * idleWeight * groundLock;
  disp.z += chestBell * ((0.5 + 0.5 * breathWave) * 0.0085) * idleWeight * groundLock;
  disp.y += smoothstep(0.38, 0.66, v) * (breathWave * 0.0085) * idleWeight * groundLock;

  // 4. Poised Subtle Torso Sway & Rigid Head Micro-Tilt (zero facial shear/distortion)
  float swayCycle = sin(tAnim * 1.15) * 0.70 + sin(tAnim * 0.65 + 1.35) * 0.30;
  float torsoCurve = smoothstep(0.14, 0.68, v);
  disp.x += swayCycle * 0.009 * torsoCurve * idleWeight * groundLock;

  float headTilt = (sin(tAnim * 0.92 + 0.75) * 0.014 + sin(tAnim * 1.84 - 0.4) * 0.004) * idleWeight;
  float headMask = smoothstep(0.66, 0.72, v);
  float dyNeck = (v - 0.68) * uSize.y;
  float dxCenter = side * uSize.x;
  disp.x += (-dyNeck * headTilt) * headMask;
  disp.y += (dxCenter * headTilt) * headMask;

  // 5. Gentle Coat / Cape Hem Cloth Sway (strictly outer garment drape, crisp without cartoonish wobble)
  float outerMask = smoothstep(0.18, 0.45, absSide);
  float drapeVert = smoothstep(0.09, 0.22, v) * (1.0 - smoothstep(0.58, 0.70, v));
  float cloakMask = outerMask * drapeVert * groundLock;
  vCloakMask = cloakMask;

  float silkFreq = mix(6.8, 8.0, step(0.5, mod(uCharId, 2.0)));
  float breeze = sin(v * silkFreq - tAnim * 2.6 + symU * 3.1) * 0.68
               + sin(v * (silkFreq * 1.65) - tAnim * 4.1 - side * 4.8) * 0.32;
  float walkFlutter = sin(v * 9.0 - uWalkPhase * 1.05 + absSide * 5.2) * 0.64
                    + cos(v * 14.0 - uWalkPhase * 2.1 + side * 3.8) * 0.36;

  disp.x += (breeze * (0.009 + 0.009 * uWalkAmp) + walkFlutter * 0.014 * uWalkAmp) * cloakMask;
  disp.z += (breeze * (0.014 + 0.012 * uWalkAmp) + walkFlutter * 0.020 * uWalkAmp) * cloakMask;
  disp.z += -uWalkAmp * (0.044 + 0.014 * sin(uWalkPhase * 2.0)) * cloakMask;
  disp.x += sideSign * uWalkAmp * 0.014 * cloakMask * (1.0 - v * 0.40);

  // 6. Snappy Business Tour Walk Cadence: Rhythmic Stride Bob & Subtle Torso Twist
  float stride = sin(uWalkPhase);
  float strideBounce = abs(stride);
  float walkSway = stride * (0.016 * smoothstep(0.14, 0.58, v) + 0.008 * smoothstep(0.58, 0.94, v));
  float walkTwistZ = side * stride * 0.032 * smoothstep(0.20, 0.64, v) * (1.0 - smoothstep(0.66, 0.76, v));
  float walkBobY = (strideBounce * 0.024 - 0.005) * smoothstep(0.08, 0.24, v);

  disp.x += walkSway * uWalkAmp * groundLock;
  disp.y += walkBobY * uWalkAmp * groundLock;
  disp.z += walkTwistZ * uWalkAmp * groundLock;

  // 7. Travel-Direction Forward Tilt (uLean * uFlipX), Emote Sway & Celebratory Cheer Lift
  float leanCurve = smoothstep(0.08, 0.88, v) * v;
  float travelDir = uFlipX < 0.0 ? -1.0 : 1.0;
  disp.x += uLean * travelDir * 0.052 * leanCurve * groundLock;
  disp.z += uLean * 0.075 * leanCurve * groundLock;
  disp.y -= uLean * uLean * 0.010 * leanCurve * groundLock;
  disp.x += uSway * 0.055 * smoothstep(0.10, 0.92, v) * groundLock;

  disp.y += uCheerAmp * 0.014 * smoothstep(0.38, 0.74, v) * groundLock;
  disp.z += uCheerAmp * 0.016 * chestBell * groundLock;

  vec3 pos = position;
  pos.x += disp.x * sx;
  pos.y += disp.y;
  pos.z += disp.z * sx;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

const STANDEE_FRAG = /* glsl */`
uniform sampler2D uMap;
uniform float uTime;
uniform float uPhase;
uniform float uRimGlow;
uniform float uHitFlash;
uniform float uCheerAmp;
uniform float uDieAmt;
uniform float uIsBack;
uniform float uFlipX;
uniform vec2 uTexel;
uniform vec4 uFrameRect;

varying vec2 vCellUv;
varying float vHeight;
varying float vCloakMask;

float sampleAlpha(vec2 p, vec2 lo, vec2 hi) {
  if (p.x < lo.x || p.x > hi.x || p.y < lo.y || p.y > hi.y) return 0.0;
  return texture2D(uMap, p, -0.35).a;
}

vec3 sampleStraight(vec2 p, vec2 lo, vec2 hi, out float a) {
  vec4 t = texture2D(uMap, clamp(p, lo, hi), -0.45);
  a = t.a;
  return a > 0.004 ? clamp(t.rgb / a, 0.0, 1.0) : vec3(0.0);
}

void main() {
  // Flip cleanly inside the active 4x1 cell & clamp strictly with mip-safe inset (zero cross-cell bleed)
  float cellU = uFlipX < 0.0 ? (1.0 - vCellUv.x) : vCellUv.x;
  vec2 rawUv = uFrameRect.xy + vec2(cellU, vCellUv.y) * uFrameRect.zw;
  vec2 uvFoot = vec2(
    length(vec2(dFdx(rawUv.x), dFdy(rawUv.x))),
    length(vec2(dFdx(rawUv.y), dFdy(rawUv.y)))
  );
  vec2 pad = max(uTexel * 1.5, min(uvFoot * 0.55, uFrameRect.zw * 0.02));
  vec2 uvLo = uFrameRect.xy + pad;
  vec2 uvHi = uFrameRect.xy + uFrameRect.zw - pad;
  vec2 uvC = clamp(rawUv, uvLo, uvHi);

  // Premultiplied-linear mipmapped sample (razor-sharp at top-down & 360 inspect, zero white cutout halo)
  float rawA = 0.0;
  vec3 baseRgb = sampleStraight(uvC, uvLo, uvHi, rawA);
  if (rawA < 0.022) discard;

  // Translucent-safe fwidth-aware edge fade: preserves crystal glass space helmets (~0.18-0.65 alpha) cleanly
  float aaBand = clamp(fwidth(rawA) * 0.16, 0.014, 0.038);
  float alpha = rawA * smoothstep(0.02, 0.02 + aaBand + 0.02, rawA);
  if (alpha < 0.014) discard;

  // Screen-pixel-aware interior-only micro-sharpen (crisp faces/trims at top-down zoom, zero halo or glass distortion)
  vec2 stepUv = max(uTexel, min(uvFoot * 0.80, uFrameRect.zw * 0.018));
  float aR, aL, aU, aD;
  vec3 cR = sampleStraight(uvC + vec2(stepUv.x, 0.0), uvLo, uvHi, aR);
  vec3 cL = sampleStraight(uvC - vec2(stepUv.x, 0.0), uvLo, uvHi, aL);
  vec3 cU = sampleStraight(uvC + vec2(0.0, stepUv.y), uvLo, uvHi, aU);
  vec3 cD = sampleStraight(uvC - vec2(0.0, stepUv.y), uvLo, uvHi, aD);

  float wR = smoothstep(0.65, 0.94, aR);
  float wL = smoothstep(0.65, 0.94, aL);
  float wU = smoothstep(0.65, 0.94, aU);
  float wD = smoothstep(0.65, 0.94, aD);
  float wSum = wR + wL + wU + wD;
  vec3 blurRgb = wSum > 0.001
    ? (cR * wR + cL * wL + cU * wU + cD * wD) / wSum
    : baseRgb;
  float interiorMask = smoothstep(0.76, 0.96, rawA) * (wSum * 0.25);
  vec3 detail = clamp((baseRgb - blurRgb) * 0.26, vec3(-0.14), vec3(0.14));
  vec3 sharpRgb = clamp(baseRgb + detail * interiorMask, 0.0, 1.0);

  // Preserve crisp sRGB->Linear vector art colors (subtle cool velvet depth on mirrored back)
  vec3 col = sharpRgb * mix(vec3(1.0), vec3(0.86, 0.85, 0.92), uIsBack);

  // Crisp INNER-only silhouette highlight strictly on solid body for active turn / cheer / hit (never muddies glass helmets)
  float solidMask = smoothstep(0.78, 0.96, rawA);
  float edgeInner = 0.0;
  if ((uRimGlow > 0.001 || uCheerAmp > 0.001 || uHitFlash > 0.001) && solidMask > 0.01) {
    vec2 r1 = max(uTexel * 2.2, stepUv * 1.45);
    float sR = sampleAlpha(uvC + vec2(r1.x, 0.0), uvLo, uvHi);
    float sL = sampleAlpha(uvC - vec2(r1.x, 0.0), uvLo, uvHi);
    float sU = sampleAlpha(uvC + vec2(0.0, r1.y), uvLo, uvHi);
    float sD = sampleAlpha(uvC - vec2(0.0, r1.y), uvLo, uvHi);
    edgeInner = clamp(1.0 - min(min(sR, sL), min(sU, sD)), 0.0, 1.0);

    if (uRimGlow > 0.001) {
      vec2 grad = vec2(sL - sR, sD - sU);
      float gLen = length(grad);
      vec2 edgeN = gLen > 0.001 ? grad / gLen : vec2(0.0, 1.0);
      float flipSign = uFlipX < 0.0 ? -1.0 : 1.0;
      vec2 rimDir = normalize(vec2(mix(0.55, -0.55, uIsBack) * flipSign, 0.83));
      float dirCatch = 0.35 + 0.65 * smoothstep(-0.30, 0.85, dot(edgeN, rimDir));

      float sw = 0.5 + 0.5 * sin(vHeight * 5.2 - uTime * 2.0 + uPhase);
      float sweep = 0.62 + 0.38 * (sw * sw);
      float rimMask = edgeInner * dirCatch * sweep * smoothstep(0.08, 0.22, vHeight) * solidMask;
      vec3 rimGold = vec3(1.0, 0.72, 0.20);
      col += rimGold * rimMask * uRimGlow;
    }
  }

  // Celebratory golden pulse during cheer / victory
  if (uCheerAmp > 0.001) {
    float cb = 0.5 + 0.5 * sin(vHeight * 6.0 - uTime * 5.2 + uPhase);
    float cheerBand = cb * cb;
    col += vec3(1.0, 0.74, 0.24) * (edgeInner * 0.44 + cheerBand * 0.12) * uCheerAmp * solidMask;
  }

  // Warm crimson recoil hit-flash during hit / emote-no
  if (uHitFlash > 0.001) {
    col = mix(col, vec3(0.95, 0.09, 0.06), uHitFlash * 0.44 * solidMask);
    col += vec3(1.0, 0.14, 0.08) * edgeInner * uHitFlash * 0.68 * solidMask;
  }

  // Dignified slow desaturation & dim on die
  if (uDieAmt > 0.001) {
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, vec3(luma) * vec3(0.50, 0.53, 0.65), uDieAmt * 0.78);
  }

  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`;

const SYNC_UNIFORMS = ['uTime', 'uWalkAmp', 'uWalkPhase', 'uLean', 'uStretch', 'uSway', 'uRimGlow', 'uHitFlash', 'uCheerAmp', 'uDieAmt', 'uFlipX'];
const WALK_BEATS = [2, 0, 3, 0];
const CHAR_PHASES = [0.0, 1.55, 3.10, 4.65, 0.78, 2.33, 3.88, 5.43];
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

let _filigreeTex = null;
function filigreeHaloTex() {
  if (_filigreeTex) return _filigreeTex;
  const N = 512, cx = N / 2, cy = N / 2;
  const [c, g] = canvas(N, N);

  // Soft golden radial ambient aura wash
  const rg = g.createRadialGradient(cx, cy, 110, cx, cy, 248);
  rg.addColorStop(0.0, 'rgba(255, 224, 130, 0.00)');
  rg.addColorStop(0.45, 'rgba(255, 214, 108, 0.16)');
  rg.addColorStop(0.76, 'rgba(255, 234, 162, 0.26)');
  rg.addColorStop(0.90, 'rgba(255, 200, 88, 0.10)');
  rg.addColorStop(1.0, 'rgba(255, 200, 88, 0.00)');
  g.fillStyle = rg;
  g.fillRect(0, 0, N, N);

  g.save();
  g.translate(cx, cy);

  // Outer ornate double gold rings
  g.strokeStyle = 'rgba(255, 232, 152, 0.92)';
  g.lineWidth = 4.2;
  g.beginPath(); g.arc(0, 0, 214, 0, Math.PI * 2); g.stroke();

  g.strokeStyle = 'rgba(255, 214, 110, 0.58)';
  g.lineWidth = 2.0;
  g.beginPath(); g.arc(0, 0, 198, 0, Math.PI * 2); g.stroke();

  // Inner fine filigree circle
  g.strokeStyle = 'rgba(255, 238, 178, 0.65)';
  g.lineWidth = 2.2;
  g.setLineDash([12, 8]);
  g.beginPath(); g.arc(0, 0, 158, 0, Math.PI * 2); g.stroke();
  g.setLineDash([]);

  // 8 Imperial diamond finials + lotus filigree petals around the halo
  for (let i = 0; i < 8; i++) {
    g.save();
    g.rotate((i * Math.PI) / 4);
    const major = i % 2 === 0;
    const r0 = major ? 214 : 206;
    const sz = major ? 15 : 10;

    g.fillStyle = major ? 'rgba(255, 246, 202, 0.96)' : 'rgba(255, 220, 128, 0.85)';
    g.beginPath();
    g.moveTo(0, -r0 - sz);
    g.lineTo(sz * 0.58, -r0);
    g.lineTo(0, -r0 + sz * 0.82);
    g.lineTo(-sz * 0.58, -r0);
    g.closePath();
    g.fill();

    // Subtle filigree scroll curves flanking each cardinal finial
    g.strokeStyle = 'rgba(255, 224, 132, 0.72)';
    g.lineWidth = 2.2;
    g.beginPath();
    g.arc(0, 0, 182, -Math.PI / 2 - 0.24, -Math.PI / 2 + 0.24);
    g.stroke();

    // Inner star dot
    g.fillStyle = 'rgba(255, 244, 196, 0.88)';
    g.beginPath();
    g.arc(0, -158, major ? 4.4 : 2.8, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // 24 fine celestial degree ticks
  g.strokeStyle = 'rgba(255, 228, 146, 0.55)';
  g.lineWidth = 1.6;
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI * 2) / 24;
    g.beginPath();
    g.moveTo(Math.cos(a) * 199, Math.sin(a) * 199);
    g.lineTo(Math.cos(a) * 212, Math.sin(a) * 212);
    g.stroke();
  }
  g.restore();

  _filigreeTex = texOf(c);
  return _filigreeTex;
}

let _stepRippleTex = null;
let _stepRippleGeo = null;
function stepRippleTex() {
  if (_stepRippleTex) return _stepRippleTex;
  const N = 256, cx = N / 2, cy = N / 2;
  const [c, g] = canvas(N, N);
  const rg = g.createRadialGradient(cx, cy, 42, cx, cy, 122);
  rg.addColorStop(0.0, 'rgba(255, 242, 188, 0.00)');
  rg.addColorStop(0.55, 'rgba(255, 224, 128, 0.20)');
  rg.addColorStop(0.76, 'rgba(255, 246, 204, 0.92)');
  rg.addColorStop(0.86, 'rgba(255, 212, 102, 0.50)');
  rg.addColorStop(1.0, 'rgba(255, 200, 82, 0.00)');
  g.fillStyle = rg;
  g.fillRect(0, 0, N, N);

  g.save();
  g.translate(cx, cy);
  g.strokeStyle = 'rgba(255, 250, 220, 0.95)';
  g.lineWidth = 2.6;
  g.beginPath(); g.arc(0, 0, 96, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 4; i++) {
    g.save();
    g.rotate((i * Math.PI) / 2);
    g.fillStyle = 'rgba(255, 250, 224, 0.95)';
    g.beginPath();
    g.moveTo(0, -106); g.lineTo(5, -96); g.lineTo(0, -86); g.lineTo(-5, -96); g.closePath();
    g.fill();
    g.restore();
  }
  g.restore();
  _stepRippleTex = texOf(c);
  return _stepRippleTex;
}

function spawnStepRipple(pos, color = '#ffe28a', { scale = 1.0, sparks = 5 } = {}) {
  if (!ctx.groups.fx || !pos) return;
  if (!_stepRippleGeo) _stepRippleGeo = new THREE.PlaneGeometry(0.46, 0.46);

  const ringMat = new THREE.MeshBasicMaterial({
    map: stepRippleTex(),
    color: mixHex(color, '#ffe89c', 0.68),
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(_stepRippleGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.rotation.z = Math.random() * Math.PI * 2;
  ring.position.set(pos.x, TH + 0.015, pos.z);
  ring.scale.setScalar(0.5 * scale);
  ring.renderOrder = 3;
  ring.raycast = () => {};
  onFx(ring);
  ctx.groups.fx.add(ring);

  const t0 = performance.now();
  const life = 0.56;
  ctx.anims.add((_t, dt) => {
    const a = (performance.now() - t0) / 1000 / life;
    if (a >= 1) {
      ctx.groups.fx.remove(ring);
      ringMat.dispose();
      return false;
    }
    const e = ease.outCubic(a);
    ring.scale.setScalar((0.52 + e * 1.38) * scale);
    ring.rotation.z += dt * 1.45;
    ringMat.opacity = (a < 0.14 ? a / 0.14 : (1 - (a - 0.14) / 0.86)) * 0.86;
    return true;
  });

  // Lightweight golden stardust motes rising off the tile/plinth
  for (let k = 0; k < sparks; k++) {
    const ang = (k / Math.max(1, sparks)) * Math.PI * 2 + rnd(-0.4, 0.4);
    const rad = rnd(0.08, 0.19) * scale;
    const sMat = new THREE.SpriteMaterial({
      map: glowTex(),
      color: k % 2 === 0 ? '#fff3c4' : mixHex(color, '#ffd978', 0.55),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sp = new THREE.Sprite(sMat);
    sp.position.set(pos.x + Math.cos(ang) * rad, TH + 0.04 + rnd(0, 0.05), pos.z + Math.sin(ang) * rad);
    const sz = rnd(0.055, 0.105) * scale;
    sp.scale.setScalar(sz);
    sp.raycast = () => {};
    onFx(sp);
    ctx.groups.fx.add(sp);

    const vx = Math.cos(ang) * rnd(0.28, 0.62) * scale;
    const vz = Math.sin(ang) * rnd(0.28, 0.62) * scale;
    let vy = rnd(0.45, 0.98) * scale;
    const sLife = rnd(0.42, 0.68);
    const st0 = performance.now();
    ctx.anims.add((_t, dt) => {
      const a = (performance.now() - st0) / 1000 / sLife;
      if (a >= 1) {
        ctx.groups.fx.remove(sp);
        sMat.dispose();
        return false;
      }
      vy -= 1.25 * dt;
      sp.position.x += vx * dt;
      sp.position.y = Math.max(TH + 0.02, sp.position.y + vy * dt);
      sp.position.z += vz * dt;
      sMat.opacity = (1 - a) * (0.72 + 0.28 * Math.sin(a * 18));
      sp.scale.setScalar(sz * (1 - 0.45 * a));
      return true;
    });
  }
}

// ======================= quân cờ (Business Tour vector 4x1 sắc nét · đế vòng tối giản) =======================
export let tokens = [];
export let curPid = 0;
let tokensGen = 0;
const TOKEN_H = 1.16;
const PLINTH_Y = 0.016;
const SLOTS = [[0], [-0.20, 0.20], [-0.26, 0, 0.26], [-0.28, -0.09, 0.09, 0.28]];
const CORNER_SLOTS = [
  [[0, 0.62]],
  [[-0.22, 0.62], [0.22, 0.62]],
  [[-0.25, 0.54], [0.25, 0.54], [0.0, 0.84]],
  [[-0.22, 0.54], [0.22, 0.54], [-0.22, 0.84], [0.22, 0.84]],
];
const ANIM = { idle: 'idle', walk: 'walk', jump: 'jump', 'emote-yes': 'cheer', 'emote-no': 'hit', die: 'die' };
const camYaw = () => {
  const c = ctx.camera?.position;
  return c ? Math.atan2(c.x - (ctx.cam?.tx || 0), c.z - (ctx.cam?.tz || 0)) : Math.PI / 4;
};
const camEl = () => {
  const c = ctx.camera?.position;
  if (!c) return 0.72;
  const dx = c.x - (ctx.cam?.tx || 0);
  const dy = c.y - (ctx.cam?.ty || 0);
  const dz = c.z - (ctx.cam?.tz || 0);
  return Math.atan2(dy, Math.hypot(dx, dz) || 1);
};
const standeeTopPitch = () => THREE.MathUtils.clamp((camEl() - 0.20) * 0.34, 0, 0.22);

let _sharedStandeeGeo = null;
let _sharedPlinthGeos = null;
let _warmupStandeeHolder = null;

function getSharedStandeeGeo() {
  if (!_sharedStandeeGeo) {
    const h = TOKEN_H * 1.13;
    const w = h * (768 / 1152);
    _sharedStandeeGeo = new THREE.PlaneGeometry(w, h, 18, 32);
  }
  return _sharedStandeeGeo;
}

function getSharedPlinthGeos() {
  if (!_sharedPlinthGeos) {
    _sharedPlinthGeos = {
      base: new THREE.CylinderGeometry(0.148, 0.162, 0.011, 48),
      band: new THREE.TorusGeometry(0.156, 0.007, 12, 48),
      rim: new THREE.TorusGeometry(0.138, 0.0038, 12, 48),
      glowRing: new THREE.RingGeometry(0.185, 0.245, 48),
      filigreeOuter: new THREE.PlaneGeometry(0.74, 0.74),
      filigreeInner: new THREE.PlaneGeometry(0.48, 0.48),
      turnGem: new THREE.OctahedronGeometry(0.075, 0),
    };
  }
  return _sharedPlinthGeos;
}

// Persistent tiny shader-warmup standee mesh (keeps STANDEE_VERT/STANDEE_FRAG compiled & alive in WebGLPrograms cache)
export function getWarmupStandee() {
  if (_warmupStandeeHolder) return _warmupStandeeHolder;
  const h = TOKEN_H * 1.13;
  const w = h * (768 / 1152);
  let tex = null;
  for (const t of standeeTexReady.values()) { tex = t; break; }
  if (!tex) {
    tex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
  }
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: tex },
      uTime: { value: 0 },
      uPhase: { value: 0 },
      uWalkAmp: { value: 0 },
      uWalkPhase: { value: 0 },
      uLean: { value: 0 },
      uStretch: { value: 0 },
      uSway: { value: 0 },
      uRimGlow: { value: 0 },
      uHitFlash: { value: 0 },
      uCheerAmp: { value: 0 },
      uDieAmt: { value: 0 },
      uIsBack: { value: 0 },
      uFlipX: { value: 1 },
      uCharId: { value: 0 },
      uSize: { value: new THREE.Vector2(w, h) },
      uTexel: { value: new THREE.Vector2(1 / 3072, 1 / 1152) },
      uFrameRect: { value: new THREE.Vector4(0, 0, 0.25, 1) },
    },
    vertexShader: STANDEE_VERT,
    fragmentShader: STANDEE_FRAG,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(getSharedStandeeGeo(), mat);
  mesh.scale.setScalar(0.0001);
  mesh.position.set(0, -10, 0);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  _warmupStandeeHolder = { mesh, mat };
  return _warmupStandeeHolder;
}

function buildCharTokenSync(id, tex) {
  const wrap = new THREE.Group();
  wrap.rotation.order = 'YXZ';
  const claspGrp = new THREE.Group();
  const rig = new THREE.Group();
  wrap.add(rig);

  const hasShader = !!tex;
  const charPhase = CHAR_PHASES[id] ?? ((id * 1.618) % 6.283);
  let frontMat = null, backMat = null;
  let cameoFrameMat = null;

  if (hasShader) {
    tex.anisotropy = Math.max(tex.anisotropy || 1, maxAniso());
    const texW = tex.image?.width || 3072;
    const texH = tex.image?.height || 1152;
    // 4x1 Business Tour crisp vector sprite strip (3072x1152, each cell 768x1152 -> exact 2:3 aspect)
    const h = TOKEN_H * 1.13;
    const w = h * (768 / 1152);
    const standeeGeo = getSharedStandeeGeo();

    const makeUniforms = (isBack) => ({
      uMap: { value: tex },
      uTime: { value: 0 },
      uPhase: { value: charPhase },
      uWalkAmp: { value: 0 },
      uWalkPhase: { value: 0 },
      uLean: { value: 0 },
      uStretch: { value: 0 },
      uSway: { value: 0 },
      uRimGlow: { value: 0 },
      uHitFlash: { value: 0 },
      uCheerAmp: { value: 0 },
      uDieAmt: { value: 0 },
      uIsBack: { value: isBack ? 1.0 : 0.0 },
      uFlipX: { value: 1.0 },
      uCharId: { value: id },
      uSize: { value: new THREE.Vector2(w, h) },
      uTexel: { value: new THREE.Vector2(1 / texW, 1 / texH) },
      uFrameRect: { value: new THREE.Vector4(0.0, 0.0, 0.25, 1.0) },
    });

    const makeMat = (isBack) => new THREE.ShaderMaterial({
      uniforms: makeUniforms(isBack),
      vertexShader: STANDEE_VERT,
      fragmentShader: STANDEE_FRAG,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.FrontSide,
      toneMapped: false,
    });

    frontMat = makeMat(false);
    backMat = makeMat(true);

    // Shoes grounded at 7% bottom padding rest cleanly on the sleek floor ring with zero floating gap
    const planeY = h * 0.5 - h * 0.062;
    const front = new THREE.Mesh(standeeGeo, frontMat);
    front.position.set(0, planeY, 0.004);
    front.renderOrder = 4;
    front.frustumCulled = false;
    const back = new THREE.Mesh(standeeGeo, backMat);
    back.position.set(0, planeY, -0.004);
    back.rotation.y = Math.PI;
    back.renderOrder = 4;
    back.frustumCulled = false;
    rig.add(front, back);
  } else {
    // Khung huy hiệu bầu dục viền vàng 24K dự phòng nếu ảnh sprite chưa nạp được
    const h = TOKEN_H * 0.78, rx = 0.31, ry = 0.39;
    cameoFrameMat = wlop('#ecc054', {
      metalness: 0.9, roughness: 0.22, rim: 0.82,
      emissive: col('#d99f2c'), emissiveIntensity: 0.1, shared: false,
    });
    const cameoObs = wlop('#131624', { roughness: 0.34, metalness: 0.24, rim: 0.5 });
    const ovalGeo = new THREE.CircleGeometry(1, 36);
    const frame = new THREE.Mesh(new THREE.TorusGeometry(1, 0.055, 10, 40), cameoFrameMat);
    frame.scale.set(rx, ry, 0.45); frame.position.y = h * 0.54; rig.add(frame);
    const discMat = new THREE.MeshBasicMaterial({ color: '#262b44' });
    const fDisc = new THREE.Mesh(ovalGeo, discMat);
    fDisc.scale.set(rx * 0.97, ry * 0.97, 1); fDisc.position.set(0, h * 0.54, 0.014); rig.add(fDisc);
    const bDisc = new THREE.Mesh(ovalGeo, cameoObs);
    bDisc.scale.set(rx * 0.97, ry * 0.97, 1); bDisc.position.set(0, h * 0.54, -0.014); bDisc.rotation.y = Math.PI; rig.add(bDisc);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, h * 0.18, 12), cameoFrameMat);
    stem.position.y = h * 0.08 + 0.012; rig.add(stem);
  }

  // Bộ điều khiển hoạt ảnh Business Tour 4x1 mượt mà (smooth blend + telemetry cho QA)
  let curAnim = 'idle';
  let shaderTime = 0;
  let stateT = 0;
  let onceMode = false;
  let onceDur = 0.9;

  // Smoothly damped continuous animation channels
  let walkAmp = 0;
  let walkPhase = charPhase;
  let flipX = 1.0;
  let lean = 0;
  let stretch = 0;
  let sway = 0;
  let rimGlow = 0;
  let hitFlash = 0;
  let cheerAmp = 0;
  let dieAmt = 0;
  let landPulse = 0;
  let activeAmt = 0;
  let prevStrideSign = 1;
  let jumpTakeoffFx = false;
  let jumpLandFx = false;
  let cheerBurstIdx = -1;
  let onStepFx = null;

  const animInfo = {
    state: 'idle',
    isWalking: false,
    moving: false,
    walkAmp: 0,
    time: 0,
    hasShader,
    layout: '4x1',
    frameCol: 0,
    frameRow: 0,
    flipX: 1.0,
    lean: 0,
    stretch: 0,
    rimGlow: 0,
    hitFlash: 0,
    active: false,
    charId: id,
    tile: 0,
    worldPos: { x: 0, y: 0, z: 0 },
  };
  wrap.userData.animInfo = animInfo;

  const setFlipX = (v) => {
    flipX = v < 0 ? -1.0 : 1.0;
    animInfo.flipX = flipX;
    if (frontMat) frontMat.uniforms.uFlipX.value = flipX;
    if (backMat) backMat.uniforms.uFlipX.value = flipX;
  };

  const idleColNow = () => {
    // Calm, poised idle cadence staggered by charPhase (~3.6s cycle): Col 0 (~2.45s) -> Col 1 (~1.15s)
    const cyc = (((shaderTime + charPhase * 0.51) % 3.6) + 3.6) % 3.6;
    return cyc < 2.45 ? 0 : 1;
  };

  const isMovingAnim = () => curAnim === 'walk' || (curAnim === 'cheer' && !onceMode);

  const stopWalk = () => {
    if (wrap.userData.dead || !isMovingAnim()) return;
    curAnim = 'idle';
    stateT = 0;
    onceMode = false;
    walkAmp = 0;
    lean = 0;
    const fc = idleColNow();
    animInfo.state = 'idle';
    animInfo.isWalking = false;
    animInfo.walkAmp = 0;
    animInfo.frameCol = fc;
    if (frontMat && backMat) {
      frontMat.uniforms.uWalkAmp.value = 0;
      frontMat.uniforms.uLean.value = 0;
      frontMat.uniforms.uFrameRect.value.set(fc * 0.25, 0.0, 0.25, 1.0);
      backMat.uniforms.uWalkAmp.value = 0;
      backMat.uniforms.uLean.value = 0;
      backMat.uniforms.uFrameRect.value.copy(frontMat.uniforms.uFrameRect.value);
    }
  };

  const play = (n, { once = false } = {}) => {
    const mapped = ANIM[n] || n || 'idle';
    if (curAnim === mapped && !once) return;
    curAnim = mapped;
    stateT = 0;
    onceMode = once;
    onceDur = mapped === 'cheer' ? 1.12 : mapped === 'jump' ? 0.72 : mapped === 'hit' ? 0.58 : mapped === 'die' ? 0.95 : 1.0;
    jumpTakeoffFx = false;
    jumpLandFx = false;
    cheerBurstIdx = -1;
    animInfo.state = curAnim;
    animInfo.isWalking = curAnim === 'walk';
  };

  const triggerLand = () => {
    landPulse = 1.0;
  };

  const mixer = {
    update(dt) {
      const stepDt = Math.min(0.05, Math.max(0, dt || 0));
      shaderTime += stepDt;
      stateT += stepDt;

      if (onceMode && stateT >= onceDur && curAnim !== 'die') {
        onceMode = false;
        if (!wrap.userData.dead) {
          curAnim = 'idle';
          stateT = 0;
        }
      }

      const isActive = !!wrap.userData.active;
      activeAmt = damp(activeAmt, isActive ? 1.0 : 0.0, 6.0, stepDt);
      landPulse = Math.max(0, landPulse - stepDt * 4.5);

      const tWave = shaderTime + charPhase;

      // Smooth walk energy blend (crisp entry, brisk clean settle back to exact 0 on idle)
      const walkTarget = curAnim === 'walk' ? 1.0 : 0.0;
      walkAmp = damp(walkAmp, walkTarget, walkTarget > walkAmp ? 14.0 : 16.0, stepDt);
      if (walkTarget === 0 && walkAmp < 0.004) walkAmp = 0;
      if (walkAmp > 0.005) {
        walkPhase += stepDt * (4.2 + 8.2 * walkAmp);
      }

      // Per-state targets (inner warm-gold rim ONLY on active turn / cheer / jump; 0 when idle inactive)
      let leanT = 0;
      let stretchT = 0;
      let swayT = 0;
      let rimT = activeAmt * (0.24 + 0.08 * Math.sin(tWave * 3.1));
      let hitT = 0;
      let cheerT = 0;
      let dieT = wrap.userData.dead ? 1.0 : 0.0;

      let rigY = 0;
      let rigRx = 0;
      let rigRy = 0;
      let rigRz = 0;
      let rigSx = 1;
      let rigSy = 1;

      if (curAnim === 'walk') {
        const s = Math.sin(walkPhase);
        const hop = Math.abs(s);
        leanT = 0.54 + 0.10 * Math.sin(walkPhase * 2.0);
        stretchT = (hop - 0.42) * 0.32;
        rimT += 0.08 * walkAmp * activeAmt;

        rigY = hop * (hasShader ? 0.036 : 0.058) * walkAmp;
        rigRz = (-0.045 * flipX + s * (hasShader ? 0.038 : 0.085)) * walkAmp;
        rigRx = (hasShader ? 0.024 : 0.075) * walkAmp;

        // Golden footstep ripple ring on stride footstrikes
        const signNow = s >= 0 ? 1 : -1;
        if (signNow !== prevStrideSign && walkAmp > 0.45) {
          prevStrideSign = signNow;
          onStepFx?.(0.84, 4);
        }
      } else if (curAnim === 'jump') {
        const u = Math.min(1, stateT / onceDur);
        if (u < 0.16) {
          // Anticipation crouch squash
          const q = Math.sin((u / 0.16) * Math.PI * 0.5);
          stretchT = -0.66 * q;
          leanT = 0.22 * q;
        } else if (u < 0.76) {
          // Airborne leap arc + takeoff/apex stretch
          if (!jumpTakeoffFx) { jumpTakeoffFx = true; onStepFx?.(0.75, 4); }
          const au = (u - 0.16) / 0.60;
          const arc = Math.sin(au * Math.PI);
          rigY = arc * 0.18;
          stretchT = 0.76 * Math.pow(1 - Math.abs(au - 0.18), 1.6) * (0.35 + 0.65 * arc);
          leanT = (0.36 - au * 0.48) * arc;
          rimT += 0.28 * arc;
        } else {
          // Elastic landing squash & rebound
          if (!jumpLandFx) { jumpLandFx = true; onStepFx?.(1.18, 6); }
          const lu = (u - 0.76) / 0.24;
          stretchT = -0.72 * Math.sin(lu * Math.PI) * (1 - 0.35 * lu);
          leanT = 0.14 * Math.sin(lu * Math.PI);
        }
      } else if (curAnim === 'cheer') {
        const u = onceMode ? Math.min(1, stateT / onceDur) : ((stateT % onceDur) / onceDur);
        const env = onceMode ? Math.sin(u * Math.PI) : 1.0;
        const hops = Math.abs(Math.sin(u * Math.PI * 2.0));
        rigY = hops * 0.125 * (0.4 + 0.6 * env);
        // Proud celebratory flourish while staying crisp face-on
        rigRy = Math.sin(u * Math.PI * 2.0) * 0.18 * env;
        rigRz = Math.sin(u * Math.PI * 4.0) * 0.048 * env;
        stretchT = (hops - 0.32) * 0.48 * env;
        swayT = Math.sin(u * Math.PI * 4.0) * 0.36 * env;
        cheerT = 0.35 + 0.65 * env;
        rimT = 0.46 + 0.18 * Math.sin(u * Math.PI * 6.0);

        const bIdx = u < 0.5 ? 0 : 1;
        if (bIdx !== cheerBurstIdx) {
          cheerBurstIdx = bIdx;
          onStepFx?.(1.08, 6);
        }
      } else if (curAnim === 'hit') {
        const u = Math.min(1, stateT / onceDur);
        const k = Math.sin(u * Math.PI);
        const shudder = Math.sin(u * Math.PI * 7.0) * (1 - u);
        leanT = -0.82 * k;
        swayT = shudder * 0.75;
        hitT = Math.pow(1 - u, 1.35) * (0.68 + 0.32 * Math.sin(u * Math.PI * 5.0));
        rigRx = -0.18 * k;
        rigRz = shudder * 0.08;
      } else if (curAnim === 'die') {
        const u = Math.min(1, stateT / onceDur);
        const e = ease.outCubic(u);
        leanT = -0.58 * e;
        dieT = e;
        rimT = 0;
        rigRx = -0.45 * e;
        rigRz = 0.14 * e;
        rigY = -0.02 * e;
      } else if (!hasShader) {
        // Gentle floating idle breath & poise for emergency cameo fallback
        const b = Math.sin(tWave * 2.15);
        rigY = 0.012 + b * 0.015;
        rigRz = Math.sin(tWave * 1.35) * 0.028;
        rigSx = 1 - 0.010 * b;
        rigSy = 1 + 0.016 * b;
      }

      // Add tile-landing impact elastic squash
      if (landPulse > 0.001) {
        stretchT -= Math.sin(landPulse * Math.PI) * 0.52;
      }

      // Smoothly damp shader uniforms for seamless transitions (zero snappy pops)
      lean = damp(lean, leanT, 12.0, stepDt);
      stretch = damp(stretch, stretchT, 18.0, stepDt);
      sway = damp(sway, swayT, 16.0, stepDt);
      rimGlow = damp(rimGlow, rimT, 8.5, stepDt);
      hitFlash = damp(hitFlash, hitT, 22.0, stepDt);
      cheerAmp = damp(cheerAmp, cheerT, 9.0, stepDt);
      dieAmt = damp(dieAmt, dieT, 5.5, stepDt);

      // Apply rig transforms (non-shader cameos also reflect stretch smoothly)
      if (!hasShader) {
        rigSx *= 1 - stretch * 0.075;
        rigSy *= 1 + stretch * 0.11;
        rigRx += lean * 0.14;
      }
      rig.position.set(0, rigY, 0);
      rig.rotation.set(rigRx, rigRy, rigRz);
      rig.scale.set(rigSx, rigSy, 1);

      if (cameoFrameMat) {
        const cb = 0.5 + 0.5 * Math.sin(tWave * 2.3);
        cameoFrameMat.emissiveIntensity =
          (0.08 + 0.07 * cb) * (1 - dieAmt * 0.8) +
          activeAmt * (0.20 + 0.16 * (0.5 + 0.5 * Math.sin(tWave * 3.4))) +
          cheerAmp * 0.36;
      }

      // Compute active 4x1 Business Tour vector sprite frame (0=idle_open, 1=idle_action, 2=walk_left, 3=walk_right)
      // Walk stride frames (Col 2 / Col 3) are STRICTLY reserved for genuine 'walk' movement
      let frameCol = 0;
      const frameRow = 0;
      if (curAnim === 'walk') {
        const norm = (((walkPhase / (Math.PI * 2)) % 1) + 1) % 1;
        frameCol = WALK_BEATS[Math.floor(norm * 4) % 4];
      } else if (curAnim === 'jump') {
        const u = Math.min(1, stateT / onceDur);
        frameCol = (u >= 0.14 && u < 0.78) ? 1 : 0;
      } else if (curAnim === 'cheer') {
        const u = onceMode ? Math.min(1, stateT / onceDur) : ((stateT % onceDur) / onceDur);
        const hopBeat = Math.floor(u * 4) % 2;
        frameCol = hopBeat === 0 ? 1 : 0;
      } else if (curAnim === 'hit' || curAnim === 'die') {
        frameCol = 1;
      } else {
        frameCol = idleColNow();
      }

      // Push uniforms to both front & mirrored back ShaderMaterials
      if (frontMat && backMat) {
        const fu = frontMat.uniforms;
        fu.uTime.value = shaderTime;
        fu.uWalkAmp.value = walkAmp;
        fu.uWalkPhase.value = walkPhase;
        fu.uLean.value = lean;
        fu.uStretch.value = stretch;
        fu.uSway.value = sway;
        fu.uRimGlow.value = rimGlow;
        fu.uHitFlash.value = hitFlash;
        fu.uCheerAmp.value = cheerAmp;
        fu.uDieAmt.value = dieAmt;
        fu.uFlipX.value = flipX;
        fu.uFrameRect.value.set(frameCol * 0.25, 0.0, 0.25, 1.0);

        const bu = backMat.uniforms;
        for (let i = 0; i < SYNC_UNIFORMS.length; i++) {
          const key = SYNC_UNIFORMS[i];
          bu[key].value = fu[key].value;
        }
        bu.uFrameRect.value.copy(fu.uFrameRect.value);
      }

      // Live debug telemetry for QA & inspection
      animInfo.state = curAnim;
      animInfo.isWalking = curAnim === 'walk';
      animInfo.walkAmp = walkAmp;
      animInfo.time = shaderTime;
      animInfo.hasShader = hasShader;
      animInfo.layout = '4x1';
      animInfo.frameCol = frameCol;
      animInfo.frameRow = frameRow;
      animInfo.flipX = flipX;
      animInfo.lean = lean;
      animInfo.stretch = stretch;
      animInfo.rimGlow = rimGlow;
      animInfo.hitFlash = hitFlash;
      animInfo.active = isActive;
    },
  };

  const dispose = () => {
    frontMat?.dispose();
    backMat?.dispose();
    cameoFrameMat?.dispose();
  };

  play('idle');
  return {
    wrap,
    claspGrp,
    mixer,
    play,
    stopWalk,
    isMovingAnim,
    setFlipX,
    userData: wrap.userData,
    setStepFx(fn) { onStepFx = fn; },
    triggerLand,
    dispose,
  };
}

async function charToken(k, { priority = true } = {}) {
  const id = (((k | 0) % 8) + 8) % 8;
  const path = `${SKIN_BASE}chars/sprite_c${id}.webp`;
  const tex = standeeTexReady.get(path) ?? await loadStandeeTex(path, { priority });
  return buildCharTokenSync(id, tex);
}

function plinth(color) {
  // Đế vòng tối giản kiểu Business Tour: bóng tiếp xúc mềm + đĩa hắc diệu thạch siêu mảnh (~0.016) + vòng màu người chơi & viền vàng tinh tế
  const g = new THREE.Group();
  const geos = getSharedPlinthGeos();
  const obs = wlop('#131624', { roughness: 0.36, metalness: 0.25, rim: 0.45 });
  const gold = wlop('#ecc054', {
    metalness: 0.9, roughness: 0.22, rim: 0.78,
    emissive: col('#d9a030'), emissiveIntensity: 0.08, shared: false,
  });
  const pCol = wlop(color, {
    roughness: 0.28, metalness: 0.18,
    emissive: col(color), emissiveIntensity: 0.28, rim: 0.72, shared: false,
  });

  const base = new THREE.Mesh(geos.base, obs);
  base.position.y = 0.006;
  g.add(base);

  const band = new THREE.Mesh(geos.band, pCol);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.011;
  g.add(band);

  const rim = new THREE.Mesh(geos.rim, gold);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.015;
  g.add(rim);

  const sh = contactShadow(0.50, 0.50, 0.84);
  sh.position.y = 0.003;
  g.add(sh);

  g.traverse((o) => { if (o.isMesh && o !== sh) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData.goldMat = gold;
  g.userData.bandMat = pCol;
  return g;
}

function turnArrow(color) {
  const g = new THREE.Group();
  const geos = getSharedPlinthGeos();
  const gem = new THREE.Mesh(
    geos.turnGem,
    wlop(color, { emissive: col(color), emissiveIntensity: 0.8, roughness: 0.18, metalness: 0.3, rim: 0.9 })
  );
  gem.scale.set(0.85, 1.35, 0.85);
  g.add(gem);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.72 }));
  halo.scale.setScalar(0.5); onFx(halo); g.add(halo);
  return g;
}

function skySkiff(color) {
  // phi thuyền thiên văn WLOP (thuyền gỗ gụ + đồng thau + cánh lụa màu người chơi + lõi tinh thể phát sáng)
  const g = new THREE.Group();
  const wood = wlop('#2e1a16', { roughness: 0.45, metalness: 0.18 });
  const brass = wlop('#e8ba54', { metalness: 0.9, roughness: 0.22, rim: 0.8 });
  const sail = wlop(color, { roughness: 0.42, metalness: 0.15, emissive: col(color), emissiveIntensity: 0.16, rim: 0.85 });
  const core = wlop('#9ff6ff', { emissive: col('#4ee2ff'), emissiveIntensity: 1.0, roughness: 0.15 });

  const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.38, 6, 16), wood); hull.rotation.x = Math.PI / 2; hull.scale.set(1.05, 1, 0.82); g.add(hull);
  const keel = new THREE.Mesh(new RoundedBoxGeometry(0.028, 0.045, 0.46, 2, 0.01), brass); keel.position.set(0, -0.07, 0); g.add(keel);
  const deckRim = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.012, 8, 24), brass); deckRim.rotation.x = Math.PI / 2; deckRim.scale.set(1.0, 2.2, 1.0); deckRim.position.y = 0.03; g.add(deckRim);
  const cock = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), core); cock.scale.set(1, 0.8, 1.5); cock.position.set(0, 0.055, 0.1); g.add(cock);

  // cánh lụa đôi giương rộng khảm viền đồng
  const wing = new THREE.Mesh(new RoundedBoxGeometry(0.84, 0.02, 0.17, 2, 0.008), sail); wing.position.set(0, -0.005, 0.02); g.add(wing);
  const spar = new THREE.Mesh(new RoundedBoxGeometry(0.86, 0.026, 0.028, 2, 0.008), brass); spar.position.set(0, 0.005, 0.09); g.add(spar);
  const tailW = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.018, 0.09, 2, 0.008), sail); tailW.position.set(0, 0.02, -0.25); g.add(tailW);
  const fin = new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.15, 0.11, 2, 0.008), sail); fin.position.set(0, 0.095, -0.25); g.add(fin);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.07, 12), brass); nose.rotation.x = Math.PI / 2; nose.position.z = 0.30; g.add(nose);
  const prop = new THREE.Group(); prop.position.z = 0.32;
  [0, Math.PI / 2].forEach((a) => { const b = new THREE.Mesh(new RoundedBoxGeometry(0.028, 0.28, 0.01, 1, 0.004), brass); b.rotation.z = a; prop.add(b); });
  g.add(prop); g.userData.prop = prop;

  const sh = contactShadow(1.25, 0.95, 0.78); sh.name = 'planeShadow';
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.scale.setScalar(1.8); g.userData.size = 1.8;
  g.userData.shadow = sh;
  return g;
}

function planeLeave(plane, dir) {
  const t0 = performance.now(), p0 = plane.position.clone(), sh = plane.userData.shadow;
  ctx.anims.add((t, dt) => {
    const a = (performance.now() - t0) / 900;
    plane.position.copy(p0).addScaledVector(dir, a * 2.6);
    plane.position.y += a * a * 1.6;
    plane.rotation.x = -0.35 * Math.min(1, a * 2);
    plane.userData.prop.rotation.z += dt * 40;
    plane.scale.setScalar(plane.userData.size * Math.max(0.01, 1 - Math.max(0, a - 0.6) / 0.4));
    sh.material.opacity = Math.max(0, 0.78 - a);
    if (a >= 1) { ctx.groups.fx.remove(plane); ctx.groups.fx.remove(sh); return false; }
    return true;
  });
}

function cleanupTokenPlane(tk, flyOff = false) {
  if (!tk?.plane) return;
  const pl = tk.plane;
  tk.plane = null;
  if (flyOff && tk.from && tk.to) {
    const dir = new THREE.Vector3().subVectors(tk.to, tk.from).setY(0);
    if (dir.lengthSq() > 1e-6) dir.normalize();
    else dir.set(0, 0, 1);
    planeLeave(pl, dir);
  } else {
    ctx.groups.fx?.remove(pl);
    if (pl.userData?.shadow) ctx.groups.fx?.remove(pl.userData.shadow);
  }
}

function disposeToken(tk) {
  if (!tk) return;
  cleanupTokenPlane(tk, false);
  ctx.groups.tokens?.remove(tk.grp);
  tk.model?.dispose?.();
  tk.filigreeHalo?.material?.dispose?.();
  tk.innerHalo?.material?.dispose?.();
  tk.plinth?.userData?.goldMat?.dispose?.();
  tk.plinth?.userData?.bandMat?.dispose?.();
}

function assembleToken(p, idx, ch, initYaw, initPitch) {
  const geos = getSharedPlinthGeos();
  const color = p.color || '#ffd23f';
  const grp = new THREE.Group();
  const pl = plinth(color);
  grp.add(pl);

  const glowRing = new THREE.Mesh(
    geos.glowRing,
    flat(color, { transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
  );
  glowRing.rotation.x = -Math.PI / 2; glowRing.position.y = 0.008; glowRing.renderOrder = 1; glowRing.raycast = () => {}; grp.add(glowRing);

  // Active-turn rotating 24K golden filigree halo ring around the sleek base ring
  const filigreeHalo = new THREE.Mesh(
    geos.filigreeOuter,
    new THREE.MeshBasicMaterial({
      map: filigreeHaloTex(),
      color: '#ffe390',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
  filigreeHalo.rotation.x = -Math.PI / 2;
  filigreeHalo.position.y = 0.011;
  filigreeHalo.renderOrder = 2;
  filigreeHalo.visible = false;
  filigreeHalo.raycast = () => {};
  onFx(filigreeHalo);
  grp.add(filigreeHalo);

  const innerHalo = new THREE.Mesh(
    geos.filigreeInner,
    new THREE.MeshBasicMaterial({
      map: filigreeHaloTex(),
      color: mixHex(color, '#fff1be', 0.58),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
  innerHalo.rotation.x = -Math.PI / 2;
  innerHalo.position.y = 0.013;
  innerHalo.renderOrder = 2;
  innerHalo.visible = false;
  innerHalo.raycast = () => {};
  onFx(innerHalo);
  grp.add(innerHalo);

  const arrow = turnArrow(color); arrow.visible = false; grp.add(arrow);
  if (ch) {
    ch.wrap.position.y = PLINTH_Y;
    ch.wrap.rotation.order = 'YXZ';
    ch.wrap.rotation.y = initYaw;
    ch.wrap.rotation.x = -initPitch;
    grp.add(ch.wrap);
    grp.userData.animInfo = ch.userData.animInfo;
  }

  const tk = {
    grp, plinth: pl, model: ch, color, ring: glowRing, filigreeHalo, innerHalo, arrow,
    mine: p.mine ?? !p.bot, tile: 0, from: null, to: null, t0: 0, dur: 0, arc: 0,
    cur: idx === curPid, activeAmt: idx === curPid ? 1 : 0, out: false,
    walkEnd: 0, lastStepFx: 0, plane: null,
  };
  if (ch) {
    ch.setStepFx((scale, sparks) => {
      const nowMs = performance.now();
      if (tk.out || nowMs - tk.lastStepFx < 140) return;
      tk.lastStepFx = nowMs;
      spawnStepRipple(tk.grp.position, tk.color, { scale, sparks });
    });
  }
  return tk;
}

export function setTokens(players) {
  const gen = ++tokensGen;
  tokens.forEach(disposeToken);
  tokens = [];
  ctx.readyAt = performance.now();
  const initYaw = camYaw();
  const initPitch = standeeTopPitch();

  // Fast synchronous warm-start path: if all active match heroes are already prewarmed in cache, assemble instantly (<1ms)!
  const allReady = players.every((p) => {
    const id = (((p.char ?? 0) | 0) % 8 + 8) % 8;
    return standeeTexReady.has(`${SKIN_BASE}chars/sprite_c${id}.webp`);
  });
  if (allReady) {
    const built = players.map((p, idx) => {
      const id = (((p.char ?? 0) | 0) % 8 + 8) % 8;
      const tex = standeeTexReady.get(`${SKIN_BASE}chars/sprite_c${id}.webp`);
      const ch = buildCharTokenSync(id, tex);
      return assembleToken(p, idx, ch, initYaw, initPitch);
    });
    built.forEach((tk) => ctx.groups.tokens.add(tk.grp));
    tokens = built;
    return Promise.resolve();
  }

  // Cold-start async path: prioritize ONLY active match heroes & yield cleanly between sprites
  return Promise.all(players.map(async (p, idx) => {
    const ch = await charToken(p.char ?? 0, { priority: true });
    return assembleToken(p, idx, ch, initYaw, initPitch);
  })).then((built) => {
    if (gen !== tokensGen) {
      built.forEach(disposeToken);
      return;
    }
    built.forEach((tk) => ctx.groups.tokens.add(tk.grp));
    tokens = built;
  });
}

export function emote(pid, e) {
  const tk = tokens[pid], m = tk?.model; if (!m || tk.from) return;
  if (e === 'victory') m.play(Math.random() < 0.5 ? 'jump' : 'emote-yes', { once: true });
  else if (e === 'shock') m.play('emote-no', { once: true });
  else if (e === 'out') { m.wrap.userData.dead = true; m.play('die', { once: true }); }
}
function slotPos(tile, k, n) {
  if (tile % 8 === 0) {
    const [ax, ss] = CORNER_SLOTS[Math.min(n, 4) - 1][k] || [0, 0.68];
    return tp(tile, ax, ss, TH);
  }
  const a = SLOTS[Math.min(n, 4) - 1][k] ?? 0;
  return tp(tile, a, 0.78, TH);
}

export function placeToken(pid, place, opt = {}) {
  const tk = tokens[pid]; if (!tk || !place || !TILE[place.tile]) return;
  tk.out = !!place.out; tk.grp.visible = !tk.out;
  tk.tile = place.tile;
  const target = slotPos(place.tile, place.k, place.n);
  const dur = Number(opt.dur);
  const dx = target.x - tk.grp.position.x;
  const dz = target.z - tk.grp.position.z;
  const dist = Math.hypot(dx, dz);

  // Instant snap (render(), layoutTokens(), fast mode, initial placement, or zero-distance):
  // ALWAYS cleanly cancel any in-flight move/flight and return walk/fly animation to calm idle!
  if (!(dur > 0) || !tk.to || dist < 0.005) {
    if (tk.plane) cleanupTokenPlane(tk, true);
    tk.grp.position.copy(target);
    tk.to = target;
    tk.from = null;
    tk.dur = 0;
    tk.arc = 0;
    tk.walkEnd = 0;
    if (tk.model) {
      tk.model.wrap.position.set(0, PLINTH_Y, 0);
      tk.model.stopWalk?.();
      const info = tk.model.userData?.animInfo;
      if (info) {
        info.tile = tk.tile;
        info.moving = false;
        info.isWalking = info.state === 'walk';
        info.worldPos.x = target.x;
        info.worldPos.y = target.y;
        info.worldPos.z = target.z;
      }
    }
    return;
  }

  if (tk.plane) cleanupTokenPlane(tk, false);
  tk.from = tk.grp.position.clone();
  tk.to = target;
  tk.t0 = performance.now();
  tk.dur = dur;
  tk.arc = opt.arc ?? 0.35;
  tk.walkEnd = 0;

  if (tk.model && dist > 0.01) {
    // Project travel vector onto camera right vector (cos(yaw), -sin(yaw)) to flip cleanly along movement direction
    const yaw = camYaw();
    const projRight = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    if (Math.abs(projRight) > 0.01) {
      tk.model.setFlipX?.(projRight < 0 ? -1.0 : 1.0);
    }
  }
  if (tk.arc >= 1) {
    tk.plane = skySkiff(tk.color); ctx.groups.fx.add(tk.plane, tk.plane.userData.shadow);
    tk.arc = Math.min(tk.arc * 0.62, 1.5);
    if (tk.model) tk.model.play('emote-yes', { fade: 0.1 });
    return;
  }
  if (tk.model) {
    tk.model.play(tk.arc >= 0.7 ? 'jump' : 'walk', { fade: 0.08 });
    spawnStepRipple(tk.from, tk.color, { scale: 0.82, sparks: 4 });
    tk.lastStepFx = performance.now();
  }
}
export function setCurrent(pid) { curPid = pid; tokens.forEach((tk, i) => { tk.cur = i === pid; }); }

const _flyDir = new THREE.Vector3();
const _flyOff = new THREE.Vector3();

function updateTokens(t, now, dt) {
  const yaw = camYaw();
  const topPitch = standeeTopPitch();
  const inspectId = ctx.inspectId ?? -1;
  tokens.forEach((tk, pid) => {
    const m = tk.model;
    const isActive = (pid === curPid || tk.cur) && !tk.out;
    if (m) m.wrap.userData.active = isActive;

    // 1. Advance movement & enforce arrival snap FIRST so mixer updates against exact post-arrival state
    if (tk.from && tk.plane) {
      const k = tk.dur > 0 ? Math.min(1, Math.max(0, (now - tk.t0) / tk.dur)) : 1;
      const pl = tk.plane;
      _flyDir.subVectors(tk.to, tk.from).setY(0);
      const len = _flyDir.length() || 1;
      _flyDir.divideScalar(len);
      const u = THREE.MathUtils.clamp((k - 0.18) / 0.68, 0, 1), e = ease.inOut(u);
      tk.grp.position.lerpVectors(tk.from, tk.to, e);
      const lift = Math.sin(u * Math.PI) * tk.arc + 0.42 * Math.min(1, k / 0.18) * Math.min(1, (1 - k) / 0.14);
      pl.position.copy(tk.grp.position).add(_flyOff.set(0, lift + 0.12, 0));
      if (k < 0.18) pl.position.addScaledVector(_flyDir, -(1 - k / 0.18) * 1.2).y += (1 - k / 0.18) * 1.0;
      pl.rotation.set(0, Math.atan2(_flyDir.x, _flyDir.z), 0); pl.rotateX(-Math.cos(u * Math.PI) * 0.35 * (u > 0 && u < 1 ? 1 : 0));
      pl.userData.prop.rotation.z += dt * 45;
      const sh = pl.userData.shadow; sh.position.set(pl.position.x, TH + 0.01, pl.position.z); sh.material.opacity = 0.78 / (1 + lift * 1.2);
      if (m) { m.wrap.position.y = k < 0.18 ? PLINTH_Y : Math.max(PLINTH_Y, lift + 0.02); m.wrap.position.x = k < 0.18 ? 0 : -_flyDir.x * 0.06; m.wrap.position.z = k < 0.18 ? 0 : -_flyDir.z * 0.06; }
      if (k >= 1) {
        tk.grp.position.copy(tk.to);
        tk.from = null;
        tk.dur = 0;
        tk.walkEnd = 0;
        if (m) { m.wrap.position.set(0, PLINTH_Y, 0); m.triggerLand?.(); m.stopWalk?.(); }
        spawnStepRipple(tk.to, tk.color, { scale: 1.32, sparks: 8 });
        warpPortal3d(tk.to, tk.color, 0.72);
        tk.lastStepFx = now;
        planeLeave(pl, _flyDir.clone());
        tk.plane = null;
      }
    } else if (tk.from) {
      const k = tk.dur > 0 ? Math.min(1, Math.max(0, (now - tk.t0) / tk.dur)) : 1;
      const e = ease.inOut(k);
      tk.grp.position.lerpVectors(tk.from, tk.to, e);
      if (m) m.wrap.position.y = PLINTH_Y + Math.sin(k * Math.PI) * tk.arc;
      if (k > 0.12 && k < 0.88 && now - tk.lastStepFx > 175) {
        tk.lastStepFx = now;
        spawnStepRipple(tk.grp.position, tk.color, { scale: 0.78, sparks: 4 });
      }
      if (k >= 1) {
        tk.grp.position.copy(tk.to);
        tk.from = null;
        tk.dur = 0;
        if (m) { m.wrap.position.set(0, PLINTH_Y, 0); m.triggerLand?.(); }
        tk.walkEnd = now;
        spawnStepRipple(tk.to, tk.color, { scale: 1.22, sparks: 7 });
        tk.lastStepFx = now;
      }
    } else if (m && !m.wrap.userData.dead && m.isMovingAnim?.()) {
      // Ironclad stationary invariant: a non-moving piece can NEVER loop walk/fly forever.
      // Allows only a brief 105ms inter-step grace window between consecutive tile hops.
      if (!tk.walkEnd) tk.walkEnd = now;
      if (now - tk.walkEnd > 105) {
        tk.walkEnd = 0;
        m.wrap.position.set(0, PLINTH_Y, 0);
        m.stopWalk?.();
      }
    } else if (tk.walkEnd) {
      tk.walkEnd = 0;
    }

    // 2. Tick character shader/frame mixer AFTER movement state is resolved
    m?.mixer.update(dt);

    // 3. Keep debug telemetry 100% synced with world transform & movement state
    if (m?.userData?.animInfo) {
      const info = m.userData.animInfo;
      info.tile = tk.tile;
      info.moving = !!tk.from;
      info.isWalking = !!(tk.from || info.state === 'walk');
      info.worldPos.x = tk.grp.position.x;
      info.worldPos.y = tk.grp.position.y;
      info.worldPos.z = tk.grp.position.z;
    }

    // 4. Smoothly billboard-face camera yaw + subtle top-down pitch (upright 0 pitch during 360° Inspect)
    if (m) {
      const dampK = Math.min(1, (dt || 0.016) * 10);
      if (inspectId !== pid) {
        let d = yaw - m.wrap.rotation.y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        m.wrap.rotation.y += d * dampK;
      }
      const targetPitch = inspectId === pid ? 0 : -topPitch;
      m.wrap.rotation.x += (targetPitch - m.wrap.rotation.x) * dampK;
    }

    // Active-turn rotating golden filigree aura & sleek base ring pulse
    tk.activeAmt = damp(tk.activeAmt ?? 0, isActive ? 1 : 0, 6.5, Math.min(0.05, dt || 0.016));
    const act = tk.activeAmt;
    const pulse = Math.sin(t * 3.4 + pid);

    tk.ring.material.opacity = act * (0.44 + 0.24 * pulse);
    tk.ring.scale.setScalar(1 + act * 0.08 * pulse);

    if (tk.filigreeHalo) {
      tk.filigreeHalo.visible = act > 0.01;
      if (tk.filigreeHalo.visible) {
        tk.filigreeHalo.rotation.z = t * 0.56 + pid;
        tk.filigreeHalo.scale.setScalar(0.96 + 0.065 * pulse);
        tk.filigreeHalo.material.opacity = act * (0.72 + 0.22 * pulse);
      }
    }
    if (tk.innerHalo) {
      tk.innerHalo.visible = act > 0.01;
      if (tk.innerHalo.visible) {
        tk.innerHalo.rotation.z = -t * 0.94 - pid;
        tk.innerHalo.scale.setScalar(0.98 - 0.045 * pulse);
        tk.innerHalo.material.opacity = act * (0.46 + 0.18 * Math.cos(t * 4.2 + pid));
      }
    }
    if (tk.plinth?.userData?.goldMat) {
      tk.plinth.userData.goldMat.emissiveIntensity = 0.06 + 0.05 * (0.5 + 0.5 * Math.sin(t * 2.2 + pid)) + act * (0.24 + 0.14 * (0.5 + 0.5 * pulse));
    }
    if (tk.plinth?.userData?.bandMat) {
      tk.plinth.userData.bandMat.emissiveIntensity = 0.24 + act * (0.42 + 0.18 * (0.5 + 0.5 * pulse));
    }

    tk.arrow.visible = isActive && !tk.from;
    if (tk.arrow.visible) { tk.arrow.position.y = TOKEN_H + 0.36 + Math.abs(Math.sin(t * 4.2)) * 0.07; tk.arrow.rotation.y = t * 1.8; }
  });
}

// QA / debug telemetry surface for automated walk-loop, standee mipmap, and building assertions
if (typeof window !== 'undefined') {
  ensurePerf();
  window.__tdDebug = Object.assign(window.__tdDebug || {}, {
    getTokens: () => tokens.map((tk, pid) => {
      const info = tk.model?.userData?.animInfo;
      return {
        pid,
        charId: info?.charId ?? -1,
        tile: tk.tile ?? -1,
        out: !!tk.out,
        active: !!(pid === curPid || tk.cur),
        moving: !!tk.from,
        isWalking: !!(tk.from || info?.state === 'walk'),
        state: info?.state ?? 'idle',
        frameCol: info?.frameCol ?? 0,
        walkAmp: +(info?.walkAmp ?? 0).toFixed(4),
        flipX: info?.flipX ?? 1,
        worldPos: {
          x: +tk.grp.position.x.toFixed(5),
          y: +tk.grp.position.y.toFixed(5),
          z: +tk.grp.position.z.toFixed(5),
        },
      };
    }),
    getStandeeTextures: () => Array.from(standeeTexCache.keys()),
    getBuildings: () => buildings.map((root, tile) => {
      if (!root) return null;
      return { tile, key: root.userData?.key || '', lvl: root.userData?.lvl ?? 0, themeId: root.userData?.themeId || '' };
    }).filter(Boolean),
  });
}

// ======================= công trình WLOP (kiến trúc Việt Nam thích ứng 5 chủ đề) =======================
const BUILD = {
  resort: ['resort_vn'],
  1: ['lvl1_bacbo', 'lvl1_mientay', 'lvl1_saigon', 'lvl1_taynguyen'],
  2: ['lvl2_hoian', 'lvl2_hue', 'lvl2_dalat', 'lvl2_saigon'],
  3: ['lvl3_hanoi', 'lvl3_minihotel'],
  4: ['lvl4_dinhvn', 'lvl4_indochine'],
};
export const buildings = [];
const BUILD_PAL = {
  Mat_Wall_Ivory: '#7c7368', Mat_Wall_Butter: '#877250', Mat_Wall_HoiAn: '#946c32', Mat_Wall_Pastel: '#736169', Mat_Wall_Sand: '#756654',
  Mat_Stone_Plinth: '#161b29', Mat_Brick_Court: '#4a211f', Mat_Terracotta: '#632920',
  Mat_Roof_Clay: '#541a1d', Mat_Roof_DeepClay: '#300f15', Mat_Roof_Thatch: '#5c4324', Mat_Roof_Corrug: '#143342',
  Mat_Wood_Teak: '#21130e', Mat_Wood_Light: '#472a18', Mat_Window_Frame: '#162422', Mat_Window_Warm: '#ffcf72', Mat_Glass_Sea: '#368aa3',
  Mat_Gold_Brass: '#e8ba4e', Mat_Foliage: '#1a472e', Mat_Flower_Pink: '#b8376d', Mat_Water_Lagoon: '#12596b',
};
const THEME_HOUSE_PALS = {
  midnight: {
    stone: '#232c52', roof: '#1b2656', accent: '#3b4a8c', wood: '#181e3b',
    gold: '#f0c85e', winGlow: '#ffd478', winIntensity: 1.15,
    foliage: '#1a4f44', flower: '#c48cff', lagoon: '#1b5980',
  },
  sakura: {
    stone: '#f0dde6', roof: '#8c3162', accent: '#c95c8f', wood: '#5c2d54',
    gold: '#f5cc92', winGlow: '#ffb4d2', winIntensity: 0.80,
    foliage: '#f598be', flower: '#ff7bb2', lagoon: '#5fa4bd',
  },
  wood: {
    stone: '#421d14', roof: '#8c1e16', accent: '#b53a24', wood: '#2b0d09',
    gold: '#f5cb5c', winGlow: '#ffbe4a', winIntensity: 1.05,
    foliage: '#b54520', flower: '#f0c456', lagoon: '#22656e',
  },
  ocean: {
    stone: '#163d4f', roof: '#12646b', accent: '#288f99', wood: '#0d2938',
    gold: '#ebd28a', winGlow: '#7ef7eb', winIntensity: 1.12,
    foliage: '#1a6659', flower: '#7ef7eb', lagoon: '#168fa3',
  },
  cosmos: {
    stone: '#151b38', roof: '#30236b', accent: '#6c49d9', wood: '#0d1229',
    gold: '#f0c966', winGlow: '#76f2ff', winIntensity: 1.32,
    foliage: '#2476a8', flower: '#a875ff', lagoon: '#38b6ff',
  },
};
const HOUSE_TEX_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'bumpMap', 'aoMap', 'alphaMap'];
const THIN_TRIM_MAT = (n) => (
  n === 'Mat_Window_Warm' || n === 'Mat_Window_Frame' || n === 'Mat_Wood_Light' ||
  n === 'Mat_Gold_Brass' || n === 'Mat_Flower_Pink' || n === 'Mat_Water_Lagoon' ||
  n === 'Mat_Glass_Sea' || n.includes('Window') || n.includes('Trim')
);
function enhanceBuildingMat(mt) {
  if (!mt) return;
  const aniso = maxAniso();
  for (let i = 0; i < HOUSE_TEX_SLOTS.length; i++) {
    const tex = mt[HOUSE_TEX_SLOTS[i]];
    if (!tex) continue;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
  }
  if (mt.flatShading) {
    mt.flatShading = false;
    mt.needsUpdate = true;
  }
  if (mt.alphaTest && mt.alphaTest > 0 && !mt.alphaMap) {
    mt.alphaTest = 0;
  }
}
const setMatRim = (mt, str) => {
  if (mt?.userData?.wlop?.localRimStr) mt.userData.wlop.localRimStr.value = str;
};
const BUILD_SC = 0.88;
let HOUSE_STYLE = 'vn';
let activeTheme = null;
export function setHouseStyle(v) { HOUSE_STYLE = v; }

function resolveHousePal(Tm) {
  const id = Tm?.id || ctx.theme || 'midnight';
  const def = THEME_HOUSE_PALS[id] || THEME_HOUSE_PALS.midnight;
  const hp = Tm?.housePal || {};
  const maxWin = id === 'sakura' ? 0.85 : (id === 'cosmos' ? 1.35 : 1.18);
  return {
    id,
    isLight: !!(Tm?.isLight || id === 'sakura'),
    isSpace: !!(Tm?.isSpace || id === 'cosmos'),
    stone: hp.stone || def.stone,
    roof: hp.roof || def.roof,
    accent: hp.accent || def.accent,
    wood: hp.wood || def.wood,
    gold: hp.gold || Tm?.gold || def.gold,
    winGlow: hp.winGlow || Tm?.glbGlow || def.winGlow,
    winIntensity: Math.min(hp.winIntensity ?? def.winIntensity, maxWin),
    foliage: Tm?.glbFoliage || def.foliage,
    flower: def.flower,
    lagoon: def.lagoon,
  };
}

function styleBuildingMesh(root, color, Tm = activeTheme) {
  if (!root) return;
  const target = root.userData?.model || root;
  const pal = resolveHousePal(Tm);
  const ownerCol = color || root.userData?.color || '#ffd23f';
  if (root.userData) root.userData.themeId = pal.id;

  target.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    let hasNamedMat = false;
    let allThinTrim = mats.length > 0;
    let isSelfLitOrFineTrim = mats.length > 0;

    mats.forEach((mt) => {
      if (!mt) return;
      enhanceBuildingMat(mt);
      if (!mt.name) { allThinTrim = false; isSelfLitOrFineTrim = false; return; }
      hasNamedMat = true;
      const n = mt.name;
      if (!THIN_TRIM_MAT(n)) allThinTrim = false;
      const selfLit = n === 'Mat_Window_Warm' || (n.includes('Mat_Window') && !n.includes('Frame')) || n.includes('Glow') || n === 'Mat_Gold_Brass';
      if (!selfLit) isSelfLitOrFineTrim = false;

      // 1. Giữ trọn nhận diện màu người sở hữu thật nổi bật ở mọi chủ đề
      if (n === 'Mat_Player' || n.includes('Player')) {
        mt.color.set(ownerCol);
        mt.emissive = col(ownerCol);
        mt.emissiveIntensity = pal.isSpace ? 0.38 : (pal.isLight ? 0.22 : 0.30);
        mt.roughness = 0.36;
        mt.metalness = pal.isSpace ? 0.24 : 0.14;
        setMatRim(mt, 0.36);
        return;
      }

      // 2. Cửa sổ & phần phát sáng theo chủ đề (giữ rực rỡ nhưng khống chế HDR để không tạo răng cưa trên song cửa)
      if (n === 'Mat_Window_Warm' || (n.includes('Mat_Window') && !n.includes('Frame')) || n.includes('Glow')) {
        mt.color.set(pal.winGlow);
        mt.emissive = col(pal.winGlow);
        mt.emissiveIntensity = pal.winIntensity;
        mt.roughness = 0.34;
        mt.metalness = 0.04;
        setMatRim(mt, 0.08);
        return;
      }

      // 3. Chi tiết vàng / đồng thau 24K (satin-brushed giảm lóe specular 1px trên thanh mảnh)
      if (n === 'Mat_Gold_Brass' || n.includes('Gold') || n.includes('Brass')) {
        mt.color.set(pal.gold);
        mt.metalness = 0.84;
        mt.roughness = 0.32;
        mt.emissive = pal.isSpace ? col(pal.gold) : col('#000000');
        mt.emissiveIntensity = pal.isSpace ? 0.12 : 0;
        setMatRim(mt, 0.24);
        return;
      }

      // 4. Mái ngói / mái tháp hoàng gia mang ĐẬM MÀU NHÂN VẬT CHỦ ĐẤT để nhìn phát nhận ra ngay chủ sở hữu!
      if (n.startsWith('Mat_Roof') || n.includes('Roof')) {
        let rc = mixHex(ownerCol, pal.isLight ? '#ffffff' : '#120c18', 0.08);
        if (n === 'Mat_Roof_DeepClay') rc = mixHex(ownerCol, '#0a0714', 0.24);
        else if (n === 'Mat_Roof_Thatch') rc = mixHex(ownerCol, '#ffe29c', 0.18);
        else if (n === 'Mat_Roof_Corrug') rc = mixHex(ownerCol, '#e8f4ff', 0.14);
        mt.color.set(rc);
        mt.metalness = pal.isSpace ? 0.24 : 0.10;
        mt.roughness = pal.isSpace ? 0.36 : 0.44;
        mt.emissive = col(ownerCol);
        mt.emissiveIntensity = pal.isSpace ? 0.26 : (pal.isLight ? 0.08 : 0.18);
        setMatRim(mt, 0.38);
        return;
      }

      // 5. Tường công trình & bệ đá (giữ tương phản ấm sáng với mái màu nhân vật)
      if (n.startsWith('Mat_Wall') || n.includes('Wall')) {
        let wc = pal.stone;
        if (n === 'Mat_Wall_Ivory') wc = mixHex(pal.stone, '#ffffff', pal.isLight ? 0.08 : (pal.isSpace ? 0.14 : 0.22));
        else if (n === 'Mat_Wall_Butter') wc = mixHex(pal.stone, pal.gold, 0.24);
        else if (n === 'Mat_Wall_HoiAn') wc = mixHex(pal.stone, pal.gold, 0.26);
        else if (n === 'Mat_Wall_Pastel') wc = mixHex(pal.stone, '#ffffff', 0.18);
        else if (n === 'Mat_Wall_Sand') wc = mixHex(pal.stone, pal.gold, 0.18);
        mt.color.set(wc);
        mt.metalness = pal.isSpace ? 0.22 : 0.05;
        mt.roughness = pal.isSpace ? 0.44 : 0.62;
        mt.emissive = pal.isSpace ? col('#131b45') : col('#000000');
        mt.emissiveIntensity = pal.isSpace ? 0.14 : 0;
        setMatRim(mt, 0.16);
        return;
      }

      if (n === 'Mat_Stone_Plinth' || n.includes('Stone')) {
        mt.color.set(mixHex(pal.wood, ownerCol, 0.24));
        mt.metalness = pal.isSpace ? 0.24 : 0.10;
        mt.roughness = pal.isSpace ? 0.44 : 0.56;
        mt.emissive = col(ownerCol);
        mt.emissiveIntensity = pal.isLight ? 0.04 : 0.08;
        setMatRim(mt, 0.20);
        return;
      }

      if (n === 'Mat_Brick_Court' || n === 'Mat_Terracotta') {
        mt.color.set(mixHex(ownerCol, pal.wood, n === 'Mat_Terracotta' ? 0.22 : 0.34));
        mt.metalness = pal.isSpace ? 0.20 : 0.08;
        mt.roughness = pal.isSpace ? 0.44 : 0.54;
        mt.emissive = col(ownerCol);
        mt.emissiveIntensity = pal.isLight ? 0.05 : 0.11;
        setMatRim(mt, 0.22);
        return;
      }

      // 6. Gỗ, khung cửa & đường nẹp kiến trúc (mềm viền Fresnel + roughness satin triệt răng cưa song cửa & lan can)
      if (n.startsWith('Mat_Wood') || n === 'Mat_Window_Frame' || n.includes('Trim')) {
        const tc = n === 'Mat_Wood_Light'
          ? mixHex(pal.wood, pal.accent, 0.36)
          : (n === 'Mat_Window_Frame' ? mixHex(pal.wood, pal.gold, pal.isLight ? 0.28 : 0.24) : pal.wood);
        mt.color.set(tc);
        mt.metalness = pal.isSpace ? 0.26 : 0.10;
        mt.roughness = pal.isSpace ? 0.44 : 0.56;
        mt.emissive = col('#000000');
        mt.emissiveIntensity = 0;
        setMatRim(mt, 0.12);
        return;
      }

      // 7. Cây xanh, hoa & hồ nước tiểu cảnh trong resort / công trình
      if (n === 'Mat_Foliage') {
        mt.color.set(pal.foliage);
        mt.roughness = 0.62;
        mt.emissive = pal.isSpace ? col('#1b5b8c') : col('#000000');
        mt.emissiveIntensity = pal.isSpace ? 0.22 : 0;
        setMatRim(mt, 0.22);
        return;
      }
      if (n === 'Mat_Flower_Pink') {
        mt.color.set(pal.flower);
        mt.roughness = 0.54;
        mt.emissive = pal.isSpace ? col(pal.flower) : col('#000000');
        mt.emissiveIntensity = pal.isSpace ? 0.36 : 0;
        setMatRim(mt, 0.22);
        return;
      }
      if (n === 'Mat_Water_Lagoon' || n === 'Mat_Glass_Sea') {
        mt.color.set(pal.lagoon);
        mt.emissive = pal.isSpace ? col(pal.winGlow) : col('#000000');
        mt.emissiveIntensity = pal.isSpace ? 0.42 : 0;
        setMatRim(mt, 0.24);
      }
    });

    // Major architectural mass casts & receives grounded shadows; thin trims/windows skip self-shadow acne
    if (hasNamedMat) {
      o.castShadow = !allThinTrim && !mats.some((mt) => mt && mt.transparent && !mt.alphaTest);
      o.receiveShadow = !isSelfLitOrFineTrim;
    }
  });
}

export function setPiecesTheme(Tm) {
  activeTheme = Tm || null;
  buildings.forEach((root) => {
    if (!root || !root.userData?.model) return;
    styleBuildingMesh(root, root.userData.color, activeTheme);
  });
  const hc = diceHaloColor(activeTheme);
  dice.forEach((m) => {
    if (m.userData?.halo?.material) m.userData.halo.material.color.set(hc);
  });
}

let _ownerTrimGeos = null;
function getOwnerTrimGeos() {
  if (!_ownerTrimGeos) {
    const s = 0.88, t = 0.062, h = 0.036;
    _ownerTrimGeos = {
      barX: new THREE.BoxGeometry(s + t, h, t),
      barZ: new THREE.BoxGeometry(t, h, s - t),
      pole: new THREE.CylinderGeometry(0.011, 0.015, 1, 12),
      knob: new THREE.OctahedronGeometry(0.028, 0),
      flag: (() => {
        const sh = new THREE.Shape();
        sh.moveTo(0, 0);
        sh.lineTo(0.26, -0.068);
        sh.lineTo(0, -0.155);
        sh.closePath();
        return new THREE.ShapeGeometry(sh);
      })(),
    };
  }
  return _ownerTrimGeos;
}

// Viền bệ phát sáng theo màu chủ đất đặt ôm chân mọi công trình (Nhà 1..3, Khách sạn, Resort)
function ownerBaseTrim(color) {
  const g = new THREE.Group();
  const geos = getOwnerTrimGeos();
  const half = 0.44;
  const mat = wlop(color, {
    roughness: 0.34,
    metalness: 0.22,
    emissive: col(color),
    emissiveIntensity: 0.42,
    rim: 0.45,
  });
  const n = new THREE.Mesh(geos.barX, mat); n.position.set(0, 0.022, -half);
  const s = new THREE.Mesh(geos.barX, mat); s.position.set(0, 0.022, half);
  const w = new THREE.Mesh(geos.barZ, mat); w.position.set(-half, 0.022, 0);
  const e = new THREE.Mesh(geos.barZ, mat); e.position.set(half, 0.022, 0);
  g.add(n, s, w, e);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}

async function houseModel(type, lvl, style, color) {
  const g = new THREE.Group();
  if (type !== 'resort' && lvl === 0) {
    g.add(ownerBaseTrim(color));
    g.add(ownerFlag(color, 0.56));
    return g;
  }
  const list = type === 'resort' ? BUILD.resort : BUILD[Math.min(4, lvl)];
  const name = list[((style ?? 0) % list.length + list.length) % list.length];
  const gl = await glb(`${SKIN_BASE}models3/houses/${name}.glb`);
  if (!gl) {
    g.add(ownerBaseTrim(color));
    g.add(ownerFlag(color, 0.56));
    return g;
  }
  const m = gl.scene.clone(true);
  toWlop(m, {
    tint: { ...BUILD_PAL, Mat_Player: color },
    rim: 0.28, rimPow: 3.4, shadow: 0.26,
    metalNames: ['Gold', 'Brass'], clearcoatNames: ['Glass', 'Water'],
  });
  styleBuildingMesh(m, color, activeTheme);
  m.scale.setScalar(BUILD_SC);
  g.add(m);
  g.add(ownerBaseTrim(color));
  const sh = contactShadow(1.04, 1.04, 0.9); sh.position.y = 0.004; g.add(sh);
  // Cắm cờ chủ sở hữu nổi bật trên TẤT CẢ các công trình (gồm cả Khách sạn cấp 4 & Resort)
  const fh = type !== 'resort' && lvl >= 4 ? 0.92 : 0.72;
  const f = ownerFlag(color, fh);
  f.position.set(0.38, 0, 0.26);
  g.add(f);
  return g;
}

function ownerFlag(color, h = 0.54) {
  const g = new THREE.Group();
  const geos = getOwnerTrimGeos();
  const pole = new THREE.Mesh(geos.pole, wlop('#3b2618', { metalness: 0.45, roughness: 0.42, rim: 0.22 }));
  pole.scale.set(1, h, 1);
  pole.position.y = h / 2;
  g.add(pole);
  const knob = new THREE.Mesh(geos.knob, wlop('#ffd86b', { metalness: 0.86, roughness: 0.28, rim: 0.32 }));
  knob.position.y = h + 0.018;
  g.add(knob);
  const f = new THREE.Mesh(geos.flag, wlop(color, { side: THREE.DoubleSide, roughness: 0.36, emissive: col(color), emissiveIntensity: 0.34, rim: 0.42 }));
  f.position.set(0.012, h - 0.012, 0);
  f.userData.wave = true;
  g.add(f);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}

function labelSprite(text, { bg = '#d9a438', fg = '#fff7e0', border = '#ffe6a3', h = 0.22 } = {}) {
  const [c, g] = canvas(512, 128);
  g.font = `900 70px ${FONT}`; const tw = Math.min(490, g.measureText(text).width + 70);
  g.fillStyle = 'rgba(10,6,18,.65)'; rr(g, (512 - tw) / 2, 20, tw, 100, 50); g.fill();
  g.fillStyle = bg; rr(g, (512 - tw) / 2, 12, tw, 100, 50); g.fill(); g.lineWidth = 7; g.strokeStyle = border; g.stroke();
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 64);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: texOf(c), transparent: true, depthTest: false }));
  sp.scale.set(h * 4, h, 1); sp.renderOrder = 10; onFx(sp); return sp;
}

export function setBuilding(i, info) {
  const key = info ? `${info.owner}|${info.lvl}|${info.festMult || 0}` : '';
  const cur = buildings[i];
  const prevKey = cur?.userData.key || '';
  if (prevKey === key) return { prev: prevKey };
  const [po, pl] = prevKey.split('|');
  const sameModel = info && po === String(info.owner) && pl === String(info.lvl);
  if (sameModel) { setFestLabel(cur, info.festMult); cur.userData.key = key; return { prev: prevKey }; }
  if (cur) {
    disposeSpriteLabel(cur.userData?.fest);
    if (cur.userData?.flames) {
      cur.userData.flames.children.forEach((sp) => sp.material?.dispose?.());
      cur.remove(cur.userData.flames);
    }
    ctx.groups.bld.remove(cur);
  }
  buildings[i] = null;
  if (!info) return { prev: prevKey };
  const root = new THREE.Group();
  const p = tp(i, 0, info.type === 'resort' ? 0.24 : 0.22, TH);
  root.position.copy(p); root.rotation.y = faceNear(i);
  const up = po === String(info.owner) && +pl < info.lvl;
  root.userData = {
    key,
    color: info.color || '#ffd23f',
    lvl: info.lvl,
    type: info.type,
    style: info.style ?? i,
    model: null,
    t0: performance.now(),
    anim: up ? 'up' : 'grow',
  };
  ctx.groups.bld.add(root); buildings[i] = root;
  houseModel(info.type, info.lvl, info.style ?? i, root.userData.color).then((m) => {
    if (buildings[i] !== root) return;
    root.add(m); root.userData.model = m; root.userData.t0 = performance.now();
    styleBuildingMesh(root, root.userData.color, activeTheme);
    setFestLabel(root, info.festMult);
  });
  if (performance.now() - ctx.readyAt > 1500) setTimeout(() => buildFx(p.clone(), info.type === 'resort' ? 1 : info.lvl), 350);
  return { prev: prevKey, upgraded: up };
}
function disposeSpriteLabel(sp) {
  if (!sp) return;
  sp.material?.map?.dispose?.();
  sp.material?.dispose?.();
}
function setFestLabel(root, mult) {
  const old = root.userData.fest;
  if (old) { root.remove(old); disposeSpriteLabel(old); root.userData.fest = null; }
  if (!mult || !root.userData.model) return;
  const lb = labelSprite(`LỄ HỘI ×${mult}`, { bg: '#9e1c4a', fg: '#fff4d4', border: '#ffd57a', h: 0.19 });
  const box = new THREE.Box3().setFromObject(root.userData.model);
  lb.position.y = Math.max(0.55, box.max.y - root.position.y + 0.2); root.add(lb); root.userData.fest = lb;
}
export const buildingKey = (i) => buildings[i]?.userData.key || '';

let _flame;
function flameTex() { if (_flame) return _flame; const [c, g] = canvas(64, 96); const r = g.createRadialGradient(32, 64, 2, 32, 56, 40); r.addColorStop(0, 'rgba(255,255,200,1)'); r.addColorStop(0.35, 'rgba(255,170,40,.95)'); r.addColorStop(0.7, 'rgba(230,60,20,.6)'); r.addColorStop(1, 'rgba(200,30,0,0)'); g.fillStyle = r; g.beginPath(); g.ellipse(32, 60, 26, 36, 0, 0, Math.PI * 2); g.fill(); return (_flame = texOf(c)); }
export function fxBurn(i, on) {
  const b = buildings[i]; if (!b) return;
  if (on) {
    if (b.userData.flames) fxBurn(i, false);
    const flames = new THREE.Group();
    for (let k = 0; k < 6; k++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); sp.position.set(rnd(-0.2, 0.2), rnd(0.15, 0.5), rnd(-0.18, 0.18)); sp.scale.setScalar(rnd(0.28, 0.44)); sp.userData.flick = Math.random() * 6; flames.add(sp); }
    onFx(flames); b.add(flames); b.userData.flames = flames;
    shockwave3d(b.position, { color: '#ff6b24', maxScale: 1.85, dur: 0.68, rings: 2 });
    impactFlash3d(b.position.clone().setY(TH + 0.42), '#ff8c2e', 2.0, 0.45);
  } else if (b.userData.flames) {
    b.userData.flames.children.forEach((sp) => sp.material?.dispose?.());
    b.remove(b.userData.flames);
    b.userData.flames = null;
  }
}
export function fxShake(i, ms = 500) { const b = buildings[i]; if (b) b.userData.shakeUntil = performance.now() + ms; }
export function collapse(i) {
  const b = buildings[i]; if (!b) return;
  b.userData.anim = 'crumble'; b.userData.t0 = performance.now();
  const debrisGeo = getSharedDebrisGeo();
  const cols = ['#69503d', '#3e3847', '#b59a78', '#7d3428'];
  shockwave3d(b.position, { color: '#ff8a4c', maxScale: 1.75, dur: 0.62, rings: 2 });
  for (let k = 0; k < 14; k++) {
    const m = new THREE.Mesh(debrisGeo, wlop(cols[k % 4], { roughness: 0.6 }));
    m.position.copy(b.position).add(new THREE.Vector3(rnd(-0.15, 0.15), rnd(0.1, 0.4), rnd(-0.15, 0.15)));
    const v = new THREE.Vector3(rnd(-1.4, 1.4), rnd(1.5, 3), rnd(-1.4, 1.4)), spin = new THREE.Vector3(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9));
    m.castShadow = true; ctx.groups.fx.add(m);
    const t0 = performance.now();
    ctx.anims.add((t, dt) => { const age = (performance.now() - t0) / 1000; v.y -= 9.8 * dt; m.position.addScaledVector(v, dt); if (m.position.y < TH + 0.02) { m.position.y = TH + 0.02; v.multiplyScalar(0.4); v.y = Math.abs(v.y) * 0.3; } m.rotation.x += spin.x * dt; m.rotation.y += spin.y * dt; if (age > 1.3) m.scale.multiplyScalar(0.85); if (age > 1.8) { ctx.groups.fx.remove(m); return false; } return true; });
  }
  puffs(b.position, 8);
}

function updateBuildings(t, dt, now) {
  buildings.forEach((b) => {
    if (!b || !b.userData.model) return;
    const u = b.userData, m = u.model, a = (now - u.t0) / 1000;
    if (u.anim === 'grow') { const k = Math.min(1, a / 0.75), e = ease.outElastic(k); m.scale.set(Math.min(1.08, 0.5 + 0.5 * e), Math.max(0.01, e), Math.min(1.08, 0.5 + 0.5 * e)); if (k >= 1) { u.anim = null; m.scale.setScalar(1); } }
    else if (u.anim === 'up') { const k = Math.min(1, a / 0.95); m.position.y = (1 - Math.min(1, k * 1.6)) * 1.1; const q = Math.max(0, (k - 0.62) / 0.38); m.scale.set(1 + 0.1 * Math.sin(q * Math.PI) * (1 - q), 1 - 0.14 * Math.sin(q * Math.PI) * (1 - q), 1 + 0.1 * Math.sin(q * Math.PI) * (1 - q)); if (k >= 1) { u.anim = null; m.position.y = 0; m.scale.setScalar(1); } }
    else if (u.anim === 'crumble') { const k = Math.min(1, a / 0.6); m.scale.set(1 + k * 0.2, Math.max(0.01, 1 - k), 1 + k * 0.2); }
    m.position.x = u.shakeUntil && now < u.shakeUntil ? Math.sin(now / 22) * 0.03 : 0;
    m.traverse((o) => { if (o.userData.wave) o.rotation.y = Math.sin(t * 5 + b.position.x * 3) * 0.35; });
    u.flames?.children.forEach((sp) => { sp.scale.setScalar(0.3 + 0.06 * Math.sin(t * 14 + sp.userData.flick)); sp.material.opacity = 0.75 + 0.25 * Math.sin(t * 20 + sp.userData.flick); });
  });
}

// ======================= 12 bộ xúc xắc xa xỉ phong cách WLOP (PBR + chạm lõm + khảm vàng) =======================
export const DICE_KEYS = ['classic', 'gold', 'jade', 'ruby', 'wood', 'neon', 'crystal', 'sakura', 'obsidian', 'ocean', 'candy', 'galaxy'];
const DICE_SKINS = {
  classic: { bg: ['#e6d5b8', '#998262'], pip: ['#2d1b12', '#0d0604'], red: ['#9e1c2b', '#4d0812'], trim: '#dfb054', rough: 0.24, metal: 0.18, clear: 0.65, vein: '#f5e8ce' },
  gold: { bg: ['#ffe799', '#9c6812'], pip: ['#381f06', '#140900'], red: ['#9c1122', '#420209'], trim: '#fff0a8', rough: 0.20, metal: 0.88, clear: 0.35, filigree: '#5c3806' },
  jade: { bg: ['#42a87e', '#0d3d2e'], pip: ['#ffefb5', '#c48920'], red: ['#ffe799', '#c48920'], trim: '#e8b954', rough: 0.16, metal: 0.12, clear: 0.92, marble: '#b8ffe0', glow: 0.22 },
  ruby: { bg: ['#c21d42', '#3b0414'], pip: ['#fff5d6', '#e0a943'], red: ['#fff5d6', '#ffd260'], trim: '#f0be6a', rough: 0.14, metal: 0.16, clear: 0.96, facets: true, glow: 0.34 },
  wood: { bg: ['#7a4326', '#240f08'], pip: ['#ffd884', '#b3761e'], red: ['#ffb366', '#9e3214'], trim: '#d49d44', rough: 0.38, metal: 0.18, clear: 0.35, grain: true },
  neon: { bg: ['#141836', '#050714'], pip: ['#99f6ff', '#28c2ff'], red: ['#ffbfd9', '#ff4791'], trim: '#52e3ff', rough: 0.16, metal: 0.25, clear: 0.9, glow: 0.95, runes: true },
  crystal: { bg: ['#d6f2ff', '#4c88b8'], pip: ['#ffffff', '#29639c'], red: ['#fff2cc', '#4982c2'], trim: '#e8f7ff', rough: 0.08, metal: 0.12, clear: 1.0, facets: true, glow: 0.38 },
  sakura: { bg: ['#ffe8f2', '#9e5378'], pip: ['#7a1d44', '#38091e'], red: ['#ffd57a', '#d9578c'], trim: '#f2bf80', rough: 0.22, metal: 0.16, clear: 0.78, flower: true, glow: 0.26 },
  obsidian: { bg: ['#232433', '#07070d'], pip: ['#ffea9e', '#c98e1e'], red: ['#ffea9e', '#c98e1e'], trim: '#ecc054', rough: 0.14, metal: 0.32, clear: 0.92, glow: 0.45 },
  ocean: { bg: ['#1b6b94', '#061f38'], pip: ['#eefaff', '#84d8f5'], red: ['#fff0a8', '#e6a328'], trim: '#9ceef5', rough: 0.16, metal: 0.18, clear: 0.9, waves: true, glow: 0.28 },
  candy: { bg: ['#f5c2df', '#70428a'], pip: ['#fff7ff', '#d699ff'], red: ['#fff3c4', '#ff69a8'], trim: '#f7cf86', rough: 0.2, metal: 0.18, clear: 0.85, marble: '#ffe3f6', glow: 0.28 },
  galaxy: { bg: ['#281454', '#060417'], pip: ['#ffebff', '#d67eff'], red: ['#c9fcff', '#40d5ff'], trim: '#e0b3ff', rough: 0.12, metal: 0.22, clear: 0.95, stars: true, glow: 0.92 },
};

const PIPS = {
  1: [[0.5, 0.5]],
  2: [[0.28, 0.28], [0.72, 0.72]],
  3: [[0.27, 0.27], [0.5, 0.5], [0.73, 0.73]],
  4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
  5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]],
  6: [[0.28, 0.25], [0.72, 0.25], [0.28, 0.5], [0.72, 0.5], [0.28, 0.75], [0.72, 0.75]],
};
const FACE_N = [2, 5, 1, 6, 3, 4];
const FACE_DIR = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];

function skinMaps(n, S) {
  const N = 512;
  const [c, g] = canvas(N, N);
  const [bc, bg] = canvas(N, N);
  const [ec, eg] = canvas(N, N);
  const rand = seeded(n * 131 + (S.trim?.charCodeAt(1) || 7));

  const bgGrad = g.createRadialGradient(N * 0.34, N * 0.3, 18, N * 0.5, N * 0.5, N * 0.76);
  bgGrad.addColorStop(0, S.bg[0]); bgGrad.addColorStop(1, S.bg[1]);
  g.fillStyle = bgGrad; g.fillRect(0, 0, N, N);
  bg.fillStyle = '#a8a8a8'; bg.fillRect(0, 0, N, N);
  eg.fillStyle = '#000000'; eg.fillRect(0, 0, N, N);

  if (S.vein || S.marble) {
    g.save(); g.strokeStyle = S.vein || S.marble; g.globalAlpha = 0.26;
    for (let k = 0; k < 9; k++) {
      g.lineWidth = 1.5 + (k % 3) * 1.4;
      g.beginPath(); let x = (k * 67) % N, y = 0; g.moveTo(x, y);
      while (y < N) { x += Math.sin(y / 38 + k) * 26; y += 18; g.lineTo(x, y); }
      g.stroke();
    }
    g.restore();
  }
  if (S.grain) {
    for (let k = 0; k < 42; k++) {
      g.strokeStyle = `rgba(18,8,2,${0.18 + (k % 3) * 0.08})`;
      g.lineWidth = 2 + (k % 5); g.beginPath();
      const y = k * 12.5; g.moveTo(0, y);
      for (let x = 0; x <= N; x += 20) g.lineTo(x, y + Math.sin(x / 48 + k) * 8);
      g.stroke();
    }
  }
  if (S.facets) {
    g.save(); g.strokeStyle = 'rgba(255,255,255,.32)'; g.lineWidth = 4;
    [[0, 0, N, N], [N, 0, 0, N], [N / 2, 0, N / 2, N], [0, N / 2, N, N / 2]].forEach(([a, b, x, y]) => {
      g.beginPath(); g.moveTo(a, b); g.lineTo(x, y); g.stroke();
    });
    g.restore();
  }
  if (S.waves) {
    g.save(); g.strokeStyle = 'rgba(185,248,255,.26)'; g.lineWidth = 6;
    for (let y = 50; y < N; y += 68) {
      g.beginPath(); for (let x = 0; x <= N; x += 12) g.lineTo(x, y + Math.sin(x / 36 + y) * 12); g.stroke();
    }
    g.restore();
  }
  if (S.stars) {
    for (let k = 0; k < 120; k++) {
      const x = rand() * N, y = rand() * N, r = 0.8 + rand() * 2.6;
      g.fillStyle = k % 5 ? 'rgba(255,255,255,.78)' : '#ffd4ff';
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      if (k % 9 === 0) { eg.fillStyle = '#c89eff'; eg.beginPath(); eg.arc(x, y, r * 1.4, 0, 7); eg.fill(); }
    }
  }

  // khung chỉ vàng / bạc chạm nổi kiểu hoàng gia ở mép mặt xúc xắc + ánh viền vát sắc nét
  const pad = 28;
  [g, bg].forEach((ctx2, isB) => {
    ctx2.save();
    ctx2.strokeStyle = isB ? '#f2f2f2' : S.trim;
    ctx2.globalAlpha = isB ? 0.92 : 0.86;
    ctx2.lineWidth = 7.5; rr(ctx2, pad, pad, N - pad * 2, N - pad * 2, 34); ctx2.stroke();
    ctx2.lineWidth = 2.6; ctx2.globalAlpha = isB ? 0.62 : 0.54;
    rr(ctx2, pad + 14, pad + 14, N - (pad + 14) * 2, N - (pad + 14) * 2, 24); ctx2.stroke();
    if (!isB) {
      // viền bắt sáng tinh tế quanh mép ngoài giúp tách khối xúc xắc rõ trên nền cosmos tối
      ctx2.strokeStyle = 'rgba(255,255,255,0.24)';
      ctx2.globalAlpha = 1;
      ctx2.lineWidth = 2.5;
      rr(ctx2, pad - 6, pad - 6, N - (pad - 6) * 2, N - (pad - 6) * 2, 38); ctx2.stroke();
    }
    // họa tiết góc thoi
    [[pad + 18, pad + 18], [N - pad - 18, pad + 18], [pad + 18, N - pad - 18], [N - pad - 18, N - pad - 18]].forEach(([cx, cy]) => {
      ctx2.fillStyle = isB ? '#ffffff' : S.trim;
      ctx2.beginPath(); ctx2.moveTo(cx, cy - 10); ctx2.lineTo(cx + 10, cy); ctx2.lineTo(cx, cy + 10); ctx2.lineTo(cx - 10, cy); ctx2.closePath(); ctx2.fill();
    });
    ctx2.restore();
  });
  if (S.runes) {
    eg.strokeStyle = S.trim; eg.globalAlpha = 0.55; eg.lineWidth = 4;
    rr(eg, pad, pad, N - pad * 2, N - pad * 2, 34); eg.stroke(); eg.globalAlpha = 1;
  }

  // mặt 1 hoa anh đào vẽ tay cho skin sakura
  if (S.flower && n === 1) {
    g.save(); g.translate(N / 2, N / 2);
    eg.save(); eg.translate(N / 2, N / 2);
    for (let k = 0; k < 5; k++) {
      [g, eg].forEach((ctx2, isE) => {
        ctx2.save(); ctx2.rotate((Math.PI * 2 * k) / 5);
        const gr = ctx2.createLinearGradient(0, 0, 0, -148);
        gr.addColorStop(0, isE ? '#ff8ab8' : S.red[1]); gr.addColorStop(1, isE ? '#ffd6a8' : S.red[0]);
        ctx2.fillStyle = gr;
        ctx2.beginPath(); ctx2.moveTo(0, 0); ctx2.bezierCurveTo(-84, -42, -76, -142, -18, -146); ctx2.lineTo(0, -120); ctx2.lineTo(18, -146); ctx2.bezierCurveTo(76, -142, 84, -42, 0, 0); ctx2.fill();
        ctx2.restore();
      });
    }
    g.fillStyle = '#ffe082'; g.beginPath(); g.arc(0, 0, 24, 0, 7); g.fill();
    eg.fillStyle = '#ffe082'; eg.beginPath(); eg.arc(0, 0, 24, 0, 7); eg.fill();
    g.restore(); eg.restore();
    return [texOf(c), texOf(bc, { srgb: false }), texOf(ec)];
  }

  // các chấm pip chạm lõm sâu, tương phản bumpMap sắc nét + ánh viền & phản quang ngọc
  PIPS[n].forEach(([x, y]) => {
    const cx = x * N, cy = y * N;
    const cr = n === 1 || n === 4 ? S.red : S.pip;
    const R = n === 1 ? 68 : 46;

    // hốc chạm lõm sâu + gờ vát nổi sắc nét trên bumpMap
    const br = bg.createRadialGradient(cx, cy, R * 0.14, cx, cy, R * 1.22);
    br.addColorStop(0.0, '#060606');
    br.addColorStop(0.62, '#222222');
    br.addColorStop(0.84, '#4c4c4c');
    br.addColorStop(0.95, '#ffffff');
    br.addColorStop(1.0, '#a8a8a8');
    bg.fillStyle = br; bg.beginPath(); bg.arc(cx, cy, R * 1.22, 0, Math.PI * 2); bg.fill();

    // ánh viền vát hốc lõm (gờ bắt sáng góc trên-trái + bóng đổ gờ dưới-phải)
    g.save();
    g.strokeStyle = 'rgba(0,0,0,0.44)'; g.lineWidth = 6.5;
    g.beginPath(); g.arc(cx + 2.2, cy + 2.5, R + 3.2, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.46)'; g.lineWidth = 3.2;
    g.beginPath(); g.arc(cx - 1.6, cy - 1.8, R + 4.4, Math.PI * 0.82, Math.PI * 1.72); g.stroke();
    // vòng viền khảm kim loại quanh lỗ pip
    g.strokeStyle = S.trim; g.globalAlpha = 0.88; g.lineWidth = 4.6;
    g.beginPath(); g.arc(cx, cy, R + 3.2, 0, Math.PI * 2); g.stroke();
    g.restore();

    // lõi chấm pip sâu nổi khối + điểm bóng ngọc sắc nét giúp đọc tức thì 1..6 trên cả nền tối cosmos
    const r = g.createRadialGradient(cx - R * 0.28, cy - R * 0.28, 3, cx, cy, R);
    r.addColorStop(0.0, mixHex(cr[0], '#ffffff', 0.22));
    r.addColorStop(0.55, cr[0]);
    r.addColorStop(1.0, cr[1]);
    g.fillStyle = r; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();

    // bóng chiều sâu mép trong hốc + chấm phản quang cabochon
    g.save();
    g.strokeStyle = 'rgba(0,0,0,0.34)'; g.lineWidth = 3.4;
    g.beginPath(); g.arc(cx, cy, R - 1.5, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.56)';
    g.beginPath(); g.ellipse(cx - R * 0.30, cy - R * 0.32, R * 0.22, R * 0.13, -0.65, 0, Math.PI * 2); g.fill();
    g.restore();

    const er = eg.createRadialGradient(cx, cy, 4, cx, cy, R * 1.12);
    if (S.glow) {
      er.addColorStop(0, cr[0]); er.addColorStop(0.65, cr[1]); er.addColorStop(1, 'rgba(0,0,0,0)');
    } else {
      // tự sáng siêu nhẹ trên lõi pip giúp nhận diện số nhanh ngay cả trong ánh sáng tối cosmos
      er.addColorStop(0, mixHex(cr[0], S.trim, 0.35)); er.addColorStop(0.62, cr[1]); er.addColorStop(1, 'rgba(0,0,0,0)');
    }
    eg.fillStyle = er; eg.beginPath(); eg.arc(cx, cy, R * 1.12, 0, Math.PI * 2); eg.fill();
  });

  return [texOf(c), texOf(bc, { srgb: false }), texOf(ec)];
}

const diceMats = {};
const diceMatsPartial = {};
const dicePlaceholderMats = {};
let diceWarmSkinKey = null;
let diceWarmRaf = 0;

function makeDiceFaceMat(n, S, uploadGpu = false) {
  const [map, bumpMap, emissiveMap] = skinMaps(n, S);
  if (uploadGpu && ctx.renderer?.initTexture) {
    try {
      ctx.renderer.initTexture(map);
      ctx.renderer.initTexture(bumpMap);
      ctx.renderer.initTexture(emissiveMap);
    } catch {}
  }
  return wlop('#ffffff', {
    map, bumpMap, bumpScale: 0.042,
    emissive: col('#ffffff'),
    emissiveMap, emissiveIntensity: S.glow ? Math.max(0.24, S.glow) : 0.14,
    roughness: S.rough, metalness: S.metal,
    clearcoat: S.clear, clearcoatRoughness: 0.07,
    physical: true, shared: false, rim: 0.82, rimPow: 2.1,
  });
}

function dicePlaceholderFor(key) {
  if (dicePlaceholderMats[key]) return dicePlaceholderMats[key];
  const S = DICE_SKINS[key] || DICE_SKINS.classic;
  const base = wlop(S.bg[0], {
    roughness: S.rough, metalness: S.metal,
    clearcoat: S.clear, clearcoatRoughness: 0.07,
    physical: true, shared: false, rim: 0.82, rimPow: 2.1,
  });
  return (dicePlaceholderMats[key] = [base, base, base, base, base, base]);
}

export function isDiceSkinReady(key = mySkin) {
  return !!diceMats[key];
}

export function prewarmDiceFace(key = mySkin, { uploadGpu = false, count = 1 } = {}) {
  if (diceMats[key]) return true;
  const S = DICE_SKINS[key] || DICE_SKINS.classic;
  const arr = (diceMatsPartial[key] ||= new Array(6).fill(null));
  for (let c = 0; c < count; c++) {
    const nextIdx = arr.indexOf(null);
    if (nextIdx < 0) break;
    arr[nextIdx] = makeDiceFaceMat(FACE_N[nextIdx], S, uploadGpu);
  }
  if (arr.indexOf(null) < 0) {
    diceMats[key] = arr;
    delete diceMatsPartial[key];
    if (dice.length && skinOf(curPid) === key) {
      dice.forEach((m) => { m.material = diceMats[key]; });
    }
    return true;
  }
  return false;
}

function scheduleDiceSkinWarm(key) {
  if (diceMats[key]) return;
  diceWarmSkinKey = key;
  if (diceWarmRaf) return;
  const step = () => {
    diceWarmRaf = 0;
    if (!diceWarmSkinKey) return;
    const done = prewarmDiceFace(diceWarmSkinKey);
    if (!done) {
      diceWarmRaf = requestAnimationFrame(step);
    } else {
      diceWarmSkinKey = null;
    }
  };
  diceWarmRaf = requestAnimationFrame(step);
}

export function matsFor(key) {
  if (diceMats[key]) return diceMats[key];
  const S = DICE_SKINS[key] || DICE_SKINS.classic;
  const arr = diceMatsPartial[key] || new Array(6).fill(null);
  for (let i = 0; i < 6; i++) {
    if (!arr[i]) arr[i] = makeDiceFaceMat(FACE_N[i], S, false);
  }
  diceMats[key] = arr;
  delete diceMatsPartial[key];
  return diceMats[key];
}

let dice = [];
let diceRolling = false;
let diceHidden = false;
let diceRollGen = 0;
let _diceHaloTex = null;

function diceHaloColor(Tm) {
  if (Tm?.isSpace || Tm?.id === 'cosmos') return '#76f2ff';
  if (Tm?.id === 'ocean') return '#8bf0e6';
  if (Tm?.id === 'sakura') return '#ffc2dc';
  return Tm?.gold || '#ffd97a';
}

function diceHaloTex() {
  if (_diceHaloTex) return _diceHaloTex;
  const N = 256, cx = N / 2, cy = N / 2;
  const [c, g] = canvas(N, N);
  const rg = g.createRadialGradient(cx, cy, 26, cx, cy, 122);
  rg.addColorStop(0.0, 'rgba(255,255,255,0.00)');
  rg.addColorStop(0.42, 'rgba(255,255,255,0.16)');
  rg.addColorStop(0.70, 'rgba(255,255,255,0.44)');
  rg.addColorStop(0.86, 'rgba(255,255,255,0.16)');
  rg.addColorStop(1.0, 'rgba(255,255,255,0.00)');
  g.fillStyle = rg; g.fillRect(0, 0, N, N);

  g.save(); g.translate(cx, cy);
  g.strokeStyle = 'rgba(255,255,255,0.88)'; g.lineWidth = 2.6;
  g.beginPath(); g.arc(0, 0, 86, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.46)'; g.lineWidth = 1.6;
  g.setLineDash([10, 8]);
  g.beginPath(); g.arc(0, 0, 102, 0, Math.PI * 2); g.stroke();
  g.setLineDash([]);
  for (let i = 0; i < 4; i++) {
    g.save(); g.rotate((i * Math.PI) / 2);
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.beginPath(); g.moveTo(0, -93); g.lineTo(4.5, -86); g.lineTo(0, -79); g.lineTo(-4.5, -86); g.closePath(); g.fill();
    g.restore();
  }
  g.restore();
  _diceHaloTex = texOf(c);
  return _diceHaloTex;
}

let mySkin = (() => { try { const k = JSON.parse(localStorage.getItem('ctp_dice')); return DICE_KEYS.includes(k) ? k : 'classic'; } catch { return 'classic'; } })();
let lastDice = [5, 6];
function skinOf(pid) {
  const tk = tokens[pid];
  if (!tk || tk.mine) return mySkin;
  const others = DICE_KEYS.filter((k) => k !== mySkin);
  return others[(pid * 3 + 1) % others.length];
}
export function setDiceSkin(k) { if (!DICE_KEYS.includes(k)) return; mySkin = k; try { localStorage.setItem('ctp_dice', JSON.stringify(k)); } catch {} if (dice.length) showDice(lastDice); }
export const getDiceSkin = () => mySkin;

export function buildDice() {
  const geo = new RoundedBoxGeometry(0.55, 0.55, 0.55, 6, 0.09);
  const haloGeo = new THREE.PlaneGeometry(0.96, 0.96);
  const hCol = diceHaloColor(activeTheme);
  const initMats = diceMats[mySkin] || dicePlaceholderFor(mySkin);
  dice = [-0.40, 0.40].map((x) => {
    const m = new THREE.Mesh(geo, initMats); m.castShadow = true; m.receiveShadow = true;
    m.position.set(x, 0.285, 0); m.userData.home = new THREE.Vector3(x, 0.285, 0); ctx.groups.board.add(m);
    const sh = contactShadow(0.84, 0.84, 0.78); sh.position.set(x, 0.012, 0); ctx.groups.board.add(sh); m.userData.sh = sh;

    // Vòng hào quang hạ cánh tinh tế dưới mỗi quân xúc xắc trên sân giữa
    const halo = new THREE.Mesh(
      haloGeo,
      new THREE.MeshBasicMaterial({
        map: diceHaloTex(),
        color: hCol,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(x, 0.025, 0);
    halo.renderOrder = 2;
    halo.raycast = () => {};
    onFx(halo);
    ctx.groups.board.add(halo);
    m.userData.halo = halo;
    m.userData.haloAmt = 1;
    m.userData.rolling = false;
    return m;
  });
  showDice([5, 6]);
}
export function quatFor(n, yaw) {
  const idx = FACE_N.indexOf(n);
  const q = new THREE.Quaternion().setFromUnitVectors(FACE_DIR[idx], new THREE.Vector3(0, 1, 0));
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(q);
}
export function showDice(d) {
  lastDice = d;
  diceRolling = false;
  const sk = skinOf(curPid);
  const mats = diceMats[sk] || (scheduleDiceSkinWarm(sk), dicePlaceholderFor(sk));
  dice.forEach((m, k) => {
    m.material = mats;
    m.quaternion.copy(quatFor(d[k], Math.PI / 4 + k * 0.3));
    m.position.copy(m.userData.home);
    m.userData.rolling = false;
    m.userData.haloAmt = 1;
    if (m.userData.sh) {
      m.userData.sh.position.set(m.userData.home.x, 0.012, m.userData.home.z);
      m.userData.sh.material.opacity = 0.78;
    }
    if (m.userData.halo) {
      m.userData.halo.position.set(m.userData.home.x, 0.025, m.userData.home.z);
      m.userData.halo.visible = !diceHidden;
    }
  });
}
export function rollDice(d, dur = 1000) {
  const gen = ++diceRollGen;
  lastDice = d;
  diceRolling = true;
  const mats = matsFor(skinOf(curPid));
  const sparkCol = diceHaloColor(activeTheme);
  dice.forEach((m) => {
    m.material = mats;
    m.userData.rolling = true;
  });
  return new Promise((res) => {
    const t0 = performance.now();
    const parts = dice.map((m, k) => ({
      m,
      landed: false,
      bounced2: false,
      q1: quatFor(d[k], Math.PI / 4 + k * 0.3 + rnd(-0.2, 0.2)),
      axis: new THREE.Vector3(rnd(-1, 1), rnd(-0.3, 0.3), rnd(-1, 1)).normalize(),
      turns: rnd(3.2, 5.0) * Math.PI * 2,
      home: m.userData.home,
      start: m.userData.home.clone().add(new THREE.Vector3(rnd(-0.6, 0.6), 0, rnd(0.8, 1.4))),
    }));
    ctx.anims.add(() => {
      if (gen !== diceRollGen) { res(); return false; }
      const k = Math.min(1, (performance.now() - t0) / dur);
      parts.forEach((p) => {
        const e = ease.outCubic(Math.min(1, k / 0.94));
        p.m.position.lerpVectors(p.start, p.home, e);
        let b = 0;
        if (k < 0.52) b = Math.sin((k / 0.52) * Math.PI) * 1.48;
        else if (k < 0.78) b = Math.sin(((k - 0.52) / 0.26) * Math.PI) * 0.34;
        else if (k < 0.93) b = Math.sin(((k - 0.78) / 0.15) * Math.PI) * 0.075;
        p.m.position.y = p.home.y + b;

        const sh = p.m.userData.sh;
        if (sh) {
          sh.position.x = p.m.position.x;
          sh.position.z = p.m.position.z;
          sh.material.opacity = 0.82 / (1 + b * 1.45);
        }
        if (p.m.userData.halo) {
          p.m.userData.halo.position.x = p.m.position.x;
          p.m.userData.halo.position.z = p.m.position.z;
        }

        if (k < 0.93) {
          const spinProg = ease.outCubic(k / 0.93);
          const spin = new THREE.Quaternion().setFromAxisAngle(p.axis, (1 - spinProg) * p.turns);
          p.m.quaternion.copy(spin.multiply(p.q1));
        } else {
          // micro-settle damping lock onto final rolled face
          const su = (k - 0.93) / 0.07;
          const rock = Math.sin(su * Math.PI * 2) * (1 - su) * 0.055;
          const settleQ = new THREE.Quaternion().setFromAxisAngle(p.axis, rock);
          p.m.quaternion.copy(settleQ.multiply(p.q1));
        }

        if (!p.landed && k >= 0.51) {
          p.landed = true;
          sparkle(p.m.position.clone().setY(0.14), sparkCol, 8, 1.35);
        }
        if (!p.bounced2 && k >= 0.78) {
          p.bounced2 = true;
          sparkle(p.m.position.clone().setY(0.09), '#fff2c4', 4, 0.8);
        }
      });
      if (k >= 1) {
        diceRolling = false;
        parts.forEach((p) => {
          p.m.position.copy(p.home);
          p.m.quaternion.copy(p.q1);
          p.m.userData.rolling = false;
          if (p.m.userData.halo) p.m.userData.halo.position.set(p.home.x, 0.025, p.home.z);
        });
        sparkle(new THREE.Vector3(0, 0.42, 0), sparkCol, 16, 2.0);
        res();
        return false;
      }
      return true;
    });
  });
}
export function hideDice(on) {
  diceHidden = !!on;
  dice.forEach((m) => {
    m.visible = !diceHidden;
    if (m.userData.sh) m.userData.sh.visible = !diceHidden;
    if (m.userData.halo) m.userData.halo.visible = !diceHidden && (m.userData.haloAmt ?? 0) > 0.01;
  });
}
function updateDice(t, dt) {
  if (!dice.length) return;
  const stepDt = Math.min(0.05, Math.max(0, dt || 0.016));
  const isSpace = !!(activeTheme?.isSpace || activeTheme?.id === 'cosmos');
  dice.forEach((m, idx) => {
    const halo = m.userData?.halo;
    if (!halo) return;
    const settled = !diceRolling && !m.userData.rolling && !diceHidden && m.visible;
    const target = settled ? 1 : 0;
    const rate = settled ? 5.5 : 15.0;
    m.userData.haloAmt = damp(m.userData.haloAmt ?? 0, target, rate, stepDt);
    const a = m.userData.haloAmt;
    halo.visible = !diceHidden && m.visible && a > 0.01;
    if (halo.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + idx * 1.7);
      halo.rotation.z = (idx ? -1 : 1) * t * 0.24;
      halo.scale.setScalar(0.95 + 0.05 * pulse);
      halo.material.opacity = a * ((isSpace ? 0.56 : 0.42) + 0.12 * pulse);
    }
  });
}

// ======================= hiệu ứng ánh sáng WLOP (tối ưu giải phóng VRAM & zero shader recompile) =======================
let _smoke;
function smokeTex() { if (_smoke) return _smoke; const [c, g] = canvas(64, 64); const r = g.createRadialGradient(32, 32, 2, 32, 32, 30); r.addColorStop(0, 'rgba(255,244,216,.95)'); r.addColorStop(1, 'rgba(255,244,216,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return (_smoke = texOf(c)); }
export function puffs(pos, n) {
  for (let k = 0; k < n; k++) {
    const mat = new THREE.SpriteMaterial({ map: smokeTex(), transparent: true, depthWrite: false, color: '#e6d4b8' });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(pos).add(new THREE.Vector3(rnd(-0.25, 0.25), 0.1, rnd(-0.25, 0.25))); onFx(sp); ctx.groups.fx.add(sp);
    const v = new THREE.Vector3(rnd(-0.4, 0.4), rnd(0.3, 0.7), rnd(-0.4, 0.4)), t0 = performance.now();
    ctx.anims.add((t, dt) => { const a = (performance.now() - t0) / 1000; sp.position.addScaledVector(v, dt); sp.scale.setScalar(0.2 + a * 0.7); mat.opacity = Math.max(0, 0.82 - a * 0.75); if (a > 1.15) { ctx.groups.fx.remove(sp); mat.dispose(); return false; } return true; });
  }
}
function spark(color, size) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); s.scale.setScalar(size); onFx(s); return s; }
export function sparkle(pos, color = '#ffe59c', n = 14, up = 2.2) {
  for (let k = 0; k < n; k++) {
    const s = spark(color, rnd(0.09, 0.18)); s.position.copy(pos).add(new THREE.Vector3(rnd(-0.15, 0.15), 0, rnd(-0.15, 0.15))); ctx.groups.fx.add(s);
    const v = new THREE.Vector3(rnd(-1, 1), rnd(1, up), rnd(-1, 1)), t0 = performance.now(), life = rnd(0.7, 1.2);
    ctx.anims.add((t, dt) => { const a = (performance.now() - t0) / 1000; v.y -= 3.2 * dt; s.position.addScaledVector(v, dt); s.material.opacity = Math.max(0, 1 - a / life); if (a > life) { ctx.groups.fx.remove(s); s.material.dispose(); return false; } return true; });
  }
}
let _beam;
function beamTex() { if (_beam) return _beam; const [c, g] = canvas(64, 256); const gr = g.createLinearGradient(0, 256, 0, 0); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.4, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 256); const hg = g.createLinearGradient(0, 0, 64, 0); hg.addColorStop(0, 'rgba(0,0,0,1)'); hg.addColorStop(0.5, 'rgba(0,0,0,0)'); hg.addColorStop(1, 'rgba(0,0,0,1)'); g.globalCompositeOperation = 'destination-out'; g.fillStyle = hg; g.fillRect(0, 0, 64, 256); return (_beam = texOf(c)); }
function beam(pos, color = '#ffd76a', h = 3.2, life = 1.6) {
  const mat = flat(color, { map: beamTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const m = new THREE.Mesh(getSharedBeamGeo(), mat);
  m.scale.set(1, h, 1);
  m.position.copy(pos).setY(pos.y + h / 2); onFx(m); ctx.groups.fx.add(m);
  const t0 = performance.now();
  ctx.anims.add(() => { const a = (performance.now() - t0) / 1000 / life; mat.opacity = a < 0.15 ? a / 0.15 : Math.max(0, 1 - (a - 0.15) / 0.85); const w = 1 + Math.sin(a * Math.PI) * 0.3; m.scale.set(w, h, w); m.rotation.y += 0.02; if (a >= 1) { ctx.groups.fx.remove(m); mat.dispose(); return false; } return true; });
}
const FW_COLORS = ['#ff6b8b', '#ffd86b', '#6be0ff', '#72f5be', '#ffb057', '#d18cff', '#ffffff'];
function firework(pos, delay = 0, color) {
  const cr = color || FW_COLORS[(Math.random() * FW_COLORS.length) | 0];
  const born = performance.now() + delay, topY = pos.y + rnd(2.4, 3.4);
  const rocket = spark('#fff4c2', 0.18); rocket.visible = false; rocket.position.copy(pos); ctx.groups.fx.add(rocket);
  let done = false;
  ctx.anims.add(() => {
    const a = (performance.now() - born) / 1000;
    if (a < 0) return true;
    if (!done) {
      rocket.visible = true; const k = Math.min(1, a / 0.55); rocket.position.y = pos.y + (topY - pos.y) * ease.outCubic(k);
      if (k >= 1) {
        done = true; ctx.groups.fx.remove(rocket); rocket.material.dispose();
        const c = rocket.position.clone();
        // Chớp ánh sáng cộng dồn không dùng PointLight động -> triệt tiêu hoàn toàn hiện tượng giật khung biên dịch shader!
        impactFlash3d(c, cr, 3.2, 0.48);
        for (let i = 0; i < 36; i++) {
          const s = spark(i % 5 === 0 ? '#ffffff' : cr, rnd(0.1, 0.18)); s.position.copy(c); ctx.groups.fx.add(s);
          const v = new THREE.Vector3().randomDirection().multiplyScalar(rnd(1.6, 2.4)), b0 = performance.now(), life = rnd(1, 1.5);
          ctx.anims.add((t, dt) => { const q = (performance.now() - b0) / 1000; v.multiplyScalar(1 - dt * 1.8); v.y -= 1.2 * dt; s.position.addScaledVector(v, dt); s.material.opacity = Math.max(0, 1 - q / life) * (0.7 + 0.3 * Math.sin(q * 40)); if (q > life) { ctx.groups.fx.remove(s); s.material.dispose(); return false; } return true; });
        }
        return false;
      }
    }
    return true;
  });
}
export function fireworks(i) { const p = tp(i, 0, 0.5, TH); shockwave3d(p, { color: '#ff6ba8', maxScale: 2.2, dur: 0.78, rings: 2 }); for (let k = 0; k < 3; k++) firework(p.clone().add(new THREE.Vector3(rnd(-0.3, 0.3), 0, rnd(-0.3, 0.3))), k * 260); ctx.cam.punch = Math.max(ctx.cam.punch, 0.06); }
export function celebrate(list) {
  (list || []).forEach((i, k) => { const p = tp(i, 0, 0.4, TH); setTimeout(() => { beam(p, '#ffd76a', 3, 1.4); shockwave3d(p, { color: '#ffd86b', maxScale: 2.0, dur: 0.72, rings: 2 }); sparkle(p, '#ffe27a', 16); }, k * 220); firework(p, 300 + k * 260, ['#ffd60a', '#ff4d6d', '#06d6a0'][k % 3]); });
  ctx.cam.punch = Math.max(ctx.cam.punch, 0.1);
}
export function tileShockwave(i, color = '#ffd86b', rings = 2) {
  if (!TILE[i]) return;
  const p = tp(i, 0, 0.5, TH);
  shockwave3d(p, { color, maxScale: 2.0, dur: 0.68, rings });
  burst3d(p, { color, count: 14, speed: 1.25, up: 2.1, size: 0.13 });
}
export function warpPortal(i, color = '#76f2ff') {
  if (!TILE[i]) return;
  warpPortal3d(tp(i, 0, 0.5, TH), color, 0.9);
}
export function doubleRollFx(color = '#ffd86b') {
  const c = new THREE.Vector3(0, TH + 0.12, 0);
  shockwave3d(c, { color, maxScale: 2.8, dur: 0.78, rings: 3 });
  impactFlash3d(new THREE.Vector3(0, TH + 0.45, 0), color, 2.8, 0.45);
  burst3d(c, { color, color2: '#ffffff', count: 22, speed: 1.85, up: 2.8, size: 0.16 });
}
export function bankruptToken(pid, lostTiles = []) {
  const tk = tokens[pid];
  if (tk) {
    if (tk.model) {
      tk.model.wrap.userData.dead = true;
      tk.model.play('die', { once: true });
    }
    bankruptVortex3d(tk.grp.position.clone(), tk.color);
  }
  (lostTiles || []).forEach((tileIdx, idx) => {
    setTimeout(() => { collapse(tileIdx); }, 180 + idx * 140);
  });
}
export function bankruptStrike(pid, color = '#ff2e58') {
  const tk = tokens[pid];
  if (tk) orbitalStrike3d(tk.grp.position.clone(), color);
}
function buildFx(pos, lvl) {
  puffs(pos, 6);
  shockwave3d(pos, { color: lvl >= 4 ? '#ffe078' : '#ffd26b', maxScale: lvl >= 4 ? 2.5 : 1.55, dur: 0.68, rings: lvl >= 4 ? 3 : 1 });
  sparkle(pos.clone().setY(pos.y + 0.3), '#fff2b0', lvl >= 4 ? 24 : 12);
  if (lvl >= 4) { beam(pos, '#ffd76a', 3.6, 1.7); firework(pos, 450, '#ffd60a'); ctx.cam.punch = Math.max(ctx.cam.punch, 0.08); }
}

// ======================= đánh dấu ô đích =======================
let markerGrp = null, markerLabel = null;
export function buildMarker() {
  markerGrp = new THREE.Group(); markerGrp.visible = false;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.032, 10, 48),
    wlop('#ffd25c', { emissive: col('#ffb830'), emissiveIntensity: 0.75, metalness: 0.85, roughness: 0.2, rim: 0.9 })
  );
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; markerGrp.add(ring); markerGrp.userData.ring = ring;
  ctx.groups.fx.add(markerGrp);
}
export function setTarget(i, label) {
  if (i < 0) { markerGrp.visible = false; setTileTarget(-1); return; }
  setTileTarget(i);
  markerGrp.position.copy(tp(i, 0, 0.5, TH));
  if (markerLabel) { markerGrp.remove(markerLabel); disposeSpriteLabel(markerLabel); markerLabel = null; }
  markerLabel = labelSprite(String(label), { bg: '#b87616', fg: '#fff6d8', border: '#ffe59c', h: 0.3 });
  markerLabel.position.y = 1.15; markerGrp.add(markerLabel);
  markerGrp.visible = true;
}
function updateMarker(t) { if (!markerGrp?.visible) return; markerGrp.userData.ring.scale.setScalar(1 + 0.12 * Math.sin(t * 7)); if (markerLabel) markerLabel.position.y = 1.15 + Math.abs(Math.sin(t * 5)) * 0.15; }

// ======================= kho báu giữa bàn (tái sử dụng geometry, không rò rỉ VRAM) =======================
let pileGrp = null;
let _pileGeos = null;
function getPileGeos() {
  if (!_pileGeos) {
    _pileGeos = {
      coin: new THREE.CylinderGeometry(0.11, 0.11, 0.035, 24),
      coinRim: new THREE.TorusGeometry(0.085, 0.006, 6, 24),
      chestBox: new RoundedBoxGeometry(0.62, 0.32, 0.42, 2, 0.03),
      chestLid: new THREE.CylinderGeometry(0.21, 0.21, 0.62, 20, 1, false, 0, Math.PI),
      chestBand: new RoundedBoxGeometry(0.05, 0.36, 0.44, 1, 0.01),
      chestLock: new RoundedBoxGeometry(0.09, 0.1, 0.03, 1, 0.01),
      chestCoin: new THREE.CylinderGeometry(0.06, 0.06, 0.02, 16),
    };
  }
  return _pileGeos;
}
function coinStack(n) {
  const g = new THREE.Group(), geos = getPileGeos();
  const m = wlop('#ecc054', { metalness: 0.9, roughness: 0.22, rim: 0.78 }), rim = wlop('#9e6f18', { metalness: 0.85, roughness: 0.3 });
  for (let k = 0; k < n; k++) {
    const c = new THREE.Mesh(geos.coin, [m, m, m]); c.position.set(rnd(-0.01, 0.01), 0.02 + k * 0.038, rnd(-0.01, 0.01)); g.add(c);
    const r = new THREE.Mesh(geos.coinRim, rim); r.rotation.x = Math.PI / 2; r.position.y = c.position.y + 0.018; g.add(r);
  }
  g.userData.height = 0.04 * n; return g;
}
function chest() {
  const g = new THREE.Group(), geos = getPileGeos();
  const wood = wlop('#3d1c12', { roughness: 0.45, metalness: 0.15 }), gold = wlop('#ecc054', { metalness: 0.92, roughness: 0.2, rim: 0.8 });
  const box = new THREE.Mesh(geos.chestBox, wood); box.position.y = 0.16; g.add(box);
  const lid = new THREE.Mesh(geos.chestLid, wood); lid.rotation.z = Math.PI / 2; lid.rotation.y = Math.PI / 2; lid.position.set(0, 0.32, 0); lid.scale.set(1, 1, 0.7); g.add(lid);
  [-0.22, 0.22].forEach((x) => { const b = new THREE.Mesh(geos.chestBand, gold); b.position.set(x, 0.17, 0); g.add(b); });
  const lock = new THREE.Mesh(geos.chestLock, gold); lock.position.set(0, 0.28, 0.22); g.add(lock);
  for (let k = 0; k < 7; k++) { const c = new THREE.Mesh(geos.chestCoin, gold); c.position.set(rnd(-0.2, 0.2), 0.36 + rnd(0, 0.05), rnd(-0.1, 0.1)); c.rotation.set(rnd(-0.5, 0.5), 0, rnd(-0.5, 0.5)); g.add(c); }
  g.userData.height = 0.5; return g;
}
export function showPile(amount) {
  clearPile();
  pileGrp = new THREE.Group(); ctx.groups.board.add(pileGrp);
  const items = [];
  if (amount < 100) {
    const P = [[0, 0], [0.42, -0.2], [-0.4, 0.22], [0.12, 0.45]];
    for (let k = 0; k < Math.min(4, 1 + Math.floor(amount / 30)); k++) items.push(['s', 4 + k, ...P[k]]);
  } else if (amount < 600) {
    const P = [[-0.3, -0.1], [0.32, 0.12], [0, 0.42], [-0.05, -0.45], [0.45, -0.38], [-0.48, 0.36]];
    for (let k = 0; k < Math.min(6, Math.max(2, Math.round(amount / 90))); k++) items.push(['s', 6 + (k % 3) * 2, ...P[k]]);
  } else {
    items.push(['c', 0, 0, -0.05]);
    const P = [[0.62, 0.3], [-0.62, 0.32], [0.55, -0.5], [-0.5, -0.52]];
    for (let k = 0; k < Math.min(4, 1 + Math.floor(amount / 500)); k++) items.push(['s', 8, ...P[k]]);
  }
  const t0 = performance.now();
  let top = 0.3;
  items.forEach(([kind, n, x, z], k) => {
    const m = kind === 'c' ? chest() : coinStack(n);
    m.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const sh = contactShadow(kind === 'c' ? 0.95 : 0.4, kind === 'c' ? 0.8 : 0.4, 0.85); sh.position.set(x, 0.012, z); pileGrp.add(sh);
    m.position.set(x, 3, z); m.rotation.y = rnd(-0.5, 0.5) + Math.PI / 4; pileGrp.add(m); top = Math.max(top, m.userData.height);
    const delay = k * 90;
    ctx.anims.add(() => { const a = (performance.now() - t0 - delay) / 420; if (a < 0) return true; const k2 = Math.min(1, a); m.position.y = 3 * (1 - ease.outBack(k2)); if (k2 >= 1) { m.position.y = 0; sparkle(m.position.clone().setY(0.2), '#ffe27a', 6); return false; } return true; });
  });
  hideDice(true);
  return ctx.project(new THREE.Vector3(0, top + 0.5, 0));
}
export function clearPile() { if (pileGrp) { ctx.groups.board.remove(pileGrp); pileGrp = null; } hideDice(false); }

export function updatePieces(t, dt, now) {
  updateBuildings(t, dt, now);
  updateTokens(t, now, dt);
  updateDice(t, dt);
  updateMarker(t);
}
