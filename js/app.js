// Giao diện Cờ Tỷ Phú Việt Nam
import { BOARD, GROUPS, SIZE, AIRPORT, AIRPORT_FEE, BAIL, SALARY, RESORT_RENT, PLAYER_COLORS, WIN_LABEL, levelCost, SELL_RATE, BUYOUT_RATE, ICONS, normMap, mapMeta, syncActiveMap, winLabelOf } from './data.js';
import { canFly, newGame, apply, tick, timeLeft, BOT_THINK, ownsGroup, RAND_FEST_MULT, isRandFest, fmt, fmtFull, rentOf, tileValue, buyoutCost, buildCost, maxBuildLevel, ownedBy, netWorth, animTime, ANIM } from './engine.js';
import { botAction } from './bot.js';
import { HostNet, GuestNet } from './net.js';
import { charSVG, CHARACTERS, EMOTIONS, startPortraitRig } from './characters.js';
import { createMusic } from './music.js';
import { createAudio } from './audio.js';
import { createVFX } from './vfx.js';
import { createCutsceneManager } from './cutscene.js';

// ---------- tiện ích ----------
const $ = (s) => document.querySelector(s);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// icon 3D (ảnh) — rơi về emoji nếu không có ảnh
const ico = (e, cls = 'ic') => (ICONS[e] ? `<img class="${cls}" src="assets/icons/${ICONS[e]}.webp" alt="${e}" draggable="false">` : `<span class="${cls}">${e}</span>`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
function toast(text, ms = 2600) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), ms);
}
function showScreen(id) {
  for (const s of ['home', 'lobby', 'game']) $('#' + s).classList.toggle('hidden', s !== id);
  document.body.classList.toggle('ingame', id === 'game');
  G?.setMode(id === 'game' ? 'game' : 'home');
}

// ---------- âm thanh (studio WebAudio tổng hợp, không cần file, hỗ trợ âm lượng & ducking) ----------
let actx = null;
let soundOn = store.get('ctp_sound', true);
let soundVol = store.get('ctp_sound_vol', 0.85);
let musicVol = store.get('ctp_music_vol', 0.72);
function audioCtx() {
  try { actx ||= new (window.AudioContext || window.webkitAudioContext)(); } catch {}
  return actx;
}
const sfx = createAudio(audioCtx, { initialEnabled: soundOn, initialVolume: soundVol });
globalThis.__tdSfx = sfx;

// Phản hồi âm thanh tinh tế khi nhấn nút UI chung
document.addEventListener('click', (e) => {
  const target = e.target.closest?.('button, .tab, .chip, .icon-btn');
  if (!target || target.disabled) return;
  if (target.closest('#actions [data-a="roll"], #btnSound, #btnMusic, #optSound, #optMusic, .td-sw, .td-die')) return;
  sfx.uiClick();
}, true);

// ---------- nhân vật + cảm xúc ----------
const charOf = (p, i) => (Number.isInteger(p?.char) ? p.char : i);
const emoState = {};
function emoOf(pid, s = S) {
  if (s && s.winner === pid) return 'victory';
  if (s?.players[pid]?.out) return 'shock';
  const m = emoState[pid];
  return m && m.until > performance.now() ? m.e : 'idle';
}
function paintEmo(pid) { document.querySelectorAll(`.pt[data-pid="${pid}"]`).forEach((el) => { el.dataset.emo = emoOf(pid); }); }
function setEmo(pid, e, ms) {
  if (pid == null || pid < 0) return;
  emoState[pid] = { e, until: performance.now() + ms };
  G?.emote?.(pid, e);
  paintEmo(pid);
  setTimeout(() => paintEmo(pid), ms + 30);
}
// ảnh đại diện của người chơi pid (chân dung có cảm xúc)
const avatar = (pid, s = S) => charSVG(charOf(s.players[pid], pid), true, emoOf(pid, s)).replace(/^<(\w+) /, `<$1 data-pid="${pid}" `);
function emoEvent(e) {
  switch (e.t) {
    case 'dice': return setEmo(e.pid, 'excited', 2400);
    case 'rent': setEmo(e.to, 'victory', 2400); return setEmo(e.from, 'shock', 2600);
    case 'tax': case 'fee': case 'sell': return setEmo(e.pid, 'shock', 2200);
    case 'buy': case 'upgrade': case 'buyout': case 'mono': case 'bonus': return setEmo(e.pid, 'victory', 2200);
    case 'demolish': case 'burn': setEmo(e.pid, 'victory', 2400); return setEmo(e.from, 'shock', 2600);
  }
}

