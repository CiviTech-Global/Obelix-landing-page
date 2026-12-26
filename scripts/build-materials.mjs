/**
 * Photographic PBR materials plus simulated weathering, packed for one texture array.
 *   node scripts/build-materials.mjs [cache-dir]
 * Surfaces: Poly Haven, CC0. Output strips are 512 px wide, one 512 px layer under another:
 *   albedo.webp  colour detail, normalised so the shader can tint it
 *   surface.webp normal.x, normal.y, roughness
 * Last layer: droplet erosion run down a layered stone face (red = rain staining, green = carved height).
 */
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const S = 512, dir = process.argv[2] ?? 'node_modules/.cache/materials'
const LAYERS = ['red_brick', 'sandstone_blocks_05', 'concrete_wall_008', 'asphalt_04', 'concrete_pavement', 'gravel_concrete_03', 'leafy_grass', 'fabric_leather_01']
fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync('public/textures', { recursive: true })
const get = async (url, name) => {
  const f = path.join(dir, name)
  if (!fs.existsSync(f)) { const r = await fetch(url, { headers: { 'User-Agent': 'asset-build/1.0' } }); if (!r.ok) throw new Error(`${r.status} ${url}`); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())) }
  return f
}
const px = async (f) => (await sharp(f).resize(S, S, { kernel: 'lanczos3' }).removeAlpha().toColourspace('srgb').raw().toBuffer())
const A = Buffer.alloc(S * S * 3 * (LAYERS.length + 1)), B = Buffer.alloc(A.length)
await Promise.all(LAYERS.map(async (id, l) => {
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: { 'User-Agent': 'asset-build/1.0' } })).json()
  const url = (k) => files[k]['1k'].jpg.url
  const dk = Object.keys(files).find((k) => /^diff|^col/i.test(k)), rk = Object.keys(files).find((k) => /^rough/i.test(k)) ?? Object.keys(files).find((k) => /^arm/i.test(k))
  const [d, n, r] = await Promise.all([[dk, 'd'], ['nor_gl', 'n'], [rk, 'r']].map(async ([k, s]) => px(await get(url(k), `${id}_${s}.jpg`))))
  const o = l * S * S * 3, mean = [0, 0, 0], ch = /^arm/i.test(rk) ? 1 : 0
  for (let i = 0; i < d.length; i++) mean[i % 3] += d[i] / (S * S)
  const g = (mean[0] + mean[1] + mean[2]) / 3
  for (let i = 0; i < S * S; i++) {
    // keep the texture's own variation, take out its overall colour
    for (let c = 0; c < 3; c++) A[o + i * 3 + c] = Math.max(0, Math.min(255, (d[i * 3 + c] / (mean[c] * 0.8 + g * 0.2)) * 128))
    B[o + i * 3] = n[i * 3]; B[o + i * 3 + 1] = n[i * 3 + 1]; B[o + i * 3 + 2] = r[i * 3 + ch]
  }
}))

// ---- hydraulic erosion on a vertical stone face; wraps both ways so it tiles
let seed = 7
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const w = (v) => ((v % S) + S) % S, H = new Float32Array(S * S), flow = new Float32Array(S * S)
const lat = (n) => Array.from({ length: n * n }, rnd)
const oct = [8, 16, 32, 64, 128].map((n) => [n, lat(n)])
const noise = (x, y) => oct.reduce((s, [n, g], k) => { const u = (x / S) * n, v = (y / S) * n, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, f = (p) => p * p * (3 - 2 * p), at = (p, q) => g[(q % n) * n + (p % n)]; const m = (p, q, t) => p + (q - p) * t; return s + m(m(at(i, j), at(i + 1, j), f(a)), m(at(i, j + 1), at(i + 1, j + 1), f(a)), f(b)) * 0.5 ** (k + 1) }, 0)
const bands = Array.from({ length: 32 }, rnd) // hard and soft strata
const hard = new Float32Array(S)
for (let y = 0; y < S; y++) { const t = (y / S) * 32, i = Math.floor(t), f = t - i; hard[y] = 0.35 + 0.65 * (bands[i] * (1 - f) + bands[(i + 1) % 32] * f) }
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) H[y * S + x] = noise(x, y) * 0.6 + hard[y] * 0.4
for (let d = 0; d < 26000; d++) {
  let x = rnd() * S, y = rnd() * S, vx = 0, water = 1, silt = 0
  for (let k = 0; k < 170 && water > 0.03; k++) {
    const i = Math.floor(x), j = Math.floor(y), c = w(j) * S + w(i)
    const gx = H[w(j) * S + w(i + 1)] - H[w(j) * S + w(i - 1)]
    vx = vx * 0.72 - gx * 3.4; x += Math.max(-0.9, Math.min(0.9, vx)); y += 1
    const cap = water * 0.05 * (0.4 + Math.abs(vx)), soft = 1.15 - hard[w(j)]
    if (silt < cap) { const e = Math.min((cap - silt) * 0.25 * soft, 0.006); H[c] -= e; silt += e } else { const e = (silt - cap) * 0.2; H[c] += e; silt -= e }
    flow[c] += water; water *= 0.984
  }
}
const lo = H.reduce((a, b) => Math.min(a, b), 9), hi = H.reduce((a, b) => Math.max(a, b), -9), fm = [...flow].sort((a, b) => a - b)[Math.floor(S * S * 0.985)]
const o = LAYERS.length * S * S * 3, nh = H.map((v) => (v - lo) / (hi - lo))
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const k = y * S + x, at = (a, b) => nh[w(b) * S + w(a)]
  A[o + k * 3] = 255 * Math.min(1, Math.sqrt(flow[k] / fm)); A[o + k * 3 + 1] = 255 * nh[k]; A[o + k * 3 + 2] = 128
  const nx = (at(x - 1, y) - at(x + 1, y)) * 5, ny = (at(x, y + 1) - at(x, y - 1)) * 5, l = Math.hypot(nx, ny, 1)
  B[o + k * 3] = 127.5 + (127.5 * nx) / l; B[o + k * 3 + 1] = 127.5 + (127.5 * ny) / l; B[o + k * 3 + 2] = 200
}
const raw = { raw: { width: S, height: S * (LAYERS.length + 1), channels: 3 } }
await Promise.all([sharp(A, raw).webp({ quality: 72 }).toFile('public/textures/albedo.webp'), sharp(B, raw).webp({ quality: 80, smartSubsample: true }).toFile('public/textures/surface.webp')])
console.log('materials', ['albedo', 'surface'].map((f) => `${f} ${Math.round(fs.statSync(`public/textures/${f}.webp`).size / 1024)} KB`).join(', '))
