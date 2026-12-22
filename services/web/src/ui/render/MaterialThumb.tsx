import { useEffect, useState } from 'react'
import { useStore } from '../../store/store'
import { MATERIAL_DEFAULTS, type MaterialDef } from '../../core/materials/types'
import { thumbs } from '../../render/realistic/thumbs'
import { loadImages } from '../../render/realistic/images'

/** Muestra de un material; mientras se calcula, su color. */
export function MaterialThumb({ def, size = 56 }: { def: MaterialDef | undefined; size?: number }) {
  const m = def ?? { id: '', name: '' }
  const key = thumbs.key(m)
  const [shot, setShot] = useState<{ key: string; url: string } | null>(null)
  useEffect(() => {
    let off: (() => void) | null = null
    let live = true
    const images = Object.values(m.maps ?? {}).some((t) => t && 'image' in t) ? loadImages(useStore.getState().doc) : Promise.resolve(new Map())
    void images.then((px) => {
      if (live) off = thumbs.get(m, px, (url) => setShot({ key, url }))
    })
    return () => {
      live = false
      off?.()
    }
    // `key` resume todo lo que se ve del material.
  }, [key])
  const url = shot?.key === key ? shot.url : thumbs.cached(m)
  return (
    <span className="rv-thumb" style={{ width: size, height: size, background: m.color ?? MATERIAL_DEFAULTS.color }}>
      {/* La muestra anterior queda a la vista mientras se calcula la nueva: sin parpadeo al arrastrar. */}
      {(url ?? shot?.url) && <img src={url ?? shot?.url} alt="" draggable={false} loading="lazy" />}
    </span>
  )
}
