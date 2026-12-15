import { useStore } from '../store/store'

/**
 * Autoversionado: después del primer guardado de un dibujo, pregunta si cada guardado deja una versión. No
 * frena la línea de comandos (scripts y agentes siguen); abrir otro dibujo la esconde.
 */
export function VersionAskBar() {
  const ask = useStore((s) => s.versionAsk)
  const key = useStore((s) => s.fsFilePath ?? s.docId)
  const answer = useStore((s) => s.versionAnswer)
  if (!ask || ask.key !== key) return null
  return (
    <div className="version-ask-bar" role="status" data-testid="version-ask">
      <span className="version-ask-text">
        Keep a version of <strong>{ask.name}</strong> on every save?
      </span>
      <button className="btn primary" onClick={() => void answer(true)} data-testid="version-ask-yes">
        Yes
      </button>
      <button className="btn" onClick={() => void answer(false)} data-testid="version-ask-no">
        No
      </button>
    </div>
  )
}
