import * as THREE from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import type { LensCamera } from './build'
import { lensSamples, type Span } from './denoiseNet'

/** Lo que el motor WebGL 2 ya tiene en la placa: la escena en una sola malla y sus materiales. */
export interface GuideScene {
  /** Esquinas de triángulos. */
  corners: number
  index: THREE.Texture
  position: THREE.Texture
  /** Normal, tangente y UV de cada vértice, una capa cada una. */
  attributes: THREE.Texture
  materialIndex: THREE.Texture
  materials: THREE.Texture
  textures: THREE.Texture
}

/** Cuántas veces se dibuja la escena para promediar los bordes; con la lente abierta, también el desenfoque. */
const SHARP = 16
const BLURRED = 48

const VERTEX = /* glsl */ `
  uniform highp usampler2D index;
  uniform highp usampler2D materialIndex;
  uniform highp sampler2D points;
  uniform highp sampler2DArray attributes;
  uniform mat4 clip;
  flat out uint vMaterial;
  out vec3 vNormal;
  out vec4 vTangent;
  out vec2 vUv;
  out float vDepth;
  ivec2 at( uint i, int width ) { return ivec2( int( i ) % width, int( i ) / width ); }
  void main() {
    uint corner = uint( gl_VertexID );
    uint v = texelFetch( index, at( corner / 3u, textureSize( index, 0 ).x ), 0 )[ corner % 3u ];
    ivec2 a = at( v, textureSize( attributes, 0 ).x );
    vMaterial = texelFetch( materialIndex, at( v, textureSize( materialIndex, 0 ).x ), 0 ).r;
    vNormal = texelFetch( attributes, ivec3( a, 0 ), 0 ).xyz;
    vTangent = texelFetch( attributes, ivec3( a, 1 ), 0 );
    vUv = texelFetch( attributes, ivec3( a, 2 ), 0 ).xy;
    gl_Position = clip * vec4( texelFetch( points, at( v, textureSize( points, 0 ).x ), 0 ).xyz, 1.0 );
    vDepth = gl_Position.w;
  }
`

// Los lugares de cada dato en `materials` son los de three-gpu-pathtracer 0.0.23 (`material_struct.glsl.js`).
const FRAGMENT = /* glsl */ `
  precision highp sampler2DArray;
  uniform sampler2D materials;
  uniform sampler2DArray textures;
  uniform float weight;
  uniform int turn;
  flat in uint vMaterial;
  in vec3 vNormal;
  in vec4 vTangent;
  in vec2 vUv;
  in float vDepth;
  layout( location = 0 ) out vec4 outAlbedo;
  layout( location = 1 ) out vec4 outNormal;
  vec4 field( int k ) {
    int i = int( vMaterial ) * 45 + k;
    int width = textureSize( materials, 0 ).x;
    return texelFetch( materials, ivec2( i % width, i / width ), 0 );
  }
  vec2 place( int k ) {
    vec3 p = vec3( vUv, 1.0 );
    return vec2( dot( field( k ).xyz, p ), dot( field( k + 1 ).xyz, p ) );
  }
  void main() {
    vec4 color = field( 0 );
    vec4 relief = field( 4 );
    vec4 look = field( 13 );
    vec4 albedo = vec4( color.rgb, look.g );
    int map = int( round( color.a ) );
    if ( map != -1 ) albedo *= texture( textures, vec3( place( 15 ), map ) );
    int alphaMap = int( round( look.r ) );
    if ( alphaMap != -1 ) albedo.a *= texture( textures, vec3( vUv, alphaMap ) ).x;
    // Lo que deja pasar luz se ve en una parte de las corridas, como en la imagen.
    float grain = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) + float( turn ) * 0.61803399 );
    if ( look.b != 0.0 ? albedo.a < look.b : field( 14 ).a != 0.0 && albedo.a <= grain ) discard;
    vec3 n = normalize( vNormal );
    int normalMap = int( round( relief.r ) );
    if ( normalMap != -1 && length( vTangent.xyz ) > 0.0 ) {
      vec3 t = normalize( vTangent.xyz );
      vec3 b = normalize( cross( n, t ) * vTangent.w );
      vec3 s = texture( textures, vec3( place( 25 ), normalMap ) ).xyz * 2.0 - 1.0;
      s.xy *= relief.gb;
      n = normalize( mat3( t, b, n ) * s );
    }
    if ( ! gl_FrontFacing ) n = - n;
    // Un vidrio no tiene color propio: va blanco, como pide Open Image Denoise.
    outAlbedo = vec4( mix( clamp( albedo.rgb, 0.0, 1.0 ), vec3( 1.0 ), field( 2 ).g ), 1.0 ) * weight;
    outNormal = vec4( n, 1.0 ) * weight;
    gl_FragDepth = log2( 1.0 + 1000.0 * vDepth ) / 24.0;
  }
`

const SUM = /* glsl */ `
  uniform sampler2D albedo;
  uniform sampler2D normal;
  layout( location = 0 ) out vec4 a;
  layout( location = 1 ) out vec4 n;
  void main() {
    a = texelFetch( albedo, ivec2( gl_FragCoord.xy ), 0 );
    n = texelFetch( normal, ivec2( gl_FragCoord.xy ), 0 );
  }
`

