// The cutaway's geometry and layering (src/core/cutaway.js). The layer
// checks use Bedmap3 values read along a line across the Amery Ice Shelf at
// its 2 km level (surface, thickness, bed, mask; -9999 is nodata).
import { readFileSync } from "node:fs";
import proj4 from "proj4";
import * as C from "../src/core/cutaway.js";

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log("FAIL " + msg); } };
const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const nd = (v) => (v === -9999 ? NaN : v);

// the line's frame, the block and the samples
{
  const f = C.lineFrame([0, 0], [3000, 4000]);
  ok(f.L === 5000, "length"); near(f.ux, 0.6, 1e-12, "ux");
  near(f.nx, -0.8, 1e-12, "normal x (left)"); near(f.ny, 0.6, 1e-12, "normal y");
  const p = C.at(f, 5000, 100);
  near(p[0], 3000 - 80, 1e-9, "at x"); near(p[1], 4000 + 60, 1e-9, "at y");
  const k = C.blockOf(f, 1000, -1);
  near(k.corners[2][0], 3800, 1e-9, "right side corner x"); near(k.corners[2][1], 3400, 1e-9, "right side corner y");
  ok(k.box.join() === "0,-600,3800,4000", `block box ${k.box}`);
  const s = C.samplesAlong(f, 10);
  ok(s.length === 11 && s[10].s === 5000 && s[5].p[0] === 1500, "samples along");
}

// Bedmap3's pyramid: 13334 at 500 m, then halves
{
  const L = C.levelsOf(-3333500, 3333500, 500, [[13334, 13334], [6667, 6667], [3333, 3333], [1666, 1666], [833, 833], [416, 416]]);
  near(L[1].res, 1000, 1e-9, "level 1 res"); near(L[4].res, 500 * 13334 / 833, 1e-9, "level 4 res");
  const box = [1600000, 600000, 2400000, 800000];
  const p = C.plan(L, box, 1200, 1600);
  ok(p.k === 1 && p.win[2] - p.win[0] <= 800 + 8, `800 km at 1200 m reads the 1 km level (${p.k}, ${p.win})`);
  const q = C.plan(L, [0, 0, 1600000, 10000], 100, 1600);
  ok(q.k === 1, `no more than 1600 px across (${q.k})`);
  const g = C.windowGrid(p.level, p.win, new Int16Array((p.win[2] - p.win[0]) * (p.win[3] - p.win[1])).fill(7), -9999);
  near(C.sample(g, 2000000, 700000), 7, 1e-9, "sample inside the window");
  ok(Number.isNaN(C.sample(g, 0, 0)), "sample outside is NaN");
}

