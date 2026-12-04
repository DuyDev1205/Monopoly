// ảnh chân dung 3D cho 8 nhân vật flagship (4 Hoàng Gia c0..c3 + 4 Vũ Trụ c4..c7; characters.js đọc biến này)
const FLAGSHIP_CHARS = [
  'Chủ Tịch', 'Nữ Tổng Tài', 'Ông Hoàng', 'Tiểu Thư',
  'Phi Hành Gia', 'Nữ Hoàng Tinh Vân', 'Chiến Binh Ngân Hà', 'Khách Vũ Trụ',
];
globalThis.__charImg = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => `skin/chars/c${k}.webp`);
globalThis.__charBust = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => `skin/chars/av${k}.webp`);
import { CHARACTERS } from '../js/characters.js';
import { mapMeta, normMap } from '../js/data.js';

// ---------- Đồng bộ nhãn giao diện theo Bản đồ phòng chơi (tách biệt với Theme cá nhân) ----------
let lastNonCosmosTheme = 'midnight';
let autoSwitchedToCosmos = false;
function syncMapChrome(mapKey, { autoTheme = false } = {}) {
  const id = normMap(mapKey);
  const M = mapMeta(id);
  const isSpace = id === 'cosmos';
  document.documentElement.dataset.map = id;
  const tag = document.querySelector('.td-tag');
  if (tag) tag.innerHTML = isSpace
    ? 'VŨ TRỤ <span>·</span> KHÁM PHÁ <span>·</span> HÀNH TINH'
    : 'VIỆT NAM <span>·</span> MUA ĐẤT <span>·</span> XÂY NHÀ';
  const desc = document.querySelector('.td-desc');
  if (desc) desc.textContent = M.desc;
  const tbSub = document.querySelector('.td-tb-sub');
  if (tbSub) tbSub.textContent = M.short;
  if (autoTheme) {
    const cur = document.documentElement.dataset.td || 'midnight';
    if (isSpace && cur !== 'cosmos') {
      lastNonCosmosTheme = cur;
      autoSwitchedToCosmos = true;
      setTheme('cosmos', false, true);
    } else if (!isSpace && cur === 'cosmos' && autoSwitchedToCosmos) {
      autoSwitchedToCosmos = false;
      setTheme(lastNonCosmosTheme || 'midnight', false, true);
    }
  }
  queueMicrotask(() => window.__td3d?.prewarmSetup?.());
}
globalThis.__tdSyncMap = syncMapChrome;
// 8 nhân vật flagship cho bản app: 4 Hoàng Gia (c0..c3) + 4 Vũ Trụ (c4..c7) (bản web giữ nguyên)
CHARACTERS.length = 8;
FLAGSHIP_CHARS.forEach((n, k) => {
  if (!CHARACTERS[k]) CHARACTERS[k] = { kind: 'chibi', skin: '#ffd9b8', hair: '#3a2a22', style: 'short' };
  CHARACTERS[k].name = n;
  CHARACTERS[k].kind = 'chibi';
  CHARACTERS[k].group = k < 4 ? 'royal' : 'cosmos';
});
// dọn dữ liệu localStorage cũ nếu còn tham chiếu nhân vật >= 8 (chạy trước js/app.js)
(function sanitizeSavedChars() {
  const N = 8;
  const norm = (c, fb = 0) => (Number.isInteger(c) && c >= 0 && c < N)
    ? c : (((Number.isFinite(+c) ? (+c | 0) : fb) % N) + N) % N;
  const fixList = (arr) => {
    if (!Array.isArray(arr)) return false;
    let dirty = false;
    const used = new Set();
    arr.forEach((p, i) => {
      if (!p || typeof p !== 'object') return;
      let c = norm(p.char, i);
      if (c !== p.char) dirty = true;
      if (used.has(c) && used.size < N) {
        for (let k = 0; k < N; k++) if (!used.has(k)) { c = k; break; }
        dirty = true;
      }
      used.add(c);
      p.char = c;
    });
    return dirty;
  };
  try {
    const raw = localStorage.getItem('ctp_setup');
    if (raw != null) {
      const setup = JSON.parse(raw);
      if (fixList(setup)) localStorage.setItem('ctp_setup', JSON.stringify(setup));
    }
  } catch {}
  try {
    const raw = localStorage.getItem('ctp_local');
    if (raw != null) {
      const saved = JSON.parse(raw);
      if (saved && fixList(saved.players)) localStorage.setItem('ctp_local', JSON.stringify(saved));
    }
  } catch {}
  try {
    const raw = localStorage.getItem('ctp_char');
    if (raw != null) {
      const cur = JSON.parse(raw);
      const clean = norm(cur, 0);
      if (clean !== cur) localStorage.setItem('ctp_char', JSON.stringify(clean));
    }
  } catch {}
  try {
    const raw = localStorage.getItem('ctp_hostroom');
    if (raw != null) {
      const host = JSON.parse(raw);
      let dirty = false;
      if (host && fixList(host.players)) dirty = true;
      if (host?.state && fixList(host.state.players)) dirty = true;
      if (dirty) localStorage.setItem('ctp_hostroom', JSON.stringify(host));
    }
  } catch {}
})();
// Giao diện bản app (phong cách TDCaro): chỉ sắp xếp lại DOM + thêm vài chi tiết trang trí.
// Không đụng vào luật chơi: app.js vẫn tìm phần tử theo id nên di chuyển chúng là an toàn.
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; return e; };
const VERSION = document.documentElement.dataset.version || '1.0.0';
const REPO = 'DuyDev1205/Monopoly';

