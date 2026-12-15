import type { DocumentData, Entity } from './types'
import { cloneDocumentWith, cloneEntityShared, entityLists } from './cloneShared'

/** El dibujo del que se prepara la copia: sus datos vivos (acá sólo se leen) y su contador de cambios. */
export interface PrefetchSource {
  readonly liveData: DocumentData
  readonly revision: number
}

/**
 * Copia para deshacer preparada de antemano. Cada comando que puede cambiar el dibujo guarda antes una copia
 * entera (`toJSON`): ~45 ms con 50 mil objetos y ~1 s con 500 mil, al empezar el comando. Esta clase la arma de a
 * tramos mientras el dibujo está quieto (`step`), y el comando la toma lista (`take`): sólo copia en ese momento las
 * capas, estilos y variables (poco) y las entidades que faltaran.
 *
 * Vale mientras el dibujo no cambió: el contador de cambios (`revision`) y los datos vivos son los mismos que al empezar
 * a copiar, y cada lista tiene las mismas entidades. Si no, `take` da null y quien llama copia como siempre.
 */
export class UndoPrefetch {
  private rev = -1
  private data: DocumentData | null = null
  private src: Entity[][] = []
  /** Las entidades copiadas (los objetos vivos), para ver al tomarla que ninguna fue reemplazada. */
  private refs: Entity[][] = []
  private out: Entity[][] = []
  private li = 0
  private ei = 0

  constructor(private readonly doc: PrefetchSource) {}

  /** ¿Lo copiado hasta ahora es del dibujo tal como está? */
  private current(): boolean {
    return this.data !== null && this.data === this.doc.liveData && this.rev === this.doc.revision
  }

  private restart(): void {
    this.data = this.doc.liveData
    this.rev = this.doc.revision
    this.src = entityLists(this.data)
    this.refs = this.src.map(() => [])
    this.out = this.src.map(() => [])
    this.li = 0
    this.ei = 0
  }

  /** Olvida lo copiado. */
  reset(): void {
    this.data = null
    this.rev = -1
    this.src = []
    this.refs = []
    this.out = []
    this.li = this.ei = 0
  }

  /** ¿Están copiadas todas las entidades del dibujo actual? */
  get ready(): boolean {
    return this.current() && this.li >= this.src.length
  }

  /** Copia entidades durante unos `budgetMs` (empieza de nuevo si el dibujo cambió); true si quedaron todas. */
  step(budgetMs: number, now: () => number = () => performance.now()): boolean {
    if (!this.current()) this.restart()
    const end = now() + budgetMs
    let n = 0
    while (this.li < this.src.length) {
      const list = this.src[this.li]
      const out = this.out[this.li]
      const refs = this.refs[this.li]
      while (this.ei < list.length) {
        const e = list[this.ei++]
        refs.push(e)
        out.push(cloneEntityShared(e))
        if ((++n & 63) === 0 && now() >= end) return false
      }
      this.li++
      this.ei = 0
    }
    return true
  }

  /**
   * La copia del dibujo actual, igual a `toJSON()`, si había una empezada para este estado (completa lo que falte); si
   * no, null. La copia es de quien la pide: después de esto no queda nada preparado.
   */
  take(): DocumentData | null {
    if (!this.current()) {
      this.reset()
      return null
    }
    const data = this.data!
    const lists = entityLists(data)
    // Mismas listas, con las mismas entidades, que al copiarlas (un cambio sin avisar no se toma por bueno).
    const same = lists.length === this.src.length && lists.every((l, i) => l === this.src[i] || (l.length === 0 && this.src[i].length === 0))
    if (!same) {
      this.reset()
      return null
    }
    this.step(Infinity)
    if (this.refs.some((r, i) => r.length !== lists[i].length || r.some((e, j) => e !== lists[i][j]))) {
      this.reset()
      return null
    }
    const copy = cloneDocumentWith(data, this.out)
    this.reset()
    return copy
  }

  /**
   * Devuelve una copia que no se usó (el comando no cambió nada): sus entidades sirven para la próxima si el dibujo
   * sigue en `rev`. Las capas, estilos y variables se vuelven a copiar al tomarla (pueden cambiar sin contar cambio).
   */
  giveBack(copy: DocumentData, rev: number): void {
    if (rev !== this.doc.revision) return
    const lists = entityLists(this.doc.liveData)
    const copies = entityLists(copy)
    if (copies.length !== lists.length || copies.some((c, i) => c.length !== lists[i].length)) return
    this.data = this.doc.liveData
    this.rev = rev
    this.src = lists
    this.refs = lists.map((l) => l.slice())
    this.out = copies
    this.li = lists.length
    this.ei = 0
  }
}
