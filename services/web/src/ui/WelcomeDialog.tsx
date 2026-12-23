import { useEffect, useState } from 'react'
import { useStore } from '../store/store'
import { focusCommandLine } from './focus'
import { ThemeCards } from './ThemePicker'
import { UiIcon } from './uiIcons'
import { exampleUrl, FIRST_COMMANDS, markWelcomeSeen, WELCOME_BRAND, welcomeExamples, type WelcomeExample } from './welcome'

/**
 * Bienvenida del primer minuto: abrir un ejemplo, abrir un archivo propio o empezar a dibujar. Sale al
 * arrancar por primera vez (ver `shouldShowWelcome`) y con WELCOME (Help ▸ Welcome).
 */
export function WelcomeDialog() {
  const open = useStore((s) => s.welcomeOpen)
  return open ? <WelcomeBody /> : null
}

function WelcomeBody() {
  const closeWelcome = useStore((s) => s.closeWelcome)
  const openFromDevice = useStore((s) => s.openFromDevice)
  const openDeviceFile = useStore((s) => s.openDeviceFile)
  const notify = useStore((s) => s.notify)
  const [loading, setLoading] = useState<string | null>(null)
  const examples = welcomeExamples()

  const close = () => {
    markWelcomeSeen()
    closeWelcome()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      markWelcomeSeen()
      closeWelcome()
      focusCommandLine()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [closeWelcome])

  const openExample = async (ex: WelcomeExample) => {
    setLoading(ex.file)
    try {
      const res = await fetch(exampleUrl(ex.file))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const file = new File([await res.blob()], ex.file, { type: 'application/json' })
      close()
      await openDeviceFile(file)
    } catch (err) {
      setLoading(null)
      notify(`Could not open the example "${ex.title}": ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const openFile = () => {
    close()
    openFromDevice()
  }

  const startDrawing = () => {
    close()
    focusCommandLine()
  }

  return (
    <div className="modal-backdrop" onClick={startDrawing} data-testid="welcome">
      <div className="modal welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="welcome-title">Welcome to {WELCOME_BRAND.name}</h2>
            <p className="welcome-lede">2D drafting, 3D solids and drawing sheets, typed like a classic CAD. Pick a way to start.</p>
          </div>
          <button className="icon-btn" onClick={startDrawing} aria-label="Close" data-testid="welcome-close">
            <UiIcon name="close" />
          </button>
        </div>

        {examples.length > 0 && (
          <section className="welcome-section" aria-labelledby="welcome-examples">
            <h3 id="welcome-examples" className="welcome-label">Open an example</h3>
            <div className="welcome-examples">
              {examples.map((ex) => (
                <button
                  key={ex.file}
                  className="welcome-example"
                  onClick={() => void openExample(ex)}
                  disabled={loading !== null}
                  aria-busy={loading === ex.file}
                  data-testid={`welcome-example-${ex.file}`}
                >
                  <img src={exampleUrl(ex.image)} alt="" loading="lazy" />
                  <span className="welcome-example-title">{loading === ex.file ? 'Opening…' : ex.title}</span>
                  <span className="welcome-example-note">{ex.note}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="welcome-section" aria-labelledby="welcome-theme">
          <h3 id="welcome-theme" className="welcome-label">Choose a theme</h3>
          <ThemeCards />
        </section>

        <div className="welcome-paths">
          <section className="welcome-path" aria-labelledby="welcome-file">
            <h3 id="welcome-file" className="welcome-label">Open your file</h3>
            <p className="welcome-formats">DWG · DXF · STEP · IGES · STL · OBJ</p>
            <p className="muted">It opens in your browser; nothing is uploaded. You can also drop a file on the window.</p>
            <button className="btn primary" onClick={openFile} data-testid="welcome-open-file">
              Choose a file…
            </button>
          </section>
          <section className="welcome-path" aria-labelledby="welcome-draw">
            <h3 id="welcome-draw" className="welcome-label">Start drawing</h3>
            <ol className="welcome-commands">
              {FIRST_COMMANDS.map((c) => (
                <li key={c.cmd}>
                  <code>{c.cmd}</code>
                  <span className="muted">{c.note}</span>
                </li>
              ))}
            </ol>
            <button className="btn" onClick={startDrawing} data-testid="welcome-start">
              Go to the command line
            </button>
          </section>
        </div>

        <footer className="welcome-footer">
          {WELCOME_BRAND.repoUrl ? (
            <span>
              Free and open source ·{' '}
              <a href={WELCOME_BRAND.repoUrl} target="_blank" rel="noreferrer">
                ⭐ Star on GitHub
              </a>
              {WELCOME_BRAND.sponsorUrl && (
                <>
                  {' · '}
                  <a href={WELCOME_BRAND.sponsorUrl} target="_blank" rel="noreferrer">
                    Sponsor
                  </a>
                </>
              )}
            </span>
          ) : (
            <span />
          )}
          <span className="muted">Open it again with WELCOME (Help menu)</span>
        </footer>
      </div>
    </div>
  )
}