// ---------- giao diện màu (5 thế giới 3D WLOP) ----------
export const TD_THEMES = [
  { key: 'midnight', name: 'Dạ Khúc Huyền Quang', board: '#131836', a: '#f2b857', b: '#5280ff' },
  { key: 'sakura', name: 'Bạch Anh Đào', board: '#2b1224', a: '#f08bb2', b: '#ffd984' },
  { key: 'wood', name: 'Hoàng Kim Sơn Mài', board: '#260e09', a: '#ecc054', b: '#b83226' },
  { key: 'ocean', name: 'Hải Vực Tinh Lam', board: '#081c2b', a: '#5ce0e6', b: '#f4c868' },
  { key: 'cosmos', name: 'Tinh Không Vũ Trụ', board: '#090d22', a: '#76f2ff', b: '#a875ff' },
];
function themeObj(k) { return TD_THEMES.find((t) => t.key === k) || TD_THEMES[0]; }
function nextThemeKey(cur = document.documentElement.dataset.td || 'midnight') {
  const i = TD_THEMES.findIndex((t) => t.key === cur);
  return TD_THEMES[(i + 1) % TD_THEMES.length].key;
}
function setTheme(key, announce = false, fromAutoMap = false) {
  const k = themeObj(key).key;
  if (!fromAutoMap) {
    autoSwitchedToCosmos = false;
    if (k !== 'cosmos') lastNonCosmosTheme = k;
  }
  document.documentElement.dataset.td = k;
  try { localStorage.setItem('ctp_td_theme', JSON.stringify(k)); } catch {}
  document.querySelectorAll('.td-sw, .td-mpill').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
  const heroImg = $('.td-hero-img');
  if (heroImg) heroImg.style.backgroundImage = `url("skin/art/bg_${k}.webp")`;
  const tb = $('.td-theme');
  if (tb) {
    const T = themeObj(k);
    tb.title = `Giao diện: ${T.name} (bấm để đổi)`;
    tb.style.setProperty('--th-a', T.a);
    tb.style.setProperty('--th-b', T.b);
  }
  window.__td3d?.setTheme(k);
  if (announce) showMiniToast(`🎨 Giao diện: ${themeObj(k).name}`);
}
globalThis.__tdSetTheme = setTheme;
function cycleTheme() { setTheme(nextThemeKey(), true); }
function showMiniToast(msg) {
  const box = $('#toasts');
  if (!box) return;
  const d = el('div', 'toast td-toast', msg);
  box.appendChild(d);
  setTimeout(() => d.remove(), 2000);
}
const swatches = () => {
  const box = el('div', 'td-themes', '<div class="td-label">Bối cảnh & Sân đấu 3D</div><div class="td-sws"></div>');
  const row = $('.td-sws', box);
  TD_THEMES.forEach((t) => {
    const b = el('button', 'td-sw', `<span class="td-sw-prev" style="--bd:${t.board}"><img src="skin/art/thumb_${t.key}.webp" alt="${t.name}" draggable="false"><span class="td-sw-glow" style="--c:${t.a}"></span></span><small>${t.name}</small>`);
    b.dataset.k = t.key; b.type = 'button'; b.title = t.name;
    b.addEventListener('click', () => setTheme(t.key));
    row.appendChild(b);
  });
  return box;
};

