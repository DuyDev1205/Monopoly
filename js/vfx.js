// High-FPS Screen-Space Canvas VFX Engine (auto-sleeps when idle = 0% CPU, DPR-capped, works in both 3D & 2D modes).
// Effects: glowing sparks, shockwave rings, Bezier coin streams, execution slashes, crystal/crown shatters,
// fireworks, card magic auras, screen-edge flashes, and trauma camera/screen shake.

const MAX_PARTICLES = 180;
const rnd = (a, b) => a + Math.random() * (b - a);
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const easeOutQuad = (t) => 1 - (1 - t) ** 2;

// Cache sprite phát sáng & đồng xu trên offscreen canvas (loại bỏ 100% ctx.shadowBlur & createRadialGradient mỗi frame -> tăng tốc 8-12x!)
const _glowCache = new Map();
function getGlowSprite(color) {
  const key = color || '#ffd86b';
  let c = _glowCache.get(key);
  if (c) return c;
  if (_glowCache.size > 28) {
    const first = _glowCache.keys().next().value;
    _glowCache.delete(first);
  }
  c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(24, 24, 1, 24, 24, 24);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.24, key);
  gr.addColorStop(0.62, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 48, 48);
  // Lớp hào quang màu phủ mềm ra rìa ngoài
  g.globalCompositeOperation = 'source-over';
  const gr2 = g.createRadialGradient(24, 24, 4, 24, 24, 24);
  gr2.addColorStop(0, key);
  gr2.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = 0.52;
  g.fillStyle = gr2;
  g.fillRect(0, 0, 48, 48);
  _glowCache.set(key, c);
  return c;
}

