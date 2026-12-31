// Drawing a radargram as a section (src/core/radargram.js), and reading one
// from a Zarr store over http when a local copy of one is there.
import { existsSync, readFileSync } from "node:fs";
import * as R from "../src/core/radargram.js";

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log("FAIL " + msg); } };
const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

near(R.depthAt(50, R.sampleAt(50, 2000)), 2000, 1e-9, "depth to sample and back");
near(R.sampleAt(50, 94), 72, 1e-9, "a microsecond of ice, and the firn");
ok(R.indexOf([0, 10, 30], 20) === 1.5 && R.indexOf([0, 10, 30], -5) === 0 && R.indexOf([0, 10, 30], 99) === 2, "place among distances");
ok(R.filled([NaN, 2, NaN, NaN, 8, NaN]).join() === "2,2,4,6,8,8", `gaps filled ${R.filled([NaN, 2, NaN, NaN, 8, NaN])}`);
const F = [1, 2, 4, 8, 16];
ok(R.chooseFactor(F, 23101, 1400, 1000, 300) === 4, `the whole flight ${R.chooseFactor(F, 23101, 1400, 1000, 300)}`);
ok(R.chooseFactor(F, 23101, 1400, 1000, 300, 5e5) === 16 || R.chooseFactor(F, 23101, 1400, 1000, 300, 5e5) === 8, "coarser under a smaller budget");
ok(R.chooseFactor(F, 900, 300, 1000, 300) === 1, "all of it close in");

// one echo, painted where its height says
{
  const pick = 40, surface = 2000, echo = 540, z = surface - R.depthAt(pick, echo), h = 400, z1 = z + 200, z0 = z - 200;
  const cell = (i, j) => (j < 0 || j >= 1400 ? NaN : j === echo ? 38 : 20);
  const px = R.paintSection({ w: 2, h, z0, z1, factor: 1, columns: (x) => (x ? null : { from: 0, to: 0, pick, surface, bed: z }), cell, typical: new Float32Array(550).fill(25) });
  let dark = -1, best = 999;
  for (let y = 0; y < h; y++) if (px[8 * y + 3] && px[8 * y] < best) { best = px[8 * y]; dark = y; }
  near(dark, h / 2, 1, "the echo at its height");
  ok(px[7] === 0, "nothing in a column with no traces");
  const deep = R.paintSection({ w: 1, h: 10, z0: z - 400, z1: z - 260, factor: 1, columns: () => ({ from: 0, to: 0, pick, surface, bed: z }), cell, typical: new Float32Array(550) });
  ok(deep.every((v) => v === 0), "clear well under the bed");
  const over = R.paintSection({ w: 1, h: 10, z0: surface + 1, z1: surface + 50, factor: 1, columns: () => ({ from: 0, to: 0, pick, surface, bed: z }), cell, typical: new Float32Array(550) });
  ok(over.every((v) => v === 0), "clear above the surface");
}

// the view: zoom about a point, stay inside
{
  const full = { s0: 0, s1: 400000, z0: -2000, z1: 3000 }, v = R.zoomView(full, 100000, 500, 4, full);
  near((100000 - v.s0) / (v.s1 - v.s0), 0.25, 1e-9, "the point under the cursor stays (s)"); near((500 - v.z0) / (v.z1 - v.z0), 0.5, 1e-9, "(z)");
  ok(JSON.stringify(R.zoomView(v, 100000, 500, 0.01, full)) === JSON.stringify(full), "all the way out is the whole");
  const e = R.zoomView(full, 0, -2000, 1e6, full); ok(e.s0 === 0 && e.s1 === 1000 && e.z0 === -2000 && e.z1 === -1950, "no closer than the least");
}

const local = new URL("../data/radar/wise-isodyn.zarr/W54/zarr.json", import.meta.url);
if (existsSync(local)) {
  const { serve } = await import("./serve.mjs"), { openRadargram } = await import("../src/read/radargram.js");
  const s = await serve(new URL("..", import.meta.url).pathname), g = await openRadargram(`http://127.0.0.1:${s.address().port}/data/radar/wise-isodyn.zarr/W54`);
  ok(g.levels.map((l) => l.factor).join() === F.join() && g.x.length === 23101 && g.samples === 1400, "the flight's levels and track");
  // the bed echo stands at its pick, at every level: within 8 samples
  for (const l of g.levels.slice(0, 3)) {
    const cell = await l.window(Math.floor(9000 / l.factor), Math.ceil(9400 / l.factor), 0, l.samples);
    let hit = 0, n = 0;
    const bp = (i) => { const N = Math.round((g.surface[i] - g.bed[i] - R.FIRN - 13.75) / R.V_ICE * R.RATE + g.pick[i]); return N; };
    for (let i = 9000; i < 9400; i += 16) {
      const p = bp(i); let best = -1e9, w = 0;
      for (let q = p - 40; q <= p + 40; q += l.factor) { const v = cell(Math.floor(i / l.factor), Math.floor(q / l.factor)); if (v > best) { best = v; w = q; } }
      n++; if (Math.abs(w - p) <= 8) hit++;
    }
    ok(hit > 0.8 * n, `x${l.factor}: the bed echo at its pick (${hit} of ${n})`);
  }
  const c = await g.levels[0].window(8000, 8002, 0, 1400); near(c(8000, 0), 52.86, 1e-6, "a known cell"); ok(Number.isNaN(c(9999, 0)), "nothing off the window");
  // each flight's small picture starts and ends where its JSON says
  for (const id of ["W54", "W17", "W26", "W19"]) {
    const at = `data/radar/wise-isodyn.zarr/${id}`;
    if (!existsSync(new URL(`../${at}/zarr.json`, import.meta.url))) continue;
    const q = await openRadargram(`http://127.0.0.1:${s.address().port}/${at}`), j = JSON.parse(readFileSync(new URL(`../data/radar/wise-isodyn-${id.toLowerCase()}.json`, import.meta.url)));
    let worst = 0;
    j.u.forEach((u, n) => { const i = Math.round(R.indexOf(q.distance, j.start + u * j.length)); worst = Math.max(worst, Math.hypot(q.x[i] - j.x[n], q.y[i] - j.y[n])); });
    ok(worst < 30, `${id}: the picture's track on the flight's, worst ${worst.toFixed(0)} m`);
  }
  s.close();
} else console.log("radargram: no local store, reading not checked");

console.log(fails ? `${fails} failed` : "radargram: all checks pass");
process.exit(fails ? 1 : 0);
