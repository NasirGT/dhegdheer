// meta.js — save data, shop, missions, daily rewards, mystery bags, menus
const KEY = 'dd_save_v2';
const $ = id => document.getElementById(id);
const localDay = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const clone = o => JSON.parse(JSON.stringify(o));
const DEF = {
  bank: 0, bags: 0, level: 1, best: 0, wins: 0, runs: 0, shieldStart: 0,
  upg: { magnet: 0, shield: 0, boots: 0, double: 0 },
  outfits: ['classic'], outfit: 'classic',
  missions: [], mTier: 0,
  daily: { last: '', streak: 0 },
  set: { sfx: true, music: true, hq: true, shake: true, clean: false },
};
function merge(a, b) {
  for (const k in b) {
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]);
    else a[k] = b[k];
  }
  return a;
}
export const S = (() => {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) return merge(clone(DEF), s); } catch (e) { /* fresh */ }
  const d = clone(DEF); // migrate v1
  d.best = +localStorage.getItem('dd_best') || 0;
  d.wins = +localStorage.getItem('dd_wins') || 0;
  if (localStorage.getItem('dd_mute') === '1') { d.set.sfx = false; d.set.music = false; }
  if (window.matchMedia && matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 400) d.set.hq = false;
  return d;
})();
export const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private mode */ } };
export const fmt = n => n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n);

/* ---------- levels ---------- */
export const levelDist = L => Math.min(4000, 1000 + 250 * L);
// heat: 0 at level 1, full at level 15. Each level is hotter, faster and busier.
export const heatOf = L => Math.min(1, Math.max(0, (L - 1) / 14));
export const tempOf = L => Math.min(60, 32 + (L - 1) * 2);
export const MAX_DIST = 4000;

/* ---------- power-ups ---------- */
export const UPG = {
  magnet: { name: "Ayeeyo's Magnet", icon: '🧲', desc: 'Grandma pulls the coins to you', base: 8, color: '#ff5a5a' },
  shield: { name: "Hooyo's Blessing", icon: '🛡️', desc: "Mom's prayer blocks one hit", base: 10, color: '#5ab8ff' },
  boots: { name: "Abti's Sandals", icon: '👟', desc: "Uncle's sandals jump over anything", base: 8, color: '#5aff8f' },
  double: { name: "Aabo's Double", icon: '2×', desc: 'Dad doubles every coin', base: 10, color: '#ffc531' },
};
export const UPG_COST = [150, 400, 900, 1800, 3500];
export const dur = k => UPG[k].base + S.upg[k] * 2.5;

/* ---------- outfits ---------- */
export const OUTFITS = [
  { id: 'classic', name: 'Somali Blue', shirt: '#3d84d6', shorts: '#1c2a52', cost: 0 },
  { id: 'green', name: 'Savanna Green', shirt: '#2f9e5a', shorts: '#3b2a1a', cost: 600 },
  { id: 'red', name: 'Sunset Red', shirt: '#d0453a', shorts: '#23242c', cost: 900 },
  { id: 'white', name: 'Eid White', shirt: '#eeeae0', shorts: '#b9a57c', cost: 1200 },
  { id: 'black', name: 'Midnight', shirt: '#2c2c34', shorts: '#121216', cost: 2000 },
  { id: 'gold', name: 'Golden Star', shirt: '#e7b52c', shorts: '#1c2a52', cost: 2500 },
];

/* ---------- missions ---------- */
const MT = {
  coins_run: { text: n => `Collect ${n} coins in one run`, base: 40, step: 20, run: true, icon: '🪙' },
  dist_run: { text: n => `Run ${n} m in one run`, base: 500, step: 200, run: true, icon: '🏃' },
  clean_run: { text: n => `Run ${n} m without tripping`, base: 300, step: 120, run: true, icon: '✨' },
  jumps: { text: n => `Jump ${n} times`, base: 25, step: 12, icon: '⬆️' },
  tricks: { text: n => `Do ${n} air tricks`, base: 6, step: 4, icon: '🤸' },
  slides: { text: n => `Slide ${n} times`, base: 15, step: 8, icon: '⬇️' },
  rides: { text: n => `Ride ${n} homemade toy${n > 1 ? 's' : ''}`, base: 2, step: 1, icon: '🛞' },
  power: { text: n => `Grab ${n} power-ups`, base: 3, step: 2, icon: '⚡' },
  bags: { text: n => `Find ${n} mystery bag${n > 1 ? 's' : ''}`, base: 1, step: 1, icon: '💰' },
  wins: { text: n => `Make it home ${n} time${n > 1 ? 's' : ''}`, base: 1, step: 1, icon: '🏠' },
};
function newMission(exclude) {
  const types = Object.keys(MT).filter(t => !exclude.includes(t));
  const type = types[(Math.random() * types.length) | 0], m = MT[type], t = S.mTier;
  return { type, target: m.base + m.step * Math.floor(t / 2), prog: 0, reward: 75 + 25 * Math.min(t, 20) };
}
export function ensureMissions() { while (S.missions.length < 3) S.missions.push(newMission(S.missions.map(m => m.type))); }
function finish(done) {
  for (const m of done) {
    S.bank += m.reward; S.missions.splice(S.missions.indexOf(m), 1); S.mTier++;
    toast(`Mission done! +${m.reward}`, MT[m.type].icon);
  }
  if (done.length) { ensureMissions(); save(); refreshTitle(); }
  return done;
}
export function mEvent(type, n = 1) {
  const done = [];
  for (const m of S.missions) if (m.type === type && !MT[type].run) { m.prog += n; if (m.prog >= m.target) done.push(m); }
  return finish(done);
}
export function mRun(vals) {
  const done = [];
  for (const m of S.missions) if (MT[m.type].run && vals[m.type] !== undefined) {
    m.prog = Math.max(m.prog, Math.floor(vals[m.type]));
    if (m.prog >= m.target) done.push(m);
  }
  return finish(done);
}

