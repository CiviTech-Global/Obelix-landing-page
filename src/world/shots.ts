import * as THREE from 'three'
import { HERO } from './room'

/** One camera set-up. Every numeric field interpolates between neighbouring shots as the page scrolls. */
export interface Shot {
  pos: [number, number, number]; look: [number, number, number]; fov: number
  /** 0 sunny morning, 0.5 sunset, 1 moonlit night */ night: number
  /** bokeh strength */ aperture: number
  /** upper storeys: 0 lifted off, 1 in place */ tower: number
  /** cloche: 0 down, 1 raised */ lift: number
  /** at the hero table */ close: number
  beacon: number
  /** shifts the picture right (+) on wide screens so copy can sit on the left */ shift: number
}
const base = { night: 0, aperture: 0, tower: 1, lift: 0, close: 0, beacon: 0, shift: 0 }
const { x, z } = HERO

export const SHOTS = {
  arrive: { ...base, pos: [1066, 74, 790], look: [600, 44, 800], fov: 56, shift: 0.13 },
  over: { ...base, pos: [150, 236, 470], look: [10, 0, -60], fov: 50 },
  descend: { ...base, pos: [17.5, 21, -64], look: [-1, 5, 10], fov: 48, night: 0.01 },
  threshold: { ...base, pos: [16.4, 2.5, -3.4], look: [-3, 1.9, 6.2], fov: 52, night: 0.02 },
  room: { ...base, pos: [4.7, 1.62, 3.2], look: [-5.4, 1.42, 7.6], fov: 52, night: 0.03, shift: 0.1 },
  brothers: { ...base, pos: [-0.6, 1.5, 3.4], look: [-7.6, 1.35, 8.6], fov: 46, night: 0.04, shift: 0.14 },
  kitchen: { ...base, pos: [-3.6, 1.45, 3.7], look: [3.2, 1.35, 9.9], fov: 46, night: 0.05, shift: -0.14 },
  table: { ...base, pos: [x + 0.62, 1.2, z - 1.02], look: [x - 0.02, 0.85, z - 0.02], fov: 36, night: 0.06, aperture: 0.85, close: 1, shift: 0.13 },
  reveal: { ...base, pos: [x + 0.3, 0.985, z - 0.72], look: [x + 0.0, 0.8, z - 0.13], fov: 34, night: 0.08, aperture: 0.6, lift: 1, close: 1, shift: 0.13 },
  plan: { ...base, pos: [-2, 27, 12], look: [-2, 0, 2.4], fov: 44, night: 0.05, tower: 0, shift: 0.2 },
  night: { ...base, pos: [-70, 118, -250], look: [90, 44, 300], fov: 46, night: 1, beacon: 1, shift: 0.16 },
} satisfies Record<string, Shot>

export type ShotId = keyof typeof SHOTS

const NUM = ['fov', 'night', 'aperture', 'tower', 'lift', 'close', 'beacon', 'shift'] as const
export type Frame = Omit<Shot, 'pos' | 'look'> & { pos: THREE.Vector3; look: THREE.Vector3 }

const cr = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)

/** Samples the shot list at a fractional index. `cuts` marks indices after which the camera jumps (hidden behind an opaque section). */
export function sample(list: Shot[], cuts: Set<number>, f: number, out: Frame) {
  const n = list.length - 1
  const i = Math.min(n, Math.max(0, Math.floor(f)))
  let t = Math.min(1, Math.max(0, f - i))
  const b = list[i]
  let c = list[Math.min(n, i + 1)]
  if (cuts.has(i)) { if (t < 0.5) c = b; else { sample(list, new Set(), i + 1, out); return } }
  t = t * 0.35 + THREE.MathUtils.smootherstep(t, 0, 1) * 0.65
  const a = i > 0 && !cuts.has(i - 1) ? list[i - 1] : b
  const d = i + 2 <= n && !cuts.has(i + 1) ? list[i + 2] : c
  const tension = 0.45
  for (const k of ['pos', 'look'] as const)
    out[k].fromArray([0, 1, 2].map((q) => {
      const lin = THREE.MathUtils.lerp(b[k][q], c[k][q], t)
      return THREE.MathUtils.lerp(lin, cr(a[k][q], b[k][q], c[k][q], d[k][q], t), tension)
    }))
  for (const k of NUM) out[k] = THREE.MathUtils.lerp(b[k], c[k], t)
}
