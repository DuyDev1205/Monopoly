// Sàn đấu WLOP (Đấu Trường Huyền Quang): bệ đá cẩm thạch / sơn mài 2 tầng khảm vàng trên hồ gương hoặc không gian vũ trụ,
// 5 sân giữa độ phân giải cao (Thiên Văn Astrolabe, Bạch Anh Đào Kintsugi, Sơn Mài Chim Hạc, La Bàn Hải Vực, Tinh Không Vũ Trụ),
// 32 ô đất chống lóa sắc nét, 4 tượng đài góc & 4 trụ đèn lồng Blender GLB đồng bộ theo 5 giao diện + vòng trọng lực vũ trụ.
import {
  THREE, ctx, CORNER, GAP, TH, W, TILE, tp, faceNear, canvas, texOf, rr, FONT, fitText, lines, loadImg,
  wlop, flat, toWlop, contactShadow, glowTex, mixHex, seeded, ease, col, SKIN_BASE,
} from './core.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const FX_LAYER = 1;
const E = W / 2 + 0.42;
const E2 = E + 0.50;
const Y1 = -0.90, Y2 = -1.42;
const INNER = W - 2 * CORNER - 2 * GAP - 0.1;

export const tiles = [];
export const gates = new Map();
let T = null;
let base = null, lamps = [], bulbs = null, corners = null, gravityHalo = null;
let cornersGen = 0, lampsGen = 0;
export function onFx(o) { o.traverse((c) => c.layers.set(FX_LAYER)); return o; }

// ======================= bộ lọc texture siêu nét (16x anisotropy + trilinear mipmap) & đồng bộ font =======================
function getMaxAniso() {
  const cap = ctx.renderer?.capabilities?.getMaxAnisotropy?.();
  return Math.min(16, cap && cap > 0 ? cap : 16);
}

function crispTex(c, opts = {}) {
  const tex = texOf(c, opts);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = getMaxAniso();
  tex.needsUpdate = true;
  return tex;
}

let boardFontsReady = false;
let boardFontsPromise = null;
let courtFontsReady = false;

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

function checkBoardFonts() {
  if (typeof document === 'undefined' || !document.fonts?.check) return true;
  return (
    document.fonts.check('800 32px "Be Vietnam Pro"') &&
    document.fonts.check('900 32px "Be Vietnam Pro"')
  );
}

function ensureBoardFonts() {
  if (boardFontsReady) return;
  if (checkBoardFonts()) {
    boardFontsReady = true;
    return;
  }
  if (boardFontsPromise || typeof document === 'undefined' || !document.fonts) return;
  boardFontsPromise = (async () => {
    try {
      const weights = [
        ['800', 'BeVietnamPro-ExtraBold.ttf'],
        ['900', 'BeVietnamPro-Black.ttf'],
      ];
      await Promise.all(weights.map(async ([w, file]) => {
        if (!document.fonts.check(`${w} 32px "Be Vietnam Pro"`)) {
          try {
            const loaded = await document.fonts.load(`${w} 32px "Be Vietnam Pro"`);
            if (!loaded || !loaded.length) {
              const f = new FontFace('Be Vietnam Pro', `url(${SKIN_BASE}fonts/${file})`, { weight: w });
              await f.load();
              document.fonts.add(f);
            }
          } catch {}
        }
      }));
      await document.fonts.ready;
    } catch {}
    boardFontsReady = true;
    if (T) {
      tiles.forEach((Ti, i) => { if (Ti) queueTileDraw(i); });
      if (court && !courtFontsReady) buildCourt();
    }
  })();
}

// ======================= bộ nạp GLB môi trường có cache =======================
const gltfLoader = new GLTFLoader();
const glbCache = new Map();
const glbReady = new Map();

function loadEnvGlb(file) {
  const path = `${SKIN_BASE}models3/env/${file}`;
  if (!glbCache.has(path)) {
    glbCache.set(
      path,
      gltfLoader.loadAsync(path).then((gl) => { glbReady.set(path, gl); return gl; }).catch((e) => { console.warn('Không nạp được', path, e); return null; })
    );
  }
  return glbCache.get(path);
}

function getEnvGlbSync(file) {
  return glbReady.get(`${SKIN_BASE}models3/env/${file}`) || null;
}

function envTintMap(Tm) {
  return {
    Mat_Theme_Stone: Tm.glbStone || Tm.slabSide,
    Mat_Theme_Roof: Tm.glbRoof || Tm.trim,
    Mat_Theme_Foliage: Tm.glbFoliage || '#1a4f44',
    Mat_Theme_Glow: Tm.glbGlow || Tm.lanternHi,
    Mat_Silk_Banner: Tm.glbBanner || '#ffffff',
    Mat_Lantern_Glow: '#ffffff',
  };
}

function styleEnvGlb(root, Tm, night) {
  const isSpace = !!Tm.isSpace || Tm.id === 'cosmos';
  toWlop(root, {
    tint: envTintMap(Tm),
    rim: isSpace ? 0.74 : 0.62,
    rimPow: isSpace ? 2.2 : 2.4,
    shadow: isSpace ? 0.28 : 0.30,
    metalNames: ['Gold', 'Brass', 'Bronze'],
    clearcoatNames: ['Glass', 'Water'],
  });
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((mt) => {
      if (!mt) return;
      if (mt.name === 'Mat_Theme_Glow') {
        mt.emissive = col(Tm.glbGlow || Tm.lanternHi);
        mt.emissiveIntensity = isSpace ? 1.65 : (night ? 1.25 : 0.85);
      } else if (mt.name === 'Mat_Lantern_Glow') {
        mt.emissive = col(isSpace ? (Tm.lanternHi || '#76f2ff') : mixHex(Tm.lantern, Tm.lanternHi, 0.55));
        mt.emissiveIntensity = isSpace ? 1.55 : (night ? 1.2 : 0.82);
      } else if (mt.name === 'Mat_Gold_Metal') {
        mt.color.set(Tm.gold);
      } else if (isSpace && mt.name === 'Mat_Theme_Stone') {
        mt.metalness = 0.30;
        mt.roughness = 0.36;
      } else if (isSpace && mt.name === 'Mat_Theme_Roof') {
        mt.metalness = 0.26;
        mt.roughness = 0.34;
        mt.emissive = col('#2b1d68');
        mt.emissiveIntensity = 0.22;
      }
    });
  });
  return root;
}

// ======================= bệ sàn đấu 2 tầng khảm vàng & phù điêu theo theme =======================
function drawSideMotif(g, bg, cx, cy, pw, Hc, Tm) {
  const key = Tm.id || 'midnight';
  g.save();
  bg.save();
  g.strokeStyle = Tm.gold;
  g.fillStyle = Tm.gold;
  bg.strokeStyle = '#d4d4d4';
  bg.fillStyle = '#c8c8c8';

  if (key === 'sakura') {
    // lưới mắt cáo thanh mảnh + hoa anh đào 5 cánh ở tâm ô
    g.globalAlpha = 0.28; g.lineWidth = 1.4;
    const rx = pw * 0.34, ry = Hc * 0.24;
    g.beginPath();
    g.moveTo(cx - rx, cy); g.lineTo(cx, cy - ry); g.lineTo(cx + rx, cy); g.lineTo(cx, cy + ry); g.closePath();
    g.stroke();
    g.globalAlpha = 0.72;
    g.fillStyle = '#ffd4e6';
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2 - Math.PI / 2;
      g.save(); g.translate(cx, cy); g.rotate(a);
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-8, -12, 0, -20); g.quadraticCurveTo(8, -12, 0, 0); g.fill();
      bg.save(); bg.translate(cx, cy); bg.rotate(a);
      bg.beginPath(); bg.moveTo(0, 0); bg.quadraticCurveTo(-8, -12, 0, -20); bg.quadraticCurveTo(8, -12, 0, 0); bg.fill();
      bg.restore();
      g.restore();
    }
    g.fillStyle = Tm.gold; g.beginPath(); g.arc(cx, cy, 4.5, 0, Math.PI * 2); g.fill();
  } else if (key === 'wood') {
    // hồi văn chữ Công góc + khánh tròn sơn son thếp vàng
    g.globalAlpha = 0.75; g.lineWidth = 2.2;
    const hw = pw * 0.31, hh = Hc * 0.20;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => {
      g.beginPath();
      g.moveTo(cx + sx * hw, cy + sy * (hh - 12));
      g.lineTo(cx + sx * hw, cy + sy * hh);
      g.lineTo(cx + sx * (hw - 16), cy + sy * hh);
      g.stroke();
    });
    g.globalAlpha = 0.55;
    g.beginPath(); g.arc(cx, cy, Hc * 0.16, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 0.85;
    g.beginPath(); g.arc(cx, cy, Hc * 0.08, 0, Math.PI * 2); g.stroke();
    bg.lineWidth = 2.5;
    bg.beginPath(); bg.arc(cx, cy, Hc * 0.16, 0, Math.PI * 2); bg.stroke();
  } else if (key === 'ocean') {
    // sóng nước Sóng Nước / Seigaiha lớp lớp + hạt ngọc biển
    g.strokeStyle = '#8bf0e6';
    g.globalAlpha = 0.45; g.lineWidth = 2.0;
    for (let r = 10; r <= 30; r += 10) {
      g.beginPath(); g.arc(cx, cy + 14, r, Math.PI, Math.PI * 2); g.stroke();
      bg.beginPath(); bg.arc(cx, cy + 14, r, Math.PI, Math.PI * 2); bg.stroke();
    }
    g.fillStyle = Tm.gold; g.globalAlpha = 0.82;
    g.beginPath(); g.arc(cx, cy - 10, 5.5, 0, Math.PI * 2); g.fill();
  } else if (key === 'cosmos') {
    // phù điêu tinh không vũ trụ: vòng quỹ đạo thiên cầu, chòm sao kim cương & chỉ vàng-cyan
    g.strokeStyle = '#76f2ff';
    g.globalAlpha = 0.56; g.lineWidth = 1.8;
    g.beginPath(); g.ellipse(cx, cy, pw * 0.31, Hc * 0.14, -0.26, 0, Math.PI * 2); g.stroke();
    bg.lineWidth = 2.2;
    bg.beginPath(); bg.ellipse(cx, cy, pw * 0.31, Hc * 0.14, -0.26, 0, Math.PI * 2); bg.stroke();

    g.strokeStyle = Tm.gold;
    g.globalAlpha = 0.68; g.lineWidth = 1.6;
    g.beginPath(); g.ellipse(cx, cy, pw * 0.25, Hc * 0.11, 0.28, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 0.42;
    g.beginPath(); g.arc(cx, cy, Hc * 0.18, 0, Math.PI * 2); g.stroke();

    // đường nối chòm sao 2 bên
    const cPts = [[cx - pw * 0.30, cy + 8], [cx - pw * 0.16, cy - 11], [cx, cy], [cx + pw * 0.16, cy + 11], [cx + pw * 0.30, cy - 8]];
    g.strokeStyle = '#9ceeff'; g.globalAlpha = 0.46; g.lineWidth = 1.3;
    g.beginPath(); cPts.forEach(([px, py], j) => (j ? g.lineTo(px, py) : g.moveTo(px, py))); g.stroke();

    // sao kim cương trung tâm + sao vệ tinh 2 bên
    g.fillStyle = Tm.gold; g.globalAlpha = 0.92;
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, r = k % 2 ? 4.2 : 16;
      const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
      if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath(); g.fill();
    bg.beginPath(); bg.arc(cx, cy, 13, 0, Math.PI * 2); bg.fill();

    g.fillStyle = '#76f2ff'; g.globalAlpha = 0.88;
    [cPts[0], cPts[1], cPts[3], cPts[4]].forEach(([px, py], idx) => {
      const dr = idx === 1 || idx === 2 ? 4.4 : 3.2;
      g.beginPath(); g.moveTo(px, py - dr); g.lineTo(px + dr * 0.72, py); g.lineTo(px, py + dr); g.lineTo(px - dr * 0.72, py); g.closePath(); g.fill();
    });
  } else {
    // midnight: vòm thiên văn + trăng khuyết và sao 4 cánh
    g.globalAlpha = 0.52; g.lineWidth = 2.0;
    g.beginPath(); g.arc(cx, cy + 10, Hc * 0.22, Math.PI, Math.PI * 2); g.stroke();
    g.globalAlpha = 0.80;
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, r = k % 2 ? 4.5 : 15;
      const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
      if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath(); g.fill();
    bg.beginPath(); bg.arc(cx, cy, 12, 0, Math.PI * 2); bg.stroke();
  }
  g.restore();
  bg.restore();
}

function sideTex(Tm) {
  const n = 22, Wc = 2816, Hc = 240;
  const [c, g] = canvas(Wc, Hc);
  const [bc, bg] = canvas(Wc, Hc);
  const rand = seeded(41);

  const gr = g.createLinearGradient(0, 0, 0, Hc);
  gr.addColorStop(0, mixHex(Tm.slabSide, '#ffffff', 0.10));
  gr.addColorStop(0.5, Tm.slabSide);
  gr.addColorStop(1, Tm.slabDark);
  g.fillStyle = gr; g.fillRect(0, 0, Wc, Hc);
  bg.fillStyle = '#808080'; bg.fillRect(0, 0, Wc, Hc);

  // vân đá / sơn mài mịn
  for (let k = 0; k < 420; k++) {
    g.strokeStyle = Tm.id === 'sakura'
      ? `rgba(255,210,230,${0.04 + rand() * 0.05})`
      : (Tm.id === 'cosmos'
        ? `rgba(130,224,255,${0.04 + rand() * 0.06})`
        : `rgba(255,235,195,${0.03 + rand() * 0.05})`);
    g.lineWidth = 1 + rand() * 2;
    const x = rand() * Wc, y = rand() * Hc;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rand() - 0.5) * 140, y + (rand() - 0.5) * 44); g.stroke();
  }

  const pw = Wc / n;
  for (let k = 0; k < n; k++) {
    const x = k * pw;
    g.fillStyle = mixHex(Tm.slabSide, Tm.slabDark, 0.48);
    rr(g, x + pw * 0.08, Hc * 0.15, pw * 0.84, Hc * 0.70, 12); g.fill();
    bg.fillStyle = '#404040';
    rr(bg, x + pw * 0.08, Hc * 0.15, pw * 0.84, Hc * 0.70, 12); bg.fill();

    g.strokeStyle = Tm.gold; g.globalAlpha = 0.88; g.lineWidth = 3.4;
    rr(g, x + pw * 0.08, Hc * 0.15, pw * 0.84, Hc * 0.70, 12); g.stroke();
    g.globalAlpha = 0.40; g.lineWidth = 1.6;
    rr(g, x + pw * 0.13, Hc * 0.22, pw * 0.74, Hc * 0.56, 8); g.stroke();
    g.globalAlpha = 1;

    bg.strokeStyle = '#dcdcdc'; bg.lineWidth = 3.2;
    rr(bg, x + pw * 0.08, Hc * 0.15, pw * 0.84, Hc * 0.70, 12); bg.stroke();

    drawSideMotif(g, bg, x + pw * 0.5, Hc * 0.5, pw, Hc, Tm);
  }
  g.fillStyle = Tm.gold;
  g.fillRect(0, Hc * 0.04, Wc, 5);
  g.fillRect(0, Hc * 0.09, Wc, 2);
  g.fillRect(0, Hc * 0.89, Wc, 2);
  g.fillRect(0, Hc * 0.92, Wc, 5);
  return [crispTex(c), crispTex(bc, { srgb: false })];
}

function plinthTex(Tm) {
  const Wc = 2048, Hc = 180, [c, g] = canvas(Wc, Hc), [bc, bg] = canvas(Wc, Hc), rand = seeded(3);
  g.fillStyle = Tm.plinthDark; g.fillRect(0, 0, Wc, Hc);
  bg.fillStyle = '#262626'; bg.fillRect(0, 0, Wc, Hc);
  const rows = 2, rh = Hc / rows, bl = Wc / 14;
  for (let r = 0; r < rows; r++) for (let k = -1; k < 15; k++) {
    const x = k * bl + (r % 2) * bl / 2, y = r * rh;
    g.fillStyle = mixHex(Tm.plinth, rand() < 0.4 ? Tm.trim : Tm.plinthDark, 0.2 + rand() * 0.35);
    rr(g, x + 4, y + 4, bl - 8, rh - 8, 5); g.fill();
    g.strokeStyle = Tm.gold; g.globalAlpha = 0.25; g.lineWidth = 1.5;
    rr(g, x + 6, y + 6, bl - 12, rh - 12, 4); g.stroke(); g.globalAlpha = 1;
    bg.fillStyle = `rgb(${150 + Math.floor(rand() * 45)},150,150)`;
    rr(bg, x + 4, y + 4, bl - 8, rh - 8, 5); bg.fill();
  }
  return [crispTex(c), crispTex(bc, { srgb: false })];
}

let _baseGeos = null;
function getBaseGeos() {
  if (!_baseGeos) {
    _baseGeos = {
      slab: new RoundedBoxGeometry(2 * E, -Y1, 2 * E, 4, 0.06),
      trimTop: new RoundedBoxGeometry(2 * E + 0.045, 0.055, 2 * E + 0.045, 2, 0.018),
      trimBot: new RoundedBoxGeometry(2 * E + 0.055, 0.075, 2 * E + 0.055, 2, 0.018),
      plinth: new RoundedBoxGeometry(2 * E2, Y1 - Y2, 2 * E2, 3, 0.05),
      bulb: new THREE.OctahedronGeometry(0.048, 0),
    };
  }
  return _baseGeos;
}