// ---------- trạng thái giao diện ----------
let mode = null;         // 'local' | 'online'
let S = null;            // trạng thái đã hiển thị xong
let ctl = null;          // bộ điều khiển (LocalCtl | OnlineCtl)
let mySeat = -1;         // ghế của mình khi chơi online
let busy = false;        // đang chạy animation
let winShown = false;
const queue = [];
const view = { pos: [], money: [] };
let timerEnd = 0, timerTotal = 45000;
let stateAt = Date.now();
// đồng hồ đếm ngược của ván
function renderClock() {
  const el = $('#roundInfo');
  if (!S) return;
  const left = S.phase === 'over' ? Math.max(0, timeLeft(S)) : Math.max(0, timeLeft(S) - Math.min(Date.now() - stateAt, 120000));
  const m = Math.floor(left / 60000), sec = Math.floor((left % 60000) / 1000);
  el.textContent = `⏱ ${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  el.classList.toggle('warn', left < 5 * 60000);
}
setInterval(() => { if (S && !$('#game').classList.contains('hidden')) renderClock(); }, 1000);

const isMine = () => {
  if (!S || S.phase === 'over' || busy) return false;
  return mode === 'local' ? !S.players[S.cur].bot : S.cur === mySeat;
};

// ---------- bộ vẽ 3D (Three.js) + VFX Canvas + Cutscene Phá sản ----------
let G = null;
const vfx = createVFX({ get3D: () => G });
let cutscene = null;
let activeMap = 'vn';
const curMapMeta = () => mapMeta(activeMap);
const lvlNames = () => {
  const M = curMapMeta();
  return [M.buyOnly, `${M.houseTitle} cấp 1`, `${M.houseTitle} cấp 2`, `${M.houseTitle} cấp 3`, M.hotelLabel];
};
function makeTileLabels() {
  return BOARD.map((t) => ({ name: t.name, sub: tileSub(t) }));
}
function refreshBoardLabels() {
  if (!tileEls.length) return;
  BOARD.forEach((t, i) => {
    const el = tileEls[i];
    if (!el) return;
    const nm = el.querySelector('.nm');
    if (nm) nm.textContent = t.name;
    const pr = el.querySelector('.pr');
    if (pr && !(S && S.own[i]?.o >= 0)) pr.textContent = tileSub(t);
  });
}
function applyActiveMap(mapKey, { autoTheme = false } = {}) {
  activeMap = syncActiveMap(mapKey);
  const M = curMapMeta();
  refreshBoardLabels();
  const cBack = $('#card3d .back b'), cHead = $('#card3d .cf-head');
  if (cBack) cBack.textContent = M.chanceName.toUpperCase();
  if (cHead) cHead.textContent = M.chanceName.toUpperCase();
  const webSub = $('.tb-title > span:not([class])');
  if (webSub) webSub.textContent = M.short;
  G?.setBoardMap?.(activeMap, makeTileLabels());
  window.__tdSyncMap?.(activeMap, { autoTheme });
}
const SKIN_BASE = document.documentElement.dataset.skinBase || 'skin/';
async function initGL() {
  try {
    const mod = await import(new URL(`${SKIN_BASE}scene3d.js`, document.baseURI).href);   // Three.js 3D dùng chung cho cả bản web & bản app
    if (!mod.webglOK()) return;
    await mod.init({ stage: $('.stage') });
    mod.buildTiles(BOARD.map((t, i) => ({
      type: t.type, name: t.name, sub: tileSub(t),
      band: t.group ? GROUPS[t.group].color : null,
      icon: ICONS[t.icon] && !['city', 'resort'].includes(t.type) ? `assets/icons/${ICONS[t.icon]}.webp` : null,
    })));
    mod.setBoardMap?.(activeMap, makeTileLabels());
    mod.setTheme(document.documentElement.dataset.td || 'midnight');
    window.__td3d = mod;
    mod.setMode($('#game').classList.contains('hidden') ? 'home' : 'game');
    G = mod;
    if (S) { makeTokens(); render(); }
  } catch (err) { console.warn('Không bật được đồ hoạ 3D, dùng bàn cờ 2D:', err); G = null; document.body.classList.remove('gl'); }
}
// ảnh nhân vật toàn thân để làm quân cờ 3D
function tokenImg(p, i) {
  const svg = charSVG(charOf(p, i)).replace(/var\(--c\)/g, p.color)
    .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="416" ');
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

// ---------- dựng bàn cờ ----------
const boardEl = $('#board');
const tokensEl = $('#tokens');
const tileEls = [];
let tokenEls = [];

function gridPos(i) {
  if (i <= 8) return [9, 9 - i];
  if (i <= 16) return [9 - (i - 8), 1];
  if (i <= 24) return [1, 1 + (i - 16)];
  return [1 + (i - 24), 9];
}
const sideOf = (i) => (i % 8 === 0 ? 'corner' : ['b', 'l', 't', 'r'][Math.floor(i / 8)]);
function tileSub(t) {
  switch (t.type) {
    case 'city': case 'resort': return fmt(t.price);
    case 'chance': return 'Rút thẻ';
    case 'tax': return '10% tài sản';
    case 'start': return `Nhận ${fmt(SALARY)}`;
    case 'island': return 'Kẹt 3 lượt';
    case 'festival': return 'Thuê ×2 → ×5';
    case 'airport': return curMapMeta().flySub;
  }
  return '';
}
function buildBoard() {
  BOARD.forEach((t, i) => {
    const el = document.createElement('div');
    const side = sideOf(i);
    const [r, c] = gridPos(i);
    el.style.gridRow = r; el.style.gridColumn = c;
    el.dataset.i = i;
    if (side === 'corner') {
      el.className = `tile corner ${t.type}`;
      el.innerHTML = `${ico(t.icon)}<div class="nm">${esc(t.name)}</div><div class="pr">${tileSub(t)}</div>`;
    } else {
      el.className = `tile side-${side} ${t.type}`;
      const g = t.group ? GROUPS[t.group].color : t.type === 'resort' ? '#18a0b5' : 'transparent';
      const icon = t.type === 'city' || t.type === 'resort' ? '' : ico(t.icon);
      el.innerHTML = `<div class="band" style="--g:${g}"></div><div class="body">${icon}<div class="txt"><div class="nm">${esc(t.name)}</div><div class="pr">${tileSub(t)}</div></div></div>`;
    }
    el.addEventListener('click', () => onTileClick(i));
    boardEl.insertBefore(el, boardEl.querySelector('.center'));
    tileEls[i] = el;
  });
  new ResizeObserver(() => { tokensEl.classList.add('notrans'); layoutTokens(); bldEls.forEach((_, i) => placeBuilding(i)); flagEls.forEach((_, i) => placeFlag(i)); requestAnimationFrame(() => tokensEl.classList.remove('notrans')); }).observe(boardEl);
}

function renderTile(i, s = S) {
  const el = tileEls[i], o = s.own[i], t = BOARD[i];
  if (!o) return;
  const owned = o.o >= 0;
  el.classList.toggle('owned', owned);
  el.classList.toggle('fest', s.festival === i);
  el.classList.toggle('mono', owned && t.type === 'city' && ownsGroup(s, o.o, t.group));
  el.classList.toggle('rfest', isRandFest(s, i));
  if (owned) el.style.setProperty('--own', s.players[o.o].color); else el.style.removeProperty('--own');
  el.querySelector('.pr').textContent = owned ? fmt(rentOf(s, i)) : fmt(t.price);
  if (G) {
    G.updateTile(i, { owned: owned ? s.players[o.o].color : null, price: owned ? fmt(rentOf(s, i)) : fmt(t.price),
      mono: owned && t.type === 'city' && ownsGroup(s, o.o, t.group), fest: s.festival === i, rfest: isRandFest(s, i) });
    G.setBuilding(i, owned ? { owner: o.o, color: s.players[o.o].color, lvl: t.type === 'city' ? o.lvl : 0, style: o.o % 4, type: t.type, festMult: s.festival === i ? s.festMult || 2 : 0 } : null);
  } else renderBuilding(i, s);
}

// ---------- nhà / công trình mọc trên ô (lớp 3D) ----------
const bldLayer = $('#buildings');
const bldEls = [];
// bản app (giao diện TD): bàn cờ luôn nhìn thẳng như trên điện thoại
const IS_APP = document.documentElement.dataset.skin === 'td';
const flatView = IS_APP ? { matches: true, addEventListener() {} } : matchMedia('(max-width: 900px), (orientation: portrait)');
flatView.addEventListener?.('change', () => bldEls.forEach((_, i) => placeBuilding(i)));
function bldAnchor(i) {
  const t = tileEls[i];
  const L = t.offsetLeft, T = t.offsetTop, W = t.offsetWidth, H = t.offsetHeight;
  if (BOARD[i].type === 'resort') {
    // biển luôn ở mép ngoài. Cạnh gần (dưới/phải): chòi phía trong, chữ trên bãi cát.
    // Cạnh xa (trái/trên): chòi là nhà sàn ở mép biển, chữ phía trong -> chòi mọc lên không che chữ.
    switch (sideOf(i)) {
      case 'b': return [L + W / 2, T + H * 0.24];
      case 't': return [L + W / 2, T + H * 0.26];
      case 'l': return [L + W * 0.26, T + H / 2];
      case 'r': return [L + W * 0.24, T + H / 2];
    }
  }
  switch (sideOf(i)) {
    case 'b': return [L + W / 2, T + H * 0.36];
    case 't': return [L + W / 2, T + H * 0.3];
    case 'l': return [L + W * (flatView.matches ? 0.68 : 0.3), T + H / 2];
    case 'r': return [L + W * 0.36, T + H / 2];
  }
  return [L + W / 2, T + H / 2];
}
function placeBuilding(i) {
  const el = bldEls[i];
  if (!el) return;
  const [x, y] = bldAnchor(i);
  el.style.transform = `translate(${x}px, ${y}px)`;
}
// Dựng khối 3D (tường + mái) bằng CSS. Đơn vị cqw (theo bề rộng bàn cờ).
const u = (n) => `${+n.toFixed(3)}cqw`;
function box(w, d, h, cls) {
  return `<div class="m ${cls}">
    <div class="fc top" style="left:${u(-w / 2)};top:${u(-d / 2)};width:${u(w)};height:${u(d)};transform:translateZ(${u(h)})"></div>
    <div class="fc wf" style="left:${u(-w / 2)};top:${u(d / 2 - h)};width:${u(w)};height:${u(h)}"></div>
    <div class="fc wb" style="left:${u(-w / 2)};top:${u(-d / 2 - h)};width:${u(w)};height:${u(h)}"></div>
    <div class="fc wr" style="left:${u(w / 2 - h)};top:${u(-d / 2)};width:${u(h)};height:${u(d)}"></div>
    <div class="fc wl" style="left:${u(-w / 2)};top:${u(-d / 2)};width:${u(h)};height:${u(d)}"></div>
  </div>`;
}
// mái dốc 2 mái (nóc chạy ngang), 2 đầu hồi tam giác. w: dài nóc, d: sâu, r: chiều cao mái
function roof(w, d, h, r, o = 0.35) {
  const D = d + o * 2, W = w + o * 2;
  const L = Math.hypot(D / 2, r), th = ((Math.atan2(r, D / 2) * 180) / Math.PI).toFixed(2);
  return `<div class="m roof" style="transform:translateZ(${u(h)})">
    <div class="fc rf" style="left:${u(-W / 2)};top:${u(D / 2 - L)};width:${u(W)};height:${u(L)};transform:rotateX(-${th}deg)"></div>
    <div class="fc rb" style="left:${u(-W / 2)};top:${u(-D / 2)};width:${u(W)};height:${u(L)};transform:rotateX(${th}deg)"></div>
    <div class="fc gr" style="left:${u(w / 2 - r)};top:${u(-d / 2)};width:${u(r)};height:${u(d)}"></div>
    <div class="fc gl" style="left:${u(-w / 2)};top:${u(-d / 2)};width:${u(r)};height:${u(d)}"></div>
    <div class="fc ridge" style="left:${u(-W / 2)};top:${u(-0.15)};width:${u(W)};height:${u(0.3)};transform:translateZ(${u(r)})"></div>
  </div>`;
}
const lift = (z, html) => `<div class="m" style="transform:translateZ(${u(z)})">${html}</div>`;
// khói / đèn hiệu gắn vào đúng đỉnh mô hình (tự quay mặt về phía người nhìn)
const SMOKE = '<div class="smoke"><i></i><i></i><i></i></div>';
const house = (w, d, h, r, cls, smoke = false) => `<div class="m house ${cls}">${box(w, d, h, 'walls')}${roof(w, d, h, r)}${smoke ? lift(h + r, SMOKE) : ''}</div>`;
const shift = (x, y, html) => `<div class="m" style="transform:translate(${u(x)},${u(y)})">${html}</div>`;
// mái chóp 4 mặt (nhà mái thái / chùa): w cạnh đáy, h độ cao chân mái, r chiều cao mái, o độ vươn mái
function roof4(w, h, r, o = 0.35) {
  const W = w + o * 2, L = Math.hypot(W / 2, r), th = ((Math.atan2(r, W / 2) * 180) / Math.PI).toFixed(2);
  return `<div class="m roof r4" style="transform:translateZ(${u(h)})">
    <div class="fc p4f" style="left:${u(-W / 2)};top:${u(W / 2 - L)};width:${u(W)};height:${u(L)};transform:rotateX(-${th}deg)"></div>
    <div class="fc p4b" style="left:${u(-W / 2)};top:${u(-W / 2)};width:${u(W)};height:${u(L)};transform:rotateX(${th}deg)"></div>
    <div class="fc p4r" style="left:${u(W / 2 - L)};top:${u(-W / 2)};width:${u(L)};height:${u(W)};transform:rotateY(${th}deg)"></div>
    <div class="fc p4l" style="left:${u(-W / 2)};top:${u(-W / 2)};width:${u(L)};height:${u(W)};transform:rotateY(-${th}deg)"></div>
  </div>`;
}
const hip = (w, h, r, cls = '', smoke = false) => `<div class="m house ${cls}">${box(w, w, h, 'walls')}${roof4(w, h, r)}${smoke ? lift(h + r, SMOKE) : ''}</div>`;
// nhà ống phố cổ: nóc mái chạy dọc theo chiều sâu
const tube = (w, d, h, r, smoke = false) => `<div class="m house tube">${box(w, d, h, 'walls')}<div class="m" style="transform:rotateZ(90deg)">${roof(d, w, h, r, 0.12)}</div>${smoke ? lift(h + r, SMOKE) : ''}</div>`;
// nhà hiện đại mái bằng: các khối kính xếp lệch
const deck = (x, y, z, w, d, h, top = 'cap') => lift(z, shift(x, y, box(w, d, h, 'glass') + lift(h, box(w + 0.25, d + 0.25, 0.35, top))));
const hotelTop = (z) => `${lift(z, '<div class="sign">HOTEL</div>')}${lift(z + 1.6, '<div class="beacon"></div>')}`;
const STYLE_NAME = ['Mái ngói', 'Mái chùa', 'Hiện đại', 'Phố cổ'];
// độ cao mô hình theo kiểu + cấp (để đặt bảng lễ hội phía trên)
const MODEL_H = [[3, 5, 7.2, 9, 14.2], [3, 5.2, 7.2, 9.4, 14.6], [3, 3.2, 5.6, 8, 17.6], [3, 4.6, 6.6, 7, 13]];
function model(t, lvl, st = 0) {
  if (t.type === 'resort') return house(4, 3.4, 2.2, 2.8, 'hut');
  switch (st) {
    case 1: // mái chùa
      switch (lvl) {
        case 1: return hip(4, 2.8, 2.2, 'lv1', true);
        case 2: return hip(4.4, 4.6, 2.4, 'lv2', true) + roof4(4.4, 2.3, 0.5, 0.75);
        case 3: return hip(4.8, 6.4, 2.6, 'lv3', true) + roof4(4.8, 2.2, 0.5, 0.75) + roof4(4.8, 4.3, 0.5, 0.65);
        case 4: return `<div class="m hotel">${box(5.6, 5.6, 4, 'walls')}${roof4(5.6, 4, 1.1, 1)}${lift(4.6, box(4.4, 4.4, 3.4, 'walls'))}${roof4(4.4, 8, 1, 0.9)}${lift(8.6, box(3.2, 3.2, 2.6, 'walls'))}${roof4(3.2, 11.2, 2.6, 0.7)}${hotelTop(12.4)}</div>`;
      }
      break;
    case 2: // hiện đại
      switch (lvl) {
        case 1: return deck(0, 0, 0, 4.6, 3.6, 2.6);
        case 2: return deck(0, 0, 0, 4.8, 3.8, 2.4) + deck(0.6, -0.4, 2.75, 3.6, 3, 2.2, 'garden');
        case 3: return deck(0, 0, 0, 5, 4, 2.4) + deck(-0.5, 0.3, 2.75, 4.2, 3.4, 2.2) + deck(0.5, -0.3, 5.3, 3.4, 2.8, 2.2, 'garden');
        case 4: return `<div class="m hotel">${box(4.8, 4.8, 15.4, 'glass tall')}${lift(15.4, box(5.1, 5.1, 0.6, 'cap'))}${hotelTop(16)}</div>`;
      }
      break;
    case 3: // phố cổ: dãy nhà ống tường vàng
      switch (lvl) {
        case 1: return tube(2.6, 4, 3, 1.6, true);
        case 2: return shift(-1.5, 0, tube(2.6, 4, 3, 1.6, true)) + shift(1.5, 0.2, tube(2.6, 4, 4.6, 1.6));
        case 3: return shift(-2.85, 0.2, tube(2.4, 3.8, 3.4, 1.4)) + shift(0, 0, tube(2.4, 4, 5, 1.5, true)) + shift(2.85, 0.2, tube(2.4, 3.8, 4.2, 1.4));
        case 4: return `<div class="m hotel">${tube(4.6, 4.6, 8.2, 2.2)}${hotelTop(10.4)}</div>`;
      }
      break;
  }
  switch (lvl) { // mái ngói (mặc định)
    case 1: return house(4, 3.2, 2.8, 2.1, 'lv1', true);
    case 2: return house(4.4, 3.6, 4.6, 2.3, 'lv2', true);
    case 3: return shift(-0.6, 0, house(4.6, 3.8, 6.4, 2.5, 'lv3', true)) + shift(3.2, 0.6, house(2.4, 2.6, 2.6, 1.6, 'lv1'));
    case 4: return `<div class="m hotel">${box(5.4, 5.4, 11, 'tower')}${lift(11, box(3.8, 3.8, 1.3, 'cap'))}${hotelTop(12.3)}</div>`;
  }
  return '';
}
const LVL_BADGE = ['', 'Cấp 1', 'Cấp 2', 'Cấp 3', 'Khách sạn'];
function renderBuilding(i, s) {
  const o = s.own[i];
  if (!o) return;
  let el = bldEls[i];
  if (!el) { el = document.createElement('div'); el.className = 'bld'; bldLayer.appendChild(el); bldEls[i] = el; placeBuilding(i); }
  const key = o.o < 0 ? '' : `${o.o}|${o.lvl}|${s.festival === i ? s.festMult || 2 : 0}`;
  const prev = el.dataset.key || '';
  if (prev === key) return;
  el.dataset.key = key;
  if (!key) { el.innerHTML = ''; el.className = 'bld'; return; }
  el.style.setProperty('--c', s.players[o.o].color);
  const t = BOARD[i];
  const lvl = t.type === 'city' ? o.lvl : 0;
  const st = o.o % 4;
  const side = sideOf(i);
  el.className = `bld st${st} s-${side}`;
  const [po, pl] = prev.split('|');
  const same = po === String(o.o) && pl === String(o.lvl);          // chỉ đổi trạng thái lễ hội -> không dựng lại
  const upgraded = !same && po === String(o.o) && +pl < o.lvl;      // nâng cấp nhà
  const sparks = upgraded ? `<div class="sparks3">${Array.from({ length: 10 }, (_, k) => `<i style="--a:${k * 36}deg;--d:${k * 35}ms"></i>`).join('')}</div><b class="lvl-badge">⬆ ${LVL_BADGE[lvl]}</b>` : '';
  el.innerHTML = `<div class="gshadow lv${lvl}"></div>${same ? '' : '<div class="dust"></div>'}<div class="grow${same ? ' still' : upgraded ? ' up' : ''}">${side === 'l' || side === 'r' ? `<div class="m" style="transform:rotateZ(-90deg)">${model(t, lvl, st)}</div>` : model(t, lvl, st)}</div>
    <div class="stand">${sparks}${s.festival === i ? `<div class="fest3" style="--fh:${(t.type === 'resort' ? 5.5 : MODEL_H[st][lvl]) + 1}cqw"><div class="bunt">${'<i></i>'.repeat(7)}</div><b>LỄ HỘI ×${s.festMult || 2}</b></div>` : ''}${lvl === 0 && t.type === 'city' ? '<div class="flag"></div>' : ''}</div>`;
}

// ---------- cờ FESTIVAL trên các ô lễ hội ngẫu nhiên ----------
const flagEls = new Map();
// Cổng đặt ở mép xa của ô (phía sau nhà, không che chữ và giá)
function flagAnchor(i) {
  const t = tileEls[i];
  const L = t.offsetLeft, T = t.offsetTop, W = t.offsetWidth, H = t.offsetHeight;
  if (flatView.matches) {
    // điện thoại: cột trái/phải ô thấp -> cổng đứng ở mép trong (sát bãi cỏ) để không đè chữ ô phía trên
    if (sideOf(i) === 'l') return [L + W, T + H * 0.92];
    if (sideOf(i) === 'r') return [L, T + H * 0.92];
    return [L + W / 2, T + H * 0.12];
  }
  switch (sideOf(i)) {
    case 'b': return [L + W / 2, T + H * 0.08];
    case 't': return [L + W / 2, T + H * 0.08];
    case 'l': return [L + W * 0.08, T + H / 2];
    case 'r': return [L + W * 0.08, T + H / 2];
  }
  return [L + W / 2, T + H / 2];
}
function placeFlag(i) { const el = flagEls.get(i); if (!el) return; const [x, y] = flagAnchor(i); el.style.transform = `translate(${x}px, ${y}px)`; }

// Cổng Festival: 2 cột gỗ, băng rôn cong nền xanh chữ vàng, dây cờ tam giác bên dưới
const BUNT_COLORS = ['#ff4d6d', '#ffb703', '#3a86ff', '#ff8c42', '#b15cff', '#06d6a0', '#ffd60a', '#ef476f'];
function archSVG(id) {
  // dây cờ: chấm theo đường cong bậc 2 từ (26,100) qua (100,128) tới (174,100)
  const q = (t, a, c, b) => (1 - t) ** 2 * a + 2 * (1 - t) * t * c + t * t * b;
  let flags = '';
  for (let k = 0; k < 9; k++) {
    const t = 0.07 + k * 0.107, x = q(t, 26, 100, 174), y = q(t, 100, 128, 100);
    const dx = 2 * (1 - t) * (100 - 26) + 2 * t * (174 - 100), dy = 2 * (1 - t) * (128 - 100) + 2 * t * (100 - 128);
    const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
    flags += `<path class="bf" style="animation-delay:${-k * 0.13}s" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${ang.toFixed(1)})" d="M-6 0 L6 0 L0 13Z" fill="${BUNT_COLORS[k % BUNT_COLORS.length]}" stroke="rgba(0,0,0,.18)" stroke-width=".8"/>`;
  }
  const pole = (x) => `
    <rect x="${x - 4}" y="34" width="8" height="136" rx="3" fill="url(#wood${id})"/>
    <rect x="${x - 6}" y="160" width="12" height="10" rx="2" fill="#6b4a26"/>
    <rect x="${x - 5.5}" y="44" width="11" height="6" rx="2" fill="#e8b33a"/>
    <circle cx="${x}" cy="30" r="7" fill="url(#gold${id})" stroke="#9a6a00" stroke-width="1.2"/>
    <path class="pn" d="M${x} 23 L${x} 6 L${x + 20} 12 Z" fill="#ff4d6d" stroke="#b3122e" stroke-width="1"/>
    <line x1="${x}" y1="6" x2="${x}" y2="24" stroke="#6b4a26" stroke-width="2"/>`;
  return `<svg class="arch" viewBox="0 0 200 172" aria-hidden="true">
    <defs>
      <linearGradient id="wood${id}" x1="0" x2="1"><stop offset="0" stop-color="#7a5328"/><stop offset=".45" stop-color="#d9a866"/><stop offset="1" stop-color="#7a5328"/></linearGradient>
      <radialGradient id="gold${id}" cx="35%" cy="30%"><stop offset="0" stop-color="#fff6c2"/><stop offset=".6" stop-color="#ffc531"/><stop offset="1" stop-color="#b77c00"/></radialGradient>
      <linearGradient id="band${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3fd47e"/><stop offset=".55" stop-color="#1f9d55"/><stop offset="1" stop-color="#127a3e"/></linearGradient>
      <path id="tp${id}" d="M30 76 Q100 44 170 76"/>
    </defs>
    ${pole(18)}${pole(182)}
    <g class="sway">
      <!-- đuôi băng rôn gấp ở 2 đầu -->
      <path d="M30 60 L4 66 L14 78 L4 92 L32 88 Z" fill="#0f6a33" stroke="#0a4f26" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M170 60 L196 66 L186 78 L196 92 L168 88 Z" fill="#0f6a33" stroke="#0a4f26" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M30 60 L32 88 L24 84 Z" fill="#0a4f26"/><path d="M170 60 L168 88 L176 84 Z" fill="#0a4f26"/>
      <!-- băng rôn cong -->
      <path d="M24 56 Q100 22 176 56 L176 92 Q100 58 24 92 Z" fill="url(#band${id})" stroke="#ffd23f" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M30 62 Q100 30 170 62" fill="none" stroke="#ffe680" stroke-width="1.2" stroke-dasharray="2 4" opacity=".9"/>
      <path d="M30 86 Q100 54 170 86" fill="none" stroke="#ffe680" stroke-width="1.2" stroke-dasharray="2 4" opacity=".9"/>
      <path d="M40 50 Q100 26 160 50" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".25"/>
      <text font-family="'Be Vietnam Pro','Segoe UI',Arial,sans-serif" font-weight="900" font-size="22" letter-spacing="1.5"
            fill="#ffe14d" stroke="#0a4f26" stroke-width="4" paint-order="stroke"><textPath href="#tp${id}" startOffset="50%" text-anchor="middle">FESTIVAL</textPath></text>
      <!-- dây cờ -->
      <path d="M22 98 Q100 130 178 98" fill="none" stroke="#5b4630" stroke-width="1.6"/>
      <g class="bunt">${flags}</g>
    </g>
    <!-- lấp lánh -->
    <path class="tw" d="M100 6 l2.5 6 6 2.5 -6 2.5 -2.5 6 -2.5 -6 -6 -2.5 6 -2.5Z" fill="#fff6b0"/>
    <path class="tw t2" d="M60 22 l1.8 4.2 4.2 1.8 -4.2 1.8 -1.8 4.2 -1.8 -4.2 -4.2 -1.8 4.2 -1.8Z" fill="#fff6b0"/>
    <path class="tw t3" d="M142 20 l1.8 4.2 4.2 1.8 -4.2 1.8 -1.8 4.2 -1.8 -4.2 -4.2 -1.8 4.2 -1.8Z" fill="#fff6b0"/>
  </svg>`;
}
function renderFlags(s = S, fresh = false) {
  if (G) return G.setFestGates(s?.randFests || [], fresh);
  const want = new Set(s?.randFests || []);
  for (const [i, el] of flagEls) if (!want.has(i)) { el.remove(); flagEls.delete(i); }
  for (const i of want) {
    if (flagEls.has(i)) continue;
    const el = document.createElement('div');
    el.className = `fflag s-${sideOf(i)}${fresh ? ' fresh' : ''}`;
    el.innerHTML = `<div class="stand">${archSVG(i)}</div>`;
    bldLayer.appendChild(el);
    flagEls.set(i, el);
    placeFlag(i);
  }
}
flatView.addEventListener?.('change', () => flagEls.forEach((_, i) => placeFlag(i)));

