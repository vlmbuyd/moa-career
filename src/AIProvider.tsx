import type { Settings } from './types'
import Select from './Select'

export type Provider = 'codex' | 'claude'
export const providerNames: Record<Provider, string> = { codex: 'ChatGPT (Codex)', claude: 'Claude Code' }
export const resolveProvider = (override?: string, settings?: Settings): Provider =>
  (override || settings?.aiProvider) === 'claude' ? 'claude' : 'codex'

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
      <option value="codex">{providerNames.codex}</option>
      <option value="claude">{providerNames.claude}</option>
    </Select>
  )
}