function buildBase() {
  if (base) {
    base.traverse((o) => {
      if (o.isMesh && o.material && !Array.isArray(o.material)) {
        o.material.map?.dispose?.();
        o.material.bumpMap?.dispose?.();
      } else if (o.isMesh && Array.isArray(o.material)) {
        o.material.forEach((m) => { m?.map?.dispose?.(); m?.bumpMap?.dispose?.(); });
      }
    });
    ctx.groups.board.remove(base);
  }
  const bg = getBaseGeos();
  base = new THREE.Group(); base.name = 'base';
  const [st, stBump] = sideTex(T);
  const sideM = wlop('#ffffff', { map: st, bumpMap: stBump, bumpScale: 0.026, roughness: 0.34, metalness: 0.24, shared: false, rim: 0.44 });
  const topM = wlop(T.slab, { roughness: 0.34, metalness: 0.16, rim: 0.36 });
  const slab = new THREE.Mesh(bg.slab, [sideM, sideM, topM, topM, sideM, sideM]);
  slab.position.y = Y1 / 2; slab.receiveShadow = true; slab.castShadow = true; base.add(slab);

  // nẹp vàng khảm nổi bậc trên + chân bệ
  const goldM = wlop(T.gold, { metalness: 0.88, roughness: 0.22, rim: 0.72 });
  [[-0.06, bg.trimTop], [Y1 + 0.055, bg.trimBot]].forEach(([y, geo]) => {
    const b = new THREE.Mesh(geo, goldM);
    b.position.y = y; b.castShadow = true; b.receiveShadow = true; base.add(b);
  });

  // chỉ vàng khảm trên mặt bàn quanh viền ô
  const inlay = (s, w, color, y = 0.005, metal = 0.85) => {
    const g = new THREE.Group(), mMat = wlop(color, { metalness: metal, roughness: 0.25, rim: 0.45 });
    [[0, s], [0, -s], [s, 0], [-s, 0]].forEach(([x, z]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(x ? w : 2 * s + w, x ? 2 * s + w : w), mMat);
      m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); g.add(m);
    });
    return g;
  };
  base.add(inlay(E - 0.12, 0.038, T.gold), inlay(W / 2 + 0.08, 0.024, T.gold, 0.005, 0.72));

  // bệ đá tầng dưới chạm mặt hồ
  const [pt, ptBump] = plinthTex(T);
  const pSide = wlop('#ffffff', { map: pt, bumpMap: ptBump, bumpScale: 0.03, roughness: 0.56, metalness: 0.12, shared: false, rim: 0.38 });
  const pTop = wlop(mixHex(T.plinth, T.gold, 0.09), { roughness: 0.44, metalness: 0.18, rim: 0.4 });
  const plinth = new THREE.Mesh(bg.plinth, [pSide, pSide, pTop, pSide, pSide, pSide]);
  plinth.position.y = (Y1 + Y2) / 2; plinth.receiveShadow = true; plinth.castShadow = true; base.add(plinth);

  // cụm ngọc sáng khảm trong rãnh mặt bên
  const per = 22, n = per * 4;
  bulbs = new THREE.InstancedMesh(bg.bulb, flat('#ffffff'), n);
  const dm = new THREE.Object3D();
  for (let s = 0, k = 0; s < 4; s++) for (let j = 0; j < per; j++, k++) {
    const u = -E + (2 * E * (j + 0.5)) / per;
    const [x, z] = [[u, E + 0.016], [E + 0.016, -u], [-u, -E - 0.016], [-E - 0.016, u]][s];
    dm.position.set(x, Y1 / 2, z);
    dm.rotation.set(0, s * Math.PI / 2, Math.PI / 4);
    dm.scale.set(0.8, 1.25, 0.8);
    dm.updateMatrix();
    bulbs.setMatrixAt(k, dm.matrix); bulbs.setColorAt(k, col(T.bulb));
  }
  base.add(bulbs);

  if (!T.isSpace) {
    const sh = contactShadow(2 * E2 + 2.2, 2 * E2 + 2.2, 0.72);
    sh.position.y = Y2 + 0.005; base.add(sh);
  }
  ctx.groups.board.add(base);
}

// ======================= vòng trọng lực thiên cầu trôi nổi dưới bàn (riêng theme cosmos) =======================
let _gravOuterTex = null, _gravInnerTex = null;
function gravityOuterTex() {
  if (_gravOuterTex) return _gravOuterTex;
  const N = 1024, cx = N / 2, cy = N / 2, R = N * 0.475;
  const [c, g] = canvas(N, N);

  // hào quang phản trọng lực tím-cyan thanh mảnh, dịu nhẹ dưới bệ bàn
  const rg = g.createRadialGradient(cx, cy, R * 0.35, cx, cy, R);
  rg.addColorStop(0.0, 'rgba(72, 46, 168, 0.00)');
  rg.addColorStop(0.55, 'rgba(92, 68, 214, 0.08)');
  rg.addColorStop(0.80, 'rgba(118, 242, 255, 0.14)');
  rg.addColorStop(0.91, 'rgba(240, 201, 102, 0.12)');
  rg.addColorStop(0.97, 'rgba(118, 242, 255, 0.04)');
  rg.addColorStop(1.0, 'rgba(118, 242, 255, 0.00)');
  g.fillStyle = rg; g.fillRect(0, 0, N, N);

  g.save();
  g.translate(cx, cy);

  const ring = (rf, w, color, alpha, dash = null) => {
    g.strokeStyle = color; g.globalAlpha = alpha; g.lineWidth = w;
    if (dash) g.setLineDash(dash);
    g.beginPath(); g.arc(0, 0, rf * R, 0, Math.PI * 2); g.stroke();
    if (dash) g.setLineDash([]);
  };

  // vòng đồng tâm vàng 24K + starlight cyan + tím tinh vân
  ring(0.97, 3.2, '#f0c966', 0.84);
  ring(0.94, 4.8, '#76f2ff', 0.90);
  ring(0.885, 2.2, '#a875ff', 0.72, [16, 10]);
  ring(0.835, 3.0, '#f0c966', 0.78);
  ring(0.77, 1.8, '#76f2ff', 0.56);

  // 72 vạch chia độ thiên văn giữa 2 vòng ngoài
  for (let k = 0; k < 72; k++) {
    const a = (k / 72) * Math.PI * 2;
    const major = k % 6 === 0;
    const mid = k % 3 === 0;
    const r0 = major ? 0.835 * R : (mid ? 0.865 * R : 0.89 * R);
    const r1 = 0.94 * R;
    g.strokeStyle = major ? '#f0c966' : '#76f2ff';
    g.globalAlpha = major ? 0.88 : (mid ? 0.62 : 0.36);
    g.lineWidth = major ? 3.2 : 1.6;
    g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); g.stroke();
  }

  // 12 rune kim cương hoàng đạo + cung khắc quanh vành ngoài
  for (let k = 0; k < 12; k++) {
    g.save();
    g.rotate((k / 12) * Math.PI * 2);
    const major = k % 3 === 0;
    const rr2 = 0.94 * R, sz = major ? 18 : 11;
    g.fillStyle = major ? '#fff2be' : '#9cf8ff';
    g.globalAlpha = major ? 0.96 : 0.84;
    g.beginPath();
    g.moveTo(0, -rr2 - sz); g.lineTo(sz * 0.58, -rr2); g.lineTo(0, -rr2 + sz); g.lineTo(-sz * 0.58, -rr2);
    g.closePath(); g.fill();

    // cung rune uốn lượn
    g.strokeStyle = '#f0c966'; g.globalAlpha = 0.62; g.lineWidth = 2.0;
    g.beginPath(); g.arc(0, 0, 0.86 * R, -Math.PI / 2 - 0.14, -Math.PI / 2 + 0.14); g.stroke();
    g.restore();
  }

  // 2 quỹ đạo elip giao cắt mảnh tạo chiều sâu khí động thiên văn
  g.strokeStyle = '#76f2ff'; g.globalAlpha = 0.34; g.lineWidth = 1.8;
  g.beginPath(); g.ellipse(0, 0, 0.91 * R, 0.78 * R, Math.PI / 4, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#c89eff'; g.globalAlpha = 0.30;
  g.beginPath(); g.ellipse(0, 0, 0.91 * R, 0.78 * R, -Math.PI / 4, 0, Math.PI * 2); g.stroke();

  g.restore();
  _gravOuterTex = crispTex(c);
  return _gravOuterTex;
}

