/* 花費的分類、統計與分帳：網頁和 LINE 小幫手共用同一份，兩邊算出來才會一樣 */
var LEDGER_CATS = ['住宿', '交通油錢', '餐飲', '活動', '購物', '其他'];
function catOf_(item, src) {
  if (src === '住宿' || src === '活動') return src;
  if (src === '租車') return '交通油錢';
  var t = String(item || '').normalize('NFKC').toLowerCase();
  if (/早餐|午餐|晚餐|宵夜|早午餐|下午茶|餐/.test(t)) return '餐飲';
  if (/加油|油錢|汽油|柴油|油費|停車|過路|租車|巴士|公車|客運|計程車|電車|地鐵|捷運|機票|車票|車資|skybus|uber|taxi|didi|充電/.test(t)) return '交通油錢';
  if (/住宿|飯店|酒店|旅館|旅店|民宿|房費|hotel|motel|holiday park|露營/.test(t)) return '住宿';
  if (/門票|纜車|遊船|船票|觀星|直升機|溫泉|泡湯|企鵝|信天翁|冰川|導覽|體驗|票券|skyline|gondola|tour|cruise|kiwi park/.test(t)) return '活動';
  if (/紀念品|伴手禮|禮物|蜂蜜|羊毛|衣服|外套|鞋|帽|藥|防曬|保養|逛街|購物|明信片|磁鐵|outlet|souvenir/.test(t)) return '購物';
  if (/飯|麵|咖啡|茶|飲|酒|啤|吃|食|漢堡|披薩|冰淇淋|蛋糕|麵包|可頌|派|魚|肉|水果|牛奶|零食|點心|甜點|超市|市場|櫻桃|火鍋|壽司|炸|水|fergburger|coffee|cafe|countdown|woolworths|new world|pak'?n'?save|four square/.test(t)) return '餐飲';
  return '其他';
}
/* rows：{ src, ok, twd（沒有就 null）, cat, payer, name, split: 'ALL' 或 [id] } */
function ledgerSum_(rows) {
  var o = { total: 0, missing: 0, cats: [], who: [] }, by = {}, who = {};
  rows.forEach(function (r) {
    if (!r.ok || r.src === '還款') return;
    if (r.twd === null) { o.missing++; return; }
    o.total += r.twd; by[r.cat] = (by[r.cat] || 0) + r.twd;
    if (r.name) who[r.name] = (who[r.name] || 0) + r.twd;
  });
  o.cats = LEDGER_CATS.filter(function (c) { return by[c]; }).map(function (c) { return { name: c, twd: by[c] }; });
  o.who = Object.keys(who).map(function (n) { return { name: n, twd: who[n] }; }).sort(function (a, b) { return b.twd - a.twd; });
  return o;
}
/* 正數＝別人該給他，負數＝他該付；還沒在群組說過話的人用代稱補滿人數 */
function ledgerSettle_(rows, members, people) {
  var o = { over: members.length > people, count: members.length, missing: Math.max(0, people - members.length), used: 0, skipped: 0, pays: [] };
  if (o.over) return o;
  var names = {}, bal = {}, ids = members.map(function (m) { names[m.id] = m.name; return m.id; });
  for (var i = 1; i <= o.missing; i++) { ids.push('?' + i); names['?' + i] = '還沒說過話的旅伴 ' + i; }
  ids.forEach(function (x) { bal[x] = 0; });
  rows.forEach(function (r) {
    if (!r.ok || !ledgerShared_(r.src)) return;
    var sp = r.split === 'ALL' ? ids : r.split;
    if (!(r.twd > 0) || !(r.payer in bal) || !sp.length || sp.some(function (x) { return !(x in bal); })) { o.skipped++; return; }
    o.used++; bal[r.payer] += r.twd; sp.forEach(function (x) { bal[x] -= r.twd / sp.length; });
  });
  var plus = ids.filter(function (x) { return bal[x] >= 1; }), minus = ids.filter(function (x) { return bal[x] <= -1; });
  var big = function (a, b) { return Math.abs(bal[b]) - Math.abs(bal[a]); };
  plus.sort(big); minus.sort(big);
  for (var a = 0, b = 0; a < plus.length && b < minus.length;) {
    var pay = Math.min(bal[plus[a]], -bal[minus[b]]);
    if (pay >= 1) o.pays.push({ from: names[minus[b]], to: names[plus[a]], twd: Math.round(pay) });
    bal[plus[a]] -= pay; bal[minus[b]] += pay;
    if (bal[plus[a]] < 1) a++;
    if (bal[minus[b]] > -1) b++;
  }
  return o;
}
/* 要分帳的來源；住宿、租車、活動訂單只算進總花費 */
function ledgerShared_(src) { return src === 'LINE' || src === '網頁' || src === '還款'; }
