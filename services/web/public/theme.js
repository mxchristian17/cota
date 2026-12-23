/* global document, localStorage */
// El fondo del tema elegido, antes de que cargue la aplicación (`src/ui/applyTheme.ts` lo guarda).
try {
  var saved = /^(light|dark)\|(#[0-9a-f]{6})$/.exec(localStorage.getItem('cota.themeBoot') || '')
  if (saved) {
    document.documentElement.style.colorScheme = saved[1]
    document.documentElement.style.setProperty('--c-ground', saved[2])
  }
} catch {
  /* sin almacenamiento local */
}