// layers across the Amery: open sea, floating shelf, grounded ice
{
  const sea = C.layer(nd(-9999), nd(-9999), -588, nd(-9999));
  ok(sea.kind === "sea" && sea.top === 0 && sea.water[0] === 0 && sea.water[1] === -588, `open sea ${JSON.stringify(sea)}`);
  const shelf = C.layer(78, 636, -886, 3);
  ok(shelf.kind === "floating" && shelf.base === 78 - 636 && shelf.water[0] === -558 && shelf.water[1] === -886, `shelf ${JSON.stringify(shelf)}`);
  const edge = C.layer(42, 260, -459, nd(-9999));
  ok(edge.kind === "floating", "ice with no mask over a deeper bed floats");
  const ground = C.layer(1437, 197, 1240, 1);
  ok(ground.kind === "grounded" && ground.base === 1240 && ground.water === null, `grounded ${JSON.stringify(ground)}`);
  const rock = C.layer(900, 0, 900, 4);
  ok(rock.kind === "rock" && rock.ice === 0 && rock.base === 900, "rock");
  ok(C.layer(NaN, NaN, NaN, NaN).kind === "none", "nothing");
  // the stack of bands, bottom up
  const st = C.stack(shelf, -1200);
  ok(st.rock.join() === "-1200,-886" && st.water.join() === "-886,-558" && st.ice.join() === "-558,78", `shelf stack ${JSON.stringify(st)}`);
  const sg = C.stack(ground, -1200);
  ok(sg.water[0] === sg.water[1] && sg.ice.join() === "1240,1437", `grounded stack ${JSON.stringify(sg)}`);
  const ss = C.stack(sea, -1200);
  ok(ss.water.join() === "-588,0" && ss.ice[0] === 0 && ss.ice[1] === 0, `sea stack ${JSON.stringify(ss)}`);
  ok(C.stack(rock, -1200).rock[1] === 900 && C.stack(C.layer(NaN, NaN, NaN, NaN), 0) === null, "rock stack, and none");
  const w = { data: Int16Array.of(1, 3, -9999, 4), width: 2, height: 2, x0: 0, y0: 2, dx: 1, dy: 1, nodata: -9999 };
  ok(C.nearest(w, 1.2, 1.9) === 3 && Number.isNaN(C.nearest(w, 0.5, 0.5)) && C.nearest(w, 1.5, 0.5) === 4 && Number.isNaN(C.nearest(w, 5, 5)), "nearest cell");
  ok(C.floorOf([sea, shelf, ground]) === -1200, `floor ${C.floorOf([sea, shelf, ground])}`);
  // a run sea, shelf, shelf, grounded: one grounding line
  const rows = [sea, shelf, shelf, ground].map((l, i) => ({ s: i * 1000, l }));
  const S = C.summary(rows);
  ok(S.grounding.length === 1 && S.grounding[0] === 2500 && S.floating === 2000 && S.grounded === 1000, `summary ${JSON.stringify(S)}`);
  near(S.maxCavity, 328, 1e-9, "thickest cavity");
}

{
  const one = C.lonBoxes([10, 20], [-70, -75]);
  ok(one.length === 1 && one[0].join() === "10,-75,20,-70", `one box ${JSON.stringify(one)}`);
  const two = C.lonBoxes([178, -170, -150], [-77.6, -80, -83.6]);
  ok(two.length === 2 && two[0].join() === "178,-83.6,180,-77.6" && two[1].join() === "-180,-83.6,-150,-77.6", `across the antimeridian ${JSON.stringify(two)}`);
}

// sites, the frame, the curved block and the bare side
{
  const f = C.lineFrame([0, 0], [1000, 0]);
  const q = C.frameOf(f, [400, -250]);
  ok(q.s === 400 && q.t === -250, `frame of a point ${JSON.stringify(q)}`);
  const both = C.blockOf(f, 300, 0);
  ok(both.t0 === -300 && both.t1 === 300 && both.box.join() === "0,-300,1000,300", `both sides ${both.box}`);
  ok(C.place(2000, -500, 300).join() === "2,0.3,0.5", "flat placement");
  const c = C.place(5000, 0, 0, { curve: true, cs: 5000, ct: 0 });
  ok(c.join() === "5,0,0", `the centre stays put ${c}`);
  // a quarter of the way round the Earth from the centre drops by R
  const d = Math.PI / 2 * C.R, p = C.place(d, 0, 0, { curve: true });
  near(p[0], C.R / 1000, 1e-6, "a quarter turn out"); near(p[1], -C.R / 1000, 1e-6, "a quarter turn down");
  // 500 km from the centre drops by about d^2 / 2R
  near(C.place(500e3, 0, 0, { curve: true })[1], -(500e3 ** 2) / (2 * C.R) / 1000, 0.05, "the drop at 500 km");
  const g = C.bare(C.layer(1437, 197, 1240, 1));
  ok(g.ice === 0 && g.top === 1240 && g.wasIce && g.water === null, `bare ${JSON.stringify(g)}`);
  ok(C.bare(C.layer(NaN, NaN, -588, NaN)).kind === "sea", "the sea stays the sea");
  ok(C.SITES.every((x) => x.ll[1] < -60) && C.PRESETS.find((x) => x.key === "dcn").site === "dcn", "sites");
  ok(C.STATIONS.every((x) => x.ll[1] < -60) && C.PRESETS[0].key === "casey" && C.PRESETS[0].site === "dcn", "stations and the default line");
  const m = (ll) => proj4("EPSG:4326", "+proj=stere +lat_0=-90 +lat_ts=-71 +lon_0=0 +datum=WGS84", ll);
  const site = (key) => m(C.SITES.find((x) => x.key === key).ll);
  // the drilling diaries put Little Dome C 40 km from Dome C North
  const n = site("dcn"), l = site("ldc"), km = Math.hypot(n[0] - l[0], n[1] - l[1]) / 1000;
  near(km, 40, 5, "Dome C North to Little Dome C, km");
  // the Dome C North line passes through both that site and Dome C
  const line = C.PRESETS.find((x) => x.key === "dcn");
  for (const key of ["dcn", "domec"]) {
    const o = C.offLine(m(line.a), m(line.b), site(key));
    ok(o.d < 1000, `the line misses ${key} by ${Math.round(o.d)} m`);
  }
  // the default line runs from Casey through Dome C North
  const casey = C.PRESETS.find((x) => x.key === "casey");
  for (const p of [m(C.STATIONS.find((x) => x.key === "casey").ll), site("dcn")]) {
    const o = C.offLine(m(casey.a), m(casey.b), p);
    ok(o.d < 1000 && o.u > 0 && o.u < 1, `the Casey line misses a point by ${Math.round(o.d)} m`);
  }
}

