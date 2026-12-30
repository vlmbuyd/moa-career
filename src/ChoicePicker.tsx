import { useState } from 'react'
import { Check, Plus, X } from 'lucide-react'
import type { StageChoice } from './types'
import type { Choice } from './workflow'

// Outcomes and steps as buttons, with room for names the user types.
export default function ChoicePicker({
  label,
  groups,
  selected,
  onPick,
  kinds,
  saved,
  onSaved,
  read,
  placeholder,
}: {
  label: string
  groups: { title: string; items: Choice[] }[]
  selected: string
  onPick: (choice: Choice) => void
  kinds: StageChoice[]
  saved: StageChoice[]
  onSaved: (list: StageChoice[]) => void
  read: (choice: StageChoice) => Choice
  placeholder: string
}) {
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState('')
  const [kind, setKind] = useState(kinds[0].stage)
  const [error, setError] = useState('')
  const presets = groups.flatMap((g) => g.items)
  const mine = saved.filter((s) => !presets.some((p) => p.label === s.label))
  // An imported or older record can hold a name that is in neither list.
  const extra = selected && ![...presets, ...mine].some((c) => c.label === selected) ? selected : ''
  function add() {
    const name = text.trim().replace(/\s+/g, ' ')
    if (!name) return setError('이름을 입력해 주세요.')
    const known = presets.find((p) => p.label === name)
    const choice = { label: name, stage: kind }
    if (!known) onSaved([choice, ...saved.filter((s) => s.label !== name)].slice(0, 30))
    onPick(known || read(choice))
    setText('')
    setTyping(false)
    setError('')
  }
  const chip = (choice: Choice) => (
    <button
      type="button"
      key={choice.label}
      className="choice"
      aria-pressed={selected === choice.label}
      onClick={() => onPick(choice)}
    >
      {selected === choice.label && <Check size={13} />}
      {choice.label}
    </button>
  )
  return (
    <div className="choice-picker" role="group" aria-label={label}>
      {groups.map((g) => (
        <div key={g.title}>
          <span>{g.title}</span>
          <div>{g.items.map(chip)}</div>
        </div>
      ))}
      <div>
        <span>직접 입력</span>
        <div>
          {extra && (
            <button type="button" className="choice" aria-pressed="true">
              <Check size={13} />
              {extra}
            </button>
          )}
          {mine.map((s) => (
            <span className="choice-own" key={s.label}>
              {chip(read(s))}
              <button
                type="button"
                aria-label={s.label + ' 목록에서 지우기'}
                title="목록에서 지우기. 이미 저장한 기록은 그대로예요."
                onClick={() => onSaved(saved.filter((x) => x.label !== s.label))}
              >
                <X size={12} />
              </button>
            </span>
          ))}
          {!typing && (
            <button type="button" className="choice choice-add" onClick={() => setTyping(true)}>
              <Plus size={13} />
              직접 입력
            </button>
          )}
          {typing && (
            <div className="choice-form">
              <input
                autoFocus
                aria-label={label + ' 직접 입력'}
                value={text}
                maxLength={30}
                placeholder={placeholder}
                onChange={(e) => {
                  setText(e.target.value)
                  // Saving the form must not silently drop a name that was typed but not added.
                  e.target.setCustomValidity(
                    e.target.value.trim() ? '추가를 눌러 입력한 이름을 먼저 등록해 주세요.' : '',
                  )
                  setError('')
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
                  e.preventDefault()
                  add()
                }}
              />
              <span role="radiogroup" aria-label="분류">
                {kinds.map((k) => (
                  <button
                    type="button"
                    role="radio"
                    key={k.stage}
                    aria-checked={kind === k.stage}
                    onClick={() => setKind(k.stage)}
                  >
                    {k.label}
                  </button>
                ))}
              </span>
              <button type="button" className="btn" onClick={add}>
                추가
              </button>
            </div>
          )}
          {error && (
            <small className="choice-error" role="alert">
              {error}
            </small>
          )}
        </div>
      </div>
    </div>
  )
}
