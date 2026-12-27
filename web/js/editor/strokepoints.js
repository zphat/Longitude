// Point lists of a pen stroke: cleaning, length, even spacing, turning. Kept
// apart from recognize.js, which only loads with the pen.

export const SAMPLES = 96;
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function toPoint(p) {
  if (Array.isArray(p)) return { x: Number(p[0]), y: Number(p[1]) };
  return p && typeof p === "object" ? { x: Number(p.x), y: Number(p.y) } : { x: NaN, y: NaN };
}

// Finite points without consecutive duplicates.
export function cleanPoints(points) {
  const out = [];
  for (const raw of points || []) {
    const p = toPoint(raw);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 1e-9 && Math.abs(last.y - p.y) < 1e-9) continue;
    out.push(p);
  }
  return out;
}

export function pathLength(points) {
  const pts = cleanPoints(points);
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
}

// n points spaced evenly along the stroke, first and last kept.
export function resample(points, n = SAMPLES) {
  const pts = cleanPoints(points);
  if (pts.length < 2 || n < 2) return pts.map((p) => ({ ...p }));
  const L = pathLength(pts);
  if (!(L > 0)) return [{ ...pts[0] }];
  const step = L / (n - 1);
  const out = [{ ...pts[0] }];
  let walked = 0;
  let target = step;
  for (let i = 1; i < pts.length && out.length < n - 1; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = dist(a, b);
    while (walked + seg >= target && out.length < n - 1) {
      const t = (target - walked) / seg;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      target += step;
    }
    walked += seg;
  }
  out.push({ ...pts[pts.length - 1] });
  return out;
}

// Sum of signed turning angles in radians (positive = clockwise on screen).
export function totalTurn(pts) {
  let turn = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const ax = pts[i].x - pts[i - 1].x;
    const ay = pts[i].y - pts[i - 1].y;
    const bx = pts[i + 1].x - pts[i].x;
    const by = pts[i + 1].y - pts[i].y;
    turn += Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
  }
  return turn;
}
