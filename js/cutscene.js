// Đạo diễn Cutscene VFX Finisher 4 Màn ("PHÁN QUYẾT PHÁ SẢN") — phong cách Anime/AAA Ultimate Animation.
// Màn 1: Cut-in Kẻ Kết Liễu + Vòng Ma Pháp Laser + Tia tốc độ 360°
// Màn 2: Khóa mục tiêu + Combo 3 Nhát Chém Năng Lượng + Tia Sét + Sakuga Impact Frame + Thiên Lôi Giáng Thế + Vỡ Kính & Vương Miện
// Màn 3: Chữ 3D "PHÁ SẢN" lao đập từng ký tự kèm vết chém rực sáng + Bảng Đối Chiếu Động
// Màn 4: Xoáy hút tan biến (Implosion) & trả camera 3D mượt về bàn cờ.

import { BOARD, mapMeta } from './data.js';
import { fmtFull } from './engine.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CRACK_SVG = `<svg class="cs-crack-svg" viewBox="0 0 240 240" aria-hidden="true">
  <g fill="none" stroke="rgba(255,244,226,0.92)" stroke-linecap="round" stroke-linejoin="round">
    <path d="M120 116 L78 56 L42 18 M78 56 L26 78" stroke-width="2.6"/>
    <path d="M120 116 L172 68 L220 26 M172 68 L210 114" stroke-width="2.4"/>
    <path d="M120 116 L164 174 L206 226 M164 174 L124 218" stroke-width="2.6"/>
    <path d="M120 116 L64 162 L18 206 M64 162 L84 220" stroke-width="2.2"/>
    <path d="M120 116 L126 24 M120 116 L16 126 M120 116 L226 138" stroke-width="1.6" opacity="0.8"/>
    <polygon points="120,116 78,56 126,24" fill="rgba(255,56,92,0.16)" stroke="none"/>
    <polygon points="120,116 172,68 210,114" fill="rgba(255,213,94,0.12)" stroke="none"/>
  </g>
</svg>`;

const CROWN_SVG = `<svg class="cs-crown-svg" viewBox="0 0 180 120" aria-hidden="true">
  <defs>
    <linearGradient id="csCrownGold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fff8d6"/>
      <stop offset="46%" stop-color="#f5c95c"/>
      <stop offset="100%" stop-color="#9e6414"/>
    </linearGradient>
  </defs>
  <g class="cs-crown-l">
    <path d="M22 92 L12 32 L54 60 L88 16 L86 92 Z" fill="url(#csCrownGold)" stroke="#fff4c4" stroke-width="2.4" stroke-linejoin="round"/>
    <circle cx="12" cy="27" r="6.5" fill="#fff6cc"/>
    <circle cx="52" cy="72" r="5.5" fill="#ff385c"/>
  </g>
  <g class="cs-crown-r">
    <path d="M92 16 L126 60 L168 32 L158 92 L94 92 Z" fill="url(#csCrownGold)" stroke="#fff4c4" stroke-width="2.4" stroke-linejoin="round"/>
    <circle cx="168" cy="27" r="6.5" fill="#fff6cc"/>
    <circle cx="90" cy="14" r="7.5" fill="#fff9db"/>
    <circle cx="128" cy="72" r="5.5" fill="#ff385c"/>
  </g>
  <rect class="cs-crown-base" x="22" y="92" width="136" height="15" rx="6" fill="url(#csCrownGold)" stroke="#fff2be" stroke-width="2.2"/>