// ---------- chọn bộ xúc xắc ----------
const DICE = [['classic', 'Cổ điển'], ['gold', 'Vàng ròng'], ['jade', 'Ngọc bích'], ['ruby', 'Hồng ngọc'], ['wood', 'Gỗ'], ['neon', 'Neon'], ['crystal', 'Pha lê'], ['sakura', 'Anh đào'], ['obsidian', 'Hắc ngọc'], ['ocean', 'Đại dương'], ['candy', 'Kẹo ngọt'], ['galaxy', 'Ngân hà']];
function dicePicker() {
  const box = el('div', 'td-themes td-dice', '<div class="td-label">Xúc xắc của bạn</div><div class="td-dsw"></div>');
  const row = $('.td-dsw', box);
  let cur = 'classic'; try { cur = JSON.parse(localStorage.getItem('ctp_dice')) || 'classic'; } catch {}
  DICE.forEach(([k, n]) => {
    const b = el('button', 'td-die' + (k === cur ? ' on' : ''), `<img src="skin/dice/${k}.webp" alt="" draggable="false"><small>${n}</small>`);
    b.type = 'button'; b.title = n;
    b.addEventListener('click', () => {
      try { localStorage.setItem('ctp_dice', JSON.stringify(k)); } catch {}
      window.__td3d?.setDiceSkin?.(k);
      row.querySelectorAll('.td-die').forEach((x) => x.classList.toggle('on', x === b));
    });
    row.appendChild(b);
  });
  return box;
}

const imperialCrestSvg = (id) => `<svg class="td-crest-svg" viewBox="0 0 64 64" width="44" height="44" aria-hidden="true">
  <defs>
    <linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fff5d2"/>
      <stop offset="48%" stop-color="#ecc054"/>
      <stop offset="100%" stop-color="#9e6d1c"/>
    </linearGradient>
  </defs>
  <polygon points="32,3 59,32 32,61 5,32" fill="rgba(10,12,24,0.72)" stroke="url(#${id})" stroke-width="2.4"/>
  <polygon points="32,9 53,32 32,55 11,32" fill="none" stroke="url(#${id})" stroke-width="1" opacity="0.65"/>
  <circle cx="32" cy="32" r="11" fill="none" stroke="url(#${id})" stroke-width="2"/>
  <path d="M32 16 L35 28 L47 32 L35 36 L32 48 L29 36 L17 32 L29 28 Z" fill="url(#${id})"/>
  <circle cx="32" cy="32" r="3.4" fill="#130e07"/>
</svg>`;

// ---------- trang chủ: 2 cột hoàng gia trên nền tranh WLOP toàn cảnh ----------
function buildHome() {
  const card = $('#home .home-card');
  if (!card) return;
  const brand = $('.brand', card), modes = $('.modes', card), foot = $('.home-foot', card);
  brand.innerHTML = `
    <div class="td-crest-row">
      ${imperialCrestSvg('tdGoldHome')}
      <div class="td-crest-meta">
        <span class="td-edition">HOÀNG GIA · BÀN CỜ 3D</span>
        <span class="td-crest-line"></span>
      </div>
    </div>
    <h1 class="td-title">Cờ Tỷ Phú</h1>
    <div class="td-ornament" aria-hidden="true"><i></i><span>◆</span><i></i></div>
    <div class="td-tag">VIỆT NAM <span>·</span> MUA ĐẤT <span>·</span> XÂY NHÀ</div>
    <p class="td-desc">Chu du 32 danh thắng 3 miền, sở hữu cơ ngơi kỳ quan, mở lễ hội và chinh phục ngôi vị Tỷ Phú.</p>`;
  const left = el('div', 'td-left'), panel = el('div', 'td-panel');
  const picks = el('div', 'td-picks'); picks.append(swatches(), dicePicker());
  left.append(brand, modes, $('.foot-btns', foot), picks);
  panel.append($('#tab-local', card), $('#tab-online', card));
  foot.classList.add('hidden');            // nút theme cũ vẫn giữ trong DOM cho app.js
  card.prepend(left, panel);
  card.appendChild(foot);
}

