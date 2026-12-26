import { useEffect, useRef, useState } from 'react'
import type { PartRecipe } from '../../core/document/types'
import { designation } from '../../core/parts/library'

/** Imagen de una pieza; se pide cuando entra en pantalla y deja la anterior hasta que la nueva está. */
export function PartThumb({ recipe, width, height, className = '' }: { recipe: PartRecipe; width: number; height: number; className?: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const name = designation(recipe)
  useEffect(() => {
    let on = true
    const ask = (): void => {
      void import('../../render/partThumb').then(({ partThumb }) => partThumb(recipe, width, height, () => on)).then((u) => on && u && setUrl(u), () => {})
    }
    const seen = new IntersectionObserver((e) => {
      if (!e.some((x) => x.isIntersecting)) return
      seen.disconnect()
      ask()
    })
    if (box.current) seen.observe(box.current)
    return () => {
      on = false
      seen.disconnect()
    }
    // La receta se compara por su designación: el objeto es nuevo en cada dibujado.
  }, [name, width, height])
  return (
    <span className={`pt-thumb ${className}`} ref={box} style={{ aspectRatio: `${width} / ${height}` }}>
      {url && <img src={url} alt="" draggable={false} />}
    </span>
  )
}
