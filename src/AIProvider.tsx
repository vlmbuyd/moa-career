import type { AIProviderId, Settings } from './types'
import Select from './Select'

export type Provider = AIProviderId
export const providerNames: Record<Provider, string> = {
  codex: 'ChatGPT (Codex)',
  claude: 'Claude Code',
  anthropic: 'Claude API',
  xai: 'Grok API',
  openai: 'OpenAI API',
  gemini: 'Gemini API',
}
export const cliProviders = ['codex', 'claude'] as const
export const apiProviders = ['xai', 'openai', 'gemini', 'anthropic'] as const
export type ApiProvider = (typeof apiProviders)[number]
export type KeyStatus = Record<ApiProvider, { saved: boolean; hint: string }> & { secure: boolean }
export const isApi = (id: Provider): id is ApiProvider => (apiProviders as readonly string[]).includes(id)
export const resolveProvider = (override?: string, settings?: Settings): Provider => {
  const id = override || settings?.aiProvider || ''
  return Object.hasOwn(providerNames, id) ? (id as Provider) : 'codex'
}
export const allProviders: Provider[] = [...cliProviders, ...apiProviders]

export default function AIProvider({
  settings,
  override,
  set,
  label,
  disabled,
  className,
}: {
  settings?: Settings
  override: string
  set: (value: string) => void
  label: string
  disabled?: boolean
  className?: string
}) {
  const standard = resolveProvider(undefined, settings)
  return (
    <Select
      className={className}
      aria-label={label}
      value={override}
      disabled={disabled}
      onChange={(event) => set(event.target.value)}
    >
      <option value="">기본 연결 · {providerNames[standard]}</option>
      {allProviders.map((id) => (
        <option key={id} value={id}>
          {providerNames[id]}
        </option>
      ))}
    </Select>
  )
}
