/* 離線版：先把所有檔案存進手機，再啟用 BGE 語意比對 */
const say = (s) => { window.SEM_STATUS = s; const el = document.getElementById('ask-status'); if (el) el.textContent = s; };
let saved = false;
try {
  if ('serviceWorker' in navigator) {
    say('正在把網站存進手機…（第一次約 33 MB，建議用 Wi-Fi）');
    await navigator.serviceWorker.register('sw.js');
    const reg = await navigator.serviceWorker.ready;
    saved = await new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = (e) => res(e.data); reg.active.postMessage('prepare', [ch.port2]); });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  }
} catch (e) { console.warn('offline cache', e); }
const tail = saved ? '｜已存進手機，沒網路也能用' : '｜還沒完整存進手機，離線時可能打不開';
try {
  const { pipeline, env } = await import('../vendor/transformers.min.js');
  env.allowRemoteModels = false; env.allowLocalModels = true; env.localModelPath = 'models/'; env.useBrowserCache = false;
  env.backends.onnx.wasm.wasmPaths = 'vendor/'; env.backends.onnx.wasm.numThreads = 1; env.backends.onnx.wasm.proxy = false;
  const [ext, buf] = await Promise.all([pipeline('feature-extraction', 'Xenova/bge-small-zh-v1.5', { quantized: true }), fetch('qa_emb.bin').then((r) => { if (!r.ok) throw new Error('emb'); return r.arrayBuffer(); })]);
  const [n, dim] = new Uint32Array(buf, 0, 2);
  if (n !== QA.reduce((a, x) => a + 1 + x.alt.length, 0)) throw new Error('問句數量不符，請重新產生離線版');
  const scales = new Float32Array(buf, 8, n), own = new Uint16Array(buf, 8 + 4 * n, n), data = new Int8Array(buf, 8 + 6 * n, n * dim);
  const score = async (q) => {
    const v = (await ext([qaDayless_(q)], { pooling: 'cls', normalize: true })).data, best = QA.map(() => -1);
    for (let k = 0; k < n; k++) { let s = 0; const o = k * dim; for (let d = 0; d < dim; d++) s += v[d] * data[o + d]; s *= scales[k]; if (s > best[own[k]]) best[own[k]] = s; }
    return best;
  };
  await score('暖機');
  window.SEM = { score };
  say('語意比對已啟用' + tail);
} catch (e) { console.warn('semantic', e); say('這支手機無法啟用語意比對，改用文字比對' + tail); }
