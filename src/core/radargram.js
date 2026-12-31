// A radargram drawn as a section: a trace by travel time array of echo power
// (dB) placed in distance and height. Pure: the reading is in
// src/read/radargram.js, the canvas is the page's.
//
// A level is the array at one coarseness: factor (1, 2, 4...) traces and
// samples to a cell, averaged, so cell j covers samples factor * j to
// factor * (j + 1) - 1. Samples are 1 / RATE microseconds.

export const RATE = 22;          // samples per microsecond
export const V_ICE = 84;         // metres of ice per microsecond of two-way time
export const FIRN = 10;          // metres added for the firn

// The sample a depth below the ice surface falls on, and back.
export const sampleAt = (pick, depth) => pick + (Math.max(depth - FIRN, 0) / V_ICE) * RATE;
export const depthAt = (pick, sample) => ((sample - pick) / RATE) * V_ICE + FIRN;

// The index (fractional) of v among increasing xs, held at the ends.
export function indexOf(xs, v) {
  let lo = 0, hi = xs.length - 1;
  if (!(v > xs[0])) return 0;
  if (v >= xs[hi]) return hi;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= v) lo = m; else hi = m; }
  return lo + (v - xs[lo]) / (xs[hi] - xs[lo]);
}

// xs with its gaps (NaN) filled along the line, held at the ends.
export function filled(xs) {
  const out = Float64Array.from(xs);
  let last = -1;
  for (let i = 0; i < out.length; i++) {
    if (Number.isNaN(out[i])) continue;
    for (let k = last + 1; k < i; k++) out[k] = last < 0 ? out[i] : out[last] + ((out[i] - out[last]) * (k - last)) / (i - last);
    last = i;
  }
  for (let k = last + 1; k < out.length && last >= 0; k++) out[k] = out[last];
  return out;
}

// The level to read for a window of traces by samples over w by h pixels:
// the coarsest that still gives a cell to every pixel one way or the other,
// and no more than max cells. factors increase; returns one of them.
export function chooseFactor(factors, traces, samples, w, h, max = 2.4e6) {
  const need = Math.max(1, Math.min(traces / w, samples / h));
  let k = factors[0];
  for (const f of factors) if (f <= need) k = f;
  for (const f of factors) if (f >= k) { k = f; if ((traces / f) * (samples / f) <= max) break; }
  return k;
}

// The picture's ink for an echo so many dB from the usual at its depth: pale
// blue to near black, as the pictures in data/radar are made.
export function ink(d) {
  const g = Math.max(0, Math.min(1, (d + 5) / 23));
  return [232 + (8 - 232) * g, 242 + (14 - 242) * g, 250 + (40 - 250) * g];
}

// Paint a w by h window as RGBA. columns(x) gives pixel column x as
// { from, to, pick, surface, bed }: level traces from and to (inclusive),
// the surface pick in samples and the heights in metres; or null for none.
// cell(i, j) is the level's dB, NaN where there is none; typical is the
// usual dB every 8 m of depth. Clear above the surface, and more than
// under metres below the bed.
export function paintSection({ w, h, z0, z1, factor, columns, cell, typical, under = 250 }) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let x = 0; x < w; x++) {
    const c = columns(x);
    if (!c) continue;
    for (let y = 0; y < h; y++) {
      const z = z1 - ((y + 0.5) / h) * (z1 - z0), dep = c.surface - z;
      if (dep < 0 || z < c.bed - under) continue;
      const j = (sampleAt(c.pick, dep) - (factor - 1) / 2) / factor, j0 = Math.floor(j), t = j - j0;
      let sum = 0, n = 0;
      for (let i = c.from; i <= c.to; i++) {
        const a = cell(i, j0), v = t ? a + (cell(i, j0 + 1) - a) * t : a;
        if (v === v) { sum += v; n++; }
      }
      if (!n) continue;
      const q = Math.min(typical.length - 1, dep / 8), q0 = Math.floor(q), q1 = Math.min(typical.length - 1, q0 + 1);
      const d = sum / n - (typical[q0] + (typical[q1] - typical[q0]) * (q - q0));
      if (d !== d) continue;
      const rgb = ink(d), o = 4 * (y * w + x);
      out[o] = rgb[0]; out[o + 1] = rgb[1]; out[o + 2] = rgb[2]; out[o + 3] = 255;
    }
  }
  return out;
}

// A section's view, { s0, s1, z0, z1 } in metres, kept inside the whole one
// and no closer than 1 km by 50 m.
export function clampView(v, full) {
  const fit = (a, b, lo, hi, least) => {
    const d = Math.min(hi - lo, Math.max(least, b - a)), m = (a + b) / 2, p = Math.max(lo, Math.min(hi - d, m - d / 2));
    return [p, p + d];
  };
  const [s0, s1] = fit(v.s0, v.s1, full.s0, full.s1, Math.min(1000, full.s1 - full.s0)), [z0, z1] = fit(v.z0, v.z1, full.z0, full.z1, Math.min(50, full.z1 - full.z0));
  return { s0, s1, z0, z1 };
}
// Zoomed k times about the point (s, z), which stays where it is.
export const zoomView = (v, s, z, k, full) => clampView({ s0: s - (s - v.s0) / k, s1: s + (v.s1 - s) / k, z0: z - (z - v.z0) / k, z1: z + (v.z1 - z) / k }, full);