// the IBCSO chart's grid is EPSG:3031 scaled, and a picture's corners
{
  const chart = (ll) => proj4("EPSG:4326", "+proj=stere +lat_0=-90 +lat_ts=-65 +lon_0=0 +datum=WGS84", ll), m = (ll) => proj4("EPSG:4326", "+proj=stere +lat_0=-90 +lat_ts=-71 +lon_0=0 +datum=WGS84", ll);
  for (const ll of [[110.5, -66.3], [152.5, -68], [-60, -80]]) {
    const p = chart(ll), q = m(ll);
    ok(Math.hypot(p[0] * C.SOURCES.chart.scale - q[0], p[1] * C.SOURCES.chart.scale - q[1]) < 0.01, `chart to EPSG:3031 at ${ll}`);
  }
  const lv = { x0: 1000, y0: 5000, res: 10 }, win = [10, 20, 110, 70];
  ok(C.pictureUV(lv, win, [1100, 4800]).join() === "0,1" && C.pictureUV(lv, win, [2100, 4300]).join() === "1,0", "a picture's corners");
}

// the guide for placing B through a site
{
  const o = C.offLine([0, 0], [10, 0], [4, 3]);
  ok(o.d === 3 && o.u === 0.4, `off the line ${JSON.stringify(o)}`);
  ok(C.offLine([0, 0], [10, 0], [14, 3]).d === 5, "past the end, to the end");
  const e = C.guideEnd([0, 0], [1, 2], 10);
  ok(e[0] === 5 && e[1] === 10, `the guide's end ${e}`);
  const q = C.guideEnd([-5, 5], [-5, 0], 10);
  ok(q[0] === -5 && q[1] === -10, `straight down ${q}`);
}