/* ---------- daily reward ---------- */
export const DAILY = [{ c: 50 }, { c: 100 }, { c: 150 }, { b: 1 }, { c: 250 }, { c: 400 }, { c: 500, b: 2 }];
export function dailyDay() {
  const t = localDay(); if (S.daily.last === t) return -1;
  const y = localDay(new Date(Date.now() - 864e5));
  return S.daily.last === y ? S.daily.streak % 7 : 0;
}
function claimDaily() {
  const day = dailyDay(); if (day < 0) return;
  const r = DAILY[day]; S.bank += r.c || 0; S.bags += r.b || 0;
  S.daily = { last: localDay(), streak: day + 1 }; save();
  return r;
}

/* ---------- mystery bags ---------- */
function openBag() {
  if (S.bags <= 0) return null;
  S.bags--;
  const r = Math.random(), locked = OUTFITS.filter(o => !S.outfits.includes(o.id));
  let out;
  if (r < .45) { const n = [50, 75, 100, 150][(Math.random() * 4) | 0]; S.bank += n; out = { icon: '🪙', big: `+${n}`, text: 'coins' }; }
  else if (r < .7) { const n = 200 + ((Math.random() * 5) | 0) * 50; S.bank += n; out = { icon: '🪙', big: `+${n}`, text: 'coins' }; }
  else if (r < .87) { S.shieldStart++; out = { icon: '🛡️', big: '+1', text: 'Start shield — you begin your next run protected' }; }
  else if (r < .95 || !locked.length) { S.bank += 1000; out = { icon: '💎', big: '+1000', text: 'JACKPOT coins!', jackpot: true }; }
  else { const o = locked[(Math.random() * locked.length) | 0]; S.outfits.push(o.id); out = { icon: '👕', big: o.name, text: 'New outfit unlocked!', jackpot: true }; }
  save();
  return out;
}

/* ---------- toast ---------- */
export function toast(text, icon = '') {
  const box = $('toasts'); if (!box) return;
  const d = document.createElement('div'); d.className = 'toast';
  d.innerHTML = `<i>${icon}</i><span>${text}</span>`;
  box.appendChild(d);
  setTimeout(() => d.classList.add('out'), 2300);
  setTimeout(() => d.remove(), 2800);
}

/* ---------- menus ---------- */
let H = {}; // hooks from game: onOutfit, onSettings, sfx
export function refreshTitle() {
  if (!$('bank')) return;
  $('bank').textContent = fmt(S.bank);
  $('bagN').textContent = S.bags;
  $('bagBadge').textContent = S.bags; $('bagBadge').classList.toggle('hide', !S.bags);
  $('lvlT').textContent = `LEVEL ${S.level} · ${levelDist(S.level)} m home · 🌡️ ${tempOf(S.level)}°C`;
  $('bestT').textContent = S.wins ? `Made it home ${S.wins}× · Best ${S.best} m` : S.best ? `Best: ${S.best} m` : '';
  $('dailyBadge').classList.toggle('hide', dailyDay() < 0);
}
const panel = $('panel'), pT = $('panelT'), pB = $('panelB');
function openPanel(title, html, cls = '') {
  pT.textContent = title; pB.innerHTML = html; panel.className = 'modal ' + cls;
  H.sfx && H.sfx('click');
}
export function closePanel() { panel.classList.add('hide'); refreshTitle(); }
export const panelOpen = () => !panel.classList.contains('hide');
$('panelX').onclick = closePanel;
panel.addEventListener('pointerdown', e => { if (e.target === panel) closePanel(); });