function gravityInnerTex() {
  if (_gravInnerTex) return _gravInnerTex;
  const N = 512, cx = N / 2, cy = N / 2, R = N * 0.46;
  const [c, g] = canvas(N, N);
  g.save(); g.translate(cx, cy);

  g.strokeStyle = '#a875ff'; g.globalAlpha = 0.80; g.lineWidth = 3.2;
  g.setLineDash([20, 12]);
  g.beginPath(); g.arc(0, 0, 0.93 * R, 0, Math.PI * 2); g.stroke();
  g.setLineDash([]);

  g.strokeStyle = '#76f2ff'; g.globalAlpha = 0.72; g.lineWidth = 2.2;
  g.beginPath(); g.arc(0, 0, 0.84 * R, 0, Math.PI * 2); g.stroke();

  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const px = Math.cos(a) * 0.885 * R, py = Math.sin(a) * 0.885 * R;
    g.fillStyle = k % 2 === 0 ? '#76f2ff' : '#f0c966';
    g.globalAlpha = 0.88;
    g.beginPath(); g.arc(px, py, k % 2 === 0 ? 4.5 : 3.2, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  _gravInnerTex = crispTex(c);
  return _gravInnerTex;
}

function syncGravityHalo(Tm) {
  const show = !!(Tm && (Tm.isSpace || Tm.id === 'cosmos'));
  if (!show) {
    if (gravityHalo) gravityHalo.visible = false;
    return;
  }
  if (!gravityHalo) {
    gravityHalo = new THREE.Group();
    gravityHalo.name = 'gravityHalo';
    gravityHalo.position.set(0, Y2 - 0.14, 0);

    const outerMat = new THREE.MeshBasicMaterial({
      map: gravityOuterTex(),
      color: '#ffffff',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const outerDisc = new THREE.Mesh(new THREE.PlaneGeometry(15.2, 15.2), outerMat);
    outerDisc.rotation.x = -Math.PI / 2;
    outerDisc.renderOrder = 1;
    outerDisc.raycast = () => {};
    gravityHalo.add(outerDisc);

    const innerMat = new THREE.MeshBasicMaterial({
      map: gravityInnerTex(),
      color: '#d9f8ff',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const innerDisc = new THREE.Mesh(new THREE.PlaneGeometry(12.8, 12.8), innerMat);
    innerDisc.rotation.x = -Math.PI / 2;
    innerDisc.position.y = -0.07;
    innerDisc.renderOrder = 1;
    innerDisc.raycast = () => {};
    gravityHalo.add(innerDisc);

    const cyanRingMat = new THREE.MeshBasicMaterial({
      color: '#76f2ff',
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const cyanRing = new THREE.Mesh(new THREE.TorusGeometry(7.05, 0.022, 8, 112), cyanRingMat);
    cyanRing.rotation.x = Math.PI / 2;
    cyanRing.raycast = () => {};
    gravityHalo.add(cyanRing);

    const goldRingMat = new THREE.MeshBasicMaterial({
      color: '#f0c966',
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const goldRing = new THREE.Mesh(new THREE.TorusGeometry(7.32, 0.015, 8, 112), goldRingMat);
    goldRing.rotation.x = Math.PI / 2;
    goldRing.position.y = 0.025;
    goldRing.raycast = () => {};
    gravityHalo.add(goldRing);

    const violetRingMat = new THREE.MeshBasicMaterial({
      color: '#a875ff',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const violetRing = new THREE.Mesh(new THREE.TorusGeometry(6.15, 0.018, 8, 96), violetRingMat);
    violetRing.rotation.x = Math.PI / 2;
    violetRing.position.y = -0.08;
    violetRing.raycast = () => {};
    gravityHalo.add(violetRing);

    onFx(gravityHalo);
    gravityHalo.userData = { outerDisc, innerDisc, outerMat, innerMat, cyanRingMat, goldRingMat, violetRingMat };
    ctx.groups.board.add(gravityHalo);
  }
  gravityHalo.visible = true;
}

function updateGravityHalo(t) {
  if (!gravityHalo || !gravityHalo.visible) return;
  const u = gravityHalo.userData;
  const breath = 0.5 + 0.5 * Math.sin(t * 1.45);
  gravityHalo.position.y = (Y2 - 0.14) + Math.sin(t * 1.05) * 0.04;
  u.outerDisc.rotation.z = t * 0.075;
  u.innerDisc.rotation.z = -t * 0.135;
  u.outerMat.opacity = 0.28 + 0.08 * breath;
  u.innerMat.opacity = 0.20 + 0.07 * (1 - breath);
  u.cyanRingMat.opacity = 0.26 + 0.08 * breath;
  u.goldRingMat.opacity = 0.22 + 0.08 * (0.5 + 0.5 * Math.cos(t * 1.8));
  u.violetRingMat.opacity = 0.20 + 0.07 * (1 - breath);
}

const _bulbC = new THREE.Color();
const _bulbOn = new THREE.Color();
const _bulbOff = new THREE.Color();
const _tileSideC = new THREE.Color();

function updateBulbs(t) {
  if (!bulbs || !T) return;
  const n = bulbs.count;
  _bulbOn.set(T.bulb);
  _bulbOff.set(T.bulbOff);
  const head = (t * 10) % n;
  for (let k = 0; k < n; k++) {
    const d = Math.min(Math.abs(k - head), n - Math.abs(k - head));
    const wave = 0.35 + 0.25 * Math.sin(t * 2.2 + k * 0.45);
    const v = wave + Math.max(0, 1 - d / 5) * 0.9;
    _bulbC.copy(_bulbOff).lerp(_bulbOn, Math.min(1, v));
    bulbs.setColorAt(k, _bulbC);
  }
  bulbs.instanceColor.needsUpdate = true;
}

// ======================= 4 tuyệt tác sân giữa 2048x2048 (Diffuse + Metalness + Roughness) =======================
function bird(g, s) {
  g.beginPath(); g.ellipse(0, 0, s * 0.34, s * 0.09, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(s * 0.3, -s * 0.02); g.lineTo(s * 0.78, -s * 0.04); g.lineTo(s * 0.3, s * 0.04); g.fill();
  g.beginPath(); g.moveTo(s * 0.2, -s * 0.06); g.quadraticCurveTo(s * 0.02, -s * 0.26, -s * 0.18, -s * 0.3); g.lineTo(s * 0.12, -s * 0.07); g.fill();
  g.beginPath(); g.moveTo(s * 0.05, -s * 0.05); g.lineTo(-s * 0.32, -s * 0.46); g.lineTo(-s * 0.12, -s * 0.05); g.fill();
  g.beginPath(); g.moveTo(s * 0.05, s * 0.05); g.lineTo(-s * 0.32, s * 0.46); g.lineTo(-s * 0.12, s * 0.05); g.fill();
  for (const k of [-1, 0, 1]) { g.beginPath(); g.moveTo(-s * 0.3, 0); g.lineTo(-s * 0.78, k * s * 0.14); g.lineTo(-s * 0.3, k * s * 0.03 + 0.001); g.fill(); }
}

function star4(ctx2, x, y, r) {
  ctx2.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, rr2 = k % 2 ? r * 0.26 : r;
    const px = x + Math.cos(a) * rr2, py = y + Math.sin(a) * rr2;
    if (k === 0) ctx2.moveTo(px, py); else ctx2.lineTo(px, py);
  }
  ctx2.closePath(); ctx2.fill();
}

function paintMarbleAndKintsugi(g, mg, rg, N, Tm, seedNum, veinCol, veinAlpha, kintsugiAlpha) {
  const rand = seeded(seedNum);
  for (let k = 0; k < 200; k++) {
    g.strokeStyle = veinCol;
    g.globalAlpha = veinAlpha * (0.4 + rand() * 0.8);
    g.lineWidth = 2 + rand() * 6;
    const x = rand() * N, y = rand() * N;
    g.beginPath(); g.moveTo(x, y);
    g.bezierCurveTo(x + (rand() - 0.5) * 340, y + (rand() - 0.5) * 340, x + (rand() - 0.5) * 340, y + (rand() - 0.5) * 340, x + (rand() - 0.5) * 420, y + (rand() - 0.5) * 420);
    g.stroke();
  }
  g.globalAlpha = 1;
  for (let k = 0; k < 14; k++) {
    const pts = []; let x = rand() * N, y = rand() * N;
    for (let s = 0; s < 7; s++) { pts.push([x, y]); x += (rand() - 0.5) * 260; y += (rand() - 0.5) * 260; }
    [g, mg, rg].forEach((ctx2, idx) => {
      ctx2.strokeStyle = idx === 0 ? Tm.gold : (idx === 1 ? '#e2e2e2' : '#383838');
      ctx2.globalAlpha = idx === 0 ? kintsugiAlpha : 0.72;
      ctx2.lineWidth = idx === 0 ? 2.4 : 2.8;
      ctx2.beginPath(); pts.forEach(([px, py], j) => (j ? ctx2.lineTo(px, py) : ctx2.moveTo(px, py))); ctx2.stroke();
      ctx2.globalAlpha = 1;
    });
  }
}

function drawCourtMidnight(g, mg, rg, N, Tm) {
  paintMarbleAndKintsugi(g, mg, rg, N, Tm, 17, 'rgba(180,205,255,1)', 0.032, 0.22);
  const rand = seeded(108);
  const layers = [
    [g, Tm.motif, Tm.courtInk, false],
    [mg, '#e6e6e6', 0.95, true],
    [rg, '#343434', 0.95, true],
  ];
  layers.forEach(([ctx2, ink, baseA, isM]) => {
    ctx2.save();
    ctx2.strokeStyle = ink; ctx2.fillStyle = ink;
    const A = isM ? 0.9 : baseA;
    // khung viền thiên văn kép
    ctx2.globalAlpha = isM ? 0.92 : 0.85; ctx2.lineWidth = 10; rr(ctx2, 26, 26, N - 52, N - 52, 36); ctx2.stroke();
    ctx2.globalAlpha = isM ? 0.75 : 0.55; ctx2.lineWidth = 3.5; rr(ctx2, 54, 54, N - 108, N - 108, 24); ctx2.stroke();

    // 4 cung astrolabe + trăng khuyết ở 4 góc
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sy]) => {
      ctx2.save();
      ctx2.translate(N / 2 + sx * N * 0.42, N / 2 + sy * N * 0.42);
      ctx2.rotate(Math.atan2(sy, sx) + Math.PI / 2);
      ctx2.globalAlpha = A * 0.78; ctx2.lineWidth = 3;
      ctx2.beginPath(); ctx2.arc(0, 0, 96, -Math.PI * 0.75, -Math.PI * 0.25); ctx2.stroke();
      ctx2.beginPath(); ctx2.arc(0, 0, 72, -Math.PI * 0.78, -Math.PI * 0.22); ctx2.stroke();
      star4(ctx2, 0, -54, 24);
      ctx2.restore();
    });

    ctx2.translate(N / 2, N / 2);
    const R = N * 0.47;
    const ring = (r, w = 3.2, a = A) => { ctx2.globalAlpha = a; ctx2.lineWidth = w; ctx2.beginPath(); ctx2.arc(0, 0, r * R, 0, Math.PI * 2); ctx2.stroke(); };

    // lõi mặt trời Đông Sơn mảnh 16 tia
    ctx2.globalAlpha = A * (isM ? 0.55 : 0.36);
    ctx2.beginPath();
    for (let k = 0; k < 32; k++) { const a = (k / 32) * Math.PI * 2, r = (k % 2 ? 0.045 : 0.165) * R; ctx2.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx2.closePath(); ctx2.fill();
    ring(0.18, 3, A * 0.75); ring(0.195, 2, A * 0.55);

    // vòng tròn hoàng đạo lệch tâm (Astrolabe Ecliptic)
    ctx2.save();
    ctx2.translate(0.05 * R, -0.04 * R);
    ctx2.globalAlpha = A * 0.62; ctx2.lineWidth = 3.2;
    ctx2.beginPath(); ctx2.arc(0, 0, 0.33 * R, 0, Math.PI * 2); ctx2.stroke();
    ctx2.beginPath(); ctx2.arc(0, 0, 0.345 * R, 0, Math.PI * 2); ctx2.stroke();
    ctx2.restore();

    // 12 cung hoàng đạo & vạch độ astrolabe
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      ctx2.globalAlpha = A * 0.52; ctx2.lineWidth = 2.2;
      ctx2.beginPath(); ctx2.moveTo(Math.cos(a) * 0.20 * R, Math.sin(a) * 0.20 * R); ctx2.lineTo(Math.cos(a) * 0.53 * R, Math.sin(a) * 0.53 * R); ctx2.stroke();
    }
    ring(0.36, 3.5); ring(0.375, 2, A * 0.65);

    // vành chim Lạc + sao tinh tú
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      ctx2.save(); ctx2.rotate(a); ctx2.translate(0.45 * R, 0); ctx2.rotate(-Math.PI / 2);
      ctx2.globalAlpha = A * 0.88; bird(ctx2, 0.10 * R); ctx2.restore();
    }
    ring(0.53, 3.5); ring(0.548, 2, A * 0.6);

    // chòm sao kết nối bởi nét vàng mảnh
    const rConst = seeded(77);
    for (let gIdx = 0; gIdx < 6; gIdx++) {
      const baseA = (gIdx / 6) * Math.PI * 2 + 0.25;
      const pts = [];
      for (let s = 0; s < 5; s++) {
        const aa = baseA + (s - 2) * 0.12 + (rConst() - 0.5) * 0.06;
        const rr2 = (0.64 + (rConst() - 0.5) * 0.08) * R;
        pts.push([Math.cos(aa) * rr2, Math.sin(aa) * rr2]);
      }
      ctx2.globalAlpha = A * 0.45; ctx2.lineWidth = 1.8;
      ctx2.beginPath(); pts.forEach(([px, py], j) => (j ? ctx2.lineTo(px, py) : ctx2.moveTo(px, py))); ctx2.stroke();
      ctx2.globalAlpha = A * 0.92;
      pts.forEach(([px, py], j) => star4(ctx2, px, py, j % 2 === 0 ? 11 : 7));
    }

    // chữ khắc thiên văn
    const txt = [...'CỜ TỶ PHÚ  •  VIỆT NAM  •  HUYỀN QUANG  •  TINH TÚ  •  '], step = (Math.PI * 2) / txt.length;
    ctx2.font = `800 ${Math.round(0.045 * R)}px ${FONT}`; ctx2.textAlign = 'center'; ctx2.textBaseline = 'middle';
    ctx2.globalAlpha = isM ? 0.95 : 0.85;
    txt.forEach((ch, k) => { ctx2.save(); ctx2.rotate(k * step - Math.PI / 2); ctx2.translate(0, -0.595 * R); ctx2.fillText(ch, 0, 0); ctx2.restore(); });
    ring(0.645, 3.2); ring(0.745, 3.5);

    // vòng chia độ 180 vạch ngoài cùng
    for (let k = 0; k < 180; k++) {
      const a = (k / 180) * Math.PI * 2;
      const len = k % 15 === 0 ? 0.055 : (k % 5 === 0 ? 0.036 : 0.02);
      ctx2.globalAlpha = A * (k % 15 === 0 ? 0.92 : 0.52); ctx2.lineWidth = k % 15 === 0 ? 3.2 : 1.8;
      ctx2.beginPath(); ctx2.moveTo(Math.cos(a) * 0.76 * R, Math.sin(a) * 0.76 * R); ctx2.lineTo(Math.cos(a) * (0.76 + len) * R, Math.sin(a) * (0.76 + len) * R); ctx2.stroke();
    }
    ring(0.83, 4.5); ring(0.848, 2.2, A * 0.7);
    ctx2.restore();
  });
  // sao nhỏ rải ngẫu nhiên trên diffuse
  g.save(); g.translate(N / 2, N / 2); g.fillStyle = '#fff5d4';
  for (let k = 0; k < 90; k++) {
    const a = rand() * Math.PI * 2, d = (0.18 + rand() * 0.78) * N * 0.48;
    g.globalAlpha = 0.25 + rand() * 0.55;
    g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, 1.5 + rand() * 2.5, 0, 7); g.fill();
  }
  g.restore();
}

function drawSakuraFlower(ctx2, x, y, r, rot, petalCol, coreCol, isMap = true) {
  ctx2.save();
  ctx2.translate(x, y);
  ctx2.rotate(rot);
  for (let p = 0; p < 5; p++) {
    ctx2.save();
    ctx2.rotate((p / 5) * Math.PI * 2);
    ctx2.fillStyle = petalCol;
    ctx2.beginPath();
    ctx2.moveTo(0, -r * 0.12);
    ctx2.bezierCurveTo(-r * 0.52, -r * 0.35, -r * 0.45, -r * 0.95, -r * 0.14, -r * 0.98);
    ctx2.lineTo(0, -r * 0.80); // khía chữ V cánh hoa anh đào
    ctx2.lineTo(r * 0.14, -r * 0.98);
    ctx2.bezierCurveTo(r * 0.45, -r * 0.95, r * 0.52, -r * 0.35, 0, -r * 0.12);
    ctx2.closePath();
    ctx2.fill();
    if (isMap) {
      ctx2.strokeStyle = 'rgba(168, 56, 102, 0.28)';
      ctx2.lineWidth = 1.6;
      ctx2.stroke();
    }
    ctx2.restore();
  }
  ctx2.fillStyle = coreCol;
  ctx2.beginPath(); ctx2.arc(0, 0, r * 0.16, 0, Math.PI * 2); ctx2.fill();
  ctx2.restore();
}

function drawCourtSakura(g, mg, rg, N, Tm) {
  // nền ngọc trai hồng đào có gợn sóng ánh trăng
  g.save();
  const cx = N / 2, cy = N / 2;
  for (let r = 160; r <= 940; r += 95) {
    g.strokeStyle = 'rgba(255, 250, 253, 0.36)';
    g.lineWidth = 3.2;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(150, 58, 98, 0.12)';
    g.lineWidth = 2.0;
    g.beginPath(); g.arc(cx, cy, r + 6, 0, Math.PI * 2); g.stroke();
  }
  g.restore();

  // đường kintsugi vàng hồng thanh thoát
  paintMarbleAndKintsugi(g, mg, rg, N, Tm, 51, 'rgba(255,250,253,1)', 0.14, 0.46);

  // khung viền vàng hồng + 4 góc hoa anh đào
  [
    [g, Tm.gold, 0.88, false],
    [mg, '#e8e8e8', 0.92, true],
    [rg, '#343434', 0.92, true],
  ].forEach(([ctx2, colr, a, isM]) => {
    ctx2.save();
    ctx2.strokeStyle = colr; ctx2.fillStyle = colr;
    ctx2.globalAlpha = a; ctx2.lineWidth = 10; rr(ctx2, 26, 26, N - 52, N - 52, 36); ctx2.stroke();
    ctx2.globalAlpha = a * 0.65; ctx2.lineWidth = 3; rr(ctx2, 54, 54, N - 108, N - 108, 24); ctx2.stroke();
    // vòng trăng tròn nhẹ ở tâm cho xúc xắc
    ctx2.translate(cx, cy);
    ctx2.globalAlpha = isM ? 0.82 : 0.60; ctx2.lineWidth = 3.5;
    ctx2.beginPath(); ctx2.arc(0, 0, N * 0.15, 0, Math.PI * 2); ctx2.stroke();
    ctx2.globalAlpha = isM ? 0.65 : 0.42; ctx2.lineWidth = 2.0;
    ctx2.beginPath(); ctx2.arc(0, 0, N * 0.17, 0, Math.PI * 2); ctx2.stroke();
    ctx2.globalAlpha = isM ? 0.72 : 0.48; ctx2.lineWidth = 2.4;
    ctx2.beginPath(); ctx2.arc(0, 0, N * 0.36, 0, Math.PI * 2); ctx2.stroke();
    ctx2.restore();
  });

  // cành anh đào uốn lượn từ góc dưới-trái và trên-phải
  const drawBranch = (pts, w0) => {
    g.save();
    g.strokeStyle = '#4a1f36';
    g.lineCap = 'round';
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      g.lineWidth = w0 * (1 - i / pts.length * 0.78);
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
    g.restore();
  };
  drawBranch([[80, 1860], [320, 1620], [640, 1460], [920, 1260], [1180, 1140]], 38);
  drawBranch([[480, 1520], [560, 1280], [720, 1120]], 20);
  drawBranch([[780, 1340], [960, 1480], [1160, 1500]], 16);
  drawBranch([[1960, 220], [1680, 440], [1380, 600], [1140, 780], [920, 860]], 36);
  drawBranch([[1540, 500], [1420, 780], [1260, 920]], 18);
  drawBranch([[1260, 680], [1040, 560], [880, 520]], 15);

  // cụm hoa anh đào nở rộ + cánh hoa rơi nhẹ
  const blossoms = [
    [320, 1600, 62], [440, 1480, 52], [580, 1300, 56], [720, 1140, 48], [880, 1280, 58],
    [1040, 1180, 44], [1160, 1130, 38], [960, 1470, 46], [1150, 1490, 38],
    [1680, 440, 60], [1540, 520, 52], [1420, 760, 54], [1260, 910, 46], [1140, 780, 56],
    [940, 850, 42], [1040, 570, 48], [880, 520, 40],
  ];
  const rand = seeded(211);
  blossoms.forEach(([bx, by, br], idx) => {
    const pCol = idx % 3 === 0 ? '#fff5f9' : (idx % 3 === 1 ? '#ffc4dc' : '#ff9cc3');
    drawSakuraFlower(g, bx, by, br, rand() * 6.28, pCol, Tm.gold, true);
    drawSakuraFlower(mg, bx, by, br * 0.18, 0, '#e8e8e8', '#e8e8e8', false);
    drawSakuraFlower(rg, bx, by, br * 0.18, 0, '#363636', '#363636', false);
  });

  // 4 góc hoa anh đào chạm khắc + chữ vòng trung tâm
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sy]) => {
    const fx = cx + sx * N * 0.41, fy = cy + sy * N * 0.41;
    drawSakuraFlower(g, fx, fy, 74, Math.atan2(sy, sx), '#fff3f8', Tm.gold, true);
    drawSakuraFlower(mg, fx, fy, 74, Math.atan2(sy, sx), '#d8d8d8', '#e8e8e8', false);
    drawSakuraFlower(rg, fx, fy, 74, Math.atan2(sy, sx), '#3c3c3c', '#363636', false);
  });

  // cánh hoa rơi bay ngang mặt sân
  for (let k = 0; k < 72; k++) {
    const px = 140 + rand() * (N - 280), py = 140 + rand() * (N - 280);
    if (Math.hypot(px - cx, py - cy) < N * 0.14) continue;
    g.save(); g.translate(px, py); g.rotate(rand() * 6.28);
    g.fillStyle = rand() < 0.5 ? 'rgba(255,244,249,0.88)' : 'rgba(255,168,205,0.84)';
    g.beginPath(); g.ellipse(0, 0, 14 + rand() * 10, 7 + rand() * 5, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  // chữ khắc mận đậm rõ nét trên nền Bạch Anh Đào
  [
    [g, '#4e0e2e', 0.92, true],
    [mg, '#e2e2e2', 0.90, false],
    [rg, '#383838', 0.90, false],
  ].forEach(([ctx2, cCol, a, withHalo]) => {
    ctx2.save(); ctx2.translate(cx, cy);
    ctx2.fillStyle = cCol; ctx2.globalAlpha = a;
    const txt = [...'CỜ TỶ PHÚ  •  BẠCH ANH ĐÀO  •  VIỆT NAM  •  '], step = (Math.PI * 2) / txt.length;
    ctx2.font = `900 42px ${FONT}`; ctx2.textAlign = 'center'; ctx2.textBaseline = 'middle';
    ctx2.lineJoin = 'round';
    txt.forEach((ch, k) => {
      ctx2.save(); ctx2.rotate(k * step - Math.PI / 2); ctx2.translate(0, -N * 0.255);
      if (withHalo) {
        ctx2.strokeStyle = 'rgba(255, 250, 252, 0.90)';
        ctx2.lineWidth = 6;
        ctx2.strokeText(ch, 0, 0);
      }
      ctx2.fillText(ch, 0, 0);
      ctx2.restore();
    });
    ctx2.restore();
  });
}

function drawCloudScroll(ctx2, x, y, sc, rot) {
  ctx2.save(); ctx2.translate(x, y); ctx2.rotate(rot); ctx2.scale(sc, sc);
  ctx2.beginPath();
  ctx2.moveTo(-70, 18);
  ctx2.bezierCurveTo(-90, -10, -45, -35, -20, -14);
  ctx2.bezierCurveTo(-15, -48, 35, -48, 42, -12);
  ctx2.bezierCurveTo(75, -22, 95, 12, 62, 26);
  ctx2.bezierCurveTo(30, 32, -35, 34, -70, 18);
  ctx2.closePath();
  ctx2.fill();
  ctx2.restore();
}

function drawCourtWood(g, mg, rg, N, Tm) {
  // bụi vàng kim sa rắc nhẹ trên nền sơn mài đỏ gụ
  const rand = seeded(88);
  g.save();
  for (let k = 0; k < 650; k++) {
    g.fillStyle = Tm.gold;
    g.globalAlpha = 0.03 + rand() * 0.09;
    g.beginPath(); g.arc(rand() * N, rand() * N, 1 + rand() * 2.6, 0, 7); g.fill();
  }
  g.restore();

  const cx = N / 2, cy = N / 2, R = N * 0.47;

  // các mảng son đỏ thắm (Vermilion Lacquer) trước khi thếp vàng
  g.save();
  g.translate(cx, cy);
  g.fillStyle = '#a81f16'; g.globalAlpha = 0.72;
  for (let k = 0; k < 8; k++) {
    g.save(); g.rotate((k / 8) * Math.PI * 2);
    g.beginPath(); g.moveTo(0, -0.10 * R); g.bezierCurveTo(-0.07 * R, -0.17 * R, -0.05 * R, -0.25 * R, 0, -0.28 * R);
    g.bezierCurveTo(0.05 * R, -0.25 * R, 0.07 * R, -0.17 * R, 0, -0.10 * R); g.fill();
    g.restore();
  }
  g.restore();

  [
    [g, Tm.gold, Tm.courtInk, false],
    [mg, '#ededed', 0.96, true],
    [rg, '#2e2e2e', 0.96, true],
  ].forEach(([ctx2, ink, baseA, isM]) => {
    ctx2.save();
    ctx2.strokeStyle = ink; ctx2.fillStyle = ink;
    const A = isM ? 0.94 : baseA;

    // 1) Khung viền hồi văn chữ Công (Key-Fret) cổ điển 2 đường vàng
    ctx2.globalAlpha = A; ctx2.lineWidth = 10; rr(ctx2, 24, 24, N - 48, N - 48, 22); ctx2.stroke();
    ctx2.globalAlpha = A * 0.75; ctx2.lineWidth = 3.5; rr(ctx2, 74, 74, N - 148, N - 148, 16); ctx2.stroke();
    ctx2.lineWidth = 3.2;
    const step = 64;
    for (let p = 96; p < N - 128; p += step) {
      // top & bottom fretwork
      [38, N - 62].forEach((yy) => {
        ctx2.beginPath();
        ctx2.moveTo(p, yy + 22); ctx2.lineTo(p, yy); ctx2.lineTo(p + 44, yy);
        ctx2.lineTo(p + 44, yy + 16); ctx2.lineTo(p + 20, yy + 16); ctx2.lineTo(p + 20, yy + 8);
        ctx2.stroke();
      });
      // left & right fretwork
      [38, N - 62].forEach((xx) => {
        ctx2.beginPath();
        ctx2.moveTo(xx + 22, p); ctx2.lineTo(xx, p); ctx2.lineTo(xx, p + 44);
        ctx2.lineTo(xx + 16, p + 44); ctx2.lineTo(xx + 16, p + 20); ctx2.lineTo(xx + 8, p + 20);
        ctx2.stroke();
      });
    }

    // 2) Mây cuộn Hoàng Gia ở 4 góc
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sy]) => {
      ctx2.globalAlpha = isM ? 0.85 : 0.78;
      drawCloudScroll(ctx2, cx + sx * N * 0.37, cy + sy * N * 0.37, 1.55, Math.atan2(sy, sx) + Math.PI * 0.75);
      ctx2.globalAlpha = isM ? 0.65 : 0.55;
      drawCloudScroll(ctx2, cx + sx * N * 0.31, cy + sy * N * 0.40, 1.05, Math.atan2(sy, sx) + Math.PI * 0.5);
    });

    // 3) Đài Sen Bát Giác ở tâm
    ctx2.translate(cx, cy);
    ctx2.globalAlpha = A; ctx2.lineWidth = 5;
    ctx2.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8, rr2 = 0.295 * R;
      const px = Math.cos(a) * rr2, py = Math.sin(a) * rr2;
      if (k === 0) ctx2.moveTo(px, py); else ctx2.lineTo(px, py);
    }
    ctx2.closePath(); ctx2.stroke();

    for (let k = 0; k < 8; k++) {
      ctx2.save(); ctx2.rotate((k / 8) * Math.PI * 2);
      ctx2.globalAlpha = A * 0.85; ctx2.lineWidth = 3.6;
      ctx2.beginPath(); ctx2.moveTo(0, -0.09 * R); ctx2.bezierCurveTo(-0.08 * R, -0.17 * R, -0.06 * R, -0.26 * R, 0, -0.285 * R);
      ctx2.bezierCurveTo(0.06 * R, -0.26 * R, 0.08 * R, -0.17 * R, 0, -0.09 * R); ctx2.stroke();
      ctx2.restore();
    }
    // mặt trời 12 tia bên trong đài sen
    ctx2.globalAlpha = A * 0.55;
    ctx2.beginPath();
    for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2, r = (k % 2 ? 0.035 : 0.115) * R; ctx2.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx2.closePath(); ctx2.fill();

    // 4) Song Hạc / Chim Lạc tung cánh đối xứng quanh đài sen
    for (let k = 0; k < 2; k++) {
      ctx2.save(); ctx2.rotate(k * Math.PI + 0.35);
      ctx2.translate(0.45 * R, 0); ctx2.rotate(-Math.PI / 2);
      ctx2.globalAlpha = A * 0.96;
      bird(ctx2, 0.23 * R);
      ctx2.restore();
      // 2 chim nhỏ hộ tống + dải mây
      ctx2.save(); ctx2.rotate(k * Math.PI + 0.35 + Math.PI * 0.5);
      ctx2.globalAlpha = A * 0.72;
      drawCloudScroll(ctx2, 0.45 * R, 0, 0.85, Math.PI / 2);
      ctx2.restore();
    }

    // 5) Vành chữ Hoàng Kim Sơn Mài
    ctx2.globalAlpha = A; ctx2.lineWidth = 4;
    ctx2.beginPath(); ctx2.arc(0, 0, 0.57 * R, 0, Math.PI * 2); ctx2.stroke();
    ctx2.beginPath(); ctx2.arc(0, 0, 0.67 * R, 0, Math.PI * 2); ctx2.stroke();
    const txt = [...'CỜ TỶ PHÚ  •  VIỆT NAM  •  HOÀNG KIM  •  SƠN MÀI  •  '], tStep = (Math.PI * 2) / txt.length;
    ctx2.font = `800 ${Math.round(0.046 * R)}px ${FONT}`; ctx2.textAlign = 'center'; ctx2.textBaseline = 'middle';
    txt.forEach((ch, k) => { ctx2.save(); ctx2.rotate(k * tStep - Math.PI / 2); ctx2.translate(0, -0.62 * R); ctx2.fillText(ch, 0, 0); ctx2.restore(); });

    // 6) Răng cưa Đông Sơn vòng ngoài
    for (let k = 0; k < 64; k++) {
      const a0 = (k / 64) * Math.PI * 2, a1 = ((k + 1) / 64) * Math.PI * 2;
      ctx2.globalAlpha = A * (k % 2 ? 0.5 : 0.88);
      ctx2.beginPath(); ctx2.moveTo(Math.cos(a0) * 0.69 * R, Math.sin(a0) * 0.69 * R);
      ctx2.lineTo(Math.cos((a0 + a1) / 2) * 0.74 * R, Math.sin((a0 + a1) / 2) * 0.74 * R);
      ctx2.lineTo(Math.cos(a1) * 0.69 * R, Math.sin(a1) * 0.69 * R); ctx2.fill();
    }
    ctx2.globalAlpha = A; ctx2.lineWidth = 4;
    ctx2.beginPath(); ctx2.arc(0, 0, 0.76 * R, 0, Math.PI * 2); ctx2.stroke();
    ctx2.restore();
  });
}

function drawCourtOcean(g, mg, rg, N, Tm) {
  const cx = N / 2, cy = N / 2, R = N * 0.47;

  // 1) Họa tiết Sóng Nước (Seigaiha) phủ nhẹ mặt hồ ngọc bích
  g.save();
  const waveW = 140, waveH = 70;
  for (let row = 0; row * waveH < N + waveH; row++) {
    for (let colI = -1; colI * waveW < N + waveW; colI++) {
      const wx = colI * waveW + (row % 2 ? waveW / 2 : 0), wy = row * waveH;
      const dist = Math.hypot(wx - cx, wy - cy);
      if (dist < 0.34 * R || dist > 0.94 * R) continue;
      for (let rr2 = 22; rr2 <= 66; rr2 += 14) {
        g.strokeStyle = rr2 === 66 ? Tm.gold : '#8bf0e6';
        g.globalAlpha = rr2 === 66 ? 0.16 : 0.14;
        g.lineWidth = 2.0;
        g.beginPath(); g.arc(wx, wy, rr2, Math.PI, Math.PI * 2); g.stroke();
      }
    }
  }
  g.restore();

  [
    [g, Tm.gold, '#8bf0e6', Tm.courtInk, false],
    [mg, '#ececec', '#9e9e9e', 0.95, true],
    [rg, '#2f2f2f', '#4f4f4f', 0.95, true],
  ].forEach(([ctx2, goldC, aquaC, baseA, isM]) => {
    ctx2.save();
    const A = isM ? 0.92 : baseA;
    ctx2.strokeStyle = goldC; ctx2.fillStyle = goldC;
    ctx2.globalAlpha = A; ctx2.lineWidth = 10; rr(ctx2, 26, 26, N - 52, N - 52, 36); ctx2.stroke();
    ctx2.strokeStyle = aquaC; ctx2.globalAlpha = A * 0.7; ctx2.lineWidth = 3.5; rr(ctx2, 54, 54, N - 108, N - 108, 24); ctx2.stroke();

    // 2) Đỉnh đá vôi Hạ Long + sóng cuộn ở 4 góc
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sy]) => {
      ctx2.save();
      ctx2.translate(cx + sx * N * 0.40, cy + sy * N * 0.40);
      ctx2.rotate(Math.atan2(sy, sx) + Math.PI / 2);
      ctx2.fillStyle = aquaC; ctx2.globalAlpha = A * 0.55;
      ctx2.beginPath();
      ctx2.moveTo(-110, 40); ctx2.lineTo(-75, -35); ctx2.lineTo(-42, 10); ctx2.lineTo(0, -88);
      ctx2.lineTo(38, 6); ctx2.lineTo(74, -46); ctx2.lineTo(110, 40); ctx2.closePath(); ctx2.fill();
      ctx2.strokeStyle = goldC; ctx2.lineWidth = 3; ctx2.globalAlpha = A * 0.85;
      for (let w = 0; w < 3; w++) {
        ctx2.beginPath(); ctx2.arc(0, 58 + w * 18, 95 - w * 18, Math.PI * 1.15, Math.PI * 1.85); ctx2.stroke();
      }
      ctx2.restore();
    });

    // 3) Vòng ngọc trai đồng tâm & vạch la bàn hàng hải
    ctx2.translate(cx, cy);
    const ring = (r, w = 3.5, c = goldC, a = A) => {
      ctx2.strokeStyle = c; ctx2.globalAlpha = a; ctx2.lineWidth = w;
      ctx2.beginPath(); ctx2.arc(0, 0, r * R, 0, Math.PI * 2); ctx2.stroke();
    };
    ring(0.36, 4.5, goldC); ring(0.38, 2.2, aquaC, A * 0.75);
    ring(0.55, 3.8, goldC); ring(0.68, 4.0, aquaC, A * 0.8);
    ring(0.76, 5.0, goldC); ring(0.78, 2.2, aquaC, A * 0.7);

    // chuỗi ngọc trai quanh vòng 0.51
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      ctx2.fillStyle = k % 3 === 0 ? goldC : aquaC;
      ctx2.globalAlpha = A * 0.85;
      ctx2.beginPath(); ctx2.arc(Math.cos(a) * 0.51 * R, Math.sin(a) * 0.51 * R, k % 3 === 0 ? 10 : 6, 0, 7); ctx2.fill();
    }

    // chữ khắc hàng hải
    const txt = [...'CỜ TỶ PHÚ  •  HẢI VỰC TINH LAM  •  VỊNH HẠ LONG  •  '], step = (Math.PI * 2) / txt.length;
    ctx2.font = `800 ${Math.round(0.045 * R)}px ${FONT}`; ctx2.textAlign = 'center'; ctx2.textBaseline = 'middle';
    ctx2.fillStyle = goldC; ctx2.globalAlpha = A;
    txt.forEach((ch, k) => { ctx2.save(); ctx2.rotate(k * step - Math.PI / 2); ctx2.translate(0, -0.615 * R); ctx2.fillText(ch, 0, 0); ctx2.restore(); });

    // vạch chia la bàn 144 độ
    for (let k = 0; k < 144; k++) {
      const a = (k / 144) * Math.PI * 2, len = k % 9 === 0 ? 0.048 : 0.022;
      ctx2.strokeStyle = k % 9 === 0 ? goldC : aquaC;
      ctx2.globalAlpha = A * (k % 9 === 0 ? 0.9 : 0.5); ctx2.lineWidth = k % 9 === 0 ? 3.2 : 1.8;
      ctx2.beginPath(); ctx2.moveTo(Math.cos(a) * 0.70 * R, Math.sin(a) * 0.70 * R); ctx2.lineTo(Math.cos(a) * (0.70 + len) * R, Math.sin(a) * (0.70 + len) * R); ctx2.stroke();
    }

    // 4) La Bàn Hàng Hải Đồng Thau 16 Cánh (16-Point Maritime Compass Rose)
    const drawCompassTier = (pts, rTip, rBase, wCol1, wCol2) => {
      for (let k = 0; k < pts; k++) {
        ctx2.save(); ctx2.rotate((k / pts) * Math.PI * 2);
        ctx2.globalAlpha = A;
        ctx2.fillStyle = wCol1;
        ctx2.beginPath(); ctx2.moveTo(0, 0); ctx2.lineTo(-rBase, -rBase * 1.4); ctx2.lineTo(0, -rTip); ctx2.closePath(); ctx2.fill();
        ctx2.fillStyle = wCol2;
        ctx2.beginPath(); ctx2.moveTo(0, 0); ctx2.lineTo(rBase, -rBase * 1.4); ctx2.lineTo(0, -rTip); ctx2.closePath(); ctx2.fill();
        ctx2.restore();
      }
    };
    drawCompassTier(8, 0.25 * R, 0.032 * R, aquaC, isM ? '#666666' : '#104959');
    ctx2.save(); ctx2.rotate(Math.PI / 8);
    drawCompassTier(8, 0.19 * R, 0.024 * R, goldC, isM ? '#787878' : '#735822');
    ctx2.restore();
    drawCompassTier(4, 0.34 * R, 0.044 * R, goldC, isM ? '#8c8c8c' : '#806224');

    // tâm ngọc bích la bàn
    ctx2.fillStyle = aquaC; ctx2.globalAlpha = A;
    ctx2.beginPath(); ctx2.arc(0, 0, 0.045 * R, 0, Math.PI * 2); ctx2.fill();
    ctx2.strokeStyle = goldC; ctx2.lineWidth = 4; ctx2.stroke();
    ctx2.restore();
  });
}

