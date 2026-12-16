/* 問答比對：LINE（Apps Script）與網站共用。只用文字相似度，不連外、不需要模型。
   網站的離線版會再加上 BGE 語意分數。 */
/* 日期另外解析，比對時一律換成「那天」 */
function qaDayless_(s) {
  return String(s).normalize('NFKC').replace(/\d{1,2}\s*[\/月]\s*\d{1,2}\s*[日號]?|\d{1,2}\s*[號日]|(今|明|後)天|明早|第\s*[\d一二三四五六七八九十]+\s*天|(星期|禮拜|週)[一二三四五六日天]/g, '那天').replace(/[今明]晚/g, '那天晚上');
}
function qaNorm_(s) {
  s = String(s).normalize('NFKC').toLowerCase().replace(/臺/g, '台');
  s = qaDayless_(s);
  [[/是?(啥|甚麼|什么|甚么|蝦米)/g, '什麼'], [/禮拜|週(?=[一二三四五六日天])/g, '星期'], [/洗手間|化妝室|公廁/g, '廁所'], [/旅館|飯店|酒店|旅店|民宿/g, '住宿'], [/睡(?=哪|在)/g, '住'],
    [/汽車|車子/g, '車'], [/怎樣|如何|咋/g, '怎麼'], [/哪邊|哪兒|哪里/g, '哪裡'], [/何時|啥時|幾時/g, '什麼時候'], [/需不需要|要不要|需要|必須|得要/g, '要'], [/能不能|可不可以|能夠/g, '可以'],
    [/多少錢|多貴/g, '多少錢'], [/遺失|弄丟|掉了|丟了|不見了/g, '不見'], [/電子簽證|電子簽/g, '簽證'], [/充電寶|行充/g, '行動電源'], [/插頭|插座/g, '插座'], [/網卡|sim卡|上網/g, '網路'], [/米爾福德|米佛|milford( sound)?/g, '峽灣'],
    [/請問|想問|問一下|那個|我們|你們|大家|一下|到底|其實|有沒有人知道|知道/g, '']].forEach(function (r) { s = s.replace(r[0], r[1]); });
  return s.replace(/[^\p{L}\p{N}]+/gu, '').replace(/[的了嗎呢啊呀吧喔哦耶咧欸唷嘛]/g, '');
}
/* 中文取單字與雙字，英文數字整段取 */
function qaGrams_(s) {
  var out = {}, t = qaNorm_(s), add = function (k, w) { out[k] = Math.max(out[k] || 0, w); };
  (t.match(/[a-z0-9]+/g) || []).forEach(function (w) { if (w.length > 1) add(w, 2); });
  (t.match(/[^a-z0-9]+/g) || []).forEach(function (w) { for (var i = 0; i < w.length; i++) { add(w[i], .35); if (i) add(w[i - 1] + w[i], 1); } });
  return out;
}
var QA_INDEX_ = null;
function qaIndex_() {
  if (QA_INDEX_) return QA_INDEX_;
  var ph = [], df = {};
  QA.forEach(function (it, i) { [it.q].concat(it.alt).forEach(function (p) { ph.push({ i: i, g: qaGrams_(p) }); }); });
  /* 以「題」為單位算常見程度，問法多的題目不會因此吃虧 */
  QA.forEach(function (it, i) { var s = {}; ph.forEach(function (p) { if (p.i === i) Object.keys(p.g).forEach(function (k) { s[k] = 1; }); }); Object.keys(s).forEach(function (k) { df[k] = (df[k] || 0) + 1; }); });
  var idf = function (k) { return Math.log(1 + QA.length / (df[k] || .5)); };
  ph.forEach(function (p) { var n = 0; Object.keys(p.g).forEach(function (k) { p.g[k] *= idf(k); n += p.g[k] * p.g[k]; }); p.n = Math.sqrt(n) || 1; });
  return (QA_INDEX_ = { ph: ph, idf: idf });
}
/* 回傳每題的最高相似度，由高到低 */
function qaScores_(q) {
  var ix = qaIndex_(), g = qaGrams_(q), n = 0, best = QA.map(function () { return 0; });
  Object.keys(g).forEach(function (k) { g[k] *= ix.idf(k); n += g[k] * g[k]; });
  n = Math.sqrt(n) || 1;
  ix.ph.forEach(function (p) { var s = 0; Object.keys(g).forEach(function (k) { if (p.g[k]) s += g[k] * p.g[k]; }); s /= n * p.n; if (s > best[p.i]) best[p.i] = s; });
  return best;
}
function qaRank_(scores) { return scores.map(function (s, i) { return { it: QA[i], s: s }; }).sort(function (a, b) { return b.s - a.s; }); }
function qaHasAsk_(q) { return /[?？]|幾點|幾號|幾個|幾天|幾度|哪|什麼|甚麼|啥|多少|多久|怎麼|怎樣|如何|何時|嗎|呢|幹嘛|要不要|能不能|可不可以|有沒有|是不是|會不會|告訴我|想知道/.test(q); }

