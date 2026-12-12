// Hệ thống VFX 3D tối ưu hiệu năng (Zero shader recompile, tái sử dụng Geometry/Texture, giải phóng Material chuẩn).
// Cung cấp: sóng xung kích 3D, cổng dịch chuyển, bùng nổ hạt ánh sáng, cột năng lượng, vòng xoáy kết liễu phá sản.
import { THREE, ctx, TH, canvas, texOf, glowTex, ease, rnd, mixHex } from './core.js';
import { onFx } from './board.js';

const _geos = {};
function getGeo(key, factory) {
  return (_geos[key] ||= factory());
}

const _texs = {};
function shockwaveTex() {
  if (_texs.shock) return _texs.shock;
  const N = 256, c2 = N / 2;
  const [c, g] = canvas(N, N);
  const rg = g.createRadialGradient(c2, c2, 56, c2, c2, 124);
  rg.addColorStop(0.0, 'rgba(255,255,255,0)');
  rg.addColorStop(0.52, 'rgba(255,255,255,0.08)');
  rg.addColorStop(0.74, 'rgba(255,255,255,0.95)');
  rg.addColorStop(0.86, 'rgba(255,255,255,0.42)');
  rg.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, N, N);
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(c2, c2, 95, 0, Math.PI * 2);
  g.stroke();
  return (_texs.shock = texOf(c));
}