function shop(tab = 'power') {
  let h = `<div class="tabs"><button data-tab="power" class="${tab === 'power' ? 'on' : ''}">Power-ups</button><button data-tab="outfit" class="${tab === 'outfit' ? 'on' : ''}">Outfits</button></div>`;
  if (tab === 'power') {
    h += '<div class="list">';
    for (const k in UPG) {
      const u = UPG[k], lv = S.upg[k], max = lv >= UPG_COST.length, cost = UPG_COST[lv];
      h += `<div class="row"><div class="ic" style="--c:${u.color}">${u.icon}</div><div class="info"><b>${u.name}</b><small>${u.desc} · ${dur(k).toFixed(1)}s</small>
        <div class="pips">${UPG_COST.map((_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('')}</div></div>
        ${max ? '<span class="maxed">MAX</span>' : `<button class="buy" data-up="${k}" ${S.bank < cost ? 'disabled' : ''}><i class="coin-ic"></i>${fmt(cost)}</button>`}</div>`;
    }
    h += '</div>';
  } else {
    h += '<div class="grid">';
    for (const o of OUTFITS) {
      const own = S.outfits.includes(o.id), on = S.outfit === o.id;
      h += `<div class="card ${on ? 'sel' : ''}"><div class="kid" style="--s:${o.shirt};--p:${o.shorts}"><i class="shirt"></i><i class="shorts"></i></div><b>${o.name}</b>
        ${on ? '<span class="maxed">WEARING</span>' : own ? `<button class="buy eq" data-eq="${o.id}">WEAR</button>` : `<button class="buy" data-of="${o.id}" ${S.bank < o.cost ? 'disabled' : ''}><i class="coin-ic"></i>${fmt(o.cost)}</button>`}</div>`;
    }
    h += '</div>';
  }
  openPanel('SHOP', `<div class="wallet"><i class="coin-ic"></i>${fmt(S.bank)}</div>` + h, 'shop');
  pB.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => shop(b.dataset.tab));
  pB.querySelectorAll('[data-up]').forEach(b => b.onclick = () => {
    const k = b.dataset.up, c = UPG_COST[S.upg[k]];
    if (S.bank < c) return; S.bank -= c; S.upg[k]++; save(); H.sfx && H.sfx('buy'); toast(`${UPG[k].name} upgraded!`, UPG[k].icon); shop('power');
  });
  pB.querySelectorAll('[data-of]').forEach(b => b.onclick = () => {
    const o = OUTFITS.find(x => x.id === b.dataset.of);
    if (S.bank < o.cost) return; S.bank -= o.cost; S.outfits.push(o.id); S.outfit = o.id; save();
    H.sfx && H.sfx('buy'); H.onOutfit && H.onOutfit(o.id); toast(`${o.name} unlocked!`, '👕'); shop('outfit');
  });
  pB.querySelectorAll('[data-eq]').forEach(b => b.onclick = () => { S.outfit = b.dataset.eq; save(); H.onOutfit && H.onOutfit(S.outfit); shop('outfit'); });
}

const SACK = `<svg viewBox="0 0 100 110" class="sack"><path d="M38 22 C30 10 42 4 50 12 C58 4 70 10 62 22 Z" fill="#8a5a2b"/><path d="M36 24 C10 40 8 98 50 104 C92 98 90 40 64 24 Z" fill="#b07a3e"/><path d="M36 24 C10 40 8 98 50 104 C30 90 26 50 44 26 Z" fill="#000" opacity=".15"/><rect x="34" y="20" width="32" height="7" rx="3.5" fill="#e7b52c"/><text x="50" y="80" font-family="Lilita One" font-size="40" text-anchor="middle" fill="#ffe27a" stroke="#5a3010" stroke-width="2">?</text></svg>`;
function bags() {
  openPanel('MYSTERY BAGS', `<div class="bagbox"><div id="sackW">${SACK}</div><p class="bagcount">You have <b>${S.bags}</b> bag${S.bags === 1 ? '' : 's'}</p>
    <div id="bagRes" class="bagres hide"></div>
    <button id="openBag" class="btn" ${S.bags ? '' : 'disabled'}>OPEN</button>
    <p class="hint">Find bags on the road, win levels, or claim daily rewards.<br>Prizes: coins, shields, outfits — or the jackpot!</p>
    ${S.shieldStart ? `<p class="hint">🛡️ Start shields saved: <b>${S.shieldStart}</b></p>` : ''}</div>`, 'bags');
  const btn = $('openBag');
  btn.onclick = () => {
    if (!S.bags || btn.dataset.busy) return;
    btn.dataset.busy = 1; $('bagRes').classList.add('hide');
    $('sackW').className = 'shake'; H.sfx && H.sfx('shake');
    setTimeout(() => {
      const r = openBag();
      $('sackW').className = 'pop'; H.sfx && H.sfx(r.jackpot ? 'jackpot' : 'reward');
      const res = $('bagRes'); res.classList.remove('hide'); res.classList.toggle('jack', !!r.jackpot);
      res.innerHTML = `<i>${r.icon}</i><b>${r.big}</b><span>${r.text}</span>`;
      pB.querySelector('.bagcount b').textContent = S.bags;
      btn.disabled = !S.bags; delete btn.dataset.busy;
      if (r.icon === '👕') H.onOutfit && H.onOutfit(S.outfit);
      setTimeout(() => { if ($('sackW')) $('sackW').className = ''; }, 500);
      refreshTitle();
    }, 900);
  };
}

