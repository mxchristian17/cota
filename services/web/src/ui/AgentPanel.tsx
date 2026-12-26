import { useEffect, useRef, useState } from 'react'
import { serverMode, useAgentStore, type FeedItem } from '../agent/agentStore'
import { PROVIDERS, usesBaseUrl, type ProviderId } from '../agent/providers'
import { AUTO_COMPACT_AT, contextPct, modelInfo } from '../agent/models'
import { BRIDGE_FILE, EXTERNAL_PORT } from '../agent/external'
import { focusCommandLine } from './focus'
import { useStore } from '../store/store'
import { agentVisible } from '../core/ui/phone'
import { isPhone } from './appWindow'
import { UiIcon } from './uiIcons'
import { AgentTurnCard } from './AgentTurnCard'
import { AgentContextBar } from './AgentContextBar'
import { AgentThread } from './AgentThread'
import { AgentProfiles } from './AgentProfiles'
import { AgentMarkdown } from './agentMarkdown'
import { useRender } from '../store/render'
import { slug } from '../agent/turns'
import { sensitiveLine } from '../agent/policy'
import type { ExternalStatus } from '../agent/external'
import { api, type AgentUsage } from '../core/io/apiClient'

/** Texto de la barra del agente externo por estado (el resto: buscando el puente). */
const EXTERNAL_TEXT: Partial<Record<ExternalStatus, string>> = {
  connected: 'External agent connected: its steps appear below.',
  blocked: 'The browser blocks Cota from reaching this computer: allow local network access in the site settings (the icon left of the address) and reload.',
  pairing: 'The external agent asks to connect: allow it below.',
  taken: 'The bridge is already paired with another Cota tab: close that tab or restart the external agent.',
}

/**
 * Panel del agente (colapsable, a la derecha): conversación con un LLM que maneja Cota con las herramientas del
 * agente. Cada usuario usa su propia key; las conversaciones quedan en el navegador.
 */
export function AgentPanel() {
  // La vista de Render tapa el resto y tiene el suyo.
  const covered = useRender((s) => s.open)
  return covered ? null : <SidePanel />
}
/** El mismo panel dentro de la vista de Render. */
export const RenderAgent = () => <AgentBody onClose={() => useRender.getState().set({ agent: false })} />

function SidePanel() {
  const open = useStore((s) => agentVisible(s, isPhone()))
  const tab = useStore((s) => s.agentTab)
  const setPanel = useStore((s) => s.setAgentPanel)
  if (open) return <AgentBody />
  if (!tab) return null
  // Cerrado: una pestaña angosta a la derecha para volver a abrirlo (se quita en Options ▸ User Preferences).
  return (
    <button className="agent-tab" onClick={() => setPanel({ open: true })} title="Open the modeling agent (AGENT)" data-testid="agent-tab">
      <UiIcon name="agent" />
      <span className="agent-tab-label">Agents</span>
      <span className="agent-beta">beta</span>
    </button>
  )
}

/** Una pregunta que aparece al pie de los ajustes no puede quedar fuera de la vista. */
const reveal = (el: HTMLElement | null): void => el?.scrollIntoView({ block: 'nearest' })

/** En la vista de celular: `half` deja ver el dibujo arriba. */
export interface PhonePanel {
  half: boolean
  setHalf: (half: boolean) => void
}
export const PhoneAgent = ({ phone }: { phone: PhonePanel }) => <AgentBody phone={phone} onClose={() => useStore.getState().setAgentPanel({ open: false })} />

