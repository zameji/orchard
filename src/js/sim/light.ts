import { UP, V, clamp } from '../util.js';
import type { Branch } from './types.js';

/** Stylized equinox day, local solar time; not a latitude/weather model. */
export const sunDir = (hour: number) => {
  if (!Number.isFinite(hour)) throw new RangeError('invalid solar hour');
  const h = ((hour % 24) + 24) % 24,
    a = ((h - 6) * Math.PI) / 12;
  return V(Math.cos(a), 0.94 * Math.sin(a), -0.34 * Math.sin(a)).normalize();
};
export const seasonSuns = [sunDir(8.5), sunDir(12), sunDir(15.5)];

/** Relative summer light in input order; independent of drawing quality. */
export function exposures(list: Branch[], sun: ReturnType<typeof sunDir>) {
  const out = new Float32Array(list.length);
  if (!Number.isFinite(Math.hypot(sun.x, sun.y, sun.z)) || sun.lengthSq() === 0)
    throw new RangeError('invalid sun vector');
  const s = sun.clone().normalize();
  if (s.y <= 1e-8) return out;
  const u = V()
    .crossVectors(Math.abs(s.y) > 0.95 ? V(1, 0, 0) : UP, s)
    .normalize();
  const v = V().crossVectors(s, u);
  const ray: {
    i: number;
    x: number;
    y: number;
    z: number;
    w: number;
    n: number;
  }[] = [];
  for (let i = 0; i < list.length; i++) {
    const q = list[i],
      n = Math.max(1, Math.ceil(q.s.len / 0.3));
    const foliage =
      q.s.dead || (!q.s.order && q.age > 1)
        ? 0
        : q.age <= 1
          ? 1.8
          : q.age <= 5
            ? 1.1
            : 0.45;
    for (let j = 0; j < n; j++) {
      const p = q.a.clone().lerp(q.b, (j + 0.5) / n);
      ray.push({
        i,
        x: Math.floor(p.dot(u) / 0.37),
        y: Math.floor(p.dot(v) / 0.37),
        z: p.dot(s),
        w: (foliage * q.s.len) / n,
        n,
      });
    }
  }
  ray.sort((a, b) => b.z - a.z || a.i - b.i);
  const depth = new Map<string, number>();
  for (const r of ray) {
    const k = `${r.x}/${r.y}`;
    out[r.i] +=
      clamp(0.09 + 0.91 * Math.exp(-0.72 * (depth.get(k) ?? 0))) / r.n;
    if (!r.w) continue;
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++) {
        const key = `${r.x + x}/${r.y + y}`;
        const weight = x && y ? 0.12 : x || y ? 0.28 : 1;
        depth.set(key, (depth.get(key) ?? 0) + r.w * weight);
      }
  }
  return out;
}
