// Lõi dùng chung của bản vẽ 3D phong cách WLOP (GhostBlade painterly PBR · rim light hoàng kim · không viền mực).
// Hình học bàn cờ, tiện ích canvas/chữ, môi trường phản chiếu IBL, vật liệu PBR có Fresnel Rim + chiaroscuro.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
export { THREE };
export const SKIN_BASE = (typeof document !== 'undefined' && document.documentElement?.dataset?.skinBase) || 'skin/';

const gltfLoader = new GLTFLoader();
const glbCache = new Map();
export function loadGlb(path) {
  if (!glbCache.has(path)) {
    glbCache.set(path, gltfLoader.loadAsync(path).catch((e) => { console.warn('không nạp được', path, e); return null; }));
  }
  return glbCache.get(path);
}

// ======================= hình học bàn cờ (khớp js/app.js: 32 ô, Xuất Phát ở góc gần người xem) =======================
export const CORNER = 1.48, GAP = 0.05, TH = 0.17;
export const SIZES = [CORNER, 1, 1, 1, 1, 1, 1, 1, CORNER];
export const W = SIZES.reduce((a, b) => a + b, 0) + GAP * 8;
const cellC = (k) => { let x = -W / 2; for (let j = 1; j < k; j++) x += SIZES[j - 1] + GAP; return x + SIZES[k - 1] / 2; };
export function gridPos(i) {
  if (i <= 8) return [9, 9 - i];
  if (i <= 16) return [9 - (i - 8), 1];
  if (i <= 24) return [1, 1 + (i - 16)];
  return [1 + (i - 24), 9];
}
export const sideOf = (i) => (i % 8 === 0 ? 'c' : ['b', 'l', 't', 'r'][Math.floor(i / 8)]);
export const TILE = [];
for (let i = 0; i < 32; i++) {
  const [r, c] = gridPos(i), side = sideOf(i);
  const col = side === 'l' || side === 'r';
  TILE.push({
    x: cellC(c), z: cellC(r), w: SIZES[c - 1], d: SIZES[r - 1], side,
    along: col ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(1, 0, 0),
    far: col ? new THREE.Vector3(-1, 0, 0) : new THREE.Vector3(0, 0, -1),
    alen: side === 'c' ? CORNER : 1, dlen: CORNER,
    rotY: col ? Math.PI / 2 : 0,
  });
}
export function tp(i, a = 0, s = 0.5, y = TH) {
  const t = TILE[i];
  return new THREE.Vector3(t.x, y, t.z).addScaledVector(t.along, a * t.alen).addScaledVector(t.far, t.dlen * (0.5 - s));
}
export const faceNear = (i) => Math.atan2(-TILE[i].far.x, -TILE[i].far.z);