function drawCourtCosmos(g, mg, rg, N, Tm) {
  const cx = N / 2, cy = N / 2, R = N * 0.47;
  const rand = seeded(509);

  // 1) Mây tinh vân indigo-violet & starlight-cyan trầm lắng quanh viền ngoài (giữ vùng giữa tối êm để nổi xúc xắc)
  g.save();
  const nebulae = [
    [cx - N * 0.28, cy - N * 0.24, N * 0.36, 'rgba(92, 58, 196, 0.20)'],
    [cx + N * 0.26, cy + N * 0.22, N * 0.34, 'rgba(42, 134, 198, 0.16)'],
    [cx + N * 0.24, cy - N * 0.26, N * 0.28, 'rgba(130, 74, 212, 0.14)'],
    [cx - N * 0.22, cy + N * 0.28, N * 0.30, 'rgba(54, 168, 214, 0.14)'],
  ];
  nebulae.forEach(([nx, ny, nr, c0]) => {
    const ng = g.createRadialGradient(nx, ny, 10, nx, ny, nr);
    ng.addColorStop(0, c0);
    ng.addColorStop(1, 'rgba(8, 10, 28, 0)');
    g.fillStyle = ng; g.fillRect(0, 0, N, N);
  });
  paintMarbleAndKintsugi(g, mg, rg, N, Tm, 313, 'rgba(130,218,255,1)', 0.036, 0.28);
  g.restore();

  // 2) Hệ vòng quỹ đạo tinh không, chòm sao & chữ khắc vàng 24K + starlight cyan
  [
    [g, Tm.gold || '#f0c966', '#76f2ff', Tm.courtInk || 0.72, false],
    [mg, '#e8e8e8', '#b8b8b8', 0.94, true],
    [rg, '#363636', '#4c4c4c', 0.94, true],
  ].forEach(([ctx2, goldC, cyanC, baseA, isM]) => {
    ctx2.save();
    const A = isM ? 0.92 : baseA;
    ctx2.strokeStyle = goldC; ctx2.fillStyle = goldC;
    ctx2.globalAlpha = A; ctx2.lineWidth = 10; rr(ctx2, 26, 26, N - 52, N - 52, 36); ctx2.stroke();
    ctx2.strokeStyle = cyanC; ctx2.globalAlpha = A * 0.72; ctx2.lineWidth = 3.2; rr(ctx2, 52, 52, N - 104, N - 104, 24); ctx2.stroke();

    // 4 góc hoa văn thiên cầu & sao kim cương 4 cánh
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sy]) => {
      ctx2.save();
      ctx2.translate(cx + sx * N * 0.415, cy + sy * N * 0.415);
      ctx2.rotate(Math.atan2(sy, sx) + Math.PI / 2);
      ctx2.strokeStyle = cyanC; ctx2.globalAlpha = A * 0.74; ctx2.lineWidth = 3;
      ctx2.beginPath(); ctx2.arc(0, 0, 104, -Math.PI * 0.78, -Math.PI * 0.22); ctx2.stroke();
      ctx2.strokeStyle = goldC; ctx2.globalAlpha = A * 0.85; ctx2.lineWidth = 2.4;
      ctx2.beginPath(); ctx2.arc(0, 0, 76, -Math.PI * 0.80, -Math.PI * 0.20); ctx2.stroke();
      ctx2.fillStyle = goldC; star4(ctx2, 0, -56, 26);
      ctx2.fillStyle = cyanC; star4(ctx2, -46, -24, 12); star4(ctx2, 46, -24, 12);
      ctx2.restore();
    });

    ctx2.translate(cx, cy);
    const ring = (r, w = 3.2, c = goldC, a = A) => {
      ctx2.strokeStyle = c; ctx2.globalAlpha = a; ctx2.lineWidth = w;
      ctx2.beginPath(); ctx2.arc(0, 0, r * R, 0, Math.PI * 2); ctx2.stroke();
    };

    // tâm đĩa tối trầm cho xúc xắc + vòng vàng mảnh
    ring(0.24, 3.2, goldC, A * 0.85);
    ring(0.26, 1.8, cyanC, A * 0.65);
    ring(0.41, 3.6, goldC, A * 0.88);
    ring(0.55, 3.4, cyanC, A * 0.75);
    ring(0.67, 4.0, goldC, A * 0.90);
    ring(0.79, 4.4, goldC, A * 0.92);
    ring(0.815, 2.2, cyanC, A * 0.72);

    // 2 quỹ đạo hành tinh elip giao nhau
    ctx2.strokeStyle = cyanC; ctx2.globalAlpha = A * 0.48; ctx2.lineWidth = 2.6;
    ctx2.beginPath(); ctx2.ellipse(0, 0, 0.74 * R, 0.46 * R, 0.45, 0, Math.PI * 2); ctx2.stroke();
    ctx2.strokeStyle = goldC; ctx2.globalAlpha = A * 0.44;
    ctx2.beginPath(); ctx2.ellipse(0, 0, 0.74 * R, 0.46 * R, -0.45, 0, Math.PI * 2); ctx2.stroke();

    // 12 đường kinh tuyến hoàng đạo
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      ctx2.strokeStyle = k % 3 === 0 ? goldC : cyanC;
      ctx2.globalAlpha = A * (k % 3 === 0 ? 0.62 : 0.34);
      ctx2.lineWidth = k % 3 === 0 ? 2.4 : 1.5;
      ctx2.beginPath();
      ctx2.moveTo(Math.cos(a) * 0.26 * R, Math.sin(a) * 0.26 * R);
      ctx2.lineTo(Math.cos(a) * 0.79 * R, Math.sin(a) * 0.79 * R);
      ctx2.stroke();
    }

    // 8 chòm sao tinh không quanh vành 0.68..0.77
    const rc2 = seeded(229);
    for (let gIdx = 0; gIdx < 8; gIdx++) {
      const baseA = (gIdx / 8) * Math.PI * 2 + 0.18;
      const pts = [];
      for (let s = 0; s < 4; s++) {
        const aa = baseA + (s - 1.5) * 0.10 + (rc2() - 0.5) * 0.04;
        const rr2 = (0.71 + (rc2() - 0.5) * 0.09) * R;
        pts.push([Math.cos(aa) * rr2, Math.sin(aa) * rr2]);
      }
      ctx2.strokeStyle = cyanC; ctx2.globalAlpha = A * 0.55; ctx2.lineWidth = 1.8;
      ctx2.beginPath(); pts.forEach(([px, py], j) => (j ? ctx2.lineTo(px, py) : ctx2.moveTo(px, py))); ctx2.stroke();
      pts.forEach(([px, py], j) => {
        ctx2.fillStyle = j % 2 === 0 ? goldC : cyanC;
        ctx2.globalAlpha = A * 0.94;
        star4(ctx2, px, py, j % 2 === 0 ? 12 : 8);
      });
    }

    // vòng chia độ 180 vạch thiên văn
    for (let k = 0; k < 180; k++) {
      const a = (k / 180) * Math.PI * 2;
      const len = k % 15 === 0 ? 0.052 : (k % 5 === 0 ? 0.032 : 0.018);
      ctx2.strokeStyle = k % 15 === 0 ? goldC : cyanC;
      ctx2.globalAlpha = A * (k % 15 === 0 ? 0.92 : 0.46);
      ctx2.lineWidth = k % 15 === 0 ? 3.0 : 1.6;
      ctx2.beginPath();
      ctx2.moveTo(Math.cos(a) * 0.815 * R, Math.sin(a) * 0.815 * R);
      ctx2.lineTo(Math.cos(a) * (0.815 + len) * R, Math.sin(a) * (0.815 + len) * R);
      ctx2.stroke();
    }

    // chữ khắc Tinh Không Vũ Trụ
    const txt = [...'CỜ TỶ PHÚ  •  VIỆT NAM  •  TINH KHÔNG VŨ TRỤ  •  '], step = (Math.PI * 2) / txt.length;
    ctx2.font = `800 ${Math.round(0.044 * R)}px ${FONT}`; ctx2.textAlign = 'center'; ctx2.textBaseline = 'middle';
    ctx2.fillStyle = goldC; ctx2.globalAlpha = isM ? 0.95 : 0.88;
    txt.forEach((ch, k) => { ctx2.save(); ctx2.rotate(k * step - Math.PI / 2); ctx2.translate(0, -0.61 * R); ctx2.fillText(ch, 0, 0); ctx2.restore(); });
    ctx2.restore();
  });

  // 3) Bụi sao tinh tế trên diffuse
  g.save(); g.translate(cx, cy);
  for (let k = 0; k < 140; k++) {
    const a = rand() * Math.PI * 2, d = (0.06 + rand() * 0.90) * N * 0.48;
    g.fillStyle = k % 3 === 0 ? '#9cf8ff' : (k % 5 === 0 ? '#d8b4ff' : '#fff5d8');
    g.globalAlpha = 0.22 + rand() * 0.56;
    g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, 1.2 + rand() * 2.4, 0, 7); g.fill();
  }
  g.restore();
}