</svg>`;

const CAUSE_TEXT = {
  rent: 'Đòn tiền thuê chí mạng',
  tax: 'Cưỡng chế thuế bắt buộc',
  repairs: 'Kiệt quệ phí bảo trì',
  card: 'Thẻ biến cố kết liễu',
  bank: 'Vỡ nợ · Ngân hàng tịch thu',
};

const TITLE_LETTERS = ['P', 'H', 'Á', ' ', 'S', 'Ả', 'N'];

export function createCutsceneManager({ audio, music, vfx, get3D, getAvatarHtml, isHumanSeat }) {
  let root = null;
  let activeCleanup = null;

  function ensureRoot() {
    if (root && root.isConnected) return root;
    root = document.getElementById('cutsceneLayer');
    if (!root) {
      root = document.createElement('div');
      root.id = 'cutsceneLayer';
      root.className = 'cs-layer hidden';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      document.body.appendChild(root);
    }
    return root;
  }

  function playBankruptCutscene(ev, state, { onTokenVanish } = {}) {
    if (activeCleanup) activeCleanup();
    const layer = ensureRoot();
    const players = state?.players || [];
    const victim = players[ev.pid];
    if (!victim) return Promise.resolve();

    const killer = Number.isInteger(ev.by) && ev.by >= 0 && ev.by !== ev.pid ? players[ev.by] : null;
    const isVictimHuman = isHumanSeat ? isHumanSeat(ev.pid, state) : !victim.bot;
    const mapId = state?.map || 'vn';
    const M = mapMeta(mapId);
    const tileName = Number.isInteger(ev.tile) && ev.tile >= 0 && BOARD[ev.tile] ? BOARD[ev.tile].name : '';
    const amount = Number(ev.amount) || 0;
    const causeLabel = CAUSE_TEXT[ev.cause] || (killer ? CAUSE_TEXT.rent : CAUSE_TEXT.bank);
    const lostCount = Array.isArray(ev.lostTiles) ? ev.lostTiles.length : 0;
    const aliveLeft = Number.isInteger(ev.aliveLeft) ? ev.aliveLeft : players.filter((p) => !p.out).length;
    const roundNum = ev.round || state?.round || 1;
    const victimAv = getAvatarHtml ? getAvatarHtml(ev.pid, state, 'shock') : '';
    const killerAv = killer && getAvatarHtml ? getAvatarHtml(ev.by, state, 'victory') : '';
    const accentCol = killer?.color || '#ff2e58';

    const cutinCallout = killer ? 'PHÁN QUYẾT KẾT LIỄU!' : 'CƯỠNG CHẾ PHÁ SẢN!';
    const cutinSub = killer
      ? `${esc(killer.name)}${tileName ? ` · ${esc(tileName)}` : ''}${amount ? ` · ${fmtFull(amount)}` : ''}`
      : `${causeLabel}${tileName ? ` · ${esc(tileName)}` : ''}`;

    const headlineSub = isVictimHuman
      ? 'ĐẾ CHẾ SỤP ĐỔ · BẠN ĐÃ BỊ KẾT LIỄU'
      : `${esc(victim.name).toUpperCase()} ĐÃ BỊ LOẠI KHỎI CUỘC CHƠI`;

    const lettersHtml = TITLE_LETTERS.map((ch, idx) => (
      ch === ' '
        ? '<span class="cs-ch-gap"></span>'
        : `<span class="cs-ch" style="--ci:${idx}">${ch}</span>`
    )).join('');

    layer.style.setProperty('--cs-acc', accentCol);
    layer.style.setProperty('--cs-vic', victim.color || '#ff476f');

    layer.innerHTML = `
      <div class="cs-backdrop"></div>
      <div class="cs-energy-vignette" aria-hidden="true"></div>
      <div class="cs-scanlines" aria-hidden="true"></div>

      <!-- Khung điện ảnh 2.35:1 -->
      <div class="cs-letterbox cs-lb-top"></div>
      <div class="cs-letterbox cs-lb-bot">
        <div class="cs-stats">
          <span><i>⏳</i> Vòng <b>${roundNum}</b></span>
          <span><i>${mapId === 'cosmos' ? '🪐' : '🏛️'}</i> Thu hồi <b>${lostCount}</b> ${esc(M.landNoun)}</span>
          <span><i>👑</i> Còn lại <b>${aliveLeft}/${players.length}</b> tỷ phú</span>
        </div>
        <button type="button" class="cs-skip" id="csSkipBtn" disabled>Bấm hoặc Space để tiếp tục ▸</button>
      </div>

      <!-- MÀN 1: Dải Cut-in Kẻ Kết Liễu kiểu Anime/Persona chạy ngang tốc độ cao -->
      <div class="cs-cutin-wrap" aria-hidden="true">
        <div class="cs-cutin-bar">
          <div class="cs-cutin-streak"></div>
          <div class="cs-cutin-inner">
            <div class="cs-cutin-av">
              ${killer ? killerAv : '<span class="cs-bank-emblem">⚖️</span>'}
              <i class="cs-glint-star"></i>
            </div>
            <div class="cs-cutin-copy">
              <span class="cs-cutin-kicker">${killer ? '⚔ KẺ KẾT LIỄU · EXECUTIONER' : '🏛️ NGÂN HÀNG HOÀNG GIA'}</span>
              <strong class="cs-cutin-title">${cutinCallout}</strong>
              <span class="cs-cutin-sub">${cutinSub}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- MÀN 2: Sân khấu Khóa Mục Tiêu + Vương Miện + Chân dung Nạn Nhân trúng 3 nhát chém & vỡ kính -->
      <div class="cs-target-stage" aria-hidden="true">
        <div class="cs-lock-rings">
          <i class="cs-lock-r1"></i>
          <i class="cs-lock-r2"></i>
          <i class="cs-lock-cross"></i>
        </div>
        <div class="cs-crown-stage">${CROWN_SVG}</div>
        <div class="cs-target-frame">
          <div class="cs-target-av cs-rgb-wrap">
            <div class="cs-av-layer cs-av-main">${victimAv}</div>
            <div class="cs-av-layer cs-av-r">${victimAv}</div>
            <div class="cs-av-layer cs-av-c">${victimAv}</div>
            ${CRACK_SVG}
          </div>
          <div class="cs-target-name">${esc(victim.name)}</div>
          <div class="cs-target-hit-tag" id="csHitTag">LOCKED ON</div>
        </div>
      </div>

      <!-- MÀN 3: Chữ 3D "PHÁ SẢN" lao đập từng ký tự + Vết chém rực sáng + Bảng Đối Chiếu Động -->
      <div class="cs-finale-stage">
        <div class="cs-title-block">
          <div class="cs-title-kicker">BANKRUPT · ELIMINATED</div>
          <div class="cs-title-3d" aria-label="PHÁ SẢN">
            ${lettersHtml}
            <i class="cs-title-slash" aria-hidden="true"></i>
          </div>
          <div class="cs-title-sub">${headlineSub}</div>
        </div>

        <div class="cs-summary-dock">
          ${killer ? `
          <div class="cs-mini-card cs-mini-killer" style="--pcol:${killer.color}">
            <div class="cs-mini-av">${killerAv}</div>
            <div class="cs-mini-info">
              <span class="cs-mini-role">⚔ KẺ KẾT LIỄU</span>
              <b>${esc(killer.name)}</b>
              <small>${tileName ? esc(tileName) : esc(causeLabel)}</small>
            </div>
            ${amount ? `<div class="cs-mini-val pos">+${fmtFull(amount)}</div>` : ''}
          </div>
          <div class="cs-dock-vs">⚡</div>
          ` : ''}
          <div class="cs-mini-card cs-mini-victim" style="--pcol:${victim.color}">
            <div class="cs-mini-av cs-mini-av-dead">${victimAv}${CRACK_SVG}</div>
            <div class="cs-mini-info">
              <span class="cs-mini-role dead">💀 PHÁ SẢN</span>
              <b>${esc(victim.name)}</b>
              <small>${killer ? `Bị kết liễu tại ${esc(tileName || 'bàn cờ')}` : esc(causeLabel)}</small>
            </div>
            ${amount ? `<div class="cs-mini-val neg" id="csDmgCounter">-${fmtFull(amount)}</div>` : ''}
          </div>
        </div>
      </div>
    `;

    const clearPhaseClasses = () => layer.classList.remove('cs-out', 'cs-p1', 'cs-p2', 'cs-p3', 'cs-p4', 'cs-hit1', 'cs-hit2', 'cs-hit3', 'cs-shattered');
    layer.classList.remove('hidden');
    clearPhaseClasses();
    document.body.classList.add('cs-active');
    void layer.offsetWidth;

    const g3d = get3D?.();
    const timers = [];
    const schedule = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
    const cx = () => window.innerWidth * 0.5;
    const cy = () => window.innerHeight * 0.48;

    return new Promise((resolve) => {
      let finished = false;
      let canSkip = false;
      const skipBtn = layer.querySelector('#csSkipBtn');
      const hitTag = layer.querySelector('#csHitTag');

      const finish = (immediate = false) => {
        if (finished) return;
        finished = true;
        timers.forEach(clearTimeout);
        window.removeEventListener('keydown', onKey, true);
        layer.removeEventListener('click', onClick);
        vfx?.stopCutsceneEmbers?.();
        vfx?.stopFinisherStage?.();
        g3d?.releaseCutscene?.();
        music?.unduck?.();
        onTokenVanish?.();

        if (immediate) {
          layer.classList.add('hidden');
          clearPhaseClasses();
          document.body.classList.remove('cs-active');
          activeCleanup = null;
          resolve();
          return;
        }
        layer.classList.add('cs-p4', 'cs-out');
        audio?.cutsceneOut?.();
        setTimeout(() => {
          layer.classList.add('hidden');
          clearPhaseClasses();
          document.body.classList.remove('cs-active');
          activeCleanup = null;
          resolve();
        }, 460);
      };

      activeCleanup = () => finish(true);

      const onKey = (e) => {
        if (!canSkip) return;
        if (e.code === 'Space' || e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        }
      };
      const onClick = (e) => {
        if (!canSkip) return;
        if (e.target.closest('#csSkipBtn') || e.target === layer || e.target.closest('.cs-finale-stage, .cs-backdrop')) {
          finish(false);
        }
      };

      window.addEventListener('keydown', onKey, true);
      layer.addEventListener('click', onClick);

      // ===== MÀN 1 (0ms): Domain Tear + Anime Speedlines + Vòng Ma Pháp + Cut-in Kẻ Kết Liễu =====
      music?.duck?.(0.10);
      audio?.cutsceneStart?.();
      audio?.cutsceneCharge?.();
      g3d?.focusCutscene?.(ev.pid, { dist: 3.15, el: 0.26 });
      g3d?.bankruptToken?.(ev.pid, ev.lostTiles || []);
      vfx?.startFinisherStage?.({ color: accentCol, gold: '#ffd55e' });
      vfx?.startCutsceneEmbers?.();
      vfx?.vignettePulse?.('rgba(225, 29, 72, 0.90)', 0.72, 1.25);
      vfx?.screenShake?.(11, 380);
      vfx?.lightning?.([window.innerWidth * 0.12, 0], [window.innerWidth * 0.45, window.innerHeight * 0.46], { color: '#ffd55e', width: 3.6, dur: 0.42 });
      layer.classList.add('cs-p1');

      // ===== MÀN 2 (860ms): Khóa Mục Tiêu & Liên Hoàn 3 Nhát Chém Năng Lượng =====
      schedule(() => {
        vfx?.setFinisherPhase?.(2);
        layer.classList.add('cs-p2');
      }, 860);

      // Nhát chém 1 (960ms)
      schedule(() => {
        if (hitTag) hitTag.textContent = 'SLASH I';
        audio?.cutsceneComboSlash?.(0);
        vfx?.slash?.({ angle: -0.32, color: '#ffd55e', coreColor: '#ffffff', dur: 0.46, thickness: 34, x: cx(), y: cy() });
        vfx?.lightning?.([cx() - 260, cy() - 160], [cx() + 220, cy() + 140], { color: '#ffd55e', width: 3.8, dur: 0.34 });
        vfx?.screenShake?.(14, 240);
        layer.classList.add('cs-hit1');
      }, 960);

      // Nhát chém 2 (1220ms)
      schedule(() => {
        if (hitTag) hitTag.textContent = 'SLASH II';
        audio?.cutsceneComboSlash?.(1);
        vfx?.slash?.({ angle: 0.36, color: '#ff2e58', coreColor: '#ffe48a', dur: 0.46, thickness: 38, x: cx(), y: cy() });
        vfx?.lightning?.([cx() + 260, cy() - 170], [cx() - 220, cy() + 150], { color: '#ff385c', width: 4.2, dur: 0.36 });
        vfx?.screenShake?.(17, 260);
        layer.classList.add('cs-hit2');
      }, 1220);

      // Nhát chém 3 (1480ms) + Mở khóa Skip
      schedule(() => {
        canSkip = true;
        if (skipBtn) {
          skipBtn.disabled = false;
          skipBtn.classList.add('ready');
        }
        if (hitTag) hitTag.textContent = 'CRITICAL BREAK!';
        audio?.cutsceneComboSlash?.(2);
        vfx?.slash?.({ angle: -0.78, color: accentCol, coreColor: '#ffffff', dur: 0.52, thickness: 48, x: cx(), y: cy() });
        vfx?.screenShake?.(19, 280);
        layer.classList.add('cs-hit3');
      }, 1480);

      // ===== ĐÒN CHỐT (1700ms): SAKUGA IMPACT FRAME + THIÊN LÔI GIÁNG THẾ + VỠ KÍNH & VƯƠNG MIỆN =====
      schedule(() => {
        audio?.cutsceneImpactBoom?.();
        vfx?.impactFrame?.(105);
        vfx?.orbitalBeam?.({ x: cx(), color: '#ff2e58', coreColor: '#ffe68c', width: 215, dur: 0.92 });
        vfx?.lightning?.([cx() - 80, 0], [cx(), cy() + 60], { color: '#ffffff', width: 5.5, dur: 0.52, jitter: 68 });
        vfx?.lightning?.([cx() + 110, 0], [cx() + 30, cy() + 80], { color: '#ffd55e', width: 4.4, dur: 0.48, jitter: 58 });
        vfx?.glassShatter?.([cx(), cy()], { color: '#ffd55e', color2: '#ff2e58', count: 56 });
        vfx?.screenShake?.(25, 620);
        g3d?.bankruptStrike?.(ev.pid, '#ff2e58');
        layer.classList.add('cs-shattered');
        onTokenVanish?.();
      }, 1700);

      // ===== MÀN 3 (2150ms): Chữ 3D "PHÁ SẢN" lao đập từng chữ + Vết chém rực sáng + Bảng đối chiếu =====
      schedule(() => {
        vfx?.setFinisherPhase?.(3);
        audio?.cutsceneSeal?.();
        vfx?.screenFlash?.('#ff2e58', 0.28, 0.36);
        vfx?.ring?.([cx(), cy() - 20], { color: '#ff2e58', maxR: Math.min(window.innerWidth, window.innerHeight) * 0.52, dur: 0.85, lineW: 8, count: 3 });
        vfx?.screenShake?.(18, 460);
        layer.classList.add('cs-p3');
      }, 2150);

      // Tia sét điểm nhấn thứ cấp trong Màn 3 (2850ms) giúp khung hình luôn sống động
      schedule(() => {
        vfx?.lightning?.([window.innerWidth * 0.08, window.innerHeight * 0.25], [window.innerWidth * 0.34, window.innerHeight * 0.48], { color: '#ff385c', width: 3.0, dur: 0.35 });
        vfx?.lightning?.([window.innerWidth * 0.92, window.innerHeight * 0.24], [window.innerWidth * 0.66, window.innerHeight * 0.48], { color: '#ffd55e', width: 3.0, dur: 0.35 });
      }, 2850);

      // ===== MÀN 4 (4300ms): Xoáy Hút Tan Biến & Trở Về Bàn Cờ =====
      schedule(() => {
        vfx?.setFinisherPhase?.(4);
        finish(false);
      }, 4300);
    });
  }

  return {
    playBankruptCutscene,
    cancel() { if (activeCleanup) activeCleanup(); },
  };
}
