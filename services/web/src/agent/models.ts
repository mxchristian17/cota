/**
 * Lo que el agente necesita saber de cada modelo: ventana de contexto (tokens), si ve imágenes y si llama herramientas.
 * Se busca por el nombre del modelo (también con prefijo de OpenRouter, p. ej. `google/gemini-…:free`); lo que no está
 * en la tabla usa el valor por defecto. El usuario puede fijar la ventana a mano en los ajustes (override).
 */
export interface ModelInfo {
  /** Ventana de contexto en tokens: el 100 % del medidor. */
  context: number
  /** Acepta imágenes (las capturas de `capture_view`). */
  vision: boolean
  /** Acepta herramientas (function calling): sin ellas el agente no puede trabajar. */
  tools: boolean
}

/** Ventana de un modelo desconocido. */
export const FALLBACK_CONTEXT = 128_000
/** Con este uso del contexto, el próximo mensaje compacta antes la conversación. */
export const AUTO_COMPACT_AT = 0.85

const DEFAULT: ModelInfo = { context: FALLBACK_CONTEXT, vision: true, tools: true }

/** De lo más específico a lo más general: gana la primera que coincide. */
const TABLE: Array<[RegExp, Partial<ModelInfo>]> = [
  [/gemma/i, { context: 128_000, tools: false }],
  [/gemini/i, { context: 1_048_576 }],
  [/claude/i, { context: 200_000 }],
  [/gpt-4\.1/i, { context: 1_047_576 }],
  [/gpt-4o/i, { context: 128_000 }],
  [/gpt-5/i, { context: 400_000 }],
  // DeepSeek V4 y V4.1 (`deepseek-flash`, `deepseek-v4-pro`, `deepseek-v4-flash`): 1M; los viejos por OpenRouter, 128k.
  [/deepseek-(?:v4|flash|pro)/i, { context: 1_000_000, vision: false }],
  [/deepseek/i, { context: 128_000, vision: false }],
  // Kimi (Moonshot): K3 1M y con visión; K2.5 256k con visión; K2 y `moonshot-v1-*` sólo texto.
  [/kimi-k3/i, { context: 1_000_000 }],
  [/kimi-k2\.5/i, { context: 262_144 }],
  [/kimi|moonshot/i, { context: 128_000, vision: false }],
  // GLM (Z.ai): los «V» ven imágenes (4.6V 128k; los otros, 64k); los Flash gratis y los de texto no.
  [/glm-4\.6v/i, { context: 128_000 }],
  [/glm-[\d.]+v/i, { context: 64_000 }],
  [/glm-[\d.]+-flash/i, { context: 128_000, vision: false }],
  [/glm-4\.[67]/i, { context: 200_000, vision: false }],
  [/glm/i, { context: 128_000, vision: false }],
]

/** Datos del modelo; `contextOverride` > 0 reemplaza la ventana de la tabla. */
export function modelInfo(model: string, contextOverride = 0): ModelInfo {
  const hit = TABLE.find(([re]) => re.test(model))?.[1] ?? {}
  const info = { ...DEFAULT, ...hit }
  return contextOverride > 0 ? { ...info, context: Math.round(contextOverride) } : info
}

/** Porcentaje del contexto usado (0–100, entero). */
export const contextPct = (used: number, window: number): number => (window > 0 ? Math.min(100, Math.round((used / window) * 100)) : 0)

/** Si conviene compactar antes del próximo mensaje (uso ≥ 85 % de la ventana). */
export const shouldCompact = (used: number, window: number): boolean => window > 0 && used >= AUTO_COMPACT_AT * window
