import type { LabelTag, LengthUnit, Location, OcctKernel, ShapeHandle } from 'occt-wasm'
import type { BrepSource, SolidProps } from '../document/types'
import type { Affine } from '../geom/affine'
import { brepOfSolid } from '../occt/occtEval'
import type { Rgb, StepAssembly, StepTreeSolid } from './stepTree'

/** Un sólido del dibujo para el STEP: su árbol (en el mundo), un nombre y su color (0–1). */
export interface StepSolid {
  props: SolidProps
  name: string
  color?: [number, number, number]
}

/**
 * STEP (AP214) de unos sólidos con sus formas exactas: cada uno una pieza con su nombre y su color, en su lugar (sin
 * ensamble). `mmPerUnit`: milímetros por unidad del dibujo (el núcleo trabaja en mm; el archivo sale en `unit`). Los
 * que el núcleo no puede armar quedan fuera y se cuentan.
 */
export function writeStepExact(
  k: OcctKernel,
  solids: StepSolid[],
  opts: { models?: Record<string, BrepSource>; unit?: LengthUnit; mmPerUnit?: number } = {},
): { step: string; written: number; failed: number } {
  // Primero los textos BREP (cada armado libera las formas anteriores del núcleo), después el documento.
  const shapes: Array<{ brep: string; s: StepSolid }> = []
  let failed = 0
  for (const s of solids) {
    try {
      shapes.push({ brep: brepOfSolid(k, s.props, { models: opts.models }).brep, s })
    } catch {
      failed++
    }
  }
  const f = opts.mmPerUnit ?? 1
  const doc = k.createXCAFDocument()
  try {
    for (const { brep, s } of shapes) {
      let shape = k.fromBREP(brep)
      if (f !== 1) shape = k.transform(shape, [f, 0, 0, 0, 0, f, 0, 0, 0, 0, f, 0])
      doc.addShape(shape, { name: s.name, ...(s.color ? { color: s.color } : {}) })
    }
    return { step: doc.exportSTEP({ unit: opts.unit ?? 'mm', schema: 'AP214' }), written: shapes.length, failed }
  } finally {
    doc.close()
  }
}

/**
 * Ubicación de un componente para el núcleo: traslación (en mm, `f` mm por unidad) y giros `rx, ry, rz` que el núcleo
 * aplica como `Rz · Ry · Rx` (medido en occt-wasm 5.17.1). `m` tiene que ser rígida (ver `isRigid`).
 */
export function locationOf(m: Affine, f = 1): Location {
  const ry = Math.atan2(-m[8], Math.hypot(m[0], m[4]))
  // Con el giro en Y a ±90° (cos = 0), X y Z giran en el mismo plano: todo el giro va en Z.
  const lock = Math.hypot(m[0], m[4]) < 1e-12
  const rx = lock ? 0 : Math.atan2(m[9], m[10])
  const rz = lock ? Math.atan2(-m[1], m[5]) : Math.atan2(m[4], m[0])
  return { tx: m[3] * f, ty: m[7] * f, tz: m[11] * f, rx, ry, rz }
}

const sameRgb = (a: Rgb | undefined, b: Rgb | undefined): boolean => (!a && !b) || (!!a && !!b && a.every((v, i) => Math.abs(v - b[i]) < 1e-9))

/**
 * STEP (AP214) de un ensamble (`stepAssemblyOf`): una pieza o un ensamble por definición, compartidos por sus
 * instancias, con nombres, colores y ubicaciones; la raíz lleva el nombre del dibujo. Un dibujo sin componentes sale
 * como antes (`writeStepExact`, cada sólido una pieza suelta). Los sólidos que el núcleo no puede armar quedan fuera y
 * se cuentan una vez por definición. `written`: sólidos en el mundo (cada instancia cuenta).
 */
