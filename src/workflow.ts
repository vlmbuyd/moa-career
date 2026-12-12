import type { Job } from './types'
import { isCommitted } from '../electron/decisions.cjs'

export const workflowGroups = ['작성 중', '제출·전형', '결과 기록'] as const
export type WorkflowGroup = (typeof workflowGroups)[number]
export type WorkflowTab = WorkflowGroup | '진행 중' | '보관함'

const groups: Record<string, WorkflowGroup> = {
  '서류 작성': '작성 중',
  '작성 중': '작성 중',
  '지원 완료': '제출·전형',
  '서류 검토': '제출·전형',
  '전형 진행': '제출·전형',
  과제: '제출·전형',
  면접: '제출·전형',
  합격: '결과 기록',
  불합격: '결과 기록',
  '서류 탈락': '결과 기록',
  '면접 탈락': '결과 기록',
  '과제 탈락': '결과 기록',
  포기: '결과 기록',
}
export function workflowGroup(stage: string): WorkflowGroup | undefined {
  return Object.hasOwn(groups, stage) ? groups[stage] : undefined
}
export function groupFilter(value?: string): WorkflowTab {
  if (value === '보관함') return value
  if (value === '지난 결과') return '결과 기록'
  return workflowGroups.find((group) => group === value) || workflowGroup(value || '') || '진행 중'
}

export function matchesTab(job: Job, tab: WorkflowTab) {
  if (!isCommitted(job)) return false
  if (tab === '보관함') return !!job.archived
  if (job.archived) return false
  const group = workflowGroup(job.stage)
  return tab === '진행 중' ? group !== '결과 기록' : group === tab
}

export type JobSort =
  | '마감 임박순'
  | '마감·전형순'
  | '마감일순'
  | '최근 지원일순'
  | '최근 결과일순'
  | '회사명순'
export function sortOptions(tab: WorkflowTab): JobSort[] {
  if (tab === '결과 기록' || tab === '보관함')
    return ['최근 지원일순', '최근 결과일순', '마감일순', '회사명순']
  if (tab === '제출·전형') return ['최근 지원일순', '마감일순', '회사명순']
  if (tab === '작성 중') return ['마감 임박순', '마감일순', '회사명순']
  return ['마감·전형순', '마감일순', '최근 지원일순', '회사명순']
}

function storedDate(value?: string) {
  const day = value?.trim().match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/)?.[1]
  return day && isDate(day) ? day : ''
}
export function recordedDate(job: Job, field: 'appliedAt' | 'closedAt') {
  // Only the current stage's latest snapshot can fill a missing field. Older snapshots may contain corrected dates.
  const current = job.history?.[0]
  return (
    storedDate(job[field]) ||
    (current?.stage === job.stage && !current.beforeChange ? storedDate(current[field]) : '')
  )
}

// Older records can keep their current dates only in the latest workflow snapshot.
export function withRecordedDates(job: Job): Job {
  const appliedAt = recordedDate(job, 'appliedAt') || job.appliedAt
  const closedAt = recordedDate(job, 'closedAt') || job.closedAt
  return appliedAt === job.appliedAt && closedAt === job.closedAt ? job : { ...job, appliedAt, closedAt }
}

const recent = (a: string, b: string) => Number(!a) - Number(!b) || b.localeCompare(a)
const deadlineValue = (job: Job) => {
  const day = storedDate(job.deadline)
  return day ? day + 'T' + (job.time || '23:59:59') : ''
}
const firstDeadline = (a: string, b: string) => Number(!a) - Number(!b) || a.localeCompare(b)
const processRank = (stage: string) =>
  (({ 면접: 0, 과제: 1, '전형 진행': 2, '서류 검토': 2, '지원 완료': 3 }) as Record<string, number>)[
    stage
  ] ?? 4
const localMinute = (now: Date) => {
  const parts = [
    now.getFullYear(),
    now.getMonth() + 1,
    now.getDate(),
    now.getHours(),
    now.getMinutes(),
  ].map((v) => String(v).padStart(2, '0'))
  return parts.slice(0, 3).join('-') + 'T' + parts.slice(3).join(':')
}

