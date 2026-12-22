/* global process, URL, Image, document, Buffer, console */
// Muestras de los materiales de fábrica: las dibuja la propia app y las guarda como imágenes, así la biblioteca se abre
// sin usar la GPU. Correr después de cambiar `src/core/materials/library.ts`:
//   npx vite --port 5310 &   node tools/material-thumbs.mjs http://localhost:5310
import { createRequire } from 'node:module'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire('/')('playwright')
const url = process.argv[2] ?? 'http://localhost:5310'
const out = fileURLToPath(new URL('../public/render/library/', import.meta.url))
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await browser.newPage()
await page.goto(url)
const shots = await page.evaluate(async () => {
  const [{ MATERIAL_LIBRARY }, { thumbs, thumbId }] = await Promise.all([import('/src/core/materials/library.ts'), import('/src/render/realistic/thumbs.ts')])
  const all = []
  for (const m of MATERIAL_LIBRARY) {
    const def = { ...m, id: m.name }
    const png = await new Promise((done) => thumbs.compute(def, new Map(), done))
    const img = new Image()
    img.src = png
    await img.decode()
    const c = document.createElement('canvas')
    c.width = c.height = img.width
    c.getContext('2d').drawImage(img, 0, 0)
    all.push([thumbId(def), c.toDataURL('image/webp', 0.86)])
  }
  return all
})
mkdirSync(out, { recursive: true })
for (const f of readdirSync(out)) if (f.endsWith('.webp')) rmSync(out + f)
for (const [id, data] of shots) writeFileSync(`${out}${id}.webp`, Buffer.from(data.split(',')[1], 'base64'))
const ids = shots.map(([id]) => id).sort()
writeFileSync(fileURLToPath(new URL('../src/render/realistic/libraryThumbs.json', import.meta.url)), `${JSON.stringify(ids, null, 1)}\n`)
console.log(`${ids.length} muestras`)
await browser.close()
