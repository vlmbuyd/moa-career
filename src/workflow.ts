import type { Job } from './types'

export const workflowGroups = ['작성 중', '제출·전형', '결과 기록'] as const
export type WorkflowGroup = (typeof workflowGroups)[number]
export type WorkflowTab = WorkflowGroup | '전체' | '보관함'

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
  return value === '보관함'
    ? value
    : workflowGroups.find((group) => group === value) || groups[value || ''] || '전체'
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
  if (!initial && equivalent(job, value)) return job
  const history = [...(job.history || [])]
  // A legacy record may have no snapshot. Preserve its prior stage and result before changing it.
  if (!initial && (!history[0] || !equivalent(history[0], job)))
    history.unshift({ ...snapshot(job), at: now, beforeChange: true })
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
