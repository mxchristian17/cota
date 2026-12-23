/* global process, document, Buffer, console, URL, atob, ImageData */
// Entornos HDRI de fábrica: los lee y los guarda la propia app, en el formato en que quedan dentro de un dibujo. Todos
// son de Poly Haven con licencia CC0 (ver `public/render/hdri/LICENSE.txt`). Para rehacerlos:
//   npx vite --port 5310 &   node tools/hdri-library.mjs http://localhost:5310 <carpeta con los .exr>
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire('/')('playwright')
const [url, from] = process.argv.slice(2)
// Archivo de origen y brillo medio (null = el de un día de sol): de noche y nublado alumbra menos.
const LIST = { interior: ['interior', 0.5], studio: ['studio', 0.35], garden: ['forest', null], morning: ['sunrise', null], sunset: ['sunset', 0.45], overcast: ['city', 0.45], night: ['night', 0.1] }
const out = fileURLToPath(new URL('../public/render/hdri/', import.meta.url))
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto(url)
for (const [name, [file, level]] of Object.entries(LIST)) {
  const r = await page.evaluate(
    async ([b64, light]) => {
      const { decodeHdr, mainLight, packHdr, shrink } = await import('/src/render/realistic/hdri.ts')
      const img = shrink(await decodeHdr(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer), 2048)
      const p = packHdr(img, light ?? undefined)
      const url = (px, type, q, w = px.width) => {
        const c = document.createElement('canvas')
        c.width = px.width
        c.height = px.height
        c.getContext('2d').putImageData(new ImageData(px.data, px.width, px.height), 0, 0)
        if (w === px.width) return c.toDataURL(type, q)
        const t = document.createElement('canvas')
        t.width = w
        t.height = w / 2
        t.getContext('2d').drawImage(c, 0, 0, w, w / 2)
        return t.toDataURL(type, q)
      }
      // La miniatura, con la luz de un día cualquiera: la de la noche también se tiene que ver.
      const view = packHdr(img, 0.45)
      return { json: { width: img.width, height: img.height, color: url(p.color, 'image/jpeg', 0.92), gain: url(p.gain, 'image/png'), stops: p.stops, light: mainLight(img) }, thumb: url(view.color, 'image/jpeg', 0.82, 320) }
    },
    [readFileSync(`${from}/${file}.exr`).toString('base64'), level],
  )
  writeFileSync(`${out}${name}.json`, JSON.stringify(r.json))
  writeFileSync(`${out}${name}.jpg`, Buffer.from(r.thumb.split(',')[1], 'base64'))
  console.log(name, r.json.width, r.json.stops.toFixed(1), r.json.light, `${Math.round(JSON.stringify(r.json).length / 1024)} KB`)
}
await browser.close()