function courtMaps(Tm = T) {
  const N = 2048, [c, g] = canvas(N, N), [mc, mg] = canvas(N, N), [rc, rg] = canvas(N, N);
  const gr = g.createRadialGradient(N / 2, N / 2, N * 0.04, N / 2, N / 2, N * 0.72);
  gr.addColorStop(0, Tm.court[0]); gr.addColorStop(1, Tm.court[1]);
  g.fillStyle = gr; g.fillRect(0, 0, N, N);
  mg.fillStyle = '#181818'; mg.fillRect(0, 0, N, N);
  rg.fillStyle = '#b4b4b4'; rg.fillRect(0, 0, N, N);

  const key = Tm.id || 'midnight';
  if (key === 'sakura') drawCourtSakura(g, mg, rg, N, Tm);
  else if (key === 'wood') drawCourtWood(g, mg, rg, N, Tm);
  else if (key === 'ocean') drawCourtOcean(g, mg, rg, N, Tm);
  else if (key === 'cosmos') drawCourtCosmos(g, mg, rg, N, Tm);
  else drawCourtMidnight(g, mg, rg, N, Tm);

  return [crispTex(c), crispTex(mc, { srgb: false }), crispTex(rc, { srgb: false })];
}

const courtImgCache = new Map();
let courtGen = 0;
let _courtPbrScratch = null;
const IS_LE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

function getCourtPbrScratch(sz) {
  if (!_courtPbrScratch) {
    const c = document.createElement('canvas');
    c.width = sz; c.height = sz;
    _courtPbrScratch = [c, c.getContext('2d', { willReadFrequently: true })];
  } else if (_courtPbrScratch[0].width !== sz || _courtPbrScratch[0].height !== sz) {
    _courtPbrScratch[0].width = sz; _courtPbrScratch[0].height = sz;
  }
  return _courtPbrScratch;
}