// ---------- ván chơi: bàn cờ bên trái, bảng điều khiển bên phải ----------
const PALETTE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M12 2a10 10 0 0 0 0 20c1.4 0 2.5-1 2.5-2.3 0-.6-.2-1.1-.6-1.5-.4-.4-.5-.9-.5-1.4 0-1.2 1-2.2 2.2-2.2H18c2.2 0 4-1.8 4-4 0-4.9-4.5-8.6-10-8.6zM6.5 12A1.5 1.5 0 1 1 8 10.5 1.5 1.5 0 0 1 6.5 12zm3-4A1.5 1.5 0 1 1 11 6.5 1.5 1.5 0 0 1 9.5 8zm5 0A1.5 1.5 0 1 1 16 6.5 1.5 1.5 0 0 1 14.5 8zm3 4A1.5 1.5 0 1 1 19 10.5 1.5 1.5 0 0 1 17.5 12z"/></svg><span class="td-th-dot"></span>';
const INSP_ICON = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 5 1.5-1.5-5-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z"/></svg>';

function setupThemeAndInspectUi() {
  // 1) Đồng bộ nút Đổi giao diện trong Menu modal (app.js skip !IS_APP -> cầu nối trực tiếp sang 4 theme WLOP)
  const box = $('#modalBox');
  if (box) {
    const decorateModal = () => {
      const mTh = $('#mTheme', box);
      if (!mTh || mTh.dataset.tdWired) return;
      mTh.dataset.tdWired = '1';
      const cur = themeObj(document.documentElement.dataset.td || 'midnight');
      const nxt = themeObj(nextThemeKey(cur.key));
      mTh.textContent = `🎨 Đổi giao diện (${cur.name} → ${nxt.name})`;
      const row = el('div', 'td-mtheme-row');
      TD_THEMES.forEach((t) => {
        const pill = el('button', 'td-mpill' + (t.key === cur.key ? ' on' : ''), `<i style="background:${t.a}"></i><span>${t.name}</span>`);
        pill.type = 'button'; pill.dataset.k = t.key;
        pill.addEventListener('click', () => { setTheme(t.key, true); $('#modal')?.classList.add('hidden'); });
        row.appendChild(pill);
      });
      mTh.after(row);
    };
    new MutationObserver(decorateModal).observe(box, { childList: true, subtree: true });
    document.addEventListener('click', (e) => {
      const mTh = e.target.closest?.('#mTheme');
      if (!mTh) return;
      e.stopImmediatePropagation(); e.preventDefault();
      cycleTheme();
      $('#modal')?.classList.add('hidden');
    }, true);
  }

  // 2) Cho phép bấm trực tiếp vào avatar trên thẻ người chơi để Soi nhân vật 3D cận cảnh
  const playersBox = $('#players');
  if (playersBox) {
    const tagCards = () => playersBox.querySelectorAll('.pc .tk').forEach((av) => { av.title = 'Bấm để soi cận cảnh nhân vật 3D'; });
    new MutationObserver(tagCards).observe(playersBox, { childList: true });
    playersBox.addEventListener('click', (e) => {
      const av = e.target.closest('.pc .tk');
      const pc = av?.closest('.pc');
      if (!av || !pc) return;
      e.stopImmediatePropagation(); e.preventDefault();
      const pid = Number(pc.dataset.pid ?? [...playersBox.children].indexOf(pc));
      window.__td3d?.inspectPlayer?.(pid);
    }, true);
  }

  // 3) Thanh công cụ nổi khi đang Soi nhân vật 3D
  const game = $('#game');
  if (game) {
    const bar = el('div', 'td-insp-bar hidden', `
      <button type="button" class="td-ib-btn" id="tdInspPrev" title="Nhân vật trước">‹</button>
      <span class="td-ib-info"><img id="tdInspAv" alt=""><b id="tdInspName">Nhân vật</b><small>Kéo xoay 360° · Cuộn thu/phóng · Esc thoát</small></span>
      <button type="button" class="td-ib-btn" id="tdInspNext" title="Nhân vật tiếp">›</button>
      <button type="button" class="td-ib-act" id="tdInspPose" title="Tạo dáng ăn mừng">🎉</button>
      <button type="button" class="td-ib-act td-ib-x" id="tdInspExit" title="Thoát (Esc)">✕ Thoát</button>`);
    bar.id = 'td-insp-bar';
    game.appendChild(bar);
    const stepInsp = (dir) => {
      const dbg = window.__td3d?.__dbg?.();
      const tks = dbg?.P?.tokens || [];
      const cur = window.__td3d?.getInspect?.() ?? -1;
      if (!tks.length) return;
      for (let step = 1; step <= tks.length; step++) {
        const idx = ((cur + dir * step) % tks.length + tks.length) % tks.length;
        if (!tks[idx]?.out) { window.__td3d.inspectPlayer(idx); break; }
      }
    };
    $('#tdInspPrev', bar).onclick = () => stepInsp(-1);
    $('#tdInspNext', bar).onclick = () => stepInsp(1);
    $('#tdInspPose', bar).onclick = () => { const pid = window.__td3d?.getInspect?.() ?? -1; if (pid >= 0) window.__td3d.emote?.(pid, 'victory'); };
    $('#tdInspExit', bar).onclick = () => window.__td3d?.exitInspect?.();
    addEventListener('ctp-inspect', (ev) => {
      const pid = ev.detail?.pid ?? -1;
      document.body.classList.toggle('td-inspecting', pid >= 0);
      const inspBtn = $('.td-insp');
      inspBtn?.classList.toggle('on', pid >= 0);
      if (pid < 0) { bar.classList.add('hidden'); return; }
      const pc = $(`#players .pc[data-pid="${pid}"]`) || $('#players')?.children?.[pid];
      const name = $('.nm', pc)?.textContent?.trim() || `Người chơi ${pid + 1}`;
      const imgSrc = $('img', pc)?.getAttribute('src') || '';
      $('#tdInspName', bar).textContent = `🔍 ${name}`;
      const avEl = $('#tdInspAv', bar);
      if (imgSrc) { avEl.src = imgSrc; avEl.style.display = ''; } else avEl.style.display = 'none';
      bar.classList.remove('hidden');
    });
  }
}

