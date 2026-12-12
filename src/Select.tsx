import {
  Children,
  Fragment,
  isValidElement,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import './controls.css'

type SelectChange = { target: { value: string }; currentTarget: { value: string } }
type Props = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'value' | 'defaultValue' | 'onChange' | 'children' | 'type'
> & {
  value?: string | number
  defaultValue?: string | number
  onChange?: (event: SelectChange) => void
  required?: boolean
  placeholder?: string
  children: ReactNode
}
type Choice = { value: string; text: string; disabled: boolean; group?: string; groupLabel?: string }
type OptionProps = {
  value?: string | number
  label?: string
  disabled?: boolean
  hidden?: boolean
  children?: ReactNode
}

function optionText(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) => (isValidElement<OptionProps>(child) ? optionText(child.props.children) : String(child)))
    .join('')
}
function choices(children: ReactNode): Choice[] {
  const result: Choice[] = []
  let groupId = 0
  function collect(nodes: ReactNode, group?: string, groupLabel?: string, disabled = false) {
    Children.forEach(nodes, (child) => {
      if (!isValidElement<OptionProps>(child) || child.props.hidden) return
      const props = child.props
      if (child.type === Fragment) collect(props.children, group, groupLabel, disabled)
      if (child.type === 'optgroup')
        collect(props.children, 'group-' + ++groupId, props.label, disabled || !!props.disabled)
      if (child.type === 'option') {
        const text = optionText(props.children)
        result.push({
          value: String(props.value ?? text),
          text: props.label || text,
          group,
          groupLabel,
          disabled: disabled || !!props.disabled,
        })
      }
    })
  }
  collect(children)
  return result
}
export function labelOf(button: HTMLButtonElement | HTMLInputElement) {
  return Array.from(button.labels || [], (label) => {
    const copy = label.cloneNode(true) as HTMLLabelElement
    copy
      .querySelectorAll('button,input,select,textarea,svg,[aria-hidden="true"],[role="alert"]')
      .forEach((el) => el.remove())
    return (copy.textContent || '').replace(/\s+/g, ' ').trim()
  })
    .filter(Boolean)
    .join(' ')
}

