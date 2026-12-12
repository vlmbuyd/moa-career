import { useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import { CalendarDays, Clock3 } from 'lucide-react'
import { temporalDialog } from './Dialogs'
import { temporalError } from './TemporalPicker'
import { labelOf } from './Select'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'type' | 'min' | 'max'> & {
  value?: string
  min?: string
  max?: string
  onChange: (event: { target: { value: string } }) => void
}
function Field({
  kind,
  value = '',
  min,
  max,
  onChange,
  disabled,
  ...props
}: Props & { kind: 'date' | 'time' }) {
  const input = useRef<HTMLInputElement>(null)
  const messageId = useId()
  const [touched, setTouched] = useState(false)
  const [caption, setCaption] = useState('')
  const isDate = kind === 'date'
  const error =
    !value && props.required
      ? isDate
        ? '날짜를 입력해 주세요.'
        : '시간을 입력해 주세요.'
      : temporalError(kind, value, min, max)
  const label = props['aria-label'] || caption
  useLayoutEffect(() => {
    const el = input.current
    if (!el || props['aria-label'] || props['aria-labelledby']) return
    const sync = () => setCaption(labelOf(el))
    sync()
    const observer = new MutationObserver(sync)
    for (const parent of el.labels || [])
      observer.observe(parent, { subtree: true, childList: true, characterData: true })
    return () => observer.disconnect()
  }, [props.id, props['aria-label'], props['aria-labelledby']])
  const action = isDate ? '날짜 선택' : '시간 선택'
  useLayoutEffect(() => {
    input.current?.setCustomValidity(disabled ? '' : error)
  }, [error, disabled])
  async function pick() {
    const picked = await temporalDialog(kind, { title: label || action, initialValue: value, min, max })
    if (picked !== null) {
      onChange({ target: { value: picked } })
      setTouched(false)
    }
  }
  return (
    <span className="moa-temporal">
      <span className="moa-temporal-control">
        <input
          {...props}
          ref={input}
          type="text"
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          placeholder={isDate ? 'YYYY-MM-DD' : 'HH:MM'}
          value={value}
          maxLength={isDate ? 10 : 5}
          aria-label={label || undefined}
          aria-invalid={(touched && !!error) || undefined}
          aria-describedby={touched && error ? messageId : props['aria-describedby']}
          onBlur={(e) => {
            setTouched(true)
            props.onBlur?.(e)
          }}
          onInvalid={(e) => {
            if (error) {
              e.preventDefault()
              e.currentTarget.focus()
              setTouched(true)
            }
            props.onInvalid?.(e)
          }}
          onChange={(e) => onChange({ target: { value: e.target.value } })}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={label && !action.startsWith(label + ' ') ? label + ' ' + action : action}
          title={action}
          onClick={() => void pick()}
        >
          {isDate ? <CalendarDays size={16} aria-hidden /> : <Clock3 size={16} aria-hidden />}
        </button>
      </span>
      {touched && error && (
        <small id={messageId} className="moa-temporal-error" role="alert">
          {error}
        </small>
      )}
    </span>
  )
}
export const DateField = (props: Props) => <Field kind="date" {...props} />
export const TimeField = (props: Props) => <Field kind="time" {...props} />
