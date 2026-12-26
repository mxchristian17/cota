import { useEffect, useState, type RefObject } from 'react'
import { useStore } from '../../store/store'
import { useRender } from '../../store/render'
import { MODEL_TAB } from '../../core/document/DocumentModel'
import { unitToMm } from '../../core/layout/scale'
import { loadImages } from '../../render/realistic/images'
import { SceneLayer } from '../../render/scene/SceneLayer'
import { sourceOf } from '../../render/realistic/convert'
import { pickedTriangles } from '../../render/faceLooks'
import { touchConfig } from '../../render/touchGesture'
import type { Viewport } from '../../render/Viewport'
import { addCamera, addLight, byPart, patchCamera, pickFace, pickNothing, setSetup } from './actions'
import { cameraRoute, keySun, shotNow } from './animation'
import { current, dragMapping, mappingPicked, undragMapping } from './mapping'

const mm = (): number => unitToMm(useStore.getState().doc.units)

/**
 * El visor del modelo dentro de la vista de Render: el mismo, no una copia. Se ubica en el centro, muestra los
 * materiales y suma cámaras y luces; al salir, todo vuelve a como estaba.
 */
export function useSceneViewport(stage: RefObject<HTMLElement | null>): { viewport: Viewport | null; layer: SceneLayer | null } {
  const inModel = useStore((s) => s.doc.activeTab === MODEL_TAB)
  const active = useStore((s) => s.activeViewport)
  const version = useStore((s) => s.version)
  const viewport = inModel && active?.kind === 'model' ? active : null
  const [layer, setLayer] = useState<SceneLayer | null>(null)

  // Desde una lámina, la escena es la del modelo.
  useEffect(() => {
    if (!inModel) useStore.getState().setActiveTab(MODEL_TAB)
  }, [inModel])

  useEffect(() => {
    const box = stage.current
    if (!viewport || !box) return
    const undock = dock(viewport, box)
    const before = { cam: viewport.getCamera(), record: viewport.onViewRecorded, touch: touchConfig.mode }
    // Girar la vista acá no deja pasos de deshacer: se mezclaban con los de la escena.
    viewport.onViewRecorded = null
    touchConfig.mode = 'mobile'
    viewport.setSceneMode(true)
    viewport.setVisualStyle('shaded')
    viewport.setMode('persp')
    // En planta no se ve ninguna altura: se arranca de tres cuartos. El encuadre, con el visor ya en su lugar.
    const plan = viewport.isPlanView()
    if (plan) viewport.setViewDir(-2.15, 0.4)
    const settle = requestAnimationFrame(() => requestAnimationFrame(() => plan && !useRender.getState().looking && viewport.zoomExtents()))
    const r = useRender.getState
    const l = new SceneLayer(viewport, {
      setup: () => useStore.getState().animSetup(),
      photo: () => {
        const { doc } = useStore.getState()
        const { lighting, envImage } = doc.renderSetup
        return lighting === 'image' ? doc.environments.find((e) => e.id === envImage) : undefined
      },
      mm,
      pick: () => r().pick,
      setPick: (p) => {
        pickNothing()
        r().setPick(p)
      },
      save: (kind, patch) => patch.sunAzimuth !== undefined && patch.sunElevation !== undefined && keySun(patch.sunAzimuth, patch.sunElevation) ? undefined : setSetup(kind, patch, false, kind === 'camera' && r().looking ? null : undefined),
      placing: () => r().placing,
      aiming: (on) => r().aiming !== on && r().set({ aiming: on }),
      place: (kind, position, target) => {
        r().set({ placing: null, aiming: false })
        const id = kind === 'camera' ? addCamera({ position, target, focalLength: 35 }) : addLight(kind, position, target, mm())
        pickNothing()
        r().setPick({ kind: kind === 'camera' ? 'camera' : 'light', id })
      },
      focusing: () => r().focusing,
      focus: (p) => {
        const pick = r().pick
        const id = pick.kind === 'camera' ? pick.id : useStore.getState().doc.renderSetup.activeCamera
        if (id) patchCamera(id, { focus: p })
        r().set({ focusing: false })
      },
      picksFaces: () => r().by === 'face',
      pickFace,
      looking: () => r().looking,
      look: (id) => r().set({ looking: id }),
      shot: () => (r().looking ? null : shotNow()),
      route: () => (r().timeline ? cameraRoute() : null),
      mapping: () => {
        const map = r().mapping ? current() : null
        return map && { map, mode: r().gizmo }
      },
      mapPick: () => r().mapPick,
      mapPicked: mappingPicked,
      remap: dragMapping,
      unmap: undragMapping,
    })
    setLayer(l)
    const offFrames = useStore.subscribe((s, was) => {
      if (s.anim.t !== was.anim.t || s.anim.previewing !== was.anim.previewing || s.anim.id !== was.anim.id) l.refresh()
    })
    const offMap = useRender.subscribe((s, was) => {
      if (s.mapping !== was.mapping || s.gizmo !== was.gizmo || s.mapPick !== was.mapPick || s.faces !== was.faces) l.refresh()
    })
    return () => {
      offFrames()
      offMap()
      cancelAnimationFrame(settle)
      l.dispose()
      setLayer(null)
      viewport.setPaint(null)
      viewport.setLens(null)
      viewport.setSceneMode(false)
      viewport.setCamera(before.cam)
      viewport.setVisualStyle(useStore.getState().visualStyle)
      viewport.onViewRecorded = before.record
      touchConfig.mode = before.touch
      undock()
    }
  }, [viewport, stage])

  // Los materiales del dibujo, a la vista.
  useEffect(() => {
    if (!viewport) return
    let live = true
    const { doc } = useStore.getState()
    void loadImages(doc).then((images) => live && viewport.setPaint({ materials: doc.materials, images, mm: mm() }))
    return () => {
      live = false
    }
  }, [viewport, version])

  // Las caras elegidas, resaltadas.
  const faces = useRender((s) => s.faces)
  useEffect(() => {
    if (!viewport || !faces.length) return
    const { doc } = useStore.getState()
    const tris = [...byPart(faces)].flatMap(([id, picks]) => {
      const e = doc.getEntity(id)
      const soup = e?.type === 'SOLID3D' ? sourceOf(e) : null
      return soup && e?.type === 'SOLID3D' ? pickedTriangles(e.props, soup, picks) : []
    })
    viewport.markFaces(tris)
    return () => viewport.markFaces([])
  }, [viewport, faces, version])

  // Mirar por una cámara y volver a donde se estaba.
  const looking = useRender((s) => s.looking)
  useEffect(() => {
    if (!viewport || !layer || !looking) return
    // La vista de una animación y la de una cámara no conviven.
    useStore.getState().animStop()
    const before = viewport.getCamera()
    layer.refresh()
    return () => {
      layer.flush()
      viewport.setLens(null)
      viewport.setCamera(before)
      layer.left()
    }
  }, [viewport, layer, looking])
  return { viewport, layer }
}

