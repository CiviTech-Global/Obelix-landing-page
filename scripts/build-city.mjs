/**
 * Builds public/data/city.json and public/data/river.png from OpenStreetMap.
 *   node scripts/build-city.mjs [cached-overpass.json]
 * Coordinates: metres, origin at Obélix's OSM node, +x east, +z south.
 * Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs'
import sharp from 'sharp'

const LAT0 = 41.8949375, LON0 = -87.6387433
const BOX = '41.8755,-87.6500,41.9035,-87.6085'
const QUERY = `[out:json][timeout:90];(
way["building"](${BOX});way["building:part"](${BOX});relation["building"](${BOX});
way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified)$"](${BOX});
way["railway"~"^(subway|light_rail)$"](${BOX});
way["leisure"~"^(park|garden|pitch)$"](${BOX});way["natural"="beach"](${BOX});
relation["natural"="water"]["water"~"river|canal|harbour"](${BOX});way["natural"="water"](${BOX});
node["natural"="tree"](${BOX}););out body geom;
rel["name"="Lake Michigan"]["natural"="water"];way(r)(41.870,-87.6500,41.910,-87.59);out body geom;`

const cached = process.argv[2]
const osm = cached
  ? JSON.parse(fs.readFileSync(cached, 'utf8'))
  : await (await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'osm-extract-script/1.0' }, body: new URLSearchParams({ data: QUERY }) })).json()

const kx = 111320 * Math.cos((LAT0 * Math.PI) / 180), kz = 111070
const project = (p) => [(p.lon - LON0) * kx, -(p.lat - LAT0) * kz]
const dm = (v) => Math.round(v * 10)
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : undefined }
const hash = (n) => { const s = Math.sin((n % 1e6) * 12.9898) * 43758.5453; return s - Math.floor(s) }
const area = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1] }, 0) / 2)
const mid = (r) => r.reduce((a, p) => [a[0] + p[0] / r.length, a[1] + p[1] / r.length], [0, 0])
const inside = (r, x, y) => {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c
  return c
}
/** Joins open ways end to end into the longest possible chains. */
const chain = (ways, tol = 1.5) => {
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < tol
  const left = ways.map((w) => [...w]), out = []
  while (left.length) {
    let c = left.shift(), grew = true
    while (grew) {
      grew = false
      for (let i = 0; i < left.length; i++) {
        const w = left[i], s = c[0], e = c[c.length - 1]
        if (near(e, w[0])) c = [...c, ...w.slice(1)]
        else if (near(e, w[w.length - 1])) c = [...c, ...w.reverse().slice(1)]
        else if (near(s, w[w.length - 1])) c = [...w, ...c.slice(1)]
        else if (near(s, w[0])) c = [...w.reverse(), ...c.slice(1)]
        else continue
        left.splice(i, 1); grew = true; break
      }
    }
    out.push(c)
  }
  return out
}
/** Drops vertices that sit on a straight line. */
const simplify = (r, tol = 0.25) => r.length < 5 ? r : r.filter((p, i) => {
  const a = r[(i + r.length - 1) % r.length], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1])
  return L < 0.01 || Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L > tol
})

