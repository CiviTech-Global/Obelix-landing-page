/** Resizes the source photography in assets/photos into web-ready WebP in public/photos. */
import fs from 'node:fs'
import sharp from 'sharp'
const PICK = { soup: '01', escargots: '08', wellington: '18', duck: '30', pancake: '22', pithivier: '21' }
fs.mkdirSync('public/photos', { recursive: true })
await Promise.all(Object.entries(PICK).map(([name, id]) => {
  let s = sharp(`assets/photos/obelix-${id}.jpg`)
  s = s.resize(720, 900, { fit: 'cover', position: 'centre', kernel: 'lanczos3' })
  return s.sharpen({ sigma: 0.7 }).webp({ quality: 82 }).toFile(`public/photos/${name}.webp`)
}))
console.log('photos done')