/** Lleva el panel del visor sobre `box`, por encima del resto de la app, que deja de recibir foco. */
function dock(viewport: Viewport, box: HTMLElement): () => void {
  const pane = viewport.host
  const grid = pane.closest<HTMLElement>('.viewport')
  if (!grid) return () => {}
  const place = (): void => {
    const r = box.getBoundingClientRect()
    const v = { x: r.left, y: r.top, w: r.width, h: r.height }
    for (const [k, n] of Object.entries(v)) document.body.style.setProperty(`--rv-${k}`, `${n}px`)
  }
  place()
  const ro = new ResizeObserver(place)
  ro.observe(box)
  window.addEventListener('resize', place)
  document.body.classList.add('rv-open')
  pane.classList.add('rv-pane')
  const quiet: Element[] = []
  for (let el: Element | null = grid; el && el.id !== 'root' && el !== document.body; el = el.parentElement)
    for (const s of el.parentElement?.children ?? [])
      if (s !== el && !s.hasAttribute('inert')) {
        s.setAttribute('inert', '')
        quiet.push(s)
      }
  return () => {
    ro.disconnect()
    window.removeEventListener('resize', place)
    document.body.classList.remove('rv-open')
    pane.classList.remove('rv-pane')
    for (const s of quiet) s.removeAttribute('inert')
  }
}