function courtArtMaps(im, Tm) {
  const t0 = performance.now();
  const N = 1536, P = 512;
  const [c, g] = canvas(N, N);
  g.drawImage(im, 0, 0, N, N);

  // Rút bản đồ kim loại & độ nhám PBR ở 512x512 (9x nhanh hơn 1536x1536, ~1.5ms thay vì ~150ms, mịn mượt không nhiễu lóe)
  const [, sg] = getCourtPbrScratch(P);
  sg.drawImage(im, 0, 0, P, P);
  const src = sg.getImageData(0, 0, P, P).data;
  const [mc, mg] = canvas(P, P);
  const [rc, rg] = canvas(P, P);
  const mImg = mg.createImageData(P, P), rImg = rg.createImageData(P, P);
  const isLight = !!Tm.isLight;
  const pixCount = P * P;
  if (IS_LE && (src.byteOffset & 3) === 0) {
    const src32 = new Uint32Array(src.buffer, src.byteOffset, pixCount);
    const md32 = new Uint32Array(mImg.data.buffer);
    const rd32 = new Uint32Array(rImg.data.buffer);
    const inv255 = 1 / 255;
    for (let i = 0; i < pixCount; i++) {
      const px = src32[i];
      const r = px & 255, gr = (px >>> 8) & 255, b = (px >>> 16) & 255;
      const lum = (0.299 * r + 0.587 * gr + 0.114 * b) * inv255;
      const warm = r > b ? (r - b) * inv255 : 0;
      let goldScore = isLight ? (warm * 2.2 + (1.0 - lum) * 0.45) : (lum * 1.15 + warm * 0.9 - 0.28);
      if (goldScore < 0) goldScore = 0; else if (goldScore > 1) goldScore = 1;
      const met = (24 + goldScore * 204 + 0.5) | 0;
      const rou = (192 - goldScore * 96 + 0.5) | 0;
      md32[i] = (met | (met << 8) | (met << 16) | 0xff000000) >>> 0;
      rd32[i] = (rou | (rou << 8) | (rou << 16) | 0xff000000) >>> 0;
    }
  } else {
    const md = mImg.data, rd = rImg.data;
    for (let i = 0; i < src.length; i += 4) {
      const r = src[i], gr = src[i + 1], b = src[i + 2];
      const lum = (0.299 * r + 0.587 * gr + 0.114 * b) / 255;
      const warm = r > b ? (r - b) / 255 : 0;
      let goldScore = isLight ? (warm * 2.2 + (1.0 - lum) * 0.45) : (lum * 1.15 + warm * 0.9 - 0.28);
      if (goldScore < 0) goldScore = 0; else if (goldScore > 1) goldScore = 1;
      const met = (24 + goldScore * 204 + 0.5) | 0;
      const rou = (192 - goldScore * 96 + 0.5) | 0;
      md[i] = md[i + 1] = md[i + 2] = met; md[i + 3] = 255;
      rd[i] = rd[i + 1] = rd[i + 2] = rou; rd[i + 3] = 255;
    }
  }
  mg.putImageData(mImg, 0, 0);
  rg.putImageData(rImg, 0, 0);

  // Khắc vòng chữ vàng tinh xảo đồng bộ tên sân + viền vát kim loại sắc nét quanh mép
  const cx = N / 2, cy = N / 2, R = N * 0.465;
  const key = Tm.id || 'midnight';
  const titleMap = {
    midnight: 'CỜ TỶ PHÚ  •  VIỆT NAM  •  DẠ KHÚC HUYỀN QUANG  •  ',
    sakura: 'CỜ TỶ PHÚ  •  VIỆT NAM  •  BẠCH ANH ĐÀO  •  ',
    wood: 'CỜ TỶ PHÚ  •  VIỆT NAM  •  HOÀNG KIM SƠN MÀI  •  ',
    ocean: 'CỜ TỶ PHÚ  •  VIỆT NAM  •  HẢI VỰC TINH LAM  •  ',
    cosmos: 'CỜ TỶ PHÚ  •  VIỆT NAM  •  TINH KHÔNG VŨ TRỤ  •  ',
  };
  const label = [...(titleMap[key] || titleMap.midnight)];
  const step = (Math.PI * 2) / label.length;
  const textCol = isLight ? '#4e0e2e' : Tm.gold;
  const haloCol = isLight ? 'rgba(255, 250, 252, 0.90)' : 'rgba(4, 7, 18, 0.90)';
  const radR = key === 'sakura' ? 0.525 * R : 0.445 * R;

  g.save(); g.translate(cx, cy);
  g.font = `900 ${Math.round(0.038 * R)}px ${FONT}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round';
  label.forEach((ch, k) => {
    g.save(); g.rotate(k * step - Math.PI / 2); g.translate(0, -radR);
    g.strokeStyle = haloCol; g.lineWidth = 5;
    g.strokeText(ch, 0, 0);
    g.fillStyle = textCol; g.globalAlpha = isLight ? 0.94 : 0.95;
    g.fillText(ch, 0, 0);
    g.restore();
  });
  g.restore();

  // Viền sáng vàng 24K mỏng chốt mép bàn cờ (kèm đường viền starlight-cyan riêng cho cosmos)
  g.save();
  g.strokeStyle = Tm.gold; g.globalAlpha = 0.72; g.lineWidth = 6;
  rr(g, 8, 8, N - 16, N - 16, 18); g.stroke();
  if (key === 'cosmos') {
    g.strokeStyle = '#76f2ff'; g.globalAlpha = 0.45; g.lineWidth = 2.5;
    rr(g, 20, 20, N - 40, N - 40, 14); g.stroke();
  }
  g.restore();

  const maps = [crispTex(c), crispTex(mc, { srgb: false }), crispTex(rc, { srgb: false })];
  const pf = ensurePerf();
  if (pf) pf.courtBuildMs = +(performance.now() - t0).toFixed(2);
  return maps;
}

let court = null;
let _courtGeo = null;
function applyCourtTextures(mesh, maps) {
  const [map, metalMap, roughMap] = maps;
  const m = mesh.material;
  m.map?.dispose(); m.metalnessMap?.dispose(); m.roughnessMap?.dispose();
  m.color.set('#ffffff');
  m.map = map; m.metalnessMap = metalMap; m.roughnessMap = roughMap;
  m.needsUpdate = true;
  if (ctx.renderer?.initTexture) {
    // Tách nhịp đẩy 3 texture sân giữa lên GPU để không gom vào 1 khung hình duy nhất
    setTimeout(() => { try { ctx.renderer?.initTexture(map); } catch {} }, 0);
    setTimeout(() => {
      try {
        ctx.renderer?.initTexture(metalMap);
        ctx.renderer?.initTexture(roughMap);
      } catch {}
    }, 16);
  }
}

function buildCourt() {
  ensureBoardFonts();
  const gen = ++courtGen;
  const Tm = T;
  const key = Tm.id || 'midnight';
  courtFontsReady = boardFontsReady;
  if (court) {
    ctx.groups.board.remove(court);
    court.material.map?.dispose();
    court.material.metalnessMap?.dispose();
    court.material.roughnessMap?.dispose();
  }
  _courtGeo ||= new THREE.PlaneGeometry(INNER, INNER);
  const cachedIm = courtImgCache.get(key);
  if (cachedIm) {
    const [map, metalMap, roughMap] = courtArtMaps(cachedIm, Tm);
    court = new THREE.Mesh(
      _courtGeo,
      wlop('#ffffff', { map, metalnessMap: metalMap, roughnessMap: roughMap, metalness: 0.72, roughness: 0.56, envMapIntensity: 0.85, shared: false, rim: 0.18, mapBias: -0.45 })
    );
  } else {
    // Khởi tạo tức thì (<0.2ms) với màu nền chủ đề trong lúc tải court_<theme>.webp (bỏ 100% vẽ thủ tục 2048x2048x3 bị bỏ đi ngay sau 5ms!)
    court = new THREE.Mesh(
      _courtGeo,
      wlop(Tm.court[0], { metalness: 0.35, roughness: 0.65, envMapIntensity: 0.65, shared: false, rim: 0.18, mapBias: -0.45 })
    );
  }
  court.rotation.x = -Math.PI / 2; court.position.y = 0.008; court.receiveShadow = true; court.name = 'court';
  ctx.groups.board.add(court);

  if (!cachedIm) {
    loadImg(`${SKIN_BASE}art/court_${key}.webp`).then(async (im) => {
      if (gen !== courtGen || !court) return;
      if (im) {
        try { if (typeof im.decode === 'function') await im.decode(); } catch {}
        if (gen !== courtGen || !court) return;
        courtImgCache.set(key, im);
        // Nhường 1 tick để không chồng lên tác vụ click/render hiện tại
        await new Promise((r) => setTimeout(r, 0));
        if (gen !== courtGen || !court) return;
        courtFontsReady = boardFontsReady;
        applyCourtTextures(court, courtArtMaps(im, Tm));
      } else {
        // Chỉ dự phòng vẽ thủ tục 2048px nếu thực sự thiếu file ảnh webp
        applyCourtTextures(court, courtMaps(Tm));
      }
    });
  }
}

// ======================= 32 ô đất sơn mài khảm chỉ vàng sắc nét (2x crisp integer + 16x anisotropy) =======================
const frameTex = (w, h) => {
  const [c, g] = canvas(w, h);
  g.strokeStyle = '#fff';
  g.lineWidth = 18;
  rr(g, 9, 9, w - 18, h - 18, 28);
  g.stroke();
  return crispTex(c);
};
let _frameS, _frameC;
let _tileGeos = null;
const iconImgReady = new Map();
const tilePaintQueue = new Set();
let tileQueueRaf = 0;

function getTileGeos() {
  if (!_tileGeos) {
    const pwC = CORNER - 0.07, pwS = 1 - 0.07, ph = CORNER - 0.07;
    _tileGeos = {
      bodyCorner: new RoundedBoxGeometry(CORNER - 0.02, TH, CORNER - 0.02, 3, 0.04),
      bodyH: new RoundedBoxGeometry(1 - 0.02, TH, CORNER - 0.02, 3, 0.04),
      bodyV: new RoundedBoxGeometry(CORNER - 0.02, TH, 1 - 0.02, 3, 0.04),
      topCorner: new THREE.PlaneGeometry(pwC, ph),
      topSide: new THREE.PlaneGeometry(pwS, ph),
      frameCorner: new THREE.PlaneGeometry(pwC + 0.02, ph + 0.02),
      frameSide: new THREE.PlaneGeometry(pwS + 0.02, ph + 0.02),
    };
  }
  return _tileGeos;
}

function tileSig(i, Tm = T) {
  const Ti = tiles[i];
  if (!Ti || !Tm) return '';
  const info = Ti.info, st = Ti.st;
  return `${Tm.id}|${activeMap}|${boardFontsReady ? 1 : 0}|${info.type}|${info.name}|${info.sub}|${info.band || ''}|${info.icon || ''}|${st.owned || ''}|${st.price || ''}|${st.mono ? 1 : 0}`;
}

let tileQueueIsRaf = false;
function scheduleTileQueue() {
  if (tileQueueRaf || !tilePaintQueue.size) return;
  const run = () => {
    tileQueueRaf = 0;
    const isGame = ctx.mode === 'game';
    paintNextTileBatch(isGame ? 8 : 6, isGame ? 14 : 12, { uploadGpu: isGame });
    if (tilePaintQueue.size) scheduleTileQueue();
  };
  if (ctx.mode === 'game') {
    tileQueueIsRaf = true;
    tileQueueRaf = requestAnimationFrame(run);
  } else {
    // Trên Trang chủ (canvas ẩn), dùng setTimeout(0) để không bị rAF kìm nhịp trong lúc GPU biên dịch shader!
    tileQueueIsRaf = false;
    tileQueueRaf = setTimeout(run, 0);
  }
}

function clearTileQueueTimer() {
  if (!tileQueueRaf) return;
  if (tileQueueIsRaf) cancelAnimationFrame(tileQueueRaf);
  else clearTimeout(tileQueueRaf);
  tileQueueRaf = 0;
}

function queueTileDraw(i, { immediate = false } = {}) {
  const Ti = tiles[i];
  if (!Ti || !T) return;
  const sig = tileSig(i, T);
  if ((Ti._sig === sig && Ti.top.material.map) || Ti._paintingSig === sig) {
    const pf = ensurePerf();
    if (pf) pf.tileSkips++;
    return;
  }
  if (immediate) {
    tilePaintQueue.delete(i);
    drawTile(i, { uploadGpu: ctx.mode === 'game' });
    return;
  }
  tilePaintQueue.add(i);
  scheduleTileQueue();
}

export function hasPendingTiles() {
  return tilePaintQueue.size > 0;
}

export function paintNextTileBatch(maxCount = 6, budgetMs = 12, { uploadGpu = false } = {}) {
  if (!tilePaintQueue.size || !T) return 0;
  const t0 = performance.now();
  let painted = 0;
  for (const idx of tilePaintQueue) {
    tilePaintQueue.delete(idx);
    const Ti = tiles[idx];
    if (!Ti) continue;
    const sig = tileSig(idx, T);
    if ((Ti._sig === sig && Ti.top.material.map) || Ti._paintingSig === sig) {
      const pf = ensurePerf();
      if (pf) pf.tileSkips++;
      continue;
    }
    drawTile(idx, { uploadGpu });
    painted++;
    if (painted >= maxCount || (performance.now() - t0) >= budgetMs) break;
  }
  if (!tilePaintQueue.size) clearTileQueueTimer();
  return painted;
}

export function flushAllPendingTiles() {
  clearTileQueueTimer();
  while (tilePaintQueue.size && T) {
    paintNextTileBatch(32, 1000, { uploadGpu: false });
  }
}

export function buildTiles(list) {
  ensureBoardFonts();
  tilePaintQueue.clear();
  clearTileQueueTimer();
  tiles.splice(0).forEach((Ti) => {
    Ti._tex?.dispose?.();
    ctx.groups.tiles.remove(Ti.grp);
  });
  _frameS ||= frameTex(256, 384); _frameC ||= frameTex(384, 384);
  const geos = getTileGeos();
  list.forEach((info, i) => {
    const t = TILE[i], corner = t.side === 'c';
    const isVert = t.side === 'l' || t.side === 'r';
    const bodyM = wlop(T ? T.tileSide : '#202646', { roughness: 0.40, metalness: 0.22, shared: false, rim: 0.45 });
    const bodyGeo = corner ? geos.bodyCorner : (isVert ? geos.bodyV : geos.bodyH);
    const body = new THREE.Mesh(bodyGeo, bodyM);
    body.position.set(t.x, TH / 2, t.z); body.receiveShadow = true; body.castShadow = true; body.userData.tile = i;
    // Mặt ô đất hoàn thiện lì chống lóa (anti-glare) + mipmap bias -0.55 để chữ luôn sắc nét như dao cạo trên cả mobile
    const topM = wlop('#ffffff', { roughness: 0.92, metalness: 0.0, envMapIntensity: 0.14, shared: false, rim: 0.0, shadow: 0.10, mapBias: -0.55 });
    const top = new THREE.Mesh(corner ? geos.topCorner : geos.topSide, topM);
    top.rotation.order = 'YXZ'; top.rotation.set(-Math.PI / 2, t.rotY, 0);
    top.position.set(t.x, TH + 0.004, t.z); top.receiveShadow = true;
    top.visible = false; // ẩn mặt trên cho tới khi vẽ xong texture lần đầu -> tránh chớp ô trắng khi Cold Start
    const frame = new THREE.Mesh(corner ? geos.frameCorner : geos.frameSide, flat('#ffd870', { map: corner ? _frameC : _frameS, transparent: true, opacity: 0, depthWrite: false }));
    frame.rotation.copy(top.rotation); frame.position.set(t.x, TH + 0.010, t.z); frame.renderOrder = 2;
    const grp = new THREE.Group(); grp.add(body, top, frame);
    ctx.groups.tiles.add(grp);
    tiles[i] = { grp, body, top, frame, info, _sig: '', _canvas: null, _ctx: null, _tex: null, st: { owned: null, price: info.sub, dim: false, pick: false, chosen: false, target: false, fest: false, rfest: false, mono: null, flash: 0, step: 0, lift: 0 } };
    if (info.icon && !iconImgReady.has(info.icon)) {
      loadImg(info.icon).then((im) => { if (im) iconImgReady.set(info.icon, im); });
    }
    queueTileDraw(i);
  });
}

async function drawTile(i, { uploadGpu = false } = {}) {
  const Ti = tiles[i]; if (!Ti || !T) return;
  ensureBoardFonts();
  const sig = tileSig(i, T);
  if ((Ti._sig === sig && Ti.top.material.map) || Ti._paintingSig === sig) {
    const pf = ensurePerf();
    if (pf) pf.tileSkips++;
    return;
  }
  Ti._paintingSig = sig;
  const t0 = performance.now();
  const drawGen = (Ti._drawGen = (Ti._drawGen || 0) + 1);
  const Tm = T;
  const info = Ti.info, st = Ti.st, t = TILE[i], corner = t.side === 'c';
  // Bố cục số nguyên 2x: 512x768 (ô thường) & 768x768 (ô góc) -> cùng mật độ ~545 texel/đơn vị & chuỗi mipmap 2:1 chuẩn xác
  const Wc = corner ? 384 : 256, Hc = 384, K = 2;
  if (!Ti._canvas) {
    const [c, g] = canvas(Wc * K, Hc * K);
    Ti._canvas = c;
    Ti._ctx = g;
  }
  const c = Ti._canvas, g = Ti._ctx;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, c.width, c.height);
  g.scale(K, K);
  const isLight = !!Tm.isLight;
  const isCosmosTheme = Tm.id === 'cosmos' || !!Tm.isSpace;
  const isSpace = activeMap === 'cosmos';

  const specialTint = isLight ? {
    start: [mixHex(Tm.tileFace[0], '#dfb878', 0.30), Tm.tileFace[1]],
    island: [mixHex(Tm.tileFace[0], '#8ec2cc', 0.30), Tm.tileFace[1]],
    festival: [mixHex(Tm.tileFace[0], '#de8eb0', 0.28), Tm.tileFace[1]],
    airport: [mixHex(Tm.tileFace[0], '#99b4db', 0.30), Tm.tileFace[1]],
    chance: [mixHex(Tm.tileFace[0], '#de96aa', 0.26), Tm.tileFace[1]],
    tax: [mixHex(Tm.tileFace[0], '#c9b4a2', 0.28), Tm.tileFace[1]],
  }[info.type] : {
    start: [mixHex(Tm.tileFace[0], '#543b12', 0.34), Tm.tileFace[1]],
    island: [mixHex(Tm.tileFace[0], '#0f414e', 0.40), Tm.tileFace[1]],
    festival: [mixHex(Tm.tileFace[0], '#541837', 0.40), Tm.tileFace[1]],
    airport: [mixHex(Tm.tileFace[0], '#16345c', 0.42), Tm.tileFace[1]],
    chance: [mixHex(Tm.tileFace[0], '#521526', 0.38), Tm.tileFace[1]],
    tax: [mixHex(Tm.tileFace[0], '#362c20', 0.34), Tm.tileFace[1]],
  }[info.type];
  const faceTint = specialTint || Tm.tileFace;

  const gr = g.createLinearGradient(0, 0, 0, Hc);
  gr.addColorStop(0, mixHex(faceTint[0], Tm.gold, isLight ? 0.04 : 0.05));
  gr.addColorStop(0.55, faceTint[0]);
  gr.addColorStop(1, faceTint[1]);
  g.fillStyle = gr; rr(g, 0, 0, Wc, Hc, 22); g.fill();

  g.save(); rr(g, 0, 0, Wc, Hc, 22); g.clip();
  // Vân đá / lụa nền dịu nhẹ, tránh nhiễu thị giác sau con chữ
  const rndTile = seeded(i * 97 + 19);
  g.strokeStyle = isLight
    ? 'rgba(138, 48, 92, 0.036)'
    : (isCosmosTheme ? 'rgba(130, 220, 255, 0.026)' : 'rgba(255, 235, 195, 0.032)');
  g.lineWidth = 2;
  for (let vk = 0; vk < 4; vk++) {
    g.beginPath(); g.moveTo(0, Math.round(rndTile() * Hc));
    g.quadraticCurveTo(Wc * 0.5, Math.round(rndTile() * Hc), Wc, Math.round(rndTile() * Hc)); g.stroke();
  }

  if (st.owned) {
    g.fillStyle = st.owned + (isLight ? '1c' : '1a');
    rr(g, 0, 0, Wc, Hc, 22); g.fill();
  }

  const borderGold = isLight ? '#b87242' : Tm.gold;
  if (info.type === 'resort') {
    if (isSpace) {
      const sp = g.createLinearGradient(0, 0, 0, 58);
      sp.addColorStop(0, '#09183a'); sp.addColorStop(0.55, '#193b78'); sp.addColorStop(1, '#225e86');
      g.fillStyle = sp; g.fillRect(0, 0, Wc, 58);
      g.strokeStyle = 'rgba(126,246,255,.55)'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(Wc / 2, 29, 86, 15, -0.14, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#e0ffff';
      for (const [sx, sy, sr] of [[42, 18, 2.5], [Wc - 44, 40, 2.5], [Wc / 2, 29, 5], [88, 42, 2], [Wc - 86, 16, 2]]) {
        g.beginPath(); g.arc(sx, sy, sr, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = '#7ef6ff'; g.fillRect(0, 54, Wc, 4);
      g.fillStyle = 'rgba(0,0,0,0.42)'; g.fillRect(0, 58, Wc, 3);
    } else {
      const sea = g.createLinearGradient(0, 0, 0, 58);
      sea.addColorStop(0, '#073852'); sea.addColorStop(0.55, '#12657c'); sea.addColorStop(1, '#1d8a9e');
      g.fillStyle = sea; g.fillRect(0, 0, Wc, 58);
      g.strokeStyle = 'rgba(225,252,255,.50)'; g.lineWidth = 2;
      for (let y = 14; y < 50; y += 15) { g.beginPath(); for (let x = 0; x <= Wc; x += 10) g.lineTo(x, y + Math.sin(x / 14 + y) * 2.4); g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,.26)'; g.fillRect(16, 6, Wc - 32, 3);
      g.fillStyle = borderGold; g.fillRect(0, 54, Wc, 4);
      g.fillStyle = 'rgba(0,0,0,0.36)'; g.fillRect(0, 58, Wc, 3);
    }
  } else if (info.band) {
    const bd = g.createLinearGradient(0, 0, 0, 58);
    bd.addColorStop(0, mixHex(info.band, '#ffffff', 0.18));
    bd.addColorStop(0.52, info.band);
    bd.addColorStop(1, mixHex(info.band, '#000000', 0.34));
    g.fillStyle = bd; g.fillRect(0, 0, Wc, 58);
    g.fillStyle = 'rgba(255,255,255,.26)'; g.fillRect(16, 6, Wc - 32, 3);
    g.fillStyle = borderGold; g.fillRect(0, 54, Wc, 4);
    g.fillStyle = 'rgba(255,246,216,.55)'; g.fillRect(0, 54, Wc, 1.5);
    g.fillStyle = isLight ? 'rgba(54,16,42,0.28)' : 'rgba(0,0,0,0.45)'; g.fillRect(0, 58, Wc, 3);
    g.fillStyle = '#fff3cf'; g.globalAlpha = 0.88;
    for (const dx of [24, Wc - 24]) {
      g.beginPath(); g.moveTo(dx, 22); g.lineTo(dx + 6, 28); g.lineTo(dx, 34); g.lineTo(dx - 6, 28); g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
    if (st.mono) {
      g.fillStyle = '#fff5c8'; g.font = `900 34px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('★', Wc / 2, 29);
    }
  }

  // Đổ bóng viền nhẹ giữ độ sâu nhưng giữ mặt giữa sạch sẽ
  const vigT = g.createRadialGradient(Wc / 2, Hc * 0.48, Wc * 0.22, Wc / 2, Hc * 0.5, Hc * 0.70);
  vigT.addColorStop(0, 'rgba(0,0,0,0)');
  vigT.addColorStop(1, isLight ? 'rgba(72,22,52,0.08)' : 'rgba(2,4,12,0.28)');
  g.fillStyle = vigT; g.fillRect(0, 0, Wc, Hc);
  g.restore();

  // Viền chỉ vàng kép + dấu ấn sở hữu vẽ TRƯỚC bảng chữ để không bao giờ cắt chữ hay giá
  g.strokeStyle = borderGold; g.globalAlpha = isLight ? 0.72 : 0.62; g.lineWidth = 2.5;
  rr(g, 8, 8, Wc - 16, Hc - 16, 17); g.stroke();
  g.globalAlpha = isLight ? 0.34 : 0.26; g.lineWidth = 1.25;
  rr(g, 15, 15, Wc - 30, Hc - 30, 12); g.stroke();

  g.globalAlpha = isLight ? 0.72 : 0.68; g.lineWidth = 2.2;
  const bracketY = corner ? [20, Hc - 20] : [Hc - 20];
  bracketY.forEach((by) => {
    const sy = by < Hc / 2 ? 1 : -1;
    for (const [bx, sx] of [[20, 1], [Wc - 20, -1]]) {
      g.beginPath(); g.moveTo(bx, by + sy * 15); g.lineTo(bx, by); g.lineTo(bx + sx * 15, by); g.stroke();
    }
  });
  g.globalAlpha = 1;

  if (st.owned) {
    g.save(); rr(g, 0, 0, Wc, Hc, 22); g.clip();
    // Triện màu chủ sở hữu gọn ở góc đáy trái (dưới lớp chữ & thẻ giá)
    g.fillStyle = st.owned;
    g.beginPath(); g.moveTo(0, Hc - 64); g.lineTo(64, Hc); g.lineTo(0, Hc); g.closePath(); g.fill();
    g.strokeStyle = '#ffe9a8'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, Hc - 64); g.lineTo(64, Hc); g.stroke();
    g.restore();
    g.strokeStyle = st.owned; g.lineWidth = 9; rr(g, 5, 5, Wc - 10, Hc - 10, 20); g.stroke();
    g.strokeStyle = '#fff5d0'; g.globalAlpha = 0.58; g.lineWidth = 2; rr(g, 10, 10, Wc - 20, Hc - 20, 16); g.stroke(); g.globalAlpha = 1;
  }

  g.textAlign = 'center'; g.textBaseline = 'middle';
  const nameInk = Tm.tileText || (isLight ? '#1c0d1f' : '#ffffff');
  const nameOutline = Tm.tileTextOutline || (isLight ? 'rgba(255, 250, 252, 0.92)' : '#040916');
  const nameDrop = isLight ? null : 'rgba(2, 4, 12, 0.65)';

  // Hệ màu thẻ giá / phụ đề tối ưu tương phản cho từng chủ đề
  const useIceAccent = !st.owned && (isCosmosTheme || Tm.id === 'ocean') &&
    (info.type === 'resort' || info.type === 'island' || info.type === 'airport' || info.type === 'chance');
  const pillFill = st.owned
    ? mixHex(st.owned, isLight ? '#180614' : '#050814', isLight ? 0.55 : 0.70)
    : (Tm.tilePill || (isLight ? '#541134' : 'rgba(3, 7, 20, 0.92)'));
  const pillBorder = st.owned
    ? mixHex(st.owned, '#ffffff', 0.28)
    : (useIceAccent ? (Tm.tileAccent || '#7ef6ff') : (isLight ? '#e8b574' : borderGold));
  const pillTextInk = st.owned
    ? (isLight ? '#ffffff' : mixHex(st.owned, '#ffffff', 0.74))
    : (isLight
      ? ((info.type === 'start' || info.type === 'festival') ? '#fff4c4' : (Tm.tilePillText || '#ffffff'))
      : (useIceAccent ? (Tm.tileAccent || '#7ef6ff') : (Tm.tilePrice || Tm.gold)));
  const pillOutline = Tm.tilePillOutline || (isLight ? '#220515' : '#020612');
  const plateFill = Tm.tilePlate || (isLight ? 'rgba(234, 218, 226, 0.88)' : 'rgba(4, 8, 22, 0.84)');
  const plateBorder = Tm.tilePlateBorder || (isLight ? 'rgba(116, 36, 76, 0.30)' : 'rgba(236, 192, 84, 0.26)');

  // Vẽ chữ siêu nét: luôn viền (stroke) TRƯỚC khi tô lõi (fill) để nét chữ đậm gọn không nhòe
  const paintText = (txt, x, y, fill, outlineCol, outlineW = 5.0, dropCol = null) => {
    g.save();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.miterLimit = 2;
    if (dropCol) {
      g.fillStyle = dropCol;
      g.fillText(txt, x, y + 2);
    }
    if (outlineCol && outlineW > 0) {
      g.strokeStyle = outlineCol;
      g.lineWidth = outlineW;
      g.strokeText(txt, x, y);
    }
    g.fillStyle = fill;
    g.fillText(txt, x, y);
    g.restore();
  };

  const tileName = String(info.name || '');

  if (corner) {
    // Bảng chữ tĩnh sạch dưới chân tượng góc (tách hoàn toàn khỏi nhiễu nền)
    g.fillStyle = plateFill;
    rr(g, 18, 194, Wc - 36, 172, 16); g.fill();
    g.strokeStyle = plateBorder; g.lineWidth = 2;
    rr(g, 18, 194, Wc - 36, 172, 16); g.stroke();

    // Đường chỉ vàng + hoa thoi ở mép trên bảng chữ góc
    g.strokeStyle = borderGold; g.globalAlpha = 0.78; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(42, 194); g.lineTo(Wc / 2 - 14, 194); g.moveTo(Wc / 2 + 14, 194); g.lineTo(Wc - 42, 194); g.stroke();
    g.fillStyle = borderGold; g.globalAlpha = 0.96;
    g.beginPath(); g.moveTo(Wc / 2, 186); g.lineTo(Wc / 2 + 8, 194); g.lineTo(Wc / 2, 202); g.lineTo(Wc / 2 - 8, 194); g.closePath(); g.fill();
    g.globalAlpha = 1;

    const s = fitText(g, tileName, Wc - 54, 52, 900);
    g.font = `900 ${s}px ${FONT}`;
    paintText(tileName, Wc / 2, 242, nameInk, nameOutline, isLight ? 5.2 : 5.8, nameDrop);

    // Thẻ huy hiệu phụ đề góc tương phản cực cao
    g.fillStyle = pillFill;
    rr(g, 30, 288, Wc - 60, 66, 16); g.fill();
    g.strokeStyle = pillBorder; g.globalAlpha = 0.90; g.lineWidth = 2.4;
    rr(g, 30, 288, Wc - 60, 66, 16); g.stroke(); g.globalAlpha = 1;

    const subTxt = String(info.sub || '');
    const s2 = fitText(g, subTxt, Wc - 84, 36, 900);
    g.font = `900 ${s2}px ${FONT}`;
    paintText(subTxt, Wc / 2, 322, pillTextInk, pillOutline, 4.4, 'rgba(2,4,12,0.55)');
  } else {
    if (isSpace && info.type === 'city') {
      // Huy hiệu hành tinh gọn phía trên (y = 100, giữ sạch vùng chữ bên dưới)
      const PLANET_STYLE = {
        1:  ['#b7a89a', '#5d534a', false], // Sao Thủy
        2:  ['#f4c77b', '#a86728', false], // Sao Kim
        3:  ['#dce5f5', '#7888a6', false], // Mặt Trăng
        5:  ['#e86f4c', '#7a2518', false], // Sao Hỏa
        6:  ['#9ba7b8', '#444e61', false], // Ceres
        7:  ['#9bd3f0', '#3d5878', false], // Sao Diêm Vương
        9:  ['#f0b868', '#8a5520', true],  // Titan
        10: ['#a9c2db', '#4c5f7a', false], // Ganymede
        11: ['#cef7ff', '#4b9eb5', false], // Enceladus
        13: ['#f0a96b', '#874624', true],  // Sao Mộc
        15: ['#f5d790', '#966b30', true],  // Sao Thổ
        17: ['#7ce8f5', '#217c91', true],  // Sao Thiên Vương
        19: ['#4e8cff', '#19358c', false], // Sao Hải Vương
        21: ['#e6f8ff', '#4a9eff', false], // Thiên Lang
        22: ['#ffeaa8', '#c97b24', false], // Bắc Đẩu
        23: ['#d4b8ff', '#6242b8', false], // Chức Nữ
        26: ['#ff88c8', '#52248a', true],  // Tinh Vân Lạp Hộ
        27: ['#90d8ff', '#442b8c', true],  // Thiên Hà Tiên Nữ
        29: ['#44b8ff', '#1c6b48', false], // Trái Đất
        31: ['#fff0a8', '#e87818', true],  // Mặt Trời
      };
      const [pHi, pLo, hasRing] = PLANET_STYLE[i] || ['#88d8ff', '#2b4a8c', false];
      const px = Wc / 2, py = 100, pr = 22;
      if (isLight) {
        // Nền bóng mận dịu giúp hành tinh sáng nổi bật trên Bạch Anh Đào
        const bgDisc = g.createRadialGradient(px, py, pr * 0.4, px, py, pr * 1.65);
        bgDisc.addColorStop(0, 'rgba(66, 20, 48, 0.30)');
        bgDisc.addColorStop(1, 'rgba(66, 20, 48, 0)');
        g.fillStyle = bgDisc; g.beginPath(); g.arc(px, py, pr * 1.65, 0, Math.PI * 2); g.fill();
      } else {
        // Vầng hào quang gọn nhẹ không tràn xuống vùng chữ
        const hg = g.createRadialGradient(px, py, 4, px, py, pr * 1.5);
        hg.addColorStop(0, pHi + '3c'); hg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = hg; g.beginPath(); g.arc(px, py, pr * 1.5, 0, Math.PI * 2); g.fill();
      }
      if (hasRing) {
        g.save(); g.translate(px, py); g.rotate(-0.26);
        g.strokeStyle = isLight ? 'rgba(130, 56, 86, 0.72)' : 'rgba(245,222,162,0.72)'; g.lineWidth = 4;
        g.beginPath(); g.ellipse(0, 0, pr * 1.72, pr * 0.44, 0, Math.PI, Math.PI * 2); g.stroke();
        g.restore();
      }
      const pg = g.createRadialGradient(px - pr * 0.34, py - pr * 0.34, pr * 0.12, px, py, pr);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.28, pHi);
      pg.addColorStop(1, pLo);
      g.fillStyle = pg; g.beginPath(); g.arc(px, py, pr, 0, Math.PI * 2); g.fill();
      g.strokeStyle = isLight ? 'rgba(60, 20, 46, 0.38)' : 'rgba(255,255,255,0.34)'; g.lineWidth = 1.4; g.stroke();
      if (hasRing) {
        g.save(); g.translate(px, py); g.rotate(-0.26);
        g.strokeStyle = isLight ? 'rgba(184, 114, 66, 0.90)' : 'rgba(255,238,186,0.90)'; g.lineWidth = 4;
        g.beginPath(); g.ellipse(0, 0, pr * 1.72, pr * 0.44, 0, 0, Math.PI); g.stroke();
        g.restore();
      }
    } else if (isSpace && info.type === 'resort') {
      const px = Wc / 2, py = 100;
      const hg = g.createRadialGradient(px, py, 4, px, py, 36);
      hg.addColorStop(0, isLight ? 'rgba(72, 24, 58, 0.24)' : 'rgba(118,242,255,0.32)'); hg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = hg; g.beginPath(); g.arc(px, py, 36, 0, Math.PI * 2); g.fill();
      g.strokeStyle = isLight ? '#4e1948' : '#7ef6ff'; g.lineWidth = 2.6;
      g.beginPath(); g.ellipse(px, py, 29, 12, -0.3, 0, Math.PI * 2); g.stroke();
      g.fillStyle = isLight ? '#b87242' : '#ffe07a'; g.beginPath(); g.arc(px, py, 9, 0, Math.PI * 2); g.fill();
      g.strokeStyle = isLight ? '#2c0f28' : '#ffffff'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(px - 22, py - 12); g.lineTo(px + 22, py + 12); g.stroke();
    } else if (isSpace && (info.type === 'chance' || info.type === 'tax')) {
      const px = Wc / 2, py = 96;
      const colA = info.type === 'chance' ? (isLight ? '#7a2564' : '#a875ff') : (isLight ? '#9c5b1a' : '#ffe07a');
      const colB = info.type === 'chance' ? (isLight ? '#2c6882' : '#7ef6ff') : (isLight ? '#b02458' : '#ff6b9d');
      const hg = g.createRadialGradient(px, py, 4, px, py, 38);
      hg.addColorStop(0, isLight ? 'rgba(110, 32, 72, 0.20)' : colA + '3c'); hg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = hg; g.beginPath(); g.arc(px, py, 38, 0, Math.PI * 2); g.fill();
      for (let r = 10; r <= 28; r += 9) {
        g.strokeStyle = r === 19 ? colB : colA; g.lineWidth = 2.6;
        g.beginPath(); g.arc(px, py, r, 0.3 + r * 0.1, Math.PI * 1.7 + r * 0.1); g.stroke();
      }
      g.fillStyle = isLight ? '#380e28' : '#ffffff'; g.beginPath(); g.arc(px, py, 5.5, 0, Math.PI * 2); g.fill();
    } else if (info.icon && info.type !== 'city' && info.type !== 'resort') {
      const hg = g.createRadialGradient(Wc / 2, 94, 6, Wc / 2, 94, 42);
      hg.addColorStop(0, isLight ? 'rgba(148,54,96,0.22)' : 'rgba(255,220,140,0.24)');
      hg.addColorStop(1, 'rgba(255,220,140,0)');
      g.fillStyle = hg; g.beginPath(); g.arc(Wc / 2, 94, 42, 0, 7); g.fill();
      g.strokeStyle = borderGold; g.globalAlpha = 0.36; g.lineWidth = 1.8;
      g.beginPath(); g.arc(Wc / 2, 94, 38, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
      let im = iconImgReady.get(info.icon);
      if (!im) {
        im = await loadImg(info.icon);
        if (im) iconImgReady.set(info.icon, im);
        if (drawGen !== Ti._drawGen) return;
      }
      if (im) g.drawImage(im, Wc / 2 - 36, 58, 72, 72);
    }

    // Tấm nền lì tĩnh sạch cho tên ô (tách biệt hoàn toàn khỏi vân đá, ánh hào quang & màu phủ sở hữu)
    g.fillStyle = plateFill;
    rr(g, 14, 148, Wc - 28, 132, 14); g.fill();
    g.strokeStyle = plateBorder; g.lineWidth = 1.8;
    rr(g, 14, 148, Wc - 28, 132, 14); g.stroke();

    const maxNameW = Wc - 44; // 212px bên trong tấm nền 228px
    const ln = lines(g, tileName, maxNameW, 42, 900);
    const size = Math.min(...ln.map((l) => fitText(g, l, maxNameW, ln.length > 1 ? 40 : 46, 900)));
    g.font = `900 ${size}px ${FONT}`;
    const lineStep = Math.round(size * 1.16);
    const y0 = ln.length > 1 ? Math.round(215 - lineStep * 0.5) : 216;
    ln.forEach((l, k) => {
      paintText(l, Wc / 2, y0 + k * lineStep, nameInk, nameOutline, isLight ? 4.8 : 5.4, nameDrop);
    });

    // Khung niêm yết giá tương phản cực cao ở đáy ô
    const price = String(st.price || info.sub || '');
    g.fillStyle = pillFill;
    rr(g, 16, 290, Wc - 32, 68, 15); g.fill();
    g.strokeStyle = pillBorder; g.globalAlpha = st.owned ? 0.96 : 0.88; g.lineWidth = 2.4;
    rr(g, 16, 290, Wc - 32, 68, 15); g.stroke(); g.globalAlpha = 1;

    const ps = fitText(g, price, Wc - 52, st.owned ? 42 : 40, 900);
    g.font = `900 ${ps}px ${FONT}`;
    paintText(price, Wc / 2, 325, pillTextInk, pillOutline, 4.4, 'rgba(2,4,12,0.55)');
  }

  if (drawGen !== Ti._drawGen) return;
  if (!Ti._tex) {
    Ti._tex = crispTex(c);
  } else {
    Ti._tex.anisotropy = getMaxAniso();
    Ti._tex.needsUpdate = true;
  }
  if (Ti.top.material.map !== Ti._tex) {
    Ti.top.material.map = Ti._tex;
    Ti.top.material.needsUpdate = true;
  }
  Ti.top.visible = true;
  Ti._sig = sig;
  Ti._paintingSig = '';
  if (uploadGpu && ctx.renderer?.initTexture) {
    try { ctx.renderer.initTexture(Ti._tex); } catch {}
  }
  const pf = ensurePerf();
  if (pf) {
    pf.tileDraws++;
    pf.boardBuildMs = +(pf.boardBuildMs + (performance.now() - t0)).toFixed(2);
  }
}