function missions() {
  ensureMissions();
  openPanel('MISSIONS', `<div class="list">${S.missions.map(m => {
    const p = Math.min(1, m.prog / m.target);
    return `<div class="row"><div class="ic">${MT[m.type].icon}</div><div class="info"><b>${MT[m.type].text(m.target)}</b>
      <div class="bar"><i style="width:${p * 100}%"></i></div><small>${Math.min(m.prog, m.target)} / ${m.target}${MT[m.type].run ? ' (best run)' : ''}</small></div>
      <span class="rew"><i class="coin-ic"></i>${m.reward}</span></div>`;
  }).join('')}</div><p class="hint">Finish a mission to earn coins. A new, harder one takes its place.</p>`, 'missions');
}

function settings() {
  const T = (k, label, sub = '') => `<label class="tog"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><input type="checkbox" data-set="${k}" ${S.set[k] ? 'checked' : ''}><i></i></label>`;
  openPanel('SETTINGS', `<div class="list">
    ${T('sfx', 'Sound effects')}${T('music', 'Music')}${T('shake', 'Camera shake')}${T('clean', 'Clean screen', 'Hide coins &amp; buttons for recording videos (Esc / P still pauses)')}${T('hq', 'High graphics', 'Turn off if the game is slow (reloads)')}
    </div>
    <button id="resetP" class="ghost">Reset progress</button>
    <p class="hint credits">Characters &amp; animations: Quaternius (CC0) · Sky, ground &amp; rocks: Poly Haven (CC0)<br>Made with three.js</p>`, 'settings');
  pB.querySelectorAll('[data-set]').forEach(i => i.onchange = () => {
    S.set[i.dataset.set] = i.checked; save();
    if (i.dataset.set === 'hq') { setTimeout(() => location.reload(), 250); return; }
    H.onSettings && H.onSettings();
  });
  const r = $('resetP');
  r.onclick = () => {
    if (!r.dataset.sure) { r.dataset.sure = 1; r.textContent = 'Tap again to erase everything'; r.classList.add('danger'); return; }
    localStorage.removeItem(KEY); ['dd_best', 'dd_wins', 'dd_mute'].forEach(k => localStorage.removeItem(k)); location.reload();
  };
}

export function daily(force) {
  const day = dailyDay();
  if (day < 0 && !force) return false;
  const shown = day < 0 ? S.daily.streak - 1 : day;
  openPanel('DAILY REWARD', `<div class="days">${DAILY.map((r, i) => `<div class="day ${i < shown || (day < 0 && i === shown) ? 'got' : ''} ${i === day ? 'now' : ''}">
      <small>DAY ${i + 1}</small><i>${r.b ? '💰' : '🪙'}</i><b>${r.c ? r.c : ''}${r.c && r.b ? '+' : ''}${r.b ? r.b + (r.b > 1 ? ' bags' : ' bag') : ''}</b></div>`).join('')}</div>
    ${day < 0 ? '<p class="hint">Come back tomorrow for the next reward!</p>' : '<button id="claim" class="btn">CLAIM</button><p class="hint">Play every day — miss a day and the streak restarts.</p>'}`, 'daily');
  const c = $('claim');
  if (c) c.onclick = () => {
    const r = claimDaily(); H.sfx && H.sfx('reward');
    toast(`+${r.c || 0} coins${r.b ? ` +${r.b} bag${r.b > 1 ? 's' : ''}` : ''}`, '🎁'); closePanel();
  };
  return true;
}

export function initMenus(hooks) {
  H = hooks; ensureMissions();
  $('bShop').onclick = () => shop();
  $('bBags').onclick = bags;
  $('bMiss').onclick = missions;
  $('bSet').onclick = settings;
  $('bDaily').onclick = () => daily(true);
  refreshTitle();
}
export const openSettings = settings;