// ---- Buildings. Styles: 0 brick, 1 limestone, 2 concrete, 3 dark steel, 4 mirror glass, 5 pinstripe, 6 metal, 7 braced tower
const NAMED = { 'Merchandise Mart': { h: 90, style: 1, col: 0xeda }, 'Reid-Murdoch Center': { h: 34, style: 0, col: 0xa53 }, 'Aon Center': { style: 5, col: 0xeee }, 'Tribune Tower': { h: 120, style: 1, col: 0xdcb }, 'Wrigley Building': { h: 78, style: 1, col: 0xfff }, '333 Wacker Drive': { style: 4, col: 0x7cb }, '330 North Wabash': { style: 3, col: 0x222 }, 'Richard J. Daley Center': { style: 3, col: 0x643 }, 'Chicago Board of Trade Building': { style: 1, col: 0xdcb }, '77 West Wacker': { style: 4, col: 0xacd } }
const CSS = { black: 0x222, white: 0xfff, beige: 0xeda, tan: 0xdb9, grey: 0x999, gray: 0x999, lightgrey: 0xddd, brown: 0x854, red: 0xa43 }
const colour = (s) => { if (!s) return; if (CSS[s.toLowerCase()]) return CSS[s.toLowerCase()]; const m = /^#([0-9a-f]{6})$/i.exec(s); if (m) return parseInt(m[1][0] + m[1][2] + m[1][4], 16) }
const PICK = { 0: [0xa54, 0xb65, 0x954, 0xc86, 0xda8, 0x843], 1: [0xeda, 0xedc, 0xdcb, 0xfed, 0xecb], 2: [0xddc, 0xedd, 0xccb, 0xfee, 0xdba], 3: [0x333, 0x432, 0x344], 4: [0x7ac, 0x8bc, 0x6ab, 0x9cc, 0x7bb, 0x59b] }
const styleOf = (t, h, r) => {
  const m = t['building:material'] ?? ''
  if (/glass|mirror/.test(m)) { const c = colour(t['building:colour']); return c !== undefined && (c >> 8) + ((c >> 4) & 15) + (c & 15) < 15 ? 3 : 4 }
  if (/brick/.test(m)) return 0
  if (/stone|masonry|granite|marble|terracotta/.test(m)) return 1
  if (/concrete|cement|plaster|stucco/.test(m)) return 2
  if (/metal|steel/.test(m)) return 6
  if (h > 90) return r < 0.34 ? 4 : r < 0.62 ? 2 : r < 0.84 ? 1 : 3
  if (h > 28) return r < 0.3 ? 0 : r < 0.55 ? 1 : r < 0.8 ? 2 : 4
  return r < 0.62 ? 0 : r < 0.82 ? 1 : 2
}
const raw = []
const roads = [], rails = [], parks = [], beaches = [], trees = [], bridgeWays = []
const WIDTH = { motorway: 16, trunk: 16, primary: 15, secondary: 13, tertiary: 11 }
for (const e of osm.elements) {
  const t = e.tags ?? {}
  if (t.building || t['building:part']) {
    if (/underground|roof|bridge/.test(t.location ?? '') || num(t.layer) < 0 || t.building === 'roof') continue
    const rings = e.type === 'way' ? [e.geometry.map(project)] : chain(e.members.filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry.map(project)))
    for (const r of rings) {
      const ring = simplify(r.slice(0, -1))
      if (ring.length < 3) continue
      const a = area(ring), [x, z] = mid(ring), r01 = hash(e.id), nm = NAMED[t.name] ?? {}
      if (inside(ring, 0, 0)) continue // Obélix's own building is modelled by hand
      if (Math.hypot(x - 850, z - 747) < 24 || Math.hypot(x - 796, z - 775) < 24) continue // Marina City too
      if (Math.hypot(x - 1296, z + 430) < 48 && a < 5200 && (num(t.height) ?? 0) > 300) continue // and the Hancock
      const lv = num(t['building:levels'])
      const h = nm.h ?? (num(t.height) || (lv ? lv * 3.3 + 1.2 : 6 + r01 * 8 + Math.min(a / 400, 9)))
      const base = num(t.min_height) ?? (num(t['building:min_level']) ?? 0) * 3.3
      if (h - base < 0.5 || (a < 45 && h < 30)) continue
      const style = nm.style ?? styleOf(t, h, r01), pk = PICK[style] ?? [0xccc]
      raw.push({ ring, a, x, z, h, base, style, col: nm.col ?? colour(t['building:colour']) ?? pk[Math.floor(hash(e.id * 1.7 + 3) * pk.length)], part: !!t['building:part'] })
    }
  } else if (e.type === 'way' && t.highway && e.geometry) {
    if (t.tunnel || num(t.layer) < 0 || /Lower /.test(t.name ?? '')) continue
    const p = e.geometry.map(project), w = WIDTH[t.highway] ?? 9
    roads.push([w, ...p.flatMap(([x, z]) => [dm(x), dm(z)])]); bridgeWays.push([w, p])
  } else if (e.type === 'way' && t.railway && t.bridge && e.geometry && t.service !== 'crossover') rails.push(e.geometry.map(project))
  else if (e.type === 'way' && t.leisure && e.geometry) { const r = simplify(e.geometry.map(project).slice(0, -1), 0.5); if (r.length > 2 && area(r) > 120) parks.push(r.flatMap(([x, z]) => [dm(x), dm(z)])) }
  else if (e.type === 'way' && t.natural === 'beach') beaches.push(e.geometry.map(project).slice(0, -1).flatMap(([x, z]) => [dm(x), dm(z)]))
  else if (e.type === 'node' && t.natural === 'tree') { const [x, z] = project(e); trees.push(dm(x), dm(z)) }
}
// an outline whose parts are mapped is only a label for them
const parts = raw.filter((b) => b.part), grid = new Map()
for (const p of parts) { const k = `${Math.floor(p.x / 200)},${Math.floor(p.z / 200)}`; grid.set(k, [...(grid.get(k) ?? []), p]) }
const buildings = raw.filter((b) => {
  if (b.part) return true
  let s = 0
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of grid.get(`${Math.floor(b.x / 200) + i},${Math.floor(b.z / 200) + j}`) ?? []) if (p.base < 12 && inside(b.ring, p.x, p.z)) s += p.a
  return s < b.a * 0.45
}).map((b) => [dm(b.h), dm(b.base), b.style, b.col, ...b.ring.flatMap(([x, z]) => [dm(x), dm(z)])])

