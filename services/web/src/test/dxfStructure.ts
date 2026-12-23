/**
 * Lo que un lector estricto de DXF exige y Cota no necesita: secciones y tablas en orden, cada registro con
 * handle, dueño y marcas de subclase, y que existan las capas, tipos de línea, estilos, bloques y clases que se nombran.
 * Vacío = sin problemas. La validación con otra librería es `tools/validate-dxf.py`.
 */
const TABLES = ['VPORT', 'LTYPE', 'LAYER', 'STYLE', 'VIEW', 'UCS', 'APPID', 'DIMSTYLE', 'BLOCK_RECORD']
const BASE_CLASSES = new Set(['DICTIONARY', 'LINE', 'XLINE', 'RAY', 'POINT', 'CIRCLE', 'ARC', 'ELLIPSE', 'TEXT', 'MTEXT', 'ATTDEF', 'ATTRIB', 'LWPOLYLINE', 'SPLINE', 'SOLID', 'INSERT', 'TOLERANCE', 'POLYLINE', 'VERTEX', 'SEQEND', 'DIMENSION', 'HATCH', 'VIEWPORT', '3DSOLID', 'REGION', 'BODY', 'BLOCK', 'ENDBLK'])
type Rec = { type: string; codes: Array<[number, string]>; section: string }

export function dxfStructureIssues(dxf: string): string[] {
  const lines = dxf.split('\n')
  const recs: Rec[] = []
  let section = ''
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const [k, v] = [Number(lines[i]), lines[i + 1]]
    if (k === 0) recs.push({ type: v, codes: [], section })
    else {
      const r = recs[recs.length - 1]
      r.codes.push([k, v])
      if (r.type === 'SECTION' && k === 2) section = r.section = v
    }
  }
  const issues: string[] = []
  const need = (ok: boolean, what: string) => void (ok || issues.push(what))
  const get = (r: Rec, k: number) => r.codes.find(([c]) => c === k)?.[1]
  const same = (a: string[], b: string[], what: string) => need(a.join() === b.join(), `${what}: ${a.join()}`)

  same(recs.filter((r) => r.type === 'SECTION').map((r) => r.section), ['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS'], 'secciones')
  need(recs[recs.length - 1]?.type === 'EOF', 'falta EOF')
  const header = recs.find((r) => r.section === 'HEADER')!.codes
  need(header[1]?.[1] === '$ACADVER' && header[2]?.[1] === 'AC1018', 'versión')
  same(recs.filter((r) => r.type === 'TABLE').map((r) => get(r, 2)!), TABLES, 'tablas')

  const names = (type: string) => new Set(recs.filter((r) => r.section === 'TABLES' && r.type === type).map((r) => get(r, 2)!.toUpperCase()))
  const known = Object.fromEntries(TABLES.map((t) => [t, names(t)]))
  for (const t of TABLES) {
    const all = recs.filter((r) => r.section === 'TABLES' && r.type === t)
    need(all.length === known[t].size, `${t}: nombres repetidos`)
    need(Number(get(recs.find((r) => r.type === 'TABLE' && get(r, 2) === t)!, 70)) === all.length, `${t}: cantidad`)
    for (const n of known[t]) need(!/[<>/\\":;?*=`,]/.test(n.replace(/^\*/, '').replace(/\\U\+[0-9A-F]{4}/g, '')), `${t}: nombre inválido ${n}`)
  }
  need(known.LAYER.has('0') && known.APPID.has('ACAD') && known.STYLE.has('STANDARD') && known.DIMSTYLE.size > 0, 'registros obligatorios')

  const classes = new Set(recs.filter((r) => r.type === 'CLASS').map((r) => get(r, 1)))
  for (const r of recs) {
    if (['SECTION', 'ENDSEC', 'ENDTAB', 'EOF', 'CLASS'].includes(r.type)) continue
    const h = r.type === 'DIMSTYLE' ? 105 : 5
    need(r.codes.some(([k]) => k === h) && get(r, 330) !== undefined, `${r.type}: sin handle o dueño`)
    need(r.type === 'ACDBPLACEHOLDER' || get(r, 100) !== undefined, `${r.type}: sin subclase`)
    if (r.section === 'TABLES') continue
    need(BASE_CLASSES.has(r.type) || classes.has(r.type), `${r.type}: clase sin declarar`)
    if (r.section === 'OBJECTS') continue
    need(get(r, 100) === 'AcDbEntity' && (r.type === 'SEQEND' || r.codes.filter(([k]) => k === 100).length > 1), `${r.type}: subclases`)
    need(known.LAYER.has(get(r, 8)!.toUpperCase()), `${r.type}: capa ${get(r, 8)}`)
    const lt = get(r, 6)
    need(!lt || known.LTYPE.has(lt.toUpperCase()), `${r.type}: tipo de línea ${lt}`)
    if (['INSERT', 'DIMENSION'].includes(r.type)) need(known.BLOCK_RECORD.has(get(r, 2)!.toUpperCase()), `${r.type}: bloque ${get(r, 2)}`)
    if (['TOLERANCE', 'DIMENSION'].includes(r.type)) need(known.DIMSTYLE.has(get(r, 3)!.toUpperCase()), `${r.type}: estilo ${get(r, 3)}`)
  }
  return [...new Set(issues)]
}
