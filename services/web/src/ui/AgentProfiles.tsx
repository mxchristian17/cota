import { useState } from 'react'
import { serverMode, serverProvider, useAgentStore } from '../agent/agentStore'
import { OPENAI_BASE, PROVIDERS, usesBaseUrl, type ProviderId } from '../agent/providers'
import { MAX_PROFILES, type ModelProfile } from '../agent/subagents'
import type { ServerProfile } from '../core/io/apiClient'

/** Un perfil en edición; en modo servidor, con la key nueva (vacía = la guardada). */
type Draft = ModelProfile & { key?: string; hasKey?: boolean }

const PROVIDER_IDS = (Object.keys(PROVIDERS) as ProviderId[]).filter((id) => id !== 'server')

/** Perfil del servidor → proveedor del panel (la base de OpenAI-compatible dice cuál es). */
function fromServer(p: ServerProfile): Draft {
  const known = (Object.keys(OPENAI_BASE) as ProviderId[]).find((id) => id !== 'openai' && OPENAI_BASE[id] === p.api_base)
  const provider: ProviderId = p.provider === 'anthropic' ? 'anthropic' : p.provider === 'google' ? 'gemini' : (known ?? (p.api_base ? 'compatible' : 'openai'))
  return { name: p.name, provider, model: p.model, baseUrl: p.api_base ?? '', key: '', hasKey: p.has_key }
}

const fresh = (n: number, provider: ProviderId): Draft => ({ name: `sub${n}`, provider, model: PROVIDERS[provider].model, baseUrl: '' })

function ProfileRow({ p, i, server, onChange, onRemove }: { p: Draft; i: number; server: boolean; onChange: (patch: Partial<Draft>) => void; onRemove: () => void }) {
  return (
    <div className="agent-profile" data-testid="agent-profile" role="group" aria-label={`Profile ${i + 1}`}>
      <div className="agent-row">
        <input className="field" value={p.name} maxLength={40} aria-label="Profile name" onChange={(e) => onChange({ name: e.target.value })} data-testid="agent-profile-name" />
        <button className="btn btn-sm ghost" onClick={onRemove} data-testid="agent-profile-remove">
          Remove
        </button>
      </div>
      <select className="field" value={p.provider} aria-label="Provider" onChange={(e) => onChange({ provider: e.target.value as ProviderId, model: PROVIDERS[e.target.value as ProviderId].model })} data-testid="agent-profile-provider">
        {PROVIDER_IDS.map((id) => (
          <option key={id} value={id}>
            {PROVIDERS[id].label}
          </option>
        ))}
      </select>
      <input className="field" value={p.model} placeholder="Model" aria-label="Model" onChange={(e) => onChange({ model: e.target.value })} data-testid="agent-profile-model" />
      {usesBaseUrl(p.provider) && <input className="field" value={p.baseUrl ?? ''} placeholder="https://api.example.com/v1" aria-label="Base URL" onChange={(e) => onChange({ baseUrl: e.target.value })} />}
      {server && (
        <input
          className="field"
          type="password"
          autoComplete="off"
          value={p.key ?? ''}
          placeholder={p.hasKey ? '•••••••• (saved)' : 'API key'}
          aria-label="API key"
          onChange={(e) => onChange({ key: e.target.value })}
          data-testid="agent-profile-key"
        />
      )}
    </div>
  )
}

/**
 * Perfiles de modelo de los sub-agentes (hasta 3). En el navegador se guardan con los ajustes y usan la
 * key guardada para su proveedor; en modo servidor, cada uno lleva su key, cifrada en el servidor.
 */
export function AgentProfiles() {
  const server = serverMode()
  const s = useAgentStore()
  const [draft, setDraft] = useState<Draft[]>(() => s.serverProfiles.map(fromServer))
  const [status, setStatus] = useState('')
  const list: Draft[] = server ? draft : s.settings.profiles
  const update = (next: Draft[]) => {
    if (server) setDraft(next)
    else s.setProfiles(next.map(({ name, provider, model, baseUrl }) => ({ name, provider, model, baseUrl })))
    setStatus('')
  }
  const save = () => {
    const body = draft.map((p) => ({ name: p.name.trim(), ...serverProvider(p.provider, p.baseUrl ?? ''), model: p.model.trim(), ...(p.key?.trim() ? { api_key: p.key.trim() } : {}) }))
    s.saveServerProfiles(body).then(
      () => {
        setDraft(useAgentStore.getState().serverProfiles.map(fromServer))
        setStatus('Saved.')
      },
      (err: unknown) => setStatus(`Not saved: ${(err as Error).message}`),
    )
  }
  return (
    <fieldset className="agent-profiles" data-testid="agent-profiles">
      <legend>Sub-agent models</legend>
      <p className="muted agent-small">
        {`With a profile, the agent can hand independent parts of the work to sub-agents, up to ${MAX_PROFILES} at once, each with its own model. ${
          server ? 'Each profile has its own key, saved on the server.' : 'Each profile uses the key saved for its provider in this browser.'
        } Every sub-agent call counts in your provider's limits.`}
      </p>
      {list.map((p, i) => (
        <ProfileRow key={i} p={p} i={i} server={server} onChange={(patch) => update(list.map((x, j) => (j === i ? { ...x, ...patch } : x)))} onRemove={() => update(list.filter((_, j) => j !== i))} />
      ))}
      <div className="agent-row">
        {list.length < MAX_PROFILES && (
          <button className="btn btn-sm" onClick={() => update([...list, fresh(list.length + 1, s.settings.provider)])} data-testid="agent-profile-add">
            Add profile
          </button>
        )}
        {server && (
          <button className="btn btn-sm primary" onClick={save} data-testid="agent-profiles-save">
            Save profiles
          </button>
        )}
        {status && <span className="muted agent-small">{status}</span>}
      </div>
    </fieldset>
  )
}