const target = (side: [number, number], depth: boolean): THREE.WebGLRenderTarget =>
  new THREE.WebGLRenderTarget(...side, { count: 2, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: depth, generateMipmaps: false })

/**
 * El color propio y la normal de lo que se ve en cada punto, sin ruido: con eso la limpieza distingue un borde o una
 * textura de una mancha. Los dibuja desde los datos del motor, sin volver a subir el modelo.
 */
export class Guides {
  private readonly scene = new THREE.Scene()
  private readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly adder = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: SUM,
    uniforms: { albedo: { value: null }, normal: { value: null } },
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    depthTest: false,
    depthWrite: false,
  })
  private readonly sum = new FullScreenQuad(this.adder)
  private drawn: THREE.WebGLRenderTarget | null = null
  private added: THREE.WebGLRenderTarget | null = null

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const uniform = (): THREE.IUniform => ({ value: null })
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.DoubleSide,
      uniforms: { index: uniform(), materialIndex: uniform(), points: uniform(), attributes: uniform(), materials: uniform(), textures: uniform(), clip: { value: new THREE.Matrix4() }, weight: { value: 1 }, turn: { value: 0 } },
    })
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material)
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
  }

  get albedo(): THREE.Texture {
    return this.added!.textures[0]
  }
  get normal(): THREE.Texture {
    return this.added!.textures[1]
  }

  begin(scene: GuideScene, side: [number, number]): void {
    this.end()
    this.drawn = target(side, true)
    this.added = target(side, false)
    const u = this.mesh.material.uniforms
    u.index.value = scene.index
    u.materialIndex.value = scene.materialIndex
    u.points.value = scene.position
    u.attributes.value = scene.attributes
    u.materials.value = scene.materials
    u.textures.value = scene.textures
    this.mesh.geometry.setDrawRange(0, scene.corners)
    this.adder.uniforms.albedo.value = this.drawn.textures[0]
    this.adder.uniforms.normal.value = this.drawn.textures[1]
  }

  /** Dibuja las guías de un mosaico; se detiene en cada corrida, con lo que costó. */
  *draw(camera: LensCamera, width: number, height: number, x: Span, y: Span): Generator<number> {
    const [drawn, added] = [this.drawn!, this.added!]
    const runs = lensSamples(camera.bokehSize > 0 ? BLURRED : SHARP)
    // Radio de la lente en metros: `bokehSize` es su diámetro en milímetros.
    const lens = camera.bokehSize / 2000
    const u = this.mesh.material.uniforms
    for (const t of [drawn, added]) {
      t.viewport.set(0, 0, x.size, y.size)
      t.scissor.set(0, 0, x.size, y.size)
    }
    u.weight.value = 1 / runs.length
    for (const [i, s] of runs.entries()) {
      this.keep(() => {
        clipFor(u.clip.value as THREE.Matrix4, camera, { x: s.x / width, y: s.y / height, u: s.u * lens, v: s.v * lens }, crop(width, x), crop(height, y))
        u.turn.value = i
        this.renderer.autoClear = true
        this.renderer.setRenderTarget(drawn)
        this.renderer.render(this.scene, camera)
        this.renderer.setRenderTarget(added)
        if (i === 0) this.renderer.clear()
        this.renderer.autoClear = false
        this.sum.render(this.renderer)
      })
      yield 12 * this.mesh.geometry.drawRange.count + 40 * x.size * y.size
    }
  }

  /** Deja el motor como estaba. */
  private keep(work: () => void): void {
    const r = this.renderer
    const auto = r.autoClear
    try {
      work()
    } finally {
      r.autoClear = auto
      r.setRenderTarget(null)
    }
  }

  end(): void {
    this.drawn?.dispose()
    this.added?.dispose()
    this.drawn = this.added = null
  }

  dispose(): void {
    this.end()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.adder.dispose()
    this.sum.dispose()
  }
}

/** Escala y corrimiento que llevan un mosaico a todo el cuadro. */
export function crop(length: number, s: Span): [number, number] {
  return [length / s.size, (length - 2 * s.at - s.size) / s.size]
}

/** De la escena al cuadro del mosaico, con la cámara corrida dentro del punto (`x`, `y`) y de la lente (`u`, `v`, en metros). */
export function clipFor(out: THREE.Matrix4, camera: LensCamera, at: { x: number; y: number; u: number; v: number }, [sx, tx]: [number, number], [sy, ty]: [number, number]): THREE.Matrix4 {
  const p = camera.projectionMatrix.clone()
  // El plano de foco queda quieto; lo demás se corre.
  p.elements[8] -= (p.elements[0] * at.u) / camera.focusDistance + 2 * at.x
  p.elements[9] -= (p.elements[5] * at.v) / camera.focusDistance + 2 * at.y
  const view = new THREE.Matrix4().makeTranslation(-at.u, -at.v, 0).multiply(new THREE.Matrix4().copy(camera.matrixWorld).invert())
  return out.set(sx, 0, 0, tx, 0, sy, 0, ty, 0, 0, 1, 0, 0, 0, 0, 1).multiply(p).multiply(view)
}