export function writeStepAssembly(
  k: OcctKernel,
  a: StepAssembly,
  opts: { models?: Record<string, BrepSource>; unit?: LengthUnit; mmPerUnit?: number } = {},
): { step: string; written: number; failed: number; parts: number; instances: number } {
  if (!a.roots.length) {
    const r = writeStepExact(k, a.loose, opts)
    return { ...r, parts: r.written, instances: 0 }
  }
  // Primero los textos BREP (cada armado libera las formas anteriores del núcleo), después el documento.
  let failed = 0
  const brepOf = (s: StepTreeSolid): string | null => {
    try {
      return brepOfSolid(k, s.props, { models: opts.models }).brep
    } catch {
      failed++
      return null
    }
  }
  const own = a.defs.map((d) => d.solids.map((s) => ({ brep: brepOf(s), color: s.color })).filter((x): x is { brep: string; color: Rgb | undefined } => x.brep !== null))
  const loose = a.loose.map((s) => ({ brep: brepOf(s), color: s.color, name: s.name })).filter((x): x is { brep: string; color: Rgb | undefined; name: string } => x.brep !== null)
  const f = opts.mmPerUnit ?? 1
  const doc = k.createXCAFDocument()
  try {
    let parts = 0
    let instances = 0
    const scaled = (brep: string): ShapeHandle => {
      const s = k.fromBREP(brep)
      return f === 1 ? s : k.transform(s, [f, 0, 0, 0, 0, f, 0, 0, 0, 0, f, 0])
    }
    /** Una pieza (varios sólidos = un compuesto), con el color que comparten todos sus sólidos. null si no tiene. */
    const part = (name: string, list: Array<{ brep: string; color: Rgb | undefined }>): ShapeHandle | null => {
      if (!list.length) return null
      const shapes = list.map((x) => scaled(x.brep))
      const color = list.every((x) => sameRgb(x.color, list[0].color)) ? list[0].color : undefined
      parts++
      const label = doc.addShape(shapes.length === 1 ? shapes[0] : k.makeCompound(shapes), { name, ...(color ? { color } : {}) })
      return doc.getLabelInfo(label).shapeHandle
    }
    const shapeOf: Array<ShapeHandle | null> = []
    /** Sólidos en el mundo por cada instancia de una definición. */
    const perInstance: number[] = []
    /** Componentes de un padre (los que tienen forma), con nombre «Bloque:n». */
    const place = (parent: LabelTag, list: StepAssembly['roots']): number => {
      const seen = new Map<number, number>()
      let solids = 0
      for (const c of list) {
        const shape = shapeOf[c.def]
        if (!shape) continue
        const n = (seen.get(c.def) ?? 0) + 1
        seen.set(c.def, n)
        doc.addChild(parent, shape, { name: `${a.defs[c.def].name}:${n}`, location: locationOf(c.m, f), ...(c.color ? { color: c.color } : {}) })
        instances++
        solids += perInstance[c.def]
      }
      return solids
    }
    a.defs.forEach((d, i) => {
      const live = d.children.filter((c) => shapeOf[c.def])
      if (!live.length) {
        shapeOf[i] = part(d.name, own[i])
        perInstance[i] = own[i].length
        return
      }
      // Un ensamble de XCAF no lleva geometría propia: los sólidos del bloque van en una pieza con su mismo nombre.
      const label = doc.addShape(k.makeCompound([]), { name: d.name })
      const body = part(d.name, own[i])
      if (body) {
        doc.addChild(label, body, { name: d.name })
        instances++
      }
      perInstance[i] = own[i].length + place(label, live)
      shapeOf[i] = doc.getLabelInfo(label).shapeHandle
    })
    const root = doc.addShape(k.makeCompound([]), { name: a.name })
    let written = place(root, a.roots)
    for (const s of loose) {
      const shape = part(s.name, [s])
      if (!shape) continue
      doc.addChild(root, shape, { name: s.name })
      instances++
      written++
    }
    if (!written) return { step: '', written: 0, failed, parts: 0, instances: 0 }
    return { step: doc.exportSTEP({ unit: opts.unit ?? 'mm', schema: 'AP214' }), written, failed, parts, instances }
  } finally {
    doc.close()
  }
}