// a flight track in the block, cut at its sides
{
  const f = C.lineFrame([0, 0], [100, 0]), blk = C.blockOf(f, 10, 0);
  const r = C.trackRuns(f, blk, [-50, 50, 50, 150], [0, 0, 20, 20], [0, 0.4, 0.5, 1]);
  ok(r.length === 1 && r[0].length === 3, `one run of three points ${JSON.stringify(r)}`);
  near(r[0][0].s, 0, 1e-9, "enters at the line's start"); near(r[0][0].u, 0.2, 1e-9, "half way through the first leg");
  near(r[0][2].t, 10, 1e-9, "leaves at the block's side"); near(r[0][2].u, 0.45, 1e-9, "and half way through the second");
  ok(C.trackRuns(f, blk, [0, 100], [50, 50], [0, 1]).length === 0, "a track beside the block");
  ok(C.trackRuns(f, blk, [10, 10, 20, 20], [0, 30, 30, 0], [0, 0.4, 0.5, 1]).length === 2, "out and in again is two runs");
  ok(C.runAlong(r, 100) === null, "half the line is not along it");
  ok(C.runAlong(C.trackRuns(f, blk, [110, -10], [2, -2], [0, 1]), 100, 5) !== null, "along it, flown the other way");
  near(C.alongAt([0, 0.5, 1], [0, 10, 30], 0.75), 20, 1e-9, "between knots");
  ok(Number.isNaN(C.alongAt([0, 0.5, 1], [0, null, 30], 0.75)) && Number.isNaN(C.alongAt([0, 1], [0, 1], 2)), "no value beside a gap or past the end");
}
// the W54 preset lies along the flight it names
{
  const p = C.PRESETS.find((q) => q.key === "w54"), m = JSON.parse(readFileSync(new URL("../data/radar/wise-isodyn-w54.json", import.meta.url)));
  const xy = (ll) => proj4("EPSG:4326", "+proj=stere +lat_0=-90 +lat_ts=-71 +lon_0=0 +datum=WGS84 +units=m", ll);
  const f = C.lineFrame(xy(p.a), xy(p.b)), run = C.runAlong(C.trackRuns(f, C.blockOf(f, p.w * 1000, p.side), m.x, m.y, m.u), f.L, 400, 0.99);
  ok(run !== null, "W54 within 400 m of its preset, end to end");
  ok(m.u.length === m.x.length && m.u.length === m.y.length && m.u.length === m.bed.length && m.top > m.bottom, "track and picks line up");
  ok(C.RADAR.every((r) => C.PRESETS.some((q) => q.radar && q.radar.includes(r.key))), "every radargram has a line");
  ok(C.PRESETS.every((q) => !q.radar || C.radarOf(q).length === q.radar.length), "every radargram a line names is there");
  ok(C.radarOf({}).length === C.RADAR.length, "a line that names none may show them all");
  // the four flights cross their block from end to end, side by side
  const w = C.PRESETS.find((q) => q.key === "wise"), blk = C.blockOf(f, w.w * 1000, w.side);
  const off = w.radar.map((k) => {
    const g = JSON.parse(readFileSync(new URL(`../data/radar/wise-isodyn-${k}.json`, import.meta.url)));
    ok(g.u.length === g.x.length && g.u.length === g.y.length && g.u.length === g.bed.length, `${k}: track and picks line up`);
    const main = C.trackRuns(f, blk, g.x, g.y, g.u)[0], ss = main.map((q) => q.s), ts = main.map((q) => q.t).sort((a, b) => a - b);
    ok(Math.max(...ss) - Math.min(...ss) > 0.95 * f.L, `${k} runs the length of the block`);
    return ts[ts.length >> 1] / 1000;
  });
  ok(off.every((t, i) => Math.abs(t + 44 * i) < 3), `44 km apart ${off.map((t) => t.toFixed(1))}`);
}

// the exaggeration slider: automatic, true scale, x 500, and back
ok(C.veOfSlider(0) === 0 && C.veOfSlider(1) === 1 && C.veOfSlider(100) === 500, `slider ends ${C.veOfSlider(1)} ${C.veOfSlider(100)}`);
ok(C.veOfSlider(20) > 2 && C.veOfSlider(20) < 4, `low on the slider ${C.veOfSlider(20)}`);
ok([1, 2, 5, 25, 100, 500].every((v) => Math.abs(C.veOfSlider(C.sliderOfVe(v)) - v) / v < 0.08), "slider round trip");

ok(C.autoExaggeration(700000, 3000) === 25, `auto exaggeration ${C.autoExaggeration(700000, 3000)}`);
ok(C.PRESETS.every((p) => p.a[1] < -50 && p.b[1] < -50), "presets in the south");