export default function Select({
  value,
  defaultValue,
  children,
  onChange,
  placeholder = '선택',
  required,
  disabled = false,
  name,
  id,
  className,
  form,
  onKeyDown,
  ...attrs
}: Props) {
  const entries = useMemo(() => choices(children), [children])
  const first = entries.findIndex((o) => !o.disabled)
  const autoId = useId(),
    triggerId = id || autoId,
    menuId = autoId + '-options'
  const button = useRef<HTMLButtonElement>(null),
    popup = useRef<HTMLDivElement>(null)
  const [local, setLocal] = useState(defaultValue === undefined ? undefined : String(defaultValue))
  const selected = value === undefined ? (local ?? entries[first]?.value ?? '') : String(value)
  const selectedIndex = entries.findIndex((o) => o.value === selected)
  const [open, setOpen] = useState(false),
    [highlight, setHighlight] = useState(-1),
    [caption, setCaption] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [position, setPosition] = useState<CSSProperties>()
  const typeahead = useRef({ text: '', time: 0 })
  const enabled = entries.map((entry, i) => (entry.disabled ? -1 : i)).filter((i) => i >= 0)
  const active =
    entries[highlight] && !entries[highlight].disabled
      ? highlight
      : enabled.includes(selectedIndex)
        ? selectedIndex
        : first
  const explicitLabel = attrs['aria-label'],
    labelledBy = attrs['aria-labelledby']
  useLayoutEffect(() => {
    const el = button.current
    if (!el || explicitLabel || labelledBy) return
    const sync = () => setCaption(labelOf(el))
    sync()
    const observer = new MutationObserver(sync)
    Array.from(el.labels || []).forEach((label) =>
      observer.observe(label, { subtree: true, childList: true, characterData: true }),
    )
    return () => observer.disconnect()
  }, [explicitLabel, labelledBy, triggerId, children])
  useLayoutEffect(() => {
    const el = button.current
    if (!el || !el.form || !required || disabled || selected !== '') {
      setInvalid(false)
      return
    }
    const owner = el.form
    const validate = (event: Event) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      setInvalid(true)
      el.focus()
      setHighlight(first)
      setOpen(true)
    }
    owner.addEventListener('submit', validate, true)
    return () => owner.removeEventListener('submit', validate, true)
  }, [selected, required, disabled, form, first])
  useLayoutEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])
  useLayoutEffect(() => {
    if (!open) return
    const trigger = button.current,
      list = popup.current
    if (!trigger || !list) return
    const measure = () => {
      const r = trigger.getBoundingClientRect()
      const pane = document.body.classList.contains('browser-open')
        ? document.querySelector('.mb-pane')?.getBoundingClientRect()
        : null
      const viewport = window.visualViewport
      const leftEdge = (viewport?.offsetLeft || 0) + 6
      const rightEdge =
        Math.min(
          (viewport?.offsetLeft || 0) + (viewport?.width || window.innerWidth),
          pane?.left ?? Infinity,
        ) - 6
      const topEdge = (viewport?.offsetTop || 0) + 6
      const bottomEdge = (viewport?.offsetTop || 0) + (viewport?.height || window.innerHeight) - 6
      if (r.right < leftEdge || r.left > rightEdge || r.bottom < topEdge || r.top > bottomEdge) {
        setOpen(false)
        return
      }
      const width = Math.min(Math.max(r.width, 170), Math.max(1, rightEdge - leftEdge))
      const left = Math.max(leftEdge, Math.min(r.left, rightEdge - width))
      const gap = 5,
        below = bottomEdge - r.bottom - gap,
        above = r.top - topEdge - gap
      const up = below < Math.min(list.scrollHeight, 220) && above > below
      setPosition({
        left,
        width,
        maxHeight: Math.max(1, Math.min(320, up ? above : below)),
        ...(up ? { bottom: window.innerHeight - r.top + gap } : { top: r.bottom + gap }),
      })
    }
    measure()
    const outside = (e: Event) => {
      const n = e.target
      if (n instanceof Node && !trigger.contains(n) && !list.contains(n)) setOpen(false)
    }
    const scrolled = (e: Event) => {
      if (e.target instanceof Node && list.contains(e.target)) return
      measure()
    }
    const resize = new ResizeObserver(measure)
    resize.observe(trigger)
    const panel = document.querySelector('.mb-pane')
    if (panel) resize.observe(panel)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('scroll', scrolled, true)
    window.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('scroll', measure)
    return () => {
      resize.disconnect()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('scroll', scrolled, true)
      window.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('scroll', measure)
    }
  }, [open, entries])
  useLayoutEffect(() => {
    if (!open || active < 0) return
    const list = popup.current,
      option = document.getElementById(menuId + '-' + active)
    if (!list || !option) return
    const a = option.getBoundingClientRect(),
      b = list.getBoundingClientRect()
    if (a.bottom > b.bottom) list.scrollTop += a.bottom - b.bottom + 3
    else if (a.top < b.top) list.scrollTop -= b.top - a.top + 3
  }, [open, active, position, menuId])
  function show(index = enabled.includes(selectedIndex) ? selectedIndex : first) {
    setPosition(undefined)
    setHighlight(index)
    setOpen(true)
    typeahead.current = { text: '', time: 0 }
  }
  function choose(index: number) {
    const choice = entries[index]
    if (!choice || choice.disabled) return
    if (value === undefined) setLocal(choice.value)
    setInvalid(!!required && !choice.value)
    if (choice.value !== selected) {
      const target = { value: choice.value }
      onChange?.({ target, currentTarget: target })
    }
    setOpen(false)
  }
  function key(event: KeyboardEvent<HTMLButtonElement>) {
    onKeyDown?.(event)
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return
    const stop = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (event.key === 'Escape' && open) {
      stop()
      setOpen(false)
      return
    }
    if (event.key === 'Tab') {
      if (open) {
        if (active >= 0) choose(active)
        else setOpen(false)
      }
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      stop()
      if (!open) show()
      else if (active >= 0) choose(active)
      else setOpen(false)
      return
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(event.key)) {
      stop()
      const k = event.key
      if (!open) {
        show(k === 'End' ? enabled.at(-1) : k === 'Home' ? first : undefined)
        return
      }
      const index = enabled.indexOf(active)
      const delta = k === 'PageDown' ? 7 : k === 'PageUp' ? -7 : k === 'ArrowUp' ? -1 : 1
      const next =
        k === 'Home'
          ? 0
          : k === 'End'
            ? enabled.length - 1
            : Math.min(enabled.length - 1, Math.max(0, index + delta))
      setHighlight(enabled[next] ?? -1)
      return
    }
    if (event.key.length === 1 && !event.altKey) {
      stop()
      const now = performance.now()
      const char = event.key.toLocaleLowerCase()
      const previous = now - typeahead.current.time < 700 ? typeahead.current.text : ''
      const text = previous === char ? char : previous + char
      const start =
        previous && previous !== char ? 0 : Math.max(0, enabled.indexOf(open ? active : selectedIndex) + 1)
      const index = [...enabled.slice(start), ...enabled.slice(0, start)].find((i) =>
        entries[i].text.toLocaleLowerCase().startsWith(text),
      )
      if (!open) show(index)
      else if (index !== undefined) setHighlight(index)
      typeahead.current = { text, time: now }
    }
  }
  function item(choice: Choice, i: number) {
    return (
      <div
        key={i}
        id={menuId + '-' + i}
        role="option"
        aria-selected={selectedIndex === i}
        aria-disabled={choice.disabled || undefined}
        data-value={choice.value}
        data-active={active === i || undefined}
        className="moa-select-option"
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' && !choice.disabled) setHighlight(i)
        }}
        onPointerDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation()
          if (!choice.disabled) {
            button.current?.focus({ preventScroll: true })
            choose(i)
          }
        }}
      >
        <span>{choice.text}</span>
        {selectedIndex === i && <Check size={15} aria-hidden />}
      </div>
    )
  }
  const rows: ReactNode[] = []
  if (open)
    for (let i = 0; i < entries.length; ) {
      const choice = entries[i]
      if (!choice.group) {
        rows.push(item(choice, i))
        i++
        continue
      }
      const chunk: ReactNode[] = []
      while (i < entries.length && entries[i].group === choice.group) {
        chunk.push(item(entries[i], i))
        i++
      }
      rows.push(
        <div key={choice.group} role="group" aria-label={choice.groupLabel} className="moa-select-group">
          <div className="moa-select-group-title" aria-hidden>
            {choice.groupLabel}
          </div>
          {chunk}
        </div>,
      )
    }
  return (
    <>
      <button
        {...attrs}
        form={form}
        ref={button}
        type="button"
        id={triggerId}
        role="combobox"
        disabled={disabled}
        className={'moa-select' + (className ? ' ' + className : '')}
        value={selected}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-required={required || undefined}
        aria-invalid={invalid || attrs['aria-invalid']}
        aria-controls={open ? menuId : undefined}
        aria-activedescendant={open && active >= 0 ? menuId + '-' + active : undefined}
        aria-label={explicitLabel || (!labelledBy && caption) || undefined}
        onKeyDown={key}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <span>{entries[selectedIndex]?.text ?? placeholder}</span>
        <ChevronDown size={15} aria-hidden />
      </button>
      {name && <input type="hidden" name={name} form={form} disabled={disabled} value={selected} />}
      {open &&
        createPortal(
          <div
            ref={popup}
            id={menuId}
            role="listbox"
            aria-label={explicitLabel || caption || undefined}
            aria-labelledby={labelledBy}
            className="moa-select-popup"
            style={position || { visibility: 'hidden', left: 0, top: 0 }}
          >
            {rows.length ? rows : <div className="moa-select-empty">선택할 항목이 없어요.</div>}
          </div>,
          document.body,
        )}
    </>
  )
}