let activeMap = 'vn';
export function setBoardMap(mapKey, labels) {
  const nextMap = mapKey === 'cosmos' ? 'cosmos' : 'vn';
  const mapChanged = nextMap !== activeMap;
  activeMap = nextMap;
  const pf = ensurePerf();
  if (pf) pf.activeMap = activeMap;
  if (Array.isArray(labels)) {
    syncTileLabels(labels);
  } else if (mapChanged) {
    tiles.forEach((Ti, i) => { if (Ti) queueTileDraw(i); });
  }
}

export function syncTileLabels(labels) {
  if (!Array.isArray(labels)) return;
  tiles.forEach((Ti, i) => {
    const lb = labels[i];
    if (!Ti || !lb) return;
    const prevName = Ti.info.name, prevSub = Ti.info.sub, prevPrice = Ti.st.price;
    Ti.info.name = lb.name;
    if (lb.sub != null) Ti.info.sub = lb.sub;
    if (!Ti.st.owned && lb.sub != null) Ti.st.price = lb.sub;
    if (Ti.info.name !== prevName || Ti.info.sub !== prevSub || Ti.st.price !== prevPrice || Ti._sig !== tileSig(i)) {
      queueTileDraw(i);
    } else {
      const pf = ensurePerf();
      if (pf) pf.tileSkips++;
    }
  });
}

export function updateTile(i, u) {
  const Ti = tiles[i]; if (!Ti) return;
  const st = Ti.st;
  const redraw = u.owned !== st.owned || u.price !== st.price || !!u.mono !== !!st.mono;
  Object.assign(st, { owned: u.owned, price: u.price, mono: !!u.mono, fest: !!u.fest, rfest: !!u.rfest });
  if (redraw) queueTileDraw(i, { immediate: true });
}
export let pickActive = false;
export function setPicks(list) {
  const set = list ? new Set(list) : null;
  tiles.forEach((Ti, i) => { Ti.st.pick = !!set && set.has(i); Ti.st.dim = !!set && set.size > 0 && !set.has(i); });
  pickActive = !!set && set.size > 0;
}
export function setChosen(list) { const s = new Set(list || []); tiles.forEach((Ti, i) => { Ti.st.chosen = s.has(i); }); }
export function stepFlash(i) { if (tiles[i]) tiles[i].st.step = 1; }
export function flashTile(i) { if (tiles[i]) tiles[i].st.flash = 1; }
export function setTileTarget(i) { tiles.forEach((Ti, k) => { Ti.st.target = k === i; }); }

function updateTiles(t, dt) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 6);
  _tileSideC.set(T.tileSide);
  tiles.forEach((Ti) => {
    const s = Ti.st;
    s.step = Math.max(0, s.step - dt * 2.2); s.flash = Math.max(0, s.flash - dt * 1.6);
    let fc = null, fo = 0;
    if (s.target) { fc = '#ffd452'; fo = 0.8 + 0.2 * pulse; }
    else if (s.chosen) { fc = '#38d989'; fo = 1; }
    else if (s.pick) { fc = '#ffd452'; fo = 0.85; }
    else if (s.fest) { fc = '#ff6aa8'; fo = 0.92; }
    else if (s.rfest) { fc = '#40d984'; fo = 0.8; }
    if (s.step > 0) { fc = '#fff0a8'; fo = Math.max(fo, s.step); }
    if (fc) Ti.frame.material.color.set(fc);
    Ti.frame.material.opacity += (fo - Ti.frame.material.opacity) * Math.min(1, dt * 12);
    const lift = (s.target ? 0.08 + 0.05 * pulse : 0) + s.flash * 0.12 + s.step * 0.05;
    s.lift += (lift - s.lift) * Math.min(1, dt * 14);
    Ti.grp.position.y = s.lift;
    const b = s.dim ? 0.42 : 1 + s.flash * 0.28;
    Ti.top.material.color.setScalar(b);
    Ti.body.material.color.copy(_tileSideC).multiplyScalar(s.dim ? 0.55 : 1);
  });
}

// ======================= đèn lồng lụa Hội An & 4 trụ đèn góc Blender GLB =======================
const _lanternTexCache = new Map();
function lanternTex(color) {
  if (_lanternTexCache.has(color)) return _lanternTexCache.get(color);
  const [c, g] = canvas(256, 256);
  g.fillStyle = color; g.fillRect(0, 0, 256, 256);
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, 'rgba(10,4,14,.35)'); gr.addColorStop(0.5, 'rgba(255,235,190,.24)'); gr.addColorStop(1, 'rgba(10,4,14,.35)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(40,12,8,.55)'; g.lineWidth = 3;
  for (let k = 0; k < 12; k++) { const x = (k + 0.5) * (256 / 12); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); }
  g.fillStyle = 'rgba(255,214,120,.95)';
  for (const y of [22, 222]) { g.fillRect(0, y, 256, 6); for (let x = 6; x < 256; x += 16) { g.beginPath(); g.arc(x, y + 14, 3.2, 0, 7); g.fill(); } }
  const tex = crispTex(c);
  _lanternTexCache.set(color, tex);
  return tex;
}

const _lanternGeos = new Map();
function getLanternGeos(scale) {
  const key = String(scale);
  if (_lanternGeos.has(key)) return _lanternGeos.get(key);
  const prof = [[0.035, -0.17], [0.085, -0.15], [0.125, -0.1], [0.15, -0.035], [0.155, 0.0], [0.15, 0.04], [0.125, 0.1], [0.085, 0.145], [0.035, 0.165]]
    .map(([r, y]) => new THREE.Vector2(r * scale, y * scale));
  const geos = {
    silk: new THREE.LatheGeometry(prof, 24),
    capT: new THREE.CylinderGeometry(0.052 * scale, 0.04 * scale, 0.032 * scale, 16),
    capB: new THREE.CylinderGeometry(0.04 * scale, 0.052 * scale, 0.032 * scale, 16),
    knob: new THREE.SphereGeometry(0.024 * scale, 12, 8),
    tas: new THREE.CylinderGeometry(0.012 * scale, 0.032 * scale, 0.14 * scale, 10),
  };
  _lanternGeos.set(key, geos);
  return geos;
}

function lanternMesh(color, glowCol, scale = 1) {
  const g = new THREE.Group();
  const geos = getLanternGeos(scale);
  const silk = new THREE.Mesh(
    geos.silk,
    wlop('#ffffff', { map: lanternTex(color), emissive: col(glowCol), emissiveIntensity: 0.55, roughness: 0.5, metalness: 0.05, shared: false, rim: 0.7 })
  );
  silk.castShadow = false; g.add(silk); g.userData.silk = silk;
  const capM = wlop('#22130f', { roughness: 0.45, metalness: 0.35 }), goldM = wlop('#ecc05a', { metalness: 0.9, roughness: 0.22 });
  const capT = new THREE.Mesh(geos.capT, capM); capT.position.y = 0.178 * scale; g.add(capT);
  const capB = new THREE.Mesh(geos.capB, capM); capB.position.y = -0.18 * scale; g.add(capB);
  const knob = new THREE.Mesh(geos.knob, goldM); knob.position.y = -0.205 * scale; g.add(knob);
  const tas = new THREE.Mesh(geos.tas, wlop(mixHex(color, '#000000', 0.25), { roughness: 0.7 }));
  tas.position.y = -0.29 * scale; g.add(tas);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: glowCol, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.65 }));
  halo.scale.setScalar(1.05 * scale); onFx(halo); g.add(halo); g.userData.halo = halo;
  return g;
}