// ======================= tiện ích =======================
export const rnd = (a, b) => a + Math.random() * (b - a);
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const ease = {
  outBack: (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  outCubic: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  outElastic: (t) => (t === 0 || t === 1 ? t : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI) / 3) + 1),
};
export const col = (c) => new THREE.Color(c);
export const mixHex = (a, b, t) => '#' + col(a).lerp(col(b), t).getHexString();
export function seeded(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
export let MAXANI = 16;
export const getMaxAni = () => MAXANI;
export const setMaxAni = (v) => { MAXANI = Math.max(1, v | 0); };
export function applyTexQuality(t, { mipmaps = true, anisotropy = MAXANI } = {}) {
  if (!t) return t;
  t.anisotropy = Math.min(MAXANI, Math.max(1, anisotropy || MAXANI));
  if (mipmaps) {
    if (!t.isCompressedTexture) {
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
    }
    t.magFilter = THREE.LinearFilter;
  } else {
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
  }
  t.needsUpdate = true;
  return t;
}
export function texOf(c, { repeat, srgb = true, mipmaps = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  applyTexQuality(t, { mipmaps });
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
export function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
export const FONT = '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif';
export function fitText(g, text, maxW, size, weight = 800) {
  let s = size;
  do { g.font = `${weight} ${s}px ${FONT}`; if (g.measureText(text).width <= maxW) break; s -= 2; } while (s > 10);
  return s;
}
export function lines(g, text, maxW, size, weight = 800) {
  g.font = `${weight} ${size}px ${FONT}`;
  if (g.measureText(text).width <= maxW) return [text];
  const w = text.split(' ');
  let best = [text], bestW = Infinity;
  for (let k = 1; k < w.length; k++) {
    const a = w.slice(0, k).join(' '), b = w.slice(k).join(' ');
    const m = Math.max(g.measureText(a).width, g.measureText(b).width);
    if (m < bestW) { bestW = m; best = [a, b]; }
  }
  return best;
}
const imgCache = new Map();
export function loadImg(src) {
  if (!imgCache.has(src)) imgCache.set(src, new Promise((res) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => res(null); im.src = src; }));
  return imgCache.get(src);
}
export async function loadFonts(base = `${SKIN_BASE}fonts/`) {
  const faces = [['Be Vietnam Pro', 'BeVietnamPro-Medium.ttf', '500'], ['Be Vietnam Pro', 'BeVietnamPro-Bold.ttf', '700'],
    ['Be Vietnam Pro', 'BeVietnamPro-ExtraBold.ttf', '800'], ['Be Vietnam Pro', 'BeVietnamPro-Black.ttf', '900']];
  await Promise.all(faces.map(async ([fam, file, weight]) => {
    try { const f = new FontFace(fam, `url(${base}${file})`, { weight }); await f.load(); document.fonts.add(f); } catch {}
  }));
  try { await document.fonts.ready; } catch {}
}

// ======================= môi trường phản chiếu WLOP (IBL) =======================
export function createWlopEnv(renderer, [warmHex, midHex, darkHex] = ['#ffd889', '#2b2c68', '#0a0c1e']) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const s = new THREE.Scene();
  s.background = new THREE.Color(darkHex);
  const panel = (w, h, colHex, intensity, pos, look) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(colHex).multiplyScalar(intensity), side: THREE.DoubleSide })
    );
    m.position.set(...pos);
    m.lookAt(...look);
    s.add(m);
  };
  // bảng sáng chính ấm áp (key gold), bảng viền ngược sáng (WLOP rim), bảng phản chiếu mát trên đầu
  panel(18, 12, warmHex, 3.6, [-10, 12, 10], [0, 0, 0]);
  panel(22, 10, warmHex, 4.2, [8, 9, -14], [0, 0, 0]);
  panel(24, 16, midHex, 2.2, [0, 18, 0], [0, 0, 0]);
  panel(14, 10, '#c6e6ff', 1.8, [14, 5, 8], [0, 0, 0]);
  const rt = pmrem.fromScene(s, 0.036);
  pmrem.dispose();
  return rt.texture;
}

// ======================= vật liệu WLOP: PBR + Fresnel Rim Light + Chiaroscuro =======================
export const OUTLINE = 0;
export const BANDS = [68, 122, 184, 246];
export const ramp = null;
export const softRamp = null;
export function setOutline(material) { return material; }

export const wlopUniforms = {
  uWlopRimCol: { value: new THREE.Color('#ffd884') },
  uWlopRimDir: { value: new THREE.Vector3(0.45, 0.55, -0.7).normalize() },
  uWlopShadowTint: { value: new THREE.Color('#726da8') },
};