// ---------- hiệu ứng nhà sụp (phá / bán) ----------
function debris([x, y], colors, n = 18) {
  for (let k = 0; k < n; k++) {
    const el = fxNode('debris');
    el.style.background = colors[k % colors.length];
    const a = Math.random() * Math.PI * 2, r = 40 + Math.random() * 70, up = 50 + Math.random() * 60;
    el.animate([
      { transform: `translate(${x}px, ${y}px) rotate(0deg)`, opacity: 1 },
      { transform: `translate(${x + Math.cos(a) * r * 0.6}px, ${y - up}px) rotate(${180 + Math.random() * 180}deg)`, opacity: 1, offset: 0.4 },
      { transform: `translate(${x + Math.cos(a) * r}px, ${y + 30 + Math.sin(a) * 20}px) rotate(${360 + Math.random() * 360}deg)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 300, easing: 'cubic-bezier(.3,.6,.5,1)', fill: 'both' }).onfinish = () => el.remove();
  }
}
function dustCloud([x, y], n = 7) {
  for (let k = 0; k < n; k++) {
    const el = fxNode('dust-puff');
    const dx = (k - (n - 1) / 2) * 16;
    el.animate([
      { transform: `translate(${x + dx}px, ${y}px) scale(.3)`, opacity: .9 },
      { transform: `translate(${x + dx * 1.8}px, ${y - 24 - Math.random() * 18}px) scale(1.6)`, opacity: 0 },
    ], { duration: 1000, delay: k * 30, easing: 'ease-out', fill: 'both' }).onfinish = () => el.remove();
  }
}
async function collapse(i, color, dur = 700) {
  if (G) { G.collapse(i); sfx.pay(); return sleep(dur); }
  const el = bldEls[i];
  if (!el || !el.querySelector('.grow')) return;
  const xy = tileXY(i);
  el.classList.add('crumble');
  debris(xy, [color, '#c9a77a', '#8a7a70', '#e9d9b8']);
  dustCloud(xy);
  sfx.pay();
  await sleep(dur);
}

function makeTokens() {
  if (G) G.setTokens(S.players.map((p, i) => ({ img: tokenImg(p, i), color: p.color, char: charOf(p, i), bot: !!p.bot, mine: mode === 'online' ? i === mySeat : !p.bot }))).then(() => layoutTokens());
  tokensEl.innerHTML = '';
  tokensEl.appendChild(markerEl);
  tokenEls = S.players.map((p, i) => {
    const el = document.createElement('div');
    el.className = 'token';
    el.style.setProperty('--c', p.color);
    el.title = p.name;
    el.innerHTML = `<div class="shadow"></div><div class="stand"><div class="fig">${charSVG(charOf(p, i))}</div></div>`;
    tokensEl.appendChild(el);
    return el;
  });
}
function hop(pid) { const el = tokenEls[pid]; if (!el) return; el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop'); }
const SLOTS = [[0, 0], [-1, -0.8], [1, -0.8], [-1, 0.9], [1, 0.9]];
function layoutTokens(anim) {
  if (!S) return;
  if (G) {
    const groups = {};
    S.players.forEach((p, i) => { if (!p.out) (groups[view.pos[i]] ||= []).push(i); });
    S.players.forEach((p, i) => {
      if (view.pos[i] == null) return;
      const g = groups[view.pos[i]] || [i];
      G.placeToken(i, { tile: view.pos[i], k: g.indexOf(i), n: g.length, out: p.out }, anim && anim.pid === i ? anim : {});
    });
    return;
  }
  const unit = boardEl.clientWidth * 0.019;
  const groups = {};
  S.players.forEach((p, i) => { if (!p.out) (groups[view.pos[i]] ||= []).push(i); });
  S.players.forEach((p, i) => {
    const el = tokenEls[i];
    if (!el) return;
    el.classList.toggle('out', p.out);
    if (p.out) return;
    const pos = view.pos[i];
    const t = tileEls[pos];
    const g = groups[pos];
    const k = g.length === 1 ? 0 : g.indexOf(i) + 1;
    const side = sideOf(pos);
    const fx = side === 'l' ? 0.5 : side === 'r' ? 0.62 : 0.5;
    const fy = side === 'b' ? 0.62 : side === 't' ? 0.52 : side === 'corner' ? 0.55 : 0.5;
    const x = t.offsetLeft + t.offsetWidth * fx + SLOTS[k][0] * unit;
    const y = t.offsetTop + t.offsetHeight * fy + SLOTS[k][1] * unit;
    el.style.transform = `translate(${x}px, ${y}px)`;
  });
}

// ---------- đánh dấu ô sẽ dừng ----------
const markerEl = document.createElement('div');
markerEl.className = 'marker hidden';
markerEl.innerHTML = '<div class="ring"></div><div class="stand"><div class="pin"><b></b><i></i></div></div>';
let targetTile = -1;
function tileCenter(i) { const t = tileEls[i]; return [t.offsetLeft + t.offsetWidth / 2, t.offsetTop + t.offsetHeight / 2]; }
function showTarget(i, label) {
  if (G) { targetTile = i; return G.setTarget(i, label); }
  hideTarget();
  targetTile = i;
  const [x, y] = tileCenter(i);
  markerEl.style.transform = `translate(${x}px, ${y}px)`;
  markerEl.querySelector('b').textContent = label;
  markerEl.classList.remove('hidden');
  tileEls[i].classList.add('target');
}
function hideTarget() {
  if (G) { targetTile = -1; return G.setTarget(-1); }
  markerEl.classList.add('hidden');
  if (targetTile >= 0) tileEls[targetTile].classList.remove('target');
  targetTile = -1;
}
function stepFlash(i) { if (G) return G.stepFlash(i); const t = tileEls[i]; t.classList.remove('stepped'); void t.offsetWidth; t.classList.add('stepped'); }

// ---------- hiệu ứng tiền bay, số tiền, tem ----------
const fxEl = $('#fx');
const mid = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
const tileXY = (i) => (G ? G.tileScreen(i) : mid(tileEls[i]));
const cardXY = (pid) => { const el = document.querySelector(`.pc[data-pid="${pid}"] .tk`); return el ? mid(el) : [innerWidth / 2, innerHeight / 2]; };
function fxNode(cls, html = '') { const el = document.createElement('div'); el.className = cls; el.innerHTML = html; fxEl.appendChild(el); return el; }
function coins(fromXY, toXY, n = 10) {
  vfx.coinStream(fromXY, toXY, { count: n });
}
const boardXY = () => (G ? G.centerScreen() : mid($('#board .center')));

// ---------- băng rôn thông báo giữa bàn ----------
async function banner(title, sub, color, dur) {
  const [x, y] = boardXY();
  const el = fxNode('banner', `<b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`);
  el.style.setProperty('--bc', color);
  const at = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
  el.animate([
    { transform: `${at} scale(.2) rotate(-8deg)`, opacity: 0 },
    { transform: `${at} scale(1.15) rotate(2deg)`, opacity: 1, offset: 0.14 },
    { transform: `${at} scale(1) rotate(0deg)`, opacity: 1, offset: 0.24 },
    { transform: `${at} scale(1) rotate(0deg)`, opacity: 1, offset: 0.85 },
    { transform: `${at} scale(.85)`, opacity: 0 },
  ], { duration: dur, easing: 'ease-out', fill: 'both' }).onfinish = () => el.remove();
  await sleep(dur);
}

// ---------- đống tiền giữa bàn: xu vàng (ít) -> xấp tiền (vừa) -> thỏi vàng (nhiều) ----------
const pileLayer = $('#pile');
// khối hộp 3 mặt nhìn thấy (trên, trước, phải)
const slab = (w, d, h, cls, x, y, z) => `<div class="it ${cls}" style="--x:${u(x)};--y:${u(y)};--z:${u(z)}">
  <div class="fc top" style="left:${u(-w / 2)};top:${u(-d / 2)};width:${u(w)};height:${u(d)};transform:translateZ(${u(h)})"></div>
  <div class="fc wf" style="left:${u(-w / 2)};top:${u(d / 2 - h)};width:${u(w)};height:${u(h)}"></div>
  <div class="fc wr" style="left:${u(w / 2 - h)};top:${u(-d / 2)};width:${u(h)};height:${u(d)}"></div></div>`;
const CASH_POS = [[-2.75, 0, 0], [2.75, 0, 0], [-2.75, -2.95, 0], [2.75, -2.95, 0], [-2.75, 2.95, 0], [2.75, 2.95, 0],
  [-2.75, -1.47, 1], [2.75, -1.47, 1], [-2.75, 1.47, 1], [2.75, 1.47, 1], [-2.75, 0, 2], [2.75, 0, 2]];
const GOLD_POS = [[0, -1.2, 0], [0, 1.2, 0], [0, -3.6, 0], [0, 3.6, 0], [0, 0, 1], [0, -2.4, 1], [0, 2.4, 1], [0, -1.2, 2], [0, 1.2, 2]];
const COIN_POS = [[0, 0], [3.3, -1.1], [-3.1, 1.3], [0.7, 3.4]];
/** amount tính bằng triệu. Trả về [html các món, chiều cao đống] */
function pileItems(amount) {
  const items = [];
  let top = 0;
  const coinStack = (k, x, y) => { for (let j = 0; j < k; j++) items.push(`<div class="it coin3" style="--x:${u(x)};--y:${u(y)};--z:${u(j * 0.36)}"></div>`); top = Math.max(top, k * 0.36); };
  if (amount < 100) {
    const stacks = Math.min(4, 1 + Math.floor(amount / 30));
    for (let k = 0; k < stacks; k++) coinStack(3 + ((Math.round(amount) + k * 3) % 5), COIN_POS[k][0], COIN_POS[k][1]);
  } else if (amount < 600) {
    const n = Math.min(12, Math.max(2, Math.round(amount / 50)));
    for (let k = 0; k < n; k++) { const [x, y, l] = CASH_POS[k]; items.push(slab(5.2, 2.7, 1.1, 'cash', x, y, l * 1.15)); top = Math.max(top, (l + 1) * 1.15); }
  } else {
    const n = Math.min(9, 2 + Math.floor(amount / 300));
    for (let k = 0; k < n; k++) { const [x, y, l] = GOLD_POS[k]; items.push(slab(5, 2.1, 1.35, 'gold', x - 1.6, y, l * 1.4)); top = Math.max(top, (l + 1) * 1.4); }
    coinStack(7, 4.6, -1.8); coinStack(4, 5, 1.6);
  }
  return [items.map((h, k) => h.replace('style="', `style="animation-delay:${k * 70}ms;`)).join(''), top];
}
/** Hiện đống tiền + con số chạy ở giữa bàn. onMid: gọi khi đống tiền đã hiện xong (vd. cho xu bay về chủ đất) */
async function showPile(amount, { minus = false, dur = 2000, onMid } = {}) {
  if (G) {
    const [x, y] = G.showPile(amount);
    const el = fxNode('pile-num3' + (minus ? ' minus' : ''), '<b></b>');
    el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    const num = el.firstChild, t0 = performance.now(), cu = Math.min(900, dur * 0.45);
    const run = (now) => { const k = Math.min(1, (now - t0) / cu); num.textContent = (minus ? '-' : '') + fmtFull(Math.round(amount * (1 - (1 - k) ** 3))); if (k < 1 && el.isConnected) requestAnimationFrame(run); };
    run(t0);
    for (let k = 0; k < 5; k++) setTimeout(sfx.clink, 120 + k * 110);
    await sleep(dur * 0.6);
    onMid?.();
    await sleep(dur * 0.4 - 250);
    el.classList.add('out');
    await sleep(250);
    el.remove(); G.clearPile();
    return;
  }
  const [html, top] = pileItems(amount);
  const rootEl = document.createElement('div');
  rootEl.className = 'pile-root';
  rootEl.innerHTML = `${html}<div class="pile-lift" style="transform:translateZ(${u(top + 4.5)})"><div class="pile-num${minus ? ' minus' : ''}"><b></b></div></div>`;
  pileLayer.appendChild(rootEl);
  boardEl.classList.add('paying');
  const num = rootEl.querySelector('b'), t0 = performance.now(), cu = Math.min(900, dur * 0.45);
  const run = (now) => {
    const k = Math.min(1, (now - t0) / cu);
    num.textContent = (minus ? '-' : '') + fmtFull(Math.round(amount * (1 - (1 - k) ** 3)));
    if (k < 1 && rootEl.isConnected) requestAnimationFrame(run);
  };
  run(t0);
  for (let k = 0; k < 5; k++) setTimeout(sfx.clink, 120 + k * 110);
  await sleep(dur * 0.6);
  onMid?.();
  await sleep(dur * 0.4 - 300);
  rootEl.classList.add('out');
  await sleep(300);
  rootEl.remove();
  if (!pileLayer.childElementCount) boardEl.classList.remove('paying');
}
function floatAt([x, y], text) {
  const el = fxNode('float-at', esc(text));
  el.animate([
    { transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(.6)`, opacity: 0 },
    { transform: `translate(${x}px, ${y - 30}px) translate(-50%, -50%) scale(1.1)`, opacity: 1, offset: 0.25 },
    { transform: `translate(${x}px, ${y - 60}px) translate(-50%, -50%) scale(1)`, opacity: 0 },
  ], { duration: 1300, easing: 'ease-out', fill: 'both' }).onfinish = () => el.remove();
}
function burst(xy, color, n = 18) {
  vfx.burst(xy, { color, color2: '#fff7d6', count: n, speed: 270, gravity: 220, size: 4.5, life: 0.72 });
  vfx.ring(xy, { color, maxR: 88, dur: 0.48, lineW: 4, count: 1 });
}

// ---------- hiệu ứng ĐỘC QUYỀN: các ô sáng lần lượt, sóng vàng, dải sáng nối cụm, vương miện rơi ----------
function monoFx(tiles, pcolor) {
  const pts = tiles.map((k) => tileXY(k));
  // làm tối phần còn lại của màn hình, rọi sáng vào cụm
  const gx = pts.reduce((a, p) => a + p[0], 0) / pts.length, gy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const spread = Math.max(140, ...pts.map((p) => Math.hypot(p[0] - gx, p[1] - gy) + 110));
  const dim = fxNode('mono-dim');
  dim.style.background = `radial-gradient(circle ${spread}px at ${gx}px ${gy}px, transparent 55%, rgba(20,10,40,.5) 100%)`;
  dim.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration: 2400, fill: 'both' }).onfinish = () => dim.remove();
  tiles.forEach((k, j) => setTimeout(() => {
    const el = tileEls[k];
    el.classList.remove('mono-pop'); void el.offsetWidth; el.classList.add('mono-pop');
    setTimeout(() => el.classList.remove('mono-pop'), 1300);
    const [x, y] = pts[j];
    const ring = fxNode('mono-ring');
    ring.animate([
      { transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(.2)`, opacity: 1 },
      { transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(2.6)`, opacity: 0 },
    ], { duration: 900, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' }).onfinish = () => ring.remove();
    const beam = fxNode('mono-beam');
    beam.animate([
      { transform: `translate(${x}px, ${y}px) translate(-50%, -100%) scaleY(0)`, opacity: 0 },
      { transform: `translate(${x}px, ${y}px) translate(-50%, -100%) scaleY(1)`, opacity: 1, offset: 0.25 },
      { transform: `translate(${x}px, ${y}px) translate(-50%, -100%) scaleY(1.1)`, opacity: 0 },
    ], { duration: 1500, easing: 'ease-out', fill: 'both' }).onfinish = () => beam.remove();
    burst([x, y], '#ffd34d', 18); burst([x, y], pcolor, 10);
    sfx.clink();
  }, j * 260));
  // dải sáng vàng chạy nối các ô
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'mono-chain'); svg.setAttribute('width', innerWidth); svg.setAttribute('height', innerHeight);
  const pl = document.createElementNS(svgNS, 'polyline');
  pl.setAttribute('points', pts.map((p) => p.join(',')).join(' '));
  svg.appendChild(pl); fxEl.appendChild(svg);
  const len = pts.reduce((a, p, j) => a + (j ? Math.hypot(p[0] - pts[j - 1][0], p[1] - pts[j - 1][1]) : 0), 0) || 1;
  pl.style.strokeDasharray = len; pl.style.strokeDashoffset = len;
  pl.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 260 * Math.max(1, tiles.length - 1), easing: 'linear', fill: 'forwards' });
  svg.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 2300, fill: 'forwards' }).onfinish = () => svg.remove();
  // vương miện rơi xuống giữa cụm
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const crown = fxNode('mono-crown', '👑');
  crown.style.setProperty('--pc', pcolor);
  crown.animate([
    { transform: `translate(${cx}px, ${cy - 160}px) translate(-50%, -50%) scale(.4) rotate(-20deg)`, opacity: 0 },
    { transform: `translate(${cx}px, ${cy - 30}px) translate(-50%, -50%) scale(1.25) rotate(6deg)`, opacity: 1, offset: 0.3 },
    { transform: `translate(${cx}px, ${cy - 46}px) translate(-50%, -50%) scale(1) rotate(0deg)`, opacity: 1, offset: 0.45 },
    { transform: `translate(${cx}px, ${cy - 46}px) translate(-50%, -50%) scale(1.05)`, opacity: 1, offset: 0.8 },
    { transform: `translate(${cx}px, ${cy - 90}px) translate(-50%, -50%) scale(.8)`, opacity: 0 },
  ], { duration: 2400, easing: 'cubic-bezier(.3,.8,.3,1)', fill: 'both', delay: 200 }).onfinish = () => crown.remove();
}

// ---------- lá bài Cơ Hội lật 3D ----------
const CARD_TO = { 0: '🏁', 31: '🐢', 17: '🏮', 24: '✈️', 16: '🎆' };
const COSMOS_CARD_TO = { 0: '🚀', 31: '☀️', 17: '🪐', 24: '🛸', 16: '💥' };
function cardLook(e) {
  const sp = activeMap === 'cosmos';
  switch (e.kind) {
    case 'money': return e.amount > 0 ? [sp ? '💎' : '🧧', 'good'] : ['💸', 'bad'];
    case 'collectEach': return [sp ? '🌌' : '🧧', 'good'];
    case 'freeCard': return [sp ? '🚀' : '🛟', 'good'];
    case 'payEach': case 'repairs': return ['💸', 'bad'];
    case 'demolish': return ['💥', 'fire'];
    case 'burn': return ['🔥', 'fire'];
    case 'hostFest': return [sp ? '💥' : '🎆', 'good'];
    case 'island': return [sp ? '🕳️' : '🌴', 'bad'];
    case 'moveBy': return [sp ? '☄️' : '🛵', 'bad'];
    case 'nearestResort': return [sp ? '🛰️' : '⛱️', 'move'];
    case 'move': return [(sp ? COSMOS_CARD_TO[e.to] : CARD_TO[e.to]) || (sp ? '🛸' : '✈️'), e.to === 0 ? 'good' : 'move'];
  }
  return [sp ? '🌀' : '🧧', 'move'];
}
async function showCard(e) {
  const [icon, tone] = cardLook(e);
  const st = $('#cardStage'), c = $('#card3d');
  c.className = `card3d ${tone}`;
  c.querySelector('.cf-ic').innerHTML = ico(icon, 'ic');
  c.querySelector('.cf-text').textContent = e.text;
  st.classList.remove('hidden');
  sfx.card(tone);
  setTimeout(() => vfx.cardAura([innerWidth * 0.5, innerHeight * 0.5], tone), Math.round(ANIM.card * 0.24));
  const a = c.animate([
    // không animate opacity: opacity làm trình duyệt ép phẳng khối 3D -> lộ mặt sau
    { transform: 'translateY(-40vh) scale(.05) rotateY(0deg) rotateZ(-14deg)' },
    { transform: 'translateY(0) scale(1) rotateY(0deg) rotateZ(0deg)', offset: 0.16 },
    { transform: 'translateY(0) scale(1.06) rotateY(180deg) rotateZ(0deg)', offset: 0.34 },
    { transform: 'translateY(0) scale(1) rotateY(180deg) rotateZ(0deg)', offset: 0.86 },
    { transform: 'translateY(16vh) scale(.02) rotateY(180deg) rotateZ(8deg)' },
  ], { duration: ANIM.card, easing: 'ease-in-out', fill: 'forwards' });
  await a.finished.catch(() => {});
  st.classList.add('hidden');
}

// ---------- xúc xắc khối lập phương ----------
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
// góc xoay để đưa mặt n lên trên (về phía người nhìn)
const FACE_ROT = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
const dieEls = [$('#die0'), $('#die1')];
const dieSpin = [{ x: 0, y: 0, n: 1 }, { x: 0, y: 0, n: 1 }];
dieEls.forEach((d) => {
  d.innerHTML = `<div class="cube">${[1, 2, 3, 4, 5, 6].map((n) => `<div class="face f${n}">${Array.from({ length: 9 }, (_, k) => `<i class="${PIPS[n].includes(k) ? 'on' : ''}"></i>`).join('')}</div>`).join('')}</div>`;
});
function setDie(k, n) {
  const st = dieSpin[k];
  st.n = n;
  const [rx, ry] = FACE_ROT[n];
  dieEls[k].firstElementChild.style.transform = `translateZ(calc(var(--s) / 2)) rotateX(${rx + st.x}deg) rotateY(${ry + st.y}deg)`;
}
function showDice(d) { if (G) return G.showDice(d); d.forEach((n, k) => { if (dieSpin[k].n !== n || !dieEls[k].firstElementChild.style.transform) setDie(k, n); }); }
async function rollDice(d) {
  const isDouble = d[0] === d[1];
  if (G) {
    const p = G.rollDice(d, ANIM.dice);
    for (let k = 0; k < 5; k++) setTimeout(() => sfx.dice(k), k * ANIM.dice / 7.5);
    setTimeout(() => sfx.diceLand(), Math.round(ANIM.dice * 0.54));
    await p;
    if (isDouble) {
      sfx.diceDouble();
      vfx.doubleBurst(boardXY(), '#ffd86b');
      G.doubleRollFx?.('#ffd86b');
    }
    return;
  }
  d.forEach((n, k) => {
    const st = dieSpin[k];
    st.x += 360 * (2 + Math.floor(Math.random() * 2)) * (Math.random() < 0.5 ? 1 : -1);
    st.y += 360 * (1 + Math.floor(Math.random() * 2)) * (Math.random() < 0.5 ? 1 : -1);
    dieEls[k].classList.remove('hop'); void dieEls[k].offsetWidth; dieEls[k].classList.add('hop');
    setDie(k, n);
  });
  for (let k = 0; k < 6; k++) { sfx.dice(k); await sleep(ANIM.dice / 7); }
  sfx.diceLand();
  await sleep(ANIM.dice / 7);
  if (isDouble) { sfx.diceDouble(); vfx.doubleBurst(boardXY(), '#ffd86b'); }
}

// ---------- người chơi ----------
function renderPlayers(s = S) {
  const M = curMapMeta();
  $('#players').innerHTML = s.players.map((p, i) => {
    const props = ownedBy(s, i).length;
    const tag = p.bot ? 'máy' : (mode === 'online' && i === mySeat ? 'bạn' : '');
    const st = [props ? `${activeMap === 'cosmos' ? '🪐' : '🏠'} ${props} ${M.landNoun}` : `Chưa có ${M.landNoun}`, p.island ? `${M.islandIcon} kẹt ${p.island}` : '', p.travel ? M.airportIcon : '', p.freeCards ? `🛟×${p.freeCards}` : '', p.out ? '💥 phá sản' : ''].filter(Boolean).join(' · ');
    const moneyVal = s === S ? view.money[i] : p.money;
    const debtWarn = !p.out && moneyVal < 0;
    return `<div class="pc${i === s.cur && s.phase !== 'over' ? ' cur' : ''}${p.out ? ' out' : ''}${debtWarn ? ' debt-warn' : ''}" style="--c:${p.color}" data-pid="${i}">
      <div class="tk">${avatar(i, s)}</div>
      <div class="nm">${esc(p.name)}${tag ? `<small>${tag}</small>` : ''}</div>
      <div class="mn${moneyVal < 0 ? ' neg' : ''}">${fmtFull(moneyVal)}</div>
      <div class="st">${st}</div>
      <div class="nw">Tổng ${fmt(netWorth(s, i))}</div>
    </div>`;
  }).join('');
}
function pulsePlayerCard(pid) {
  const card = document.querySelector(`.pc[data-pid="${pid}"]`);
  if (!card) return;
  card.classList.remove('hit-pulse');
  void card.offsetWidth;
  card.classList.add('hit-pulse');
}
function updMoney(pid) {
  const el = document.querySelector(`.pc[data-pid="${pid}"] .mn`);
  if (el) { el.textContent = fmtFull(view.money[pid]); el.classList.toggle('neg', view.money[pid] < 0); }
}
function floatMoney(pid, delta) {
  const card = document.querySelector(`.pc[data-pid="${pid}"]`);
  if (!card) return;
  const f = document.createElement('div');
  f.className = `float ${delta > 0 ? 'plus' : 'minus'}`;
  f.textContent = (delta > 0 ? '+' : '') + fmt(delta);
  card.appendChild(f);
  setTimeout(() => f.remove(), 1100);
}

// ---------- dòng tin nhanh (thay cho nhật ký) + chat ----------
const tickerEl = $('#ticker');
function addLog(text) {
  tickerEl.textContent = text;
  tickerEl.classList.remove('show'); void tickerEl.offsetWidth; tickerEl.classList.add('show');
}
function addChat(name, text) {
  const el = document.createElement('div');
  el.className = 'bubble';
  el.innerHTML = `<b>${esc(name)}</b> ${esc(text)}`;
  $('#bubbles').appendChild(el);
  while ($('#bubbles').childElementCount > 4) $('#bubbles').firstChild.remove();
  setTimeout(() => el.remove(), 6000);
}

// ---------- vùng thao tác ở giữa bàn ----------
let picks = new Set();
const sellSel = new Set();   // các ô đang tick để bán khi nợ
const sellValue = (k) => Math.floor(tileValue(S, k) * SELL_RATE);
function toggleSell(k) { if (sellSel.has(k)) sellSel.delete(k); else sellSel.add(k); renderActions(); }
function setPicks(list) {
  picks = new Set(list);
  tileEls.forEach((el, i) => { el.classList.toggle('pick', picks.has(i)); el.classList.toggle('dim', picks.size > 0 && !picks.has(i)); });
  G?.setPicks(list);
}
function offerHead(i) {
  const t = BOARD[i], M = curMapMeta();
  const g = t.group ? GROUPS[t.group] : null;
  return `<div class="o-head"><span class="gbar" style="background:${g ? g.color : '#18a0b5'}"></span>${ico(t.icon, 'oi')} ${esc(t.name)}<small class="muted" style="font-weight:600;font-size:.7em">${g ? esc(g.name) : M.resortLabel}</small></div>`;
}

let lastDebtSeq = -1;
function renderActions() {
  const box = $('#actions');
  const p = S.players[S.cur];
  const M = curMapMeta(), LVL_NAME = lvlNames();
  const lbl = $('#turnLabel');
  lbl.style.setProperty('--pc', p.color);
  lbl.innerHTML = S.phase === 'over' ? '' : `<span class="tk" style="--c:${p.color}">${avatar(S.cur)}</span>${isMineRaw() ? (mode === 'local' && S.players.filter((q) => !q.bot).length > 1 ? `Lượt của ${esc(p.name)}` : 'Lượt của bạn') : `Lượt của ${esc(p.name)}`}`;
  setPicks([]);
  tileEls.forEach((el) => el.classList.remove('chosen'));
  G?.setChosen([]);
  const side = $('#sidePanel');
  side.classList.add('hidden');
  if (S.phase !== 'debt') sellSel.clear();
  if (busy || S.phase === 'over') { box.innerHTML = ''; return; }
  if (!isMine()) { box.innerHTML = ''; return; }
  const pd = S.pending;
  let h = '';
  switch (S.phase) {
    case 'roll':
      if (p.island) {
        h = `<div class="msg">${M.islandIcon} Bạn đang kẹt ở ${M.islandName} (còn ${p.island} lượt)</div>
          <div class="row"><button class="btn primary" data-a="roll">🎲 Gieo tìm đôi</button>
          <button class="btn gold" data-a="payBail" ${p.money < BAIL ? 'disabled' : ''}>${M.bailBtnIcon} Trả ${fmt(BAIL)}</button>
          ${p.freeCards ? `<button class="btn green" data-a="useCard">🛟 Dùng ${M.cardEscape}</button>` : ''}</div>`;
      } else {
        h = `${S.rolledDouble ? '<div class="msg">🎲 Gieo đôi! Bạn được gieo tiếp</div>' : ''}
          <button class="btn primary big-roll" data-a="roll"><img class="bi" src="assets/icons/die.webp" alt="">Gieo xúc xắc</button>`;
      }
      break;
    case 'travel':
      h = `<div class="msg">${M.airportIcon} Chọn ô để ${M.flyVerb} tới · phí <b>${p.freeFly ? 'miễn phí 🎁' : fmtFull(AIRPORT_FEE)}</b></div><button class="btn" data-a="skip">Không ${M.flyVerb}, gieo xúc xắc</button>`;
      setPicks(BOARD.map((_, i) => i).filter((i) => canFly(S, S.cur, i)));
      break;
    case 'target':
      h = `<div class="msg">${pd.kind === 'burn' ? `🔥 Chọn ${M.houseLabel} của đối thủ để <b>${activeMap === 'cosmos' ? 'giảm 1 cấp' : 'đốt'}</b> (giảm 1 cấp)` : `💥 Chọn ${M.houseLabel} của đối thủ để <b>phá</b>`}</div><button class="btn" data-a="skip">Bỏ qua</button>`;
      setPicks(pd.tiles);
      break;
    case 'buy': {
      const i = pd.tile, t = BOARD[i];
      if (t.type === 'resort') {
        h = `<div class="offer">${offerHead(i)}<div class="sub">Thuê khi có 1 ${M.resortLabel.toLowerCase()}: ${fmt(RESORT_RENT[1])} · càng nhiều càng cao</div>
          <div class="row"><button class="btn green" data-a="buy" data-lvl="0" ${p.money < t.price ? 'disabled' : ''}>Mua ${fmt(t.price)}</button><button class="btn" data-a="skip">Bỏ qua</button></div></div>`;
      } else {
        const btns = [0, 1, 2, 3].map((l) => {
          const cost = t.price + buildCost(i, 0, l);
          return `<button class="btn ${l ? 'gold' : 'green'}" data-a="buy" data-lvl="${l}" ${p.money < cost ? 'disabled' : ''}>${LVL_NAME[l]}<small>trả ${fmt(cost)} · thuê ${fmt(t.rent[l])}</small></button>`;
        }).join('');
        h = `<div class="offer">${offerHead(i)}<div class="lvls">${btns}</div><button class="btn" data-a="skip">Bỏ qua</button></div>`;
      }
      break;
    }
    case 'upgrade': {
      const i = pd.tile, t = BOARD[i], o = S.own[i];
      const btns = [];
      for (let l = o.lvl + 1; l <= maxBuildLevel(S, i); l++) {
        const cost = buildCost(i, o.lvl, l);
        btns.push(`<button class="btn ${l === 4 ? 'primary' : 'gold'}" data-a="upgrade" data-lvl="${l}" ${p.money < cost ? 'disabled' : ''}>${LVL_NAME[l]}<small>trả ${fmt(cost)} · thuê ${fmt(t.rent[l])}</small></button>`);
      }
      h = `<div class="offer">${offerHead(i)}<div class="sub">${M.landNoun[0].toUpperCase() + M.landNoun.slice(1)} của bạn — hiện có ${o.lvl ? LVL_NAME[o.lvl].toLowerCase() : M.landTitle.toLowerCase()}. Nâng cấp?</div><div class="lvls">${btns.join('')}</div><button class="btn" data-a="skip">Để sau</button></div>`;
      break;
    }
    case 'buyout': {
      const i = pd.tile, owner = S.players[S.own[i].o];
      const cost = buyoutCost(S, i);
      h = `<div class="offer">${offerHead(i)}<div class="sub">Mua lại từ <b style="color:${owner.color}">${esc(owner.name)}</b> với giá gấp ${BUYOUT_RATE} lần giá trị</div>
        <div class="row"><button class="btn primary" data-a="buyout" ${p.money < cost ? 'disabled' : ''}>🤝 Mua lại ${fmt(cost)}</button><button class="btn" data-a="skip">Thôi</button></div></div>`;
      break;
    }
    case 'festival':
      h = `<div class="msg">${M.festivalIcon} Chọn ${M.landNoun} để mở ${M.festivalName}${S.festival >= 0 && S.own[S.festival]?.o === S.cur ? ` · chọn lại ${esc(BOARD[S.festival].name)} để lên ×${Math.min(5, (S.festMult || 2) + 1)}` : ' · tiền thuê ×2'}</div><button class="btn" data-a="skip">Bỏ qua</button>`;
      setPicks(ownedBy(S, S.cur));
      break;
    case 'debt': {
      if (S.seq !== lastDebtSeq) {
        lastDebtSeq = S.seq;
        sfx.debtWarn();
        vfx.vignettePulse('rgba(225, 29, 72, 0.85)', 0.44, 0.8);
      }
      const mine = ownedBy(S, S.cur);
      [...sellSel].forEach((k) => { if (!mine.includes(k)) sellSel.delete(k); });
      const need = -p.money, got = [...sellSel].reduce((a, k) => a + sellValue(k), 0);
      const rows = mine.sort((a, b) => sellValue(a) - sellValue(b)).map((k) => {
        const o = S.own[k], t = BOARD[k];
        const lv = t.type === 'resort' ? M.resortLabel : o.lvl ? LVL_NAME[o.lvl] : M.landTitle;
        return `<button class="sell-row${sellSel.has(k) ? ' on' : ''}" data-sell="${k}"><i class="ck"></i><span class="sn">${esc(t.name)}<small>${lv}</small></span><b>${fmtFull(sellValue(k))}</b></button>`;
      }).join('');
      side.innerHTML = `<div class="sell-box">
        <div class="o-head">💸 Bán ${M.landNoun} trả nợ</div>
        <div class="sub">Tick ô trong danh sách hoặc bấm thẳng vào ô trên bàn cờ. Ngân hàng trả ${SELL_RATE * 100}% giá trị.</div>
        <div class="sell-list">${rows}</div>
        <div class="sell-sum"><span>Đang thiếu <b class="neg">${fmtFull(need)}</b></span><span>Đã chọn <b class="${got >= need ? 'ok' : ''}">${fmtFull(got)}</b></span></div>
        <div class="row"><button class="btn primary" data-a="sellMany" ${sellSel.size ? '' : 'disabled'}>Bán ${sellSel.size || ''} ô</button><button class="btn" data-a="bankrupt">Phá sản</button></div>
      </div>`;
      side.classList.remove('hidden');
      h = '';
      setPicks(mine);
      tileEls.forEach((el, k) => el.classList.toggle('chosen', sellSel.has(k)));
      G?.setChosen([...sellSel]);
      break;
    }
  }
  box.innerHTML = h;
}
const isMineRaw = () => S && (mode === 'local' ? !S.players[S.cur].bot : S.cur === mySeat);

function onActionClick(e) {
  const row = e.target.closest('[data-sell]');
  if (row && isMine() && S.phase === 'debt') return toggleSell(+row.dataset.sell);
  const b = e.target.closest('button[data-a]');
  if (!b || b.disabled || !isMine()) return;
  const a = { type: b.dataset.a };
  if (a.type === 'sellMany') { a.tiles = [...sellSel]; sellSel.clear(); }
  if (b.dataset.lvl != null) a.lvl = +b.dataset.lvl;
  if (a.type === 'bankrupt') {
    openConfirm({
      icon: '💀',
      title: 'Tuyên bố phá sản?',
      desc: 'Toàn bộ tài sản của bạn sẽ bị thu hồi và bạn sẽ bị loại khỏi ván đấu ngay lập tức.',
      okText: 'Xác nhận phá sản',
      danger: true,
      onOk: () => act(a),
    });
    return;
  }
  act(a);
}
$('#actions').addEventListener('click', onActionClick);
$('#sidePanel').addEventListener('click', onActionClick);
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.target.closest('input, textarea, select, button')) return;
  if (isMine() && S.phase === 'roll') { e.preventDefault(); act({ type: 'roll' }); }
});

function act(a) {
  if (!isMine()) return;
  $('#actions').innerHTML = '';   // tránh bấm 2 lần
  $('#sidePanel').classList.add('hidden');
  ctl.send(a);
}

function onTileClick(i) {
  if (picks.has(i) && isMine()) {
    if (S.phase === 'debt') return toggleSell(i);
    const type = S.phase === 'travel' ? 'travel' : S.phase === 'festival' ? 'festival' : S.phase === 'target' ? 'target' : null;
    if (type) return act({ type, tile: i });
  }
  showTileInfo(i);
}

function showTileInfo(i) {
  if (S) return openModal(`<div class="tip-modal">${tileTip(i)}</div><button class="btn wide" data-close>Đóng</button>`);
  const t = BOARD[i], o = S?.own[i], M = curMapMeta(), LVL_NAME = lvlNames();
  let h = `<h3>${ico(t.icon)} ${esc(t.name)}</h3>`;
  if (t.type === 'city') {
    const g = GROUPS[t.group];
    h += `<span class="gchip" style="background:${g.color}">${esc(g.name)}</span>`;
    h += '<table class="rtable">';
    h += `<tr><td>Giá</td><td>${fmt(t.price)}</td></tr>`;
    LVL_NAME.forEach((n, l) => { h += `<tr class="${o && o.o >= 0 && o.lvl === l ? 'now' : ''}"><td>Thuê: ${l === 0 ? M.landTitle.toLowerCase() : n}</td><td>${fmt(t.rent[l])}</td></tr>`; });
    h += `<tr><td>Xây mỗi ${M.houseLabel}</td><td>${fmt(levelCost(t, 1))}</td></tr><tr><td>Xây ${M.hotelLabel.toLowerCase()}</td><td>${fmt(levelCost(t, 4))}</td></tr></table>`;
  } else if (t.type === 'resort') {
    h += `<span class="gchip" style="background:#18a0b5">${M.resortLabel}</span><table class="rtable">`;
    h += `<tr><td>Giá</td><td>${fmt(t.price)}</td></tr>`;
    [1, 2, 3, 4].forEach((n) => { h += `<tr><td>Thuê khi có ${n}</td><td>${fmt(RESORT_RENT[n])}</td></tr>`; });
    h += '</table>';
  } else {
    const desc = {
      start: `Đi qua nhận lương ${fmt(SALARY)}. Dừng đúng ô này còn được thêm 1 phần thưởng ngẫu nhiên: nâng cấp miễn phí 1 ${M.houseLabel} (trừ ${M.hotelLabel.toLowerCase()}), thêm tiền, ${M.cardEscape} hoặc lượt ${M.flyVerb} miễn phí.`,
      chance: `Rút một thẻ ${M.chanceName}: may hay rủi tuỳ số!`,
      tax: `Nộp ${M.taxLog} 10% tổng giá trị tài sản (tối thiểu 50tr).`,
      island: `Kẹt tối đa 3 lượt. Thoát bằng cách gieo đôi, trả ${fmt(BAIL)} hoặc dùng ${M.cardEscape}.`,
      festival: `Chọn một ${M.landNoun} của bạn để mở ${M.festivalName}: tiền thuê ×2. Mở lại đúng ô đó thì tăng lên ×3, ×4, tối đa ×5.`,
      airport: `Lượt sau được ${M.flyVerb} tới ô trống, ô của mình, ${M.startName} hoặc ${M.festivalName} (không vào ô người khác), phí ${fmtFull(AIRPORT_FEE)}.`,
    };
    h += `<p>${desc[t.type] || ''}</p>`;
  }
  if (o && o.o >= 0 && S) {
    const ow = S.players[o.o];
    h += `<p>Chủ: <b style="color:${ow.color}">${esc(ow.name)}</b>${S.festival === i ? ` · ${M.festivalIcon} ${M.festivalName} ×${S.festMult || 2}` : ''}<br>Tiền thuê hiện tại: <b>${fmt(rentOf(S, i))}</b><br>Giá trị: ${fmt(tileValue(S, i))}${t.type === 'city' && o.lvl >= 4 ? ` · ${M.hotelIcon} ${M.hotelLabel}: không thể mua lại` : ` · Giá mua lại: ${fmt(buyoutCost(S, i))}`}</p>`;
  }
  h += '<button class="btn wide" data-close>Đóng</button>';
  openModal(h);
}

// ---------- bảng thông tin khi rê chuột (ô đất, nhà, người chơi) ----------
const tipEl = $('#tip');
const lvlText = (k) => {
  const t = BOARD[k], o = S.own[k], M = curMapMeta(), LVL_NAME = lvlNames();
  if (t.type === 'resort') return M.resortLabel;
  return o.lvl ? LVL_NAME[o.lvl] : M.landTitle;
};
function tileTip(i) {
  const t = BOARD[i], o = S?.own[i], M = curMapMeta(), LVL_NAME = lvlNames();
  const g = t.group ? GROUPS[t.group] : null;
  let h = `<div class="tp-head"><span class="tp-bar" style="background:${g ? g.color : t.type === 'resort' ? '#18a0b5' : '#c9b68f'}"></span><b>${esc(t.name)}</b>${g ? `<small>${esc(g.name)}</small>` : t.type === 'resort' ? `<small>${M.resortLabel}</small>` : ''}</div>`;
  if (o) {
    if (o.o < 0) h += `<div class="tp-row"><span>Giá mua</span><b>${fmtFull(t.price)}</b></div><div class="tp-row muted"><span>Chưa có chủ</span></div>${isRandFest(S, i) ? '<div class="tp-tags"><span style="background:#1f9d55">🎊 Festival: thuê +50% cả ván</span></div>' : ''}`;
    else {
      const ow = S.players[o.o];
      h += `<div class="tp-row"><span>Chủ</span><b style="color:${ow.color}">${esc(ow.name)}</b></div>`;
      h += `<div class="tp-row"><span>Hiện có</span><b>${lvlText(i)}</b></div>`;
      h += `<div class="tp-row big"><span>Tiền thuê</span><b>${fmtFull(rentOf(S, i))}</b></div>`;
      const tags = [];
      if (S.festival === i) tags.push(`${M.festivalIcon} ${M.festivalName} ×${S.festMult || 2}`);
      if (isRandFest(S, i)) tags.push('🎊 Festival +50%');
      if (t.type === 'city' && ownsGroup(S, o.o, t.group)) tags.push('👑 Độc quyền +50%');
      if (tags.length) h += `<div class="tp-tags">${tags.map((x) => `<span>${x}</span>`).join('')}</div>`;
      h += `<div class="tp-row"><span>Giá trị</span><b>${fmtFull(tileValue(S, i))}</b></div>`;
      h += t.type === 'city' && o.lvl >= 4 ? `<div class="tp-row muted"><span>${M.hotelIcon} ${M.hotelLabel}: không thể mua lại</span></div>`
        : `<div class="tp-row"><span>Giá mua lại</span><b>${fmtFull(buyoutCost(S, i))}</b></div>`;
    }
    if (t.type === 'city') h += `<div class="tp-rents">${LVL_NAME.map((n, l) => `<span class="${o.o >= 0 && o.lvl === l ? 'now' : ''}"><small>${l ? n.replace(`${M.houseTitle} `, '') : (activeMap === 'cosmos' ? 'Trống' : 'Đất')}</small>${fmt(t.rent[l])}</span>`).join('')}</div>`;
  } else {
    const desc = {
      start: `Đi qua nhận ${fmtFull(SALARY)}. Dừng đúng ô: thêm 1 phần thưởng ngẫu nhiên.`,
      chance: `Rút thẻ ${M.chanceName}: may hoặc rủi!`, tax: `Nộp 10% giá trị tài sản.`,
      island: `Kẹt tối đa 3 lượt. Thoát: gieo đôi, trả ${fmt(BAIL)} hoặc ${M.cardEscape}.`,
      festival: `Mở ${M.festivalName} trên ${M.landNoun} của bạn: thuê ×2, mở lại cùng chỗ tăng tới ×5.${S && S.festival >= 0 ? ` Đang ở ${BOARD[S.festival].name} ×${S.festMult || 2}.` : ''}`,
      airport: `Lượt sau ${M.flyVerb} tới ô trống, ô của mình, ${M.startName} hoặc ${M.festivalName}. Phí ${fmtFull(AIRPORT_FEE)}.`,
    };
    h += `<div class="tp-desc">${desc[t.type] || ''}</div>`;
  }
  return h;
}
function playerTip(pid) {
  const p = S.players[pid], M = curMapMeta();
  const mine = ownedBy(S, pid).sort((a, b) => a - b);
  const st = [p.island ? `${M.islandIcon} Kẹt ${M.islandName} ${p.island} lượt` : '', p.travel ? `${M.airportIcon} Lượt sau được ${M.flyVerb}${p.freeFly ? ' (miễn phí)' : ''}` : '', p.freeCards ? `🛟 ${p.freeCards} ${M.cardEscape}` : '', p.out ? '💥 Đã phá sản' : ''].filter(Boolean);
  const groups = Object.keys(GROUPS).filter((g) => mine.some((k) => BOARD[k].group === g) && ownsGroup(S, pid, g));
  let h = `<div class="tp-head"><span class="tp-av" style="--c:${p.color}">${avatar(pid)}</span><b>${esc(p.name)}</b>${p.bot ? '<small>máy</small>' : ''}</div>`;
  h += `<div class="tp-row big"><span>Tiền mặt</span><b class="${p.money < 0 ? 'neg' : 'pos'}">${fmtFull(p.money)}</b></div>`;
  h += `<div class="tp-row"><span>Tổng tài sản</span><b>${fmtFull(netWorth(S, pid))}</b></div>`;
  if (groups.length) h += `<div class="tp-tags">${groups.map((g) => `<span style="background:${GROUPS[g].color}">👑 ${esc(GROUPS[g].name)}</span>`).join('')}</div>`;
  if (st.length) h += `<div class="tp-desc">${st.join('<br>')}</div>`;
  h += mine.length
    ? `<div class="tp-list">${mine.map((k) => `<div><i style="background:${BOARD[k].group ? GROUPS[BOARD[k].group].color : '#18a0b5'}"></i><span>${esc(BOARD[k].name)}</span><small>${lvlText(k)}</small><b>${fmt(rentOf(S, k))}</b></div>`).join('')}</div>`
    : `<div class="tp-desc">Chưa có ${M.landNoun}</div>`;
  return h;
}
let tipW = 0, tipH = 0;
function placeTip(x, y) {
  const w = tipW || (tipW = tipEl.offsetWidth), h = tipH || (tipH = tipEl.offsetHeight);
  let left = x + 18, top = y + 18;
  if (left + w > innerWidth - 8) left = x - w - 18;
  if (top + h > innerHeight - 8) top = Math.max(8, innerHeight - h - 8);
  tipEl.style.transform = `translate3d(${Math.max(8, left)}px, ${top}px, 0)`;
}
let tipKey = '';
const stageRef = $('.stage');
const gameScreenRef = $('#game');
let tipRaf = 0, lastPtrEvt = null, lastPickAt = 0;
function tipTarget(el, x, y) {
  if (!S || !el || gameScreenRef.classList.contains('hidden')) return null;
  if (document.body.classList.contains('cs-active') || !$('#modal').classList.contains('hidden')) return null;
  const pc = el.closest('.pc');
  if (pc) return ['p', +pc.dataset.pid];
  const tile = el.closest('.tile');
  if (tile) return ['t', +tile.dataset.i];
  if (G && el.closest('.stage') && !el.closest('.hud > *')) {
    const now = performance.now();
    if (now - lastPickAt < 28) return null;
    lastPickAt = now;
    const i = G.pickTile(x, y);
    if (i >= 0) return ['t', i];
  }
  return null;
}
function flushPointerTip() {
  tipRaf = 0;
  const e = lastPtrEvt;
  lastPtrEvt = null;
  if (!e) return;
  if (e.buttons) { if (tipKey) { tipKey = ''; tipEl.classList.add('hidden'); } return; }
  const tg = tipTarget(e.target, e.clientX, e.clientY);
  if (G && stageRef) stageRef.style.cursor = tg && tg[0] === 't' ? 'pointer' : '';
  if (!tg) { if (tipKey) { tipKey = ''; tipEl.classList.add('hidden'); } return; }
  const key = tg.join(':') + ':' + (S.seq || 0) + ':' + busy;
  if (key !== tipKey) {
    tipKey = key;
    tipEl.innerHTML = tg[0] === 'p' ? playerTip(tg[1]) : tileTip(tg[1]);
    tipEl.classList.remove('hidden');
    tipW = tipEl.offsetWidth;
    tipH = tipEl.offsetHeight;
  }
  placeTip(e.clientX, e.clientY);
}
document.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  lastPtrEvt = e;
  if (!tipRaf) tipRaf = requestAnimationFrame(flushPointerTip);
}, { passive: true });
document.addEventListener('pointerdown', () => { tipKey = ''; tipEl.classList.add('hidden'); });
// điện thoại: chạm vào ảnh người chơi để xem thông tin
$('#players').addEventListener('click', (e) => {
  const pc = e.target.closest('.pc');
  if (!pc || !S) return;
  openModal(`<div class="tip-modal">${playerTip(+pc.dataset.pid)}</div><button class="btn wide" data-close>Đóng</button>`);
});

$('.stage').addEventListener('click', (e) => {
  if (!G || !S || e.target.closest('.hud > *')) return;
  const i = G.pickTile(e.clientX, e.clientY);
  if (i >= 0) onTileClick(i);
});

// ---------- bảng chọn nhân vật (xem trước + thử 4 cảm xúc) ----------
function openCharPicker(cur, taken, color, onPick) {
  const N = CHARACTERS.length || 1;
  let sel = (((cur | 0) % N) + N) % N, emo = 'idle';
  const hasGroups = CHARACTERS.length === 8 && CHARACTERS[0]?.group === 'royal' && CHARACTERS[4]?.group === 'cosmos';
  const cardHtml = (c, k) => `<button class="cp-card${k === sel ? ' on' : ''}${taken.includes(k) && k !== cur ? ' taken' : ''}" data-ch="${k}" style="--c:${color}">${charSVG(k, true)}<span>${esc(c.name)}</span></button>`;
  const draw = (keepScroll = false) => {
    const prevScroll = keepScroll ? ($('#modalBox')?.scrollTop || 0) : 0;
    const curC = CHARACTERS[sel] || CHARACTERS[0];
    const subText = curC.group === 'cosmos'
      ? '🚀 Vũ Trụ · Dùng tự do trên mọi bản đồ'
      : curC.group === 'royal'
        ? '👑 Hoàng Gia · Dùng tự do trên mọi bản đồ'
        : curC.kind === 'suit'
          ? 'Doanh nhân · chớp mắt, đổi cảm xúc theo diễn biến ván'
          : 'Nhân vật vui nhộn';
    const gridHtml = hasGroups
      ? '<div class="cp-sec" style="grid-column:1/-1;display:flex;align-items:center;gap:6px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#f2c96b;opacity:.9;padding-top:2px">👑 Hoàng Gia · Việt Nam</div>'
        + CHARACTERS.slice(0, 4).map((c, k) => cardHtml(c, k)).join('')
        + '<div class="cp-sec" style="grid-column:1/-1;display:flex;align-items:center;gap:6px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#76f2ff;opacity:.95;padding-top:6px">🚀 Vũ Trụ · Không Gian</div>'
        + CHARACTERS.slice(4, 8).map((c, k) => cardHtml(c, k + 4)).join('')
      : CHARACTERS.map((c, k) => cardHtml(c, k)).join('');
    openModal(`<h3>🎭 Chọn nhân vật</h3>
      <div class="cp-wrap">
        <div class="cp-preview" style="--c:${color}">${charSVG(sel, true, emo)}</div>
        <div class="cp-side"><b class="cp-name">${esc(curC.name)}</b>
          <small>${subText}</small>
          ${curC.kind === 'suit' ? `<div class="cp-emos">${Object.entries(EMOTIONS).map(([k, v]) => `<button class="btn small${k === emo ? ' gold' : ''}" data-emo="${k}">${v}</button>`).join('')}</div>` : ''}
        </div>
      </div>
      <div class="cp-grid">${gridHtml}</div>
      <div class="row"><button class="btn primary" id="cpOk">Chọn ${esc(curC.name)}</button><button class="btn" data-close>Huỷ</button></div>`);
    const box = $('#modalBox');
    if (keepScroll) box.scrollTop = prevScroll;
    box.querySelectorAll('[data-ch]').forEach((b) => b.addEventListener('click', () => { sel = +b.dataset.ch; emo = 'idle'; draw(true); }));
    box.querySelectorAll('[data-emo]').forEach((b) => b.addEventListener('click', () => { emo = b.dataset.emo; draw(true); }));
    $('#cpOk').addEventListener('click', () => { closeModal(); onPick(sel); });
  };
  draw();
}

// ---------- modal + hộp thoại xác nhận thống nhất ----------
function openModal(html, { silent = false } = {}) {
  $('#modalBox').innerHTML = html;
  $('#modal').classList.remove('hidden');
  if (!silent) sfx.uiOpen();
}
function closeModal({ silent = false } = {}) {
  if (!$('#modal').classList.contains('hidden') && !silent) sfx.uiClose();
  $('#modal').classList.add('hidden');
}
function openConfirm({ icon = '⚠️', title, desc, okText = 'Xác nhận', cancelText = 'Huỷ', danger = false, onOk }) {
  openModal(`<div class="cfm-modal">
    <div class="cfm-icon${danger ? '' : ' info'}">${icon}</div>
    <h3 class="cfm-title">${esc(title)}</h3>
    <p class="cfm-desc">${esc(desc)}</p>
    <div class="cfm-actions">
      <button type="button" class="btn" data-close>${esc(cancelText)}</button>
      <button type="button" class="btn ${danger ? 'danger' : 'primary'}" id="cfmOk">${esc(okText)}</button>
    </div>
  </div>`);
  $('#cfmOk')?.addEventListener('click', () => { closeModal({ silent: true }); onOk?.(); });
}
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) {
    e.preventDefault();
    closeModal();
  }
});

// ---------- vẽ toàn bộ ----------
function render() {
  if (!S) return;
  S.players.forEach((p, i) => { view.pos[i] = p.pos; view.money[i] = p.money; });
  BOARD.forEach((_, i) => renderTile(i));
  renderFlags();
  showDice(S.dice);
  renderPlayers();
  layoutTokens();
  tokenEls.forEach((el, i) => el.classList.toggle('cur', i === S.cur && S.phase !== 'over'));
  G?.setCurrent(S.phase !== 'over' ? S.cur : -1);
  renderClock();
  renderActions();
  renderTimer();
  if (S.phase === 'over' && !winShown) showWin();
}

function renderTimer() {
  const bar = $('#timer');
  const show = mode === 'online' && timerEnd > Date.now() && S.phase !== 'over' && !S.players[S.cur].bot && !busy;
  bar.classList.toggle('hidden', !show);
  if (!show) return;
  const rem = timerEnd - Date.now();
  const i = bar.firstElementChild;
  i.style.transition = 'none';
  i.style.width = `${Math.min(100, (rem / timerTotal) * 100)}%`;
  void i.offsetWidth;
  i.style.transition = `width ${rem}ms linear`;
  i.style.width = '0%';
}

// ---------- phát animation theo sự kiện ----------
function pushUpdate(state, events) {
  queue.push({ state, events });
  if (!busy) pump();
}
async function pump() {
  busy = true;
  renderActions();
  $('#timer').classList.add('hidden');
  while (queue.length) {
    const u = queue.shift();
    try { await play(u.events, u.state); } catch (err) { console.error(err); }
    S = u.state;
    stateAt = Date.now();
  }
  busy = false;
  render();
}
async function play(events, fin) {
  const fast = document.hidden || queue.length > 1;
  const name = (pid) => fin.players[pid]?.name || '';
  for (const e of events) {
    if (!fast) emoEvent(e);
    switch (e.t) {
      case 'dice': if (fast) showDice(e.d); else await rollDice(e.d); break;
      case 'move':
        if (!fast) { showTarget(e.path[e.path.length - 1], e.path.length); sfx.turn(); await sleep(ANIM.target); }
        for (let idx = 0; idx < e.path.length; idx++) {
          const p = e.path[idx];
          view.pos[e.pid] = p;
          if (G) layoutTokens({ pid: e.pid, dur: fast ? 0 : ANIM.step * 0.95, arc: 0.32 }); else { hop(e.pid); layoutTokens(); }
          if (!fast) {
            stepFlash(p);
            sfx.step(idx);
            if (p === 0) {
              sfx.salary();
              vfx.burst(tileXY(0), { color: '#ffd86b', color2: '#ffffff', count: 16, speed: 240, life: 0.7 });
              vfx.coinStream(tileXY(0), cardXY(e.pid), { count: 8 });
            }
            await sleep(ANIM.step);
          }
        }
        hideTarget();
        if (!fast) await sleep(80);
        break;
      case 'fly': {
        const el = tokenEls[e.pid];
        const fromTile = view.pos[e.pid] ?? 0;
        const pCol = fin.players[e.pid]?.color || '#76f2ff';
        if (!fast) { showTarget(e.to, '✈'); await sleep(ANIM.target); }
        if (!fast) {
          sfx.flyTakeoff();
          G?.warpPortal?.(fromTile, pCol);
          vfx.ring(tileXY(fromTile), { color: '#76f2ff', maxR: 115, dur: 0.56, lineW: 4, count: 2, dashed: true });
        }
        el?.classList.add('fly');
        view.pos[e.pid] = e.to; layoutTokens(G ? { pid: e.pid, dur: fast ? 0 : ANIM.fly, arc: 2.2 } : undefined);
        if (!fast) {
          await sleep(ANIM.fly);
          sfx.flyLand();
          vfx.ring(tileXY(e.to), { color: pCol, maxR: 120, dur: 0.52, lineW: 4, count: 1 });
          if (e.to === 8) {
            sfx.island();
            vfx.vignettePulse('rgba(56, 189, 248, 0.55)', 0.42, 0.72);
          }
        }
        el?.classList.remove('fly');
        hideTarget();
        break;
      }
      case 'rent': {
        if (fast) break;
        const heavy = e.amount >= 300;
        sfx.pay(heavy);
        if (heavy) {
          vfx.screenShake(10, 340);
          vfx.vignettePulse('rgba(225, 29, 72, 0.85)', 0.46, 0.72);
          pulsePlayerCard(e.from);
        }
        await showPile(e.amount, { minus: true, dur: ANIM.rent, onMid: () => coins(boardXY(), cardXY(e.to), Math.min(16, Math.max(8, Math.round(e.amount / 35)))) });
        break;
      }
      case 'tax':
        if (fast) break;
        sfx.pay(e.amount >= 200);
        vfx.vignettePulse('rgba(245, 158, 11, 0.65)', 0.36, 0.62);
        pulsePlayerCard(e.pid);
        await showPile(e.amount, { minus: true, dur: ANIM.tax });
        break;
      case 'buy': case 'upgrade':
        if (fast) break;
        if (e.t === 'buy') sfx.buy();
        else sfx.upgrade(e.lvl || 2);
        await showPile(e.cost, { dur: ANIM[e.t] });
        break;
      case 'buyout':
        if (fast) break;
        sfx.buyout();
        vfx.screenShake(9, 300);
        vfx.ring(tileXY(e.tile), { color: '#ffd86b', maxR: 135, dur: 0.62, lineW: 5, count: 2 });
        G?.tileShockwave?.(e.tile, fin.players[e.pid]?.color || '#ffd86b', 2);
        await showPile(e.cost, { dur: ANIM.buyout, onMid: () => coins(boardXY(), cardXY(e.from), 12) });
        break;
      case 'fest': {
        const M = curMapMeta();
        BOARD.forEach((_, k) => renderTile(k, fin));   // ô lễ hội cũ (nếu có) cũng được gỡ bảng ngay
        if (fast) break;
        sfx.festival(); burst(tileXY(e.tile), '#ff5fa2', 24); G?.fireworks?.(e.tile);
        vfx.screenFlash('#ff6aa8', 0.14, 0.28);
        await banner(`${M.festivalIcon} ${M.festivalName.toUpperCase()} ×${e.mult}`, BOARD[e.tile].name, '#e0267a', ANIM.fest);
        break;
      }
      case 'fee':
        if (fast) break;
        sfx.pay(false);
        await showPile(e.amount, { minus: true, dur: ANIM.fee });
        break;
      case 'demolish': case 'burn': {
        if (fast) break;
        const M = curMapMeta();
        const el = bldEls[e.tile], xy = tileXY(e.tile), burn = e.t === 'burn';
        el?.classList.add(burn ? 'on-fire' : 'boom');
        if (G) { if (burn) G.fxBurn(e.tile, true); else G.fxShake(e.tile, 500); }
        if (el && burn) el.querySelector('.stand')?.insertAdjacentHTML('afterbegin', `<div class="flames">${ico('🔥', 'fi')}${ico('🔥', 'fi')}${ico('🔥', 'fi')}</div>`);
        burst(xy, burn ? '#ff7a1a' : '#ff4d4d', 28);
        vfx.ring(xy, { color: burn ? '#ff8a24' : '#ff385c', maxR: 165, dur: 0.68, lineW: 6, count: 2 });
        if (burn) {
          sfx.burn();
          vfx.screenShake(9, 340);
          vfx.vignettePulse('rgba(249, 115, 22, 0.72)', 0.42, 0.65);
        } else {
          sfx.demolish();
          vfx.screenShake(16, 480);
          vfx.vignettePulse('rgba(239, 68, 68, 0.80)', 0.50, 0.72);
        }
        pulsePlayerCard(e.from);
        // phá nhà: rung 0,5s rồi sụp xuống, gạch đá văng, bụi tung
        if (!burn) setTimeout(() => { el?.classList.remove('boom'); collapse(e.tile, fin.players[e.from].color, 600); }, 500);
        const lv = burn ? (e.lvl ? `còn ${M.houseLabel} cấp ${e.lvl}` : `còn ${M.landTitle.toLowerCase()}`) : `${fin.players[e.from].name} mất ${M.houseLabel}`;
        await banner(burn ? (activeMap === 'cosmos' ? '🔥 BÃO MẶT TRỜI' : '🔥 ĐỐT NHÀ') : (activeMap === 'cosmos' ? '💥 MƯA THIÊN THẠCH' : '💥 PHÁ NHÀ'), `${BOARD[e.tile].name} · ${lv}`, burn ? '#e8590c' : '#5b4b45', ANIM[e.t] - 200);
        el?.classList.remove('on-fire', 'boom');
        if (G && burn) G.fxBurn(e.tile, false);
        break;
      }
      case 'rfest':
        BOARD.forEach((_, k) => renderTile(k, fin));
        renderFlags(fin, !fast);
        if (fast) break;
        sfx.festival();
        e.tiles.forEach((k) => { burst(tileXY(k), '#ffd60a', 18); G?.fireworks?.(k); });
        await banner('🎊 FESTIVAL', `${e.tiles.map((k) => BOARD[k].name).join(' · ')} — thuê +50%`, '#1f9d55', ANIM.rfest);
        break;
      case 'sell': {
        if (fast) break;
        const o = S.own[e.tile] || {};
        const col = o.o >= 0 ? S.players[o.o]?.color : '#999';
        sfx.sell();
        const p1 = collapse(e.tile, col || '#999', 600);
        coins(tileXY(e.tile), cardXY(e.pid), 8);
        floatAt(tileXY(e.tile), `+${fmtFull(e.value)}`);
        await p1;
        await sleep(ANIM.sell - 600);
        break;
      }
      case 'bonus': {
        if (fast) break;
        const M = curMapMeta();
        const what = {
          upgrade: () => `${BOARD[e.tile].name} lên ${e.lvl >= 4 ? M.hotelLabel : `${M.houseLabel} cấp ${e.lvl}`} miễn phí`,
          cash: () => `Thêm ${fmtFull(e.amount)}`,
          card: () => `Nhận 1 ${M.cardEscape}`,
          fly: () => `Lượt ${M.flyVerb} miễn phí lượt sau`,
        }[e.kind]();
        sfx.upgrade(3);
        vfx.screenFlash('#ffd86b', 0.16, 0.28);
        if (e.kind === 'cash') setTimeout(() => coins(boardXY(), cardXY(e.pid), 12), 400);
        if (e.kind === 'upgrade') { burst(tileXY(e.tile), '#ffc531', 22); G?.tileShockwave?.(e.tile, '#ffc531', 2); }
        await banner(`🎁 THƯỞNG ${M.startName.toUpperCase()}`, what, '#f08c00', ANIM.bonus);
        break;
      }
      case 'mono':
        e.tiles.forEach((k) => renderTile(k, fin));
        if (fast) break;
        sfx.monopoly();
        vfx.screenFlash('#ffd86b', 0.22, 0.36);
        vfx.screenShake(8, 300);
        monoFx(e.tiles, fin.players[e.pid].color); G?.celebrate?.(e.tiles);
        await banner('👑 ĐỘC QUYỀN', `${GROUPS[e.group].name} · tiền thuê cả vùng +50%`, GROUPS[e.group].color, ANIM.mono);
        break;
      case 'money':
        view.money[e.pid] += e.delta; updMoney(e.pid);
        if (!fast) { floatMoney(e.pid, e.delta); (e.delta > 0 ? sfx.coin : () => sfx.pay(false))(); }
        break;
      case 'card':
        if (fast) break;
        await showCard(e);
        break;
      case 'build': {
        const before = G ? G.buildingKey(e.tile) : bldEls[e.tile]?.dataset.key || '';
        renderTile(e.tile, fin);
        if (fast) break;
        if (G) G.flashTile(e.tile); else { tileEls[e.tile].classList.remove('flash'); void tileEls[e.tile].offsetWidth; tileEls[e.tile].classList.add('flash'); }
        if (e.up) {
          const o = fin.own[e.tile];
          const isUp = before && +before.split('|')[1] < o.lvl;
          if (isUp) sfx.upgrade(o.lvl);
          else sfx.build();
          burst(tileXY(e.tile), fin.players[o.o].color, o.lvl >= 4 ? 30 : 18);
          G?.tileShockwave?.(e.tile, fin.players[o.o].color, o.lvl >= 4 ? 3 : 1);
          if (o.lvl >= 4) {
            vfx.screenFlash('#ffe07a', 0.22, 0.34);
            vfx.screenShake(8, 280);
          }
          await sleep(ANIM.build);
        }
        break;
      }
      case 'msg': addLog(e.text); break;
      case 'again': addLog(`🎲 ${name(e.pid)} gieo đôi, được gieo tiếp!`); break;
      case 'turn':
        tokenEls.forEach((el, i) => el.classList.toggle('cur', i === e.pid));
        G?.setCurrent(e.pid);
        if (!fast) { if (isMineSeat(e.pid, fin)) sfx.turn(); await sleep(ANIM.turn); }
        break;
      case 'bankrupt':
        if (fast) {
          layoutTokensFrom(fin);
        } else if (cutscene) {
          await cutscene.playBankruptCutscene(e, fin, {
            onTokenVanish: () => {
              layoutTokensFrom(fin);
              renderPlayers(fin);
            },
          });
        } else {
          layoutTokensFrom(fin);
        }
        break;
    }
  }
}
const isMineSeat = (pid, s) => (mode === 'local' ? !s.players[pid].bot : pid === mySeat);
function layoutTokensFrom(fin) { const prev = S; S = fin; layoutTokens(); S = prev; }

// ---------- chiến thắng ----------
function showWin() {
  winShown = true;
  const w = S.players[S.winner];
  if (!w) return;
  music.duck(0.22, 3200);
  sfx.win();
  vfx.victoryConfetti();
  confetti();
  const ranking = S.players.map((p, i) => i).sort((a, b) => netWorth(S, b) - netWorth(S, a));
  let h = `<div class="win-modal">
    <div class="win-hero">
      <div class="win-big">${ico('🏆', 'wi')}</div>
      <div class="av" style="--c:${w.color}">${avatar(S.winner)}</div>
      <h3>${esc(w.name)} chiến thắng!</h3>
      <p class="win-reason">${esc(winLabelOf(S.map, S.winReason))}</p>
    </div>
    <div class="win-ranks">`;
  ranking.forEach((i, k) => {
    const p = S.players[i];
    h += `<div class="win-rank-row${k === 0 ? ' first' : ''}${p.out ? ' out' : ''}">
      <span class="win-rank-num">${k + 1}</span>
      <span class="win-rank-name"><span class="av sm" style="--c:${p.color}">${avatar(i)}</span> ${esc(p.name)}${p.out ? ' <small>💀 Phá sản</small>' : ''}</span>
      <span class="win-rank-val">${fmtFull(netWorth(S, i))}</span>
    </div>`;
  });
  h += '</div><div class="menu-list">';
  if (mode === 'local') h += '<button class="btn primary wide" id="wAgain">🔁 Chơi ván mới</button>';
  else if (lobbyInfo?.host) h += '<button class="btn primary wide" id="wRematch">🔁 Chơi lại phòng này</button>';
  h += '<button class="btn wide" data-close>Xem lại bàn cờ</button><button class="btn ghost wide" id="wHome">🏠 Về trang chủ</button></div></div>';
  openModal(h, { silent: true });
  $('#wAgain')?.addEventListener('click', () => { closeModal({ silent: true }); startLocal(S.players.map((p, i) => ({ name: p.name, bot: p.bot, char: charOf(p, i) })), S.timeLimit, S.map); });
  $('#wRematch')?.addEventListener('click', () => { closeModal({ silent: true }); net.send({ t: 'rematch' }); });
  $('#wHome').addEventListener('click', () => { closeModal({ silent: true }); goHome(); });
}
function confetti() {
  const colors = ['#e5383b', '#f2b705', '#2f6fde', '#2a9d5c', '#8e44ad', '#ff7aa2'];
  for (let k = 0; k < 90; k++) {
    const c = document.createElement('div');
    c.className = 'confetti';
    c.style.left = Math.random() * 100 + 'vw';
    c.style.background = colors[k % colors.length];
    c.style.animationDuration = 2 + Math.random() * 2.5 + 's';
    c.style.animationDelay = Math.random() * 0.8 + 's';
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 6000);
  }
}

// ---------- khởi động ván ----------
let festIntro = false;
function enterGame(state) {
  cutscene?.cancel?.();
  lastDebtSeq = -1;
  S = state;
  applyActiveMap(state.map || 'vn', { autoTheme: true });
  stateAt = Date.now();
  winShown = state.phase === 'over';
  queue.length = 0; busy = false;
  const last = (state.log || []).slice(-1)[0];
  if (last) addLog(last);
  makeTokens();
  showScreen('game');
  $('#chatForm').classList.toggle('hidden', mode !== 'online');
  $('#bubbles').innerHTML = '';
  $('#netInfo').classList.toggle('hidden', mode !== 'online');
  requestAnimationFrame(() => { tokensEl.classList.add('notrans'); render(); requestAnimationFrame(() => tokensEl.classList.remove('notrans')); });
  // ván mới: giới thiệu 3 ô Festival (giữ tới hết ván)
  if ((festIntro || (state.seq === 0 && state.randFests?.length)) && state.phase !== 'over') {
    festIntro = false;
    setTimeout(() => { if (S === state || S?.seq === 0) banner('🎊 FESTIVAL', `${state.randFests.map((k) => BOARD[k].name).join(' · ')} — thuê +50% cả ván`, '#1f9d55', 2200); }, 500);
  }
}

// ===== Chơi trên máy =====
class LocalCtl {
  constructor(s) { this.s = s; this.t = null; this.last = Date.now(); }
  send(a) {
    const now = Date.now();
    tick(this.s, now - this.last);
    this.last = now;
    const r = apply(this.s, this.s.cur, a);
    if (!r.ok) { toast(r.error); render(); return; }
    this.after(r.events);
  }
  after(events) {
    if (this.s.phase === 'over') store.del('ctp_local'); else store.set('ctp_local', this.s);
    pushUpdate(structuredClone(this.s), events);
    this.schedule(animTime(events));
  }
  schedule(ms) {
    clearTimeout(this.t);
    const s = this.s;
    if (s.phase === 'over' || !s.players[s.cur].bot) return;
    this.t = setTimeout(() => { const a = botAction(s, s.cur); if (a) this.send(a); }, ms + BOT_THINK);
  }
  stop() { clearTimeout(this.t); }
}
function startLocal(players, timeLimit, map = $('#localMap')?.value || 'vn') {
  festIntro = true;
  ctl?.stop?.();
  mode = 'local';
  const s = newGame(players, { timeLimit, map: normMap(map) });
  ctl = new LocalCtl(s);
  enterGame(structuredClone(s));
  store.set('ctp_local', s);
  ctl.schedule(300);
}
function resumeLocal() {
  const s = store.get('ctp_local', null);
  if (!s || s.v !== 3) return;
  ctl?.stop?.();
  mode = 'local';
  ctl = new LocalCtl(s);
  enterGame(structuredClone(s));
  ctl.schedule(300);
}

// Màn thiết lập
let setup = store.get('ctp_setup', [
  { name: 'Bạn', bot: false }, { name: 'Máy 1', bot: true }, { name: 'Máy 2', bot: true }, { name: 'Máy 3', bot: true },
]).slice(0, 4).map((p, i) => ({ ...p, char: Number.isInteger(p.char) ? p.char : i }));
function renderSetup() {
  const cards = setup.map((p, i) => `
    <div class="pcard" style="--c:${PLAYER_COLORS[i]}">
      <span class="pc-num">P${i + 1}</span>
      ${setup.length > 2 ? `<button class="pc-rm" data-rm="${i}" title="Bỏ người chơi này">✕</button>` : ''}
      <button class="pc-av" data-pick="${i}" title="Đổi nhân vật">${charSVG(charOf(p, i), true)}<span class="pc-change">✎ Đổi</span></button>
      <b class="pc-char">${esc(CHARACTERS[charOf(p, i) % CHARACTERS.length].name)}</b>
      <input data-i="${i}" value="${esc(p.name)}" maxlength="16" placeholder="Tên người chơi">
      <div class="pc-type"><button data-bot="${i}:0" class="${p.bot ? '' : 'on'}">🙂 Người</button><button data-bot="${i}:1" class="${p.bot ? 'on' : ''}">🤖 Máy</button></div>
    </div>`).join('');
  $('#localPlayers').innerHTML = cards + (setup.length < 4 ? '<button class="pcard add" data-add><span>＋</span>Thêm người chơi</button>' : '');
}
$('#localPlayers').addEventListener('input', (e) => { const i = e.target.dataset.i; if (i != null) { setup[i].name = e.target.value; store.set('ctp_setup', setup); } });
$('#localPlayers').addEventListener('click', (e) => {
  const pk = e.target.closest('[data-pick]');
  if (pk) {
    const i = +pk.dataset.pick;
    return openCharPicker(setup[i].char, setup.map((q) => q.char), PLAYER_COLORS[i], (c) => {
      const other = setup.findIndex((q, k) => k !== i && q.char === c);
      if (other >= 0) setup[other].char = setup[i].char;   // trùng nhân vật -> đổi chỗ cho nhau
      setup[i].char = c; store.set('ctp_setup', setup); renderSetup();
    });
  }
  const bt = e.target.closest('[data-bot]'), rm = e.target.closest('[data-rm]'), add = e.target.closest('[data-add]');
  if (bt) { const [i, v] = bt.dataset.bot.split(':'); setup[+i].bot = v === '1'; }
  else if (rm) setup.splice(+rm.dataset.rm, 1);
  else if (add && setup.length < 4) {
    const pool = activeMap === 'cosmos' && CHARACTERS.length >= 8 ? [4, 5, 6, 7, 0, 1, 2, 3] : [0, 1, 2, 3, 4, 5, 6, 7];
    setup.push({ name: `Máy ${setup.length}`, bot: true, char: pool.find((c) => !setup.some((q) => q.char === c)) ?? 0 });
  }
  else return;
  store.set('ctp_setup', setup); renderSetup();
});
// chọn bản đồ (chơi máy & mặc định khi tạo phòng online)
function setLocalMap(m, autoTheme = false) {
  const id = normMap(m);
  if ($('#localMap')) $('#localMap').value = id;
  store.set('ctp_map', id);
  $('#mapSeg')?.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.map === id));
  applyActiveMap(id, { autoTheme });
  if (autoTheme && CHARACTERS.length >= 8 && setup.length) {
    const allRoyal = setup.every((p, i) => charOf(p, i) < 4);
    const allCosmic = setup.every((p, i) => charOf(p, i) >= 4);
    if (id === 'cosmos' && allRoyal) {
      setup.forEach((p, i) => { p.char = 4 + (charOf(p, i) % 4); });
      store.set('ctp_setup', setup);
      renderSetup();
    } else if (id === 'vn' && allCosmic) {
      setup.forEach((p, i) => { p.char = charOf(p, i) % 4; });
      store.set('ctp_setup', setup);
      renderSetup();
    }
  }
}
$('#mapSeg')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-map]'); if (!b) return;
  setLocalMap(b.dataset.map, true);
});
setLocalMap(store.get('ctp_map', 'vn'), false);

// chọn thời gian ván
$('#timeSeg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-t]'); if (!b) return;
  $('#localTime').value = b.dataset.t; store.set('ctp_time', +b.dataset.t);
  $('#timeSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
});
(() => { const t = store.get('ctp_time', 60); const b = $(`#timeSeg [data-t="${t}"]`); if (b) b.click(); })();
function openRulesModal(fromMenu = false) {
  openModal(`<h3>📜 Luật chơi</h3><div class="rules-body">${$('#rulesTpl').innerHTML}</div>${
    fromMenu
      ? '<div class="row opt-rules-foot"><button type="button" class="btn" id="rBackOpt">← Quay lại tùy chọn</button><button type="button" class="btn primary" data-close>Đã hiểu</button></div>'
      : '<button class="btn wide" data-close>Đã hiểu</button>'
  }`);
  $('#rBackOpt')?.addEventListener('click', openMenu);
}
$('#btnRules').onclick = () => openRulesModal(false);
$('#btnStartLocal').onclick = () => {
  const players = setup.map((p, i) => ({ name: p.name.trim() || `Người ${i + 1}`, bot: p.bot, char: p.char }));
  startLocal(players, +$('#localTime').value, $('#localMap')?.value || 'vn');
};
$('#btnResume').onclick = resumeLocal;

// ===== Chơi online =====
let net = null;
let lobbyInfo = null;
const netHandlers = {
  msg: (m) => onNetMsg(m),
  status: (ok) => {
    $('#lobbyNet').className = `net-dot ${ok ? 'ok' : 'bad'}`;
    $('#netInfo').textContent = ok ? (net?.isHost ? '👑 Chủ phòng' : '🟢 Online') : '🔴 Đang kết nối lại…';
    $('#netHint').textContent = ok ? '' : 'Đang kết nối…';
  },
  ping: (ms, kind) => { $('#netInfo').textContent = `🟢 ${ms}ms${kind === 'relay' ? ' · chuyển tiếp' : ''}`; },
};
function hostRoom(name, restore) {
  net?.close();
  net = new HostNet(netHandlers, { name, restore, char: store.get('ctp_char', 0), map: store.get('ctp_map', 'vn') });
  store.set('ctp_room', { host: true });
}
function joinRoom(code, name) {
  net?.close();
  net = new GuestNet(netHandlers, code);
  if (name) net.send({ t: 'join', name, char: store.get('ctp_char', 0) });
  store.set('ctp_room', { code });
}
function dropNet() { net?.close(); net = null; store.del('ctp_room'); }
function onNetMsg(m) {
  switch (m.t) {
    case 'room':
      lobbyInfo = m;
      mySeat = m.you;
      if (!m.started) {
        if (mode === 'online' && S) { S = null; closeModal(); }
        mode = 'online';
        renderLobby();
        showScreen('lobby');
      } else {
        mode = 'online';
        if (S) renderPlayers();
      }
      break;
    case 'state':
      if (m.timeLeft > 0) { timerEnd = Date.now() + m.timeLeft; timerTotal = m.limit || timerTotal; } else timerEnd = 0;
      if (mode !== 'online' || !S || $('#game').classList.contains('hidden') || !m.events.length) {
        mode = 'online';
        ctl = { send: (a) => net.send({ t: 'act', action: a }), stop() {} };
        if (!S || $('#game').classList.contains('hidden')) enterGame(m.state);
        else pushUpdate(m.state, []);
      } else pushUpdate(m.state, m.events);
      break;
    case 'chat': addChat(m.name, m.text); if (!$('#game').classList.contains('hidden')) sfx.turn(); break;
    case 'error':
      toast(m.text);
      if (S && mode === 'online') render();
      break;
    case 'left':
      if (m.text) toast(m.text);
      dropNet();
      lobbyInfo = null; S = null; mode = null;
      applyActiveMap($('#localMap')?.value || 'vn', { autoTheme: true });
      showScreen('home');
      break;
  }
}
function renderLobby() {
  const L = lobbyInfo;
  const rMap = normMap(L.map);
  const M = mapMeta(rMap);
  applyActiveMap(rMap, { autoTheme: true });
  $('#roomCode').textContent = L.code;
  $('#seatList').innerHTML = L.seats.map((s, i) => `
    <div class="prow">
      ${i === L.you ? `<button class="tok pick-char" data-mychar title="Chọn nhân vật" style="border-color:${PLAYER_COLORS[i]};--c:${PLAYER_COLORS[i]}">${charSVG(charOf(s, i), true)}<i>✎</i></button>` : `<div class="tok" style="border-color:${PLAYER_COLORS[i]};--c:${PLAYER_COLORS[i]}">${charSVG(charOf(s, i), true)}</div>`}
      <div class="nm">${esc(s.name)}${i === L.you ? ' (bạn)' : ''}</div>
      ${s.host ? '<span class="tag">👑 chủ phòng</span>' : ''}
      <span class="tag ${s.bot ? '' : s.online ? 'on' : 'off'}">${s.bot ? '🤖 máy' : s.online ? 'online' : 'offline'}</span>
      ${L.host && i !== L.you ? `<button class="xbtn" data-kick="${i}" title="Mời ra">✕</button>` : ''}
    </div>`).join('');
  const metaEl = $('#lobbyMeta');
  if (metaEl) metaEl.innerHTML = `<span>🗺️ Bản đồ: <b>${M.icon} ${esc(M.name)}</b></span><span>⏱ <b>${L.timeLimit || 60} phút</b></span>`;
  $('#hostCtl').classList.toggle('hidden', !L.host);
  $('#btnStartOnline').classList.toggle('hidden', !L.host);
  if ($('#onMap')) $('#onMap').value = rMap;
  $('#onTime').value = String(L.timeLimit || 60);
  $('#btnAddBot').disabled = L.seats.length >= 4;
  $('#btnStartOnline').disabled = L.seats.length < 2;
  $('#lobbyHint').textContent = L.host
    ? (L.seats.length < 2 ? 'Gửi link mời bạn bè hoặc thêm máy để bắt đầu.' : 'Sẵn sàng! Bấm Bắt đầu khi đủ người.')
    : 'Đang chờ chủ phòng bắt đầu…';
}
const WEB_URL = window.__TAURI__ ? 'https://duydev1205.github.io/Monopoly/' : `${location.origin}${location.pathname}`;   // app: link mời luôn trỏ về bản web
const inviteLink = () => `${WEB_URL}?room=${lobbyInfo?.code || ''}`;
$('#seatList').addEventListener('click', (e) => {
  if (e.target.closest('[data-mychar]') && lobbyInfo) {
    const me = lobbyInfo.seats[lobbyInfo.you];
    return openCharPicker(charOf(me, lobbyInfo.you), lobbyInfo.seats.map((q, i) => charOf(q, i)), PLAYER_COLORS[lobbyInfo.you], (c) => {
      store.set('ctp_char', c); net?.send({ t: 'char', char: c });
    });
  }
  const k = e.target.closest('[data-kick]'); if (k) net.send({ t: 'kick', seat: +k.dataset.kick });
});
$('#btnAddBot').onclick = () => net.send({ t: 'addBot' });
$('#onMap')?.addEventListener('change', () => net.send({ t: 'settings', map: $('#onMap').value }));
$('#onTime').onchange = () => net.send({ t: 'settings', timeLimit: +$('#onTime').value });
$('#btnStartOnline').onclick = () => net.send({ t: 'start' });
$('#btnLeaveLobby').onclick = () => {
  const doLeave = () => { net?.send({ t: 'leave' }); dropNet(); lobbyInfo = null; applyActiveMap($('#localMap')?.value || 'vn', { autoTheme: true }); showScreen('home'); };
  if (net?.isHost) {
    openConfirm({ icon: '🚪', title: 'Đóng phòng chờ?', desc: 'Rời phòng sẽ đóng phòng của tất cả mọi người đang chờ.', okText: 'Đóng phòng', danger: true, onOk: doLeave });
    return;
  }
  doLeave();
};
$('#btnCopyLink').onclick = async () => {
  try { await navigator.clipboard.writeText(inviteLink()); toast('Đã sao chép link mời'); } catch { prompt('Sao chép link này:', inviteLink()); }
};
$('#btnShareLink').onclick = async () => {
  const data = { title: 'Cờ Tỷ Phú Việt Nam', text: `Vào phòng ${lobbyInfo.code} chơi Cờ Tỷ Phú với mình nhé!`, url: inviteLink() };
  if (navigator.share) { try { await navigator.share(data); } catch {} } else $('#btnCopyLink').click();
};
function myName() {
  const n = $('#onName').value.trim();
  if (!n) { toast('Nhập tên của bạn trước nhé'); $('#onName').focus(); return null; }
  store.set('ctp_name', n);
  return n;
}
$('#btnCreate').onclick = () => { const name = myName(); if (!name) return; $('#netHint').textContent = 'Đang tạo phòng…'; hostRoom(name); };
$('#btnJoin').onclick = () => {
  const name = myName(); if (!name) return;
  const code = $('#onCode').value.trim().toUpperCase();
  if (code.length !== 4) return toast('Mã phòng gồm 4 ký tự');
  $('#netHint').textContent = 'Đang vào phòng…';
  joinRoom(code, name);
};
$('#onCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btnJoin').click(); });
$('#chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('#chatIn').value.trim();
  if (t && net) net.send({ t: 'chat', text: t });
  $('#chatIn').value = '';
});

// ===== Menu / Cài đặt trong ván =====
const OPT_THEMES_3D = [
  { key: 'midnight', short: 'Dạ Khúc', full: 'Dạ Khúc Huyền Quang', thumb: `${SKIN_BASE}art/thumb_midnight.webp`, a: '#f2b857', b: '#5280ff', bg: 'linear-gradient(135deg,#131836,#2a2158)' },
  { key: 'sakura', short: 'Bạch Anh Đào', full: 'Bạch Anh Đào', thumb: `${SKIN_BASE}art/thumb_sakura.webp`, a: '#f08bb2', b: '#ffd984', bg: 'linear-gradient(135deg,#2b1224,#62264e)' },
  { key: 'wood', short: 'Hoàng Kim', full: 'Hoàng Kim Sơn Mài', thumb: `${SKIN_BASE}art/thumb_wood.webp`, a: '#ecc054', b: '#b83226', bg: 'linear-gradient(135deg,#260e09,#6b2816)' },
  { key: 'ocean', short: 'Hải Vực', full: 'Hải Vực Tinh Lam', thumb: `${SKIN_BASE}art/thumb_ocean.webp`, a: '#5ce0e6', b: '#f4c868', bg: 'linear-gradient(135deg,#081c2b,#14536b)' },
  { key: 'cosmos', short: 'Vũ Trụ', full: 'Tinh Không Vũ Trụ', thumb: `${SKIN_BASE}art/thumb_cosmos.webp`, a: '#76f2ff', b: '#a875ff', bg: 'linear-gradient(135deg,#090d22,#241d5c)' },
];
const OPT_THEMES_WEB = [
  { key: 'sakura', short: 'Anh Đào', full: 'Hoa anh đào', a: '#f08bb2', b: '#ffd6ec', bg: 'linear-gradient(135deg,#4d1b3b,#c95f97)' },
  { key: 'lantern', short: 'Đèn Lồng', full: 'Phố đèn lồng', a: '#f5c258', b: '#7c4dff', bg: 'linear-gradient(135deg,#1c0f33,#5a2c6b)' },
  { key: 'halong', short: 'Hạ Long', full: 'Vịnh Hạ Long', a: '#58d4e8', b: '#3fa876', bg: 'linear-gradient(135deg,#10384e,#2e8f7d)' },
];
const OPT_ICONS = {
  gear: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M4 7h9m4 0h3M4 12h3m4 0h9M4 17h11m4 0h1"/><circle cx="15" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="12" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17" cy="17" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>',
  check: '<svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" d="M3 8.4l3.2 3.2L13 4.8"/></svg>',
  music: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M10 4.5v9.8a3.2 3.2 0 1 0 2 3V8.7l7-1.4v5a3.2 3.2 0 1 0 2 3V3.2L10 4.5z"/></svg>',
  sound: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>',
  fs: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 4h6v2.2H6.2V10H4V4zm10 0h6v6h-2.2V6.2H14V4zM4 14h2.2v3.8H10V20H4v-6zm13.8 0H20v6h-6v-2.2h3.8V14z"/></svg>',
  rules: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm2 4v2h8V7H8zm0 4v2h8v-2H8zm0 4v2h5v-2H8z"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M7.5 5.2v13.6c0 .9 1 1.4 1.8.9l10.2-6.8c.7-.4.7-1.4 0-1.8L9.3 4.3c-.8-.5-1.8 0-1.8.9z"/></svg>',
  restart: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M20 12a8 8 0 1 1-2.34-5.66L20 8.7M20 4v4.7h-4.7"/></svg>',
  home: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M12 3.2 3 10.6V12h2v8h5.5v-5.5h3V20H19v-8h2v-1.4L12 3.2z"/></svg>',
};

function syncOptSwitch(sel, on, onTxt, offTxt) {
  const el = $(sel);
  if (!el) return;
  el.classList.toggle('on', !!on);
  el.setAttribute('aria-pressed', on ? 'true' : 'false');
  const sub = el.querySelector('.opt-ctrl-sub');
  if (sub) sub.textContent = on ? onTxt : offTxt;
}
function syncOptThemeUI(activeKey) {
  const box = $('#modalBox');
  if (!box || !box.querySelector('.opt-modal')) return;
  const list = IS_APP ? OPT_THEMES_3D : OPT_THEMES_WEB;
  const cur = list.find((t) => t.key === activeKey) || list[0];
  box.querySelectorAll('[data-opt-theme]').forEach((b) => {
    const on = b.dataset.optTheme === cur.key;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const nm = $('#optThemeName');
  if (nm) nm.textContent = cur.full;
}
async function getFullscreenState() {
  try { const w = window.__TAURI__?.window?.getCurrentWindow?.(); if (w) return !!(await w.isFullscreen()); } catch {}
  return !!document.fullscreenElement;
}
async function paintOptFs(known) {
  if (!$('#optFs')) return;
  const on = typeof known === 'boolean' ? known : await getFullscreenState();
  syncOptSwitch('#optFs', on, 'Đang bật', 'Cửa sổ');
}
async function toggleOptFullscreen() {
  const next = !(await getFullscreenState());
  try {
    const w = window.__TAURI__?.window?.getCurrentWindow?.();
    if (w) { await w.setFullscreen(next); await paintOptFs(); return; }
  } catch {}
  try {
    if (next && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else if (!next && document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
  } catch {}
  await paintOptFs();
}
document.addEventListener('fullscreenchange', () => { paintOptFs(!!document.fullscreenElement); });

function goHome() {
  cutscene?.cancel?.();
  ctl?.stop?.();
  if (mode === 'online' && net) { net.send({ t: 'leave' }); dropNet(); }
  S = null; mode = null; lobbyInfo = null;
  closeModal();
  applyActiveMap($('#localMap')?.value || 'vn', { autoTheme: true });
  refreshHome();
  showScreen('home');
}
function openMenu() {
  const isOnline = mode === 'online';
  const themes = IS_APP ? OPT_THEMES_3D : OPT_THEMES_WEB;
  const curKey = IS_APP ? (document.documentElement.dataset.td || 'midnight') : theme;
  const curTheme = themes.find((t) => t.key === curKey) || themes[0];
  const mapBadge = activeMap === 'cosmos' ? '🚀 Hệ Mặt Trời' : '🇻🇳 Việt Nam';
  const modeBadge = isOnline ? 'Online' : 'Chơi với máy';
  const fsInitial = !!document.fullscreenElement;

  const themeCards = themes.map((t) => {
    const on = t.key === curTheme.key;
    return `<button type="button" class="opt-th${on ? ' on' : ''}" data-opt-theme="${t.key}" aria-pressed="${on}" title="${esc(t.full)}" style="--th-a:${t.a};--th-b:${t.b}">
      <span class="opt-th-art" style="background:${t.bg}">
        ${IS_APP && t.thumb ? `<img src="${t.thumb}" alt="${esc(t.short)}" draggable="false">` : ''}
        <span class="opt-th-sheen"></span>
        <span class="opt-th-check">${OPT_ICONS.check}</span>
      </span>
      <span class="opt-th-name">${esc(t.short)}</span>
    </button>`;
  }).join('');

  const h = `<div class="opt-modal">
    <div class="opt-head">
      <div class="opt-head-left">
        <span class="opt-ico-badge">${OPT_ICONS.gear}</span>
        <div class="opt-title-wrap">
          <h3 class="opt-title">Cài đặt &amp; Tùy chọn</h3>
          <div class="opt-badges">
            <span class="opt-pill opt-pill-map">${mapBadge}</span>
            <span class="opt-pill opt-pill-mode"><i class="opt-dot${isOnline ? ' live' : ''}"></i>${modeBadge}</span>
            ${isOnline ? '<button type="button" class="opt-pill opt-pill-link" id="mInvite">🔗 Link mời</button>' : ''}
          </div>
        </div>
      </div>
      <button type="button" class="opt-close" data-close aria-label="Đóng" title="Đóng (Esc)">${OPT_ICONS.close}</button>
    </div>

    <div class="opt-body">
      <section class="opt-sec">
        <div class="opt-sec-head">
          <span class="opt-sec-label">${IS_APP ? 'Bối cảnh &amp; Sân đấu 3D' : 'Giao diện bàn cờ'}</span>
          <span class="opt-sec-val" id="optThemeName">${esc(curTheme.full)}</span>
        </div>
        <div class="opt-th-grid${IS_APP ? '' : ' opt-th-grid--3'}">${themeCards}</div>
      </section>

      <section class="opt-sec">
        <div class="opt-sec-head">
          <span class="opt-sec-label">Điều khiển nhanh</span>
        </div>
        <div class="opt-ctrl-grid">
          <button type="button" class="opt-ctrl${musicOn ? ' on' : ''}" id="optMusic" aria-pressed="${musicOn}">
            <span class="opt-ctrl-ic">${OPT_ICONS.music}</span>
            <span class="opt-ctrl-txt"><b>Nhạc nền</b><small class="opt-ctrl-sub">${musicOn ? 'Đang bật' : 'Đang tắt'}</small></span>
            <span class="opt-sw" aria-hidden="true"><i></i></span>
          </button>
          <button type="button" class="opt-ctrl${soundOn ? ' on' : ''}" id="optSound" aria-pressed="${soundOn}">
            <span class="opt-ctrl-ic">${OPT_ICONS.sound}</span>
            <span class="opt-ctrl-txt"><b>Âm thanh</b><small class="opt-ctrl-sub">${soundOn ? 'Đang bật' : 'Đang tắt'}</small></span>
            <span class="opt-sw" aria-hidden="true"><i></i></span>
          </button>
          <button type="button" class="opt-ctrl${fsInitial ? ' on' : ''}" id="optFs" aria-pressed="${fsInitial}">
            <span class="opt-ctrl-ic">${OPT_ICONS.fs}</span>
            <span class="opt-ctrl-txt"><b>Toàn màn hình</b><small class="opt-ctrl-sub">${fsInitial ? 'Đang bật' : 'Cửa sổ'}</small></span>
            <span class="opt-sw" aria-hidden="true"><i></i></span>
          </button>
          <button type="button" class="opt-ctrl opt-ctrl-act" id="optRules">
            <span class="opt-ctrl-ic">${OPT_ICONS.rules}</span>
            <span class="opt-ctrl-txt"><b>Luật chơi</b><small class="opt-ctrl-sub">Xem hướng dẫn</small></span>
            <span class="opt-ctrl-arrow" aria-hidden="true">${OPT_ICONS.chevron}</span>
          </button>
          ${S ? `<button type="button" class="opt-ctrl opt-ctrl-act opt-ctrl-vfx" id="optPreviewCs" style="grid-column:1/-1">
            <span class="opt-ctrl-ic">🎬</span>
            <span class="opt-ctrl-txt"><b>Xem thử Cutscene Phá sản</b><small class="opt-ctrl-sub">Hiệu ứng VFX 4 màn &amp; âm thanh kết liễu</small></span>
            <span class="opt-ctrl-arrow" aria-hidden="true">${OPT_ICONS.chevron}</span>
          </button>` : ''}
        </div>
      </section>

      <section class="opt-sec">
        <div class="opt-sec-head">
          <span class="opt-sec-label">Âm lượng</span>
        </div>
        <div class="opt-vol-grid">
          <label class="opt-vol-card">
            <span class="opt-vol-top"><span>🎵 Nhạc nền</span><b id="optMusicPct">${Math.round(musicVol * 100)}%</b></span>
            <input type="range" class="opt-range" id="optMusicVol" min="0" max="100" value="${Math.round(musicVol * 100)}" style="--val:${Math.round(musicVol * 100)}%">
          </label>
          <label class="opt-vol-card">
            <span class="opt-vol-top"><span>🔊 Hiệu ứng SFX</span><b id="optSoundPct">${Math.round(soundVol * 100)}%</b></span>
            <input type="range" class="opt-range" id="optSoundVol" min="0" max="100" value="${Math.round(soundVol * 100)}" style="--val:${Math.round(soundVol * 100)}%">
          </label>
        </div>
      </section>

      ${G?.getGraphicsMode ? (() => {
        const curGfx = G.getGraphicsMode();
        const st = G.getPerfStats?.();
        const opts = [
          ['auto', 'Tự động'],
          ['high', 'Cao'],
          ['balanced', 'Cân bằng'],
          ['smooth', 'Mượt 60 FPS'],
        ];
        return `<section class="opt-sec">
          <div class="opt-sec-head">
            <span class="opt-sec-label">Đồ họa &amp; Hiệu năng 3D</span>
            <span class="opt-sec-val" id="optFpsBadge">${st?.fps ? `${st.fps} FPS` : '60 FPS'}</span>
          </div>
          <div class="opt-gfx-row">${opts.map(([k, lbl]) => `<button type="button" class="opt-gfx-btn${curGfx === k ? ' on' : ''}" data-opt-gfx="${k}">${lbl}</button>`).join('')}</div>
        </section>`;
      })() : ''}

      <footer class="opt-footer">
        <button type="button" class="opt-btn opt-btn-resume" id="mResume" data-close>${OPT_ICONS.play}<span>Tiếp tục ván đấu</span></button>
        <div class="opt-footer-row${isOnline ? ' opt-footer-row--single' : ''}">
          ${!isOnline
            ? `<button type="button" class="opt-btn opt-btn-slate" id="mNew">${OPT_ICONS.restart}<span>Ván mới</span></button>
               <button type="button" class="opt-btn opt-btn-home" id="mHome">${OPT_ICONS.home}<span>Lưu &amp; Về trang chủ</span></button>`
            : `<button type="button" class="opt-btn opt-btn-home opt-btn-full" id="mHome">${OPT_ICONS.home}<span>Rời phòng / Về trang chủ</span></button>`}
        </div>
      </footer>
    </div>
  </div>`;

  openModal(h);

  const box = $('#modalBox');
  box.querySelectorAll('.opt-th-art img').forEach((img) => {
    img.addEventListener('error', () => { img.style.display = 'none'; }, { once: true });
  });
  box.querySelectorAll('[data-opt-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.optTheme;
      if (IS_APP) {
        if (typeof globalThis.__tdSetTheme === 'function') globalThis.__tdSetTheme(k, false);
        else {
          document.documentElement.dataset.td = k;
          store.set('ctp_td_theme', k);
          window.__td3d?.setTheme?.(k);
        }
      } else {
        applyTheme(k);
      }
      syncOptThemeUI(k);
    });
  });
  $('#optMusic')?.addEventListener('click', () => { toggleMusic(); });
  $('#optSound')?.addEventListener('click', () => { toggleSound(); if (soundOn) sfx.turn(); });
  $('#optMusicVol')?.addEventListener('input', (e) => {
    const p = Math.max(0, Math.min(100, +e.target.value || 0));
    e.target.style.setProperty('--val', `${p}%`);
    const pct = $('#optMusicPct'); if (pct) pct.textContent = `${p}%`;
    musicVol = p / 100;
    store.set('ctp_music_vol', musicVol);
    music.setVolume(musicVol);
    if (p > 0 && !musicOn) toggleMusic();
  });
  $('#optSoundVol')?.addEventListener('input', (e) => {
    const p = Math.max(0, Math.min(100, +e.target.value || 0));
    e.target.style.setProperty('--val', `${p}%`);
    const pct = $('#optSoundPct'); if (pct) pct.textContent = `${p}%`;
    soundVol = p / 100;
    store.set('ctp_sound_vol', soundVol);
    sfx.setVolume(soundVol);
    if (p > 0 && !soundOn) toggleSound();
  });
  $('#optSoundVol')?.addEventListener('change', () => { if (soundOn && soundVol > 0) sfx.uiSelect(); });
  box.querySelectorAll('[data-opt-gfx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.optGfx;
      G?.setGraphicsMode?.(m);
      box.querySelectorAll('[data-opt-gfx]').forEach((b) => b.classList.toggle('on', b.dataset.optGfx === m));
      sfx.uiSelect();
    });
  });
  $('#optFs')?.addEventListener('click', () => { toggleOptFullscreen(); });
  $('#optRules')?.addEventListener('click', () => { openRulesModal(true); });
  $('#optPreviewCs')?.addEventListener('click', () => {
    closeModal({ silent: true });
    if (!S?.players?.length) return;
    const killer = Number.isInteger(S.cur) && S.players[S.cur] ? S.cur : 0;
    const victim = S.players.findIndex((_, i) => i !== killer && !S.players[i].out);
    const vIdx = victim >= 0 ? victim : (killer === 0 ? 1 : 0);
    setTimeout(() => window.__previewBankruptCutscene?.(vIdx, killer), 120);
  });
  $('#mInvite')?.addEventListener('click', () => { $('#btnCopyLink')?.click(); });
  $('#mNew')?.addEventListener('click', () => {
    if (!S) return;
    openConfirm({
      icon: '🔁',
      title: 'Bắt đầu ván mới?',
      desc: 'Tiến trình ván hiện tại sẽ bị xóa để khởi tạo ván chơi mới với cùng danh sách người chơi.',
      okText: 'Chơi ván mới',
      onOk: () => {
        startLocal(S.players.map((p, i) => ({ name: p.name, bot: p.bot, char: charOf(p, i) })), S.timeLimit, S.map);
      },
    });
  });
  $('#mHome')?.addEventListener('click', () => {
    if (mode === 'local') return goHome();
    openConfirm({
      icon: '🏠',
      title: net?.isHost ? 'Đóng phòng chơi?' : 'Rời khỏi phòng?',
      desc: net?.isHost ? 'Ván đấu sẽ kết thúc đối với tất cả mọi người trong phòng.' : 'Bạn sẽ rời khỏi phòng và máy sẽ đánh thay vị trí của bạn.',
      okText: net?.isHost ? 'Đóng phòng' : 'Rời phòng',
      danger: true,
      onOk: goHome,
    });
  });
  paintOptFs();
}
$('#btnMenu').onclick = openMenu;
const SOUND_ON = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';
const SOUND_OFF = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4zm12.3 3 2.6-2.6-1.4-1.4-2.6 2.6-2.6-2.6-1.4 1.4 2.6 2.6-2.6 2.6 1.4 1.4 2.6-2.6 2.6 2.6 1.4-1.4z"/></svg>';
const paintSound = () => {
  $('#btnSound').innerHTML = soundOn ? SOUND_ON : SOUND_OFF;
  $('#btnSound').classList.toggle('off', !soundOn);
  syncOptSwitch('#optSound', soundOn, 'Đang bật', 'Đang tắt');
};
function toggleSound() { soundOn = !soundOn; store.set('ctp_sound', soundOn); sfx.setEnabled(soundOn); paintSound(); }

// ===== Nhạc nền & Cutscene Phá sản =====
const MUSIC_SVG = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M9 4.5v9.9A3.2 3.2 0 1 0 11 17.4V8.6l7-1.4v5.2a3.2 3.2 0 1 0 2 3V3z"/>';
const music = createMusic(audioCtx, { initialVolume: musicVol });
cutscene = createCutsceneManager({
  audio: sfx,
  music,
  vfx,
  get3D: () => G,
  getAvatarHtml: (pid, s, emo) => charSVG(charOf(s.players[pid], pid), true, emo),
  isHumanSeat: isMineSeat,
});
window.__previewBankruptCutscene = (pid = 1, by = 0) => {
  if (!S || !S.players?.[pid]) return null;
  const mockEv = {
    t: 'bankrupt',
    pid,
    by: by >= 0 && by !== pid && S.players[by] ? by : -1,
    tile: 31,
    amount: 1200,
    cause: by >= 0 ? 'rent' : 'tax',
    lostTiles: ownedBy(S, pid),
    round: S.round || 3,
    aliveLeft: Math.max(1, S.players.filter((p) => !p.out).length - 1),
  };
  return cutscene.playBankruptCutscene(mockEv, S);
};
let musicOn = store.get('ctp_music', true);
function paintMusic() {
  $('#btnMusic').innerHTML = `${MUSIC_SVG}${musicOn ? '' : '<path stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M4 4l16 16"/>'}</svg>`;
  $('#btnMusic').classList.toggle('off', !musicOn);
  $('#btnMusicHome').textContent = `🎵 Nhạc: ${musicOn ? 'Bật' : 'Tắt'}`;
  $('#btnMusicHome').classList.toggle('on', musicOn);
  syncOptSwitch('#optMusic', musicOn, 'Đang bật', 'Đang tắt');
}
function syncMusic() { if (musicOn && !document.hidden) music.start(); else music.stop(); }
function toggleMusic() { musicOn = !musicOn; store.set('ctp_music', musicOn); paintMusic(); syncMusic(); }
music.onTrack((t) => {
  $('#btnMusic').title = t ? `Nhạc nền: ${t.title} — ${t.by} (CC0) · chuột phải: bài khác` : 'Nhạc nền';
  if (t && musicOn && !document.hidden) toast(`🎵 ${t.title} — ${t.by}`, 2200);
});
$('#btnMusic').oncontextmenu = (e) => { e.preventDefault(); music.skip(); };
$('#btnMusic').onclick = toggleMusic;
$('#btnMusicHome').onclick = toggleMusic;
document.addEventListener('visibilitychange', syncMusic);
// trình duyệt chỉ cho phát âm thanh sau thao tác đầu tiên của người dùng
document.addEventListener('pointerdown', syncMusic, { once: true });
document.addEventListener('keydown', syncMusic, { once: true });
$('#btnSound').onclick = toggleSound;

// ===== Giao diện (theme) =====
const THEMES = ['sakura', 'lantern', 'halong'];
const THEME_NAME = { sakura: 'Hoa anh đào', lantern: 'Phố đèn lồng', halong: 'Vịnh Hạ Long' };
let theme = store.get('ctp_theme', 'sakura');
function applyTheme(t) {
  theme = THEMES.includes(t) ? t : 'sakura';
  document.body.dataset.theme = theme;
  if (!IS_APP) G?.setTheme(theme);
  store.set('ctp_theme', theme);
  document.querySelectorAll('.theme-btn').forEach((b) => b.classList.toggle('on', b.dataset.theme === theme));
  document.querySelector('meta[name="theme-color"]').content = { sakura: '#f7c6e0', lantern: '#2a1747', halong: '#8fd3ff' }[theme];
  if (!IS_APP) syncOptThemeUI(theme);
}
document.querySelectorAll('.theme-btn').forEach((b) => b.addEventListener('click', () => applyTheme(b.dataset.theme)));

// ===== Trang chủ =====
function refreshHome() {
  const saved = store.get('ctp_local', null);
  $('#resumeBox').classList.toggle('hidden', !(saved && saved.v === 3 && saved.phase !== 'over'));
  renderSetup();
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
  $('#tab-local').classList.toggle('hidden', t.dataset.tab !== 'local');
  $('#tab-online').classList.toggle('hidden', t.dataset.tab !== 'online');
}));

function init() {
  startPortraitRig();
  // thời lượng animation trong CSS lấy theo ANIM để luôn khớp với nhịp game
  const rs = document.documentElement.style;
  rs.setProperty('--t-step', `${ANIM.step}ms`); rs.setProperty('--t-fly', `${ANIM.fly}ms`); rs.setProperty('--t-dice', `${ANIM.dice}ms`);
  paintMusic();
  applyTheme(theme);
  buildBoard();
  if (IS_APP) initGL();   // bản web giữ bàn cờ 2D
  paintSound();
  $('#onName').value = store.get('ctp_name', '');
  refreshHome();
  const params = new URLSearchParams(location.search);
  const room = params.get('room');
  if (room) {
    document.querySelector('.tab[data-tab="online"]').click();
    $('#onCode').value = room.toUpperCase().slice(0, 4);
    if ($('#onName').value) $('#btnJoin').click(); else $('#onName').focus();
    history.replaceState(null, '', location.pathname + (params.get('server') ? `?server=${encodeURIComponent(params.get('server'))}` : ''));
  } else {
    // tải lại trang khi đang ở trong phòng online -> nối lại
    const r = store.get('ctp_room', null);
    const saved = HostNet.saved()?.state?.v === 3 || !HostNet.saved()?.state ? HostNet.saved() : null;
    if (r?.host && saved) hostRoom('', saved);
    else if (r?.code) joinRoom(r.code);
  }
  if (location.protocol === 'file:') $('#netHint').textContent = 'Mở qua web (GitHub Pages) để chơi online.';
  // Chế độ xem trước nhanh (?demo=bankrupt hoặc ?demo=houses cho kiểm thử & trình diễn)
  const demoMode = params.get('demo');
  if (demoMode === 'bankrupt' || demoMode === 'houses') {
    history.replaceState(null, '', location.pathname);
    setTimeout(() => {
      const players = setup.map((p, i) => ({ name: p.name.trim() || `Người ${i + 1}`, bot: p.bot, char: p.char }));
      startLocal(players, +$('#localTime').value, $('#localMap')?.value || 'vn');
      festIntro = false;
      setTimeout(() => {
        if (!S) return;
        if (demoMode === 'houses') {
          // Đặt công trình đủ 4 màu người chơi (Đỏ, Xanh dương, Xanh lá, Vàng) gồm nhà cấp 1..3, Khách sạn cấp 4 & Resort
          S.own[1] = { o: 0, lvl: 1 };
          S.own[3] = { o: 0, lvl: 4 };
          S.own[5] = { o: 0, lvl: 0 }; // resort
          S.own[9] = { o: 1, lvl: 2 };
          S.own[11] = { o: 1, lvl: 4 };
          S.own[13] = { o: 1, lvl: 0 }; // resort
          S.own[17] = { o: 2, lvl: 3 };
          S.own[19] = { o: 2, lvl: 4 };
          S.own[25] = { o: 3, lvl: 2 };
          S.own[29] = { o: 3, lvl: 3 };
          S.own[31] = { o: 3, lvl: 4 };
          render();
        } else {
          S.own[1] = { o: 1, lvl: 2 };
          S.own[3] = { o: 1, lvl: 3 };
          S.own[31] = { o: 0, lvl: 4 };
          render();
          setTimeout(() => window.__previewBankruptCutscene?.(1, 0), 750);
        }
      }, 750);
    }, 450);
  }
}
init();