function attachLampModel(grp, gl, Tm, night) {
  const m = styleEnvGlb(gl.scene.clone(true), Tm, night);
  const lanMats = [];
  m.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((mt) => { if (mt && mt.name === 'Mat_Lantern_Glow') lanMats.push(mt); });
  });
  m.visible = grp.userData.showMesh !== false;
  grp.add(m);
  grp.userData.model = m;
  grp.userData.lanMats = lanMats;
}

function buildLamps() {
  lamps.forEach((l) => ctx.groups.board.remove(l));
  lamps = [];
  const gen = ++lampsGen;
  const Tm = T;
  const night = Tm.id === 'midnight' || Tm.id === 'ocean' || Tm.id === 'cosmos';
  const cachedGl = getEnvGlbSync('lamp_post.glb');

  [[1, 1], [1, -1], [-1, -1], [-1, 1]].forEach(([sx, sz], k) => {
    const l = new THREE.Group();
    l.position.set(sx * (E + 0.06), Y1 + 0.06, sz * (E + 0.06));
    l.rotation.y = Math.atan2(-sx, -sz);

    // hào quang + đèn chiếu ấm ngay tâm lồng đèn (0, 0.855, 0.35) của lamp_post.glb
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex(), color: Tm.lanternHi, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0.75,
    }));
    halo.position.set(0, 0.855, 0.35);
    halo.scale.setScalar(1.05);
    onFx(halo);
    l.add(halo);

    const light = new THREE.PointLight(Tm.lanternHi, 0, 5.2, 1.5);
    light.position.set(0, 0.855, 0.35);
    l.add(light);

    l.userData = { ph: k * 1.7, halo, light, lanMats: [] };
    if (cachedGl) attachLampModel(l, cachedGl, Tm, night);
    ctx.groups.board.add(l);
    lamps.push(l);
  });

  if (!cachedGl) {
    loadEnvGlb('lamp_post.glb').then((gl) => {
      if (!gl || gen !== lampsGen) return;
      lamps.forEach((l) => attachLampModel(l, gl, Tm, night));
    });
  }
}

function updateLamps(t) {
  if (!T) return;
  const night = T.id === 'midnight' || T.id === 'ocean' || T.id === 'cosmos';
  const isSpace = !!T.isSpace || T.id === 'cosmos';
  const cp = ctx.camera.position, ca = Math.atan2(cp.x, cp.z);
  lamps.forEach((l) => {
    const la = Math.atan2(l.position.x, l.position.z); let d = Math.abs(la - ca); d = Math.min(d, Math.PI * 2 - d);
    const show = d > 0.62;
    const u = l.userData, f = 0.84 + 0.16 * Math.sin(t * 2.1 + u.ph) + 0.04 * Math.sin(t * 9.5 + u.ph * 3);
    u.showMesh = show;
    // Giữ l.visible = true để NUM_POINT_LIGHTS luôn cố định = 4 -> triệt tiêu 100% biên dịch lại 23 shader PBR khi vào game hoặc xoay camera!
    if (u.halo) {
      u.halo.visible = show;
      u.halo.material.opacity = (isSpace ? 0.96 : (night ? 0.88 : 0.56)) * f;
    }
    if (u.model) u.model.visible = show;
    if (u.light) u.light.intensity = show ? (isSpace ? 5.2 : (night ? 4.8 : 2.3)) * f : 0;
    if (show && u.lanMats) {
      for (let i = 0; i < u.lanMats.length; i++) {
        u.lanMats[i].emissiveIntensity = (isSpace ? 1.55 : (night ? 1.25 : 0.82)) * f;
      }
    }
  });
}

// ======================= cổng lễ hội: cổng Tam Quan sơn son thếp vàng =======================
function plaqueTex() {
  const [c, g] = canvas(512, 168);
  g.fillStyle = '#5a0e12'; rr(g, 6, 6, 500, 156, 18); g.fill();
  g.lineWidth = 10; g.strokeStyle = '#ecc054'; rr(g, 6, 6, 500, 156, 18); g.stroke();
  g.lineWidth = 3; g.strokeStyle = 'rgba(255,225,150,.7)'; rr(g, 24, 24, 464, 120, 10); g.stroke();
  g.font = `900 84px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#2b0506'; g.fillText('LỄ HỘI', 258, 92); g.fillStyle = '#ffe082'; g.fillText('LỄ HỘI', 256, 88);
  return crispTex(c);
}
let _plaque;
function roofGeo(len, depth, rise, curl) {
  const s = new THREE.Shape();
  s.moveTo(-depth / 2, 0); s.lineTo(0, rise); s.lineTo(depth / 2, 0); s.lineTo(depth / 2 - 0.03, -0.035); s.lineTo(0, rise - 0.045); s.lineTo(-depth / 2 + 0.03, -0.035); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false, steps: 24 });
  g.translate(0, 0, -len / 2); g.rotateY(Math.PI / 2);
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), u = Math.abs(x) / (len / 2);
    const e = Math.max(0, (u - 0.62) / 0.38);
    p.setY(k, p.getY(k) + curl * e * e);
    p.setZ(k, p.getZ(k) * (1 + 0.25 * e * e));
  }
  g.computeVertexNormals();
  return g;
}
function tileTex() {
  const [c, g] = canvas(256, 128);
  g.fillStyle = '#5e211b'; g.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 128; y += 16) for (let x = (y / 16) % 2 ? 0 : 8; x < 256; x += 16) {
    g.fillStyle = 'rgba(20,5,5,.42)'; g.fillRect(x, y + 11, 16, 5);
    g.fillStyle = 'rgba(255,205,145,.2)'; g.fillRect(x + 2, y + 1, 12, 3);
  }
  const t = crispTex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
let _tile, _gateGeos = null;
function getGateGeos() {
  if (_gateGeos) return _gateGeos;
  const span = 0.88, Hp = 0.94;
  const arch = new THREE.Shape();
  arch.moveTo(-0.33, 0); arch.lineTo(-0.33, 0.04); arch.quadraticCurveTo(0, 0.17, 0.33, 0.04);
  arch.lineTo(0.33, 0); arch.lineTo(0.3, 0); arch.quadraticCurveTo(0, 0.12, -0.3, 0); arch.closePath();
  const flagShape = new THREE.Shape();
  flagShape.moveTo(-0.026, 0); flagShape.lineTo(0.026, 0); flagShape.lineTo(0, -0.075); flagShape.closePath();
  _gateGeos = {
    foot: new RoundedBoxGeometry(0.21, 0.08, 0.21, 2, 0.02),
    pillar: new RoundedBoxGeometry(0.145, Hp, 0.145, 2, 0.025),
    band: new RoundedBoxGeometry(0.165, 0.036, 0.165, 1, 0.01),
    strip: new THREE.PlaneGeometry(0.072, Hp * 0.44),
    cap: new THREE.ConeGeometry(0.15, 0.1, 4),
    lotus: new THREE.SphereGeometry(0.044, 14, 10),
    wall: new RoundedBoxGeometry(span - 0.12, 0.3, 0.1, 2, 0.02),
    arch: new THREE.ExtrudeGeometry(arch, { depth: 0.11, bevelEnabled: false }),
    plaque: new THREE.PlaneGeometry(0.44, 0.145),
    roof1: roofGeo(span + 0.52, 0.42, 0.12, 0.12),
    roof2: roofGeo(span * 0.55, 0.3, 0.12, 0.08),
    wall2: new RoundedBoxGeometry(span * 0.42, 0.13, 0.08, 1, 0.015),
    ridge: new RoundedBoxGeometry(span * 0.52, 0.03, 0.035, 1, 0.01),
    curl1: new THREE.TorusGeometry(0.05, 0.011, 8, 16, Math.PI * 1.25),
    curl2: new THREE.TorusGeometry(0.035, 0.011, 8, 16, Math.PI * 1.25),
    pearl: new THREE.SphereGeometry(0.03, 12, 8),
    flag: new THREE.ShapeGeometry(flagShape),
  };
  return _gateGeos;
}

export function prewarmGateAssets() {
  _tile ||= tileTex();
  _plaque ||= plaqueTex();
  const lt = lanternTex('#d92b3a');
  getGateGeos();
  getLanternGeos(0.42);
  if (ctx.renderer?.initTexture) {
    try {
      ctx.renderer.initTexture(_tile);
      ctx.renderer.initTexture(_plaque);
      ctx.renderer.initTexture(lt);
    } catch {}
  }
}

function buildGate() {
  const g = new THREE.Group();
  const span = 0.88, Hp = 0.94;
  const gg = getGateGeos();
  const wallM = wlop('#2b1a1d', { roughness: 0.45, metalness: 0.2 });
  const trimM = wlop('#4d352c', { roughness: 0.5, metalness: 0.25 });
  const redM = wlop('#8c1824', { roughness: 0.42, metalness: 0.15 });
  const goldM = wlop('#ecc054', { metalness: 0.9, roughness: 0.22, rim: 0.78 });
  _tile ||= tileTex();
  const roofM = wlop('#ffffff', { map: _tile, roughness: 0.48, metalness: 0.18, shared: false });

  [-1, 1].forEach((s) => {
    const x = s * span / 2;
    const foot = new THREE.Mesh(gg.foot, trimM); foot.position.set(x, 0.04, 0); g.add(foot);
    const p = new THREE.Mesh(gg.pillar, wallM); p.position.set(x, Hp / 2 + 0.06, 0); g.add(p);
    const band = new THREE.Mesh(gg.band, goldM); band.position.set(x, Hp * 0.72, 0); g.add(band);
    const strip = new THREE.Mesh(gg.strip, redM); strip.position.set(x, Hp * 0.42, 0.075); g.add(strip);
    const cap = new THREE.Mesh(gg.cap, roofM); cap.rotation.y = Math.PI / 4; cap.position.set(x, Hp + 0.11, 0); g.add(cap);
    const lotus = new THREE.Mesh(gg.lotus, goldM); lotus.scale.y = 1.35; lotus.position.set(x, Hp + 0.21, 0); g.add(lotus);
  });

  const wall = new THREE.Mesh(gg.wall, wallM); wall.position.y = Hp - 0.08; g.add(wall);
  const archM = new THREE.Mesh(gg.arch, goldM); archM.position.set(0, Hp - 0.27, -0.055); g.add(archM);
  _plaque ||= plaqueTex();
  const plaque = new THREE.Mesh(gg.plaque, wlop('#ffffff', { map: _plaque, emissive: col('#ffb84d'), emissiveIntensity: 0.28, roughness: 0.3, shared: false }));
  plaque.position.set(0, Hp - 0.07, 0.054); g.add(plaque);

  const roof1 = new THREE.Mesh(gg.roof1, roofM); roof1.position.y = Hp + 0.09; g.add(roof1);
  const roof2 = new THREE.Mesh(gg.roof2, roofM); roof2.position.y = Hp + 0.27; g.add(roof2);
  const wall2 = new THREE.Mesh(gg.wall2, wallM); wall2.position.y = Hp + 0.24; g.add(wall2);
  const ridge = new THREE.Mesh(gg.ridge, goldM); ridge.position.y = Hp + 0.4; g.add(ridge);

  [-1, 1].forEach((s) => {
    [[span / 2 + 0.26, Hp + 0.21, gg.curl1], [span * 0.275 + 0.02, Hp + 0.4, gg.curl2]].forEach(([x, y, cGeo]) => {
      const curl = new THREE.Mesh(cGeo, goldM);
      curl.position.set(s * x, y, 0); curl.rotation.z = s > 0 ? -0.3 : Math.PI + 0.3; g.add(curl);
    });
    const pearl = new THREE.Mesh(gg.pearl, goldM); pearl.position.set(0, Hp + 0.44, 0); g.add(pearl);
    const lan = lanternMesh('#d92b3a', '#ffc670', 0.42); lan.position.set(s * 0.22, Hp - 0.34, 0.07); g.add(lan); lan.userData.swing = s;
  });

  const colors = ['#b51d36', '#e6b85a', '#1d7a72', '#d94f6d', '#6d4bb8', '#e6b85a', '#b51d36'];
  for (let k = 0; k < 8; k++) {
    const x = -span / 2 + 0.1 + k * ((span - 0.2) / 7), y = Hp * 0.6 - 0.04 * Math.cos((x / (span / 2)) * Math.PI / 2);
    const f = new THREE.Mesh(gg.flag, wlop(colors[k % colors.length], { side: THREE.DoubleSide, roughness: 0.45 }));
    f.position.set(x, y, 0.09); f.userData.bunt = k; g.add(f);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export function setFestGates(list, fresh = false) {
  const want = new Set(list || []);
  for (const [i, g] of gates) if (!want.has(i)) { ctx.groups.bld.remove(g); gates.delete(i); }
  for (const i of want) {
    if (gates.has(i)) continue;
    const g = buildGate();
    g.position.copy(tp(i, 0, 0.06, TH)); g.rotation.y = faceNear(i);
    g.userData.t0 = fresh ? performance.now() : 0;
    ctx.groups.bld.add(g); gates.set(i, g);
  }
}

function updateGates(t, now) {
  for (const g of gates.values()) {
    if (g.userData.t0) { const k = Math.min(1, (now - g.userData.t0) / 800); g.scale.set(1, Math.max(0.01, ease.outBack(k)), 1); if (k >= 1) g.userData.t0 = 0; }
    g.children.forEach((o) => {
      if (o.userData.bunt != null) o.rotation.x = Math.sin(t * 5 + o.userData.bunt) * 0.35;
      else if (o.userData.swing) o.rotation.z = Math.sin(t * 1.6 + o.userData.swing) * 0.08;
    });
  }
}

// ======================= 4 tượng đài góc Blender GLB theo chủ đề =======================
const CORNER_SPECS = [
  { tile: 0, file: 'corner_start.glb', s: 0.16, sc: 0.76, spin: 'start' },
  { tile: 8, file: 'corner_island.glb', s: 0.21, sc: 0.72, spin: null },
  { tile: 16, file: 'corner_festival.glb', s: 0.19, sc: 0.74, spin: null },
  { tile: 24, file: 'corner_airport.glb', s: 0.19, sc: 0.80, spin: 'airport' },
];

function mountCornerModel(slot, gl, Tm, night) {
  const m = styleEnvGlb(gl.scene.clone(true), Tm, night);
  m.scale.setScalar(slot.userData.sc);
  slot.add(m);
  const rings = [];
  m.traverse((o) => {
    if (o.name && o.name.includes('Astrolabe_Ring')) rings.push(o);
  });
  slot.userData.rings = rings;
}

const cornerMountQueue = [];
let cornerMountScheduled = false;
function enqueueCornerMount(fn) {
  cornerMountQueue.push(fn);
  if (cornerMountScheduled) return;
  cornerMountScheduled = true;
  const run = () => {
    cornerMountScheduled = false;
    const job = cornerMountQueue.shift();
    if (job) job();
    if (cornerMountQueue.length) {
      cornerMountScheduled = true;
      requestAnimationFrame(run);
    }
  };
  requestAnimationFrame(run);
}

function buildCorners() {
  if (corners) ctx.groups.board.remove(corners);
  corners = new THREE.Group(); corners.name = 'corners';
  corners.userData.slots = [];
  const gen = ++cornersGen;
  const Tm = T;
  const night = Tm.id === 'midnight' || Tm.id === 'ocean' || Tm.id === 'cosmos';

  CORNER_SPECS.forEach((spec) => {
    const slot = new THREE.Group();
    slot.position.copy(tp(spec.tile, 0, spec.s, TH));
    slot.rotation.y = faceNear(spec.tile);
    slot.userData = { sc: spec.sc, spin: spec.spin, rings: [] };
    corners.add(slot);
    corners.userData.slots.push(slot);

    const cached = getEnvGlbSync(spec.file);
    if (cached) {
      enqueueCornerMount(() => {
        if (gen !== cornersGen) return;
        mountCornerModel(slot, cached, Tm, night);
      });
    } else {
      loadEnvGlb(spec.file).then((gl) => {
        if (!gl || gen !== cornersGen) return;
        enqueueCornerMount(() => {
          if (gen !== cornersGen) return;
          mountCornerModel(slot, gl, Tm, night);
        });
      });
    }
  });

  ctx.groups.board.add(corners);
}

function updateCorners(t) {
  if (!corners || !corners.userData.slots) return;
  const slots = corners.userData.slots;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const rings = slot.userData.rings;
    if (!rings || !rings.length) continue;
    if (slot.userData.spin === 'start') {
      for (let r = 0; r < rings.length; r++) {
        rings[r].rotation.y = t * (0.65 + r * 0.25);
        rings[r].rotation.z = Math.sin(t * 0.55 + r) * 0.16;
      }
    } else if (slot.userData.spin === 'airport') {
      for (let r = 0; r < rings.length; r++) {
        rings[r].rotation.y = -t * (0.85 + r * 0.2);
        rings[r].rotation.x = 0.22 + Math.sin(t * 0.7 + r) * 0.14;
      }
    }
  }
}

// ======================= theme + vòng lặp =======================
export function setBoardTheme(Tm) {
  if (!Tm) return;
  if (T && T.id === Tm.id) return;
  T = Tm;
  const pf = ensurePerf();
  if (pf) pf.activeTheme = Tm.id || 'midnight';
  buildBase(); syncGravityHalo(Tm); buildCourt(); buildLamps(); buildCorners();
  tiles.forEach((Ti, i) => { Ti.body.material.color.set(T.tileSide); queueTileDraw(i); });
}
export function updateBoard(t, dt, now) {
  if (!T) return;
  updateBulbs(t); updateGravityHalo(t, dt); updateTiles(t, dt); updateLamps(t); updateGates(t, now); updateCorners(t);
}
export const BASE = { E, E2, Y1, Y2 };
