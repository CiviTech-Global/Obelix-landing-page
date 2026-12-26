/**
 * Packs the path-traced bakes for the browser.
 *   node scripts/pack-light.mjs <city.png> <room.png>
 * public/data/light.webp: red = sqrt of traced sky light at street level, green = sqrt of street-lamp light,
 * summed over every lamp with inverse-square falloff. public/data/room-light.webp: floor | ceiling.
 */
import fs from 'node:fs'
import sharp from 'sharp'
const [, , cityPng, roomPng] = process.argv
const N = 1024, HALF = 1800, CX = 800, CZ = 600, cell = (2 * HALF) / N
const sky = await sharp(cityPng).removeAlpha().resize(N, N).raw().toBuffer(), out = Buffer.alloc(N * N * 3)
const { lamps } = JSON.parse(fs.readFileSync('public/data/city.json', 'utf8')), E = new Float32Array(N * N), H = 6.4, R = 14
for (let k = 0; k < lamps.length; k += 2) {
  const u = (lamps[k] / 10 - CX + HALF) / cell, v = (lamps[k + 1] / 10 - CZ + HALF) / cell
  for (let j = Math.floor(v) - R; j <= v + R; j++) for (let i = Math.floor(u) - R; i <= u + R; i++) {
    if (i < 0 || j < 0 || i >= N || j >= N) continue
    const d2 = ((i + 0.5 - u) ** 2 + (j + 0.5 - v) ** 2) * cell * cell + H * H
    E[j * N + i] += (H / Math.sqrt(d2)) * (H * H) / d2 // cosine at the ground, over distance squared
  }
}
for (let k = 0; k < N * N; k++) { out[k * 3] = sky[k * 3]; out[k * 3 + 1] = 255 * Math.min(1, Math.sqrt(E[k] / 1.6)) }
await sharp(out, { raw: { width: N, height: N, channels: 3 } }).webp({ quality: 82 }).toFile('public/data/light.webp')
await sharp(roomPng).removeAlpha().blur(1.1).webp({ quality: 90 }).toFile('public/data/room-light.webp')
console.log(['light', 'room-light'].map((f) => `${f} ${Math.round(fs.statSync(`public/data/${f}.webp`).size / 1024)} KB`).join(', '))
