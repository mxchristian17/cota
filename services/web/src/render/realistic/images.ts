import type { DocumentModel } from '../../core/document/DocumentModel'
import { imagesUsed } from '../../core/materials/material'
import type { PackedHdr } from './hdri'
import type { Pixels } from './types'

/** Una textura no gana nada con más que esto y ocupa cuatro veces la memoria por cada duplicación. */
let maxSide = 4096
const cache = new Map<string, Promise<Pixels | null>>()

/** Lado máximo de una imagen en este equipo. */
export function limitImages(side: number): void {
  if (side !== maxSide) cache.clear()
  maxSide = side
}

async function decode(src: string, most = maxSide): Promise<Pixels | null> {
  try {
    // Con un elemento de imagen: la política de seguridad de la página no deja leer un `data:` con `fetch`.
    const bmp = new Image()
    bmp.src = src
    await bmp.decode()
    const k = Math.min(1, most / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bmp.width * k))
    c.height = Math.max(1, Math.round(bmp.height * k))
    const q = c.getContext('2d', { willReadFrequently: true })!
    q.drawImage(bmp, 0, 0, c.width, c.height)
    return { width: c.width, height: c.height, data: q.getImageData(0, 0, c.width, c.height).data }
  } catch {
    return null
  }
}

/** El HDRI con que se ilumina el dibujo, a tamaño completo: achicarlo antes de juntar sus dos partes apagaría el sol. */
export async function loadSky(doc: DocumentModel): Promise<PackedHdr | undefined> {
  const { lighting, envImage } = doc.renderSetup
  const e = lighting === 'image' ? doc.environments.find((x) => x.id === envImage) : undefined
  if (!e) return undefined
  // De a una: las dos juntas son lo más pesado que se lee.
  const color = await decode(e.color, 16384)
  const gain = await decode(e.gain, 16384)
  return color && gain ? { color, gain, stops: e.stops } : undefined
}

/** Lee las imágenes que usan los materiales del dibujo. Una que no se puede leer se saltea. */
export async function loadImages(doc: DocumentModel): Promise<Map<string, Pixels>> {
  const out = new Map<string, Pixels>()
  await Promise.all(
    [...imagesUsed(doc.materials)].map(async (key) => {
      const src = doc.texture(key)
      if (!src?.startsWith('data:')) return
      let p = cache.get(src)
      if (!p) cache.set(src, (p = decode(src)))
      const px = await p
      if (px) out.set(key, px)
    }),
  )
  return out
}
