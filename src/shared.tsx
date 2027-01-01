import { isCommitted } from './workflow'
import { Mark } from './Company'
import { ArrowUpRight, ChevronRight, X } from 'lucide-react'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Job, State } from './types'
export const stages = ['검토 전', '서류 작성', '지원 완료', '과제', '면접', '합격', '불합격', '포기']
export const priorities = ['우선 지원', '함께 지원', '조건 확인']
export const priorityLabel = (value?: string) =>
  ({ '우선 지원': '잘 맞는 공고', '함께 지원': '맞는 공고', '조건 확인': '조건 확인 필요' })[value || ''] ||
  value ||
  ''
export const pad = (n: number) => String(n).padStart(2, '0')
export const iso = (d = new Date()) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
export const isoDate = (s: string) => new Date(s + 'T00:00:00')
export const nice = (s: string) =>
  s
    ? isoDate(s).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' })
    : '마감일 미정'
export const gap = (s: string) => (Date.parse(s) - Date.parse(iso())) / 86400000
export const dday = (s: string) =>
  !s ? '미정' : gap(s) < 0 ? '기한 지남' : gap(s) === 0 ? 'D-Day' : 'D-' + gap(s)
export const deadlineTone = (days: number) =>
  days < 0 ? undefined : days === 0 ? 'today' : days <= 3 ? 'soon' : days <= 7 ? 'week' : undefined
export const active = (j: Job) =>
  !j.archived &&
  isCommitted(j) &&
  ['서류 작성', '작성 중'].includes(j.stage) &&
  j.status !== '마감' &&
  (!j.deadline ||
    gap(j.deadline) > 0 ||
    (gap(j.deadline) === 0 && (!j.time || Date.now() < Date.parse(j.deadline + 'T' + j.time))))
export const sortJobs = (a: Job, b: Job) =>
  Number(!active(a)) - Number(!active(b)) ||
  ((priorities.indexOf(a.priority || '') + 4) % 4) - ((priorities.indexOf(b.priority || '') + 4) % 4) ||
  (a.deadline || 'z').localeCompare(b.deadline || 'z')
export const err = (e: unknown) =>
  String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )
export const call = window.moa.call
export type Page =
  | 'today'
  | 'jobs'
  | 'discover'
  | 'docs'
  | 'resumes'
  | 'planner'
  | 'chat'
  | 'interview'
  | 'settings'
  | 'profile'
export type Target = {
  eventId?: string
  jobId?: string
  focusId?: string
  kind?: string
  date?: string
  title?: string
  time?: string
  filter?: string
  search?: string
}
export type Tools = {
  state: State
  patch: (c: Partial<State>) => void
  toast: (msg: string) => void
  go: (page: Page, target?: Target) => void
  openJob: (id?: string) => void
}
export function Due({ job: j }: { job: Job }) {
  return (
    <span className={'due ' + (gap(j.deadline) <= 3 && gap(j.deadline) >= 0 ? 'urgent' : '')}>
      {j.status === '마감' ? '마감' : dday(j.deadline)}
    </span>
  )
}
export function Tag({ text }: { text?: string }) {
  return text ? <span className={'tag t' + priorities.indexOf(text)}>{priorityLabel(text)}</span> : null
}
export function Row({
  job: j,
  onClick,
  showTag = true,
}: {
  job: Job
  onClick: () => void
  showTag?: boolean
}) {
  return (
    <button className="jrow" onClick={onClick}>
      <Mark job={j} />
      <span className="stretch">
        <b>{j.company}</b>
        <small>{j.role}</small>
      </span>
      {showTag && <Tag text={j.priority} />}
      <Due job={j} />
      <ChevronRight size={15} />
    </button>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}
export function Modal({
  children,
  close,
  title,
  company,
  wide = false,
  className = '',
}: {
  children: ReactNode
  close: () => void
  title: string
  company?: Job
  wide?: boolean
  className?: string
}) {
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const host = panel.current
    if (!host) return
    const focusables = () =>
      [
        ...host.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
        ),
      ].filter((el) => el.getClientRects().length && !el.closest('[inert]'))
    if (!host.contains(document.activeElement)) (focusables()[0] || host).focus({ preventScroll: true })
    const key = (event: KeyboardEvent) => {
      if (
        event.key !== 'Tab' ||
        event.defaultPrevented ||
        document.querySelector('.moa-dialog-backdrop, .moa-select-popup')
      )
        return
      const dialogs = document.querySelectorAll('.overlay .modal')
      if (dialogs[dialogs.length - 1] !== host) return
      const items = focusables().concat([
          ...document.querySelectorAll<HTMLElement>(
            'body.archive-open .mb-pane button:not(:disabled),body.archive-open .mb-divider',
          ),
        ]),
        first = items[0],
        last = items.at(-1)
      if (!items.length) {
        event.preventDefault()
        host.focus()
        return
      }
      if (event.shiftKey && (document.activeElement === first || !host.contains(document.activeElement))) {
        event.preventDefault()
        last?.focus()
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !items.includes(document.activeElement as HTMLElement))
      ) {
        event.preventDefault()
        first?.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      if (previous?.isConnected && !previous.closest('[inert]')) previous.focus({ preventScroll: true })
    }
  }, [])
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        className={'modal ' + (wide ? 'wide ' : '') + className}
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        data-job={company?.id}
        aria-label={title}
      >
        <div className="modal-head">
          <h2>
            {company && <Mark job={company} />}
            {title}
          </h2>
          <button className="icon-btn" aria-label="닫기" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
export function Link({ url, children }: { url?: string; children: ReactNode }) {
  return url ? (
    <button type="button" className="text-link" onClick={() => call('open', { url })}>
      {children}
      <ArrowUpRight size={14} />
    </button>
  ) : null
}
