/* 離線快取：網頁檔案隨版本更新；模型檔案大，獨立存放不重複下載 */
const CACHE = 'nztrip-9d21fde474', MODEL = 'nztrip-model-bge-small-zh-v1.5';
const ASSETS = ["./","index.html","manifest.webmanifest","icon-180.png","icon-512.png","qa_emb.bin","js/leaflet.js","js/data.js","js/lodgings.js","js/prep.js","js/border.js","js/basemap.js","js/routes.js","js/qa.js","js/qa-match.js","js/ledger.js","js/cost.js","js/app.js","js/offline.js","css/leaflet.css","css/style.css","css/cost.css"], BIG = ["vendor/transformers.min.js","vendor/ort-wasm-simd.wasm","models/Xenova/bge-small-zh-v1.5/config.json","models/Xenova/bge-small-zh-v1.5/tokenizer.json","models/Xenova/bge-small-zh-v1.5/tokenizer_config.json","models/Xenova/bge-small-zh-v1.5/onnx/model_quantized.onnx"];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('nztrip-') && k !== CACHE && k !== MODEL).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
/* 大檔由網頁要求時才下載，並回報是否已完整存好 */
self.addEventListener('message', (e) => {
  if (e.data !== 'prepare') return;
  e.waitUntil((async () => {
    const c = await caches.open(MODEL); let ok = true;
    for (const u of BIG) if (!(await c.match(u))) { try { await c.add(u); } catch (err) { ok = false; } }
    e.ports[0].postMessage(ok);
  })());
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
