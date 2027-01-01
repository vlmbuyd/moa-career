import type { Job, StageChoice, State } from './types'
import { isCommitted, reviewCandidates } from '../electron/decisions.cjs'

export const workflowGroups = ['작성 중', '제출 후 진행', '결과 기록'] as const
export type WorkflowGroup = (typeof workflowGroups)[number]
export type WorkflowTab = WorkflowGroup | '진행 중' | '보관함'

const groups: Record<string, WorkflowGroup> = {
  '서류 작성': '작성 중',
  '작성 중': '작성 중',
  '지원 완료': '제출 후 진행',
  '서류 검토': '제출 후 진행',
  '전형 진행': '제출 후 진행',
  과제: '제출 후 진행',
  면접: '제출 후 진행',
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
  if (isBucket(value)) return '제출 후 진행'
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
  | '다가오는 일정순'
  | '마감일순'
  | '최근 지원일순'
  | '최근 결과일순'
  | '회사명순'
export function sortOptions(tab: WorkflowTab): JobSort[] {
  if (tab === '결과 기록' || tab === '보관함')
    return ['최근 지원일순', '최근 결과일순', '마감일순', '회사명순']
  if (tab === '제출 후 진행') return ['최근 지원일순', '마감일순', '회사명순']
  if (tab === '작성 중') return ['마감 임박순', '마감일순', '회사명순']
  return ['다가오는 일정순', '마감일순', '최근 지원일순', '회사명순']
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
    const rank = scheduled ? 0 : group === '제출 후 진행' ? 1 : !due && job.status !== '마감' ? 2 : 3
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
      else if (order === '다가오는 일정순' || order === '마감 임박순') {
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

export type Snapshot = Pick<
  Job,
  'stage' | 'step' | 'appliedAt' | 'closedAt' | 'resultStage' | 'resultName' | 'resultNote'
>
export function resultPhase(j: Pick<Job, 'stage' | 'resultStage'>) {
  return j.resultStage || (/^(서류|면접|과제) 탈락$/.exec(j.stage)?.[1] ?? '')
}
export function resultLabel(j: Pick<Job, 'stage' | 'resultStage' | 'resultName'>) {
  if (j.resultName) return j.resultName
  if (j.stage === '합격' && j.resultStage === '최종') return '최종 합격'
  return j.stage === '불합격' && resultPhase(j) ? resultPhase(j) + ' 탈락' : j.stage
}

// The coarse stage keeps sorting, document locks and MCP clients working. The finer
// name lives in step (while in progress) or in resultStage and resultName (once it ends).
export type Choice = StageChoice & Pick<Job, 'step' | 'resultStage' | 'resultName'>
const failed = (phase: string): Choice => ({
  label: phase + ' 탈락',
  stage: '불합격',
  resultStage: phase,
})
export const resultChoices: { title: string; items: Choice[] }[] = [
  {
    title: '탈락',
    items: ['서류', '코딩 테스트', '과제', '인적성', '1차 면접', '2차 면접', '최종 면접', '면접'].map(
      failed,
    ),
  },
  {
    title: '합격',
    items: [
      { label: '최종 합격', stage: '합격', resultStage: '최종' },
      { label: '합격', stage: '합격' },
    ],
  },
  {
    title: '그 밖의 종료',
    items: [
      { label: '포기', stage: '포기' },
      ...['전형 중 철회', '입사 거절', '채용 중단', '연락 없음'].map((resultName) => ({
        label: resultName,
        stage: '포기',
        resultName,
      })),
    ],
  },
]
export const stepChoices: { title: string; items: Choice[] }[] = [
  { title: '서류', items: [{ label: '서류 결과 대기', stage: '지원 완료' }] },
  {
    title: '과제와 검사',
    items: [
      ...['코딩 테스트', '인적성 검사'].map((step) => ({ label: step, stage: '과제', step })),
      { label: '과제', stage: '과제' },
    ],
  },
  {
    title: '면접',
    items: [
      { label: '면접', stage: '면접' },
      ...['1차 면접', '2차 면접', '최종 면접', '처우 협의'].map((step) => ({
        label: step,
        stage: '면접',
        step,
      })),
    ],
  },
]
// A typed outcome such as "컬처핏 면접 탈락" also records the step it happened in.
export function customResult({ label, stage }: StageChoice): Choice {
  const phase = stage === '불합격' ? /^(.+?)\s*탈락$/.exec(label)?.[1] : ''
  return phase ? { ...failed(phase), label } : { label, stage, resultName: label }
}
export const customStep = ({ label, stage }: StageChoice): Choice => ({ label, stage, step: label })
export function stepLabel(j: Pick<Job, 'stage' | 'step'>) {
  return j.step || (['지원 완료', '서류 검토'].includes(j.stage) ? '서류 결과 대기' : stageLabel(j.stage))
}
export const statusLabel = (j: Pick<Job, 'stage' | 'step' | 'resultStage' | 'resultName'>) =>
  workflowGroup(j.stage) === '결과 기록' ? resultLabel(j) : stepLabel(j)

export const buckets = ['서류 결과 대기', '면접과 과제'] as const
export type Bucket = (typeof buckets)[number]
export const isBucket = (value?: string): value is Bucket => buckets.includes(value as Bucket)
export function bucketOf(job: Pick<Job, 'stage'>): Bucket | undefined {
  if (workflowGroup(job.stage) !== '제출 후 진행') return
  return ['지원 완료', '서류 검토'].includes(job.stage) ? '서류 결과 대기' : '면접과 과제'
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
      step: s.step,
      appliedAt: s.appliedAt,
      closedAt: s.closedAt,
      resultStage: s.resultStage,
      resultName: s.resultName,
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
    step: workflowGroup(next.stage) === '제출 후 진행' ? next.step?.trim() || undefined : undefined,
    appliedAt,
    closedAt,
    resultStage: result ? next.resultStage || undefined : undefined,
    resultName: result ? next.resultName?.trim() || undefined : undefined,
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

export const companyKey = (name: string) =>
  'org:' +
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+|주식회사|\(주\)/g, '')

export type CompanyStatus = '지원 중' | '지원하지 않음' | '지원 종료'
export const companyStatuses: CompanyStatus[] = ['지원 중', '지원하지 않음', '지원 종료']
export type CompanyEntry = {
  key: string
  name: string
  status: CompanyStatus
  jobs: Job[]
  candidates: Job[]
}
// Every company the user applied to, was recommended, or asked Moa to watch.
export function companyBoard(state: State): CompanyEntry[] {
  const found = new Map<string, CompanyEntry>()
  const entry = (name: string) => {
    const key = companyKey(name)
    if (!found.has(key)) found.set(key, { key, name, status: '지원하지 않음', jobs: [], candidates: [] })
    return found.get(key)!
  }
  for (const job of state.jobs) if (isCommitted(job) && !job.archived) entry(job.company).jobs.push(job)
  for (const job of reviewCandidates(state).pending)
    if (job.status !== '마감') entry(job.company).candidates.push(job)
  if (state.settings.watchCompanies !== false)
    for (const [key, links] of Object.entries(state.companies || {}))
      if (links.careers) entry(links.name || key.replace(/^org:/, ''))
  for (const line of (state.settings.feeds || '').split('\n')) {
    const name = line.split(':')[2]?.trim()
    if (name) entry(name)
  }
  const nearest = (jobs: Job[]) => jobs.map(deadlineValue).filter(Boolean).sort()[0] || ''
  for (const item of found.values()) {
    const active = item.jobs.some((job) => workflowGroup(job.stage) !== '결과 기록')
    item.status = active ? '지원 중' : item.jobs.length ? '지원 종료' : '지원하지 않음'
    item.jobs = sortApplications(item.jobs, '진행 중', '다가오는 일정순')
    item.candidates.sort((a, b) => firstDeadline(deadlineValue(a), deadlineValue(b)))
  }
  const last = (item: CompanyEntry) =>
    item.jobs
      .map((job) => recordedDate(job, 'closedAt') || recordedDate(job, 'appliedAt'))
      .sort()
      .at(-1) || ''
  return [...found.values()].sort(
    (a, b) =>
      companyStatuses.indexOf(a.status) - companyStatuses.indexOf(b.status) ||
      (a.status === '지원 종료'
        ? recent(last(a), last(b))
        : Number(!a.candidates.length && !a.jobs.length) - Number(!b.candidates.length && !b.jobs.length) ||
          firstDeadline(nearest([...a.jobs, ...a.candidates]), nearest([...b.jobs, ...b.candidates]))) ||
      a.name.localeCompare(b.name, 'ko'),
  )
}

// How far past applications went. Outcomes without a recorded step are left out of the pass rate.
export function passStats(jobs: Job[]) {
  const sent = jobs.filter((job) => {
    const group = workflowGroup(job.stage)
    if (!isCommitted(job) || resultPhase(job) === '지원 전') return false
    return group === '제출 후 진행' || (group === '결과 기록' && (job.stage !== '포기' || !!job.appliedAt))
  })
  const beyond = (job: Job) => {
    if (bucketOf(job)) return bucketOf(job) === '면접과 과제'
    const phase = resultPhase(job)
    return job.stage === '합격' || (!!phase && !['서류', '기타'].includes(phase))
  }
  const passed = sent.filter(beyond).length
  const stopped = sent.filter(
    (job) => job.stage !== '포기' && resultPhase(job) === '서류' && !beyond(job),
  ).length
  return {
    sent: sent.length,
    passed,
    rate: passed + stopped ? Math.round((passed / (passed + stopped)) * 100) : undefined,
    offers: sent.filter((job) => job.stage === '합격').length,
  }
}

// The one thing to do next, shown beside each application.
export function nextAction(job: Job, state: Pick<State, 'docs' | 'events'>, now = new Date()) {
  const today = localMinute(now).slice(0, 10)
  const group = workflowGroup(job.stage)
  if (!group || group === '결과 기록') return ''
  const event = state.events
    .filter((e) => e.jobId === job.id && !e.done && e.date >= today)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0]
  if (event)
    return [
      Number(event.date.slice(5, 7)) + '월 ' + Number(event.date.slice(8)) + '일',
      event.time,
      event.title,
    ]
      .filter(Boolean)
      .join(' ')
  if (group === '작성 중') {
    const due = deadlineValue(job)
    if (job.status === '마감' || (due && due < localMinute(now)))
      return '마감이 지났어요. 제출했는지 기록하기'
    const resume = state.docs.some(
      (d) =>
        !d.trashedAt &&
        d.kind === '이력서' &&
        (d.jobId === job.id || (!d.jobId && d.draftOriginJobId === job.id)),
    )
    return resume ? '이력서 확인하고 지원서 제출하기' : '이 회사에 보낼 이력서 준비하기'
  }
  if (bucketOf(job) === '서류 결과 대기')
    return recordedDate(job, 'appliedAt') ? '결과가 나오면 전형 단계 변경하기' : '제출한 날짜 기록하기'
  return stepLabel(job) + ' 날짜를 일정에 추가하기'
}