function attachWlopShader(mat, { rimStr = 0.55, rimPow = 2.6, rimTint = null, shadowBoost = 0.35, mapBias = 0 } = {}) {
  const localRimStr = { value: rimStr };
  const localRimPow = { value: rimPow };
  const localShadow = { value: shadowBoost };
  const localMapBias = { value: mapBias };
  const localTint = rimTint ? { value: new THREE.Color(rimTint) } : null;
  mat.customProgramCacheKey = () => `wlop-pbr-${mat.isMeshPhysicalMaterial ? 'p' : 's'}${localTint ? '-t' : ''}${mapBias ? '-b' : ''}-v3`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWlopRimCol = localTint || wlopUniforms.uWlopRimCol;
    shader.uniforms.uWlopRimDir = wlopUniforms.uWlopRimDir;
    shader.uniforms.uWlopShadowTint = wlopUniforms.uWlopShadowTint;
    shader.uniforms.uWlopRimStr = localRimStr;
    shader.uniforms.uWlopRimPow = localRimPow;
    shader.uniforms.uWlopShadow = localShadow;
    if (mapBias) shader.uniforms.uWlopMapBias = localMapBias;
    let fs = shader.fragmentShader
      .replace(
        '#include <dithering_pars_fragment>',
        `#include <dithering_pars_fragment>
        uniform vec3 uWlopRimCol;
        uniform vec3 uWlopRimDir;
        uniform vec3 uWlopShadowTint;
        uniform float uWlopRimStr;
        uniform float uWlopRimPow;
        uniform float uWlopShadow;${mapBias ? '\n        uniform float uWlopMapBias;' : ''}`
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 wViewDir = normalize( vViewPosition );
        float wNdotV = clamp( dot( normal, wViewDir ), 0.0, 1.0 );
        float wFres = pow( 1.0 - wNdotV, uWlopRimPow );
        // Normal-variance damping suppresses single-pixel Fresnel fireflies on sharp architectural edges
        vec3 wDnx = dFdx( normal );
        vec3 wDny = dFdy( normal );
        float wEdgeAA = 1.0 / ( 1.0 + 3.5 * ( dot( wDnx, wDnx ) + dot( wDny, wDny ) ) );
        float wBack = smoothstep( -0.45, 0.78, dot( normal, normalize( uWlopRimDir ) ) );
        float wLum = dot( outgoingLight, vec3( 0.299, 0.587, 0.114 ) );
        float wFold = 0.97 + 0.03 * sin( vViewPosition.y * 8.5 + vViewPosition.x * 6.0 );
        vec3 wVelvet = mix( outgoingLight * mix( vec3(1.0), uWlopShadowTint, uWlopShadow ), outgoingLight * wFold, smoothstep( 0.03, 0.42, wLum ) );
        vec3 wRimAdd = uWlopRimCol * ( wFres * wEdgeAA * ( 0.32 + 0.68 * wBack ) * uWlopRimStr );
        wRimAdd = wRimAdd / ( vec3( 1.0 ) + wRimAdd * 0.35 );
        outgoingLight = wVelvet + wRimAdd;
        #include <opaque_fragment>`
      );
    if (mapBias) {
      fs = fs.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv, uWlopMapBias );
          #ifdef DECODE_VIDEO_TEXTURE
            sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
          #endif
          diffuseColor *= sampledDiffuseColor;
        #endif`
      );
    }
    shader.fragmentShader = fs;
  };
  mat.userData.wlop = { localRimStr, localRimPow, localShadow, localMapBias };
  return mat;
}

const wlopCache = new Map();
/** Vật liệu PBR phong cách WLOP: bóng sâu nhung lụa + viền sáng Fresnel hoàng kim */
export function wlop(color, {
  roughness = 0.48, metalness = 0.12, shared = true,
  rim = 0.52, rimPow = 2.6, rimTint = null, shadow = 0.35, mapBias = 0,
  physical = false, ...opts
} = {}) {
  const key = shared && !opts.map && !opts.bumpMap && !opts.roughnessMap && !opts.metalnessMap && !opts.emissiveMap
    ? `${new THREE.Color(color).getHexString()}|${roughness}|${metalness}|${rim}|${rimPow}|${rimTint || ''}|${mapBias}|${physical}|${JSON.stringify(opts)}`
    : null;
  if (key && wlopCache.has(key)) return wlopCache.get(key);
  const Cls = physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const m = new Cls({ color, roughness, metalness, envMapIntensity: 1.1, ...opts });
  ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap'].forEach((k) => {
    if (m[k]) applyTexQuality(m[k]);
  });
  attachWlopShader(m, { rimStr: rim, rimPow, rimTint, shadowBoost: shadow, mapBias });
  if (key) wlopCache.set(key, m);
  return m;
}
// Alias tương thích cho các lời gọi cũ nếu có
export function toon(color, { shared = true, stroke, outline, ...opts } = {}) {
  return wlop(color, { shared, ...opts });
}
export function flat(color, opts = {}) { return new THREE.MeshBasicMaterial({ color, ...opts }); }

