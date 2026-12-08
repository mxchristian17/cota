import { createRoot } from 'react-dom/client'
import App from './App'
import { installGlobalErrorHandlers } from './core/errors'
import { startAnalytics } from './analytics'
import { ErrorBanner, ErrorGuard } from './ui/ErrorBanner'
import { NoteEditor } from './ui/NoteEditor'
import { TextEditor } from './ui/TextEditor'
import { scriptingDeps } from './agent/agentStore'
import { createScriptingApi, installScriptingApi } from './agent/scriptingApi'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('Root element #root not found')
installGlobalErrorHandlers()
// API de scripting: `window.cota` maneja el dibujo con las herramientas y la aprobación del agente.
installScriptingApi(window, createScriptingApi(scriptingDeps()))
createRoot(container).render(
  <>
    <ErrorGuard>
      <App />
    </ErrorGuard>
    <ErrorBanner />
    <NoteEditor />
    <TextEditor />
  </>,
)

// Estadísticas de visitas: sólo en la demo pública, si su build las configura (ver analytics.ts).
if (import.meta.env.PROD) window.addEventListener('load', () => startAnalytics())

// App instalable: el service worker guarda la app en el equipo para abrirla sin conexión. Sólo en el
// build (en desarrollo serviría archivos viejos).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {})
  })
}
