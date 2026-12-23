/**
 * Marcas de subclase (100) de las entidades de un DXF R2000 o posterior. Los escritores de `dxf.ts` y compañía
 * escriben sólo sus datos, sin marcas; acá se agregan todas de una vez. Sin ellas Cota leía el archivo igual, pero un
 * lector estricto lo rechaza entero.
 */
type Pair = [number, string]

/** Grupos comunes a toda entidad (AcDbEntity): capa, tipo de línea, color, grosor, visibilidad y transparencia. */
const COMMON = new Set([6, 8, 48, 60, 62, 67, 370, 420, 430, 440])

const SIMPLE: Record<string, string> = {
  LINE: 'AcDbLine',
  XLINE: 'AcDbXline',
  RAY: 'AcDbRay',
  POINT: 'AcDbPoint',
  CIRCLE: 'AcDbCircle',
  ELLIPSE: 'AcDbEllipse',
  MTEXT: 'AcDbMText',
  LWPOLYLINE: 'AcDbPolyline',
  SPLINE: 'AcDbSpline',
  SOLID: 'AcDbTrace',
  INSERT: 'AcDbBlockReference',
  TOLERANCE: 'AcDbFcf',
  POLYLINE: 'AcDbPolyFaceMesh', // Cota sólo escribe POLYLINE para las mallas de caras
}

/** Subclase propia de cada tipo de cota (los 3 bits bajos del 70). */
const DIMENSION: Record<number, string[]> = {
  0: ['AcDbAlignedDimension', 'AcDbRotatedDimension'],
  1: ['AcDbAlignedDimension'],
  2: ['AcDb2LineAngularDimension'],
  3: ['AcDbDiametricDimension'],
  4: ['AcDbRadialDimension'],
  5: ['AcDb3PointAngularDimension'],
  6: ['AcDbOrdinateDimension'],
}
/** Grupos de una cota que son de su tipo; los demás van en la parte común (AcDbDimension). */
const DIM_OWN = new Set([12, 22, 32, 13, 23, 33, 14, 24, 34, 15, 25, 35, 16, 26, 36, 40, 50, 52])

const mark = (name: string): Pair => [100, name]
/** Los pares en dos: antes de `code` y desde él. */
function cut(c: Pair[], code: number): [Pair[], Pair[]] {
  const i = c.findIndex(([k]) => k === code)
  return i < 0 ? [c, []] : [c.slice(0, i), c.slice(i)]
}

function specific(type: string, c: Pair[]): Pair[] {
  if (SIMPLE[type]) return [mark(SIMPLE[type]), ...c]
  switch (type) {
    case 'ARC': {
      const [circle, arc] = cut(c, 50)
      return [mark('AcDbCircle'), ...circle, mark('AcDbArc'), ...arc]
    }
    case 'TEXT': {
      const [text, vertical] = cut(c, 73) // la alineación vertical va en la segunda parte
      return [mark('AcDbText'), ...text, mark('AcDbText'), ...vertical]
    }
    case 'ATTDEF':
    case 'ATTRIB': {
      const [text, own] = cut(c, 2)
      return [mark('AcDbText'), ...text, mark(type === 'ATTDEF' ? 'AcDbAttributeDefinition' : 'AcDbAttribute'), ...own]
    }
    case 'VERTEX': {
      const flags = Number(c.find(([k]) => k === 70)?.[1] ?? 0)
      return [...(flags & 64 ? [mark('AcDbVertex'), mark('AcDbPolyFaceMeshVertex')] : [mark('AcDbFaceRecord')]), ...c]
    }
    case 'DIMENSION': {
      const [first, ...rest] = DIMENSION[Number(c.find(([k]) => k === 70)?.[1] ?? 0) & 7] ?? DIMENSION[1]
      return [mark('AcDbDimension'), ...c.filter(([k]) => !DIM_OWN.has(k)), mark(first), ...c.filter(([k]) => DIM_OWN.has(k)), ...rest.map(mark)]
    }
  }
  return c // SEQEND
}

/** Los grupos de una entidad (sin su tipo, handle ni dueño) con sus marcas de subclase; `paper`: en el espacio papel. */
export function withSubclasses(type: string, codes: Pair[], paper = false): Pair[] {
  const c = codes[0]?.[0] === 100 ? codes.slice(1) : codes // las que ya la traen empiezan por AcDbEntity
  let n = 0
  while (n < c.length && COMMON.has(c[n][0])) n++
  const x = c.findIndex(([k]) => k >= 1000)
  const xdata = x < 0 ? [] : c.slice(x)
  const rest = c.slice(n, x < 0 ? undefined : x)
  const head: Pair[] = [mark('AcDbEntity'), ...(paper ? [[67, '1'] as Pair] : []), ...c.slice(0, n)]
  return [...head, ...(rest[0]?.[0] === 100 ? rest : specific(type, rest)), ...xdata]
}