export function sortApplications(jobs: Job[], tab: WorkflowTab, order: JobSort, now = new Date()) {
  const point = localMinute(now)
  const info = jobs.map((job) => {
    const group = workflowGroup(job.stage),
      due = deadlineValue(job)
    const applied = recordedDate(job, 'appliedAt'),
      closed = recordedDate(job, 'closedAt')
    const scheduled = group === '작성 중' && job.status !== '마감' && due && due > point
    const rank = scheduled ? 0 : group === '제출·전형' ? 1 : !due && job.status !== '마감' ? 2 : 3
    return { job, due, applied, closed, rank }
  })
  const historyTab = tab === '결과 기록' || tab === '보관함'
  return info
    .sort((a, b) => {
      let value = 0
      if (order === '최근 지원일순')
        value =
          recent(a.applied || (historyTab ? a.closed : ''), b.applied || (historyTab ? b.closed : '')) ||
          recent(a.applied, b.applied)
      else if (order === '최근 결과일순') value = recent(a.closed, b.closed)
      else if (order === '마감일순') value = firstDeadline(a.due, b.due)
      else if (order === '마감·전형순' || order === '마감 임박순') {
        value = a.rank - b.rank
        if (!value && a.rank === 0) value = firstDeadline(a.due, b.due)
        if (!value && a.rank === 1)
          value = processRank(a.job.stage) - processRank(b.job.stage) || recent(a.applied, b.applied)
        if (!value && a.rank === 3) value = recent(a.due, b.due)
      }
      return (
        value ||
        a.job.company.localeCompare(b.job.company, 'ko') ||
        a.job.role.localeCompare(b.job.role, 'ko') ||
        a.job.id.localeCompare(b.job.id)
      )
    })
    .map((entry) => entry.job)
}

type Snapshot = Pick<Job, 'stage' | 'appliedAt' | 'closedAt' | 'resultStage' | 'resultNote'>
export function resultPhase(j: Pick<Job, 'stage' | 'resultStage'>) {
  return j.resultStage || (/^(서류|면접|과제) 탈락$/.exec(j.stage)?.[1] ?? '')
}
export function resultLabel(j: Pick<Job, 'stage' | 'resultStage'>) {
  return j.stage === '불합격' && resultPhase(j) ? resultPhase(j) + ' 탈락' : j.stage
}
export function stageLabel(stage: string) {
  return (
    (
      {
        '관심 기업': '검토 전',
        '관심 공고': '검토 전',
        '서류 작성': '작성 중',
        '지원 완료': '서류 제출',
      } as Record<string, string>
    )[stage] || stage
  )
}
const isDate = (s: string) =>
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s
const snapshot = (s: Snapshot): Snapshot =>
  Object.fromEntries(
    Object.entries({
      stage: s.stage,
      appliedAt: s.appliedAt,
      closedAt: s.closedAt,
      resultStage: s.resultStage,
      resultNote: s.resultNote,
    }).filter(([, v]) => v !== undefined && v !== ''),
  ) as Snapshot
const equivalent = (a: Snapshot, b: Snapshot) => JSON.stringify(snapshot(a)) === JSON.stringify(snapshot(b))
export function changeWorkflow(job: Job, next: Snapshot, now: string, initial = false): Job {
  const result = workflowGroup(next.stage) === '결과 기록'
  const appliedAt = next.appliedAt || undefined
  const closedAt = result ? next.closedAt || undefined : undefined
  if ([appliedAt, closedAt].some((date) => date && !isDate(date)))
    throw Error('제출일과 종료일을 날짜로 입력해 주세요.')
  if (appliedAt && closedAt && appliedAt > closedAt) throw Error('종료일은 제출일보다 앞설 수 없어요.')
  const value = {
    stage: next.stage,
    appliedAt,
    closedAt,
    resultStage: result ? next.resultStage || undefined : undefined,
    resultNote: result ? next.resultNote?.trim() || undefined : undefined,
  }
  const previous = withRecordedDates(job)
  if (!initial && equivalent(previous, value)) return previous
  const history = [...(job.history || [])]
  // A legacy record may have no snapshot. Preserve its prior stage and result before changing it.
  if (!initial && (!history[0] || !equivalent(history[0], previous)))
    history.unshift({ ...snapshot(previous), at: now, beforeChange: true })
  return { ...job, ...value, history: [{ ...snapshot(value), at: now }, ...history] }
}

export type Decision = 'pending' | 'accepted' | 'rejected'
export { decisionOf, isCommitted, reviewCandidates } from '../electron/decisions.cjs'

// Apply only fields this editor actually changed. A new MCP decision may arrive while the editor is open.
export function mergeJobEdit(base: Job, draft: Job, latest: Job): Job {
  if (base === latest) return draft
  const updates = Object.entries(draft).filter(([key, value]) => {
    const field = key as keyof Job
    if (JSON.stringify(base[field]) === JSON.stringify(value)) return false
    if (
      JSON.stringify(latest[field]) !== JSON.stringify(base[field]) &&
      JSON.stringify(latest[field]) !== JSON.stringify(value)
    )
      throw Error('같은 항목이 다른 창에서 바뀌었어요. 변경 내용을 살펴본 후 다시 저장해 주세요.')
    return true
  })
  return { ...latest, ...Object.fromEntries(updates) }
}