// the legend map's view: zoom about a point, clamp to the grid, fit points
{
  const v0 = { cx: 0, cy: 0, half: C.MAP_HALF };
  const p = [1000000, -500000];
  const v = C.zoomView(v0, p, 4);
  near(v.half, C.MAP_HALF / 4, 1e-6, "zoom halves the span twice");
  const q0 = C.toPixel(v0, 300, p), q1 = C.toPixel(v, 300, p);
  near(q1[0], q0[0], 1e-9, "the point under the cursor stays put (x)"); near(q1[1], q0[1], 1e-9, "(y)");
  const back = C.fromPixel(v, 300, C.toPixel(v, 300, [123456, -654321]));
  near(back[0], 123456, 1e-6, "pixel round trip x"); near(back[1], -654321, 1e-6, "pixel round trip y");
  ok(C.zoomView(v0, p, 1e9).half === C.MAP_MIN_HALF, "no closer than the least span");
  const out = C.zoomView(v, [3000000, 3000000], 0.01);
  ok(out.half === C.MAP_HALF && out.cx === 0 && out.cy === 0, "fully out is the whole grid");
  const edge = C.clampView({ cx: 3300000, cy: -3300000, half: 100000 });
  ok(edge.cx === C.MAP_HALF - 100000 && edge.cy === -(C.MAP_HALF - 100000), `kept on the grid (${edge.cx}, ${edge.cy})`);
  const f = C.viewOf([[0, 0], [20000, 10000]], 1.5);
  ok(f.cx === 10000 && f.cy === 5000 && f.half === 15000, `fit two points (${JSON.stringify(f)})`);
  ok(C.scaleBar(100000) === 20000 && C.scaleBar(6667000) === 1000000 && C.scaleBar(5000) === 1000, "scale bar lengths");
}

// a flight that wanders across the line still follows it, though a block on
// one side of the line cuts it up
{
  const f = C.lineFrame([0, 0], [100000, 0]), xs = Array.from({ length: 101 }, (_, i) => i * 1000), ys = xs.map((x, i) => (i % 2 ? 300 : -300)), us = xs.map((x) => x / 100000);
  ok(C.runAlong(C.trackRuns(f, { t0: 0, t1: 50000 }, xs, ys, us), f.L) === null, "cut up by a one-sided block");
  const r = C.followed(f, xs, ys, us); ok(r && r.length > 100, "followed, wandering across the line");
  ok(C.followed(f, xs, ys.map((y) => y + 1500), us) === null, "not followed from 1500 m off");
}

// compass directions on the polar map: north is away from the pole
{
  ok(["N", "E", "S", "W"].every((w, i) => C.compassPoint(C.bearingAt([0, 2e6], [[0, 1], [1, 0], [0, -1], [-1, 0]][i])) === w), "compass at 0 east");
  ok(C.compassPoint(C.bearingAt([2e6, 0], [0, -1])) === "E", "east at 90 east is down the map");
  ok(C.compassPoint(C.bearingAt([0, 0], [1, 0])) === "", "no compass at the pole");
  // W54 by its own longitudes and latitudes, on a sphere: B lies WNW of A
  const xy = ([lon, lat]) => { const r = 2 * 6371000 * Math.tan(((90 + lat) * Math.PI) / 360), l = (lon * Math.PI) / 180; return [r * Math.sin(l), r * Math.cos(l)]; };
  const p = C.PRESETS.find((x) => x.key === "w54"), w = C.lineCompass(C.lineFrame(xy(p.a), xy(p.b)));
  ok(w.a === "ESE" && w.b === "WNW", `W54 ends ${JSON.stringify(w)}`);
  ok(C.lineCompass(C.lineFrame([-2e6, 1e5], [2e6, 1e5])) === null, "no one direction past the pole");
}

console.log(fails ? `${fails} failed` : "cutaway: all checks pass");
process.exit(fails ? 1 : 0);
