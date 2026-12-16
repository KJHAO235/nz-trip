/* 紐西蘭南島自駕：互動邏輯 */
(() => {
  'use strict';

  /* ---------------- 狀態與儲存 ---------------- */
  /* 共用資料（勾選、時間調整、備註、住宿、預約）：
     發佈版透過 db 能力讓所有旅伴共用；本機開發時存在瀏覽器 localStorage。
     個人偏好（展開哪幾天、出發提醒選哪天）永遠只存在自己的瀏覽器。 */
  const KEY = 'nztrip-state-v1';
  const PREF_KEY = 'nztrip-prefs-v1';
  const blank = () => ({ done: {}, ov: {}, notes: {}, lodging: {}, bookings: {}, pack: {}, customPack: {}, open: { d1: true }, globalNote: '', goDay: null });
  let S = blank();
  let mode = 'local'; // local | connecting | shared | readonly | offline
  let db = null;
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    if (p.open) S.open = p.open; if (p.goDay) S.goDay = p.goDay;
  } catch (e) { /* 無法讀取時使用預設值 */ }

  function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify({ open: S.open, goDay: S.goDay })); } catch (e) { /* 忽略 */ } }
  function saveLocal() { if (mode !== 'local') return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 忽略 */ } }
  // save(quiet)：舊介面保留，quiet＝只是個人偏好
  function save(quiet) { savePrefs(); saveLocal(); if (!quiet && mode === 'local') toast('已儲存'); }

  /* ---- 文件對應 ---- */
  function dayDoc(id) {
    const done = {};
    Object.keys(S.done).forEach((k) => { const [d, i] = k.split('-'); if (d === id && S.done[k]) done[i] = true; });
    return { done, ov: S.ov[id] || {}, note: S.notes[id] || '', lodging: S.lodging[id] || {}, pack: S.pack[id] || {}, customPack: S.customPack[id] || [] };
  }
  function applyDayDoc(id, data) {
    Object.keys(S.done).forEach((k) => { if (k.split('-')[0] === id) delete S.done[k]; });
    Object.entries(data.done || {}).forEach(([i, v]) => { if (v) S.done[`${id}-${i}`] = true; });
    const ov = {};
    Object.entries(data.ov || {}).forEach(([i, o]) => {
      const c = {}; Object.entries(o || {}).forEach(([k, v]) => { if (v !== null && v !== undefined && v !== '') c[k] = v; });
      if (Object.keys(c).length) ov[i] = c;
    });
    if (Object.keys(ov).length) S.ov[id] = ov; else delete S.ov[id];
    S.notes[id] = data.note || '';
    const lodging = {}; Object.entries(data.lodging || {}).forEach(([k, v]) => { if (v) lodging[k] = v; }); S.lodging[id] = lodging;
    const pack = {}; Object.entries(data.pack || {}).forEach(([k, v]) => { if (v) pack[k] = true; }); S.pack[id] = pack;
    S.customPack[id] = Array.isArray(data.customPack) ? data.customPack.filter((x) => typeof x === 'string') : [];
  }
  function fullDoc(path) {
    const [col, id] = path.split('/');
    if (col === 'days') return dayDoc(id);
    if (col === 'bookings') return Object.assign({}, S.bookings[id] || {});
    return { note: S.globalNote || '' };
  }
  const sharedSig = () => JSON.stringify([S.done, S.ov, S.notes, S.lodging, S.bookings, S.pack, S.customPack, S.globalNote]);

  /* ---- 寫入佇列：同一份文件一次只寫一筆，連續輸入合併成一次 ---- */
  const pend = {};
  function deepMerge(a, b) {
    Object.entries(b).forEach(([k, v]) => {
      if (v && typeof v === 'object' && !Array.isArray(v)) { if (!a[k] || typeof a[k] !== 'object' || Array.isArray(a[k])) a[k] = {}; deepMerge(a[k], v); }
      else a[k] = v;
    });
    return a;
  }
  // put(path, patch)：patch 為部分欄位（巢狀物件會合併）；replace=true 時整份覆寫
  function put(path, patch, { delay = 0, replace = false } = {}) {
    if (mode === 'local') { saveLocal(); if (!delay) toast('已儲存'); return; }
    if (mode === 'readonly') { toast('你目前只有檢視權限，變更不會共用'); return; }
    if (!db) return;
    const p = pend[path] || (pend[path] = { patch: {}, replace: false, timer: null, busy: false, again: false });
    if (replace) { p.replace = true; p.patch = {}; } else deepMerge(p.patch, patch);
    clearTimeout(p.timer); p.timer = setTimeout(() => flush(path), delay);
    setStatus('saving');
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function flush(path) {
    const p = pend[path];
    if (p.busy) { p.again = true; return; }
    if (!p.replace && !Object.keys(p.patch).length) return;
    const patch = p.patch, replace = p.replace;
    p.patch = {}; p.replace = false; p.busy = true;
    const ref = db.doc(path);
    const attempt = async () => {
      if (replace) return ref.set(fullDoc(path));
      try { await ref.update(patch); }
      catch (e) { if (e && e.code === 'invalid_argument') await ref.set(fullDoc(path)); else throw e; }
    };
    try { await attempt(); setStatus('shared'); }
    catch (e) {
      if (e && e.code === 'unavailable') { await sleep(600 + Math.random() * 800); try { await attempt(); setStatus('shared'); } catch (e2) { writeFailed(e2); } }
      else writeFailed(e);
    }
    p.busy = false;
    if (p.again || p.replace || Object.keys(p.patch).length) { p.again = false; flush(path); }
  }
  function writeFailed(e) {
    const code = e && e.code;
    if (code === 'invalid_argument' || code === 'not_granted') { mode = 'readonly'; setStatus('readonly'); toast('你目前只有檢視權限，變更不會共用'); }
    else if (code === 'quota_exceeded') { setStatus('shared'); toast('共用資料已達容量上限，請刪除部分備註'); }
    else { setStatus('offline'); toast('儲存失敗，請檢查網路後再操作一次'); }
  }
  function pushAll() {
    DAYS.forEach((d) => put(`days/${d.id}`, null, { replace: true }));
    BOOKINGS.forEach((b) => put(`bookings/${b.id}`, null, { replace: true }));
    put('meta/global', null, { replace: true });
  }

  /* ---- 同步狀態顯示 ---- */
  const STATUS_TEXT = { local: '僅存本機', connecting: '連線中…', saving: '同步中…', shared: '已共用同步', readonly: '瀏覽模式', offline: '無法連線' };
  function setStatus(s) {
    if (s === 'saving' && mode !== 'shared') return;
    const el = $('#sync'); if (!el) return;
    el.dataset.s = s; el.textContent = STATUS_TEXT[s] || '';
    el.title = { local: '資料只存在這台裝置的瀏覽器', shared: '勾選、備註與預約資料會即時與旅伴共用', readonly: '你的權限只能檢視，請請擁有者把你設為 Contributor（可互動）', offline: '暫時連不到共用資料，畫面可能不是最新的', connecting: '正在讀取共用資料' }[s] || '';
  }

  /* ---- 遠端更新後重新繪製（使用者正在輸入時延後） ---- */
  let renderPending = false;
  function rerenderCurrent() {
    if (currentView === 'dash') renderDash();
    else if (currentView === 'days') renderDays();
    else if (currentView === 'book') renderBook();
    else if (currentView === 'go') renderGo();
  }
  function scheduleRender() {
    const a = document.activeElement;
    if (a && a.matches && a.matches('input, textarea, select') && $('main').contains(a)) { renderPending = true; return; }
    renderPending = false; rerenderCurrent();
  }
  document.addEventListener('focusout', () => setTimeout(() => { if (renderPending) scheduleRender(); }, 50));

  async function connect() {
    const use = window.claude && window.claude.use;
    if (!use) { try { const raw = localStorage.getItem(KEY); if (raw) { const keep = { open: S.open, goDay: S.goDay }; S = Object.assign(blank(), JSON.parse(raw), keep); } } catch (e) { /* 忽略 */ } setStatus('local'); return; }
    mode = 'connecting'; setStatus('connecting');
    let api = null;
    try { api = await window.claude.use('db'); } catch (e) { api = null; }
    if (!api) { mode = 'readonly'; setStatus('readonly'); $('#sync').title = '目前為瀏覽模式：可以看完整行程，但勾選與備註不會儲存'; return; }
    db = api;
    try { const user = await window.claude.use('user'); if (user && (await user.can('data.write')) === false) mode = 'readonly'; } catch (e) { /* 交給寫入結果判斷 */ }
    if (mode !== 'readonly') mode = 'shared';
    let loaded = 0;
    const timer = setTimeout(() => { if (loaded < 3) setStatus('offline'); }, 10000);
    const ok = (fromCache) => { if (!fromCache) { loaded++; if (loaded >= 3) { clearTimeout(timer); setStatus(mode); } } };
    const onErr = (e) => { clearTimeout(timer); setStatus('offline'); if (e && e.code === 'revoked') mode = 'readonly'; };
    const apply = (fn, meta) => { const before = sharedSig(); fn(); if (sharedSig() !== before) scheduleRender(); ok(meta.fromCache); };
    db.collection('days').onSnapshot((snap) => apply(() => snap.docs.forEach((d) => { if (dayById(d.id)) applyDayDoc(d.id, d.data() || {}); }), snap.metadata), onErr);
    db.collection('bookings').onSnapshot((snap) => apply(() => snap.docs.forEach((d) => { if (BOOKINGS.some((b) => b.id === d.id)) S.bookings[d.id] = Object.assign({}, d.data() || {}); }), snap.metadata), onErr);
    db.doc('meta/global').onSnapshot((snap) => apply(() => { S.globalNote = (snap.exists && snap.data().note) || ''; }, snap.metadata), onErr);
  }

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dayById = (id) => DAYS.find((d) => d.id === id);
  let toastT;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1200);
  }

  /* ---------------- 常數 ---------------- */
  const KIND_ICON = { drive: '🚗', sight: '🏞️', food: '🍽️', rest: '☕', lodging: '🛏️', tour: '🎟️', walk: '🥾', flight: '✈️', shop: '🛍️' };
  const TYPE_ICON = { lodging: '🛏', sight: '📷', food: '🍴', trail: '🥾', airport: '✈' };
  const TYPE_NAME = { lodging: '住宿', sight: '景點', food: '餐廳／休息', trail: '步道', airport: '機場' };
  const PRIS = ['必去', '推薦', '選擇性', '備案'];
  const INTS = ['輕鬆', '普通', '偏累', '高強度'];
  const STATUSES = ['未預約', '待確認', '已預約', '不需要'];
  const DAY_COLORS = ['#6b7378', '#6b7378', '#6b7378', '#6b7378', '#2f6f8f', '#3a8fa0', '#3f6b4f', '#b5523b', '#8a6bb0', '#c98a2b', '#5d8a54', '#4f7fb0', '#a0607a', '#6b7378', '#6b7378'];
  const md = (iso) => { const [, m, d] = iso.split('-'); return `${+m}/${+d}`; };

  /* ---------------- 時間計算 ---------------- */
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const fmt = (m) => { if (m == null) return ''; const x = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
  const fmtDur = (d) => { if (d == null) return ''; if (d < 60) return `${d} 分鐘`; const h = Math.floor(d / 60), m = d % 60; return m ? `${h} 小時 ${m} 分` : `${h} 小時`; };

  // 計算當日時間表：調整停留時間後，後續活動依原本的間隔順延；固定時段（預約）不移動，若被擠到會顯示衝突
  function schedule(day) {
    const ov = S.ov[day.id] || {};
    let off = 0, lastRaw = null;
    const base = day.items.map((it) => {
      if (!it.s) return { s0: null, d0: null };
      let s = toMin(it.s);
      if (lastRaw != null && s + off < lastRaw - 360) off += 1440; // 跨午夜
      s += off; lastRaw = s;
      let d = null;
      if (it.e) { let e = toMin(it.e) + off; if (e < s) e += 1440; d = e - s; }
      return { s0: s, d0: d };
    });
    let pe0 = null, pe = null;
    return day.items.map((it, i) => {
      const o = ov[i] || {};
      const b = base[i];
      const offChain = it.pri === '備案' || !!it.parallel;
      let s = b.s0;
      const d = o.dur != null ? o.dur : b.d0;
      if (o.start != null) s = o.start;
      else if (!offChain && !it.fixed && b.s0 != null && pe0 != null) s = pe + (b.s0 - pe0);
      const conflict = !offChain && it.fixed && pe != null && s != null && pe > s && o.start == null;
      if (!offChain && s != null) { pe0 = b.s0 + (b.d0 || 0); pe = s + (d || 0); }
      return { it, i, s, d, s0: b.s0, d0: b.d0, o, offChain, conflict, shifted: s !== b.s0, durChanged: d !== b.d0,
        pri: o.pri || it.pri, done: !!S.done[`${day.id}-${i}`] };
    });
  }

  /* ---------------- 分頁 ---------------- */
  let currentView = 'dash';
  function show(view, opts = {}) {
    currentView = view;
    $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    $$('.view').forEach((v) => v.classList.toggle('on', v.id === `view-${view}`));
    const on = $('#tabs button.on'), bar = $('#tabs'); if (on) bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
    if (view === 'dash') renderDash();
    if (view === 'days') renderDays(opts.day);
    if (view === 'map') openMap(opts.day);
    if (view === 'border') renderBorder();
    if (view === 'book') renderBook();
    if (view === 'go') renderGo();
    if (view === 'ask') renderAsk();
    if (view === 'cost') window.COST.render();
    const h = opts.day ? `${view}-${opts.day}` : view;
    if (location.hash.slice(1) !== h) history.replaceState(null, '', `#${h}`);
    if (!opts.keepScroll) window.scrollTo({ top: Math.min(window.scrollY, $('.hero').offsetHeight), behavior: 'auto' });
  }
  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.view); });

  /* ---------------- 總覽 ---------------- */
  function bookingOf(b) { return Object.assign({ status: b.status || '未預約', date: b.date, time: b.time, people: b.people || '', order: '', url: b.url, note: b.note }, S.bookings[b.id] || {}); }

  /* ---------------- 住宿 ---------------- */
  const lodgesOf = (dayId) => LODGINGS.filter((l) => l.nights.includes(dayId));
  const mapUrl = (l) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(l.addr)}`;
  const money = (l) => `${l.cur} ${l.amt.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
  const twd = (n) => `TWD ${n.toLocaleString('en-US')}`;
  const sumTwd = (a) => a.reduce((t, l) => t + l.twd, 0);
  function daysLeft(l) {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
    return Math.round((Date.parse(l.cancel) - Date.parse(today)) / 864e5);
  }
  function cancelTag(l) {
    const n = daysLeft(l);
    return `<span class="lg-left ${n < 0 ? 'past' : n <= 14 ? 'soon' : ''}">${n < 0 ? '已過期' : n === 0 ? '今天截止' : `剩 ${n} 天`}</span>`;
  }
  const dupTag = (l) => (l.dup ? '<span class="lg-dup">重複</span>' : '');
  function stayName(day) {
    const a = lodgesOf(day.id);
    return a.length > 1 ? `重複訂了 ${a.length} 筆，待擇一` : a.length ? a[0].name : '';
  }
  function lodgeFacts(l) {
    const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
    return `<dl class="lg-facts">
      ${row('入住', esc(l.in) + (l.inNote ? `<small>${esc(l.inNote)}</small>` : ''))}
      ${row('退房', esc(l.out))}
      ${row('應付', `<b>${money(l)}</b><small>約 ${twd(l.twd)} · ${l.n} 晚</small>`)}
      ${row('免費取消', `${md(l.cancel)} 23:59 前 ${cancelTag(l)}<small>逾期取消費：${esc(l.fee)}</small>`)}
      ${row('房型', esc(l.room))}
      ${row('付款', l.payWarn ? `<span class="lg-warn">${esc(l.pay)}</span>` : esc(l.pay))}
      ${row('入住方式', esc(l.how))}
      ${row('交通停車', esc(l.move || ''))}
      ${row('其他規定', l.rules.map(esc).join('；'))}
      ${row('地址', esc(l.addr))}
    </dl>
    ${l.tip ? `<p class="lg-tip">${esc(l.tip)}</p>` : ''}
    <a class="btn sm" href="${esc(mapUrl(l))}" target="_blank" rel="noopener">Google 地圖 ↗</a>`;
  }
  const lodgeFold = (l, open) => `<details class="lg-fold" ${open ? 'open' : ''}><summary><b>${esc(l.name)}</b>${dupTag(l)}<small>${esc(l.in)} 入住 · ${money(l)}</small></summary>${lodgeFacts(l)}</details>`;
  const lodgeCard = (l) => `<article class="card lg ${l.dup ? 'is-dup' : ''}"><header><div><h3>${esc(l.name)}</h3><div class="zh">#${l.no} · ${esc(l.zh)} ${esc(l.city)}</div></div>${dupTag(l)}</header>${lodgeFacts(l)}</article>`;
  const dupList = (g) => LODGINGS.filter((l) => l.dup === g).sort((a, b) => a.cancel.localeCompare(b.cancel));
  function dupHTML() {
    return `<div class="dup-grid">${Object.entries(DUP_GROUPS).map(([g, label]) => { const a = dupList(g); return `<div class="card dup">
      <h3>${esc(label)}：${a.length} 筆留 1 筆</h3>
      <ul>${a.map((l) => `<li><div><b>${esc(l.name)}</b><small>${money(l)} · 約 ${twd(l.twd)}</small></div><div class="dl">${md(l.cancel)} 前取消${cancelTag(l)}</div></li>`).join('')}</ul></div>`; }).join('')}</div>`;
  }

  /* ---------------- 機票、租車、取消期限 ---------------- */
  const nzd = (n) => money({ cur: 'NZD', amt: n });
  const nzdTwd = (n) => twd(Math.round(n * 17.72));
  function transCard(t) {
    const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
    return `<article class="card lg"><header><div><h3>${esc(t.name)}</h3><div class="zh">${esc(t.zh)}</div></div><span class="st st-已預約">已預約</span></header>
      <ul class="tr-legs">${t.legs.map(([a, b, c]) => `<li><b>${esc(a)}</b><div>${esc(b)}<small>${esc(c)}</small></div></li>`).join('')}</ul>
      <dl class="lg-facts">
        ${row('取消', (t.cancel ? `${md(t.cancel)} ${t.cancelAt} 前線上取消 ${cancelTag(t)}` : `<b>${esc(t.cancelText)}</b>`) + `<small>${esc(t.cancelNote)}</small>`)}
        ${row('金額', t.amt ? `<b>${money(t)}</b><small>約 ${nzdTwd(t.amt)} · 已付清</small>` : '')}
        ${row('托運行李', t.bag ? esc(t.bag) : '')}
        ${row('內容', t.extra ? esc(t.extra) : '')}
        ${row('地址', t.addr ? esc(t.addr) : '')}
      </dl>
      ${t.addr ? `<a class="btn sm" href="${esc(mapUrl(t))}" target="_blank" rel="noopener">Google 地圖 ↗</a>` : ''}</article>`;
  }
  function cancelTable() {
    const rows = [
      ...LODGINGS.map((l) => ({ l, cancel: l.cancel, at: '23:59', kind: '住宿', name: l.name, amt: money(l), late: `逾期：${l.fee}` })),
      ...TRANSPORT.filter((t) => t.cancel).map((t) => ({ l: t, cancel: t.cancel, at: t.cancelAt, kind: '租車', name: t.name, amt: money(t), late: '期限前也收 10%；2/5 12:00 起收 100%' })),
      ...BOOKINGS.filter((b) => b.cancel && bookingOf(b).status !== '不需要').map((b) => ({ l: b, cancel: b.cancel, at: b.cancelAt, kind: '活動', name: b.name, amt: b.amt ? nzd(b.amt) : '信中未列金額', late: '逾期不退款' })),
    ].sort((a, b) => (a.cancel + a.at).localeCompare(b.cancel + b.at));
    return `<div class="card cx"><ul>${rows.map((r) => `<li><div class="cx-d"><b>${md(r.cancel)}</b><small>${r.at} 前</small></div>
      <div class="cx-n"><b>${esc(r.name)}</b>${r.l.dup ? dupTag(r.l) : ''}<small>${r.kind} · ${r.amt} · ${esc(r.late)}</small></div>${cancelTag(r.l)}</li>`).join('')}</ul>
      <p class="muted">都是當地時間。機票的確認信沒有寫退票期限，要到 Trip.com 訂單頁查，所以沒有列在這裡。</p></div>`;
  }

  /* ---------------- 花費統計 ---------------- */
  const n0 = (n) => Math.round(n).toLocaleString('en-US');
  function costRows() {
    const solo = LODGINGS.filter((l) => !l.dup), one = sumTwd(solo);
    const ends = Object.keys(DUP_GROUPS).map((g) => dupList(g).map((l) => l.twd));
    const car = TRANSPORT.filter((t) => t.amt), act = BOOKINGS.filter((b) => b.amt && bookingOf(b).status !== '不需要');
    const c = Math.round(car.reduce((t, x) => t + x.amt * 17.72, 0)), a = act.reduce((t, x) => t + Math.round(x.amt * 17.72), 0);
    return [
      { k: '住宿', lo: one + ends.reduce((t, v) => t + Math.min(...v), 0), hi: one + ends.reduce((t, v) => t + Math.max(...v), 0), note: '還沒付；重複訂的各留 1 筆計算' },
      { k: '租車', lo: c, hi: c, note: '已付清' },
      { k: '活動', lo: a, hi: a, note: `${act.length} 筆已付清；Kiwi Park 信中沒列金額，未計入` },
    ];
  }
  function costHTML() {
    const rows = costRows(), lo = rows.reduce((t, r) => t + r.lo, 0), hi = rows.reduce((t, r) => t + r.hi, 0);
    const paid = rows.filter((r) => r.k !== '住宿').reduce((t, r) => t + r.lo, 0);
    const rg = (a, b) => (a === b ? n0(a) : `${n0(a)} – ${n0(b)}`);
    return `<div class="card cost"><div class="lg-sum"><div><b>TWD ${rg(lo, hi)}</b><span>共同花費，6 人合計</span></div><div><b>TWD ${rg(lo / 6, hi / 6)}</b><span>每人平均</span></div><div><b>TWD ${n0(paid)}</b><span>已付清</span></div></div>
      <ul>${rows.map((r) => `<li><b>${r.k}</b><span>TWD ${rg(r.lo, r.hi)}</span><small>${r.note}</small></li>`).join('')}</ul>
      <p class="muted">不含機票（信中金額不完整）、簽證、油錢、餐費和未預約的活動。依 2026/12/15 讀到的訂單和匯率計算，新訂單不會自動加進這個網頁。</p></div>`;
  }

  /* ---------------- 行前準備 ---------------- */
  const prepOn = (k) => !!(S.pack.d0 || {})[k];
  const prepBox = (k, label) => `<li class="${prepOn(k) ? 'on' : ''}"><label><input type="checkbox" data-pack="d0:${k}" ${prepOn(k) ? 'checked' : ''}><span>${label}</span></label></li>`;
  const prepLeft = (p) => cancelTag({ cancel: p.date }).replace('今天截止', '就是今天').replace('已過期', prepOn(`prep-${p.id}`) ? '完成' : '已過建議日');
  const prepItem = (p) => `<li class="${prepOn(`prep-${p.id}`) ? 'on' : ''}"><label><input type="checkbox" data-pack="d0:prep-${p.id}" ${prepOn(`prep-${p.id}`) ? 'checked' : ''}><span><b>${md(p.date)} ${esc(p.title)}</b></span></label>
      <div class="pp-b"><small>${esc(p.cat)}</small>${prepLeft(p)}<p>${esc(p.body)}${p.url ? ` <a href="${esc(p.url)}" target="_blank" rel="noopener">官方網站 ↗</a>` : ''}</p></div></li>`;
  function prepNext() {
    const a = PREP.filter((p) => !prepOn(`prep-${p.id}`)).slice(0, 4);
    return a.length ? `<div class="card prep"><ul class="pack">${a.map(prepItem).join('')}</ul></div>` : '<p class="muted">行前準備都完成了。</p>';
  }

  function renderDash() {
    const totalKm = DAYS.reduce((a, d) => a + d.km, 0);
    const totalH = DAYS.reduce((a, d) => a + d.driveH, 0);
    const nights = DAYS.filter((d) => d.stayStop);
    const towns = new Set(nights.map((d) => d.stay)).size;
    const maxH = Math.max(...DAYS.map((d) => d.driveH));
    const booked = BOOKINGS.filter((b) => bookingOf(b).status === '已預約').length;

    $('#view-dash').innerHTML = `
      <div class="stats">
        <div class="card stat"><div class="k">旅行日期</div><div class="v">2/3 – 2/16</div><div class="d">2027 · 夏季 · 南島 2/5 – 2/15</div></div>
        <div class="card stat"><div class="k">總天數</div><div class="v">14<small>天</small></div><div class="d">住宿 ${nights.length} 晚＋新加坡待訂 · ${towns} 個城鎮 · ${TRIP.travelers}</div></div>
        <div class="card stat"><div class="k">總行駛里程</div><div class="v">≈ ${totalKm.toLocaleString()}<small>km</small></div><div class="d">自駕 2/6 – 2/13 · ${TRIP.drivers} 位駕駛輪替</div></div>
        <div class="card stat"><div class="k">純開車時間</div><div class="v">≈ ${Math.round(totalH)}<small>小時</small></div><div class="d">最長一天 ${maxH} 小時（2/9 Milford）</div></div>
      </div>
      <div class="flights">
        ${TRIP.flights.map((f) => `<div class="card flight"><span class="ic">${f.ic}</span><div><b>${esc(f.label)}</b>${esc(f.time)}</div></div>`).join('')}
      </div>

      <p class="bd-jump"><button class="btn sm" data-view-go="border">🛂 簽證、轉機與海關申報須知</button></p>

      <div class="sec-title"><h2>接下來要準備</h2><span class="en">To do next</span><button class="btn sm" data-prep>看完整時程與行李</button></div>
      ${prepNext()}

      <div class="sec-title"><h2>花費統計</h2><span class="en">Budget</span></div>
      <p class="muted">${window.COST ? '<button class="btn sm" data-view-go="cost">看即時花費與記帳</button>' : '這裡是出發前的訂單。旅途中記的帳會即時更新在離線版的「花費」頁：在 LINE 群組輸入「花費」就能打開。'}</p>
      ${costHTML()}

      <div class="sec-title"><h2>重複訂房待取消</h2><span class="en">Decide &amp; cancel</span><button class="btn sm" data-jump="cancels">看全部取消期限</button></div>
      ${dupHTML()}

      <div class="sec-title"><h2>住宿時間軸</h2><span class="en">Where we sleep</span></div>
      <div class="card stay-line"><div class="stay-track">
        ${nights.map((d) => `<div class="stay-seg" data-goto="${d.id}" style="--seg:${DAY_COLORS[d.n]}" title="前往 Day ${d.n}">
          <span class="dot"></span><div class="dt">${md(d.date)}（${d.dow}）</div><div class="pl">${esc(d.stay)}</div></div>`).join('')}
        ${DAYS.filter((d) => d.stayTodo).map((d) => `<div class="stay-seg todo" data-goto="${d.id}" title="前往 Day ${d.n}"><span class="dot"></span><div class="dt">${md(d.date)}（${d.dow}）</div><div class="pl">${esc(d.stay)}</div></div>`).join('')}
      </div></div>

      <div class="sec-title"><h2>每日強度與駕駛時間</h2><span class="en">Pace of the trip</span></div>
      <div class="dash-grid">
        <div class="card chart-card">
          <h3>每日純開車時數</h3><div class="muted">顏色代表行程強度，點擊柱狀可跳到當日行程</div>
          <div class="bars">
            ${DAYS.map((d) => `<div class="bar-col int-${d.intensity}" data-goto="${d.id}" title="${md(d.date)} ${esc(d.title)}｜${d.drive}｜${d.intensity}">
              <div class="bar-val">${d.driveH ? (Math.round(d.driveH * 10) / 10) + 'h' : '–'}</div>
              <div class="bar" style="height:${Math.max(2, (d.driveH / maxH) * 150)}px"></div></div>`).join('')}
          </div>
          <div class="bar-lab">${DAYS.map((d) => `<span>${md(d.date)}<br>${d.dow}</span>`).join('')}</div>
          <div class="legend-row">${INTS.map((n) => `<span class="int-${n}"><i style="background:var(--c)"></i>${n}</span>`).join('')}</div>
        </div>
        <div class="card panel">
          <h3>重要活動與預約</h3><div class="muted">已預約 ${booked} / ${BOOKINGS.length}，點擊前往預約管理</div>
          <ul class="key-list">
            ${BOOKINGS.map((b) => { const v = bookingOf(b); return `<li data-go-book="${b.id}" style="cursor:pointer">
              <span class="kd">${md(v.date || b.date)}</span>
              <span class="kn">${esc(b.name)}<small>${esc(b.zh)} · ${esc(v.time || '')}</small></span>
              <span class="st st-${v.status}">${v.status}</span></li>`; }).join('')}
          </ul>
        </div>
      </div>

      <div class="sec-title"><h2>重要提醒</h2><span class="en">Before you go</span>
        <div class="act"><button class="btn sm" data-act="rm-all">全部展開</button></div></div>
      <div class="remind">
        ${REMINDERS.map((r, i) => `<details class="rm"><summary><span class="no">${i + 1}</span>${esc(r.title)}</summary>
          <div class="bd">${esc(r.body)}<br><a href="#days-${r.day}" data-goto="${r.day}">查看當日行程 →</a></div></details>`).join('')}
      </div>

      <div class="sec-title"><h2>旅行備註</h2><span class="en">Notes</span>
        <div class="act">
          <button class="btn sm" data-act="export">⬇ 匯出資料</button>
          <label class="btn sm" style="cursor:pointer">⬆ 匯入<input type="file" accept="application/json" id="import-file" hidden></label>
          <button class="btn sm" data-act="reset">清除所有修改</button>
        </div></div>
      <textarea class="notes-area" id="global-note" placeholder="整趟旅行的共同備註：租車公司、緊急聯絡人、保險資訊、分帳方式…">${esc(S.globalNote)}</textarea>
    `;
  }

  /* ---------------- 每日行程 ---------------- */
  let editing = null; // `${dayId}-${idx}`

  function dayCard(day) {
    const rows = schedule(day);
    const total = rows.length;
    const done = rows.filter((r) => r.done).length;
    const open = !!S.open[day.id];
    const L = Object.assign({}, S.lodging[day.id] || {});
    const color = { '輕鬆': '#8fb89b', '普通': '#5fa7bd', '偏累': '#d9a54a', '高強度': '#c2614a' }[day.intensity];
    const next = DAYS[day.n];
    return `<article class="card day ${open ? 'open' : ''}" id="day-${day.id}">
      <div class="day-head" data-toggle="${day.id}" style="--c:${color}">
        <div class="day-no"><div class="n">Day ${day.n}</div><div class="d">${md(day.date)}</div><div class="w">（${day.dow}）</div></div>
        <div class="day-title"><h3>${esc(day.title)}</h3>
          <div class="day-meta">
            <span>🛏 ${esc(day.stay)}${stayName(day) ? ` · ${esc(stayName(day))}` : ''}</span>
            <span>🛣 ${esc(day.kmText)}</span>
            <span>🚗 ${esc(day.drive)}</span>
            <span>⏱ 建議預留 ${esc(day.total)}</span>
          </div></div>
        <div class="day-right">
          <span class="badge-int int-${day.intensity}">${day.intensity}</span>
          <div><div class="prog">完成 ${done}/${total}</div><div class="prog-bar"><i style="width:${(done / total) * 100}%"></i></div></div>
          <span class="chev">▾</span>
        </div>
      </div>
      <div class="day-body">
        <div class="tl-wrap">
          <div class="goals"><b>主要目的</b><ul>${day.goals.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></div>
          <div class="tl">${rows.map((r) => tlItem(day, r)).join('')}</div>
          ${day.notes.length ? `<div class="day-notes"><b>注意事項</b><ul>${day.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
          <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">
            ${day.route.length || day.id === 'a4' ? `<button class="btn sm" data-map="${day.id}">🗺 在地圖上看這天</button>` : ''}
            ${day.border ? `<button class="btn sm" data-border="${day.border[0]}">🛂 出入境須知</button>` : ''}
            <button class="btn sm" data-go-day="${day.id}">🎒 出發提醒</button>
            ${S.ov[day.id] && Object.keys(S.ov[day.id]).length ? `<button class="btn sm" data-reset-day="${day.id}">↺ 還原當日時間</button>` : ''}
          </div>
        </div>
        <aside class="day-aside">
          <div class="aside-block">
            <h4>🛏 今日住宿</h4>
            ${lodgesOf(day.id).length > 1 ? `<div class="lg-warn">重複訂了 ${lodgesOf(day.id).length} 筆，只需留 1 筆</div>` : ''}
            ${lodgesOf(day.id).map((l, i, a) => lodgeFold(l, a.length === 1)).join('')}
            ${day.stayStop ? `<div class="lodge-form" data-lodge="${day.id}">
              <label>電話<input class="fld" data-k="phone" value="${esc(L.phone || '')}" placeholder="+64 …"></label>
              <label>住宿備註<input class="fld" data-k="memo" value="${esc(L.memo || '')}" placeholder="公開網頁，請勿填確認編號或門鎖密碼"></label>
            </div>` : day.stayTodo ? `<div class="lg-warn">新加坡住宿待訂</div><p class="muted">${esc(day.stayTodo)}</p>` : '<div class="muted">今晚在機上或機場，沒有住宿。</div>'}
          </div>
          <div class="aside-block">
            <h4>🚗 行車資訊</h4>
            <dl class="kv">
              <dt>路線</dt><dd>${esc(day.title)}</dd>
              <dt>里程</dt><dd>${esc(day.kmText)}</dd>
              <dt>純開車</dt><dd>${esc(day.drive)}</dd>
              <dt>出發</dt><dd>${esc(day.depart)}</dd>
              <dt>明日住宿</dt><dd>${next ? esc(next.stay) : '—'}</dd>
            </dl>
          </div>
          <div class="aside-block">
            <h4>✏️ 個人備註</h4>
            <textarea class="notes-area" data-daynote="${day.id}" placeholder="這天的備註：餐廳候選、要買的東西…">${esc(S.notes[day.id] || '')}</textarea>
          </div>
        </aside>
      </div>
    </article>`;
  }

  function tlItem(day, r) {
    const { it, i } = r;
    const key = `${day.id}-${i}`;
    const end = r.s != null && r.d != null ? fmt(r.s + r.d) : (r.s != null && it.kind !== 'drive' ? '之後' : '');
    const timeTop = r.s != null ? fmt(r.s) : esc(it.label || '彈性');
    const isEditing = editing === key;
    const cls = ['tl-item', it.kind, r.done ? 'done' : '', r.pri === '備案' ? 'alt' : '', it.parallel ? 'par' : ''].join(' ');
    return `<div class="${cls}" data-key="${key}">
      <label class="chk" title="標記完成"><input type="checkbox" data-done="${key}" ${r.done ? 'checked' : ''}></label>
      <div class="tl-time ${r.shifted ? '' : ''}"><span class="${r.shifted ? 'shift' : ''}" style="display:inline;font-size:14px;font-weight:700;color:${r.shifted ? 'var(--amber)' : 'inherit'}">${timeTop}</span><span>${end ? (r.d != null ? '– ' : '') + end : ''}</span></div>
      <div class="tl-main">
        <div class="tl-name"><span class="ki">${KIND_ICON[it.kind] || '•'}</span>${esc(it.name)}
          <span class="pri pri-${r.pri}">${r.pri}</span>
          ${it.fixed ? '<span class="tag-fixed" title="預約固定時段">固定</span>' : ''}
          ${it.parallel ? '<span class="tag-fixed" title="與上一項分組同時進行">分組同時</span>' : ''}</div>
        <div class="tl-meta">📍 ${esc(it.place)}${r.d != null ? ` · ${it.kind === 'drive' ? '車程' : '停留'} ${fmtDur(r.d)}` : ''}${r.durChanged ? ' <span style="color:var(--amber)">（已調整）</span>' : ''}${r.shifted && !r.durChanged ? ' <span style="color:var(--amber)">（時間已順延）</span>' : ''}</div>
        ${it.note ? `<div class="tl-note">${esc(it.note)}</div>` : ''}
        ${r.conflict ? `<div class="tl-warn">⚠ 前一項延後，會趕不上這個固定時段，請縮短前面的停留時間</div>` : ''}
        ${r.o.note ? `<div class="tl-unote">✏️ ${esc(r.o.note)}</div>` : ''}
      </div>
      <button class="edit-btn" data-edit="${key}" aria-label="編輯">${isEditing ? '收起' : '編輯'}</button>
      ${isEditing ? editorHTML(day, r) : ''}
    </div>`;
  }

  function editorHTML(day, r) {
    const key = `${day.id}-${r.i}`;
    return `<div class="editor" data-editor="${key}">
      <label>開始時間<input type="time" class="fld" data-f="start" value="${r.s != null ? fmt(r.s) : ''}"></label>
      <label>停留／車程（分鐘）<div class="dur-ctl"><button type="button" data-dur="-15">−</button><input type="number" min="0" step="5" class="fld" data-f="dur" value="${r.d ?? ''}" placeholder="—"><button type="button" data-dur="15">＋</button></div></label>
      <label>標示<select class="fld" data-f="pri">${PRIS.map((p) => `<option ${p === r.pri ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <span></span>
      <label class="full">備註<textarea class="fld" data-f="note" rows="2" placeholder="例如：已訂位、改成外帶…">${esc(r.o.note || '')}</textarea></label>
      <div class="row"><button class="btn sm" data-revert="${key}">還原此項</button><button class="btn sm primary" data-edit="${key}">完成</button></div>
    </div>`;
  }

  function renderDays(focusDay) {
    if (focusDay) { S.open[focusDay] = true; save(true); }
    const allOpen = DAYS.every((d) => S.open[d.id]);
    $('#view-days').innerHTML = `
      <div class="sec-title"><h2>每日行程</h2><span class="en">Day by day</span></div>
      <div class="days-toolbar">
        <button class="btn sm" data-act="${allOpen ? 'collapse' : 'expand'}">${allOpen ? '全部收合' : '全部展開'}</button>
        <span class="muted">點「編輯」可調整時間、停留長度、標示與備註；後續活動會自動順延</span>
      </div>
      ${DAYS.map(dayCard).join('')}`;
    if (focusDay) setTimeout(() => $(`#day-${focusDay}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  }

  function rerenderDay(id) {
    const el = $(`#day-${id}`); if (!el) return;
    const tmp = document.createElement('div'); tmp.innerHTML = dayCard(dayById(id)); el.replaceWith(tmp.firstElementChild);
  }

  function setOv(dayId, idx, patch) {
    S.ov[dayId] = S.ov[dayId] || {};
    const cur = Object.assign({}, S.ov[dayId][idx] || {}, patch);
    Object.keys(cur).forEach((k) => (cur[k] === undefined || cur[k] === null || cur[k] === '') && delete cur[k]);
    if (Object.keys(cur).length) S.ov[dayId][idx] = cur; else delete S.ov[dayId][idx];
    if (!Object.keys(S.ov[dayId]).length) delete S.ov[dayId];
    const remote = {}; Object.entries(patch).forEach(([k, v]) => { remote[k] = v === undefined || v === '' ? null : v; });
    put(`days/${dayId}`, { ov: { [idx]: remote } });
  }

  /* ---------------- 地圖 ---------------- */
  let map, group, mapDay = 'all';

  function hav(a, b) {
    const R = 6371, t = (x) => (x * Math.PI) / 180;
    const dLat = t(b.lat - a.lat), dLng = t(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(t(a.lat)) * Math.cos(t(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function fallbackRoute(day) {
    const pts = day.route.map((id) => STOPS[id]);
    const walk = !!day.walking;
    return {
      est: true, walk,
      geom: pts.map((p) => [p.lat, p.lng]),
      legs: pts.slice(1).map((p, i) => { const km = hav(pts[i], p) * (walk ? 1.2 : 1.3); return { km, min: walk ? (km / 4.5) * 60 : (km / 75) * 60 }; }),
    };
  }
  // 道路路線事先以 OSRM 路網計算好（js/routes.js）；行程改了路線但還沒重算時，改用直線估算
  function getRoute(day) { const r = (window.ROUTES || {})[day.id]; return r && r.key === day.route.join('>') ? r : fallbackRoute(day); }

  /* 底圖：地形陰影點陣圖＋向量水域與道路（js/basemap.js，離線可用），依縮放層級才解碼需要的圖層 */
  const COL = { water: '#a8cfde', main: '#e0a458', sub: '#e9cf9c', street: '#ffffff', land: '#eef0e4' };
  function decodeLine(s) {
    const out = []; let i = 0, a = 0, b = 0;
    const next = () => { let r = 0, sh = 0, c; do { c = s.charCodeAt(i++) - 63; r |= (c & 31) << sh; sh += 5; } while (c >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < s.length) { a += next(); b += next(); out.push([a / 1e5, b / 1e5]); }
    return out;
  }
  const PLACES = [
    ['Christchurch', '基督城', -43.5309, 172.6364, 5, 11], ['Dunedin', '但尼丁', -45.8741, 170.5036, 5, 11], ['Queenstown', '皇后鎮', -45.0322, 168.661, 5, 11], ['Te Anau', '蒂阿瑙', -45.4145, 167.7175, 5, 11], ['Ōamaru', '奧瑪魯', -45.1, 170.9698, 5, 11], ['Lake Tekapo', '蒂卡波', -44.0045, 170.4777, 5, 11],
    ['Invercargill', '因弗卡吉爾', -46.4118, 168.347, 6.5, 12], ['Timaru', '提馬魯', -44.393, 171.251, 6.5, 12], ['Wānaka', '瓦納卡', -44.6942, 169.1365, 7.5, 12], ['Milford Sound', '米佛峽灣', -44.6717, 167.9256, 7, 11], ['Mt Cook Village', '庫克山村', -43.7349, 170.0977, 7.5, 12],
    ['Nelson', '尼爾森', -41.2711, 173.2837, 6, 12], ['Greymouth', '格雷茅斯', -42.4499, 171.208, 6.5, 12], ['Kaikōura', '凱庫拉', -42.4006, 173.6811, 6.5, 12], ['Blenheim', '布倫亨', -41.5119, 173.9546, 7, 12],
    ['Twizel', '特威澤爾', -44.2575, 170.0994, 8, 13], ['Cromwell', '克倫威爾', -45.0371, 169.1973, 8, 13], ['Arrowtown', '箭鎮', -44.9406, 168.8351, 9.5, 13], ['Ashburton', '', -43.9025, 171.7503, 8, 13], ['Gore', '戈爾', -46.0985, 168.9447, 8, 13], ['Alexandra', '', -45.2551, 169.3922, 8, 13], ['Balclutha', '', -46.2378, 169.7399, 8, 13], ['Geraldine', '', -44.0921, 171.2426, 8.5, 13], ['Fairlie', '', -44.0976, 170.8289, 8.5, 13], ['Omarama', '', -44.4879, 169.9656, 8.5, 13], ['Glenorchy', '', -44.8497, 168.3852, 8.5, 13], ['Manapouri', '', -45.5651, 167.6134, 8.5, 13], ['Lumsden', '', -45.7381, 168.4421, 8.5, 13], ['Franz Josef', '', -43.3874, 170.1819, 8, 13], ['Haast', '', -43.8806, 169.042, 8, 13], ['Akaroa', '', -43.8043, 172.9678, 8, 13], ['Palmerston', '', -45.4843, 170.7154, 8.5, 13], ['Waimate', '', -44.7339, 171.0424, 8.5, 13],
    ['Lake Wakatipu', '', -45.12, 168.50, 8.5, 12, 'w'], ['Lake Te Anau', '', -45.22, 167.79, 8.5, 12, 'w'], ['Lake Pukaki', '', -44.07, 170.16, 8.5, 12, 'w'], ['Lake Tekapo', '', -43.89, 170.54, 9, 12, 'w'], ['Lake Wānaka', '', -44.53, 169.11, 8.5, 12, 'w'], ['Lake Hāwea', '', -44.49, 169.29, 9, 12, 'w'], ['Lake Manapouri', '', -45.51, 167.48, 9, 12, 'w'],
    ['▲ Aoraki / Mt Cook 3724 m', '', -43.595, 170.1422, 8.5, 13, 'p'], ['▲ Mt Aspiring', '', -44.3842, 168.7279, 9, 13, 'p'], ['▲ Mitre Peak', '', -44.6326, 167.8549, 10, 14, 'p'],
    ['墨爾本市中心', '', -37.8136, 144.9631, 9, 13], ['菲利普港灣', '', -37.93, 144.88, 9, 13, 'w'],
  ];
  const NZ_VIEW = [[-47.35, 166.25], [-40.45, 174.5]];
  let base = {}, labels, lodgeLayer, cityLayer, dotLayer, hotLayer, dayCity, dayLodge, dayTowns = [];
  const TOWN = { Oamaru: 'Ōamaru' };
  function buildBase() {
    const B = window.BASEMAP; if (!B) return;
    map.createPane('relief').style.zIndex = 150; map.createPane('lines').style.zIndex = 250; map.createPane('names').style.zIndex = 450;
    map.getPane('lines').style.pointerEvents = 'none'; map.getPane('names').style.pointerEvents = 'none';
    L.imageOverlay(B.img, B.bounds, { pane: 'relief', interactive: false }).addTo(map);
    L.rectangle(B.mel.land, { pane: 'lines', renderer: rndr(), stroke: false, fillColor: COL.land, fillOpacity: 1, interactive: false }).addTo(map);
  }
  let cnv; const rndr = () => (cnv = cnv || L.canvas({ pane: 'lines', padding: .2 }));
  function lineLayer(list, color, weight, casing) {
    const g = L.layerGroup(), pts = list.map(decodeLine), o = { pane: 'lines', renderer: rndr(), interactive: false, lineJoin: 'round' };
    if (casing) g.addLayer(L.polyline(pts, { ...o, color: casing, weight: weight + 1.6 }));
    g.addLayer(L.polyline(pts, { ...o, color, weight })); return g;
  }
  const waterLayer = (list) => L.polygon(list.map((p) => p.map(decodeLine)), { pane: 'lines', renderer: rndr(), interactive: false, stroke: false, fillColor: COL.water, fillOpacity: 1, smoothFactor: .5 });
  function syncBase() {
    const B = window.BASEMAP; if (!B) return;
    const z = map.getZoom(), mel = !!MEL_DAYS[mapDay], S0 = mel ? B.mel : B, k = mel ? 'mel-' : '';
    const want = [['water', z >= 8.5 && z < 12.5, () => waterLayer(S0.water)], ['waterTown', z >= 12.5, () => L.layerGroup([waterLayer(S0.water), waterLayer(S0.waterTown)])],
      ['street', z >= 12, () => lineLayer(S0.street, COL.street, 2.2, '#cfd3c6')], ['sub', z >= 8.5, () => lineLayer(S0.sub, COL.sub, 1.6, '#c9b98f')], ['main', z >= 7, () => lineLayer(S0.main, COL.main, 1.8, '#fff')]];
    const on = {}; want.forEach(([n, ok, make]) => { if (ok) { on[k + n] = 1; base[k + n] = base[k + n] || make(); } });
    const order = want.map(([n]) => k + n).filter((n) => on[n]), changed = Object.keys(base).some((n) => map.hasLayer(base[n]) !== !!on[n]);
    if (changed) { Object.keys(base).forEach((n) => map.hasLayer(base[n]) && map.removeLayer(base[n])); order.forEach((n) => base[n].addTo(map)); }
    labels.clearLayers();
    const pills = z < 10.5 ? (mapDay === 'all' ? NZ_LODGE : dayTowns).map((l) => TOWN[l.city] || l.city) : [];
    PLACES.forEach(([n, zh, a, o, z0, z1, t], i) => {
      if (z < z0 || z > z1 || (i < 6 && pills.includes(n)) || (window.innerWidth < 640 && z < z0 + .5 && i > 5)) return;
      L.marker([a, o], { pane: 'names', interactive: false, keyboard: false, icon: L.divIcon({ className: 'pl ' + (t === 'w' ? 'pl-w' : t === 'p' ? 'pl-p' : 'pl-t'), iconSize: [0, 0], html: `<span>${esc(zh || n)}${zh ? `<small>${esc(n)}</small>` : ''}</span>` }) }).addTo(labels);
    });
    [[cityLayer, z < 10.5], [lodgeLayer, z >= 10.5], [dotLayer, z >= 8.5 && z < 10.5], [hotLayer, z >= 10.5]].forEach(([l, ok]) => { if (!l) return; if (ok && mapDay === 'all') l.addTo(map); else map.removeLayer(l); });
    [[dayCity, z < 10.5], [dayLodge, z >= 10.5]].forEach(([l, ok]) => { if (!l) return; if (ok) l.addTo(map); else map.removeLayer(l); });
  }

  function icon(stop, num) {
    return L.divIcon({
      className: '', iconSize: [30, 30], iconAnchor: [4, 30], popupAnchor: [11, -28],
      html: `<div class="mk mk-${stop.type}"><span>${TYPE_ICON[stop.type]}</span></div>${num ? `<span class="mk-num">${num}</span>` : ''}`,
    });
  }
  function popup(id) {
    const s = STOPS[id];
    const days = DAYS.filter((d) => d.route.includes(id) || d.items.some((it) => it.stop === id) || (d.extraStops || []).includes(id));
    return `<div class="pop"><h4>${esc(s.name)}</h4><div class="zh">${esc(s.zh)} · ${TYPE_NAME[s.type]}</div>
      <p>${esc(s.desc)}</p>
      <p><b>停留：</b>${esc(s.stay)}</p>
      ${s.tips ? `<div class="tp">💡 ${esc(s.tips)}</div>` : ''}
      ${days.length ? `<p class="zh" style="margin-top:8px">行程：${days.map((d) => `<a href="#days-${d.id}" data-goto="${d.id}">${md(d.date)}</a>`).join('、')}</p>` : ''}</div>`;
  }
  /* 住宿：每筆訂單一個圖釘；同地址（Northwood 訂兩次）合成一個 */
  const nightText = (l) => { const ds = l.nights.map((n) => md(dayById(n).date)); return ds.length > 1 ? `${ds[0]}、${ds.slice(1).join('、')}` : ds[0]; };
  function lodgePins(list) {
    const by = {}; list.forEach((l) => (by[l.ll.join()] = by[l.ll.join()] || []).push(l));
    return Object.values(by).map((a) => {
      const dup = a.every((l) => l.dup);
      return L.marker(a[0].ll, { zIndexOffset: 500, icon: L.divIcon({ className: 'lgp' + (dup ? ' lgp-dup' : ''), iconSize: [0, 0], html: `<div><b>🛏 ${a.map(nightText).join('、')}${dup ? '？' : ''}</b><span>${esc(a[0].name.replace(/（.*$/, ''))}</span></div>` }) })
        .bindPopup(`<div class="pop">${a.map((l) => `<h4>${esc(l.name)}</h4><div class="zh">${esc(l.zh)} · 住 ${nightText(l)} ${dupTag(l)}</div>
          <p>入住 ${esc(l.in)}<br>退房 ${esc(l.out)}</p><p>${esc(l.addr)}</p>${l.no === 1 ? '<p class="zh">圖上是大概位置</p>' : ''}
          <p><a href="${esc(mapUrl(l))}" target="_blank" rel="noopener">用 Google 地圖開啟 ↗</a></p>${l.dup ? `<div class="tp">這晚重複訂房，只留 1 筆。免費取消到 ${md(l.cancel)}。</div>` : ''}`).join('<hr>')}</div>`, { maxWidth: 280 });
    });
  }
  const NZ_LODGE = LODGINGS.filter((l) => l.no !== 1);
  const CITY_DIR = { Christchurch: 'tl', Oamaru: 'right', Dunedin: 'right', 'Te Anau': 'bottom', Queenstown: 'top', 'Lake Tekapo': 'top' };
  function cityPins(list) {
    const by = {}; list.forEach((l) => (by[l.city] = by[l.city] || []).push(l));
    return Object.entries(by).map(([c, a]) => {
      const lat = a.reduce((t, l) => t + l.ll[0], 0) / a.length, lng = a.reduce((t, l) => t + l.ll[1], 0) / a.length;
      const nights = [...new Set(a.flatMap((l) => l.nights))].map((n) => md(dayById(n).date)), dup = a.filter((l) => l.dup).length;
      const run = nights.reduce((r, x) => { const last = r[r.length - 1], d = +x.split('/')[1]; if (last && d === last[1] + 1) last[1] = d; else r.push([d, d]); return r; }, []).map(([p, q]) => (p === q ? `2/${p}` : `2/${p}–${q}`)).join('、');
      return L.marker([lat, lng], { zIndexOffset: 400, title: `${a[0].zh}住宿`, icon: L.divIcon({ className: `cty cty-${CITY_DIR[c] || 'top'}`, iconSize: [0, 0], html: `<i></i><div><b>${esc(a[0].zh)}</b><span>🛏 ${run}${dup ? ` · ${dup} 選 1` : ''}</span></div>` }) })
        .on('click', () => map.fitBounds(L.latLngBounds(a.map((l) => l.ll)).pad(.25), { maxZoom: 14 }));
    });
  }

  function openMap(dayId) {
    if (dayId) mapDay = dayId;
    if (['a3', 'r16'].includes(mapDay)) mapDay = 'all';
    if (['a4', 'mel'].includes(mapDay)) mapDay = 'd0';
    if (!map) {
      if (typeof L === 'undefined') { $('#map').innerHTML = '<p style="padding:20px">地圖元件載入失敗，請確認網路連線。</p>'; return; }
      map = L.map('map', { scrollWheelZoom: true, zoomSnap: 0.5, minZoom: 5.5, maxZoom: 15, maxBoundsViscosity: .8, center: [-44.5, 170], zoom: 6.5 });
      map.attributionControl.setPrefix(false);
      map.attributionControl.addAttribution('© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · © <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> · 地形 Mapzen / LINZ');
      buildBase();
      labels = L.layerGroup().addTo(map); group = L.layerGroup().addTo(map);
      cityLayer = L.layerGroup(cityPins(NZ_LODGE)); lodgeLayer = L.layerGroup(lodgePins(NZ_LODGE));
      const seen = [...new Set(DAYS.flatMap((d) => [...d.route, ...(d.extraStops || []), ...d.items.map((i) => i.stop)]))].filter((id) => id && STOPS[id].type !== 'lodging' && STOPS[id].lat < -40);
      dotLayer = L.layerGroup(seen.map((id) => { const s = STOPS[id]; return L.circleMarker([s.lat, s.lng], { radius: 5, color: '#fff', weight: 1.5, fillColor: { sight: '#2f6f8f', food: '#c98a2b', trail: '#5d8a54', airport: '#4a565b' }[s.type], fillOpacity: 1 }).bindTooltip(esc(s.zh || s.name)).bindPopup(popup(id), { maxWidth: 280 }); }));
      hotLayer = L.layerGroup(seen.map((id) => { const s = STOPS[id]; return L.marker([s.lat, s.lng], { icon: icon(s) }).bindTooltip(esc(s.zh || s.name)).bindPopup(popup(id), { maxWidth: 280 }); }));
      $('#legend').innerHTML = Object.keys(TYPE_ICON).map((t) => `<span><span class="mk mk-${t}" style="width:18px;height:18px;border-width:1px"><span style="font-size:9px">${TYPE_ICON[t]}</span></span>${TYPE_NAME[t]}</span>`).join('');
      const sync = () => { $('#map').classList.toggle('zoom-low', map.getZoom() < (window.innerWidth < 640 ? 9 : 8)); syncBase(); };
      map.on('zoomend', sync);
      map.on('popupopen', (e) => e.popup.getElement().addEventListener('click', onGlobalClick));
    }
    renderMapChips();
    setTimeout(() => { map.invalidateSize(); drawMap(true); }, 0);
    setTimeout(() => { map.invalidateSize(); drawMap(true); }, 350);
  }

  const MAP_DAYS = DAYS.filter((d) => d.route.length);
  const MEL_DAYS = { d0: ['southern-cross', 'qvm', 'bakemono', 'little-rogue', 'slv', 'time-after-time', 'laneways', 'flinders'], d10: ['southern-cross', 'mile-end', 'good-measure', 'mel-gardens', 'shrine', 'ngv', 'emporium', 'overlay'] };
  function renderMapChips() {
    $('#map-days').innerHTML = `<button class="chip ${mapDay === 'all' ? 'on' : ''}" data-mapday="all">全程路線</button>` +
      MAP_DAYS.map((d) => `<button class="chip ${mapDay === d.id ? 'on' : ''}" data-mapday="${d.id}"><i style="background:${DAY_COLORS[d.n]}"></i>${md(d.date)}${MEL_DAYS[d.id] ? ' 墨爾本' : ''}</button>`).join('');
  }

  function drawMap(fit) {
    if (!map) return;
    group.clearLayers(); map.closePopup();
    const bounds = [], mel = !!MEL_DAYS[mapDay], put1 = (id, n) => { const s = STOPS[id]; L.marker([s.lat, s.lng], { icon: icon(s, n) }).bindTooltip(esc(s.zh || s.name)).bindPopup(popup(id), { maxWidth: 280 }).addTo(group); bounds.push([s.lat, s.lng]); };
    map.setMaxBounds(null);
    [dayCity, dayLodge].forEach((l) => l && map.removeLayer(l)); dayCity = dayLodge = null; dayTowns = [];
    $('#legend').style.display = mapDay === 'all' ? 'none' : '';
    if (mapDay === 'all') {
      MAP_DAYS.filter((d) => d.route.length > 1 && !d.walking).forEach((d) => L.polyline(getRoute(d).geom, { color: '#fff', weight: 6.5, opacity: .95, interactive: false }).addTo(group));
      MAP_DAYS.filter((d) => d.route.length > 1 && !d.walking).forEach((d) => {
        const r = getRoute(d), ln = L.polyline(r.geom, { color: '#1f5f7d', weight: 3.5 }).addTo(group);
        L.polyline(r.geom, { color: '#000', opacity: 0, weight: 18 }).bindTooltip(`${md(d.date)} ${esc(d.title)}`, { sticky: true })
          .on('mouseover', () => ln.setStyle({ color: '#b5523b', weight: 5 }).bringToFront()).on('mouseout', () => ln.setStyle({ color: '#1f5f7d', weight: 3.5 }))
          .on('click', () => { mapDay = d.id; renderMapChips(); drawMap(true); }).addTo(group);
        r.geom.forEach((g) => bounds.push(g));
      });
      renderMapInfoAll();
    } else if (mel) {
      const ids = MEL_DAYS[mapDay]; put1('mel-air'); bounds.pop();
      L.polyline(ids.map((id) => [STOPS[id].lat, STOPS[id].lng]), { color: '#1f5f7d', weight: 3, dashArray: '5 8', opacity: .75, interactive: false }).addTo(group);
      ids.forEach((id, i) => put1(id, i + 1));
      if (mapDay === 'd0') { lodgePins(LODGINGS.filter((l) => l.no === 1)).forEach((m) => m.addTo(group)); bounds.push(LODGINGS[0].ll); }
      renderMapInfoMel(dayById(mapDay), ids);
    } else {
      const d = dayById(mapDay);
      const r = getRoute(d);
      if (d.route.length > 1) {
        L.polyline(r.geom, { color: '#fff', weight: 8, opacity: .9 }).addTo(group);
        L.polyline(r.geom, { color: DAY_COLORS[d.n], weight: 5, dashArray: r.est ? '6 8' : null }).addTo(group);
      }
      const order = [];
      d.route.forEach((id) => { if (!order.includes(id)) order.push(id); });
      const others = [...new Set([...(d.extraStops || []), ...d.items.map((it) => it.stop)])].filter((id) => id && !order.includes(id) && STOPS[id].lat < -40 && STOPS[id].type !== 'lodging');
      order.forEach((id, i) => { if (STOPS[id].type === 'lodging') bounds.push([STOPS[id].lat, STOPS[id].lng]); else put1(id, i + 1); });
      others.forEach((id) => put1(id));
      // 當天要用到的住宿：今晚的，加上早上退房的
      const prev = DAYS[d.n - 2];
dayTowns = NZ_LODGE.filter((l) => l.nights.includes(d.id) || (prev && l.nights.includes(prev.id) && order.includes(prev.stayStop)));
      dayCity = L.layerGroup(cityPins(dayTowns)); dayLodge = L.layerGroup(lodgePins(dayTowns)); dayTowns.forEach((l) => bounds.push(l.ll));
      // 路段距離標籤：放在道路路線上該段的中點
      const idxs = []; let from = 0;
      d.route.forEach((id) => {
        const s = STOPS[id]; let best = from, bd = Infinity;
        for (let k = from; k < r.geom.length; k++) { const g = r.geom[k]; const dd = (g[0] - s.lat) ** 2 + (g[1] - s.lng) ** 2; if (dd < bd) { bd = dd; best = k; } }
        idxs.push(best); from = best;
      });
      d.route.slice(1).forEach((id, i) => {
        const a = STOPS[d.route[i]], b = STOPS[id], leg = r.legs[i];
        if (!leg || leg.km < 15) return;
        const mid = r.est ? null : r.geom[Math.round((idxs[i] + idxs[i + 1]) / 2)];
        L.marker(mid || [(a.lat + b.lat) / 2, (a.lng + b.lng) / 2], { icon: L.divIcon({ className: '', iconSize: [0, 0], html: '' }), interactive: false })
          .bindTooltip(`${Math.round(leg.km)} km · ${fmtDur(Math.round(leg.min / 5) * 5)}`, { permanent: true, direction: 'center', className: 'leg-tip' }).addTo(group);
      });
      renderMapInfoDay(d, r);
    }
    if (fit && bounds.length) { const sm = window.innerWidth < 640; map.fitBounds(bounds, { paddingTopLeft: sm ? [34, 50] : [60, 60], paddingBottomRight: sm ? [34, 34] : [60, 60], maxZoom: 14, animate: false }); }
    map.setMaxBounds(mel ? (window.BASEMAP || {}).mel?.land : NZ_VIEW);
    syncBase();
  }

  function renderMapInfoAll() {
    const totalKm = DAYS.reduce((a, d) => a + d.km, 0);
    $('#map-info').innerHTML = `<div class="mi-info">
      <h3>全程南島自駕路線</h3>
      <div class="muted">Christchurch → 東海岸 → Fiordland → Queenstown → Mackenzie 盆地 → Christchurch</div>
      <div class="route-sum"><span>總里程 <b>≈ ${totalKm.toLocaleString()}</b> km</span><span>南島住宿 <b>10</b> 晚</span></div>
      <div class="src-note" style="margin-top:8px">點住宿標籤可放大看每一間；放大地圖才會出現景點。點路線或日期看單日。</div>
      <ul class="legs" style="margin-top:12px">
        ${MAP_DAYS.map((d) => `<li><div class="stopn" data-mapday="${d.id}"><span class="pin" style="width:14px;height:14px;border-radius:50%;background:${DAY_COLORS[d.n]};top:11px"></span>
          <div><b>Day ${d.n}｜${md(d.date)}</b> ${esc(d.title)}<div class="muted">${esc(d.kmText)} · ${esc(d.drive)}</div></div></div></li>`).join('')}
      </ul>
      <div class="src-note">路線用 OSRM 路網事先計算。地圖資料已存在網頁裡，沒有網路也能看。</div>
    </div>`;
  }
  function renderMapInfoMel(d, ids) {
    const at = (id) => { const it = d.items.find((x) => x.stop === id); return it && it.s ? `${it.s}${it.e ? '–' + it.e : ''} · ` : ''; };
    $('#map-info').innerHTML = `<div class="mi-info"><div class="muted">Day ${d.n}｜${md(d.date)}（${d.dow}）</div><h3>${d.id === 'd0' ? '去程墨爾本：市場與巷弄咖啡' : '回程墨爾本：貝果、咖啡、花園與美術館'}</h3>
      <div class="muted">${d.id === 'd0' ? '18:20 從 T2 飛基督城，最晚 15:10 搭 SkyBus' : '08:00 到 T2，19:25 飛新加坡，最晚 16:25 搭 SkyBus'}</div>
      <ul class="legs">${ids.map((id, i) => { const s = STOPS[id]; return `<li><div class="stopn" data-stop="${id}"><span class="pin"><span class="mk mk-${s.type}" style="width:20px;height:20px;border-width:1px"><span style="font-size:10px">${TYPE_ICON[s.type]}</span></span></span><div><b>${i + 1}. ${esc(s.zh)}</b><div class="muted">${at(id)}${esc(s.name)}</div></div></div></li>`; }).join('')}</ul>
      <div class="src-note">虛線只是前後順序，不是實際走的路。</div>
      <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-goto="${d.id}">📋 查看當日時間表</button><button class="btn sm" data-view-go="border">🛂 出入境須知</button></div></div>`;
  }

  function renderMapInfoDay(d, r) {
    const sumKm = r.legs.reduce((a, l) => a + l.km, 0), sumMin = r.legs.reduce((a, l) => a + l.min, 0);
    $('#map-info').innerHTML = `<div class="mi-info">
      <div class="muted">Day ${d.n}｜${md(d.date)}（${d.dow}）</div>
      <h3>${esc(d.title)}</h3>
      <div style="margin-top:6px"><span class="badge-int int-${d.intensity}">${d.intensity}</span></div>
      <div class="route-sum">
        <span>行程估算 <b>${esc(d.kmText)}</b></span><span>純開車 <b>${esc(d.drive)}</b></span>
      </div>
      <ul class="legs">
        ${d.route.map((id, i) => { const s = STOPS[id]; const leg = i > 0 ? r.legs[i - 1] : null;
          return `${leg ? `<li><div class="leg">${r.walk ? '🚶' : '🚗'} ${leg.km < 1 ? Math.round(leg.km * 1000) + ' m' : Math.round(leg.km) + ' km'} · 約 ${fmtDur(Math.max(1, Math.round(leg.min / 5) * 5))}</div></li>` : ''}
          <li><div class="stopn" data-stop="${id}"><span class="pin"><span class="mk mk-${s.type}" style="width:20px;height:20px;border-width:1px"><span style="font-size:10px">${TYPE_ICON[s.type]}</span></span></span>
            <div><b>${i + 1}. ${esc(s.name)}</b><div class="muted">${esc(s.zh)} · 停留 ${esc(s.stay)}</div></div></div></li>`; }).join('')}
      </ul>
      ${d.route.length > 1 ? `<div class="src-note">地圖路段合計約 ${Math.round(sumKm)} km、${fmtDur(Math.round(sumMin / 5) * 5)}（${r.est ? '直線距離換算' : 'OSRM 路網'}估算，不含停留，實際車速通常較慢）。</div>` : ''}
      <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-goto="${d.id}">📋 查看當日時間表</button><button class="btn sm" data-mapday="all">← 全程路線</button></div>
    </div>`;
  }

  /* ---------------- 出入境 ---------------- */
  const ext = (t, u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)} ↗</a>`;
  const borderBody = (b) => `<p class="bd-when">${esc(b.when)}</p><p class="bd-need">${esc(b.need)}</p><ul>${b.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul><div class="bd-links">${b.links.map(([t, u]) => ext(t, u)).join('')}</div>`;
  function renderBorder() {
    const fl = TRANSPORT.filter((t) => t.id !== 'tr-car');
    $('#view-border').innerHTML = `
      <div class="sec-title"><h2>航班</h2><span class="en">Flights</span></div>
      <div class="bd-grid">${fl.map((t) => `<div class="card bd"><h3>${esc(t.name)}</h3><ol class="bd-fl">${t.legs.map(([a, b, c]) => `<li><b>${esc(a)}</b><span>${esc(b)}</span><small>${esc(c)}</small></li>`).join('')}</ol><p class="muted">托運：${esc(t.bag)}</p></div>`).join('')}</div>
      <p class="muted">時間都是當地時間。信箱裡只有 5 位旅客的機票，第 6 位請自行確認；沒有找到航班異動通知，出發前 3 天再看一次航空公司網站。</p>
      <div class="sec-title"><h2>要辦的證件與申報</h2><span class="en">Permits</span></div>
      <div class="card bd-per">${PERMITS.map((p) => `<div class="${p.track ? 'must' : ''}"><div><b>${esc(p.name)}</b><small>${esc(p.who)}</small><em>${esc(p.when)}</em></div><p>${esc(p.body)}${p.ready ? `<br><b>先準備：</b>${esc(p.ready)}` : ''}</p>${ext('官方網站', p.url)}</div>`).join('')}</div>
      <div class="sec-title"><h2>每一站要注意什麼</h2><span class="en">At the border</span></div>
      <div class="bd-grid">${BORDER.map((b) => `<article class="card bd" id="bd-${b.id}"><h3>${b.flag} ${esc(b.title)}</h3>${borderBody(b)}</article>`).join('')}</div>
      <p class="muted">2026/12/16 依各國官方網頁整理，規定會變，出發前一週再點連結確認。LINE 會在每一站的前一晚自動提醒。</p>`;
  }

  /* ---------------- 預約管理 ---------------- */
  function renderBook() {
    const counts = STATUSES.map((st) => [st, BOOKINGS.filter((b) => bookingOf(b).status === st).length]);
    const single = sumTwd(LODGINGS.filter((l) => !l.dup));
    const keep = (i) => Object.keys(DUP_GROUPS).reduce((s, g) => { const v = dupList(g).map((l) => l.twd); return s + (i ? Math.max(...v) : Math.min(...v)); }, single);
    $('#view-book').innerHTML = `
      <div class="sec-title"><h2>預約管理</h2><span class="en">Bookings</span><div class="act"><button class="btn sm" data-jump="trans">機票與租車</button> <button class="btn sm" data-jump="cancels">取消期限</button> <button class="btn sm" data-stays>住宿訂房</button></div></div>
      <div class="bk-sum">${counts.map(([st, n]) => `<span class="st st-${st}">${st} ${n}</span>`).join('')}</div>
      <div class="bk-grid">${BOOKINGS.map(bkCard).join('')}</div>
      <p class="muted">已預約的內容來自 email 確認信，2026/12/15 讀取。</p>
      <div class="sec-title" id="trans"><h2>機票與租車</h2><span class="en">Flights &amp; car</span></div>
      <div class="lg-grid">${TRANSPORT.map(transCard).join('')}</div>
      <div class="sec-title" id="cancels"><h2>取消期限總表</h2><span class="en">Cancel by</span></div>
      ${cancelTable()}
      <div class="sec-title" id="stays"><h2>住宿訂房</h2><span class="en">Stays</span></div>
      <div class="lg-sum"><div><b>${LODGINGS.length} 筆</b><span>含重複訂房</span></div><div><b>${twd(sumTwd(LODGINGS))}</b><span>目前合計，含重複</span></div><div><b>${twd(keep(0))} – ${keep(1).toLocaleString('en-US')}</b><span>重複各留 1 筆後</span></div></div>
      ${dupHTML()}
      <div class="lg-grid">${LODGINGS.map(lodgeCard).join('')}${DAYS.filter((d) => d.stayTodo).map((d) => `<article class="card lg is-dup"><header><div><h3>新加坡過夜住宿</h3><div class="zh">${md(d.date)} 晚上 · 6 人</div></div><span class="lg-dup">待訂</span></header><p class="lg-tip">${esc(d.stayTodo)}</p></article>`).join('')}</div>
      <p class="muted">來源：Booking.com 訂單，2026/12/15 讀取，全部 6 人。台幣以 12/15 匯率估算（1 NZD ≈ 17.72、1 AUD ≈ 21.36）。免費取消期限為當地時間。確認編號與門鎖密碼不放在網頁上。</p>`;
  }
  function bkCard(b) {
    const v = bookingOf(b);
    const d = dayById(b.day);
    return `<div class="card bk s-${v.status}" data-bk="${b.id}">
      <div class="bk-h"><div><h3>${esc(b.name)}</h3><div class="zh">${esc(b.zh)} · Day ${d.n} ${md(d.date)}</div></div>
        <select class="fld" data-f="status">${STATUSES.map((s) => `<option ${s === v.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      ${b.cancel ? `<dl class="lg-facts bk-cx">
        <dt>取消期限</dt><dd><b>${md(b.cancel)} ${b.cancelAt} 前</b> ${cancelTag(b)}<small>${esc(b.cancelNote)}</small></dd>
        <dt>金額</dt><dd>${b.amt ? `${nzd(b.amt)}<small>約 ${nzdTwd(b.amt)} · 已付清</small>` : '信中未列，見 Trip.com 收據'}</dd></dl>` : ''}
      <div class="bk-f">
        <label>預約日期<input class="fld" type="date" data-f="date" value="${esc(v.date)}"></label>
        <label>預約時間<input class="fld" data-f="time" value="${esc(v.time)}" placeholder="10:30"></label>
        <label>人數<input class="fld" type="number" min="0" data-f="people" value="${esc(v.people)}" placeholder="6"></label>
        <label class="w3">訂單編號<input class="fld" data-f="order" value="${esc(v.order)}" placeholder="網頁是公開的，請勿填完整編號"></label>
        <label class="w3">官方網站<div class="bk-link"><input class="fld" data-f="url" value="${esc(v.url)}"><a class="btn sm" href="${esc(v.url)}" target="_blank" rel="noopener">開啟 ↗</a></div></label>
        <label class="w3">備註<textarea class="fld" data-f="note">${esc(v.note)}</textarea></label>
      </div></div>`;
  }

  /* ---------------- 出發提醒 ---------------- */
  function defaultGoDay() {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });
    return (DAYS.find((d) => d.date === today) || DAYS[0]).id;
  }
  function renderGo() {
    const id = S.goDay || defaultGoDay();
    const d = dayById(id), next = DAYS[d.n];
    const packState = S.pack[id] || {};
    const custom = S.customPack[id] || [];
    const items = [...d.pack.map((t, i) => ({ t, k: `p${i}` })), ...custom.map((t, i) => ({ t, k: `c${i}`, custom: i }))];
    const bks = BOOKINGS.filter((b) => b.day === id);
    $('#view-go').innerHTML = `
      <div class="sec-title"><h2>出發提醒</h2><span class="en">Daily briefing</span></div>
      <div class="chips">${DAYS.map((x) => `<button class="chip ${x.id === id ? 'on' : ''}" data-goday="${x.id}">${md(x.date)}（${x.dow}）</button>`).join('')}</div>
      <div class="go-head">
        <div class="card"><div class="k">今日出發時間</div><div class="v">${esc(d.depart)}</div><div class="muted">${esc(d.title)}</div></div>
        <div class="card"><div class="k">今日住宿</div><div class="v">${esc(d.stay)}</div><div class="muted">${esc(stayName(d) || d.stayTodo || '無住宿')}</div></div>
        <div class="card"><div class="k">明日住宿</div><div class="v">${next ? esc(next.stay) : '—'}</div><div class="muted">${next ? esc(stayName(next) || next.title) : '返台'}</div></div>
      </div>
      <div class="go-grid">
        <div class="card"><h3>🎒 今日需帶物品</h3>
          <ul class="pack">${items.map((p) => `<li class="${packState[p.k] ? 'on' : ''}"><label><input type="checkbox" data-pack="${id}:${p.k}" ${packState[p.k] ? 'checked' : ''}><span>${esc(p.t)}</span>${p.custom != null ? `<button class="rm-x" data-rmpack="${id}:${p.custom}" title="刪除">✕</button>` : ''}</label></li>`).join('')}</ul>
          <form class="custom-pack" data-addpack="${id}"><input class="fld" placeholder="新增物品…" name="t"><button class="btn sm">新增</button></form>
        </div>
        <div class="card"><h3>🚗 今日駕駛提醒</h3>
          <ul class="tips">${d.driveTips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
          <div style="margin-top:10px" class="muted">行駛 ${esc(d.kmText)} · 純開車 ${esc(d.drive)} · <span class="badge-int int-${d.intensity}">${d.intensity}</span></div>
        </div>
        <div class="card"><h3>🌦 天候備案</h3><div class="weather">${esc(d.weather)}</div>
          ${bks.length ? `<h3 style="margin-top:16px">🎟 今日預約</h3><ul class="tips">${bks.map((b) => { const v = bookingOf(b); return `<li>${esc(v.time)} ${esc(b.name)} <span class="st st-${v.status}">${v.status}</span>${v.order ? ` · #${esc(v.order)}` : ''}</li>`; }).join('')}</ul>` : ''}
          <div style="margin-top:14px"><button class="btn sm" data-goto="${id}">📋 當日時間表</button> ${d.route.length || id === 'a4' ? `<button class="btn sm" data-map="${id}">🗺 地圖</button>` : ''} ${d.border ? `<button class="btn sm" data-border="${d.border[0]}">🛂 出入境須知</button>` : ''}</div>
        </div>
      </div>
      <div class="sec-title" id="prep"><h2>行前準備時程</h2><span class="en">Before departure</span></div>
      <div class="card prep"><ul class="pack">${PREP.map(prepItem).join('')}</ul></div>
      <div class="sec-title"><h2>行李清單</h2><span class="en">Packing list</span></div>
      <p class="muted">南島 2 月是夏天，但早晚、山區和海上會冷，一天內溫差大，用洋蔥式穿法。</p>
      <div class="go-grid">${PACKING.map((g, gi) => `<div class="card"><h3>${esc(g.cat)}</h3>${g.cat === '不要帶' ? `<ul class="tips">${g.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : `<ul class="pack">${g.items.map((t, i) => prepBox(`pk-${gi}-${i}`, esc(t))).join('')}</ul>`}</div>`).join('')}</div>`;
  }

  /* ---------------- 事件 ---------------- */
  function onGlobalClick(e) {
    const t = e.target;
    const goto = t.closest('[data-goto]');
    if (goto) { e.preventDefault(); show('days', { day: goto.dataset.goto }); return; }
    const mp = t.closest('[data-map]');
    if (mp) { show('map', { day: mp.dataset.map }); return; }
    const vg = t.closest('[data-view-go]');
    if (vg) { show(vg.dataset.viewGo); return; }
    const bo = t.closest('[data-border]');
    if (bo) { show('border'); setTimeout(() => document.getElementById('bd-' + bo.dataset.border)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); return; }
    const gd = t.closest('[data-go-day]');
    if (gd) { S.goDay = gd.dataset.goDay; save(true); show('go'); return; }
    if (t.closest('[data-stays]')) { show('book'); setTimeout(() => $('#stays')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); return; }
    if (t.closest('[data-prep]')) { show('go'); setTimeout(() => document.getElementById('prep')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); return; }
    const jp = t.closest('[data-jump]');
    if (jp) { show('book'); setTimeout(() => document.getElementById(jp.dataset.jump)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); return; }
    const gb = t.closest('[data-go-book]');
    if (gb) { show('book'); setTimeout(() => $(`[data-bk="${gb.dataset.goBook}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 30); return; }
    const md_ = t.closest('[data-mapday]');
    if (md_) { mapDay = md_.dataset.mapday; renderMapChips(); drawMap(true); history.replaceState(null, '', mapDay === 'all' ? '#map' : `#map-${mapDay}`); return; }
    const st = t.closest('[data-stop]');
    if (st && map) {
      const s = STOPS[st.dataset.stop]; map.setView([s.lat, s.lng], 13);
      group.eachLayer((l) => { if (l.getLatLng && l.getPopup && l.getPopup() && l.getLatLng().lat === s.lat && l.getLatLng().lng === s.lng) l.openPopup(); });
      if (window.innerWidth < 980) $('#map').scrollIntoView({ behavior: 'smooth' });
      return;
    }
    const tg = t.closest('[data-toggle]');
    if (tg) { const id = tg.dataset.toggle; S.open[id] = !S.open[id]; save(true); rerenderDay(id); return; }
    const ed = t.closest('[data-edit]');
    if (ed) { const k = ed.dataset.edit; const prev = editing; editing = editing === k ? null : k;
      const ids = new Set([k.split('-')[0], prev && prev.split('-')[0]].filter(Boolean)); ids.forEach(rerenderDay); return; }
    const dur = t.closest('[data-dur]');
    if (dur) { const box = dur.closest('[data-editor]'); const [dId, idx] = box.dataset.editor.split('-'); const r = schedule(dayById(dId))[+idx];
      setOv(dId, +idx, { dur: Math.max(0, (r.d || 0) + +dur.dataset.dur) }); rerenderDay(dId); return; }
    const rv = t.closest('[data-revert]');
    if (rv) { const [dId, idx] = rv.dataset.revert.split('-'); setOv(dId, +idx, { start: null, dur: null, pri: null, note: null }); rerenderDay(dId); return; }
    const rd = t.closest('[data-reset-day]');
    if (rd) { armed(rd, '再按一次確認還原', () => { const id = rd.dataset.resetDay; delete S.ov[id]; editing = null; put(`days/${id}`, null, { replace: true }); rerenderDay(id); }); return; }
    const gday = t.closest('[data-goday]');
    if (gday) { S.goDay = gday.dataset.goday; save(true); renderGo(); return; }
    const rp = t.closest('[data-rmpack]');
    if (rp) { e.preventDefault(); const [dId, i] = rp.dataset.rmpack.split(':'); S.customPack[dId].splice(+i, 1); const pk = S.pack[dId] || {}; const np = {}; Object.keys(pk).forEach((k) => { if (k[0] !== 'c') np[k] = true; else if (+k.slice(1) < +i) np[k] = true; else if (+k.slice(1) > +i) np[`c${+k.slice(1) - 1}`] = true; }); S.pack[dId] = np; put(`days/${dId}`, null, { replace: true }); renderGo(); return; }
    const act = t.closest('[data-act]');
    if (act) {
      const a = act.dataset.act;
      if (a === 'expand' || a === 'collapse') { DAYS.forEach((d) => (S.open[d.id] = a === 'expand')); save(true); renderDays(); }
      if (a === 'rm-all') { const all = $$('details.rm'); const anyClosed = all.some((d) => !d.open); all.forEach((d) => (d.open = anyClosed)); act.textContent = anyClosed ? '全部收合' : '全部展開'; }
      if (a === 'export') exportData();
      if (a === 'reset') armed(act, '確定清除全部？再按一次', () => { const keep = { open: S.open, goDay: S.goDay }; S = Object.assign(blank(), keep); save(); pushAll(); renderDash(); toast('已清除'); });
    }
  }
  document.addEventListener('click', onGlobalClick);

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.done) { const k = t.dataset.done; if (t.checked) S.done[k] = true; else delete S.done[k]; const [dd, ii] = k.split('-'); put(`days/${dd}`, { done: { [ii]: t.checked } }, { delay: 1 }); rerenderDay(k.split('-')[0]); toast(t.checked ? '已完成 ✓' : '已取消勾選'); return; }
    if (t.dataset.pack) { const [dId, k] = t.dataset.pack.split(':'); S.pack[dId] = S.pack[dId] || {}; if (t.checked) S.pack[dId][k] = true; else delete S.pack[dId][k]; put(`days/${dId}`, { pack: { [k]: t.checked } }, { delay: 1 }); t.closest('li').classList.toggle('on', t.checked); return; }
    const box = t.closest('[data-editor]');
    if (box && t.dataset.f) {
      const [dId, idx] = box.dataset.editor.split('-'); const day = dayById(dId); const r = schedule(day)[+idx];
      if (t.dataset.f === 'start') { if (!t.value) setOv(dId, +idx, { start: null }); else { let m = toMin(t.value); const ref = r.s0 ?? r.s; if (ref != null) { while (m < ref - 720) m += 1440; while (m > ref + 720) m -= 1440; } setOv(dId, +idx, { start: m === r.s0 ? null : m }); } }
      if (t.dataset.f === 'dur') { const v = t.value === '' ? null : Math.max(0, Math.round(+t.value)); setOv(dId, +idx, { dur: v === r.d0 ? null : v }); }
      if (t.dataset.f === 'pri') setOv(dId, +idx, { pri: t.value === day.items[+idx].pri ? null : t.value });
      if (t.dataset.f === 'note') setOv(dId, +idx, { note: t.value.trim() || null });
      rerenderDay(dId); return;
    }
    const bk = t.closest('[data-bk]');
    if (bk && t.dataset.f) {
      const id = bk.dataset.bk; S.bookings[id] = Object.assign(bookingOf(BOOKINGS.find((b) => b.id === id)), S.bookings[id] || {}, { [t.dataset.f]: t.value }); put(`bookings/${id}`, { [t.dataset.f]: t.value });
      if (t.dataset.f === 'status') renderBook();
      return;
    }
    if (t.id === 'import-file' && t.files[0]) importData(t.files[0]);
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'global-note') { S.globalNote = t.value; put('meta/global', { note: t.value }, { delay: 700 }); }
    if (t.dataset.daynote) { S.notes[t.dataset.daynote] = t.value; put(`days/${t.dataset.daynote}`, { note: t.value }, { delay: 700 }); }
    const lf = t.closest('[data-lodge]');
    if (lf && t.dataset.k) { const id = lf.dataset.lodge; S.lodging[id] = Object.assign(S.lodging[id] || {}, { [t.dataset.k]: t.value }); put(`days/${id}`, { lodging: { [t.dataset.k]: t.value } }, { delay: 700 }); }
  });

  document.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-addpack]'); if (!f) return;
    e.preventDefault(); const v = f.t.value.trim(); if (!v) return;
    const id = f.dataset.addpack; (S.customPack[id] = S.customPack[id] || []).push(v); put(`days/${id}`, { customPack: S.customPack[id] }); renderGo();
  });

  /* ---------------- 匯出／匯入 ---------------- */
  async function exportData() {
    const json = JSON.stringify({ app: 'nztrip', version: 1, exported: new Date().toISOString(), state: S }, null, 2);
    const filename = `nztrip-backup-${new Date().toISOString().slice(0, 10)}.json`;
    let dl = null;
    try { dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null; } catch (e) { dl = null; }
    if (dl) {
      try { await dl.save({ filename, data: json }); toast('已匯出備份'); }
      catch (e) { if (!e || e.code !== 'declined') toast('匯出失敗，請稍後再試'); }
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  // 需要確認的按鈕：第一次按變成「再按一次」，4 秒內再按才執行
  function armed(btn, msg, fn) {
    if (btn.dataset.armed) { delete btn.dataset.armed; clearTimeout(btn._t); btn.textContent = btn._orig; fn(); return; }
    btn._orig = btn.textContent; btn.dataset.armed = '1'; btn.textContent = msg;
    btn._t = setTimeout(() => { delete btn.dataset.armed; btn.textContent = btn._orig; }, 4000);
  }
  function importData(file) {
    const fr = new FileReader();
    fr.onload = () => {
      try { const j = JSON.parse(fr.result); if (!j.state) throw new Error('格式不符'); const keep = { open: S.open, goDay: S.goDay }; S = Object.assign(blank(), j.state, keep); save(true); pushAll(); renderDash(); toast('匯入完成'); }
      catch (err) { toast('匯入失敗：檔案格式不正確'); }
    };
    fr.readAsText(file);
  }

  /* ---------------- 啟動 ---------------- */
  (function countdown() {
    const nowNZ = new Date(new Date().toLocaleString('en-US', { timeZone: 'Pacific/Auckland' }));
    const start = new Date('2027-02-04T04:20:00'), end = new Date('2027-02-16T21:20:00');
    const days = Math.round((Date.parse('2027-02-03') - Date.parse(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }))) / 864e5);
    const el = $('#countdown');
    if (nowNZ < start) el.textContent = `距離 2/3 出發還有 ${days} 天`;
    else if (nowNZ < end) { const cur = DAYS.find((d) => d.date === nowNZ.toLocaleDateString('en-CA')); el.textContent = cur ? `旅途中 · 今天是 Day ${cur.n}：${cur.title}` : '旅途中'; }
    else el.textContent = '旅程已完成，歡迎回家 🏡';
  })();

  /* ---------------- 問答 ---------------- */
  /* 問答庫與文字比對和 LINE 共用；離線版另外載入 BGE（window.SEM），沒有時只用文字比對 */
  let askSeq = 0;
  const askToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });
  const linkify = (s) => esc(s).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u.length > 46 ? u.slice(0, 44) + '…' : u}</a>`).replace(/\n/g, '<br>');
  const askItem = (id) => QA.find((x) => x.id === id);
  function askAnswer(it, date) {
    if (/^flight/.test(it.id) && date) it = askItem(date <= '2027-02-05' ? 'flight-go' : date >= '2027-02-15' ? 'flight-back' : it.id);
    const day = DAYS.find((d) => d.date === date);
    const goto = (v, t) => `<p><button class="btn sm" data-goto="${v}">${t}</button></p>`;
    if (['day', 'stay', 'weather'].includes(it.act)) {
      if (!day) return { title: it.q, html: `<p>${date ? '這天不在行程（2/3–2/16）內。' : '是哪一天？'}</p><div class="chips">${DAYS.map((d) => `<button class="chip" data-askday="${it.id}|${d.date}">${md(d.date)} ${esc(d.dow)}</button>`).join('')}</div>` };
      const t = `${md(day.date)}（${day.dow}）${day.title}`;
      if (it.act === 'weather') return { title: `${t}｜天候備案`, html: `<p>${esc(day.weather)}</p><p class="muted">這裡查不到即時天氣，請看 <a href="https://www.metservice.com/" target="_blank" rel="noopener">MetService</a>。</p>` };
      if (it.act === 'stay') { const a = lodgesOf(day.id); return { title: `${t}｜住宿`, html: a.length ? (a.length > 1 ? `<p>這晚重複訂了 ${a.length} 間，還沒決定：</p>` : '') + a.map((l) => lodgeFold(l, a.length === 1)).join('') : `<p>${day.stayTodo ? `<b>${esc(day.stay)}</b><br>${esc(day.stayTodo)}` : '這天沒有住宿。'}</p>` }; }
      return { title: t, html: `<p><b>出發：${esc(day.depart)}</b></p><ul>${day.items.filter((i) => i.fixed || i.pri === '必去').map((i) => `<li>${i.fixed ? '❗' : ''}<b>${esc(i.s || '')}</b> ${esc(i.name)}${i.note ? `<small>${esc(i.note)}</small>` : ''}</li>`).join('')}</ul>${goto('days|' + day.id, '看完整時間表')}` };
    }
    if (it.act === 'overview') return { title: it.q, html: `<ul>${DAYS.map((d) => `<li><b>${md(d.date)}（${d.dow}）</b> ${esc(d.title)}</li>`).join('')}</ul>` };
    if (it.act === 'border') { const b = BORDER.find((x) => x.id === qaBorderKey_(it.key, date)); return { title: b.title, html: borderBody(b) }; }
    if (it.act === 'spend') return { title: it.q, html: `${window.COST ? `<p>訂單和旅途中記的帳都在「花費」頁。</p>${goto('cost', '看即時花費')}` : `<p>訂單花費統計在「總覽」。旅途中記的帳，請在 LINE 群組輸入「花費」。</p>${goto('dash', '看花費統計')}`}` };
    if (it.act === 'settle') return { title: it.q, html: window.COST ? `<p>誰該給誰，在「花費」頁會自動算好。</p>${goto('cost', '看結算')}` : '<p>分帳記在 LINE 小幫手，請在群組輸入「結算」。</p>' };
    if (it.act === 'packing') return { title: it.q, html: PACKING.map((g) => `<p><b>${esc(g.cat)}</b><br>${g.items.map(esc).join('、')}</p>`).join('') };
    if (it.act === 'prep') return { title: it.q, html: `<ul>${PREP.filter((p) => p.date >= askToday()).map((p) => `<li><b>${md(p.date)}</b> ${esc(p.title)}<small>${esc(p.body)}</small></li>`).join('') || '<li>都過了建議日期</li>'}</ul>` };
    if (it.act === 'cancel') return { title: it.q, html: `<ul>${LODGINGS.filter((l) => daysLeft(l) >= 0).sort((a, b) => a.cancel.localeCompare(b.cancel)).map((l) => `<li><b>${md(l.cancel)}</b> ${esc(l.name)} ${cancelTag(l)}</li>`).join('')}</ul>${goto('book', '看全部訂單')}` };
    return { title: it.q, html: `<p>${linkify(it.a)}</p>` };
  }
  function askShow(it, date, others, guess) {
    const r = askAnswer(it, date);
    $('#ask-out').innerHTML = `<article class="card ask-card">${guess ? '<p class="muted">我猜你在問：</p>' : ''}<h3>${esc(r.title)}</h3>${r.html}</article>${others && others.length ? `<p class="muted ask-more">不是這題嗎？</p><div class="chips">${others.map((x) => `<button class="chip" data-ask="${x.id}">${esc(x.q)}</button>`).join('')}</div>` : ''}`;
  }
  async function askRun(q) {
    q = q.trim(); if (!q) return;
    const seq = ++askSeq;
    let sem = null;
    if (window.SEM) { try { sem = await window.SEM.score(q); } catch (e) { sem = null; } }
    if (seq !== askSeq) return;
    const p = qaPick_(q, askToday(), DAYS, sem), lo = sem ? 0.62 : 0.28, hi = sem ? 0.72 : 0.45;
    if (p.s < lo && !p.date) {
      $('#ask-out').innerHTML = `<article class="card ask-card"><h3>這題我還不會答</h3><p>你是不是想問：</p><div class="chips">${p.list.map((x) => `<button class="chip" data-ask="${x.id}">${esc(x.q)}</button>`).join('')}</div></article>`;
      return;
    }
    const it = p.s < lo ? askItem('day') : p.it;
    askShow(it, p.date, p.list.filter((x) => x.id !== it.id).slice(0, 3), p.s < hi || p.gap < 0.03);
  }
  function renderAsk() {
    if ($('#ask-q')) return;
    const cats = [...new Set(QA.map((x) => x.cat))];
    $('#view-ask').innerHTML = `
      <div class="sec-title"><h2>問行程</h2></div>
      <form class="card ask-form" id="ask-form"><label for="ask-q">用平常說話的方式問就好</label>
        <div><input id="ask-q" type="search" enterkeyhint="search" autocomplete="off" placeholder="例如：2/9 幾點出門？"><button class="btn primary">問</button></div>
        <p class="muted" id="ask-status">${esc(window.SEM_STATUS || '答案來自事先整理的問答與行程資料')}</p></form>
      <div id="ask-out" aria-live="polite"></div>
      <div class="ask-all"><h3>全部問題</h3>${cats.map((c) => `<details><summary>${esc(c)}</summary><div class="chips">${QA.filter((x) => x.cat === c).map((x) => `<button class="chip" data-ask="${x.id}">${esc(x.q)}</button>`).join('')}</div></details>`).join('')}</div>`;
    $('#ask-form').addEventListener('submit', (e) => { e.preventDefault(); askRun($('#ask-q').value); $('#ask-q').blur(); });
    $('#view-ask').addEventListener('click', (e) => {
      const a = e.target.closest('[data-ask]'), d = e.target.closest('[data-askday]'), g = e.target.closest('[data-goto]');
      if (a) { askSeq++; askShow(askItem(a.dataset.ask), ''); }
      if (d) { const [id, date] = d.dataset.askday.split('|'); askShow(askItem(id), date); }
      if (g) { const [v, day] = g.dataset.goto.split('|'); show(v, { day }); return; }
      if (a || d) $('#ask-out').scrollIntoView({ block: 'center' });
    });
  }

  function fromHash(keepScroll) {
    const [v0, d0] = location.hash.slice(1).split(/[-/]/);
    show((['dash', 'days', 'map', 'border', 'book', 'go', 'ask'].includes(v0) || (v0 === 'cost' && window.COST)) ? v0 : 'dash', { day: d0 && dayById(d0) ? d0 : undefined, keepScroll });
  }
  window.addEventListener('hashchange', () => fromHash(false));
  fromHash(true);
  connect().then(() => { if (mode === 'local') rerenderCurrent(); });
})();