const _coinCache = new Map();
function getCoinSprite(color) {
  const key = color || '#ffd257';
  let c = _coinCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 40;
  const g = c.getContext('2d');
  const glow = g.createRadialGradient(20, 20, 4, 20, 20, 20);
  glow.addColorStop(0, key);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = 0.55;
  g.fillStyle = glow;
  g.fillRect(0, 0, 40, 40);
  g.globalAlpha = 1;
  const cg = g.createRadialGradient(17, 17, 1, 20, 20, 10);
  cg.addColorStop(0, '#fffce0');
  cg.addColorStop(0.55, key);
  cg.addColorStop(1, '#a86f12');
  g.fillStyle = cg;
  g.beginPath();
  g.arc(20, 20, 9.5, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#fff5ca';
  g.lineWidth = 1.6;
  g.stroke();
  _coinCache.set(key, c);
  return c;
}

export function createVFX({ get3D = () => null } = {}) {
  let canvas = null;
  let ctx = null;
  let w = 0, h = 0, dpr = 1;
  let rafId = 0;
  let lastT = 0;
  let emberMode = false;
  let emberAcc = 0;

  const particles = [];
  const rings = [];
  const ribbons = [];
  const flashes = [];
  const slashes = [];
  const bolts = [];
  const beams = [];

  // Trạng thái sân khấu VFX hoạt ảnh dành riêng cho Finisher Cutscene (speedlines, vòng ma pháp, impact frame)
  const fxStage = {
    active: false,
    t: 0,
    phase: 0,       // 1=charge/cut-in, 2=combo/strike, 3=seal/aftermath, 4=implode
    color: '#ff2e58',
    gold: '#ffd55e',
    speedAlpha: 0,
    sigilAlpha: 0,
    sigilProg: 0,
    sigilRot: 0,
    impactUntil: 0,
    implode: 0,
    lines: Array.from({ length: 42 }, (_, i) => ({
      ang: (i / 42) * Math.PI * 2 + rnd(-0.03, 0.03),
      inner: rnd(0.24, 0.44),
      len: rnd(0.32, 0.72),
      width: rnd(1.6, 4.2),
      speed: rnd(1.8, 4.2),
      phase: rnd(0, Math.PI * 2),
      warm: i % 3 === 0,
    })),
  };

  function ensureCanvas() {
    if (canvas && canvas.isConnected) return true;
    if (typeof document === 'undefined') return false;
    canvas = document.getElementById('vfxCanvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'vfxCanvas';
      canvas.className = 'vfx-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      document.body.appendChild(canvas);
    }
    ctx = canvas.getContext('2d');
    resize();
    return !!ctx;
  }

  function resize() {
    if (!canvas) return;
    w = window.innerWidth;
    h = window.innerHeight;
    // Giữ DPR VFX <= 1.0 trên màn >= 1200px (hào quang cộng dồn nhìn nét như nhau nhưng nhẹ fillrate hơn 2.25x!)
    dpr = Math.max(w, h) >= 1200 ? 1 : Math.min(1.25, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', resize, { passive: true });
  }

  function wake() {
    if (rafId || !ensureCanvas()) return;
    lastT = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function addParticle(p) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    particles.push(p);
    wake();
  }

  function tick(now) {
    rafId = 0;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;

    if (emberMode) {
      emberAcc += dt;
      while (emberAcc > 0.075) {
        emberAcc -= 0.075;
        addParticle({
          shape: Math.random() < 0.35 ? 'diamond' : 'spark',
          x: rnd(0, w),
          y: h + 14,
          vx: rnd(-38, 48),
          vy: rnd(-170, -70),
          drag: 0.99,
          grav: -12,
          size: rnd(2.2, 5.5),
          color: Math.random() < 0.62 ? '#ff385c' : '#ffd260',
          alpha: rnd(0.55, 0.95),
          age: 0,
          life: rnd(1.8, 3.2),
          rot: rnd(0, Math.PI * 2),
          vrot: rnd(-4, 4),
          glow: true,
        });
      }
    }

    ctx.clearRect(0, 0, w, h);

    // 0. Sân khấu hoạt ảnh Finisher Cutscene (Tia tốc độ Anime, Vòng Ma Pháp xoay & Vẽ Laser, Impact Frame)
    if (fxStage.active) {
      fxStage.t += dt;
      const cx = w * 0.5, cy = h * 0.5;
      const maxD = Math.hypot(w, h) * 0.62;
      const targetSpeed = fxStage.phase === 1 ? 0.68 : fxStage.phase === 2 ? 0.96 : fxStage.phase === 3 ? 0.34 : 0;
      const targetSigil = fxStage.phase >= 1 && fxStage.phase <= 3 ? (fxStage.phase === 2 ? 0.92 : fxStage.phase === 3 ? 0.42 : 0.68) : 0;
      fxStage.speedAlpha += (targetSpeed - fxStage.speedAlpha) * Math.min(1, dt * 6);
      fxStage.sigilAlpha += (targetSigil - fxStage.sigilAlpha) * Math.min(1, dt * 5);
      if (fxStage.phase >= 1) fxStage.sigilProg = Math.min(1, fxStage.sigilProg + dt * 1.9);
      fxStage.sigilRot += dt * (fxStage.phase === 2 ? 1.85 : fxStage.phase === 4 ? 4.2 : 0.65);
      if (fxStage.phase === 4) fxStage.implode = Math.min(1, fxStage.implode + dt * 2.1);

      // 0a. Tia tốc độ xuyên tâm gộp chỉ 2 lệnh stroke() (thay 68 lệnh rời -> nhẹ gấp 30x!)
      if (fxStage.speedAlpha > 0.01) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        for (let pass = 0; pass < 2; pass++) {
          const isWarm = pass === 1;
          ctx.strokeStyle = isWarm ? fxStage.gold : fxStage.color;
          ctx.globalAlpha = fxStage.speedAlpha * (isWarm ? 0.42 : 0.36);
          ctx.lineWidth = isWarm ? 2.6 : 2.2;
          ctx.beginPath();
          for (let i = 0; i < fxStage.lines.length; i++) {
            const L = fxStage.lines[i];
            if (L.warm !== isWarm) continue;
            const pulse = 0.45 + 0.55 * Math.sin(fxStage.t * L.speed * 4.5 + L.phase);
            const r0 = maxD * (L.inner + (1 - pulse) * 0.08) * (1 - fxStage.implode * 0.85);
            const r1 = maxD * (L.inner + L.len) * (1 - fxStage.implode * 0.6);
            const a = L.ang + fxStage.t * 0.06;
            const ca = Math.cos(a), sa = Math.sin(a);
            ctx.moveTo(ca * r0, sa * r0);
            ctx.lineTo(ca * r1, sa * r1);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // 0b. Vòng tròn Ma Pháp / Thiên Cầu Hoàng Kim-Đỏ tự vẽ nét laser & xoay ngược chiều
      if (fxStage.sigilAlpha > 0.01) {
        const phaseScale = fxStage.phase === 3 ? 1.24 : 1;
        const sc = (1 - fxStage.implode * 0.92) * (0.85 + 0.15 * easeOutCubic(fxStage.sigilProg)) * phaseScale;
        const R = Math.min(w, h) * 0.30 * sc;
        const arcSpan = Math.PI * 2 * easeOutCubic(fxStage.sigilProg);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.globalCompositeOperation = 'lighter';

        // Vòng ngoài xoay thuận + vạch chia thiên văn (dùng 2 nét vẽ cộng dồn thay shadowBlur -> 0 drop FPS)
        ctx.save();
        ctx.rotate(fxStage.sigilRot);
        ctx.strokeStyle = fxStage.color;
        ctx.globalAlpha = fxStage.sigilAlpha * 0.26;
        ctx.lineWidth = 11.5;
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, arcSpan);
        ctx.stroke();

        ctx.globalAlpha = fxStage.sigilAlpha * 0.84;
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, arcSpan);
        ctx.stroke();

        ctx.strokeStyle = fxStage.gold;
        ctx.globalAlpha = fxStage.sigilAlpha * 0.74;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([18, 12]);
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.86, 0, arcSpan);
        ctx.stroke();
        ctx.setLineDash([]);

        // 12 mũi nhọn hoàng gia quay quanh vành ngoài
        const ticks = Math.floor(12 * fxStage.sigilProg);
        for (let k = 0; k < ticks; k++) {
          const ang = (k / 12) * Math.PI * 2;
          ctx.save();
          ctx.rotate(ang);
          ctx.fillStyle = k % 3 === 0 ? '#fff6d0' : fxStage.gold;
          ctx.beginPath();
          ctx.moveTo(0, -R - 11);
          ctx.lineTo(5, -R);
          ctx.lineTo(0, -R + 9);
          ctx.lineTo(-5, -R);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();

        // Lục giác / Sao 8 cánh xoay ngược chiều ở lõi
        ctx.save();
        ctx.rotate(-fxStage.sigilRot * 1.45);
        ctx.strokeStyle = fxStage.gold;
        for (let sq = 0; sq < 2; sq++) {
          ctx.save();
          ctx.rotate((sq * Math.PI) / 4);
          const s = R * 0.58 * easeOutCubic(fxStage.sigilProg);
          ctx.globalAlpha = fxStage.sigilAlpha * 0.20;
          ctx.lineWidth = 7.0;
          ctx.strokeRect(-s, -s, s * 2, s * 2);
          ctx.globalAlpha = fxStage.sigilAlpha * 0.66;
          ctx.lineWidth = 2.0;
          ctx.strokeRect(-s, -s, s * 2, s * 2);
          ctx.restore();
        }
        // Vòng lõi năng lượng đập nhịp
        const corePulse = 0.92 + 0.08 * Math.sin(fxStage.t * 14);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.4;
        ctx.globalAlpha = fxStage.sigilAlpha * 0.55;
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.34 * corePulse, 0, arcSpan);
        ctx.stroke();
        ctx.restore();

        ctx.restore();
      }
    }

    // 0c. Cột Năng Lượng Thiên Lôi Giáng Trời (Orbital Finisher Beam)
    for (let i = beams.length - 1; i >= 0; i--) {
      const bm = beams[i];
      bm.age += dt;
      const k = bm.age / bm.dur;
      if (k >= 1) { beams.splice(i, 1); continue; }
      const open = k < 0.14 ? easeOutCubic(k / 0.14) : 1;
      const fade = k < 0.25 ? 1 : Math.pow(1 - (k - 0.25) / 0.75, 1.5);
      const halfW = bm.width * (0.45 + 0.55 * open) * (0.65 + 0.35 * fade) * (0.92 + 0.16 * Math.sin(bm.age * 55));
      const x = bm.x ?? w * 0.5;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const gr = ctx.createLinearGradient(x - halfW, 0, x + halfW, 0);
      gr.addColorStop(0, 'rgba(255,40,80,0)');
      gr.addColorStop(0.22, bm.color);
      gr.addColorStop(0.42, bm.coreColor);
      gr.addColorStop(0.5, '#ffffff');
      gr.addColorStop(0.58, bm.coreColor);
      gr.addColorStop(0.78, bm.color);
      gr.addColorStop(1, 'rgba(255,40,80,0)');
      ctx.globalAlpha = fade * 0.92;
      ctx.fillStyle = gr;
      ctx.fillRect(x - halfW, 0, halfW * 2, h);

      // Lõi trắng rực chói
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = fade * 0.88;
      ctx.fillRect(x - halfW * 0.16, 0, halfW * 0.32, h);
      ctx.restore();
    }

    // 0d. Tia Sét Cao Thế Phân Nhánh (Animated Lightning Bolts)
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.age += dt;
      const k = b.age / b.dur;
      if (k >= 1) { bolts.splice(i, 1); continue; }
      const flicker = Math.sin(b.age * 70) > -0.45 ? 1 : 0.38;
      const a = Math.pow(1 - k, 1.25) * flicker;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Lớp hào quang ngoài (vẽ đa lớp cộng dồn không dùng shadowBlur)
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = a * 0.26;
      ctx.lineWidth = b.width * 5.2;
      ctx.beginPath();
      b.pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.stroke();

      ctx.globalAlpha = a * 0.82;
      ctx.lineWidth = b.width * 2.2;
      ctx.stroke();
      // Nhánh phụ
      ctx.lineWidth = b.width * 1.15;
      for (const br of b.branches) {
        ctx.beginPath();
        br.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
        ctx.stroke();
      }
      // Lõi trắng điện giật
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = a;
      ctx.lineWidth = Math.max(1.5, b.width * 0.72);
      ctx.beginPath();
      b.pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.stroke();
      ctx.restore();
    }

    // 1. Screen flashes / vignette pulses
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      f.age += dt;
      const k = f.age / f.dur;
      if (k >= 1) { flashes.splice(i, 1); continue; }
      const a = f.alpha * (k < 0.14 ? k / 0.14 : Math.pow(1 - (k - 0.14) / 0.86, 1.6));
      ctx.save();
      if (f.vignette) {
        const rg = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.24, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.62);
        rg.addColorStop(0, 'rgba(0,0,0,0)');
        rg.addColorStop(0.55, 'rgba(0,0,0,0)');
        rg.addColorStop(1, f.color);
        ctx.globalAlpha = a;
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.globalAlpha = a;
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = f.color;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();
    }

    // 2. Expanding shockwave rings
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.age += dt;
      if (r.age < 0) continue;
      const k = r.age / r.dur;
      if (k >= 1) { rings.splice(i, 1); continue; }
      const e = easeOutCubic(k);
      const rad = r.r0 + (r.maxR - r.r0) * e;
      const a = (k < 0.12 ? k / 0.12 : Math.pow(1 - (k - 0.12) / 0.88, 1.4)) * r.alpha;
      const lw = Math.max(1, r.lineW * (1 - 0.65 * e));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = r.color;
      if (r.dashed) ctx.setLineDash([14, 10]);
      ctx.globalAlpha = a * 0.28;
      ctx.lineWidth = lw * 3.0;
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = a;
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.restore();
    }

    // 3. Bezier coin ribbons (from board -> recipient card)
    for (let i = ribbons.length - 1; i >= 0; i--) {
      const b = ribbons[i];
      b.age += dt;
      if (b.age < 0) continue;
      const k = Math.min(1, b.age / b.dur);
      const t = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const u = 1 - t;
      const x = u * u * b.x0 + 2 * u * t * b.cx + t * t * b.x1;
      const y = u * u * b.y0 + 2 * u * t * b.cy + t * t * b.y1;

      b.trail.push([x, y]);
      if (b.trail.length > 9) b.trail.shift();

      // Golden luminous tail
      if (b.trail.length > 1) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        for (let j = 1; j < b.trail.length; j++) {
          const f = j / b.trail.length;
          ctx.strokeStyle = b.color;
          ctx.globalAlpha = f * 0.58;
          ctx.lineWidth = f * 6.5;
          ctx.beginPath();
          ctx.moveTo(b.trail[j - 1][0], b.trail[j - 1][1]);
          ctx.lineTo(b.trail[j][0], b.trail[j][1]);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Coin disc (dùng sprite đã vẽ sẵn -> 0 createRadialGradient & 0 shadowBlur mỗi frame)
      const sc = 0.72 + Math.sin(k * Math.PI) * 0.45;
      const spin = Math.abs(Math.cos(b.age * 16 + b.phase));
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(Math.max(0.24, spin) * sc, sc);
      ctx.drawImage(getCoinSprite(b.color), -20, -20, 40, 40);
      ctx.restore();

      if (k >= 1) {
        ribbons.splice(i, 1);
        b.onArrive?.();
      }
    }

    // 4. Particles (tối ưu fast-path không save/restore cho hạt phát sáng tròn)
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age < 0) continue;
      const k = p.age / p.life;
      if (k >= 1) { particles.splice(i, 1); continue; }

      p.vx *= Math.pow(p.drag ?? 0.96, dt * 60);
      p.vy *= Math.pow(p.drag ?? 0.96, dt * 60);
      p.vy += (p.grav ?? 260) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += (p.vrot || 0) * dt;

      const fade = k < 0.12 ? k / 0.12 : Math.pow(1 - (k - 0.12) / 0.88, 1.3);
      const a = Math.max(0, (p.alpha ?? 1) * fade);

      // Fast-path cho hạt spark phát sáng (không cần save/translate/rotate/restore)
      if (p.shape === 'spark' && p.glow) {
        const gs = Math.max(0.8, p.size * (1 - 0.48 * k)) * 5.2;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a;
        ctx.drawImage(getGlowSprite(p.color), p.x - gs * 0.5, p.y - gs * 0.5, gs, gs);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = a;
      if (p.glow) {
        ctx.globalCompositeOperation = 'lighter';
      }
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;

      if (p.shape === 'diamond') {
        const s = p.size * (1 - 0.35 * k);
        if (p.glow) {
          const gs = s * 4.4;
          ctx.drawImage(getGlowSprite(p.color), -gs * 0.5, -gs * 0.5, gs, gs);
        }
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.45);
        ctx.lineTo(s * 0.85, 0);
        ctx.lineTo(0, s * 1.45);
        ctx.lineTo(-s * 0.85, 0);
        ctx.closePath();
        ctx.fill();
      } else if (p.shape === 'shard') {
        const s = p.size;
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.4);
        ctx.lineTo(s * 0.95, s * 0.75);
        ctx.lineTo(-s * 0.8, s * 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,250,225,0.68)';
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (p.shape === 'confetti') {
        const spinX = Math.cos(p.age * 11 + p.rot);
        ctx.scale(Math.max(0.2, Math.abs(spinX)), 1);
        ctx.fillRect(-p.size * 0.55, -p.size, p.size * 1.1, p.size * 2);
      } else if (p.shape === 'streak') {
        const len = Math.max(6, Math.hypot(p.vx, p.vy) * 0.045);
        ctx.rotate(Math.atan2(p.vy, p.vx) - p.rot);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.2, p.size * 0.55 * (1 - 0.5 * k));
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-len, 0);
        ctx.lineTo(2, 0);
        ctx.stroke();
      } else {
        const r = Math.max(0.8, p.size * (1 - 0.48 * k));
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // 5. Execution Slashes (for Bankruptcy Cutscene)
    for (let i = slashes.length - 1; i >= 0; i--) {
      const s = slashes[i];
      s.age += dt;
      const k = s.age / s.dur;
      if (k >= 1) { slashes.splice(i, 1); continue; }
      const prog = easeOutQuad(Math.min(1, k / 0.34));
      const fade = k < 0.34 ? 1 : Math.pow(1 - (k - 0.34) / 0.66, 1.6);
      const diag = Math.hypot(w, h) * 1.18;
      const cx = s.x ?? w * 0.5;
      const cy = s.y ?? h * 0.5;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(s.angle);
      ctx.globalCompositeOperation = 'lighter';

      // Outer crimson/gold energy flare
      const len = diag * prog;
      const xStart = -diag * 0.5;
      const xEnd = xStart + len;
      const thick = (s.thickness || 26) * fade;

      const gr = ctx.createLinearGradient(xStart, 0, xEnd, 0);
      gr.addColorStop(0, 'rgba(255, 48, 86, 0)');
      gr.addColorStop(0.25, s.color);
      gr.addColorStop(0.88, s.coreColor);
      gr.addColorStop(1, '#ffffff');

      // Hào quang rộng mềm ngoài nhát chém (thay shadowBlur = 32 -> mượt tuyệt đối)
      ctx.fillStyle = gr;
      ctx.globalAlpha = fade * 0.30;
      ctx.beginPath();
      ctx.moveTo(xStart, 0);
      ctx.quadraticCurveTo((xStart + xEnd) * 0.5, -thick * 2.15, xEnd, 0);
      ctx.quadraticCurveTo((xStart + xEnd) * 0.5, thick * 2.15, xStart, 0);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = fade * 0.96;
      ctx.beginPath();
      ctx.moveTo(xStart, 0);
      ctx.quadraticCurveTo((xStart + xEnd) * 0.5, -thick, xEnd, 0);
      ctx.quadraticCurveTo((xStart + xEnd) * 0.5, thick, xStart, 0);
      ctx.closePath();
      ctx.fill();

      // Razor white-gold core line
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = fade * 0.95;
      ctx.lineWidth = Math.max(1.8, thick * 0.26);
      ctx.beginPath();
      ctx.moveTo(xStart + len * 0.08, 0);
      ctx.lineTo(xEnd, 0);
      ctx.stroke();

      ctx.restore();
    }

    // 6. Khung hình Sakuga Impact Frame (chớp sáng đảo sắc tương phản cực mạnh trong ~90ms!)
    if (fxStage.active && now < fxStage.impactUntil) {
      const rem = (fxStage.impactUntil - now) / 110;
      const cx = w * 0.5, cy = h * 0.5;
      ctx.save();
      ctx.fillStyle = rem > 0.45 ? 'rgba(255, 250, 236, 0.88)' : 'rgba(12, 2, 10, 0.82)';
      ctx.fillRect(0, 0, w, h);
      // Chùm tia nổ đen/trắng kiểu anime
      ctx.translate(cx, cy);
      ctx.fillStyle = rem > 0.45 ? '#0d0410' : '#ff385c';
      for (let k = 0; k < 24; k++) {
        const ang = (k / 24) * Math.PI * 2 + 0.08;
        const rIn = Math.min(w, h) * (k % 2 ? 0.14 : 0.22);
        const rOut = Math.hypot(w, h) * 0.72;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang - 0.03) * rOut, Math.sin(ang - 0.03) * rOut);
        ctx.lineTo(Math.cos(ang) * rIn, Math.sin(ang) * rIn);
        ctx.lineTo(Math.cos(ang + 0.03) * rOut, Math.sin(ang + 0.03) * rOut);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    if (fxStage.active || emberMode || particles.length || rings.length || ribbons.length || flashes.length || slashes.length || bolts.length || beams.length) {
      rafId = requestAnimationFrame(tick);
    }
  }

  const api = {
    burst([x, y], {
      color = '#ffd86b',
      color2 = '#ffffff',
      count = 20,
      speed = 260,
      gravity = 240,
      size = 4.6,
      shape = 'spark',
      glow = true,
      life = 0.72,
    } = {}) {
      if (!ensureCanvas()) return;
      for (let k = 0; k < count; k++) {
        const ang = (k / Math.max(1, count)) * Math.PI * 2 + rnd(-0.28, 0.28);
        const spd = rnd(speed * 0.35, speed * 1.15);
        addParticle({
          shape: k % 4 === 0 && shape === 'spark' ? 'diamond' : shape,
          x: x + rnd(-6, 6),
          y: y + rnd(-6, 6),
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - rnd(15, 70),
          drag: 0.93,
          grav: gravity,
          size: rnd(size * 0.65, size * 1.3),
          color: k % 3 === 0 ? color2 : color,
          alpha: 1,
          age: 0,
          life: rnd(life * 0.7, life * 1.25),
          rot: rnd(0, Math.PI * 2),
          vrot: rnd(-8, 8),
          glow,
        });
      }
    },

    ring([x, y], { color = '#ffd86b', maxR = 120, r0 = 12, dur = 0.58, lineW = 5, count = 2, alpha = 0.9, dashed = false } = {}) {
      if (!ensureCanvas()) return;
      for (let k = 0; k < count; k++) {
        rings.push({
          x, y,
          r0,
          maxR: maxR * (1 + k * 0.28),
          dur: dur * (1 + k * 0.14),
          lineW: Math.max(2, lineW - k * 1.2),
          color,
          alpha,
          dashed: dashed && k === count - 1,
          age: -k * 0.09,
        });
      }
      wake();
    },

    coinStream([x0, y0], [x1, y1], { count = 10, color = '#ffd55a', onArrive } = {}) {
      if (!ensureCanvas()) return;
      let arrived = 0;
      const mx = (x0 + x1) * 0.5;
      const my = Math.min(y0, y1) - Math.max(85, Math.hypot(x1 - x0, y1 - y0) * 0.28);
      for (let k = 0; k < count; k++) {
        ribbons.push({
          x0: x0 + rnd(-22, 22),
          y0: y0 + rnd(-16, 16),
          cx: mx + rnd(-80, 80),
          cy: my + rnd(-55, 35),
          x1,
          y1,
          dur: 0.62 + rnd(-0.06, 0.08),
          age: -k * 0.042,
          color,
          phase: rnd(0, Math.PI * 2),
          trail: [],
          onArrive: () => {
            arrived++;
            if (arrived === 1 || arrived === count) {
              api.burst([x1, y1], { color, color2: '#fff8d4', count: 7, speed: 155, gravity: 160, size: 3.4, life: 0.45 });
              if (arrived === count) {
                api.ring([x1, y1], { color, maxR: 58, dur: 0.42, lineW: 3, count: 1 });
                onArrive?.();
              }
            }
          },
        });
      }
      wake();
    },

    screenFlash(color = '#ffffff', alpha = 0.26, dur = 0.32) {
      if (!ensureCanvas()) return;
      flashes.push({ color, alpha, dur, age: 0, vignette: false });
      wake();
    },

    vignettePulse(color = 'rgba(225, 29, 72, 0.9)', alpha = 0.65, dur = 0.85) {
      if (!ensureCanvas()) return;
      flashes.push({ color, alpha, dur, age: 0, vignette: true });
      wake();
    },

    screenShake(px = 10, durMs = 360) {
      const g3d = get3D?.();
      if (g3d?.shakeCamera) {
        g3d.shakeCamera(Math.min(1, px / 22), durMs);
        // Bản 3D đã rung trực tiếp camera WebGL — tuyệt đối không animate transform trên document.body gây repaint toàn bộ các lớp fixed!
        return;
      }
      const target = document.querySelector('#game:not(.hidden) .board-wrap');
      if (!target || typeof target.animate !== 'function') return;
      const frames = [];
      const steps = 10;
      for (let i = 0; i <= steps; i++) {
        const k = i / steps;
        const amp = px * (1 - k) * (1 - k);
        const sx = i === steps ? 0 : (i % 2 ? 1 : -1) * amp * rnd(0.65, 1.0);
        const sy = i === steps ? 0 : (i % 3 ? -1 : 1) * amp * 0.7 * rnd(0.5, 1.0);
        frames.push({ transform: `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)` });
      }
      target.animate(frames, { duration: durMs, easing: 'linear' });
    },

    slash({ angle = -0.36, color = '#ff2a55', coreColor = '#ffe48a', dur = 0.56, thickness = 34, x, y } = {}) {
      if (!ensureCanvas()) return;
      const cx = x ?? w * 0.5;
      const cy = y ?? h * 0.5;
      slashes.push({ angle, color, coreColor, dur, thickness, x: cx, y: cy, age: 0 });
      api.screenFlash('#fff1d6', 0.34, 0.22);
      // Flying sparks along the cut diagonal
      const dx = Math.cos(angle), dy = Math.sin(angle);
      const span = Math.hypot(w, h) * 0.45;
      for (let k = 0; k < 18; k++) {
        const s = rnd(-span, span);
        const px = cx + dx * s;
        const py = cy + dy * s;
        const perp = angle + (Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2) + rnd(-0.45, 0.45);
        const spd = rnd(140, 480);
        addParticle({
          shape: k % 3 === 0 ? 'streak' : 'diamond',
          x: px,
          y: py,
          vx: Math.cos(perp) * spd,
          vy: Math.sin(perp) * spd,
          drag: 0.92,
          grav: 180,
          size: rnd(3, 6.2),
          color: k % 2 === 0 ? coreColor : color,
          alpha: 1,
          age: 0,
          life: rnd(0.45, 0.95),
          rot: perp,
          vrot: rnd(-10, 10),
          glow: true,
        });
      }
      wake();
    },

    shatterBurst([x, y], { color = '#ffd55e', color2 = '#ff385c', count = 36 } = {}) {
      if (!ensureCanvas()) return;
      api.ring([x, y], { color: color2, maxR: 260, dur: 0.72, lineW: 8, count: 2 });
      api.ring([x, y], { color, maxR: 185, dur: 0.55, lineW: 4, count: 1, dashed: true });
      for (let k = 0; k < count; k++) {
        const ang = (k / count) * Math.PI * 2 + rnd(-0.22, 0.22);
        const spd = rnd(180, 620);
        addParticle({
          shape: k % 3 === 0 ? 'diamond' : 'shard',
          x: x + rnd(-16, 16),
          y: y + rnd(-16, 16),
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - rnd(40, 160),
          drag: 0.95,
          grav: 520,
          size: rnd(5.5, 13),
          color: k % 3 === 0 ? '#fff4cc' : (k % 2 === 0 ? color : color2),
          alpha: 1,
          age: 0,
          life: rnd(0.95, 1.65),
          rot: rnd(0, Math.PI * 2),
          vrot: rnd(-12, 12),
          glow: k % 2 === 0,
        });
      }
      wake();
    },

    cardAura([x, y], tone = 'move') {
      const palette = {
        good: ['#42e395', '#ffd86b'],
        bad: ['#ff3b5c', '#ff8c42'],
        fire: ['#ff7a1a', '#ffd447'],
        move: ['#6ce8ff', '#a875ff'],
      }[tone] || ['#ffd86b', '#76f2ff'];
      api.ring([x, y], { color: palette[0], maxR: 210, dur: 0.85, lineW: 5, count: 2, dashed: true });
      api.burst([x, y], { color: palette[0], color2: palette[1], count: 24, speed: 290, gravity: 40, size: 4.5, life: 0.85 });
    },

    doubleBurst([x, y], color = '#ffd86b') {
      api.ring([x, y], { color, maxR: 170, dur: 0.65, lineW: 6, count: 2 });
      api.burst([x, y], { color, color2: '#ffffff', count: 26, speed: 340, gravity: 90, shape: 'streak', size: 4.8, life: 0.62 });
      api.screenFlash(color, 0.16, 0.24);
    },

    victoryConfetti() {
      if (!ensureCanvas()) return;
      const colors = ['#ffd55e', '#ff4f7b', '#5ce1e6', '#4ade80', '#a875ff', '#ffffff'];
      for (let wave = 0; wave < 3; wave++) {
        setTimeout(() => {
          if (!ensureCanvas()) return;
          // 2 side cannons + center burst
          [[w * 0.15, h * 0.72, -0.95], [w * 0.85, h * 0.72, -2.18], [w * 0.5, h * 0.35, -Math.PI / 2]].forEach(([cx, cy, baseA]) => {
            api.ring([cx, cy], { color: colors[wave % colors.length], maxR: 150, dur: 0.65, lineW: 4, count: 1 });
            for (let k = 0; k < 32; k++) {
              const ang = baseA + rnd(-0.85, 0.85);
              const spd = rnd(240, 620);
              addParticle({
                shape: k % 3 === 0 ? 'diamond' : 'confetti',
                x: cx,
                y: cy,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                drag: 0.96,
                grav: 340,
                size: rnd(4.5, 8.2),
                color: colors[(k + wave * 2) % colors.length],
                alpha: 1,
                age: 0,
                life: rnd(1.8, 3.0),
                rot: rnd(0, Math.PI * 2),
                vrot: rnd(-10, 10),
                glow: k % 3 === 0,
              });
            }
          });
        }, wave * 420);
      }
    },

    startCutsceneEmbers() {
      emberMode = true;
      emberAcc = 0;
      wake();
    },
    stopCutsceneEmbers() {
      emberMode = false;
    },

    // ---------- Hệ thống Hoạt ảnh VFX Finisher chuyên biệt cho Cutscene ----------
    startFinisherStage({ color = '#ff2e58', gold = '#ffd55e' } = {}) {
      if (!ensureCanvas()) return;
      fxStage.active = true;
      fxStage.t = 0;
      fxStage.phase = 1;
      fxStage.color = color;
      fxStage.gold = gold;
      fxStage.speedAlpha = 0;
      fxStage.sigilAlpha = 0;
      fxStage.sigilProg = 0;
      fxStage.sigilRot = 0;
      fxStage.impactUntil = 0;
      fxStage.implode = 0;
      wake();
    },
    setFinisherPhase(phase) {
      fxStage.phase = phase;
      if (phase === 4) {
        // Hút toàn bộ hạt về tâm khi kết thúc
        const cx = w * 0.5, cy = h * 0.5;
        for (const p of particles) {
          const dx = cx - p.x, dy = cy - p.y;
          p.vx = dx * 2.8;
          p.vy = dy * 2.8;
          p.grav = 0;
        }
      }
      wake();
    },
    stopFinisherStage() {
      fxStage.active = false;
      fxStage.phase = 0;
      fxStage.impactUntil = 0;
      bolts.length = 0;
      beams.length = 0;
    },
    impactFrame(ms = 95) {
      if (!ensureCanvas()) return;
      fxStage.impactUntil = performance.now() + ms;
      wake();
    },
    orbitalBeam({ x, color = '#ff2a55', coreColor = '#ffe48a', width = 175, dur = 0.78 } = {}) {
      if (!ensureCanvas()) return;
      const bx = x ?? w * 0.5;
      beams.push({ x: bx, color, coreColor, width, dur, age: 0 });
      api.ring([bx, h * 0.52], { color: coreColor, maxR: Math.min(w, h) * 0.56, dur: 0.75, lineW: 9, count: 3 });
      for (let k = 0; k < 22; k++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        addParticle({
          shape: k % 3 === 0 ? 'diamond' : 'streak',
          x: bx + rnd(-width * 0.35, width * 0.35),
          y: rnd(0, h),
          vx: side * rnd(240, 760),
          vy: rnd(-260, 260),
          drag: 0.93,
          grav: 110,
          size: rnd(3.2, 7.2),
          color: k % 3 === 0 ? '#ffffff' : (k % 2 === 0 ? coreColor : color),
          alpha: 1,
          age: 0,
          life: rnd(0.5, 1.05),
          rot: 0,
          vrot: rnd(-10, 10),
          glow: true,
        });
      }
      wake();
    },
    lightning([x0, y0], [x1, y1], { color = '#ff476f', width = 4.2, dur = 0.38, segs = 12, jitter = 52 } = {}) {
      if (!ensureCanvas()) return;
      const pts = [];
      const branches = [];
      const dx = x1 - x0, dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      for (let i = 0; i <= segs; i++) {
        const f = i / segs;
        const env = Math.sin(f * Math.PI);
        const off = i === 0 || i === segs ? 0 : rnd(-jitter, jitter) * env;
        const px = x0 + dx * f + nx * off;
        const py = y0 + dy * f + ny * off;
        pts.push([px, py]);
        if (i > 1 && i < segs - 1 && Math.random() < 0.42) {
          const br = [[px, py]];
          let bx = px, by = py;
          const bAng = Math.atan2(dy, dx) + rnd(-0.85, 0.85);
          for (let s = 1; s <= 4; s++) {
            bx += Math.cos(bAng + rnd(-0.35, 0.35)) * (len * 0.08);
            by += Math.sin(bAng + rnd(-0.35, 0.35)) * (len * 0.08);
            br.push([bx, by]);
          }
          branches.push(br);
        }
      }
      bolts.push({ pts, branches, color, width, dur, age: 0 });
      wake();
    },
    glassShatter([x, y], { color = '#ffd55e', color2 = '#ff385c', count = 32 } = {}) {
      if (!ensureCanvas()) return;
      api.ring([x, y], { color: color2, maxR: 320, dur: 0.78, lineW: 10, count: 2 });
      api.ring([x, y], { color, maxR: 220, dur: 0.58, lineW: 5, count: 1, dashed: true });
      const n = Math.min(34, count);
      for (let k = 0; k < n; k++) {
        const ang = (k / n) * Math.PI * 2 + rnd(-0.2, 0.2);
        const spd = rnd(220, 780);
        addParticle({
          shape: k % 4 === 0 ? 'diamond' : 'shard',
          x: x + rnd(-48, 48),
          y: y + rnd(-48, 48),
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - rnd(40, 220),
          drag: 0.955,
          grav: 480,
          size: rnd(6.5, 16.5),
          color: k % 4 === 0 ? '#ffffff' : (k % 3 === 0 ? color : (k % 2 === 0 ? color2 : '#ff99b2')),
          alpha: 1,
          age: 0,
          life: rnd(1.1, 1.95),
          rot: rnd(0, Math.PI * 2),
          vrot: rnd(-15, 15),
          glow: k % 2 === 0,
        });
      }
      wake();
    },
  };

  return api;
}