// ---- Water: raster mask -> signed distance -> potential flow (Laplace, no-flux banks)
const N = 720, HALF = 1800, CX = 800, CZ = 600, cell = (2 * HALF) / N
const ix = (x) => Math.floor((x - CX + HALF) / cell), iz = (z) => Math.floor((z - CZ + HALF) / cell)
const river = new Uint8Array(N * N), harbour = new Uint8Array(N * N), quays = []
for (const e of osm.elements) {
  if (e.tags?.natural !== 'water' || !['river', 'canal', 'harbour'].includes(e.tags.water)) continue
  const into = e.tags.water === 'harbour' ? harbour : river
  const ps = e.type === 'relation' ? e.members.filter((m) => m.geometry).map((m) => m.geometry.map(project)) : [e.geometry.map(project)]
  quays.push(...ps)
  const segs = ps.flatMap((p) => p.slice(1).map((q, i) => [...p[i], ...q])).filter((s) => s[1] !== s[3])
  for (let j = 0; j < N; j++) {
    const z = CZ - HALF + (j + 0.5) * cell
    const xs = segs.filter((s) => s[1] > z !== s[3] > z).map((s) => s[0] + ((z - s[1]) / (s[3] - s[1])) * (s[2] - s[0])).sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - CX + HALF) / cell - 0.5)); i < N && CX - HALF + (i + 0.5) * cell < xs[k + 1]; i++) into[j * N + i] = 1
  }
}
// the lake: flood in from the east, stopping at the mapped shoreline
const wall = new Uint8Array(N * N)
for (const e of osm.elements) {
  if (e.type !== 'way' || !e.geometry || (e.tags && (e.tags.building || e.tags['building:part'] || e.tags.highway || e.tags.railway || e.tags.leisure || e.tags.natural === 'beach' || e.tags.natural === 'water'))) continue
  const p = e.geometry.map(project); quays.push(p)
  for (let i = 1; i < p.length; i++) { const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); for (let s = 0; s <= L; s += 1.2) { const a = ix(p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * s) / L), b = iz(p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * s) / L); if (a >= 0 && b >= 0 && a < N && b < N) wall[b * N + a] = 1 } }
}
const lake = new Uint8Array(N * N), stack = []
for (let j = 40; j < 200; j++) stack.push(j * N + N - 1)
while (stack.length) { const k = stack.pop(); if (lake[k] || wall[k] || river[k]) continue; lake[k] = 1; const i = k % N, j = (k / N) | 0; if (i) stack.push(k - 1); if (i < N - 1) stack.push(k + 1); if (j) stack.push(k - N); if (j < N - 1) stack.push(k + N) }
// beyond the southern breakwater it is open lake again
for (let j = 0; j < N; j++) for (let i = N - 1; i >= 0 && CZ - HALF + j * cell > 780; i--) { const k = j * N + i; if (wall[k] || harbour[k]) break; lake[k] = 1 }
for (let k = 0; k < N * N; k++) lake[k] |= harbour[k]
const wet = river.map((v, k) => v | lake[k])
const R = 6, sd = new Float32Array(N * N)
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const me = wet[j * N + i]; let d = R
  for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < N && y < N && wet[y * N + x] !== me) d = Math.min(d, Math.hypot(a, b) - 0.5) }
  sd[j * N + i] = me ? d : -d
}
const phi = new Float32Array(N * N).fill(0.5), cells = []
for (let k = 0; k < N * N; k++) if (river[k]) cells.push(k)
for (const k of cells) { const j = (k / N) | 0; phi[k] = 1 - j / N }
for (let it = 0; it < 4000; it++) for (const k of cells) {
  const i = k % N, j = (k / N) | 0
  if (((i + j + it) & 1) || j === 0 || j === N - 1) continue
  let s = 0, n = 0
  for (const [q, ok] of [[k - 1, i > 0], [k + 1, i < N - 1], [k - N, true], [k + N, true]]) if (ok && wet[q]) { s += river[q] ? phi[q] : 1; n++ }
  if (n) phi[k] += 1.92 * (s / n - phi[k])
}
const px = Buffer.alloc(N * N * 3)
for (let k = 0; k < N * N; k++) {
  const i = k % N, j = (k / N) | 0; let gx = 0, gz = 0
  if (river[k]) {
    const at = (a, b) => { const q = Math.min(N - 1, Math.max(0, b)) * N + Math.min(N - 1, Math.max(0, a)); return river[q] ? phi[q] : phi[k] }
    gx = at(i - 1, j) - at(i + 1, j); gz = at(i, j - 1) - at(i, j + 1); const l = Math.hypot(gx, gz) || 1; gx /= l; gz /= l
  } else if (lake[k]) { gx = -0.35; gz = 0.2 }
  px[k * 3] = Math.round(127.5 + (sd[k] / R) * 127.5); px[k * 3 + 1] = Math.round(127.5 + gx * 127.5); px[k * 3 + 2] = Math.round(127.5 + gz * 127.5)
}
await sharp(px, { raw: { width: N, height: N, channels: 3 } }).png({ compressionLevel: 9 }).toFile('public/data/river.png')