function buildGame() {
  const game = $('#game');
  if (!game) return;
  const title = $('.tb-title', game);
  if (title) title.innerHTML = `<span class="td-tb-crest">${imperialCrestSvg('tdGoldTop')}</span><span class="td-tb-main">Cờ Tỷ Phú</span><span class="td-tb-sub">Việt Nam</span>`;
  // nút đổi nhanh giao diện WLOP trực tiếp ngay trong ván chơi
  const thBtn = el('button', 'icon-btn td-theme', PALETTE_ICON); thBtn.type = 'button'; thBtn.title = 'Đổi giao diện';
  thBtn.addEventListener('click', cycleTheme);
  // nút soi cận cảnh nhân vật 3D
  const insp = el('button', 'icon-btn td-insp', INSP_ICON); insp.type = 'button'; insp.title = 'Soi cận cảnh nhân vật 3D (I)';
  insp.addEventListener('click', () => window.__td3d?.toggleInspect?.());
  // nút toàn màn hình cạnh nút nhạc / âm thanh
  const fs = el('button', 'icon-btn td-fs', FS_ICON); fs.type = 'button'; fs.title = 'Toàn màn hình (F11)';
  fs.addEventListener('click', toggleFullscreen);
  // nút bật / tắt camera bám theo nhân vật
  const cb = el('button', 'icon-btn td-cam', '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M9 4 7.2 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3.2L15 4H9zm3 4.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"/></svg>');
  cb.type = 'button';
  const paintCam = () => { let on = true; try { on = JSON.parse(localStorage.getItem('ctp_follow') ?? 'true'); } catch {} cb.classList.toggle('off', !on); cb.title = on ? 'Camera đang bám theo nhân vật (bấm để tắt)' : 'Camera cố định (bấm để bám theo nhân vật)'; };
  cb.addEventListener('click', () => { let on = true; try { on = JSON.parse(localStorage.getItem('ctp_follow') ?? 'true'); } catch {} window.__td3d?.setFollow?.(!on); if (!window.__td3d) { try { localStorage.setItem('ctp_follow', JSON.stringify(!on)); } catch {} } paintCam(); });
  paintCam();
  $('.tb-right', game)?.append(thBtn, insp, cb, fs);
  setupThemeAndInspectUi();
}
// ---------- toàn màn hình: mở app là toàn màn hình; F11 / nút để bật tắt; Esc để thoát ----------
const FS_ICON = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z"/></svg>';
const appWin = () => window.__TAURI__?.window?.getCurrentWindow?.();
async function isFull() {
  try { const w = appWin(); if (w) return await w.isFullscreen(); } catch {}
  return !!document.fullscreenElement;
}
async function setFull(on) {
  try { const w = appWin(); if (w) { await w.setFullscreen(on); return; } } catch {}
  try { if (on) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch {}
}
async function toggleFullscreen() { await setFull(!(await isFull())); }
addEventListener('keydown', async (e) => {
  if (e.key === 'F11' || (e.key === 'Enter' && e.altKey)) { e.preventDefault(); toggleFullscreen(); }
  else if (e.key === 'Escape' && !document.querySelector('#modal:not(.hidden)') && (await isFull())) setFull(false);
});
// trang chủ: nút toàn màn hình cạnh nút nhạc / luật chơi
function homeFsButton() {
  const row = $('.td-left .foot-btns');
  if (!row) return;
  const b = el('button', 'chip', '⛶ Toàn màn hình'); b.type = 'button';
  b.addEventListener('click', toggleFullscreen);
  row.appendChild(b);
}

// ---------- nền tranh WLOP toàn cảnh & bụi sao vàng cho Trang chủ / Phòng chờ ----------
function floats() {
  const hero = el('div', 'td-hero-bg', '<div class="td-hero-img"></div><div class="td-hero-veil"></div><div class="td-hero-motes"></div>');
  const motes = $('.td-hero-motes', hero);
  for (let k = 0; k < 26; k++) {
    const m = el('i', 'td-mote');
    m.style.cssText = `--x:${(k * 39 + 7) % 98}%;--y:${(k * 53 + 13) % 96}%;--sz:${2 + (k % 4) * 1.4}px;--d:${11 + (k * 3) % 14}s;--o:${-(k * 1.9)}s`;
    motes.appendChild(m);
  }
  document.body.prepend(hero);
}

// ---------- phiên bản + kiểm tra bản mới trên GitHub Releases ----------
async function openUrl(url) {
  try { if (window.__TAURI__?.opener?.openUrl) return await window.__TAURI__.opener.openUrl(url); } catch {}
  window.open(url, '_blank');
}
function versionTag() {
  const v = el('button', 'td-ver', `v${VERSION}`);
  v.type = 'button';
  v.title = 'Kiểm tra bản mới';
  v.addEventListener('click', () => checkUpdate(true));
  document.body.appendChild(v);
  setTimeout(() => checkUpdate(false), 1500);
}
// ---------- tự cập nhật (Tauri updater): kiểm tra -> bấm 1 lần -> tải + cài + mở lại ----------
let updBox = null, updBusy = false;
function updUI(html, onClick) {
  if (!updBox) { updBox = el('button', 'td-update'); updBox.type = 'button'; document.body.appendChild(updBox); }
  updBox.innerHTML = html;
  updBox.onclick = onClick || null;
  updBox.classList.toggle('busy', !onClick);
}
async function checkUpdate(manual) {
  if (updBusy) return;
  const U = window.__TAURI__?.updater;
  if (!U?.check) {                                   // chạy ngoài app (trình duyệt): chỉ báo có bản mới
    if (manual) openUrl(`https://github.com/${REPO}/releases/latest`);
    return;
  }
  let up = null;
  try { up = await U.check(); } catch (e) {
    if (manual) { updUI('<b>Không kiểm tra được bản mới</b><small>Kiểm tra mạng rồi bấm lại</small>', () => { updBox.remove(); updBox = null; checkUpdate(true); }); }
    return;
  }
  if (!up) {
    if (manual) { updUI(`<b>Đang dùng bản mới nhất</b><small>v${VERSION}</small>`, () => { updBox.remove(); updBox = null; }); setTimeout(() => { if (updBox && !updBusy) { updBox.remove(); updBox = null; } }, 3000); }
    return;
  }
  updUI(`<b>Có bản mới v${up.version}</b><small>Bấm để tự cập nhật</small>`, () => install(up));
}
async function install(up) {
  updBusy = true;
  let total = 0, got = 0;
  updUI(`<b>Đang tải v${up.version}…</b><small>0%</small><i class="td-bar"><em style="width:0%"></em></i>`);
  try {
    await up.downloadAndInstall((ev) => {
      if (ev.event === 'Started') total = ev.data?.contentLength || 0;
      else if (ev.event === 'Progress') {
        got += ev.data?.chunkLength || 0;
        const pc = total ? Math.min(100, Math.round((got / total) * 100)) : 0;
        updUI(`<b>Đang tải v${up.version}…</b><small>${total ? pc + '%' : (got / 1048576).toFixed(1) + ' MB'}</small><i class="td-bar"><em style="width:${pc}%"></em></i>`);
      } else if (ev.event === 'Finished') updUI(`<b>Đang cài v${up.version}…</b><small>App sẽ tự mở lại</small>`);
    });
    await window.__TAURI__.process.relaunch();
  } catch (e) {
    updBusy = false;
    updUI(`<b>Cập nhật lỗi</b><small>${String(e?.message || e).slice(0, 60)} · bấm để thử lại</small>`, () => install(up));
  }
}

// link ngoài (ví dụ trang luật / github) mở bằng trình duyệt của máy
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="http"]');
  if (a && window.__TAURI__) { e.preventDefault(); openUrl(a.href); }
});

