import { Mark } from './Company'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CloudUpload,
  Pencil,
  Plus,
  RefreshCw,
  Repeat2,
  Trash2,
  X,
} from 'lucide-react'
import type { State, Routine, Plan } from './types'
import './planner.css'

type Initial = { eventId?: string; jobId?: string; date?: string; title?: string; time?: string }
type Props = {
  state: State
  patch: (partial: Partial<State>) => void
  toast: (msg: string) => void
  openJob: (id: string) => void
  initial?: Initial
}
type DaruResponse = { saved: boolean; message: string; event?: Plan }
const days = ['일', '월', '화', '수', '목', '금', '토']
const allDays = [0, 1, 2, 3, 4, 5, 6]
const pad = (value: number) => String(value).padStart(2, '0')
const ymd = (value: Date) =>
  [value.getFullYear(), pad(value.getMonth() + 1), pad(value.getDate())].join('-')
const localDate = (value: string) => new Date(value + 'T12:00:00')
const byTime = (a: { time: string }, b: { time: string }) => a.time.localeCompare(b.time)
const planFor = (date: string, init?: Initial): Plan => ({
  id: crypto.randomUUID(),
  done: false,
  title: init?.title || '',
  date: init?.date || date,
  time: init?.time || '',
  jobId: init?.jobId,
})
const messageOf = (error: unknown) =>
  String(error instanceof Error ? error.message : error).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )
const validDate = (value: string) =>
  !!value && !isNaN(localDate(value).valueOf()) && ymd(localDate(value)) === value