function AgentBody({ onClose, phone }: { onClose?: () => void; phone?: PhonePanel }) {
  const s = useAgentStore()
  const [showSettings, setShowSettings] = useState(!s.hasKey && !s.external.on)
  /** Cada vez que falta la clave al mandar: los ajustes llevan el foco a su campo. */
  const [focusKey, setFocusKey] = useState(0)
  const text = s.draft
  const feedEnd = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const conv = s.conversations.find((c) => c.id === s.currentId)
  const used = conv?.context ?? 0
  const ctxWindow = s.model().context
  const pct = contextPct(used, ctxWindow)
  // Con servidor, las conversaciones y la key son de la cuenta: se vuelven a cargar al entrar o salir (el panel puede
  // abrirse antes de que termine el inicio de sesión del arranque).
  const email = useStore((st) => st.email)

  useEffect(() => {
    void useAgentStore.getState().load()
  }, [email])
  useEffect(() => {
    // Bloque sin valor de retorno: en Chrome reciente scrollIntoView devuelve una promesa, y un efecto sólo puede
    // devolver su función de limpieza.
    if (!phone && (s.feed.length || s.pending)) feedEnd.current?.scrollIntoView({ block: 'end' })
  }, [s.feed.length, s.pending])
  // Los ajustes se abren solos mientras no haya key (también al saberse, al cargar, que ya hay una en el servidor).
  useEffect(() => {
    setShowSettings(!s.hasKey && !s.external.on)
  }, [s.hasKey, s.external.on])
  // Conectado un agente externo, la conversación necesita el lugar (sus pasos y lo que pide aprobar).
  useEffect(() => {
    if (s.external.status === 'connected') setShowSettings(false)
  }, [s.external.status])
  // PROMPT deja el pedido escrito: el foco va a la caja del mensaje, al final del texto, para revisarlo y mandarlo con
  // Enter. Después de la tecla que cerró el comando: si no, su salto de línea caería en la caja.
  useEffect(() => {
    if (!s.promptSeq) return
    const t = setTimeout(() => {
      const el = input.current
      el?.focus()
      el?.setSelectionRange(el.value.length, el.value.length)
    }, 0)
    return () => clearTimeout(t)
  }, [s.promptSeq])

  // Un lote por aprobar lleva el foco a Run (Enter lo corre, Esc lo rechaza), salvo que el usuario esté escribiendo en
  // otro lado (un campo con texto, la línea de comandos a medio escribir): ahí un Enter suyo no debe aprobar nada.
  const runBtn = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const pendingScript = s.pending?.script
  useEffect(() => {
    if (pendingScript === undefined) return
    const a = document.activeElement
    const idleCommandLine = a instanceof HTMLInputElement && a.dataset.testid === 'command-input' && !a.value
    if (!a || a === document.body || idleCommandLine || panel.current?.contains(a)) runBtn.current?.focus()
  }, [pendingScript])

  // El mensaje se borra sólo si se mandó: sin clave queda escrito y se muestran los ajustes con el foco en la clave.
  const openKeySettings = () => {
    setShowSettings(true)
    setFocusKey((n) => n + 1)
  }
  const send = () => {
    const t = text
    void s.send(t, () => useAgentStore.getState().draft === t && s.setDraft('')).then((r) => {
      if (r === 'no-key') openKeySettings()
    })
  }
  /** El botón que resuelve el último error (seguir, compactar o ir a los ajustes). */
  const remedy = (f: Extract<FeedItem, { kind: 'error' }>) => {
    if (f.remedy === 'continue') return <button className="btn btn-sm" disabled={s.running} onClick={() => void s.resume()} data-testid="agent-continue">Continue</button>
    if (f.remedy === 'compact') return <button className="btn btn-sm" disabled={s.running} onClick={() => void s.compact()} data-testid="agent-error-compact">Compact</button>
    if (f.remedy === 'settings') return <button className="btn btn-sm" onClick={openKeySettings} data-testid="agent-error-settings">Settings</button>
    return null
  }

  return (
    <aside className="agent-panel" data-testid="agent-panel" ref={panel}>
      <div className="agent-head">
        <strong>Agent</strong>
        <span className="agent-beta" title="Beta: the agent is new and can make mistakes; check what it builds.">beta</span>
        <select className="field agent-convs" value={s.currentId ?? ''} onChange={(e) => (e.target.value ? s.openChat(e.target.value) : s.newChat())} data-testid="agent-convs">
          <option value="">New conversation</option>
          {s.conversations.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <button className="icon-btn" title="Settings" onClick={() => setShowSettings(!showSettings)} data-testid="agent-settings-btn" aria-pressed={showSettings}>
          <UiIcon name="gear" />
        </button>
        {phone && (
          <button className="icon-btn" title={phone.half ? 'Full screen' : 'See the drawing'} aria-label={phone.half ? 'Full screen' : 'See the drawing'} aria-pressed={phone.half} onClick={() => phone.setHalf(!phone.half)} data-testid="agent-half">
            <UiIcon name="arrow-down" />
          </button>
        )}
        <button
          className="icon-btn"
          title="Close"
          onClick={() => {
            if (onClose) return onClose()
            s.toggle(false)
            focusCommandLine()
          }}
          data-testid="agent-close"
        >
          <UiIcon name="close" />
        </button>
      </div>
      {conv && <ConversationActions id={conv.id} title={conv.title} />}
      {showSettings && !s.pending && <Settings onDone={() => setShowSettings(false)} focusKey={focusKey} />}
      {s.external.on && (
        <div className={`agent-ext-bar agent-ext-${s.external.status}`} data-testid="agent-external-bar">
          <span>
            {EXTERNAL_TEXT[s.external.status] ?? `Waiting for the external agent (bridge on port ${s.external.port})…`}
          </span>
          <button className="btn btn-sm" onClick={() => s.setExternal({ on: false })} data-testid="agent-external-off">
            Disconnect
          </button>
        </div>
      )}
      {s.external.pair && (
        <div className="agent-approve agent-pair" data-testid="agent-pair" role="group" aria-label="Allow the external agent?">
          <div>
            {s.external.pair.session
              ? `An external agent (bridge ${s.external.pair.version}, session ${s.external.pair.session.slice(0, 8)}) wants to work on this drawing. Allow it only if the bridge you started shows the same session code.`
              : `An external agent (bridge ${s.external.pair.version || 'of an older version'}, without pairing) wants to work on this drawing. Allow it only if you started it.`}
          </div>
          <div className="agent-row">
            <button className="btn ghost" onClick={() => s.answerPair(false)} data-testid="agent-pair-deny">
              Deny
            </button>
            <button className="btn primary" onClick={() => s.answerPair(true)} data-testid="agent-pair-allow">
              Allow
            </button>
          </div>
        </div>
      )}
      <div
        className={`agent-meter${pct >= AUTO_COMPACT_AT * 100 ? ' agent-meter-high' : ''}`}
        title={`${used.toLocaleString()} of ${ctxWindow.toLocaleString()} tokens. At ${AUTO_COMPACT_AT * 100}% the next message compacts the conversation first.`}
        data-testid="agent-meter"
      >
        <span>Context {pct}%</span>
        <div className="agent-bar">
          <div style={{ width: `${pct}%` }} />
        </div>
        <button className="btn btn-sm" disabled={!conv?.messages.length || s.running} onClick={() => void s.compact()} data-testid="agent-compact">
          Compact
        </button>
      </div>
      <AgentContextBar />
      {!s.privacyOk && (
        <div className="agent-privacy" data-testid="agent-privacy" role="note">
          <span>
            What is sent: your messages, the parts of the drawing the agent reads (descriptions and texts) and images of the view, with the quick renders it asks
            for, go to the AI provider you chose{serverMode() ? ', through this server' : ''}. The free tiers of some providers may use requests for training. API keys are
            never included in exported conversations.
          </span>
          <button className="btn btn-sm" onClick={s.ackPrivacy} data-testid="agent-privacy-ok">
            Got it
          </button>
        </div>
      )}
      <div className="agent-feed" data-testid="agent-feed" role="log" aria-live="polite" aria-relevant="additions">
        {!s.feed.length && (
          <div className="empty-state">
            <UiIcon name="agent" />
            <p className="muted agent-hint">
              {onClose && !phone ? 'Ask for the picture you want, e.g. “walnut on the doors, afternoon light and a low camera from the left”.' : 'Ask for what you want to model, e.g. “a 100×60 plate with four Ø8 holes 10 mm from the corners”.'}
            </p>
          </div>
        )}
        {s.feed.map((f, i) => {
          if (f.kind === 'tool')
            return (
              <div key={i} className={`agent-tool${f.isError ? ' agent-err' : ''}`}>
                {f.name} · {f.summary}
              </div>
            )
          if (f.kind === 'error')
            return (
              <div key={i} className="agent-msg agent-error" role="alert" data-testid="agent-error">
                <div>{f.text}</div>
                {f.action && <div className="agent-error-action">{f.action}</div>}
                {i === s.feed.length - 1 && !s.running && remedy(f)}
              </div>
            )
          if (f.kind === 'turn') return <AgentTurnCard key={i} item={f} index={i} />
          if (f.kind === 'thread') return <AgentThread key={i} item={f} />
          if (f.kind === 'assistant')
            return (
              <div key={i} className="agent-msg agent-assistant">
                <AgentMarkdown text={f.text} />
              </div>
            )
          if (f.kind === 'check')
            return (
              <div key={i} className="agent-check" data-testid="agent-check">
                <div className="agent-check-title">{f.scope === 'turn' ? 'Still to review at the end of the turn' : 'Geometry warnings'}</div>
                {f.lines.map((l) => (
                  <div key={l}>{l}</div>
                ))}
              </div>
            )
          return (
            <div key={i} className={`agent-msg agent-${f.kind}`}>
              {f.text}
            </div>
          )
        })}
        {s.pending && (
          <div
            className="agent-approve"
            data-testid="agent-approve"
            role="group"
            aria-label={s.pending.what?.title ?? 'Run these commands?'}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.preventDefault()
              e.stopPropagation()
              s.answer(false)
            }}
          >
            <div className="muted">{`${s.pending.from ? `${s.pending.from} asks: ` : ''}${s.pending.what?.title ?? 'Run these commands?'}${phone ? '' : ` (Enter ${s.pending.what ? 'accepts' : 'runs'}, Esc rejects)`}`}</div>
            <pre>{s.pending.script}</pre>
            {s.pending.what?.always && (
              <div className="agent-sensitive" data-testid="agent-sensitive">
                {s.pending.what.always}
              </div>
            )}
            {s.pending.sensitive.length > 0 && (
              <div className="agent-sensitive" data-testid="agent-sensitive">
                {sensitiveLine(s.pending.sensitive)}
              </div>
            )}
            {!s.pending.what && <div className={`agent-preview${s.pending.preview?.kind === 'ghost' ? ' agent-preview-ghost' : ''}`} data-testid="agent-preview">
              {s.pending.line ?? 'Preparing the preview…'}
            </div>}
            <div className="agent-row">
              <button className="btn ghost" onClick={() => s.answer(false)} data-testid="agent-reject">
                Reject
              </button>
              <button ref={runBtn} className="btn primary" onClick={() => s.answer(true)} onKeyDown={(e) => e.key === 'Enter' && e.stopPropagation()} data-testid="agent-accept">
                {s.pending.what ? (s.pending.what.always ? 'Render' : 'Apply') : 'Run'}
              </button>
            </div>
            {s.queued > 0 && (
              <div className="muted agent-small" data-testid="agent-queued">
                {`${s.queued} more ${s.queued === 1 ? 'step' : 'steps'} of the sub-agents waiting their turn.`}
              </div>
            )}
          </div>
        )}
        {s.running && !s.pending && <div className="muted agent-hint">Working…</div>}
        <div ref={feedEnd} />
      </div>
      <div className="agent-input">
        <textarea
          ref={input}
          className="field"
          value={text}
          placeholder={phone ? 'Message the agent' : 'Message the agent (Enter sends, Shift+Enter new line)'}
          onChange={(e) => s.setDraft(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            // Con el teclado del teléfono, Enter es un renglón nuevo: se manda con el botón.
            if (e.key === 'Enter' && !e.shiftKey && !phone) {
              e.preventDefault()
              send()
            }
          }}
          data-testid="agent-input"
        />
        <div className="agent-row">
          <select className="field" value={s.settings.mode} onChange={(e) => s.setSettings({ mode: e.target.value as 'auto' | 'ask' })} title="Apply mode" data-testid="agent-mode">
            <option value="ask">Ask before running</option>
            <option value="auto">Run automatically</option>
          </select>
          {s.running ? (
            <button className="btn" onClick={s.stop} data-testid="agent-stop">
              Stop
            </button>
          ) : (
            <button className="btn primary" onClick={send} disabled={!text.trim()} data-testid="agent-send">
              Send
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}

/** Renombrar, exportar (JSON sin keys) y borrar la conversación abierta. */
function ConversationActions({ id, title }: { id: string; title: string }) {
  const { renameChat, deleteChat, exportChat, running } = useAgentStore()
  const [mode, setMode] = useState<'idle' | 'rename' | 'delete'>('idle')
  const [name, setName] = useState(title)
  const download = async () => {
    const json = await exportChat(id)
    if (!json) return
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${slug(title)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  if (mode === 'rename')
    return (
      <form
        className="agent-conv-actions"
        onSubmit={(e) => {
          e.preventDefault()
          renameChat(id, name)
          setMode('idle')
        }}
      >
        <input
          className="field"
          value={name}
          autoFocus
          aria-label="Conversation name"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Escape') setMode('idle')
          }}
          data-testid="agent-rename-input"
        />
        <button className="btn btn-sm primary" type="submit" data-testid="agent-rename-save">
          Save
        </button>
      </form>
    )
  if (mode === 'delete')
    return (
      <div className="agent-conv-actions" role="alert">
        <span>Delete this conversation? The drawing keeps what was built.</span>
        <button className="btn btn-sm" onClick={() => setMode('idle')}>
          Cancel
        </button>
        <button
          className="btn btn-sm danger"
          onClick={() => {
            setMode('idle')
            void deleteChat(id)
          }}
          data-testid="agent-delete-confirm"
        >
          Delete
        </button>
      </div>
    )
  return (
    <div className="agent-conv-actions">
      <button
        className="btn btn-sm"
        onClick={() => {
          setName(title)
          setMode('rename')
        }}
        data-testid="agent-rename"
      >
        Rename
      </button>
      <button className="btn btn-sm" onClick={() => void download()} title="Download it as JSON, without API keys (it can become an evaluation case)" data-testid="agent-export">
        Export
      </button>
      <button className="btn btn-sm" disabled={running} onClick={() => setMode('delete')} data-testid="agent-delete">
        Delete
      </button>
    </div>
  )
}

const EXTERNAL_DOC = 'https://github.com/mxchristian17/cota/blob/main/docs/external-agents.md'

/** Agente externo (OpenCode, Claude Code…): se conecta al puente MCP que ese agente arranca en esta computadora. */
function ExternalAgent() {
  const ext = useAgentStore((s) => s.external)
  const setExternal = useAgentStore((s) => s.setExternal)
  const [port, setPort] = useState(String(ext.port))
  const portNum = () => {
    const n = Math.round(Number(port))
    return n >= 1024 && n <= 65535 ? n : EXTERNAL_PORT
  }
  return (
    <div className="agent-external" data-testid="agent-external">
      <strong>External agent</strong>
      <p className="muted agent-small">
        An agent on this computer (OpenCode, Claude Code, Codex…) can work on this drawing with its own model (DeepSeek, for example). Start it with the Cota
        bridge,{' '}
        <a href={BRIDGE_FILE} download data-testid="agent-external-file">
          {BRIDGE_FILE}
        </a>{' '}
        (
        <a href={EXTERNAL_DOC} target="_blank" rel="noreferrer">
          how
        </a>
        ), and connect.
      </p>
      <div className="agent-row agent-ext-row">
        <label className="agent-ext-port">
          Port
          <input className="field" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} onBlur={() => ext.on && portNum() !== ext.port && setExternal({ port: portNum() })} data-testid="agent-external-port" />
        </label>
        <button className="btn" onClick={() => setExternal({ on: !ext.on, port: portNum() })} data-testid="agent-external-on">
          {ext.on ? 'Disconnect' : 'Connect'}
        </button>
      </div>
    </div>
  )
}

/** Proveedor, modelo y key. La primera key pregunta si se guarda en el navegador (una sola vez). */
function Settings({ onDone, focusKey = 0 }: { onDone: () => void; focusKey?: number }) {
  const keyInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focusKey) keyInput.current?.focus()
  }, [focusKey])
  const s = useAgentStore()
  const [key, setKey] = useState('')
  const p = PROVIDERS[s.settings.provider]
  const server = serverMode()
  return (
    <div className="agent-settings form" data-testid="agent-settings">
      <label>
        Provider
        <select className="field" value={s.settings.provider} onChange={(e) => s.setSettings({ provider: e.target.value as ProviderId })} data-testid="agent-provider">
          {(Object.keys(PROVIDERS) as ProviderId[]).filter((id) => id !== 'server').map((id) => (
            <option key={id} value={id}>
              {PROVIDERS[id].label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Model
        <input className="field" value={s.settings.model} onChange={(e) => s.setSettings({ model: e.target.value })} data-testid="agent-model" />
      </label>
      <label>
        Context window (tokens)
        <input
          className="field"
          inputMode="numeric"
          value={s.settings.contextWindow || ''}
          placeholder={`Automatic: ${modelInfo(server ? s.serverModel : s.settings.model).context.toLocaleString()}`}
          onChange={(e) => s.setSettings({ contextWindow: Math.max(0, Math.round(Number(e.target.value.replace(/\D/g, '')) || 0)) })}
          data-testid="agent-context"
        />
      </label>
      {usesBaseUrl(s.settings.provider) && (
        <label>
          Base URL
          <input className="field" value={s.settings.baseUrl} placeholder="https://api.example.com/v1" onChange={(e) => s.setSettings({ baseUrl: e.target.value })} data-testid="agent-base" />
        </label>
      )}
      <label>
        API key {s.hasKey && <span className="muted">(set)</span>}
        <input ref={keyInput} className="field" type="password" autoComplete="off" value={key} placeholder={s.hasKey ? '••••••••' : 'Paste your key'} onChange={(e) => setKey(e.target.value)} data-testid="agent-key" />
      </label>
      <p className="muted agent-small" data-testid="agent-key-note">
        {server
          ? 'Your key is saved on the server for your account, encrypted, and never comes back to the browser. Cota has no key of its own.'
          : `Your key goes only from this browser to ${p.label}. Cota has no key of its own.`}{' '}
        {p.keyUrl && (
          <a href={p.keyUrl} target="_blank" rel="noreferrer">
            Get a key
          </a>
        )}
      </p>
      {!server && p.note && (
        <p className="muted agent-small" data-testid="agent-provider-note">
          {p.note}
        </p>
      )}
      {s.keyAwaitingDecision ? (
        <div className="agent-approve" ref={reveal} data-testid="agent-key-decision">
          <strong>Remember this key in this browser?</strong>
          <p className="agent-small">
            If you remember it, it is stored unencrypted in this browser’s storage: anyone using this browser profile, or a
            malicious extension, could read it. Do it only on your own computer, and prefer a key with a spending limit.
            If not, it stays in memory and you paste it again after reloading. You choose once; the choice is kept.
          </p>
          <div className="agent-row">
            <button className="btn" onClick={() => void s.decideKey('session').then(onDone)} data-testid="agent-key-session">
              Only this session
            </button>
            <button className="btn primary" onClick={() => void s.decideKey('remember').then(onDone)} data-testid="agent-key-remember">
              Remember on this device
            </button>
          </div>
        </div>
      ) : (
        <div className="agent-row">
          {s.hasKey && (
            <button className="btn" onClick={() => void s.forgetKey()} data-testid="agent-key-forget">
              Forget key
            </button>
          )}
          <button
            className="btn primary"
            disabled={!key.trim() && !s.hasKey}
            onClick={() => {
              const k = key
              setKey('')
              void s.setKey(k).then(() => useAgentStore.getState().keyAwaitingDecision === null && onDone())
            }}
            data-testid="agent-save"
          >
            Save
          </button>
        </div>
      )}
      <AgentProfiles />
      {server && <ServerUsage />}
      <ExternalAgent />
    </div>
  )
}

const n = (x: number) => x.toLocaleString('en-US')

/** Uso del agente en este servidor: pasos y tokens de hoy y de 30 días, con los límites que haya. */
function ServerUsage() {
  const [usage, setUsage] = useState<AgentUsage | null | 'error'>(null)
  useEffect(() => {
    let live = true
    api.agentUsage().then(
      (u) => live && setUsage(u),
      () => live && setUsage('error'),
    )
    return () => {
      live = false
    }
  }, [])
  if (usage === null) return null
  if (usage === 'error') return <p className="muted agent-small" data-testid="agent-usage">Usage on this server is not available right now.</p>
  const { today, last_30_days: month, daily_token_budget: budget, rate_per_minute: rate } = usage
  const limits = [rate ? `${n(rate)} steps per minute` : '', budget ? `${n(budget)} tokens per day` : ''].filter(Boolean).join(' and ')
  return (
    <div className="agent-usage agent-small" data-testid="agent-usage">
      <strong>Usage on this server</strong>
      <div data-testid="agent-usage-today">
        Today: {n(today.requests)} {today.requests === 1 ? 'step' : 'steps'} · {n(today.tokens)}
        {budget ? ` of ${n(budget)}` : ''} tokens
      </div>
      <div data-testid="agent-usage-month">
        Last 30 days: {n(month.requests)} {month.requests === 1 ? 'step' : 'steps'} · {n(month.tokens)} tokens
      </div>
      <div className="muted">{limits ? `Limits: ${limits} (UTC days).` : 'No usage limits on this server.'}</div>
    </div>
  )
}