/* 從句子找日期。days：[{date:'YYYY-MM-DD'}]；today 用來換算明天、星期幾 */
function qaDate_(q, today, days) {
  var add = function (s, n) { return new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); }, two = function (n) { return ('0' + n).slice(-2); };
  var m = q.match(/(?:^|[^\d\/])(\d{1,2})\s*[\/月]\s*(\d{1,2})(?![\d\/])/);
  if (m) return '2027-' + two(m[1]) + '-' + two(m[2]);
  if (/後天/.test(q)) return add(today, 2);
  if (/明天|明早|明晚/.test(q)) return add(today, 1);
  if (/今天|今晚|等等|等一下/.test(q)) return today;
  if ((m = q.match(/第\s*(\d{1,2}|十[一二三四]|[一二三四五六七八九十])\s*天/))) return (days[(Number(m[1]) || (m[1].length > 1 ? 10 + ' 一二三四'.indexOf(m[1][1]) : ' 一二三四五六七八九十'.indexOf(m[1]))) - 1] || { date: '' }).date;
  if (/最後一天/.test(q)) return days[days.length - 1].date;
  if (today < '2027-02-01') return '';
  if ((m = q.match(/(?:^|\D)(\d{1,2})\s*[號日]/))) return '2027-02-' + two(m[1]);
  if ((m = q.match(/(?:星期|禮拜|週)([一二三四五六日天])/))) {
    var w = '日一二三四五六'.indexOf(m[1] === '天' ? '日' : m[1]);
    return (days.filter(function (d) { return d.date >= today && new Date(d.date + 'T00:00:00Z').getUTCDay() === w; })[0] || { date: '' }).date;
  }
  return '';
}

/* 綜合日期與分數挑答案。sem 可傳入 BGE 的每題分數（只有離線網站有） */
function qaPick_(q, today, days, sem) {
  var kw = qaScores_(q), r = qaRank_(sem ? kw.map(function (k, i) { return sem[i] + .15 * k; }) : kw), date = qaDate_(q, today, days);
  var top = r[0], gap = top.s - r[1].s;
  return { it: top.it, s: top.s, gap: gap, date: date, inTrip: days.some(function (d) { return d.date === date; }), list: r.slice(0, 4).map(function (x) { return x.it; }) };
}

/* 出入境題有寫日期時，換成當天那一趟（去程或回程） */
function qaBorderKey_(key, date) {
  if (date >= '2027-02-15') return { 'sg-go': 'sg-back', 'mel-in': 'mel-back', 'mel-go': 'mel-back' }[key] || key;
  if (date && date <= '2027-02-05') return { 'sg-back': 'sg-go', 'mel-back': date === '2027-02-05' ? 'mel-go' : 'mel-in' }[key] || key;
  return key;
}
