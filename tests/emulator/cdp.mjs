// Avalia JS no WebView (debug) do app Capacitor via Chrome DevTools Protocol.
// uso: node cdp.mjs <port> '<expressão>'   (imprime o resultado como JSON; precisa do Node 22: WebSocket global)
const [port, expr] = process.argv.slice(2);
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = list.find((t) => t.type === 'page') ?? list[0];
if (!page) { console.error('sem página no WebView'); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
const res = await new Promise((ok) => {
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) ok(d); };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true, timeout: 20000 } }));
});
ws.close();
console.log(JSON.stringify(res.result?.result?.value ?? res.result ?? res, null, 0));