// ---- Quay walls, oriented so the water is on the left; bridges where a road crosses the river
const isWet = (x, z) => { const a = ix(x), b = iz(z); return a >= 0 && b >= 0 && a < N && b < N && wet[b * N + a] === 1 }
const quayOut = []
for (const p0 of quays) {
  const p = p0.filter((q, i) => i === 0 || i === p0.length - 1 || Math.hypot(q[0] - p0[i - 1][0], q[1] - p0[i - 1][1]) > 1.2)
  let run = []
  const flush = () => { if (run.length > 3) quayOut.push(run); run = [] }
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i], L = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / L, nz = (bx - ax) / L, mx = (ax + bx) / 2, mz = (az + bz) / 2
    const l = isWet(mx + nx * 7, mz + nz * 7), r = isWet(mx - nx * 7, mz - nz * 7)
    if (l === r || Math.abs(mx - CX) > HALF || Math.abs(mz - CZ) > HALF) { flush(); continue }
    const s = l ? 1 : -1
    if (!run.length) run = [s, dm(ax), dm(az)]; else if (run[0] !== s) { flush(); run = [s, dm(ax), dm(az)] }
    run.push(dm(bx), dm(bz))
  }
  flush()
}
const spans = []
const cross = (w, p, kind) => {
  const pts = []
  for (let i = 1; i < p.length; i++) { const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); for (let s = 0; s < L; s += 2) pts.push([p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * s) / L, p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * s) / L]) }
  let a = -1
  pts.forEach((q, i) => {
    const k = iz(q[1]) * N + ix(q[0]), on = river[k] === 1
    if (on && a < 0) a = i
    if (a >= 0 && (!on || i === pts.length - 1)) { const A = pts[Math.max(0, a - 1)], B = q, L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L > 24 && L < 150 && (i - a) * 2 < L * 1.2) spans.push([kind, dm(w), dm(A[0]), dm(A[1]), dm(B[0]), dm(B[1])]); a = -1 }
  })
}
for (const [w, p] of bridgeWays) cross(w, p, 0)
const tracks = chain(rails, 2.5).filter((c) => c.length > 3).map((c) => simplify(c, 0.15)).sort((a, b) => b.length - a.length)
const len = (c) => c.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - c[i][0], q[1] - c[i][1]), 0)
for (const c of tracks) cross(8, c, 1)
// straight runs of street long enough to carry traffic, and the boat channel down the main stem
const lanes = []
for (const w of [16, 15, 13, 11, 9]) for (const c of chain(bridgeWays.filter((b) => b[0] === w).map((b) => b[1]), 1)) {
  let a = 0
  for (let i = 1; i < c.length; i++) {
    const end = i === c.length - 1, dir = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]), turn = end ? 9 : Math.abs(Math.atan2(Math.sin(dir(c[i], c[i + 1]) - dir(c[a], c[i])), Math.cos(dir(c[i], c[i + 1]) - dir(c[a], c[i]))))
    if (turn > 0.07) { if (Math.hypot(c[i][0] - c[a][0], c[i][1] - c[a][1]) > 110) lanes.push([w, dm(c[a][0]), dm(c[a][1]), dm(c[i][0]), dm(c[i][1])]); a = i }
  }
}
const channel = []
for (let x = 190; x < 2050; x += 40) {
  const zs = []; for (let z = 560; z < 960; z += 4) if (river[iz(z) * N + ix(x)]) zs.push(z)
  // follow the widest run: slips and basins are narrower
  let best = [], run = []; for (const z of zs) { if (run.length && z - run[run.length - 1] > 5) run = []; run.push(z); if (run.length > best.length) best = [...run] }
  if (best.length) channel.push(dm(x), dm((best[0] + best[best.length - 1]) / 2))
}
// street lamps on alternating kerbs
const lamps = []
for (const [w, p] of bridgeWays) {
  let s = 9, side = 1
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i], L = Math.hypot(bx - ax, bz - az)
    for (; s < L; s += 27, side = -side) { const o = (w / 2 + 1.2) * side, x = ax + ((bx - ax) * s) / L - ((bz - az) / L) * o, z = az + ((bz - az) * s) / L + ((bx - ax) / L) * o; if (!isWet(x, z)) lamps.push(dm(x), dm(z)) }
    s -= L
  }
}
fs.writeFileSync('public/data/city.json', JSON.stringify({ buildings, lamps, lanes, channel, roads, trees, parks, beaches, quays: quayOut, spans, rails: tracks.filter((c) => len(c) > 120).map((c) => c.flatMap(([x, z]) => [dm(x), dm(z)])) }))
console.log({ buildings: buildings.length, verts: buildings.reduce((a, b) => a + (b.length - 4) / 2, 0), roads: roads.length, trees: trees.length / 2, lamps: lamps.length / 2, lanes: lanes.length, channel: channel.length / 2, parks: parks.length, quays: quayOut.length, spans: spans.length, rails: tracks.map((c) => Math.round(len(c))).slice(0, 8), river: cells.length, lake: lake.reduce((a, b) => a + b, 0), kb: Math.round(fs.statSync('public/data/city.json').size / 1024) })
