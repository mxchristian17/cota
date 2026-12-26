/* global process, URL, Image, document, Buffer, console */
// Muestras de los materiales de fábrica: las dibuja la propia app y las guarda como imágenes, así la biblioteca se abre
// sin usar la GPU. Correr después de cambiar `src/core/materials/library.ts` (dibuja sólo las que faltan; `--all`, todas):
//   npx vite --port 5310 &   node tools/material-thumbs.mjs http://localhost:5310
import { createRequire } from 'node:module'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire('/')('playwright')
const all = process.argv.includes('--all')
const url = process.argv.slice(2).find((a) => a !== '--all') ?? 'http://localhost:5310'
const out = fileURLToPath(new URL('../public/render/library/', import.meta.url))
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await browser.newPage()
mkdirSync(out, { recursive: true })
await page.goto(url)
const have = all ? [] : readdirSync(out).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5))
const shots = await page.evaluate(async (have) => {
  const [{ MATERIAL_LIBRARY }, { thumbs, thumbId }] = await Promise.all([import('/src/core/materials/library.ts'), import('/src/render/realistic/thumbs.ts')])
  const list = []
  for (const m of MATERIAL_LIBRARY) {
    const def = { ...m, id: m.name }
    const id = thumbId(def)
    if (have.includes(id)) {
      list.push([id, null])
      continue
    }
    const png = await new Promise((done) => thumbs.compute(def, new Map(), done))
    const img = new Image()
    img.src = png
    await img.decode()
    const c = document.createElement('canvas')
    c.width = c.height = img.width
    c.getContext('2d').drawImage(img, 0, 0)
    list.push([id, c.toDataURL('image/webp', 0.86)])
  }
  return list
}, have)
const ids = shots.map(([id]) => id).sort()
for (const f of readdirSync(out)) if (f.endsWith('.webp') && !ids.includes(f.slice(0, -5))) rmSync(out + f)
const drawn = shots.filter(([, data]) => data)
for (const [id, data] of drawn) writeFileSync(`${out}${id}.webp`, Buffer.from(data.split(',')[1], 'base64'))
writeFileSync(fileURLToPath(new URL('../src/render/realistic/libraryThumbs.json', import.meta.url)), `${JSON.stringify(ids, null, 1)}\n`)
console.log(`${ids.length} muestras, ${drawn.length} dibujadas`)
await browser.close()
