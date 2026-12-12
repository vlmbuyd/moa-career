import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { TemporalPicker, temporalError, dayKey } from './TemporalPicker'
import './controls.css'

type Options = { title?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean }
type PromptOptions = Options & {
  initialValue?: string
  label?: string
  placeholder?: string
  maxLength?: number
  min?: string
  max?: string
  required?: boolean
}
type Request = {
  type: 'alert' | 'confirm' | 'prompt' | 'date' | 'time'
  message: string
  options: PromptOptions
  origin: HTMLElement | null
  resolve: (value: boolean | string | null) => void
}
const queue: Request[] = []
const watchers = new Set<() => void>()
function subscribe(callback: () => void) {
  watchers.add(callback)
  return () => {
    watchers.delete(callback)
  }
}
const current = () => queue[0] || null
const notify = () => watchers.forEach((fn) => fn())
function ask(type: Request['type'], message: string, options: PromptOptions) {
  const element = document.activeElement instanceof HTMLElement ? document.activeElement : null
  return new Promise<boolean | string | null>((resolve) => {
    queue.push({
      type,
      message,
      options,
      resolve,
      origin: element?.closest('.moa-dialog') ? queue[0]?.origin || null : element,
    })
    notify()
  })
}
export async function confirmDialog(message: string, options: Options = {}) {
  return (await ask('confirm', message, options)) === true
}
export async function promptDialog(message: string, options: PromptOptions = {}) {
  const result = await ask('prompt', message, options)
  return typeof result === 'string' ? result : null
}
export async function temporalDialog(kind: 'date' | 'time', options: PromptOptions = {}) {
  let initial = options.initialValue || ''
  if (!initial || temporalError(kind, initial, options.min, options.max))
    initial = kind === 'date' ? dayKey(new Date()) : '09:00'
  if (options.min && initial < options.min) initial = options.min
  if (options.max && initial > options.max) initial = options.max
  const result = await ask(kind, '', { ...options, initialValue: initial, confirmLabel: '선택' })
  return typeof result === 'string' ? result : null
}
export async function alertDialog(message: string, options: Options = {}) {
  await ask('alert', message, options)
}
function settle(request: Request, value: boolean | string | null) {
  if (queue[0] !== request) return
  queue.shift()
  notify()
  request.resolve(value)
}
function cancel(request: Request) {
  settle(request, request.type === 'prompt' ? null : request.type === 'alert')
}
function Dialog({ request }: { request: Request }) {
  const id = useId(),
    form = useRef<HTMLFormElement>(null),
    input = useRef<HTMLInputElement>(null)
  const positive = useRef<HTMLButtonElement>(null),
    negative = useRef<HTMLButtonElement>(null)
  const { type, options, message } = request
  const temporal = type === 'date' || type === 'time'
  const [value, setValue] = useState(options.initialValue || '')
  useLayoutEffect(() => {
    const panel = form.current
    if (!panel) return
    const overlay = panel.parentElement
    const previous = new Map<HTMLElement, boolean>()
    // Prevent keyboard and pointer interaction with the view beneath this prompt.
    for (const child of document.body.children)
      if (
        child instanceof HTMLElement &&
        child !== overlay &&
        !['SCRIPT', 'STYLE', 'LINK'].includes(child.tagName)
      ) {
        previous.set(child, child.inert)
        child.inert = true
      }
    const first = () =>
      input.current ||
      (temporal &&
        panel.querySelector<HTMLElement>('.moa-calendar-days [tabindex="0"],.moa-clock .moa-select')) ||
      (options.danger && negative.current) ||
      positive.current
    first()?.focus({ preventScroll: true })
    input.current?.select()
    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof Node && !panel.contains(e.target)) first()?.focus({ preventScroll: true })
    }
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.isComposing &&
        !panel.querySelector('[aria-expanded="true"][role="combobox"]')
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
        cancel(request)
        return
      }
      if (e.key === 'Tab') {
        const list = [
          ...panel.querySelectorAll<HTMLElement>(
            'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled)',
          ),
        ]
        const next = e.shiftKey ? list.at(-1) : list[0]
        if (
          document.activeElement === (e.shiftKey ? list[0] : list.at(-1)) ||
          !panel.contains(document.activeElement)
        ) {
          e.preventDefault()
          e.stopPropagation()
          next?.focus()
        }
      }
      if ((e.ctrlKey || e.metaKey) && /^(?:[kns1-6]|\[)$/.test(e.key.toLowerCase())) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
    document.addEventListener('focusin', onFocus, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('focusin', onFocus, true)
      document.removeEventListener('keydown', onKey, true)
      previous.forEach((wasInert, element) => {
        element.inert = wasInert
      })
      if (!queue.length && request.origin?.isConnected) request.origin.focus({ preventScroll: true })
    }
  }, [request, options.danger, temporal])
  function submit(event: FormEvent) {
    event.preventDefault()
    if (type === 'prompt' && options.required && !value.trim()) {
      input.current?.focus()
      return
    }
    settle(request, type === 'prompt' || temporal ? value : true)
  }
  const title = options.title || (type === 'prompt' ? '입력' : type === 'confirm' ? '확인' : '안내')
  return (
    <div
      className="overlay moa-dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.preventDefault()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) cancel(request)
      }}
    >
      <form
        className="moa-dialog"
        ref={form}
        role={type === 'prompt' || temporal ? 'dialog' : 'alertdialog'}
        aria-modal="true"
        aria-labelledby={id + '-title'}
        aria-describedby={message ? id + '-message' : undefined}
        noValidate
        onSubmit={submit}
      >
        <h2 id={id + '-title'}>{title}</h2>
        {message && <p id={id + '-message'}>{message}</p>}
        {temporal && (
          <TemporalPicker kind={type} min={options.min} max={options.max} value={value} change={setValue} />
        )}
        {type === 'prompt' && (
          <label className="moa-dialog-input">
            {options.label || '내용'}
            <input
              ref={input}
              value={value}
              required={options.required}
              maxLength={options.maxLength}
              placeholder={options.placeholder}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229))
                  e.preventDefault()
              }}
            />
          </label>
        )}
        <div className="moa-dialog-actions">
          {type !== 'alert' && (
            <button type="button" ref={negative} className="btn" onClick={() => cancel(request)}>
              {options.cancelLabel || '취소'}
            </button>
          )}
          <button
            type="submit"
            ref={positive}
            disabled={type === 'prompt' && options.required && !value.trim()}
            className={'btn ' + (options.danger ? 'danger' : 'primary')}
          >
            {options.confirmLabel || '확인'}
          </button>
        </div>
      </form>
    </div>
  )
}
export function DialogHost() {
  const request = useSyncExternalStore(subscribe, current, () => null)
  const seq = useRef({ request, index: 0 })
  if (seq.current.request !== request) seq.current = { request, index: seq.current.index + 1 }
  useEffect(
    () => () => {
      if (!watchers.size) queue.splice(0).forEach((q) => q.resolve(q.type === 'prompt' ? null : false))
    },
    [],
  )
  return request ? createPortal(<Dialog key={seq.current.index} request={request} />, document.body) : null
}