// Phản hồi tức thì khi bấm Bắt đầu / Tiếp tục & ưu tiên nạp đúng 4 nhân vật của ván đấu
function readSetupHeroIds() {
  const ids = [];
  const push = (c) => { const n = (((c | 0) % 8) + 8) % 8; if (!ids.includes(n)) ids.push(n); };
  try {
    const arr = JSON.parse(localStorage.getItem('ctp_setup') || 'null');
    if (Array.isArray(arr)) arr.forEach((p, i) => push(Number.isInteger(p?.char) ? p.char : i));
  } catch {}
  if (!ids.length) {
    const isSpace = document.documentElement.dataset.map === 'cosmos';
    (isSpace ? [4, 5, 6, 7] : [0, 1, 2, 3]).forEach(push);
  }
  return ids;
}
function ensurePerfEarly() {
  const dbg = (window.__tdDebug = window.__tdDebug || {});
  if (!dbg.perf) {
    dbg.perf = {
      prewarmed: false, shadersCompiled: false, initMs: 0, boardBuildMs: 0,
      tileDraws: 0, tileSkips: 0, courtBuildMs: 0, standeeLoadMs: 0,
      standeeLoadedCount: 0, standeePrewarmedIds: [], houseGlbsLoaded: 0,
      lastStartClickAt: 0, lastStartClickHandlerMs: 0, lastStartMs: 0,
      startCount: 0, activeTheme: document.documentElement.dataset.td || 'midnight',
      activeMap: document.documentElement.dataset.map || 'vn',
    };
  }
  return dbg.perf;
}
document.addEventListener('click', (e) => {
  const startBtn = e.target.closest?.('#btnStartLocal, #btnResume, #btnStartOnline, #wAgain, #mNew');
  if (startBtn) {
    const tClick = performance.now();
    const pf = ensurePerfEarly();
    pf.lastStartClickAt = tClick;
    pf.lastStartClickHandlerMs = 0;
    window.__td3d?.beginGameTransition?.(readSetupHeroIds());
    queueMicrotask(() => {
      pf.lastStartClickHandlerMs = +(performance.now() - tClick).toFixed(2);
    });
    return;
  }
  // Khi người chơi đổi nhân vật hoặc thêm/bớt người chơi trên Trang chủ -> làm ấm ngầm ngay lập tức
  if (e.target.closest?.('#cpOk, #localPlayers [data-add], #mapSeg [data-map]')) {
    setTimeout(() => window.__td3d?.prewarmSetup?.(), 0);
  }
}, true);

floats();
buildHome();
buildGame();
homeFsButton();
versionTag();
setTheme(document.documentElement.dataset.td || 'midnight');
try { syncMapChrome(JSON.parse(localStorage.getItem('ctp_map')) || 'vn'); } catch { syncMapChrome('vn'); }