/** Chuyển toàn bộ vật liệu .glb sang WLOP PBR + Rim Light */
export function toWlop(root, {
  tint = null, rim = 0.68, rimPow = 2.4, shadow = 0.32,
  roughnessScale = 1.0, metalNames = null, clearcoatNames = null,
} = {}) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const conv = (m) => {
      const name = m.name || '';
      const isGold = name.includes('Gold') || name.includes('Brass') || name.includes('Crown') || (metalNames && metalNames.some((k) => name.includes(k)));
      const isGlass = name.includes('Glass') || name.includes('Water') || (clearcoatNames && clearcoatNames.some((k) => name.includes(k)));
      const isHairCard = name.includes('Hair_Card');
      const isSilk = name.includes('Silk') || name.includes('Hair') || name.includes('Cape') || name.includes('Velvet');
      const isSkin = name.includes('Skin') || name.includes('Face');
      const Cls = (isGlass || isSilk) ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
      const baseRough = m.roughness != null ? m.roughness * roughnessScale : (isGold ? 0.22 : (isSilk ? 0.46 : 0.56));
      const alphaTestVal = isHairCard ? 0.34 : m.alphaTest;
      const transparentVal = isHairCard ? false : m.transparent;
      const t = new Cls({
        color: m.color ? m.color.clone() : new THREE.Color('#ffffff'),
        map: m.map || null,
        normalMap: m.normalMap || null,
        bumpMap: m.bumpMap || null,
        roughnessMap: m.roughnessMap || null,
        metalnessMap: m.metalnessMap || null,
        alphaMap: m.alphaMap || null,
        aoMap: m.aoMap || null,
        emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
        emissiveMap: m.emissiveMap || null,
        emissiveIntensity: m.emissiveIntensity ?? 1.0,
        roughness: isGold ? 0.22 : (isGlass ? 0.12 : clamp(baseRough, 0.18, 0.90)),
        metalness: isGold ? 0.88 : (m.metalness ?? 0.04),
        envMapIntensity: isGold ? 1.50 : (isSilk ? 1.20 : 1.05),
        transparent: transparentVal,
        opacity: isHairCard ? 1.0 : m.opacity,
        alphaTest: alphaTestVal,
        alphaToCoverage: !transparentVal && alphaTestVal > 0,
        depthWrite: isHairCard ? true : (m.depthWrite ?? !m.transparent),
        side: isHairCard ? THREE.DoubleSide : m.side,
        vertexColors: m.vertexColors,
        ...(isGlass ? { clearcoat: 0.9, clearcoatRoughness: 0.08 } : {}),
        ...(isSilk ? { sheen: 0.65, sheenRoughness: 0.38, sheenColor: new THREE.Color('#ffe7c6') } : {}),
      });
      ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap'].forEach((k) => {
        if (t[k]) applyTexQuality(t[k]);
      });
      t.name = name;
      if (tint && tint[name]) t.color.set(tint[name]);
      const rimMul = isGold ? 0.72 : (isSkin ? 0.62 : (isSilk ? 1.15 : 1.0));
      const shdMul = isSkin ? shadow * 0.65 : shadow;
      attachWlopShader(t, { rimStr: rim * rimMul, rimPow: isSilk ? rimPow * 0.88 : rimPow, shadowBoost: shdMul });
      return t;
    };
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    o.castShadow = !mats.some((mt) => mt && mt.transparent && !mt.alphaTest);
    o.receiveShadow = true;
  });
  return root;
}
export function toToon(root, opts = {}) { return toWlop(root, opts); }

let _contact;
export function contactTex() {
  if (_contact) return _contact;
  const [c, g] = canvas(128, 128);
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  r.addColorStop(0, 'rgba(6,4,14,.72)');
  r.addColorStop(0.55, 'rgba(8,6,18,.30)');
  r.addColorStop(1, 'rgba(8,6,18,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return (_contact = texOf(c));
}
export function contactShadow(w, d = w, opacity = 1) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), flat('#ffffff', { map: contactTex(), transparent: true, depthWrite: false, opacity }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 1;
  return m;
}
let _glow;
export function glowTex() {
  if (_glow) return _glow;
  const [c, g] = canvas(128, 128);
  const r = g.createRadialGradient(64, 64, 1, 64, 64, 62);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.22, 'rgba(255,244,214,.68)');
  r.addColorStop(0.55, 'rgba(255,220,160,.22)');
  r.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return (_glow = texOf(c));
}

// ======================= trạng thái chạy chung =======================
export const ctx = {
  renderer: null, scene: null, camera: null,
  groups: {},
  anims: new Set(),
  theme: 'midnight',
  readyAt: 0,
  cam: { f: 1, tx: 0, tz: 0, follow: -1, until: 0, punch: 0 },
  outlinePass: false,
  project: (v) => [0, 0],
};
