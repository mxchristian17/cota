import { useEffect } from 'react'
import { useStore } from '../store/store'
import type { Entity } from '../core/document/types'
import { focusCommandLine } from './focus'

const stop = (e: React.MouseEvent): void => e.stopPropagation()

/**
 * Barra de la edición de una operación (EDITFEATURE): qué se está editando y cómo se termina. Mientras se edita un boceto, la pieza se ve tenue detrás para ubicarse.
 */
export function FeatureEditBar() {
  const edit = useStore((s) => s.doc.featureEdit)
  const doc = useStore((s) => s.doc)
  const setOverlay = useStore((s) => s.setAgentOverlay)
  const runScript = useStore((s) => s.runScript)
  useStore((s) => s.version)
  const sketchOf = edit?.kind === 'sketch' ? edit.solid : null
  useEffect(() => {
    const solid = sketchOf ? doc.getEntity(sketchOf) : undefined
    if (!solid || useStore.getState().agentOverlay) return
    const mine = { ghosts: [{ ...solid, id: 'feature-context' } as Entity], marks: [], tone: 'context' as const }
    setOverlay(mine)
    return () => {
      if (useStore.getState().agentOverlay === mine) setOverlay(null)
    }
  }, [sketchOf, doc, setOverlay])
  if (!edit) return null
  const end = (how: 'Save' | 'Discard'): void => {
    void runScript(`ENDFEATURE ${how}`, { fresh: true, finish: 'cancel' }).finally(focusCommandLine)
  }
  return (
    <div className="block-editor-bar" role="group" aria-label="Operation being edited" data-testid="feature-edit-bar" onMouseDown={stop} onMouseUp={stop}>
      <span>
        Editing <b>{edit.label}</b>
      </span>
      <button onClick={() => end('Save')}>Finish</button>
      <button className="quiet" onClick={() => end('Discard')}>
        Discard
      </button>
    </div>
  )
}
