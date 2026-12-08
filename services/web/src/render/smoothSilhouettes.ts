/**
 * Siluetas de superficies suaves sobre la malla de dibujo: donde una superficie curva pasa de mirar al
 * observador a darle la espalda (los lados de un cilindro, el contorno de un tubo o de una esfera).
 *
 * Trabaja sobre los triángulos indexados con normales por vértice que ya se dibujan en lote (las piezas importadas:
 * `BrepRenders`), sin armar la topología de cada pieza: en un ensamble de miles de piezas eso costaba la memoria que
 * ahorra el dibujo en lote. Para cada vértice calcula `s = n·v` (v: hacia la cámara) y, en cada triángulo donde `s` cambia de
 * signo, une los dos ceros interpolados sobre sus aristas. Los segmentos caen sobre la malla, así la oclusión por
 * profundidad (y el desplazamiento de las caras) es la misma que la de las aristas.
 */

/** Malla de dibujo: posiciones y normales por vértice (3 números cada uno) e índices de triángulos. */
export interface SmoothMesh {
  pos: ArrayLike<number>
  nor: ArrayLike<number>
  idx: ArrayLike<number>
}

/**
 * Desde dónde se mira, en las coordenadas de la malla: `dir`, la dirección hacia el observador (proyección paralela,
 * unitaria), o `eye`, el punto de la cámara (perspectiva).
 */
export type SilhouetteView = { dir: readonly [number, number, number] } | { eye: readonly [number, number, number] }

/** Debajo de esto, `n·v` cuenta como de canto (no de frente): una pared vista a lo largo de su eje no da cuerdas. */
const EDGE_ON = 1e-6
/** Tres normales con producto mayor que esto: triángulo plano (las aristas vivas ya se dibujan aparte). */
const SAME_NORMAL = 1 - 1e-6

/**
 * Agrega a `out` (6 números por segmento) las siluetas de `m` vistas desde `view`. Devuelve cuántos segmentos agregó.
 * Los vértices con `s` casi nulo cuentan como de espaldas, así el cero cae sobre ellos y no sale la silueta dos veces.
 */
export function smoothSilhouettes(m: SmoothMesh, view: SilhouetteView, out: number[]): number {
  const { pos: P, nor: N, idx } = m
  const nv = Math.floor(P.length / 3)
  if (!nv || idx.length < 3) return 0
  // n·v de cada vértice (v unitaria también en perspectiva: el umbral EDGE_ON es un coseno).
  const s = new Float32Array(nv)
  if ('dir' in view) {
    const [vx, vy, vz] = view.dir
    for (let i = 0, k = 0; i < nv; i++, k += 3) s[i] = N[k] * vx + N[k + 1] * vy + N[k + 2] * vz
  } else {
    const [ex, ey, ez] = view.eye
    for (let i = 0, k = 0; i < nv; i++, k += 3) {
      const vx = ex - P[k],
        vy = ey - P[k + 1],
        vz = ez - P[k + 2]
      const l = Math.hypot(vx, vy, vz) || 1
      s[i] = (N[k] * vx + N[k + 1] * vy + N[k + 2] * vz) / l
    }
  }
  const front = new Uint8Array(nv)
  for (let i = 0; i < nv; i++) front[i] = s[i] > EDGE_ON ? 1 : 0
  let added = 0
  // Cero sobre la arista a→b (una de frente y la otra no), llevado de la cuerda a la superficie (ver `bulge`).
  const put = (a: number, b: number) => {
    const t = s[a] / (s[a] - s[b])
    const ka = a * 3,
      kb = b * 3
    const nx = N[ka] + (N[kb] - N[ka]) * t,
      ny = N[ka + 1] + (N[kb + 1] - N[ka + 1]) * t,
      nz = N[ka + 2] + (N[kb + 2] - N[ka + 2]) * t
    const d = bulge(P, N, ka, kb, t) / (Math.hypot(nx, ny, nz) || 1)
    out.push(P[ka] + (P[kb] - P[ka]) * t + nx * d, P[ka + 1] + (P[kb + 1] - P[ka + 1]) * t + ny * d, P[ka + 2] + (P[kb + 2] - P[ka + 2]) * t + nz * d)
  }
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const a = idx[t],
      b = idx[t + 1],
      c = idx[t + 2]
    const fa = front[a],
      fb = front[b],
      fc = front[c]
    if (fa === fb && fb === fc) continue
    // Triángulo plano: en perspectiva su plano puede pasar por el ojo, y de canto el ruido de `s` lo cruzaría.
    if (planar(N, a, b, c)) continue
    // El vértice solo de su lado y las dos aristas que salen de él.
    const lone = fa === fb ? c : fa === fc ? b : a
    const [o1, o2] = lone === a ? [b, c] : lone === b ? [c, a] : [a, b]
    const start = out.length
    put(lone, o1)
    put(lone, o2)
    const dx = out[start] - out[start + 3],
      dy = out[start + 1] - out[start + 4],
      dz = out[start + 2] - out[start + 5]
    if (dx * dx + dy * dy + dz * dz < 1e-18) out.length = start // los dos ceros en el mismo vértice
    else added++
  }
  return added
}

/**
 * Cuánto se separa la superficie de la cuerda a→b (en el punto `t` de la arista, a lo largo de la normal): con sus
 * normales, la curva que las respeta (un arco en un cilindro) se aleja `t(1−t)·(Pa−Pb)·(Na−Nb)/2`. En una malla gruesa
 * (un cilindro en 12 lados) el cero queda sobre la cuerda, la mitad de las veces en la faceta de atrás: en Hidden la
 * faceta de adelante lo tapaba. Sobre la superficie cae en el contorno verdadero, afuera de la malla, como las aristas
 * exactas (los círculos de las puntas). Como mucho un cuarto de la arista (normales raras de una malla rota).
 */
function bulge(P: ArrayLike<number>, N: ArrayLike<number>, ka: number, kb: number, t: number): number {
  const ex = P[ka] - P[kb],
    ey = P[ka + 1] - P[kb + 1],
    ez = P[ka + 2] - P[kb + 2]
  const d = (t * (1 - t) * (ex * (N[ka] - N[kb]) + ey * (N[ka + 1] - N[kb + 1]) + ez * (N[ka + 2] - N[kb + 2]))) / 2
  const cap = Math.hypot(ex, ey, ez) / 4
  return Math.max(-cap, Math.min(cap, d))
}

function planar(N: ArrayLike<number>, a: number, b: number, c: number): boolean {
  const ka = a * 3,
    kb = b * 3,
    kc = c * 3
  const ab = N[ka] * N[kb] + N[ka + 1] * N[kb + 1] + N[ka + 2] * N[kb + 2]
  const ac = N[ka] * N[kc] + N[ka + 1] * N[kc + 1] + N[ka + 2] * N[kc + 2]
  return ab > SAME_NORMAL && ac > SAME_NORMAL
}
