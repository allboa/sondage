// A flight's whole radargram from a Zarr store (written by radar-lines'
// make_zarr.py): chirp(trace, time) in dB at several coarsenesses, with the
// track, the picks and the heights on the trace axis. Chunks are read as a
// view wants them and kept.

import { openStore } from "./store.js";
import { hosts } from "./hosts.js";
import { filled } from "../core/radargram.js";

const KEEP = 160;   // chunks, about 360 KB each unpacked
const flights = new Map();

// url is the flight's group, STORE/W54. Resolves to { x, y, distance, pick,
// surface, bed, samples, levels, reads() }: pick, surface and bed with their
// gaps filled, heights above the WGS84 ellipsoid, and each level
// { factor, traces, samples, typical(), window(i0, i1, j0, j1) } where window
// resolves to cell(i, j) in dB, NaN off the array. reads() is what the store's
// host has served since the flight was opened, { reads, bytes }.
export function openRadargram(url) {
  if (!flights.has(url)) {
    const p = open(url);
    p.catch(() => flights.delete(url));
    flights.set(url, p);
  }
  return flights.get(url);
}

async function open(url) {
  const host = new URL(url).host, sum = () => { const h = hosts.get(host) || { ok: 0, bytes: 0 }; return { reads: h.ok, bytes: h.bytes }; };
  const at = sum(), S = await openStore(url), meta = await S.getJson("zarr.json");
  const all = async (p) => { const a = await S.open(p); return (await a.getChunk([0])).data; };
  const paths = meta.attributes.levels;
  const [x, y, distance, pick, surface, bed, ...arrs] = await Promise.all([
    ...["x", "y", "distance", "surface_pick", "surface_altitude", "bed_altitude"].map(all),
    ...paths.map((l) => S.open(l.path ? `${l.path}/chirp` : "chirp"))]);
  const chunks = new Map();
  const chunk = (n, a, i, j) => {
    const key = `${n}/${i}/${j}`;
    let c = chunks.get(key);
    if (c) chunks.delete(key);
    else { c = a.getChunk([i, j]); c.catch(() => chunks.delete(key)); }
    chunks.set(key, c);
    if (chunks.size > KEEP) chunks.delete(chunks.keys().next().value);
    return c;
  };
  const levels = paths.map(({ path, factor }, n) => {
    const a = arrs[n], [ni, nj] = a.shape, [ci, cj] = a.chunks, { scale_factor: k = 1, add_offset: b = 0, _FillValue: fill } = a.attrs;
    let usual = null;
    return {
      factor, traces: ni, samples: nj,
      typical: () => (usual = usual || all(path ? `${path}/typical` : "typical")),
      async window(i0, i1, j0, j1) {
        i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(ni, i1); j1 = Math.min(nj, j1);
        const got = new Map(), wait = [];
        for (let i = Math.floor(i0 / ci); i * ci < i1; i++) for (let j = Math.floor(j0 / cj); j * cj < j1; j++) wait.push(chunk(n, a, i, j).then((c) => got.set(i * 65536 + j, c)));
        await Promise.all(wait);
        return (i, j) => {
          if (i < i0 || j < j0 || i >= i1 || j >= j1) return NaN;
          const p = Math.floor(i / ci), q = Math.floor(j / cj), c = got.get(p * 65536 + q), v = c.data[(i - p * ci) * c.stride[0] + (j - q * cj) * c.stride[1]];
          return v === fill ? NaN : v * k + b;
        };
      }
    };
  });
  return { x, y, distance, pick: filled(pick), surface, bed: filled(bed), samples: levels[0].samples, levels, reads: () => { const n = sum(); return { reads: n.reads - at.reads, bytes: n.bytes - at.bytes }; } };
}
