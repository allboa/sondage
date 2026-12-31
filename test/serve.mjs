// The pages over http, with byte ranges, which sharded Zarr needs and
// python's http.server does not give: node test/serve.mjs [port]
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml" };

export function serve(root, port = 0, host = "127.0.0.1") {
  const server = createServer((q, r) => {
    let f, st;
    try {
      const p = normalize(decodeURIComponent(new URL(q.url, "http://x").pathname));
      if (p.split(sep).some((x) => x.startsWith(".") && x.length > 1)) throw new Error("hidden");
      f = join(root, p); st = statSync(f);
      if (st.isDirectory()) { f = join(f, "index.html"); st = statSync(f); }
    } catch (e) { r.writeHead(404); r.end(); return; }
    const m = /^bytes=(\d*)-(\d*)$/.exec(q.headers.range || ""), n = st.size, some = m && (m[1] || m[2]);
    let a = 0, b = n - 1;
    if (some) { if (m[1] === "") a = Math.max(0, n - +m[2]); else { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]); } }
    if (some && a > b) { r.writeHead(416, { "content-range": `bytes */${n}` }); r.end(); return; }
    r.writeHead(some ? 206 : 200, { "content-type": TYPES[extname(f)] || "application/octet-stream", "content-length": b - a + 1, "accept-ranges": "bytes", "cache-control": "no-cache", ...(some ? { "content-range": `bytes ${a}-${b}/${n}` } : {}) });
    if (q.method === "HEAD" || !n) { r.end(); return; }
    createReadStream(f, { start: a, end: b }).pipe(r);
  });
  return new Promise((done, bad) => { server.on("error", bad); server.listen(port, host, () => done(server)); });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await serve(fileURLToPath(new URL("..", import.meta.url)), +(process.argv[2] || 8000));
  console.log(`http://localhost:${s.address().port}/`);
}
