/* 花費頁（只有離線版）：帳本存一份在手機，沒網路先排隊，連上網再補傳。
   要從 LINE 的專用連結 #cost/k=<部署代號>.<金鑰> 打開過一次才能用。 */
window.COST = (() => {
  'use strict';
  const K = { key: 'nztrip-cost-key', data: 'nztrip-cost-data', q: 'nztrip-cost-queue', me: 'nztrip-cost-me' };
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n0 = (n) => Math.round(n).toLocaleString('en-US');
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const uid = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const today = () => new Date().toLocaleDateString('en-CA');
  const CUR = { NZD: '紐幣 NZD', AUD: '澳幣 AUD', TWD: '台幣 TWD' };
  let state = '', busy = false, again = false, built = '', note = '';

  function takeLink(text) {
    const m = String(text).match(/k=([\w-]{20,120})\.([0-9a-f]{32})(?![0-9a-z])/i);
    if (!m) return false;
    state = '';
    return write(K.key, { dep: m[1], k: m[2] });
  }
  function fromHash() { if (/^#cost\/k=/.test(location.hash)) { takeLink(location.hash); history.replaceState(null, '', '#cost'); sync(); } }

  /* ---- 同步 ---- */
  const queue = () => read(K.q, []);
  const waiting = () => queue().filter((o) => !o.err);
  const viewing = () => $('#view-cost').classList.contains('on');
  async function sync() {
    const key = read(K.key, null);
    if (!key) return;
    if (busy) { again = true; return; }
    if (navigator.onLine === false) { state = 'off'; return paint(); }
    busy = true; state = 'sync'; paintStatus();
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000), ops = waiting().slice(0, 50);
    try {
      /* 用純文字送出，瀏覽器才不會先發一個 Apps Script 不支援的預檢要求 */
      const r = await fetch(`https://script.google.com/macros/s/${key.dep}/exec?a=ledger`, { method: 'POST', body: JSON.stringify({ k: key.k, ops }), signal: ctl.signal, credentials: 'omit' });
      const d = await r.json();
      if (d.ok) {
        const old = read(K.data, null);
        if (!write(K.data, { at: Date.now(), people: d.people, rates: d.rates, members: d.members, rows: d.rows, pending: d.pending })) throw new Error('storage');
        /* 先存好帳本，再把已收到的從排隊中拿掉；被退回的留著並寫原因 */
        write(K.q, queue().filter((o) => d.res[o.op] !== 'ok').map((o) => (d.res[o.op] ? Object.assign({}, o, { err: d.res[o.op] }) : o)));
        state = 'ok'; if (!old && viewing()) built = '';
      } else state = d.err === 'key' ? 'key' : 'fail';
    } catch (e) { state = navigator.onLine === false ? 'off' : 'fail'; }
    clearTimeout(timer); busy = false; paint();
    if (state === 'ok' && (again || waiting().length)) { again = false; sync(); } else again = false;
  }
  function push(op) {
    const ok = write(K.q, queue().concat(Object.assign({ op: 'o' + uid() }, op)));
    if (ok) { paint(); sync(); }
    return ok;
  }

  /* 帳本＋還沒上傳的變更＝畫面上看到的 */
  function merged() {
    const d = read(K.data, null); if (!d) return null;
    const names = Object.fromEntries(d.members.map((m) => [m.id, m.name]));
    let rows = d.rows.slice();
    queue().forEach((o) => {
      if (o.err) return;
      if (o.t === 'del') rows = rows.filter((r) => r.id !== o.id);
      else if (o.t === 'cat') rows = rows.map((r) => (r.id === o.id ? Object.assign({}, r, { cat: o.cat }) : r));
      else if (!rows.some((r) => r.id === o.id)) rows.push({ id: o.id, date: o.date, src: o.t === 'repay' ? '還款' : '網頁', item: o.t === 'repay' ? `還給 ${names[o.to] || ''}` : o.item, amt: o.amt, cur: o.cur, twd: Math.round(o.amt * d.rates[o.cur]), ok: true, payer: o.payer, name: names[o.payer] || '', split: o.t === 'repay' ? [o.to] : o.split, cat: o.cat || catOf_(o.item, '網頁'), wait: true });
    });
    return Object.assign({}, d, { rows, names });
  }

  /* ---- 畫面 ---- */
  function statusText() {
    const d = read(K.data, null), w = waiting().length;
    const at = d ? new Date(d.at).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
    const tail = w ? `｜${w} 筆等待上傳` : '';
    if (state === 'key') return ['bad', `專用連結已失效，目前是 ${at || '—'} 的資料${tail}。請到 LINE 群組輸入「花費」，重新打開一次。`];
    if (state === 'sync') return ['run', `正在同步…${tail}`];
    if (state === 'off') return ['off', `目前沒網路${d ? `，看到的是 ${at} 的資料` : ''}${tail}`];
    if (state === 'fail') return ['off', `連不上帳本，稍後會再試${d ? `，看到的是 ${at} 的資料` : ''}${tail}`];
    return ['ok', d ? `已同步 ${at}${tail}` : '還沒同步'];
  }
  function paintStatus() { const el = $('#cost-status'); if (!el) return; const [s, t] = statusText(); el.dataset.s = s; el.textContent = t; }
  function paint() {
    if (!viewing()) return;
    if (!$('#cost-out') || shellSig() !== built) return render();
    paintStatus(); paintErrors(); paintSums(); paintList();
  }
  const shellSig = () => { const d = read(K.data, null); return JSON.stringify([!!read(K.key, null), d && d.members, d && d.people]); };

  function render() {
    const v = $('#view-cost'), key = read(K.key, null), d = read(K.data, null);
    if (!key) {
      built = shellSig();
      v.innerHTML = `<div class="sec-title"><h2>花費與記帳</h2></div><article class="card cost-lock"><h3>請從 LINE 群組打開</h3>
        <p>帳目有大家的名字和金額，所以只給旅伴看。在 LINE 群組或小幫手的聊天室輸入「花費」，點「打開花費頁」就能用。這支手機開過一次後，沒網路也能看帳、記帳。</p>
        <p class="muted">用 iPhone「加入主畫面」的圖示開啟時，資料和 Safari 是分開的。請在 LINE 長按「打開花費頁」複製連結，貼到這裡：</p>
        <form id="cost-paste"><input class="fld" aria-label="花費頁的專用連結" placeholder="貼上專用連結" autocomplete="off"><button class="btn primary">開啟</button></form><p class="cost-msg" id="cost-paste-msg" role="alert"></p></article>`;
      $('#cost-paste').addEventListener('submit', (e) => { e.preventDefault(); if (takeLink($('#cost-paste input').value)) { render(); sync(); } else $('#cost-paste-msg').textContent = '這不是花費頁的專用連結，請重新複製。'; });
      return;
    }
    const keep = {}; v.querySelectorAll('input[id], select[id]').forEach((x) => { keep[x.id] = x.value; });
    built = shellSig();
    const ms = d ? d.members : [], opt = (sel) => ms.map((m) => `<option value="${m.id}"${m.id === sel ? ' selected' : ''}>${esc(m.name)}</option>`).join('');
    const me = read(K.me, ''), cur = Object.keys(d ? d.rates : CUR).sort((a, b) => Object.keys(CUR).indexOf(a) - Object.keys(CUR).indexOf(b)).map((c) => `<option value="${esc(c)}">${esc(CUR[c] || c)}</option>`).join('');
    v.innerHTML = `<div class="sec-title"><h2>花費與記帳</h2><button class="btn sm" id="cost-sync" type="button">立即更新</button></div>
      <p class="cost-status" id="cost-status" role="status"></p><div id="cost-errs"></div>
      ${!d ? '<p class="card cost-lock">第一次要連網，把帳本存進手機。完成後沒網路也能用。</p>' : !ms.length ? '<p class="card cost-lock">帳本還不認得任何旅伴。請大家先在 LINE 群組說一句話，再按「立即更新」。</p>' : `
      <div class="cost-grid"><form class="card cost-form" id="cost-add"><h3>記一筆</h3>
        <label class="w2">項目<input class="fld" id="ca-item" maxlength="60" autocomplete="off" placeholder="例如：晚餐"></label>
        <label>金額<input class="fld" id="ca-amt" inputmode="decimal" autocomplete="off" placeholder="0"></label>
        <label>幣別<select class="fld" id="ca-cur">${cur}</select></label>
        <label>誰付的<select class="fld" id="ca-payer"><option value="">請選擇</option>${opt(me)}</select></label>
        <label>日期<input class="fld" id="ca-date" type="date" min="2026-12-01" max="2027-03-31" value="${today()}"></label>
        <label class="w2">類別<select class="fld" id="ca-cat"><option value="">自動判斷</option>${LEDGER_CATS.map((c) => `<option>${c}</option>`).join('')}</select></label>
        <fieldset class="w2"><legend>分給誰</legend><label><input type="radio" name="ca-split" value="ALL" checked>全部 ${d.people} 人平分</label><label><input type="radio" name="ca-split" value="SOME">只有其中幾位</label>
          <div id="ca-who" hidden>${ms.map((m) => `<label><input type="checkbox" value="${m.id}">${esc(m.name)}</label>`).join('')}${ms.length < d.people ? `<small>還有 ${d.people - ms.length} 位沒在群組說過話，暫時選不到。</small>` : ''}</div></fieldset>
        <p class="cost-msg w2" id="ca-msg" role="alert"></p><button class="btn primary w2">記帳</button></form>
      <div id="cost-out"></div></div>
      <details class="card cost-repay"><summary>有人還錢了？記還款</summary><form class="cost-form" id="cost-pay">
        <label>誰還的<select class="fld" id="cp-from"><option value="">請選擇</option>${opt(me)}</select></label><label>還給誰<select class="fld" id="cp-to"><option value="">請選擇</option>${opt('')}</select></label>
        <label>金額<input class="fld" id="cp-amt" inputmode="decimal" autocomplete="off" placeholder="0"></label><label>幣別<select class="fld" id="cp-cur">${cur}</select></label>
        <p class="muted w2">這只是記錄，不會真的轉帳。</p><p class="cost-msg w2" id="cp-msg" role="alert"></p><button class="btn w2">記還款</button></form></details>
      <div id="cost-list"></div>`}`;
    Object.keys(keep).forEach((id) => { const x = document.getElementById(id); if (!x || !keep[id]) return; const old = x.value; x.value = keep[id]; if (x.tagName === 'SELECT' && x.selectedIndex < 0) x.value = old; });
    $('#cost-sync').addEventListener('click', () => sync());
    paintStatus(); paintErrors();
    if (!$('#cost-add')) return;
    const autoCat = () => { $('#ca-cat').options[0].textContent = $('#ca-item').value.trim() ? `自動判斷：${catOf_($('#ca-item').value, '網頁')}` : '自動判斷'; };
    autoCat(); $('#ca-item').addEventListener('input', autoCat);
    v.querySelectorAll('[name="ca-split"]').forEach((r) => r.addEventListener('change', () => { const some = $('[name="ca-split"]:checked').value === 'SOME'; $('#ca-who').hidden = !some; const p = $('#ca-payer').value; if (some && p && !$('#ca-who input:checked')) $(`#ca-who input[value="${p}"]`).checked = true; }));
    $('#cost-add').addEventListener('submit', add); $('#cost-pay').addEventListener('submit', repay);
    paintSums(); paintList();
  }
  const amount = (s) => { const t = String(s).normalize('NFKC').replace(/[,\s$]/g, ''); return /^\d+(\.\d{1,2})?$/.test(t) && +t > 0 && +t <= 1e7 ? +t : 0; };
  function add(e) {
    e.preventDefault();
    const msg = (t) => { $('#ca-msg').textContent = t; }, item = $('#ca-item').value.trim(), amt = amount($('#ca-amt').value), payer = $('#ca-payer').value, date = $('#ca-date').value;
    const some = $('[name="ca-split"]:checked').value === 'SOME', split = some ? [...document.querySelectorAll('#ca-who input:checked')].map((x) => x.value) : 'ALL';
    if (!item) return msg('請寫項目，例如：晚餐');
    if (!amt) return msg('金額請填大於 0 的數字');
    if (!payer) return msg('請選誰付的');
    if (!date) return msg('請選日期');
    if (some && !split.length) return msg('請選分給誰');
    if (!push({ t: 'add', id: 'w' + uid(), date, item, amt, cur: $('#ca-cur').value, payer, split, cat: $('#ca-cat').value })) return msg('手機空間不足或不允許儲存，這筆沒有記到。');
    write(K.me, payer); msg(''); $('[name="ca-split"][value="ALL"]').checked = true; $('#ca-who').hidden = true; document.querySelectorAll('#ca-who input').forEach((x) => { x.checked = false; }); $('#ca-item').value = ''; $('#ca-amt').value = ''; $('#ca-cat').value = ''; $('#ca-cat').options[0].textContent = '自動判斷';
    toast(navigator.onLine === false ? '已存在手機，連上網後會補傳' : '已記帳'); document.activeElement.blur();
  }
  function repay(e) {
    e.preventDefault();
    const msg = (t) => { $('#cp-msg').textContent = t; }, from = $('#cp-from').value, to = $('#cp-to').value, amt = amount($('#cp-amt').value);
    if (!from || !to) return msg('請選誰還給誰');
    if (from === to) return msg('還款的兩個人不能相同');
    if (!amt) return msg('金額請填大於 0 的數字');
    if (!push({ t: 'repay', id: 'w' + uid(), date: today(), amt, cur: $('#cp-cur').value, payer: from, to })) return msg('手機空間不足或不允許儲存，這筆沒有記到。');
    msg(''); $('#cp-amt').value = ''; toast('已記還款');
  }
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2200); }

  function paintErrors() {
    const el = $('#cost-errs'); if (!el) return;
    const bad = queue().filter((o) => o.err);
    el.innerHTML = bad.length ? `<div class="card cost-bad"><b>有 ${bad.length} 筆沒有記進帳本</b><ul>${bad.map((o) => `<li><span>${esc(o.item || { del: '刪除', cat: '改類別', repay: '還款' }[o.t] || '')}${o.amt ? ` ${esc(o.cur)} ${esc(o.amt)}` : ''}：${esc(o.err)}</span><button class="btn sm" data-retry="${esc(o.op)}">再試一次</button><button class="btn sm" data-drop="${esc(o.op)}">不要了</button></li>`).join('')}</ul></div>` : '';
  }
  function paintSums() {
    const d = merged(), out = $('#cost-out'); if (!d || !out) return;
    const s = ledgerSum_(d.rows), t = ledgerSettle_(d.rows, d.members, d.people), max = Math.max(1, ...s.cats.map((c) => c.twd));
    out.innerHTML = `<div class="card cost"><div class="lg-sum"><div><b>TWD ${n0(s.total)}</b><span>總花費，${d.people} 人合計</span></div><div><b>TWD ${n0(s.total / d.people)}</b><span>每人平均</span></div></div>
      <ul class="cost-cats">${s.cats.map((c) => `<li><b>${c.name}</b><span>TWD ${n0(c.twd)}<small>${Math.round(c.twd / s.total * 100)}%</small></span><i style="width:${(c.twd / max * 100).toFixed(1)}%"></i></li>`).join('')}</ul>
      <p class="muted">不含機票。外幣用 12/15 匯率估算（1 紐幣約 ${d.rates.NZD} 台幣、1 澳幣約 ${d.rates.AUD} 台幣）。${s.missing ? `另有 ${s.missing} 筆沒有台幣金額，未計入。` : ''}${d.pending ? `還有 ${d.pending} 筆訂單信待確認，未計入。` : ''}</p></div>
      <div class="card cost"><h3>誰該給誰</h3>${t.over ? `<p>帳本認得 ${t.count} 位，超過 ${d.people} 人，無法自動結算。</p>` : !t.used ? '<p class="muted">還沒有要分的帳。</p>' : t.pays.length ? `<ul class="cost-pays">${t.pays.map((p) => `<li><span>${esc(p.from)} → ${esc(p.to)}</span><b>TWD ${n0(p.twd)}</b></li>`).join('')}</ul>` : '<p>都結清了。</p>'}
      <p class="muted">只算在 LINE 和這裡記的帳，不含住宿、租車和活動訂單。${t.missing && t.used ? `還有 ${t.missing} 位沒在群組說過話，先用代稱。` : ''}${t.skipped ? `有 ${t.skipped} 筆資料不完整，沒有算進去。` : ''}</p>
      ${s.who.length ? `<h3>誰先付了多少</h3><ul class="cost-pays">${s.who.map((w) => `<li><span>${esc(w.name)}</span><b>TWD ${n0(w.twd)}</b></li>`).join('')}</ul>` : ''}</div>`;
  }
  function paintList() {
    const el = $('#cost-list'), d = merged(); if (!el || !d || el.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
    const open = el.querySelector('details') ? el.querySelector('details').open : false;
    const md = (s) => { const x = s.split('-'); return x.length === 3 ? `${+x[1]}/${+x[2]}` : s; };
    const who = (r) => (r.src === '還款' ? '' : r.split === 'ALL' ? `${d.people} 人平分` : `${r.split.map((x) => d.names[x] || '未知').join('、')} 平分`);
    const row = (r) => `<li${r.wait ? ' class="wait"' : ''}><div><b>${esc(r.item)}</b><small>${esc(md(r.date))}${r.name ? `｜${esc(r.name)} 付` : ''}${ledgerShared_(r.src) && who(r) ? `｜${esc(who(r))}` : ''}${r.wait ? '｜<em>待上傳</em>' : ''}</small></div>
      <div class="amt"><b>${esc(r.cur)} ${esc(r.amt.toLocaleString('en-US'))}</b><small>${r.twd === null ? '沒有台幣金額' : `約 TWD ${n0(r.twd)}`}</small></div>
      ${ledgerShared_(r.src) ? `<div class="ops">${r.src === '還款' ? '<span class="muted">還款，不計入花費</span>' : `<select class="fld" data-cat="${esc(r.id)}" aria-label="${esc(r.item)}的類別">${LEDGER_CATS.map((c) => `<option${c === r.cat ? ' selected' : ''}>${c}</option>`).join('')}</select>`}<button class="btn sm" data-del="${esc(r.id)}">刪除</button></div>` : ''}</li>`;
    const by = (a, b) => b.date.localeCompare(a.date), mine = d.rows.filter((r) => ledgerShared_(r.src)).reverse().sort(by), ord = d.rows.filter((r) => !ledgerShared_(r.src)).sort(by);
    el.innerHTML = `<div class="sec-title"><h2>明細</h2></div>${mine.length ? `<ul class="card cost-rows">${mine.map(row).join('')}</ul>` : '<p class="muted">還沒有在 LINE 或這裡記的帳。</p>'}
      ${ord.length ? `<details${open ? ' open' : ''}><summary>出發前的訂單（${ord.length} 筆）</summary><ul class="card cost-rows">${ord.map(row).join('')}</ul></details>` : ''}`;
  }

  $('#view-cost').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]'), retry = e.target.closest('[data-retry]'), drop = e.target.closest('[data-drop]');
    if (del) {
      const r = merged().rows.find((x) => x.id === del.dataset.del);
      if (r && confirm(`刪除「${r.item} ${r.cur} ${r.amt}」？大家的帳都會一起更新。`)) push({ t: 'del', id: r.id });
    }
    if (retry) { write(K.q, queue().map((o) => { if (o.op === retry.dataset.retry) delete o.err; return o; })); paint(); sync(); }
    if (drop) { write(K.q, queue().filter((o) => o.op !== drop.dataset.drop)); paint(); }
  });
  $('#view-cost').addEventListener('change', (e) => { const id = e.target.dataset.cat; if (id) { const cat = e.target.value; e.target.blur(); push({ t: 'cat', id, cat }); } });

  /* 停在花費頁每 30 秒更新；其他頁只在有東西要補傳時連線 */
  const tick = () => { if (document.visibilityState === 'visible' && (viewing() || waiting().length)) sync(); };
  setInterval(tick, 30000);
  document.addEventListener('visibilitychange', tick); window.addEventListener('online', tick);
  window.addEventListener('offline', () => { state = 'off'; paint(); });
  window.addEventListener('storage', (e) => { if (Object.values(K).includes(e.key)) paint(); });
  setTimeout(tick, 1500);
  /* 要排在 app.js 之前執行，先收下連結裡的金鑰並從網址列拿掉 */
  fromHash();
  window.addEventListener('hashchange', fromHash);
  return { render: () => { render(); sync(); } };
})();