function vortexTex() {
  if (_texs.vortex) return _texs.vortex;
  const N = 256, c2 = N / 2;
  const [c, g] = canvas(N, N);
  g.translate(c2, c2);
  const rg = g.createRadialGradient(0, 0, 8, 0, 0, 122);
  rg.addColorStop(0.0, 'rgba(255,220,210,0.85)');
  rg.addColorStop(0.32, 'rgba(255,60,90,0.65)');
  rg.addColorStop(0.68, 'rgba(130,10,36,0.34)');
  rg.addColorStop(1.0, 'rgba(0,0,0,0)');
  g.fillStyle = rg;
  g.beginPath();
  g.arc(0, 0, 122, 0, Math.PI * 2);
  g.fill();

  for (let arm = 0; arm < 6; arm++) {
    g.save();
    g.rotate((arm * Math.PI * 2) / 6);
    g.strokeStyle = arm % 2 === 0 ? 'rgba(255,214,132,0.88)' : 'rgba(255,70,105,0.82)';
    g.lineWidth = arm % 2 === 0 ? 4.5 : 3.2;
    g.lineCap = 'round';
    g.beginPath();
    for (let s = 0; s <= 26; s++) {
      const k = s / 26;
      const r = 14 + k * 96;
      const a = k * 2.15;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (s === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    g.restore();
  }
  return (_texs.vortex = texOf(c));
}

function portalTex() {
  if (_texs.portal) return _texs.portal;
  const N = 256, c2 = N / 2;
  const [c, g] = canvas(N, N);
  g.translate(c2, c2);
  const rg = g.createRadialGradient(0, 0, 22, 0, 0, 122);
  rg.addColorStop(0.0, 'rgba(255,255,255,0)');
  rg.addColorStop(0.55, 'rgba(255,255,255,0.28)');
  rg.addColorStop(0.76, 'rgba(255,255,255,0.92)');
  rg.addColorStop(0.92, 'rgba(255,255,255,0.22)');
  rg.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.beginPath();
  g.arc(0, 0, 122, 0, Math.PI * 2);
  g.fill();

  g.strokeStyle = 'rgba(255,255,255,0.92)';
  g.lineWidth = 3;
  g.setLineDash([16, 10]);
  g.beginPath();
  g.arc(0, 0, 92, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);

  for (let i = 0; i < 8; i++) {
    g.save();
    g.rotate((i * Math.PI) / 4);
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    g.moveTo(0, -108);
    g.lineTo(6, -94);
    g.lineTo(0, -82);
    g.lineTo(-6, -94);
    g.closePath();
    g.fill();
    g.restore();
  }
  return (_texs.portal = texOf(c));
}

export function prewarmVfx3d() {
  const t1 = shockwaveTex();
  const t2 = vortexTex();
  const t3 = portalTex();
  getGeo('plane1', () => new THREE.PlaneGeometry(1, 1));
  getGeo('beamCyl', () => new THREE.CylinderGeometry(0.32, 0.36, 1, 20, 1, true));
  getGeo('debrisBox', () => new THREE.BoxGeometry(0.052, 0.036, 0.044));
  getGeo('shardOct', () => new THREE.OctahedronGeometry(0.055, 0));
  getGeo('strikeTorus', () => new THREE.TorusGeometry(0.95, 0.032, 8, 36));
  if (ctx.renderer?.initTexture) {
    try {
      ctx.renderer.initTexture(t1);
      ctx.renderer.initTexture(t2);
      ctx.renderer.initTexture(t3);
    } catch {}
  }
}

export function getSharedDebrisGeo() {
  return getGeo('debrisBox', () => new THREE.BoxGeometry(0.052, 0.036, 0.044));
}

export function getSharedBeamGeo() {
  return getGeo('beamCyl', () => new THREE.CylinderGeometry(0.32, 0.36, 1, 24, 1, true));
}

/** Chớp sáng thể tích thay thế hoàn toàn PointLight động (tránh biên dịch lại shader PBR gây giật hình!) */
export function impactFlash3d(pos, color = '#ffe59c', scale = 2.4, dur = 0.42) {
  if (!ctx.groups.fx || !pos) return;
  const mat = new THREE.SpriteMaterial({
    map: glowTex(),
    color,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sp = new THREE.Sprite(mat);
  sp.position.copy(pos);
  sp.scale.setScalar(scale * 0.45);
  sp.raycast = () => {};
  onFx(sp);
  ctx.groups.fx.add(sp);

  const t0 = performance.now();
  ctx.anims.add(() => {
    const a = (performance.now() - t0) / 1000 / dur;
    if (a >= 1) {
      ctx.groups.fx.remove(sp);
      mat.dispose();
      return false;
    }
    const e = ease.outCubic(a);
    sp.scale.setScalar(scale * (0.45 + e * 0.85));
    mat.opacity = Math.pow(1 - a, 1.55) * 0.95;
    return true;
  });
}

/** Vòng sóng xung kích 3D lan tỏa trên mặt bàn cờ */
export function shockwave3d(pos, { color = '#ffd86b', maxScale = 1.9, dur = 0.65, rings = 2, yOff = 0.028 } = {}) {
  if (!ctx.groups.fx || !pos) return;
  const planeGeo = getGeo('plane1', () => new THREE.PlaneGeometry(1, 1));
  for (let r = 0; r < rings; r++) {
    const delay = r * 110;
    const mat = new THREE.MeshBasicMaterial({
      map: shockwaveTex(),
      color: r % 2 === 0 ? color : mixHex(color, '#ffffff', 0.45),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(planeGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(pos.x, TH + yOff + r * 0.006, pos.z);
    mesh.scale.setScalar(0.18);
    mesh.renderOrder = 3;
    mesh.raycast = () => {};
    onFx(mesh);
    ctx.groups.fx.add(mesh);

    const born = performance.now() + delay;
    const targetSc = maxScale * (1 + r * 0.24);
    ctx.anims.add((_t, dt) => {
      const a = (performance.now() - born) / 1000 / dur;
      if (a < 0) return true;
      if (a >= 1) {
        ctx.groups.fx.remove(mesh);
        mat.dispose();
        return false;
      }
      const e = ease.outCubic(a);
      mesh.scale.setScalar(0.22 + e * targetSc);
      mesh.rotation.z += dt * (r % 2 ? -1.4 : 1.4);
      mat.opacity = (a < 0.14 ? a / 0.14 : Math.pow(1 - (a - 0.14) / 0.86, 1.35)) * 0.92;
      return true;
    });
  }
}

/** Cổng dịch chuyển năng lượng 3D khi bay Sân Bay / Cổng Không Gian */
export function warpPortal3d(pos, color = '#76f2ff', dur = 0.92) {
  if (!ctx.groups.fx || !pos) return;
  const planeGeo = getGeo('plane1', () => new THREE.PlaneGeometry(1, 1));
  const mat = new THREE.MeshBasicMaterial({
    map: portalTex(),
    color,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(planeGeo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(pos.x, TH + 0.032, pos.z);
  mesh.scale.setScalar(0.2);
  mesh.renderOrder = 3;
  mesh.raycast = () => {};
  onFx(mesh);
  ctx.groups.fx.add(mesh);

  const t0 = performance.now();
  ctx.anims.add((_t, dt) => {
    const a = (performance.now() - t0) / 1000 / dur;
    if (a >= 1) {
      ctx.groups.fx.remove(mesh);
      mat.dispose();
      return false;
    }
    const env = a < 0.22 ? ease.outBack(a / 0.22) : (a > 0.72 ? Math.max(0, 1 - (a - 0.72) / 0.28) : 1);
    mesh.scale.setScalar(0.15 + env * 1.35);
    mesh.rotation.z += dt * 2.8;
    mat.opacity = Math.min(1, env * 0.92);
    return true;
  });
  burst3d(pos, { color, color2: '#ffffff', count: 14, speed: 1.4, up: 2.3, size: 0.13 });
}

/** Chùm hạt phát sáng 3D gọn nhẹ có giải phóng tài nguyên tự động */
export function burst3d(pos, { color = '#ffe59c', color2 = '#ffffff', count = 16, speed = 1.25, up = 2.4, size = 0.14, gravity = 3.2 } = {}) {
  if (!ctx.groups.fx || !pos) return;
  for (let k = 0; k < count; k++) {
    const mat = new THREE.SpriteMaterial({
      map: glowTex(),
      color: k % 3 === 0 ? color2 : color,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sp = new THREE.Sprite(mat);
    const sz = rnd(size * 0.65, size * 1.35);
    sp.scale.setScalar(sz);
    sp.position.set(pos.x + rnd(-0.14, 0.14), pos.y + rnd(0.05, 0.22), pos.z + rnd(-0.14, 0.14));
    sp.raycast = () => {};
    onFx(sp);
    ctx.groups.fx.add(sp);

    const ang = (k / Math.max(1, count)) * Math.PI * 2 + rnd(-0.35, 0.35);
    const spd = rnd(speed * 0.45, speed * 1.2);
    let vx = Math.cos(ang) * spd;
    let vy = rnd(up * 0.45, up);
    let vz = Math.sin(ang) * spd;
    const life = rnd(0.65, 1.15);
    const t0 = performance.now();

    ctx.anims.add((_t, dt) => {
      const a = (performance.now() - t0) / 1000 / life;
      if (a >= 1) {
        ctx.groups.fx.remove(sp);
        mat.dispose();
        return false;
      }
      vy -= gravity * dt;
      vx *= 1 - dt * 1.2;
      vz *= 1 - dt * 1.2;
      sp.position.x += vx * dt;
      sp.position.y = Math.max(TH + 0.02, sp.position.y + vy * dt);
      sp.position.z += vz * dt;
      mat.opacity = Math.max(0, 1 - a) * (0.76 + 0.24 * Math.sin(a * 24));
      sp.scale.setScalar(sz * (1 - 0.55 * a));
      return true;
    });
  }
}

/** Vòng xoáy & mảnh vỡ linh hồn 3D khi người chơi bị kết liễu phá sản */
export function bankruptVortex3d(pos, playerColor = '#ff385c') {
  if (!ctx.groups.fx || !pos) return;
  const planeGeo = getGeo('plane1', () => new THREE.PlaneGeometry(1, 1));
  const shardGeo = getGeo('shardOct', () => new THREE.OctahedronGeometry(0.055, 0));

  // 1) Vòng xoáy tử thần đỏ-vàng quay mạnh dưới chân tượng
  const vMat = new THREE.MeshBasicMaterial({
    map: vortexTex(),
    color: '#ff3b5c',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const vortex = new THREE.Mesh(planeGeo, vMat);
  vortex.rotation.x = -Math.PI / 2;
  vortex.position.set(pos.x, TH + 0.036, pos.z);
  vortex.scale.setScalar(0.3);
  vortex.renderOrder = 3;
  vortex.raycast = () => {};
  onFx(vortex);
  ctx.groups.fx.add(vortex);

  const vt0 = performance.now();
  const vDur = 3.2;
  ctx.anims.add((_t, dt) => {
    const a = (performance.now() - vt0) / 1000 / vDur;
    if (a >= 1) {
      ctx.groups.fx.remove(vortex);
      vMat.dispose();
      return false;
    }
    const grow = a < 0.18 ? ease.outBack(a / 0.18) : (a > 0.78 ? Math.max(0, 1 - (a - 0.78) / 0.22) : 1);
    vortex.scale.setScalar(0.25 + grow * 2.15 + Math.sin(a * 26) * 0.08);
    vortex.rotation.z -= dt * (3.6 + (1 - a) * 2.2);
    vMat.opacity = Math.min(0.95, grow * 0.92);
    return true;
  });

  // 2) Sóng xung kích kép + chớp đỏ hoàng kim
  shockwave3d(pos, { color: '#ff385c', maxScale: 3.1, dur: 0.95, rings: 2 });
  impactFlash3d(pos.clone().setY(TH + 0.62), '#ff5268', 3.4, 0.65);

  // 3) Cột ánh sáng đỏ sẫm nuốt chửng quân cờ
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#ff2e55',
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const pillar = new THREE.Mesh(getSharedBeamGeo(), beamMat);
  pillar.position.set(pos.x, TH + 2.1, pos.z);
  pillar.scale.set(1.2, 4.2, 1.2);
  pillar.raycast = () => {};
  onFx(pillar);
  ctx.groups.fx.add(pillar);

  const bt0 = performance.now();
  ctx.anims.add((_t, dt) => {
    const a = (performance.now() - bt0) / 1000 / 2.2;
    if (a >= 1) {
      ctx.groups.fx.remove(pillar);
      beamMat.dispose();
      return false;
    }
    const env = a < 0.15 ? a / 0.15 : Math.pow(1 - (a - 0.15) / 0.85, 1.5);
    pillar.scale.set(0.75 + env * 1.1, 4.4, 0.75 + env * 1.1);
    pillar.rotation.y += dt * 2.4;
    beamMat.opacity = env * 0.42;
    return true;
  });

  // 4) 16 mảnh vỡ tinh thể gộp chung 1 InstancedMesh (1 draw-call duy nhất thay 24 mesh rời -> 0 khựng!)
  const SHARDS = 16;
  const shardColors = [new THREE.Color('#ff385c'), new THREE.Color('#ffd260'), new THREE.Color(playerColor || '#ff6b6b'), new THREE.Color('#6e1026')];
  const instMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.96 });
  const inst = new THREE.InstancedMesh(shardGeo, instMat, SHARDS);
  inst.raycast = () => {};
  onFx(inst);
  ctx.groups.fx.add(inst);

  const dummy = new THREE.Object3D();
  const sData = Array.from({ length: SHARDS }, (_, k) => {
    const ang = (k / SHARDS) * Math.PI * 2 + rnd(-0.25, 0.25);
    const spd = rnd(1.0, 2.7);
    inst.setColorAt(k, shardColors[k % shardColors.length]);
    return {
      x: pos.x + rnd(-0.18, 0.18), y: TH + rnd(0.25, 1.05), z: pos.z + rnd(-0.18, 0.18),
      vx: Math.cos(ang) * spd, vy: rnd(1.4, 3.6), vz: Math.sin(ang) * spd,
      rx: rnd(-9, 9), ry: rnd(-9, 9), ax: 0, ay: 0,
      sx: rnd(0.65, 1.5), sy: rnd(0.65, 1.6), sz: rnd(0.5, 1.2),
    };
  });
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

  const st0 = performance.now() + 260;
  const sLife = 1.85;
  ctx.anims.add((_t, dt) => {
    const a = (performance.now() - st0) / 1000 / sLife;
    if (a < 0) return true;
    if (a >= 1) {
      ctx.groups.fx.remove(inst);
      instMat.dispose();
      inst.dispose();
      return false;
    }
    for (let k = 0; k < SHARDS; k++) {
      const d = sData[k];
      d.vy -= 7.8 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y < TH + 0.03) {
        d.y = TH + 0.03;
        d.vy = Math.abs(d.vy) * 0.34;
        d.vx *= 0.62;
        d.vz *= 0.62;
      }
      d.ax += d.rx * dt;
      d.ay += d.ry * dt;
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(d.ax, d.ay, 0);
      dummy.scale.set(d.sx, d.sy, d.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(k, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    instMat.opacity = a > 0.7 ? (1 - a) / 0.3 : 0.96;
    return true;
  });

  // 5) Tro tàn & tia lửa đỏ bốc xoáy lên trời (gọn nhẹ)
  burst3d(pos.clone().setY(TH + 0.45), { color: '#ff425e', color2: '#ffd466', count: 10, speed: 1.8, up: 3.4, size: 0.17, gravity: 1.4 });
}

/** Đòn Thiên Lôi / Chùm Năng Lượng Kết Liễu 3D giáng thẳng từ trời xuống tượng trên bàn cờ */
export function orbitalStrike3d(pos, color = '#ff2e58') {
  if (!ctx.groups.fx || !pos) return;
  const beamGeo = getSharedBeamGeo();

  // Cột lõi trắng rực + vỏ năng lượng đỏ hoàng kim giáng từ cao xuống
  const outerMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: '#fff6d8',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const outer = new THREE.Mesh(beamGeo, outerMat);
  const core = new THREE.Mesh(beamGeo, coreMat);
  outer.position.set(pos.x, TH + 4.5, pos.z);
  core.position.set(pos.x, TH + 4.5, pos.z);
  outer.scale.set(1.6, 9.0, 1.6);
  core.scale.set(0.55, 9.0, 0.55);
  outer.raycast = () => {};
  core.raycast = () => {};
  onFx(outer);
  onFx(core);
  ctx.groups.fx.add(outer, core);

  // Vòng xích năng lượng 3D xoay quanh cột sét (dùng geometry đã prewarm)
  const torusGeo = getGeo('strikeTorus', () => new THREE.TorusGeometry(0.95, 0.032, 8, 36));
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#ffd55e',
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const rMesh = new THREE.Mesh(torusGeo, ringMat);
  rMesh.rotation.x = Math.PI / 2;
  rMesh.position.set(pos.x, TH + 0.18, pos.z);
  rMesh.raycast = () => {};
  onFx(rMesh);
  ctx.groups.fx.add(rMesh);

  shockwave3d(pos, { color: '#ffd55e', maxScale: 4.0, dur: 0.95, rings: 2 });
  impactFlash3d(pos.clone().setY(TH + 0.72), '#fff2cc', 4.4, 0.62);
  burst3d(pos.clone().setY(TH + 0.35), { color: '#ffd55e', color2: color, count: 12, speed: 2.6, up: 4.0, size: 0.2, gravity: 2.2 });

  const t0 = performance.now();
  const dur = 1.15;
  ctx.anims.add((_t, dt) => {
    const a = (performance.now() - t0) / 1000 / dur;
    if (a >= 1) {
      ctx.groups.fx.remove(outer, core, rMesh);
      outerMat.dispose();
      coreMat.dispose();
      ringMat.dispose();
      return false;
    }
    const env = a < 0.12 ? ease.outCubic(a / 0.12) : Math.pow(1 - (a - 0.12) / 0.88, 1.45);
    const flicker = 0.86 + 0.14 * Math.sin(a * 64);
    outer.scale.set(0.4 + env * 1.9, 9.5, 0.4 + env * 1.9);
    core.scale.set(0.12 + env * 0.75, 9.5, 0.12 + env * 0.75);
    outer.rotation.y += dt * 4.5;
    outerMat.opacity = env * 0.72 * flicker;
    coreMat.opacity = env * 0.95;

    rMesh.position.y = TH + 0.18 + ease.outCubic(a) * 2.8;
    rMesh.scale.setScalar(0.55 + ease.outCubic(a) * 2.2);
    rMesh.rotation.z += dt * 5.2;
    ringMat.opacity = env * 0.92;
    return true;
  });
}
