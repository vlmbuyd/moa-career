import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import Select from './Select'

type Kind = 'date' | 'time'
const pad = (n: number) => String(n).padStart(2, '0')
export const dayKey = (d: Date) =>
  [String(d.getFullYear()).padStart(4, '0'), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
const dayDate = (s: string) => new Date(s + 'T12:00:00')
export function temporalError(kind: Kind, value: string, min?: string, max?: string) {
  if (!value) return ''
  const valid =
    kind === 'date'
      ? /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        value.slice(0, 4) !== '0000' &&
        dayKey(dayDate(value)) === value
      : /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
  if (!valid)
    return kind === 'date'
      ? '날짜를 연도-월-일 순서로 입력해 주세요.'
      : '시간을 00:00에서 23:59 사이로 입력해 주세요.'
  if (min && value < min) return min + ' 이후를 선택해 주세요.'
  if (max && value > max) return max + ' 이전을 선택해 주세요.'
  return ''
}
export function TemporalPicker({
  kind,
  value,
  min,
  max,
  change,
}: {
  kind: Kind
  value: string
  min?: string
  max?: string
  change: (value: string) => void
}) {
  if (kind === 'date') return <Calendar value={value} min={min} max={max} change={change} />
  const [h, m] = (value || '09:00').split(':')
  return (
    <div className="moa-clock">
      <label>
        시
        <Select value={h} onChange={(e) => change(e.target.value + ':' + m)}>
          {Array.from({ length: 24 }, (_, i) => (
            <option key={i}>{pad(i)}</option>
          ))}
        </Select>
      </label>
      <span aria-hidden>:</span>
      <label>
        분
        <Select value={m} onChange={(e) => change(h + ':' + e.target.value)}>
          {Array.from({ length: 60 }, (_, i) => (
            <option key={i}>{pad(i)}</option>
          ))}
        </Select>
      </label>
    </div>
  )
}
type CalendarProps = { value: string; min?: string; max?: string; change: (value: string) => void }
function Calendar({ value, min, max, change }: CalendarProps) {
  const start = value || dayKey(new Date())
  const [cursor, setCursor] = useState(start)
  const grid = useRef<HTMLDivElement>(null)
  const focusDay = useRef(false)
  const date = dayDate(cursor),
    year = date.getFullYear(),
    month = date.getMonth()
  const at = (day: number, delta = 0) => {
    const d = new Date(date)
    d.setDate(1)
    d.setMonth(month + delta)
    d.setDate(day)
    return d
  }
  function move(next: Date, focus: boolean) {
    const key = dayKey(next)
    if (key.length !== 10 || key.startsWith('0000') || Number.isNaN(next.valueOf())) return
    focusDay.current = focus
    setCursor(min && key < min ? min : max && key > max ? max : key)
  }
  useEffect(() => {
    if (focusDay.current) {
      grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus()
      focusDay.current = false
    }
  }, [cursor])
  const first = at(1),
    last = at(0, 1),
    today = dayKey(new Date())
  const moveMonth = (delta: number, focus = false) =>
    move(at(Math.min(date.getDate(), at(0, delta + 1).getDate()), delta), focus)
  return (
    <div className="moa-calendar">
      <div className="moa-calendar-head">
        <button
          type="button"
          aria-label="이전 달"
          disabled={!!min && dayKey(first) <= min}
          onClick={() => moveMonth(-1)}
        >
          <ChevronLeft size={17} />
        </button>
        <strong aria-live="polite">
          {year}년 {month + 1}월
        </strong>
        <button
          type="button"
          aria-label="다음 달"
          disabled={!!max && dayKey(last) >= max}
          onClick={() => moveMonth(1)}
        >
          <ChevronRight size={17} />
        </button>
      </div>
      <div ref={grid} className="moa-calendar-days" role="group" aria-label="날짜 선택">
        {['일', '월', '화', '수', '목', '금', '토'].map((day) => (
          <small key={day} aria-hidden>
            {day}
          </small>
        ))}
        {Array.from({ length: first.getDay() }, (_, i) => (
          <span key={'blank' + i} aria-hidden />
        ))}
        {Array.from({ length: last.getDate() }, (_, i) => {
          const key = dayKey(at(i + 1))
          return (
            <button
              key={key}
              type="button"
              aria-label={key}
              aria-pressed={key === value}
              aria-current={key === today ? 'date' : undefined}
              disabled={!!((min && key < min) || (max && key > max))}
              tabIndex={key === cursor ? 0 : -1}
              onClick={() => {
                setCursor(key)
                change(key)
              }}
              onKeyDown={(e) => {
                const offsets: Record<string, number> = {
                  ArrowLeft: -1,
                  ArrowRight: 1,
                  ArrowUp: -7,
                  ArrowDown: 7,
                  Home: -dayDate(key).getDay(),
                  End: 6 - dayDate(key).getDay(),
                }
                if (!Object.hasOwn(offsets, e.key) && !['PageUp', 'PageDown'].includes(e.key)) return
                e.preventDefault()
                e.stopPropagation()
                if (e.key === 'PageUp' || e.key === 'PageDown') moveMonth(e.key === 'PageUp' ? -1 : 1, true)
                else move(at(i + 1 + offsets[e.key]), true)
              }}
            >
              {i + 1}
            </button>
          )
        })}
      </div>
      <button
        type="button"
        className="moa-calendar-today"
        disabled={!!temporalError('date', today, min, max)}
        onClick={() => {
          setCursor(today)
          change(today)
        }}
      >
        오늘
      </button>
    </div>
  )
}
