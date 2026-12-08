/**
 * Cola de ejecución de un turno con sub-agentes. Las llamadas al modelo de los sub-agentes corren en
 * paralelo, pero el dibujo es uno solo: lo que lo lee o lo cambia (cada herramienta, con su aprobación y su vista previa
 * en *Ask*) corre de a una, en orden de llegada. Así una vista previa nunca se cruza con el lote de otro sub-agente, las
 * aprobaciones se responden de a una y un Stop deja la cola sin correr nada más.
 */
export interface Scheduler {
  /** Corre `fn` cuando le toca (de a una, en orden de llegada) y devuelve lo que devuelve. */
  run<T>(fn: () => Promise<T>): Promise<T>
  /** Tareas esperando su turno (sin contar la que corre). */
  readonly waiting: number
}

/** `onWaiting`: avisa cada vez que cambia la cantidad que espera (el panel muestra «N more waiting»). */
export function createScheduler(onWaiting?: (n: number) => void): Scheduler {
  let tail: Promise<unknown> = Promise.resolve()
  let waiting = 0
  const changed = (d: number) => {
    waiting += d
    onWaiting?.(waiting)
  }
  return {
    run<T>(fn: () => Promise<T>): Promise<T> {
      changed(1)
      const mine = tail.then(() => {
        changed(-1)
        return fn()
      })
      // Una tarea que falla no traba la cola: la siguiente corre igual.
      tail = mine.catch(() => undefined)
      return mine
    },
    get waiting() {
      return waiting
    },
  }
}

