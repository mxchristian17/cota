import * as THREE from 'three'
import type { LensCamera } from './build'
import { Guides, type GuideScene } from './denoiseGuides'
import { aligned, CURVES, exposureFor, INPUTS, LAYERS, packConv, readTza, slices, spans, type Layer, type Span } from './denoiseNet'

/** Tiempo de placa que se busca por paso, en ms: la página tiene que seguir respondiendo. */
const STEP_MS = 45
/** Lecturas de textura del primer paso; después se ajusta a lo que tarda esta placa. */
const FIRST_STEP = 4e7
const ZONE = 16

const TRIANGLE = `#version 300 es
void main() { gl_Position = vec4( gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0 ); }`

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
`
const OUTS = [0, 1, 2, 3].map((i) => `layout( location = ${i} ) out vec4 o${i};`).join('\n')

/** Promedio de brillo por zonas, para saber cuánta luz tiene la imagen. */
const BRIGHTNESS = `${HEAD}
uniform sampler2D color;
uniform ivec2 image;
out vec4 o;
void main() {
  ivec2 from = ivec2( gl_FragCoord.xy ) * ${ZONE};
  ivec2 to = min( from + ${ZONE}, image );
  float sum = 0.0;
  for ( int y = from.y; y < to.y; y ++ ) for ( int x = from.x; x < to.x; x ++ ) {
    vec3 c = texelFetch( color, ivec2( x, y ), 0 ).rgb;
    float l = dot( c, vec3( 0.212671, 0.71516, 0.072169 ) );
    if ( l > 0.0 && l < 1e30 ) sum += l;
  }
  o = vec4( sum / float( ( to.x - from.x ) * ( to.y - from.y ) ) );
}`

/** Color, color propio y normal de un mosaico, como los espera la red: la fila de arriba primero, y ceros donde no hay imagen. */
const ENTRY = `${HEAD}
uniform sampler2D color;
uniform sampler2D albedo;
uniform sampler2D normal;
uniform ivec2 from;
uniform ivec2 size;
uniform float exposure;
${OUTS}
${CURVES}
void main() {
  ivec2 p = ivec2( gl_FragCoord.xy );
  o0 = o1 = o2 = o3 = vec4( 0.0 );
  if ( p.x >= size.x || p.y >= size.y ) return;
  p.y = size.y - 1 - p.y;
  vec3 c = texelFetch( color, from + p, 0 ).rgb;
  vec3 a = clamp( texelFetch( albedo, p, 0 ).rgb, 0.0, 1.0 );
  vec3 n = clamp( texelFetch( normal, p, 0 ).rgb * 0.5 + 0.5, 0.0, 1.0 );
  for ( int k = 0; k < 3; k ++ ) c[ k ] = c[ k ] > 0.0 ? toNet( min( c[ k ] * exposure, 65504.0 ) ) : 0.0;
  o0 = vec4( c, a.r );
  o1 = vec4( a.gb, n.xy );
  o2 = vec4( n.z, 0.0, 0.0, 0.0 );
}`

/** Una convolución de 3 × 3 con sus sumas y su corte en cero: hasta 16 canales de salida por pasada. */
const CONV = `${HEAD}
uniform sampler2DArray first;
uniform sampler2DArray second;
uniform sampler2D weights;
uniform int firstCount;
uniform int secondCount;
uniform int grow;
uniform int row;
uniform ivec2 size;
${OUTS}
void add( vec4 v, int x ) {
  o0 += mat4( texelFetch( weights, ivec2( x, row ), 0 ), texelFetch( weights, ivec2( x + 1, row ), 0 ), texelFetch( weights, ivec2( x + 2, row ), 0 ), texelFetch( weights, ivec2( x + 3, row ), 0 ) ) * v;
  o1 += mat4( texelFetch( weights, ivec2( x, row + 1 ), 0 ), texelFetch( weights, ivec2( x + 1, row + 1 ), 0 ), texelFetch( weights, ivec2( x + 2, row + 1 ), 0 ), texelFetch( weights, ivec2( x + 3, row + 1 ), 0 ) ) * v;
  o2 += mat4( texelFetch( weights, ivec2( x, row + 2 ), 0 ), texelFetch( weights, ivec2( x + 1, row + 2 ), 0 ), texelFetch( weights, ivec2( x + 2, row + 2 ), 0 ), texelFetch( weights, ivec2( x + 3, row + 2 ), 0 ) ) * v;
  o3 += mat4( texelFetch( weights, ivec2( x, row + 3 ), 0 ), texelFetch( weights, ivec2( x + 1, row + 3 ), 0 ), texelFetch( weights, ivec2( x + 2, row + 3 ), 0 ), texelFetch( weights, ivec2( x + 3, row + 3 ), 0 ) ) * v;
}
void main() {
  ivec2 p = ivec2( gl_FragCoord.xy );
  int inputs = firstCount + secondCount;
  int last = 36 * inputs;
  o0 = texelFetch( weights, ivec2( last, row ), 0 );
  o1 = texelFetch( weights, ivec2( last, row + 1 ), 0 );
  o2 = texelFetch( weights, ivec2( last, row + 2 ), 0 );
  o3 = texelFetch( weights, ivec2( last, row + 3 ), 0 );
  for ( int k = 0; k < 9; k ++ ) {
    ivec2 q = p + ivec2( k % 3 - 1, k / 3 - 1 );
    if ( q.x < 0 || q.y < 0 || q.x >= size.x || q.y >= size.y ) continue;
    int x = 4 * inputs * k;
    ivec2 g = q >> grow;
    for ( int i = 0; i < firstCount; i ++, x += 4 ) add( texelFetch( first, ivec3( g, i ), 0 ), x );
    for ( int i = 0; i < secondCount; i ++, x += 4 ) add( texelFetch( second, ivec3( q, i ), 0 ), x );
  }
  o0 = max( o0, 0.0 );
  o1 = max( o1, 0.0 );
  o2 = max( o2, 0.0 );
  o3 = max( o3, 0.0 );
}`

/** El mayor de cada cuatro puntos. */
const POOL = `${HEAD}
uniform sampler2DArray first;
uniform int row;
${OUTS}
vec4 top( int slice ) {
  ivec2 p = 2 * ivec2( gl_FragCoord.xy );
  return max( max( texelFetch( first, ivec3( p, slice ), 0 ), texelFetch( first, ivec3( p + ivec2( 1, 0 ), slice ), 0 ) ), max( texelFetch( first, ivec3( p + ivec2( 0, 1 ), slice ), 0 ), texelFetch( first, ivec3( p + 1, slice ), 0 ) ) );
}
void main() {
  o0 = top( row );
  o1 = top( row + 1 );
  o2 = top( row + 2 );
  o3 = top( row + 3 );
}`

/** El mosaico limpio, de vuelta en su lugar de la imagen; la transparencia queda como estaba. */
const EXIT = `${HEAD}
uniform sampler2DArray first;
uniform sampler2D color;
uniform ivec2 from;
uniform ivec2 size;
uniform float exposure;
out vec4 o;
${CURVES}
void main() {
  ivec2 p = ivec2( gl_FragCoord.xy );
  vec3 c = texelFetch( first, ivec3( p.x - from.x, from.y + size.y - 1 - p.y, 0 ), 0 ).rgb;
  for ( int k = 0; k < 3; k ++ ) c[ k ] = c[ k ] > 0.0 ? min( fromNet( min( c[ k ], 1.0 ) ) / exposure, 65000.0 ) : 0.0;
  o = vec4( c, texelFetch( color, p, 0 ).a );
}`

const SOURCES = { brightness: BRIGHTNESS, entry: ENTRY, conv: CONV, pool: POOL, exit: EXIT }
type Kind = keyof typeof SOURCES

interface Program {
  id: WebGLProgram
  at: Map<string, WebGLUniformLocation>
}
interface Weights {
  tex: WebGLTexture
  inputs: number
  outputs: number
}
interface Sheet {
  tex: WebGLTexture
  slices: number
  level: number
}
type Uniforms = Record<string, number | [number, number]>

export interface CleanJob {
  /** La imagen con ruido, en lineal. */
  image: THREE.WebGLRenderTarget
  camera: LensCamera
  scene: GuideScene
}

/**
 * Limpia el ruido de una imagen con la red de Open Image Denoise, en la misma placa y el mismo contexto que el motor
 * WebGL 2. Trabaja de a mosaicos y de a pasos cortos: `step` avanza lo que entra en un paso y dice si terminó.
 */
export class Cleaner {
  private readonly gl: WebGL2RenderingContext
  private readonly guides: Guides
  private readonly programs = new Map<Kind, Program>()
  /** Los que la placa todavía está compilando. */
  private readonly compiling = new Map<Kind, WebGLProgram>()
  private readonly weights = new Map<string, Weights>()
  private readonly vao: WebGLVertexArrayObject
  private readonly frame: WebGLFramebuffer
  private sheets: Sheet[] = []
  private work: Generator<void, void> | null = null
  private clean: THREE.WebGLRenderTarget | null = null
  private loading: Promise<void> | null = null
  private error: unknown = null
  /** Lecturas que entran en un paso, y las que lleva el actual. */
  private room = FIRST_STEP
  private spent = 0

  /** `tile`: lado de los mosaicos. */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly url: string,
    private readonly tile: number,
  ) {
    this.gl = renderer.getContext() as WebGL2RenderingContext
    this.guides = new Guides(renderer)
    this.vao = this.gl.createVertexArray()!
    this.frame = this.gl.createFramebuffer()!
  }

  /** La última imagen limpia. */
  get result(): THREE.WebGLRenderTarget | null {
    return this.work ? null : this.clean
  }

  /** Avanza un paso; `true` cuando la imagen está limpia. Falla si no se pudo. */
  step(job: () => CleanJob): boolean {
    if (this.error) throw this.error
    if (!this.weights.size) {
      this.loading ??= this.load().catch((err: unknown) => {
        this.error = err ?? new Error('The noise cleaner could not be loaded.')
      })
      return false
    }
    if (!this.compiled()) return false
    this.work ??= this.run(job())
    this.spent = 0
    let done: boolean | undefined
    try {
      this.ready()
      done = this.work.next().done
    } finally {
      // three no se entera de lo que se hizo por afuera: vuelve a preguntar.
      this.renderer.resetState()
    }
    if (done) {
      this.work = null
      this.release()
    }
    return !!done
  }

  /** Lo que tardó la placa en el último paso. */
  took(ms: number): void {
    if (this.spent) this.room = Math.min(4e9, Math.max(2e6, this.room * Math.min(2, Math.max(0.25, STEP_MS / Math.max(1, ms)))))
  }

  /** Deja la limpieza a medias, o suelta la que ya no sirve. */
  drop(): void {
    this.work?.return()
    this.work = null
    this.release()
    this.clean?.dispose()
    this.clean = null
  }

  dispose(): void {
    this.drop()
    this.guides.dispose()
    for (const w of this.weights.values()) this.gl.deleteTexture(w.tex)
    for (const id of [...this.compiling.values(), ...[...this.programs.values()].map((p) => p.id)]) this.gl.deleteProgram(id)
    this.weights.clear()
    this.programs.clear()
    this.compiling.clear()
    this.gl.deleteVertexArray(this.vao)
    this.gl.deleteFramebuffer(this.frame)
  }

  private async load(): Promise<void> {
    const res = await fetch(this.url)
    if (!res.ok) throw new Error(`The noise cleaner could not be downloaded (${res.status}).`)
    const tensors = readTza(await res.arrayBuffer())
    const gl = this.gl
    const made = new Map<string, Weights>()
    for (const l of LAYERS) {
      if (l.op !== 'conv') continue
      const [w, b] = [tensors.get(`${l.id}.weight`), tensors.get(`${l.id}.bias`)]
      if (!w || !b) throw new Error('The noise cleaner is not complete.')
      const p = packConv(w, b)
      const tex = gl.createTexture()!
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      for (const [k, v] of [[gl.UNPACK_FLIP_Y_WEBGL, 0], [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0], [gl.UNPACK_ALIGNMENT, 4]]) gl.pixelStorei(k, v)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, p.width, p.outputs)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, p.width, p.outputs, gl.RGBA, gl.HALF_FLOAT, p.data)
      nearest(gl, gl.TEXTURE_2D)
      made.set(l.id, { tex, inputs: p.inputs, outputs: p.outputs })
    }
    this.renderer.resetState()
    for (const [id, w] of made) this.weights.set(id, w)
  }

  /** Estado de la placa para las pasadas de la red. */
  private ready(): void {
    const gl = this.gl
    for (const f of [gl.BLEND, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE, gl.POLYGON_OFFSET_FILL, gl.SAMPLE_ALPHA_TO_COVERAGE, gl.RASTERIZER_DISCARD]) gl.disable(f)
    gl.enable(gl.SCISSOR_TEST)
    gl.colorMask(true, true, true, true)
    gl.bindVertexArray(this.vao)
  }

  private *run({ image, camera, scene }: CleanJob): Generator<void, void> {
    const gl = this.gl
    const { width, height } = image
    const color = this.raw(image.texture)
    this.clean?.dispose()
    this.clean = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false })
    this.renderer.initRenderTarget(this.clean)
    this.ready()
    const clean = this.raw(this.clean.texture)
    const exposure = yield* this.exposure(color, width, height)
    const [xs, ys] = [spans(width, this.tile), spans(height, this.tile)]
    const side = [xs, ys].map((s) => aligned(Math.max(...s.map((t) => t.size)))) as [number, number]
    this.guides.begin(scene, side)
    this.calm()
    const plan = this.plan(side)
    // Sin memoria, la placa no falla: dibuja en negro.
    if (gl.getError() === gl.OUT_OF_MEMORY) throw new Error('There is not enough graphics memory to clean the noise.')
    for (const s of ys) for (const x of xs) {
      // La red cuenta las filas desde arriba; la placa, desde abajo.
      const y = { at: height - s.at - s.size, size: s.size, from: height - s.to, to: height - s.from }
      yield* this.guide(camera, width, height, x, y)
      const [w, h] = [aligned(x.size), aligned(y.size)]
      const from: [number, number] = [x.at, y.at]
      const size: [number, number] = [x.size, y.size]
      yield* this.pass('entry', { from, size, exposure }, [color, this.raw(this.guides.albedo), this.raw(this.guides.normal)], ['color', 'albedo', 'normal'], plan.get('input')!, 0, w, h, 24)
      for (const l of LAYERS) yield* this.layer(l, plan, w, h)
      const out = plan.get(LAYERS[LAYERS.length - 1].id)!
      const area: [number, number, number, number] = [x.from, y.from, x.to - x.from, y.to - y.from]
      yield* this.draw('exit', { from, size, exposure }, [out.tex, color], ['first', 'color'], () => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, clean, 0), 1, [width, height], area, 12)
    }
  }

  private *guide(camera: LensCamera, width: number, height: number, x: Span, y: Span): Generator<void> {
    this.renderer.resetState()
    for (const cost of this.guides.draw(camera, width, height, x, y)) {
      this.spent += cost
      if (this.spent < this.room) continue
      yield
    }
    this.renderer.resetState()
    this.ready()
  }

  private *exposure(color: WebGLTexture, width: number, height: number): Generator<void, number> {
    const gl = this.gl
    const [w, h] = [Math.ceil(width / ZONE), Math.ceil(height / ZONE)]
    const tex = this.sheet(gl.TEXTURE_2D, gl.RGBA32F, w, h)
    try {
      yield* this.draw('brightness', { image: [width, height] }, [color], ['color'], () => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0), 1, [w, h], [0, 0, w, h], ZONE * ZONE)
      const data = new Float32Array(4 * w * h)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, data)
      return exposureFor(data, 4)
    } finally {
      gl.deleteTexture(tex)
    }
  }

  private *layer(l: Layer, plan: ReadonlyMap<string, Sheet>, w: number, h: number): Generator<void> {
    const out = plan.get(l.id)!
    const from = plan.get(l.from)!
    const size: [number, number] = [w >> l.level, h >> l.level]
    for (let row = 0; row < out.slices; row += 4) {
      if (l.op === 'pool') {
        yield* this.pass('pool', { row }, [from.tex], ['first'], out, row, ...size, 16)
        continue
      }
      const k = this.weights.get(l.id)!
      const skip = l.skip ? plan.get(l.skip)! : null
      const uniforms = { row, size, firstCount: from.slices, secondCount: skip?.slices ?? 0, grow: from.level - l.level }
      // Sin segunda entrada va la primera: un muestreador no puede quedar vacío.
      yield* this.pass('conv', uniforms, [from.tex, (skip ?? from).tex, k.tex], ['first', 'second', 'weights'], out, row, ...size, 9 * k.inputs * (1 + 4 * Math.min(4, k.outputs - row)))
    }
  }

  private pass(kind: Kind, uniforms: Uniforms, textures: WebGLTexture[], names: string[], out: Sheet, row: number, w: number, h: number, cost: number): Generator<void> {
    const gl = this.gl
    const n = Math.min(4, out.slices - row)
    const attach = (): void => {
      for (let i = 0; i < n; i++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, out.tex, 0, row + i)
    }
    return this.draw(kind, uniforms, textures, names, attach, n, [w, h], [0, 0, w, h], cost)
  }

  /** Una pasada, por franjas: la placa no puede quedar tomada más de un paso. `cost`: lecturas por punto. */
  private *draw(kind: Kind, uniforms: Uniforms, textures: WebGLTexture[], names: string[], attach: () => void, outs: number, view: [number, number], [x, y, w, h]: [number, number, number, number], cost: number): Generator<void> {
    const gl = this.gl
    const p = this.program(kind)
    for (let at = 0, set = false; at < h; ) {
      if (!set) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame)
        for (let i = 0; i < 4; i++) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, null, 0)
        attach()
        gl.drawBuffers([0, 1, 2, 3].map((i) => (i < outs ? gl.COLOR_ATTACHMENT0 + i : gl.NONE)))
        gl.viewport(0, 0, ...view)
        gl.useProgram(p.id)
        this.bind(kind, p, textures, names, uniforms)
        set = true
      }
      const rows = Math.max(1, Math.min(h - at, Math.floor((this.room - this.spent) / (w * cost))))
      gl.scissor(x, y + at, w, rows)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      at += rows
      this.spent += rows * w * cost
      if (this.spent < this.room) continue
      yield
      set = false
    }
  }

  private bind(kind: Kind, p: Program, textures: WebGLTexture[], names: string[], uniforms: Uniforms): void {
    const gl = this.gl
    names.forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(name === 'first' || name === 'second' ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, textures[i])
      gl.uniform1i(p.at.get(name)!, i)
    })
    for (const [name, v] of Object.entries(uniforms)) {
      const at = p.at.get(name)
      if (!at) throw new Error(`The noise cleaner has no ${name} in ${kind}.`)
      if (typeof v !== 'number') gl.uniform2i(at, ...v)
      else if (name === 'exposure') gl.uniform1f(at, v)
      else gl.uniform1i(at, v)
    }
  }

  /** Pide todos los programas juntos y espera sin trabar la página, si el navegador sabe avisar. */
  private compiled(): boolean {
    const gl = this.gl
    if (!this.compiling.size && !this.programs.size) for (const kind of Object.keys(SOURCES) as Kind[]) this.compiling.set(kind, this.compile(kind))
    const ext = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null
    return !ext || [...this.compiling.values()].every((id) => gl.getProgramParameter(id, ext.COMPLETION_STATUS_KHR))
  }

  private compile(kind: Kind): WebGLProgram {
    const gl = this.gl
    const id = gl.createProgram()!
    for (const [type, source] of [[gl.VERTEX_SHADER, TRIANGLE], [gl.FRAGMENT_SHADER, SOURCES[kind]]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, source)
      gl.compileShader(s)
      gl.attachShader(id, s)
      gl.deleteShader(s)
    }
    gl.linkProgram(id)
    return id
  }

  private program(kind: Kind): Program {
    const known = this.programs.get(kind)
    if (known) return known
    const gl = this.gl
    const id = this.compiling.get(kind) ?? this.compile(kind)
    this.compiling.delete(kind)
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) {
      const why = [gl.getProgramInfoLog(id), ...(gl.getAttachedShaders(id) ?? []).map((s) => gl.getShaderInfoLog(s))].filter(Boolean).join('\n')
      gl.deleteProgram(id)
      throw new Error(`The noise cleaner does not run on this graphics card. ${why}`)
    }
    const at = new Map<string, WebGLUniformLocation>()
    for (let i = 0; i < gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(id, i)!
      at.set(name, gl.getUniformLocation(id, name)!)
    }
    const p = { id, at }
    this.programs.set(kind, p)
    return p
  }

  /** Reparte los resultados de las capas en las menos texturas posibles: una vuelve a usarse cuando nadie más la lee. */
  private plan([w, h]: [number, number]): Map<string, Sheet> {
    const out = new Map<string, Sheet>()
    const free: Sheet[] = []
    const take = (id: string, level: number, n: number): void => {
      const i = free.findIndex((s) => s.level === level && s.slices === n)
      if (i >= 0) return void out.set(id, free.splice(i, 1)[0])
      const s = { tex: this.sheet(this.gl.TEXTURE_2D_ARRAY, this.gl.RGBA16F, w >> level, h >> level, n), slices: n, level }
      this.sheets.push(s)
      out.set(id, s)
    }
    const last = new Map<string, number>()
    LAYERS.forEach((l, i) => [l.from, ...(l.op === 'conv' && l.skip ? [l.skip] : [])].forEach((id) => last.set(id, i)))
    take('input', 0, slices(INPUTS))
    LAYERS.forEach((l, i) => {
      take(l.id, l.level, l.op === 'pool' ? out.get(l.from)!.slices : this.weights.get(l.id)!.outputs)
      for (const [id, at] of last) if (at === i) free.push(out.get(id)!)
    })
    return out
  }

  /** Olvida los errores de antes, que no son de la limpieza. */
  private calm(): void {
    for (let i = 0; i < 8 && this.gl.getError() !== this.gl.NO_ERROR; i++);
  }

  private sheet(kind: number, format: number, w: number, h: number, depth = 0): WebGLTexture {
    const gl = this.gl
    const tex = gl.createTexture()
    if (!tex) throw new Error('There is not enough graphics memory to clean the noise.')
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(kind, tex)
    if (depth) gl.texStorage3D(kind, 1, format, w, h, depth)
    else gl.texStorage2D(kind, 1, format, w, h)
    nearest(gl, kind)
    return tex
  }

  private raw(t: THREE.Texture): WebGLTexture {
    return (this.renderer.properties.get(t) as { __webglTexture: WebGLTexture }).__webglTexture
  }

  private release(): void {
    for (const s of this.sheets) this.gl.deleteTexture(s.tex)
    this.sheets = []
    this.guides.end()
  }
}

function nearest(gl: WebGL2RenderingContext, kind: number): void {
  gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
}
