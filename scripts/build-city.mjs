/**
 * Builds public/data/city.json and public/data/river.png from OpenStreetMap.
 *   node scripts/build-city.mjs [cached-overpass.json]
 * Coordinates: metres, origin at Obélix's OSM node, +x east, +z south.
 * Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs'
import sharp from 'sharp'

const LAT0 = 41.8949375, LON0 = -87.6387433
const BOX = '41.8885,-87.6475,41.9015,-87.6285', WBOX = '41.886,-87.650,41.904,-87.626'
const QUERY = `[out:json][timeout:50];(
way["building"](${BOX});way["building:part"](${BOX});
relation["natural"="water"](${WBOX});way["natural"="water"](${WBOX});
way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified)$"](${BOX});
node["natural"="tree"](${BOX}););out body geom;`

const cached = process.argv[2]
const osm = cached
  ? JSON.parse(fs.readFileSync(cached, 'utf8'))
  : await (await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'User-Agent': 'osm-extract-script/1.0' },
      body: new URLSearchParams({ data: QUERY }),
    })).json()

const kx = 111320 * Math.cos((LAT0 * Math.PI) / 180), kz = 111070
const project = (p) => [(p.lon - LON0) * kx, -(p.lat - LAT0) * kz]
const dm = (v) => Math.round(v * 10)
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : undefined }
const hash = (n) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s) }
const area = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1] }, 0) / 2)
const inside = (r, x, y) => {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c
  return c
}

const buildings = [], roads = [], trees = []
const WIDTH = { motorway: 16, trunk: 16, primary: 15, secondary: 13, tertiary: 11 }
for (const e of osm.elements) {
  const t = e.tags ?? {}
  if (e.type === 'way' && (t.building || t['building:part']) && e.geometry) {
    const ring = e.geometry.map(project).slice(0, -1)
    if (ring.length < 3) continue
    const a = area(ring)
    if (a < 25) continue
    if (inside(ring, 0, 0)) continue // Obélix's own building is modelled by hand
    const h = num(t.height) ?? (num(t['building:levels']) ? num(t['building:levels']) * 3.3 + 1.2 : 6 + hash(e.id) * 8 + Math.min(a / 400, 6))
    buildings.push([dm(h), dm(num(t.min_height) ?? 0), ...ring.flatMap(([x, z]) => [dm(x), dm(z)])])
  } else if (e.type === 'way' && t.highway && e.geometry) {
    roads.push([WIDTH[t.highway] ?? 9, ...e.geometry.map(project).flatMap(([x, z]) => [dm(x), dm(z)])])
  } else if (e.type === 'node' && t.natural === 'tree') {
    const [x, z] = project(e)
    trees.push(dm(x), dm(z))
  }
}
fs.writeFileSync('public/data/city.json', JSON.stringify({ buildings, roads, trees }))

// ---- River: mask -> signed distance -> potential flow (Laplace, no-flux banks) ----
const N = 360, HALF = 900, cell = (2 * HALF) / N
const wet = new Uint8Array(N * N)
for (const e of osm.elements) {
  if (e.tags?.natural !== 'water' || !['river', 'canal'].includes(e.tags.water)) continue
  const segs = []
  const parts = e.type === 'relation' ? e.members.filter((m) => m.geometry).map((m) => m.geometry) : [e.geometry]
  for (const g of parts) {
    const p = g.map(project)
    for (let i = 1; i < p.length; i++) if (p[i][1] !== p[i - 1][1]) segs.push([...p[i - 1], ...p[i]])
  }
  for (let j = 0; j < N; j++) {
  const z = -HALF + (j + 0.5) * cell
  const xs = segs.filter((s) => s[1] > z !== s[3] > z).map((s) => s[0] + ((z - s[1]) / (s[3] - s[1])) * (s[2] - s[0])).sort((a, b) => a - b)
  for (let k = 0; k + 1 < xs.length; k += 2)
    for (let i = Math.max(0, Math.ceil((xs[k] + HALF) / cell - 0.5)); i < N && -HALF + (i + 0.5) * cell < xs[k + 1]; i++) wet[j * N + i] = 1
  }
}
const sd = new Float32Array(N * N)
const R = 7
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const me = wet[j * N + i]; let d = R
  for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) {
    const x = i + a, y = j + b
    if (x >= 0 && y >= 0 && x < N && y < N && wet[y * N + x] !== me) d = Math.min(d, Math.hypot(a, b) - 0.5)
  }
  sd[j * N + i] = me ? d : -d
}
const phi = new Float32Array(N * N).fill(0.5)
const fixed = (i, j) => (j === 0 ? 1 : i === N - 1 ? 1 : j === N - 1 ? 0 : -1)
for (let it = 0; it < 6000; it++)
  for (let j = 0; j < N; j++) for (let i = (it + j) & 1; i < N; i += 2) {
    const k = j * N + i
    if (!wet[k]) continue
    const f = fixed(i, j)
    if (f >= 0) { phi[k] = f; continue }
    let s = 0, n = 0
    if (i > 0 && wet[k - 1]) { s += phi[k - 1]; n++ }
    if (i < N - 1 && wet[k + 1]) { s += phi[k + 1]; n++ }
    if (j > 0 && wet[k - N]) { s += phi[k - N]; n++ }
    if (j < N - 1 && wet[k + N]) { s += phi[k + N]; n++ }
    if (n) phi[k] += 1.93 * (s / n - phi[k])
  }
const px = Buffer.alloc(N * N * 3)
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const k = j * N + i
  let gx = 0, gz = 0
  if (wet[k]) {
    const at = (a, b) => { const q = Math.min(N - 1, Math.max(0, b)) * N + Math.min(N - 1, Math.max(0, a)); return wet[q] ? phi[q] : phi[k] }
    gx = at(i - 1, j) - at(i + 1, j); gz = at(i, j - 1) - at(i, j + 1)
    const l = Math.hypot(gx, gz) || 1; gx /= l; gz /= l
  }
  px[k * 3] = Math.round(127.5 + (sd[k] / R) * 127.5)
  px[k * 3 + 1] = Math.round(127.5 + gx * 127.5)
  px[k * 3 + 2] = Math.round(127.5 + gz * 127.5)
}
await sharp(px, { raw: { width: N, height: N, channels: 3 } }).png({ compressionLevel: 9 }).toFile('public/data/river.png')
console.log({ buildings: buildings.length, roads: roads.length, trees: trees.length / 2, wetCells: wet.reduce((a, b) => a + b, 0) })
