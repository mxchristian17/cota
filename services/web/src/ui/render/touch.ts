/** ¿Se maneja con el dedo? Los textos dicen «Tap» y no hablan de Shift. */
export const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
export const CLICK = TOUCH ? 'Tap' : 'Click'