export default function Planner({ state, patch, toast, openJob, initial }: Props) {
  const { events, routines, jobs } = state
  const now = ymd(new Date())
  const [date, setDate] = useState(initial?.date || now)
  const [event, setEvent] = useState<Plan | null>(() =>
    initial ? events.find((e) => e.id === initial.eventId) || planFor(now, initial) : null,
  )
  const [routine, setRoutine] = useState<Routine | null>(null)
  const [busy, setBusy] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [summary, setSummary] = useState('')
  const current = useRef(state)
  current.current = state
  useEffect(() => {
    if (initial) {
      const item = events.find((e) => e.id === initial.eventId) || planFor(now, initial)
      setEvent(item)
      setDate(item.date)
      setRoutine(null)
    }
  }, [initial?.eventId, initial?.title, initial?.date, initial?.time, initial?.jobId])
  const close = () => {
    if (!busy) {
      setEvent(null)
      setRoutine(null)
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const selected = localDate(date)
  const year = selected.getFullYear(),
    month = selected.getMonth()
  const at = (n: number, m = month) => new Date(year, m, n, 12)
  const first = at(1),
    last = at(0, month + 1)
  const cells = Array.from({ length: Math.ceil((first.getDay() + last.getDate()) / 7) * 7 }, (_, i) =>
    at(i - first.getDay() + 1),
  )
  const changeMonth = (delta: number) =>
    setDate(ymd(at(Math.min(selected.getDate(), at(0, month + delta + 1).getDate()), month + delta)))
  const deadlines = jobs.filter(
    (j) =>
      !!j.deadline && !j.archived && j.status !== '마감' && ['관심 기업', '서류 작성'].includes(j.stage),
  )
  const monthCount = deadlines.filter((j) => j.deadline.startsWith(date.slice(0, 7))).length
  const dailyEvents = events.filter((e) => e.date === date).sort(byTime)
  const dailyJobs = deadlines.filter((j) => j.deadline === date)
  const dailyRoutines = routines.filter((r) => r.days.includes(selected.getDay())).sort(byTime)
  const editing = events.some((e) => e.id === event?.id)
  const persist = (item: Plan) => {
    const next = [
      item,
      ...current.current.events.filter(
        (e) => e.id !== item.id && (!item.daruId || e.daruId !== item.daruId),
      ),
    ]
    current.current = { ...current.current, events: next }
    patch({ events: next })
  }
  const pull = async () => {
    if (busy) return
    setBusy(true)
    try {
      const rows: Plan[] = await window.moa.daru('list', { from: ymd(first), to: ymd(last) })
      const result = [...current.current.events]
      let added = 0,
        changed = 0,
        paused = 0
      for (const row of rows) {
        if (!row.daruId) continue
        const index = result.findIndex((e) => e.daruId === row.daruId)
        if (index < 0) {
          result.push(row)
          added++
          continue
        }
        const local = result[index]
        if (local.dirty) {
          paused++
          continue
        }
        if (
          local.title !== row.title ||
          local.date !== row.date ||
          local.time !== row.time ||
          local.done !== row.done
        ) {
          result[index] = { ...row, id: local.id, jobId: local.jobId }
          changed++
        }
      }
      if (added || changed) patch({ events: result })
      setSummary(
        month +
          1 +
          '월에 다루에서 ' +
          added +
          '개를 가져오고 ' +
          changed +
          '개를 수정했어요.' +
          (paused ? ' 아직 보내지 않은 일정 ' + paused + '개는 건너뛰었어요.' : ''),
      )
    } catch (error) {
      setSummary(messageOf(error))
    } finally {
      setBusy(false)
    }
  }
  const send = async (item: Plan, action: 'save' | 'complete' = 'save') => {
    if (busy) return
    setBusy(true)
    try {
      let response: DaruResponse = await window.moa.daru(action, { event: item })
      if (!response.saved && action === 'save') {
        if (!window.confirm(response.message)) {
          toast('다루에는 보내지 않고 모아에 저장했어요.')
          return
        }
        response = await window.moa.daru('save', { event: item, confirm: true })
      }
      if (!response.saved || !response.event)
        throw Error(response.message || '다루에서 저장 결과를 받지 못했어요.')
      persist({ ...response.event, id: item.id, jobId: item.jobId, dirty: false })
      toast(response.message || '다루에 저장했어요.')
    } catch (error) {
      setSummary('모아에는 저장했어요. ' + messageOf(error))
    } finally {
      setBusy(false)
    }
  }
  const saveEvent = (sync = false) => {
    if (!event || busy) return
    if (!event.title.trim() || !validDate(event.date)) {
      toast('일정 이름과 날짜를 확인해 주세요.')
      return
    }
    const old = events.find((e) => e.id === event.id)
    const changed =
      !old ||
      old.title !== event.title.trim() ||
      old.date !== event.date ||
      old.time !== event.time ||
      old.done !== event.done
    const item = {
      ...event,
      title: event.title.trim(),
      dirty: !!event.daruId && (!!event.dirty || changed),
    }
    persist(item)
    setDate(item.date)
    setEvent(null)
    if (sync) void send(item)
    else toast('모아에 일정을 저장했어요.')
  }
  const toggle = (item: Plan) => {
    if (busy) return
    const next = { ...item, done: !item.done, dirty: !!item.daruId }
    persist(next)
    if (item.daruId && !item.dirty) void send(next, 'complete')
  }
  const saveRoutine = () => {
    if (!routine) return
    if (!routine.title.trim() || !routine.time || !routine.days.length) {
      toast('루틴 이름과 시간, 반복할 요일을 골라 주세요.')
      return
    }
    patch({
      routines: [
        ...routines.filter((r) => r.id !== routine.id),
        { ...routine, title: routine.title.trim() },
      ],
    })
    setRoutine(null)
    setShowAll(true)
    toast('반복 일정을 저장했어요.')
  }
  const toggleRoutine = (item: Routine) =>
    patch({
      routines: routines.map((r) =>
        r.id !== item.id
          ? r
          : {
              ...r,
              done: r.done.includes(date) ? r.done.filter((d) => d !== date) : [...r.done, date],
            },
      ),
    })
  const remove = () => {
    if (
      event &&
      window.confirm(
        event.daruId
          ? '모아에서만 삭제할까요? 다루에 일정이 남아 있으면 다음에 다시 가져와요.'
          : '모아에서 일정을 삭제할까요?',
      )
    ) {
      patch({ events: events.filter((e) => e.id !== event.id) })
      close()
    } else if (routine && window.confirm('루틴과 지금까지의 완료 기록을 삭제할까요?')) {
      patch({ routines: routines.filter((r) => r.id !== routine.id) })
      close()
    }
  }
  return (
    <div className="mpl">
      <div className="page-head">
        <div>
          <h1>일정과 루틴</h1>
          <p className="muted">이번 달에 지원 마감이 {monthCount}건 있어요.</p>
        </div>
        <div className="mpl-actions">
          <button className="btn" onClick={pull} disabled={busy}>
            <RefreshCw size={15} />
            {busy ? '다루 연결 중…' : '다루에서 가져오기'}
          </button>
          <button className="btn primary" disabled={busy} onClick={() => setEvent(planFor(date))}>
            <Plus size={16} />
            일정 추가
          </button>
        </div>
      </div>
      {summary && (
        <div className="mpl-notice" role="status">
          {summary}
          <button className="icon-btn" aria-label="안내 닫기" onClick={() => setSummary('')}>
            <X size={14} />
          </button>
        </div>
      )}
      <div className="mpl-columns">
        <section className="panel mpl-calendar">
          <div className="mpl-top">
            <h2>
              {year}년 {month + 1}월
            </h2>
            <button className="btn" onClick={() => setDate(now)}>
              오늘
            </button>
            <button className="icon-btn" aria-label="이전 달" onClick={() => changeMonth(-1)}>
              <ChevronLeft size={17} />
            </button>
            <button className="icon-btn" aria-label="다음 달" onClick={() => changeMonth(1)}>
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="mpl-grid">
            {days.map((d) => (
              <span key={d} className="mpl-weekday">
                {d}
              </span>
            ))}
            {cells.map((cell) => {
              const key = ymd(cell)
              const due = deadlines.filter((j) => j.deadline === key)
              const eventsHere = events.filter((e) => e.date === key).sort(byTime)
              const chips = [
                ...due.map((j) => ({ title: j.company + ' 마감', type: 'due', id: j.id })),
                ...eventsHere.map((e) => ({ title: e.title, type: e.done ? 'done' : 'plan', id: e.id })),
              ]
              return (
                <button
                  type="button"
                  key={key}
                  aria-pressed={date === key}
                  aria-label={key + ' ' + chips.map((c) => c.title).join(', ')}
                  className={
                    'mpl-cell' + (month !== cell.getMonth() ? ' other' : '') + (now === key ? ' today' : '')
                  }
                  onClick={() => setDate(key)}
                >
                  <span>
                    <b>{cell.getDate()}</b>
                    {chips.length > 2 && <small>+{chips.length - 2}</small>}
                  </span>
                  {chips.slice(0, 2).map((c) => (
                    <span className={'mpl-chip ' + c.type} key={c.type + c.id} title={c.title}>
                      {c.title}
                    </span>
                  ))}
                </button>
              )
            })}
          </div>
          <div className="mpl-legend">
            <span>지원 마감</span>
            <span>일정</span>
            <span>완료</span>
          </div>
        </section>
        <div className="mpl-aside">
          <section className="panel">
            <div className="mpl-top">
              <h3>
                {month + 1}월 {selected.getDate()}일 {days[selected.getDay()]}요일
              </h3>
              <button
                className="icon-btn"
                title="선택한 날짜에 일정 추가"
                aria-label="선택한 날짜에 일정 추가"
                disabled={busy}
                onClick={() => setEvent(planFor(date))}
              >
                <Plus size={17} />
              </button>
            </div>
            {dailyJobs.map((j) => (
              <button key={j.id} className="mpl-deadline" onClick={() => openJob(j.id)}>
                <Mark job={j} small />
                <span>
                  <strong>{j.company} 지원 마감</strong>
                  <small>
                    {j.time ? j.time + ' / ' : ''}
                    {j.role}
                  </small>
                </span>
                <ArrowUpRight size={15} />
              </button>
            ))}
            {dailyEvents.map((item) => (
              <div className="mpl-item" key={item.id}>
                <button
                  role="checkbox"
                  aria-label={item.title + ' 완료'}
                  aria-checked={item.done}
                  className="mpl-check"
                  disabled={busy}
                  onClick={() => toggle(item)}
                >
                  {item.done && <Check size={13} />}
                </button>
                <button
                  className="mpl-detail"
                  data-done={item.done}
                  onClick={() => setEvent(item)}
                  disabled={busy}
                >
                  <strong>{item.title}</strong>
                  <small>
                    {item.time || '시간 미정'}
                    {item.daruId ? (item.dirty ? ' / 보내기 대기' : ' / 다루') : ''}
                  </small>
                </button>
                <button
                  className="icon-btn"
                  title="일정 편집"
                  aria-label={item.title + ' 편집'}
                  disabled={busy}
                  onClick={() => setEvent(item)}
                >
                  <Pencil size={14} />
                </button>
              </div>
            ))}
            {!dailyJobs.length && !dailyEvents.length && (
              <div className="mpl-empty">
                <CalendarDays size={22} />
                <span>예정된 일정이 없어요.</span>
              </div>
            )}
          </section>
          <section className="panel">
            <div className="mpl-top">
              <h3>
                <Repeat2 size={16} />
                루틴
              </h3>
              <button
                className="icon-btn"
                title="루틴 추가"
                aria-label="루틴 추가"
                onClick={() =>
                  setRoutine({
                    id: crypto.randomUUID(),
                    days: [...allDays],
                    done: [],
                    time: '09:00',
                    title: '',
                  })
                }
              >
                <Plus size={17} />
              </button>
            </div>
            <div className="mpl-progress">
              <CircleCheck size={14} />
              {dailyRoutines.filter((r) => r.done.includes(date)).length} / {dailyRoutines.length} 완료
              <button onClick={() => setShowAll(!showAll)}>{showAll ? '해당 요일만' : '전체 관리'}</button>
            </div>
            {(showAll ? [...routines].sort(byTime) : dailyRoutines).map((r) => {
              const active = r.days.includes(selected.getDay())
              return (
                <div className="mpl-item" key={r.id}>
                  <button
                    role="checkbox"
                    aria-label={r.title + ' 완료'}
                    aria-checked={r.done.includes(date)}
                    className="mpl-check"
                    disabled={!active}
                    onClick={() => toggleRoutine(r)}
                  >
                    {r.done.includes(date) && <Check size={13} />}
                  </button>
                  <button
                    className="mpl-detail"
                    data-done={active && r.done.includes(date)}
                    onClick={() => setRoutine(r)}
                  >
                    <strong>{r.title}</strong>
                    <small>
                      {r.time} /{' '}
                      {r.days.length === 7
                        ? '매일'
                        : allDays
                            .filter((d) => r.days.includes(d))
                            .map((d) => days[d])
                            .join(' ')}
                    </small>
                  </button>
                  <button
                    className="icon-btn"
                    title="루틴 편집"
                    aria-label={r.title + ' 편집'}
                    onClick={() => setRoutine(r)}
                  >
                    <Pencil size={14} />
                  </button>
                </div>
              )
            })}
            {!(showAll ? routines : dailyRoutines).length && (
              <p className="muted">반복할 일을 추가해 보세요.</p>
            )}
          </section>
        </div>
      </div>
      {(event || routine) && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close()
          }}
        >
          <form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mpl-heading"
            onSubmit={(e) => {
              e.preventDefault()
              if (event) saveEvent()
              else saveRoutine()
            }}
          >
            <div className="modal-head">
              <h2 id="mpl-heading">
                {event
                  ? editing
                    ? '일정 편집'
                    : '일정 추가'
                  : routines.some((r) => r.id === routine?.id)
                    ? '루틴 편집'
                    : '루틴 추가'}
              </h2>
              <button type="button" className="icon-btn" aria-label="닫기" onClick={close}>
                <X size={18} />
              </button>
            </div>
            {event && (
              <div className="mpl-form">
                <label className="field">
                  일정 이름
                  <input
                    autoFocus
                    required
                    maxLength={160}
                    value={event.title}
                    onChange={(e) => setEvent({ ...event, title: e.target.value })}
                    placeholder="예) 1차 기술 면접"
                  />
                </label>
                <div className="form-grid">
                  <label className="field">
                    날짜
                    <input
                      type="date"
                      required
                      value={event.date}
                      onChange={(e) => setEvent({ ...event, date: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    시간 (선택)
                    <input
                      type="time"
                      value={event.time}
                      onChange={(e) => setEvent({ ...event, time: e.target.value })}
                    />
                  </label>
                </div>
                <label className="field">
                  연결할 공고
                  <select
                    value={event.jobId || ''}
                    onChange={(e) => setEvent({ ...event, jobId: e.target.value || undefined })}
                  >
                    <option value="">공고 연결 안 함</option>
                    {jobs
                      .filter((j) => !j.archived || j.id === event.jobId)
                      .map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.company} / {j.role}
                        </option>
                      ))}
                  </select>
                </label>
                <p className="muted">
                  {event.daruId
                    ? "다루에 연결한 일정이에요. 편집한 날짜나 제목을 다루에 반영하려면 '다루에도 저장'을 선택하세요."
                    : '다루에 보내면 취업 카테고리에 일정 이름, 날짜, 시간과 완료 여부를 저장해요.'}
                </p>
              </div>
            )}
            {routine && (
              <div className="mpl-form">
                <label className="field">
                  루틴 이름
                  <input
                    autoFocus
                    required
                    maxLength={120}
                    value={routine.title}
                    onChange={(e) => setRoutine({ ...routine, title: e.target.value })}
                    placeholder="예) 기술 면접 한 문항 연습"
                  />
                </label>
                <label className="field">
                  알림 시간
                  <input
                    type="time"
                    required
                    value={routine.time}
                    onChange={(e) => setRoutine({ ...routine, time: e.target.value })}
                  />
                </label>
                <div className="field">
                  반복할 요일
                  <div className="mpl-days">
                    {days.map((day, i) => (
                      <button
                        key={day}
                        type="button"
                        aria-pressed={routine.days.includes(i)}
                        onClick={() =>
                          setRoutine({
                            ...routine,
                            days: routine.days.includes(i)
                              ? routine.days.filter((d) => d !== i)
                              : [...routine.days, i],
                          })
                        }
                      >
                        {day}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mpl-actions">
                  {[
                    { label: '매일', days: allDays },
                    { label: '평일', days: [1, 2, 3, 4, 5] },
                    { label: '주말', days: [0, 6] },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      className="btn"
                      onClick={() => setRoutine({ ...routine, days: opt.days })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="modal-foot">
              {((event && editing) || (routine && routines.some((r) => r.id === routine.id))) && (
                <button type="button" className="btn danger mpl-remove" onClick={remove}>
                  <Trash2 size={14} />
                  삭제
                </button>
              )}
              <button type="button" className="btn" onClick={close}>
                취소
              </button>
              {event && (
                <button type="button" className="btn" disabled={busy} onClick={() => saveEvent(true)}>
                  <CloudUpload size={15} />
                  다루에도 저장
                </button>
              )}
              <button type="submit" className="btn primary" disabled={busy}>
                {event ? '모아에 저장' : '저장'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
