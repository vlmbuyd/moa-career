import { dday } from './shared'
import './discovery.css'
import './pipeline.css'
import ChoicePicker from './ChoicePicker'
import CompanyBoard from './CompanyBoard'
import { explanations, fitSummary, levels, reviewGroups, reviewSorts } from './review'
import PostingBody from './PostingBody'
import CompanyOverview from './CompanyOverview'
import CompanyBrief from './CompanyBrief'
import Preparation from './Preparation'
import { Mark, CompanyActions, companyKey, useBrand } from './Company'
import { useState, useEffect, useRef, useId, type ReactNode } from 'react'
import Select from './Select'
import { DateField, TimeField } from './DateTimeField'
import { confirmDialog } from './Dialogs'
import {
  ChevronDown,
  Clock3,
  CalendarDays,
  CalendarClock,
  Layers3,
  ListFilter,
  Archive,
  Building2,
  ArchiveRestore,
  List,
  LayoutGrid,
  CalendarPlus,
  Check,
  ChevronRight,
  Globe2,
  Link2,
  Mic,
  PenLine,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  FileText,
} from 'lucide-react'
import {
  call,
  Due,
  deadlineTone,
  gap,
  Empty,
  err,
  iso,
  Link,
  Modal,
  nice,
  priorities,
  priorityLabel,
  stages,
  type Tools,
} from './shared'
import {
  workflowGroups,
  matchesTab,
  sortApplications,
  sortOptions,
  recordedDate,
  withRecordedDates,
  type JobSort,
  workflowGroup,
  decisionOf,
  isCommitted,
  reviewCandidates,
  type Decision,
  groupFilter,
  changeWorkflow,
  mergeJobEdit,
  resultPhase,
  resultLabel,
  stageLabel,
  statusLabel,
  stepLabel,
  resultChoices,
  stepChoices,
  customResult,
  customStep,
  buckets,
  bucketOf,
  isBucket,
  nextAction,
  passStats,
  type Snapshot,
  type WorkflowTab,
} from './workflow'
import type { CompanyLinks, Job, ScanDay, Settings, State } from './types'
const blank = (): Job => ({
  id: crypto.randomUUID(),
  company: '',
  role: '',
  stage: '검토 전',
  decision: 'pending',
  notes: '',
  url: '',
  deadline: '',
  priority: '조건 확인',
  status: '재확인',
})
const filters: WorkflowTab[] = ['진행 중', ...workflowGroups, '보관함']
const tabLabel = (t: WorkflowTab) => (t === '결과 기록' ? '지난 결과' : t)
const displayStatus = (s?: string) => (!s || ['미확인', '재확인'].includes(s) ? '접수 상태 미상' : s)
const dateLabel = (v?: string) => (v ? v.slice(0, 10).replaceAll('-', '.') : '미기록')
function Recommendation({ value }: { value?: string }) {
  return value ? <span className={'tag t' + priorities.indexOf(value)}>{priorityLabel(value)}</span> : null
}
function ResultFacts({ job: j }: { job: Job }) {
  return (
    <div className="result-facts">
      <span>
        <small>지원일</small>
        {dateLabel(recordedDate(j, 'appliedAt'))}
      </span>
      <span>
        <small>결과일</small>
        {dateLabel(recordedDate(j, 'closedAt'))}
      </span>
      <span>
        <small>전형</small>
        {resultPhase(j) || '미기록'}
      </span>
    </div>
  )
}
function rowDate(j: Job) {
  const group = workflowGroup(j.stage)
  if (group === '제출·전형') return { label: '지원일', date: recordedDate(j, 'appliedAt'), time: '' }
  if (group === '결과 기록') return { label: '결과일', date: recordedDate(j, 'closedAt'), time: '' }
  return { label: '마감일', date: j.deadline, time: j.time || '' }
}
const shortDate = (v: string) =>
  v.slice(0, 4) === iso().slice(0, 4)
    ? Number(v.slice(5, 7)) + '월 ' + Number(v.slice(8, 10)) + '일'
    : dateLabel(v)
// How long is left before the deadline, or how long the application has been waiting.
function TimeLeft({ job }: { job: Job }) {
  const { label, date, time } = rowDate(job)
  const sent = workflowGroup(job.stage) === '제출·전형'
  const days = date ? gap(date) : 0
  const past = !sent && !!date && (days < 0 || job.status === '마감')
  return (
    <span className="time-left" data-tone={sent || !date || past ? undefined : deadlineTone(days)}>
      <b>
        {!date
          ? sent
            ? '제출함'
            : '마감 미정'
          : sent
            ? days === 0
              ? '오늘 제출'
              : '제출 ' + -days + '일째'
            : past
              ? '마감 지남'
              : days === 0
                ? '오늘 마감'
                : dday(date)}
      </b>
      <small>{date ? shortDate(date) + (time ? ' ' + time : '') : label + ' 미기록'}</small>
    </span>
  )
}
function DocChips({ job, docs }: { job: Job; docs: State['docs'] }) {
  const linked = docs
    .filter((d) => !d.trashedAt && (d.jobId === job.id || (!d.jobId && d.draftOriginJobId === job.id)))
    .filter((d) => ['이력서', '포트폴리오', '자기소개서'].includes(d.kind))
  if (!linked.length) return workflowGroup(job.stage) === '작성 중' ? <small>준비한 서류 없음</small> : null
  return (
    <small title={linked.map((d) => d.title).join(', ')}>
      {linked.map((d) => d.kind + ' v' + d.versions.length).join(', ')}
    </small>
  )
}
function RowDate({ job }: { job: Job }) {
  const { label, date, time } = rowDate(job)
  return (
    <span className="jobdate" data-label={label}>
      {dateLabel(date)}
      <small>
        {label}
        {time ? ' · ' + time : ''}
      </small>
    </span>
  )
}
export function Jobs({ state: s, go, openJob, filter }: Tools & { filter?: string }) {
  const [scope, setScope] = useState<'stage' | 'company'>(filter === '회사별' ? 'company' : 'stage')
  const [facet, setFacet] = useState(isBucket(filter) ? filter : '')
  const [tab, setTab] = useState<WorkflowTab>(groupFilter(filter)),
    [query, setQuery] = useState(''),
    [sorts, setSorts] = useState<Partial<Record<WorkflowTab, JobSort>>>({}),
    [layout, setLayout] = useState<'table' | 'cards'>(() => {
      try {
        return localStorage.getItem('moa.jobLayout') === 'cards' ? 'cards' : 'table'
      } catch {
        return 'table'
      }
    })
  useEffect(() => {
    if (['관심 공고', '관심 기업', '검토 전'].includes(filter || '')) go('discover')
  }, [filter])
  const results = tab === '결과 기록'
  const options = sortOptions(tab)
  const sort = sorts[tab] || options[0]
  const counts = (t: WorkflowTab) => s.jobs.filter((j) => matchesTab(j, t)).length
  const term = query.trim().toLowerCase()
  const inTab = s.jobs.filter((j) => matchesTab(j, tab))
  const facetOf = (j: Job) => (tab === '제출·전형' ? bucketOf(j) || '' : results ? resultLabel(j) : '')
  const facetCounts = new Map<string, number>()
  if (tab === '제출·전형') for (const b of buckets) facetCounts.set(b, 0)
  for (const j of inTab) {
    const key = facetOf(j)
    if (key) facetCounts.set(key, (facetCounts.get(key) || 0) + 1)
  }
  const facets = [...facetCounts].sort((a, b) => (results ? b[1] - a[1] : 0))
  const activeFacet = facetCounts.has(facet) ? facet : ''
  const stats = results ? passStats(s.jobs) : undefined
  const list = sortApplications(
    inTab.filter(
      (j) =>
        (!activeFacet || facetOf(j) === activeFacet) &&
        [j.company, j.role, j.notes, j.stage, statusLabel(j), j.source, j.resultStage, j.resultNote]
          .join(' ')
          .toLowerCase()
          .includes(term),
    ),
    tab,
    sort,
  )
  function chooseLayout(value: 'table' | 'cards') {
    setLayout(value)
    try {
      localStorage.setItem('moa.jobLayout', value)
    } catch {}
  }
  function jobName(j: Job) {
    return (
      <>
        <Mark job={j} />
        <span className="stretch">
          <span className="company-title">
            <b>{j.company}</b>
          </span>
          <small>{j.role}</small>
        </span>
      </>
    )
  }
  return (
    <>
      <div className="page-head">
        <div>
          <h1>지원 관리</h1>
          <p className="muted">
            {scope === 'company'
              ? '회사마다 지원했는지, 어디까지 진행됐는지 봅니다.'
              : results
                ? sort === '최근 지원일순'
                  ? '지원일이 없는 기록은 결과일로 정렬합니다.'
                  : '지원 결과와 날짜, 회고를 모아 봅니다.'
                : tab === '진행 중'
                  ? '마감이 다가오는 지원서와 진행 중인 전형을 먼저 봅니다.'
                  : tab === '작성 중'
                    ? '지원서를 준비할 공고와 마감일을 봅니다.'
                    : tab === '보관함'
                      ? '보관한 지원 기록을 봅니다.'
                      : '제출한 지원서의 전형과 지원일을 봅니다.'}
          </p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => go('discover')}>
            <Search size={15} />
            맞춤 공고
          </button>
          <button className="btn primary" onClick={() => openJob()}>
            <Plus size={16} />
            공고 추가
          </button>
        </div>
      </div>
      <div className="scope-switch" role="group" aria-label="보는 방법">
        <button aria-pressed={scope === 'stage'} onClick={() => setScope('stage')}>
          <ListFilter size={15} />
          단계별
        </button>
        <button aria-pressed={scope === 'company'} onClick={() => setScope('company')}>
          <Building2 size={15} />
          회사별
        </button>
      </div>
      {scope === 'company' ? <CompanyBoard state={s} go={go} openJob={openJob} /> : byStage()}
    </>
  )
  function byStage() {
    return (
      <>
        <nav className="tabs workflow-tabs" aria-label="지원 상태별 보기">
          {filters.map((t) => (
            <button
              key={t}
              aria-label={tabLabel(t)}
              aria-current={tab === t ? 'page' : undefined}
              className={tab === t ? 'selected' : ''}
              onClick={() => {
                setTab(t)
                setFacet('')
              }}
            >
              {tabLabel(t)}
              <small>{counts(t)}</small>
            </button>
          ))}
        </nav>
        <div className="filters workflow-filters">
          <label className="search-input">
            <Search size={15} />
            <input
              aria-label="공고 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={results ? '회사, 직무, 결과 메모 검색' : '회사, 직무, 메모 검색'}
            />
          </label>
          <Select
            aria-label="정렬"
            value={sort}
            onChange={(e) => setSorts((prev) => ({ ...prev, [tab]: e.target.value as JobSort }))}
          >
            {options.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </Select>
          <div className="view-select">
            <button
              title="표 보기"
              aria-label="표 보기"
              aria-pressed={layout === 'table'}
              onClick={() => chooseLayout('table')}
            >
              <List size={16} />
            </button>
            <button
              title="카드 보기"
              aria-label="카드 보기"
              aria-pressed={layout === 'cards'}
              onClick={() => chooseLayout('cards')}
            >
              <LayoutGrid size={15} />
            </button>
          </div>
        </div>
        {!!stats?.sent && (
          <dl className="pass-stats" aria-label="지원 통계">
            <div>
              <dt>지원한 공고</dt>
              <dd>{stats.sent}건</dd>
            </div>
            <div>
              <dt>서류 통과</dt>
              <dd>
                {stats.passed}건{stats.rate !== undefined && <small>서류 결과 중 {stats.rate}%</small>}
              </dd>
            </div>
            <div>
              <dt>합격</dt>
              <dd>{stats.offers}건</dd>
            </div>
          </dl>
        )}
        {facets.length > 1 && (
          <nav className="facets" aria-label={results ? '결과별 보기' : '전형별 보기'}>
            <button aria-pressed={!activeFacet} onClick={() => setFacet('')}>
              전체 <small>{inTab.length}</small>
            </button>
            {facets.map(([name, count]) => (
              <button
                key={name}
                aria-pressed={activeFacet === name}
                onClick={() => setFacet(activeFacet === name ? '' : name)}
              >
                {name} <small>{count}</small>
              </button>
            ))}
          </nav>
        )}
        {!list.length ? (
          <section className="panel">
            <Empty>
              {term
                ? '검색 조건에 맞는 공고가 없어요.'
                : results
                  ? '아직 기록한 결과가 없어요. 제출·전형에서 지원 결과를 남길 수 있어요.'
                  : tab === '진행 중'
                    ? '진행 중인 지원이 없어요. 맞춤 공고에서 지원 준비를 시작할 수 있어요.'
                    : '이 단계에 등록한 공고가 없어요.'}
            </Empty>
          </section>
        ) : layout === 'cards' ? (
          <div className="job-cards">
            {list.map((j) => (
              <article className="panel job-card" key={j.id}>
                <button className="company" onClick={() => openJob(j.id)}>
                  {jobName(j)}
                </button>
                <div className="card-stage">
                  <b>
                    {statusLabel(j)}
                    <DocChips job={j} docs={s.docs} />
                  </b>
                  {workflowGroup(j.stage) !== '결과 기록' && <TimeLeft job={j} />}
                </div>
                {workflowGroup(j.stage) !== '결과 기록' && (
                  <p className="next-action">{nextAction(j, s)}</p>
                )}
                {workflowGroup(j.stage) === '결과 기록' && (
                  <>
                    <ResultFacts job={j} />
                    <p className="result-note">{j.resultNote || '결과 메모 없음'}</p>
                  </>
                )}
                <CompanyActions compact job={j} />
              </article>
            ))}
          </div>
        ) : results ? (
          <section className="panel results-table" aria-label="지원 결과">
            <div className="result-row result-head">
              <span>기업과 직무</span>
              <span>결과</span>
              <span>지원일</span>
              <span>결과일</span>
              <span>결과 메모</span>
            </div>
            {list.map((j) => (
              <button className="result-row" key={j.id} onClick={() => openJob(j.id)}>
                <span className="company">{jobName(j)}</span>
                <b>{resultLabel(j)}</b>
                <time dateTime={recordedDate(j, 'appliedAt') || undefined}>
                  {dateLabel(recordedDate(j, 'appliedAt'))}
                </time>
                <time dateTime={recordedDate(j, 'closedAt') || undefined}>
                  {dateLabel(recordedDate(j, 'closedAt'))}
                </time>
                <span className="result-note">{j.resultNote || '메모 없음'}</span>
              </button>
            ))}
          </section>
        ) : (
          <section className="panel table">
            <div className="jobline labels">
              <span>기간</span>
              <span>기업과 직무　{list.length}</span>
              <span>지원 단계</span>
              <span className="next-action">다음 할 일</span>
              <span className="col-links">바로가기</span>
              <span />
            </div>
            {list.map((j) => (
              <div key={j.id} className="jobline company-row">
                {workflowGroup(j.stage) === '결과 기록' ? <RowDate job={j} /> : <TimeLeft job={j} />}
                <button className="company" onClick={() => openJob(j.id)}>
                  {jobName(j)}
                </button>
                <span className="job-stage">
                  {statusLabel(j)}
                  <DocChips job={j} docs={s.docs} />
                </span>
                <span className="next-action">{nextAction(j, s)}</span>
                <div className="col-links">
                  <CompanyActions compact job={j} />
                </div>
                <ChevronRight size={15} />
              </div>
            ))}
          </section>
        )}
      </>
    )
  }
}

const scanSchedule = (v: Settings) => {
  const every = v.scanInterval || 60
  return every === 1440
    ? '매일 ' + v.scanTime + '에 자동 확인'
    : (every < 60 ? every + '분' : every / 60 + '시간') + '마다 자동 확인'
}
type ScanActivity = {
  state: 'idle' | 'running' | 'error'
  mode?: 'all' | 'retry'
  total: number
  completed: number
  error?: string
}
function ReviewGroup({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const [expanded, toggle] = useState(true)
  const id = useId()
  const Icon =
    title === '오늘 마감'
      ? Clock3
      : title === '7일 이내 마감'
        ? CalendarClock
        : title.includes('마감')
          ? CalendarDays
          : Layers3
  return (
    <section className="review-group" data-urgent={title === '오늘 마감'}>
      <h3>
        <button aria-expanded={expanded} onClick={() => toggle(!expanded)} aria-controls={id}>
          <Icon size={17} />
          {title}
          <span>{count}</span>
          <ChevronDown className="fold-indicator" size={16} />
        </button>
      </h3>
      <div className="fold-content" id={id} inert={!expanded}>
        <div>
          <div className="review-rows">{children}</div>
        </div>
      </div>
    </section>
  )
}

function FitPanel({ job, state }: { job: Job; state: Tools['state'] }) {
  const { role, preferences, source, strengths, caution, resume, evidence, benefit } = fitSummary(
    job,
    state,
  )
  const matches = [role, ...preferences].filter(Boolean)
  return (
    <>
      <CompanyOverview key={job.id} job={job} state={state} quiet />
      <section className="fit-panel" aria-label="지원 판단">
        <header>
          <h4>직무와 지원 요건</h4>
          <strong>
            {job.status === '마감'
              ? '모집 마감'
              : job.deadline
                ? nice(job.deadline) +
                  ' ' +
                  (job.time || '') +
                  ' · ' +
                  (job.deadline === iso() && (!job.time || job.time > new Date().toTimeString().slice(0, 5))
                    ? '오늘 마감'
                    : job.deadline === iso()
                      ? '기한 지남'
                      : dday(job.deadline))
                : '마감일 미정'}
          </strong>
        </header>
        <dl>
          <dt>관련 기술과 경험</dt>
          <dd>
            {matches.length ? (
              <b>{matches.join(' · ')}</b>
            ) : (
              '등록한 직무나 선호 표현과 일치하는 항목이 없어요.'
            )}
            {benefit && <span>{benefit}</span>}
            {!!strengths.length && !benefit && (
              <span>내 강점에 적은 {strengths.join(', ')} 경험을 활용할 수 있어요.</span>
            )}
            {source && (
              <span className="fit-source">
                <b>{source.title}</b>에서도 {source.terms.join(', ')} 관련 내용을 찾았어요.
              </span>
            )}
            {evidence && !benefit && <span>{evidence}</span>}
          </dd>
          {(caution || job.priority === '조건 확인' || job.status === '재확인') && (
            <>
              <dt className="fit-check">확인할 조건</dt>
              <dd>
                {caution ||
                  (job.status === '재확인'
                    ? '공식 채용 페이지에서 현재 접수 여부와 자격 요건을 확인하세요.'
                    : '지원 가능한 경력과 실제 담당 업무를 공고 원문에서 확인하세요.')}
              </dd>
            </>
          )}
          {resume && (
            <>
              <dt>이력서에 담을 경험</dt>
              <dd>{resume}</dd>
            </>
          )}
        </dl>
      </section>
    </>
  )
}
function ScanLog({
  days,
  known,
  open,
}: {
  days: ScanDay[]
  known: (id: string) => Job | undefined
  open: (job: Job) => void
}) {
  if (!days.length) return <Empty>다음 수집부터 하루 단위로 확인한 회사 수와 새 공고를 기록해요.</Empty>
  return (
    <ol className="scan-log">
      {days.map((d) => (
        <li key={d.day} className="panel">
          <header>
            <h3>{d.day === iso() ? '오늘' : nice(d.day)}</h3>
            <b data-new={d.added > 0}>{d.added ? '새 공고 ' + d.added + '건' : '새 공고 없음'}</b>
            <small>
              {d.runs}번 수집, 채용 페이지 {d.checked}곳 확인
              {d.failed ? ', ' + d.failed + '곳 실패' : ''}, 마지막{' '}
              {new Date(d.lastAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
            </small>
          </header>
          {d.postings.map((p) => {
            const job = known(p.id)
            return (
              <button key={p.id + p.at} disabled={!job} onClick={() => job && open(job)}>
                <b>{p.company}</b>
                <span>{p.role}</span>
                {!job && <small>지금은 목록에 없음</small>}
              </button>
            )
          })}
        </li>
      ))}
    </ol>
  )
}
export function Discover({
  state: s,
  patch,
  go,
  toast,
  openJob,
  jobId,
  initial,
}: Tools & { jobId?: string; initial?: { filter?: string; search?: string } }) {
  const [busy, setBusy] = useState<'all' | 'retry' | ''>(''),
    [preview, setPreview] = useState<Job | undefined>(() =>
      reviewCandidates(s).pending.find((j) => j.id === jobId),
    ),
    [previewTab, setPreviewTab] = useState<'공고' | '회사 정보'>('공고'),
    [view, setView] = useState<'jobs' | 'sources' | 'rejected' | 'archived' | 'retired' | 'log'>(
      initial?.filter === 'log' ? 'log' : 'jobs',
    )
  const [search, setSearch] = useState(initial?.search || ''),
    [priority, setPriority] = useState(''),
    [order, setOrder] = useState(reviewSorts[0])
  const [criteriaOpen, showCriteria] = useState(false)
  const criteriaId = useId()
  const [activity, setActivity] = useState<ScanActivity>({ state: 'idle', completed: 0, total: 0 })
  useEffect(() => {
    let received = false,
      mounted = true
    const stop = window.moa.subscribe((msg) => {
      if (msg.scanStatus?.state) {
        received = true
        setActivity(msg.scanStatus)
      }
    })
    call('scanStatus')
      .then((current) => {
        if (mounted && !received && current?.state) setActivity(current)
      })
      .catch(() => {})
    return () => {
      mounted = false
      stop()
    }
  }, [])
  const running = activity.state === 'running' ? activity.mode || 'all' : busy
  const recommendations = reviewCandidates(s)
  const pool =
    view === 'retired'
      ? s.scan?.retired || []
      : view === 'rejected'
        ? recommendations.rejected
        : view === 'archived'
          ? recommendations.archived
          : recommendations.pending
  const term = search.trim().toLowerCase()
  const filtering = !!term || !!priority
  const found = pool.filter(
    (j) =>
      (!priority || j.priority === priority) &&
      [j.company, j.role, j.source, j.notes, priorityLabel(j.priority)]
        .join(' ')
        .toLowerCase()
        .includes(term),
  )
  const now = new Date()
  const groups = reviewGroups(found, order, s.scan?.unread || [], iso(now), now.toTimeString().slice(0, 5))
  useEffect(() => {
    if (preview && s.scan?.unread?.includes(preview.id))
      void call('readPostingNotice', { id: preview.id }).catch(() => {})
  }, [preview?.id])
  const scan = s.scan,
    sources = scan?.sources || [],
    failed = sources.filter((x) => !x.ok && !x.missing).length,
    missing = sources.filter((x) => x.missing).length
  async function load(retryFailed = false) {
    setBusy(retryFailed ? 'retry' : 'all')
    try {
      const result = await call('scan', retryFailed ? { retryFailed: true } : undefined)
      toast(result?.message || '공고 수집을 마쳤어요.')
    } catch (e) {
      toast(err(e))
    } finally {
      setBusy('')
    }
  }
  const [deciding, setDeciding] = useState('')
  async function take(j: Job, decision: Decision) {
    if (deciding) return
    setDeciding(j.id)
    try {
      const result = await call('decideJob', { id: j.id, decision })
      setPreview(undefined)
      if (decision === 'accepted') {
        toast('지원 관리의 ‘작성 중’에 추가했어요.')
        openJob(result.id)
      } else if (decision === 'rejected')
        toast('추천에서 제외했어요. 제외한 추천에서 다시 검토할 수 있어요.')
      else toast('검토할 추천으로 되돌렸어요.')
    } catch (e) {
      toast(err(e))
    } finally {
      setDeciding('')
    }
  }
  const buttons = (j: Job) =>
    view === 'retired' ? null : view === 'rejected' || view === 'archived' ? (
      <button className="btn" disabled={!!deciding} onClick={() => void take(j, 'pending')}>
        <ArchiveRestore size={14} />
        다시 검토
      </button>
    ) : (
      <>
        <button className="btn" disabled={!!deciding} onClick={() => void take(j, 'rejected')}>
          추천에서 제외
        </button>
        <button className="btn primary" disabled={!!deciding} onClick={() => void take(j, 'accepted')}>
          <Check size={14} />
          지원 준비 시작
        </button>
      </>
    )
  return (
    <>
      <div className="page-head">
        <div>
          <h1>맞춤 공고</h1>
          <p className="muted">추천을 살펴보고 ‘지원 준비 시작’을 누르면 지원 관리에 추가됩니다.</p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => go('settings', { filter: 'jobs' })}>
            <Settings2 size={15} />
            조건 설정
          </button>
          <button className="btn primary" disabled={!!running} onClick={() => load()}>
            <RefreshCw size={15} className={running === 'all' ? 'spin' : ''} />
            {running === 'all' ? '불러오는 중…' : '새 공고 불러오기'}
          </button>
        </div>
      </div>
      <div className="collect-status" role="status">
        <b>{s.settings.auto ? scanSchedule(s.settings) : '자동 확인 꺼짐'}</b>
        <span>
          {running
            ? (running === 'retry' ? '실패한 회사 재수집 중' : '전체 공고 수집 중') +
              (activity.total ? ' · ' + activity.completed + ' / ' + activity.total + '곳 완료' : '…')
            : activity.state === 'error'
              ? '수집을 마치지 못했어요. ' + activity.error
              : scan
                ? (scan.lastRun?.mode === 'retry' ? '마지막 재수집 ' : '마지막 수집 ') +
                  new Date(scan.at).toLocaleString('ko-KR', {
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '아직 수집한 적이 없어요.'}
        </span>
        {!running && scan?.lastRun && <span>신규 {scan.lastRun.added}건</span>}
        {!running && sources.length > 0 && (
          <>
            <span>{sources.length - failed - missing}개 확인</span>
            <span className={failed ? 'source-failed' : ''}>{failed}개 실패</span>
            {missing > 0 && <span>{missing}개 주소 필요</span>}
          </>
        )}
        {failed > 0 && (
          <button className="sub-link" disabled={!!running} onClick={() => load(true)}>
            <RefreshCw size={14} className={running === 'retry' ? 'spin' : ''} />
            {running === 'retry' ? '다시 수집 중…' : '실패한 회사만 다시 수집'}
          </button>
        )}
      </div>
      <nav className="tabs collect-tabs" aria-label="공고 수집">
        <button
          className={view === 'jobs' ? 'selected' : ''}
          aria-current={view === 'jobs' ? 'page' : undefined}
          onClick={() => setView('jobs')}
        >
          검토할 추천 {recommendations.pending.length}
        </button>
        <button
          className={view === 'rejected' ? 'selected' : ''}
          aria-current={view === 'rejected' ? 'page' : undefined}
          onClick={() => setView('rejected')}
        >
          제외한 추천 {recommendations.rejected.length}
        </button>
        {(recommendations.archived.length > 0 || view === 'archived') && (
          <button
            className={view === 'archived' ? 'selected' : ''}
            aria-current={view === 'archived' ? 'page' : undefined}
            onClick={() => setView('archived')}
          >
            보관한 추천 {recommendations.archived.length}
          </button>
        )}
        <button
          className={view === 'sources' ? 'selected' : ''}
          aria-current={view === 'sources' ? 'page' : undefined}
          onClick={() => setView('sources')}
        >
          회사별 수집 내역
        </button>
        <button
          className={view === 'log' ? 'selected' : ''}
          aria-current={view === 'log' ? 'page' : undefined}
          onClick={() => setView('log')}
        >
          날짜별 수집 기록
        </button>
        {!!scan?.retired?.length && (
          <button className={view === 'retired' ? 'selected' : ''} onClick={() => setView('retired')}>
            지난 공고 {scan.retired.length}
          </button>
        )}
      </nav>
      {view === 'log' ? (
        <ScanLog
          days={scan?.log || []}
          known={(id) =>
            recommendations.pending.find((j) => j.id === id) || s.jobs.find((j) => j.id === id)
          }
          open={(job) => {
            if (isCommitted(job)) return openJob(job.id)
            setPreviewTab('공고')
            setPreview(job)
          }}
        />
      ) : view === 'sources' ? (
        <section className="panel block">
          <h2>회사별 수집 내역</h2>
          {sources.length ? (
            [...sources]
              .sort((a, b) => Number(a.ok) - Number(b.ok) || Number(!!b.missing) - Number(!!a.missing))
              .map((source, i) => (
                <div className="scan-source" key={source.url + i}>
                  <div>
                    <b>{source.company}</b>
                    <small>
                      {source.ok
                        ? '공고 ' + source.total + '건 중 ' + source.matched + '건이 조건에 맞아요.'
                        : source.missing
                          ? '채용 페이지 주소가 없어요. 공고 수정의 회사 링크에 채용 페이지를 넣어 주세요.'
                          : source.error || '채용 페이지를 읽지 못했어요.'}
                    </small>
                    {source.ok && source.warning && (
                      <small>{source.warning} 다음 수집에서 다시 읽어요.</small>
                    )}
                    {source.at && <small>{new Date(source.at).toLocaleString('ko-KR')}</small>}
                  </div>
                  <span className={source.ok ? 'source-ok' : 'source-failed'}>
                    {source.ok ? '수집 성공' : source.missing ? '주소 필요' : '수집 실패'}
                  </span>
                  {source.url && <Link url={source.url}>수집 원문</Link>}
                </div>
              ))
          ) : (
            <Empty>새 공고를 불러오면 회사별 수집 내역이 표시돼요.</Empty>
          )}
        </section>
      ) : (
        <section className="review-list">
          <div className="between">
            {view === 'rejected' && s.dismissed.length > 0 && (
              <button
                className="sub-link"
                onClick={() => {
                  patch({ dismissed: [] })
                  toast('다음 수집부터 숨긴 공고도 포함해요.')
                }}
              >
                숨긴 공고 {s.dismissed.length}건 다시 포함
              </button>
            )}
          </div>
          {pool.length > 0 && (
            <div className="filters recommendation-filters">
              <label className="search-input">
                <Search size={15} />
                <input
                  aria-label="추천 검색"
                  placeholder="회사, 직무, 공고 내용 검색"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <Select aria-label="추천 구분" value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="">모든 추천</option>
                {levels.map((p) => (
                  <option key={p} value={p}>
                    {priorityLabel(p)}
                  </option>
                ))}
              </Select>
              <Select aria-label="추천 정렬" value={order} onChange={(e) => setOrder(e.target.value)}>
                {reviewSorts.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </Select>
              <button
                className="btn review-toggle"
                aria-expanded={criteriaOpen}
                aria-controls={criteriaId}
                onClick={() => showCriteria(!criteriaOpen)}
              >
                <ListFilter size={16} />
                추천 기준
                <ChevronDown className="fold-indicator" size={15} />
              </button>
              {filtering && (
                <small aria-live="polite">
                  검색 결과 {found.length} / {pool.length}건
                </small>
              )}
            </div>
          )}
          {!!pool.length && (
            <div id={criteriaId} className="fold-content" inert={!criteriaOpen}>
              <div>
                <div className="review-key">
                  {levels.map((p, i) => (
                    <button
                      key={p}
                      onClick={() => setPriority(priority === p ? '' : p)}
                      aria-pressed={priority === p}
                    >
                      <span>
                        <Recommendation value={p} />
                        <small>{pool.filter((j) => j.priority === p).length}건</small>
                        {priority === p && <Check size={15} />}
                      </span>
                      {explanations[i]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          {groups.map(([title, items]) => (
            <ReviewGroup title={title} count={items.length} key={view + order + title + String(filtering)}>
              {items.map((j) => (
                <article className="candidate" key={j.id}>
                  <button
                    className="company"
                    onClick={() => {
                      setPreviewTab('공고')
                      setPreview(j)
                    }}
                  >
                    <Mark job={j} />
                    <span className="stretch">
                      <b>{j.company}</b>
                      <small>{j.role}</small>
                      <span className="listing-meta">
                        {scan?.unread?.includes(j.id) && <strong>새 공고</strong>}
                        <Recommendation value={j.priority} />
                        {(() => {
                          const report = fitSummary(j, s, true)
                          return (
                            <span className="fit-glance">
                              {(j.priority === '조건 확인' && report.caution) ||
                                report.preferences.slice(0, 3).join(' · ') ||
                                report.evidence}
                            </span>
                          )
                        })()}
                      </span>
                    </span>
                    {j.deadline && (
                      <span
                        className="review-deadline"
                        data-today={j.deadline === iso() && title !== '마감된 공고'}
                      >
                        <b>
                          {title === '마감된 공고'
                            ? '마감'
                            : j.deadline === iso()
                              ? '오늘'
                              : dday(j.deadline)}
                        </b>
                        <span>
                          {nice(j.deadline)} {j.time}
                        </span>
                      </span>
                    )}
                  </button>
                  <CompanyActions compact job={j} />
                  <div className="candidate-actions">{buttons(j)}</div>
                </article>
              ))}
            </ReviewGroup>
          ))}
          {pool.length > 0 && !found.length && (
            <Empty>
              <p>검색 조건에 맞는 추천이 없어요.</p>
              <button
                className="btn"
                onClick={() => {
                  setSearch('')
                  setPriority('')
                }}
              >
                검색 초기화
              </button>
            </Empty>
          )}
          {!pool.length && (
            <Empty>
              <Globe2 size={26} />
              <h3>
                {view === 'rejected'
                  ? '제외한 추천이 없어요.'
                  : view === 'archived'
                    ? '보관한 추천이 없어요.'
                    : !scan
                      ? '등록한 회사의 채용 공고를 불러오세요.'
                      : failed + missing === sources.length && failed
                        ? '이번에는 공고를 가져오지 못했어요.'
                        : '새로 발견한 공고가 없어요.'}
              </h3>
              {view === 'jobs' && (
                <>
                  <p>
                    {failed
                      ? '수집 내역에서 실패한 이유를 볼 수 있어요.'
                      : scan
                        ? '이미 저장하거나 숨긴 공고는 제외합니다.'
                        : '조건 설정에서 직무와 수집할 회사를 바꿀 수 있어요.'}
                  </p>
                  <button className="btn" onClick={() => openJob()}>
                    <Plus size={15} />
                    주소로 공고 추가
                  </button>
                </>
              )}
            </Empty>
          )}
        </section>
      )}
      {preview && (
        <Modal
          title={preview.company}
          company={preview}
          close={() => setPreview(undefined)}
          wide
          className="posting-preview"
        >
          <h3>{preview.role}</h3>
          <nav className="tabs job-sections" aria-label="발견한 공고 상세">
            {(['공고', '회사 정보'] as const).map((t) => (
              <button
                key={t}
                className={previewTab === t ? 'selected' : ''}
                aria-current={previewTab === t ? 'page' : undefined}
                onClick={() => setPreviewTab(t)}
              >
                {t}
              </button>
            ))}
          </nav>
          {previewTab === '공고' ? (
            <>
              <FitPanel job={preview} state={s} />
              <div className="preview-links">
                <CompanyActions job={preview} />
              </div>
              <PostingBody job={preview} apply={false} />
            </>
          ) : (
            <div className="preview-company">
              <CompanyBrief job={preview} state={s} />
            </div>
          )}
          <div className="modal-foot">{buttons(preview)}</div>
        </Modal>
      )}
    </>
  )
}

type StepChange = Snapshot
type Customs = { settings: Settings; onSettings: (change: Partial<Settings>) => void }
const pick = (choice: { stage: string; step?: string; resultStage?: string; resultName?: string }) => ({
  stage: choice.stage,
  step: choice.step,
  resultStage: choice.resultStage,
  resultName: choice.resultName,
})
function ResultPicker({
  item,
  onChange,
  settings,
  onSettings,
  during,
}: Customs & { item: StepChange; onChange: (change: Partial<StepChange>) => void; during?: string }) {
  // Offer the step this application was in first.
  const current = during ? customResult({ label: during + ' 탈락', stage: '불합격' }) : undefined
  const groups = current
    ? resultChoices.map((g, i) =>
        i ? g : { ...g, items: [current, ...g.items.filter((c) => c.label !== current.label)] },
      )
    : resultChoices
  return (
    <ChoicePicker
      label="지원 결과"
      groups={groups}
      selected={item.stage ? resultLabel(item) : ''}
      onPick={(choice) => onChange(pick(choice))}
      kinds={[
        { label: '탈락', stage: '불합격' },
        { label: '합격', stage: '합격' },
        { label: '그 밖의 종료', stage: '포기' },
      ]}
      saved={settings.customResults || []}
      onSaved={(customResults) => onSettings({ customResults })}
      read={customResult}
      placeholder="예: 컬처핏 면접 탈락"
    />
  )
}
type StepMode = 'submit' | 'process' | 'result'
function StepFields({
  item,
  onChange,
  children,
}: {
  item: StepChange
  onChange: (change: Partial<StepChange>) => void
  children?: ReactNode
}) {
  const group = workflowGroup(item.stage),
    result = group === '결과 기록'
  if (group !== '제출·전형' && !result) return null
  return (
    <>
      <label className="field">
        제출일
        <DateField
          aria-label="제출일"
          value={item.appliedAt || ''}
          onChange={(e) => onChange({ appliedAt: e.target.value })}
        />
      </label>
      {result && (
        <>
          <label className="field">
            종료일
            <DateField
              aria-label="종료일"
              min={item.appliedAt || undefined}
              value={item.closedAt || ''}
              onChange={(e) => onChange({ closedAt: e.target.value })}
            />
          </label>
          {children}
          <label className="field result-memo-field">
            결과 메모
            <textarea
              rows={3}
              value={item.resultNote || ''}
              onChange={(e) => onChange({ resultNote: e.target.value })}
              placeholder="받은 피드백이나 다음 지원에 남길 내용을 적으세요."
            />
          </label>
        </>
      )}
    </>
  )
}
function FlowForm({
  mode,
  job,
  onSave,
  onCancel,
  settings,
  onSettings,
}: Customs & {
  mode: StepMode
  job: Job
  onSave: (next: StepChange) => void
  onCancel: () => void
}) {
  const wasResult = workflowGroup(job.stage) === '결과 기록'
  const [entry, setEntry] = useState<StepChange>(() => ({
    stage:
      mode === 'submit'
        ? '지원 완료'
        : mode === 'process'
          ? job.stage
          : wasResult
            ? / 탈락$/.test(job.stage)
              ? '불합격'
              : job.stage
            : '',
    step: mode === 'process' ? job.step : undefined,
    appliedAt: recordedDate(job, 'appliedAt') || (mode === 'submit' ? iso() : ''),
    closedAt: wasResult ? recordedDate(job, 'closedAt') : iso(),
    resultStage: wasResult ? resultPhase(job) : undefined,
    resultName: wasResult ? job.resultName : undefined,
    resultNote: job.resultNote || '',
  }))
  const [error, setError] = useState('')
  const set = (p: Partial<StepChange>) => {
    setEntry((v) => ({ ...v, ...p }))
    setError('')
  }
  return (
    <form
      className="flow-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!entry.stage) return setError('지원 결과를 선택해 주세요.')
        if (mode === 'submit' && !entry.appliedAt) return setError('제출한 날짜를 입력해 주세요.')
        try {
          changeWorkflow(job, entry, new Date().toISOString())
          onSave(entry)
        } catch (ex) {
          setError(err(ex))
        }
      }}
    >
      <h3>
        {mode === 'submit' ? '지원서 제출 기록' : mode === 'process' ? '전형 단계 변경' : '지원 결과 기록'}
      </h3>
      <p>
        {mode === 'submit'
          ? '회사에 지원서를 보낸 날짜를 기록합니다. 모아에서는 지원서를 발송하지 않습니다.'
          : mode === 'process'
            ? '지금 진행 중인 전형을 선택하세요.'
            : '결과와 전형을 선택하고, 알고 있는 날짜와 메모를 남기세요.'}
      </p>
      {mode === 'result' && (
        <ResultPicker
          item={entry}
          onChange={set}
          settings={settings}
          onSettings={onSettings}
          during={
            wasResult
              ? undefined
              : bucketOf(job) === '서류 결과 대기'
                ? '서류'
                : job.step?.replace(/ 검사$/, '') ||
                  (['과제', '면접'].includes(job.stage) ? job.stage : undefined)
          }
        />
      )}
      {mode === 'process' && (
        <ChoicePicker
          label="진행 중인 전형"
          groups={stepChoices}
          selected={stepLabel(entry)}
          onPick={(choice) => set(pick(choice))}
          kinds={[
            { label: '면접', stage: '면접' },
            { label: '과제와 검사', stage: '과제' },
          ]}
          saved={settings.customSteps || []}
          onSaved={(customSteps) => onSettings({ customSteps })}
          read={customStep}
          placeholder="예: 컬처핏 면접"
        />
      )}
      <div className="form-grid">
        <StepFields item={entry} onChange={set} />
      </div>
      {error && (
        <p className="flow-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn" onClick={onCancel}>
          취소
        </button>
        <button type="submit" className="btn primary">
          {mode === 'submit' ? '제출 기록 저장' : mode === 'result' ? '결과 저장' : '단계 저장'}
        </button>
      </div>
    </form>
  )
}

// The documents and other postings for this company, visible from every tab.
function JobGlance({
  job,
  state,
  open,
  show,
}: {
  job: Job
  state: State
  open: (id?: string) => void
  show: (section: string) => void
}) {
  const docs = state.docs
    .filter((d) => !d.trashedAt && (d.jobId === job.id || (!d.jobId && d.draftOriginJobId === job.id)))
    .sort((a, b) => a.kind.localeCompare(b.kind))
  const others = state.jobs.filter(
    (j) => j.id !== job.id && !j.archived && companyKey(j.company) === companyKey(job.company),
  )
  return (
    <div className="job-glance">
      <div>
        <span>준비한 서류</span>
        {docs.length ? (
          docs.map((d) => (
            <button key={d.id} className="glance-chip" onClick={() => show('지원 준비')}>
              <FileText size={13} />
              {d.kind} v{d.versions.length}
            </button>
          ))
        ) : (
          <button className="text-link" onClick={() => show('지원 준비')}>
            아직 없어요. 지원 준비에서 만들기
          </button>
        )}
      </div>
      {!!others.length && (
        <div>
          <span>같은 회사 공고</span>
          {others.map((j) => (
            <button key={j.id} className="glance-chip" onClick={() => open(j.id)}>
              {j.role}
              <small>{statusLabel(j)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
export function JobDialog({
  id,
  close,
  state: s,
  patch,
  toast,
  go,
  openJob,
}: Tools & { id: string; close: () => void }) {
  const existing = s.jobs.find((j) => j.id === id)
  const [formJob, set] = useState<Job>(() => (existing ? withRecordedDates(existing) : blank())),
    [edit, setEdit] = useState(!existing),
    [busy, setBusy] = useState(false)
  const job = edit ? formJob : existing || formJob
  const [section, setSection] = useState(
    workflowGroup(existing?.stage || '') === '작성 중' ? '지원 준비' : '공고',
  )
  const [flow, setFlow] = useState<StepMode>()
  const group = workflowGroup(job.stage)
  const brand = useBrand(job)
  const org = companyKey(job.company)
  const [draft, setDraft] = useState<{ key: string; data: CompanyLinks }>()
  const manual = { ...s.companies?.[org], ...draft?.data }
  const changedCompany =
    !!draft &&
    Object.entries(draft.data).some(
      ([key, value]) => value !== (s.companies?.[org]?.[key as keyof CompanyLinks] || ''),
    )
  const same = existing && companyKey(existing.company) === org
  function changeLink(field: keyof CompanyLinks, text: string) {
    setDraft({ key: draft?.key || org, data: { ...draft?.data, [field]: text } })
  }
  const live = useRef(s)
  const initialEdit = useRef(existing)
  live.current = s
  const docs = s.docs.filter((d) => d.jobId === id && !d.trashedAt),
    events = s.events.filter((e) => e.jobId === id)
  function update(p: Partial<Job>) {
    set((j) => ({ ...j, ...p }))
  }
  async function cancel() {
    if (
      edit &&
      (changedCompany || JSON.stringify(job) !== JSON.stringify(existing && withRecordedDates(existing))) &&
      !!(job.company || job.notes || job.url || job.role || changedCompany) &&
      !(await confirmDialog('저장하지 않은 변경을 버릴까요?', {
        confirmLabel: '변경 버리기',
        danger: true,
      }))
    )
      return
    if (existing && edit) {
      setDraft(undefined)
      set(existing)
      setEdit(false)
    } else close()
  }
  async function fetchURL() {
    if (!job.url.trim()) return toast('채용 공고 주소를 입력해 주세요.')
    setBusy(true)
    try {
      const result = await call('fetch', { url: job.url.trim() })
      set((j) => ({
        ...j,
        role: j.role || result.role || '',
        company: j.company || result.company || '',
        deadline: j.deadline || result.deadline || '',
        time: j.time || (!j.deadline && result.time) || '',
        notes: j.notes || result.notes || '',
        notesFormat: j.notes ? j.notesFormat : result.notesFormat,
      }))
      toast('공고 내용을 불러왔어요. 마감일을 원문과 대조해 주세요.')
    } catch (e) {
      toast(err(e))
    } finally {
      setBusy(false)
    }
  }
  async function save() {
    if (!job.company.trim() || !job.role.trim()) return toast('기업명과 직무를 입력해 주세요.')
    if (job.url && !/^https?:\/\//i.test(job.url)) return toast('공고 주소에 https://를 포함해 주세요.')
    if (
      job.url &&
      s.jobs.some((j) => j.id !== id && j.url === job.url) &&
      !(await confirmDialog('같은 주소의 공고가 있어요. 새로 저장할까요?', { confirmLabel: '새로 저장' }))
    )
      return
    const links: CompanyLinks = { name: job.company.trim() }
    if (changedCompany) {
      for (const k of ['website', 'careers', 'logo'] as const) {
        const v = manual[k]?.trim()
        if (!v) continue
        try {
          const url = new URL(v)
          if (
            url.protocol !== 'https:' ||
            url.username ||
            url.password ||
            url.port ||
            !url.hostname.includes('.')
          )
            throw Error()
          links[k] = url.href
        } catch {
          return toast('회사 정보에는 공개된 https:// 주소를 입력해 주세요.')
        }
      }
    }
    if (
      changedCompany &&
      draft.key !== org &&
      (draft.key !== 'org:' || s.companies?.[org]) &&
      !(await confirmDialog(job.company.trim() + '의 공고에 지금 입력한 회사 링크와 로고를 적용할까요?', {
        confirmLabel: '적용',
      }))
    )
      return
    const old = live.current.jobs.find((j) => j.id === id) || job
    let edited = job
    let moved: Job
    try {
      if (existing && initialEdit.current)
        edited = mergeJobEdit(withRecordedDates(initialEdit.current), job, withRecordedDates(old))
      moved = changeWorkflow(old, edited, new Date().toISOString(), !existing)
    } catch (e) {
      if (existing && initialEdit.current && old !== initialEdit.current) {
        const prior = withRecordedDates(initialEdit.current)
        initialEdit.current = old
        const edits = Object.fromEntries(
          Object.entries(job).filter(
            ([k, v]) => JSON.stringify(prior[k as keyof Job]) !== JSON.stringify(v),
          ),
        )
        set({ ...withRecordedDates(old), ...edits })
      }
      return toast(err(e))
    }
    const nextDecision = workflowGroup(moved.stage) ? 'accepted' : decisionOf(edited)
    const entry: Job = {
      ...edited,
      decision: nextDecision,
      decisionAt:
        nextDecision !== (existing ? decisionOf(old) : 'pending')
          ? new Date().toISOString()
          : edited.decisionAt,
      stage: moved.stage,
      appliedAt: moved.appliedAt,
      closedAt: moved.closedAt,
      step: moved.step,
      resultStage: moved.resultStage,
      resultName: moved.resultName,
      resultNote: moved.resultNote,
      history: moved.history,
      company: edited.company.trim(),
      role: edited.role.trim(),
      url: edited.url.trim(),
      time: edited.deadline ? edited.time : '',
    }
    if (!(await persist(entry, changedCompany ? { companies: { ...s.companies, [org]: links } } : {})))
      return
    toast(isCommitted(entry) ? '지원 기록을 저장했어요.' : '검토할 추천에 저장했어요.')
    close()
    if (!existing && !isCommitted(entry)) go('discover')
  }
  const saveSettings = (change: Partial<Settings>) =>
    patch({ settings: { ...live.current.settings, ...change } })
  async function persist(entry: Job, extra: Partial<typeof s> = {}) {
    const before = live.current.jobs.find((j) => j.id === id)
    const group = workflowGroup(entry.stage)
    const lock =
      entry.stage !== existing?.stage &&
      (group === '제출·전형' || (group === '결과 기록' && (entry.stage !== '포기' || !!entry.appliedAt)))
    const submitted = lock
      ? docs.filter((d) => !d.locked && ['이력서', '포트폴리오', '자기소개서'].includes(d.kind))
      : []
    if (
      submitted.length &&
      !(await confirmDialog('연결한 지원 문서 ' + submitted.length + '개를 제출본으로 잠글까요?', {
        confirmLabel: '제출본으로 잠그기',
      }))
    )
      return false
    if (existing && JSON.stringify(before) !== JSON.stringify(live.current.jobs.find((j) => j.id === id))) {
      toast('지원 기록이 바뀌었어요. 변경된 단계에서 다시 저장해 주세요.')
      return false
    }
    patch({
      ...extra,
      jobs: existing
        ? live.current.jobs.map((j) => (j.id === id ? entry : j))
        : [entry, ...live.current.jobs],
      ...(submitted.length
        ? {
            docs: live.current.docs.map((d) =>
              submitted.some((v) => v.id === d.id)
                ? { ...d, locked: true, submittedAt: d.submittedAt || new Date().toISOString() }
                : d,
            ),
          }
        : {}),
    })
    return true
  }
  async function move(next: StepChange) {
    if (!existing) return
    try {
      const entry = changeWorkflow(existing, next, new Date().toISOString())
      if (await persist(entry)) {
        set(entry)
        if (workflowGroup(next.stage) === '작성 중') setSection('지원 준비')
        setFlow(undefined)
        toast('지원 기록을 저장했어요.')
      }
    } catch (e) {
      toast(err(e))
    }
  }
  async function decide(decision: Decision) {
    if (busy) return
    setBusy(true)
    try {
      await call('decideJob', { id: job.id, decision })
      if (decision === 'accepted') {
        setSection('지원 준비')
        toast('작성 중에 추가했어요.')
      } else {
        close()
        toast('추천에서 제외했어요. 제외한 추천에서 다시 검토할 수 있어요.')
      }
    } catch (e) {
      toast(err(e))
    } finally {
      setBusy(false)
    }
  }
  async function addSubmissions() {
    setBusy(true)
    try {
      const count = await call('submitFiles', { jobId: id })
      if (count !== null)
        toast(count ? '제출본 ' + count + '개를 보관했어요.' : '이미 보관한 제출본이에요.')
    } catch (error) {
      toast(err(error))
    } finally {
      setBusy(false)
    }
  }
  if (edit)
    return (
      <Modal wide className="job-detail" title={existing ? '공고 수정' : '공고 추가'} close={cancel}>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <div className="field">
            채용 공고 주소
            <div className="actions">
              <input
                aria-label="채용 공고 주소"
                type="url"
                placeholder="https://"
                value={job.url}
                onChange={(e) => update({ url: e.target.value })}
              />
              <button type="button" className="btn" onClick={fetchURL} disabled={busy}>
                <Link2 size={15} />
                {busy ? '불러오는 중…' : '내용 불러오기'}
              </button>
            </div>
          </div>
          <div className="form-grid">
            <label className="field">
              기업명
              <input
                required
                autoFocus
                value={job.company}
                onChange={(e) => update({ company: e.target.value })}
              />
            </label>
            <label className="field">
              직무
              <input required value={job.role} onChange={(e) => update({ role: e.target.value })} />
            </label>
            <label className="field">
              지원 단계
              <Select
                value={job.stage}
                onChange={(e) =>
                  update({
                    stage: e.target.value,
                    step: undefined,
                    resultStage: undefined,
                    resultName: undefined,
                  })
                }
              >
                {[...new Set([...stages, job.stage])]
                  .filter(
                    (t) =>
                      !existing || !isCommitted(existing) || !!workflowGroup(t) || t === existing.stage,
                  )
                  .map((t) => (
                    <option key={t} value={t}>
                      {stageLabel(t)}
                    </option>
                  ))}
              </Select>
            </label>
            <label className="field">
              접수 상태
              <Select value={job.status || ''} onChange={(e) => update({ status: e.target.value })}>
                <option value="">미기록</option>
                {['모집 중', '재확인', '마감'].map((t) => (
                  <option key={t} value={t}>
                    {displayStatus(t)}
                  </option>
                ))}
              </Select>
            </label>
            <label className="field">
              마감일
              <DateField
                aria-label="마감일"
                value={job.deadline}
                onChange={(e) => update({ deadline: e.target.value })}
              />
            </label>
            <label className="field">
              마감 시각 (선택)
              <TimeField
                aria-label="마감 시각 (선택)"
                disabled={!job.deadline}
                value={job.time || ''}
                onChange={(e) => update({ time: e.target.value })}
              />
            </label>
            <label className="field">
              추천
              <Select value={job.priority || ''} onChange={(e) => update({ priority: e.target.value })}>
                <option value="">미정</option>
                {priorities.map((t) => (
                  <option key={t} value={t}>
                    {priorityLabel(t)}
                  </option>
                ))}
              </Select>
            </label>
            <label className="field">
              출처
              <input
                placeholder="공식 홈페이지, 우테코 등"
                value={job.source || ''}
                onChange={(e) => update({ source: e.target.value })}
              />
            </label>
            <StepFields item={job} onChange={update}>
              <div className="result-memo-field">
                <ResultPicker
                  item={job}
                  onChange={update}
                  settings={s.settings}
                  onSettings={saveSettings}
                />
              </div>
            </StepFields>
          </div>
          <details className="org-fields">
            <summary>{same && <Mark job={job} small />}회사 링크와 로고</summary>
            <small>
              비워 두면 공고와 공식 사이트에서 찾아요. 직접 입력한 주소는 같은 회사의 다른 공고에도
              적용돼요.
            </small>
            <div className="form-grid">
              <label className="field">
                공식 사이트
                <input
                  type="url"
                  value={manual.website || ''}
                  placeholder={(same && brand.website) || 'https://'}
                  onChange={(e) => changeLink('website', e.target.value)}
                />
              </label>
              <label className="field">
                채용 페이지
                <input
                  type="url"
                  value={manual.careers || ''}
                  placeholder={(same && brand.careers) || 'https://'}
                  onChange={(e) => changeLink('careers', e.target.value)}
                />
              </label>
            </div>
            <label className="field">
              로고 이미지 주소
              <input
                type="url"
                value={manual.logo || ''}
                placeholder={(same && brand.logo) || 'https://'}
                onChange={(e) => changeLink('logo', e.target.value)}
              />
            </label>
          </details>
          <label className="field">
            공고 내용과 지원 메모
            <textarea
              rows={6}
              value={job.notes}
              onChange={(e) => update({ notes: e.target.value })}
              placeholder="자격 요건, 전형 순서, 이력서에 담을 경험을 기록하세요."
            />
          </label>
          <div className="modal-foot">
            <button type="button" className="btn" onClick={cancel}>
              취소
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              <Check size={15} />
              저장
            </button>
          </div>
        </form>
      </Modal>
    )
  return (
    <Modal wide className="job-detail" title={job.company} company={job} close={close}>
      <div className="job-head">
        <div>
          <h3>{job.role}</h3>
          <div className="job-info">
            <b>{statusLabel(job)}</b>
            {!isCommitted(job) && <Recommendation value={job.priority} />}
            {(!isCommitted(job) || group === '작성 중') && (
              <>
                {job.status && !['미확인', '재확인'].includes(job.status) && (
                  <span>{displayStatus(job.status)}</span>
                )}
                <span>
                  {nice(job.deadline)} {job.time}
                </span>
                {job.deadline && <Due job={job} />}
              </>
            )}
            {group === '제출·전형' && <span>지원일 {dateLabel(recordedDate(job, 'appliedAt'))}</span>}
          </div>
        </div>
        <div className="stage-actions">
          {!job.archived && !flow && !isCommitted(job) && (
            <>
              {decisionOf(job) !== 'rejected' && (
                <button className="btn" onClick={() => void decide('rejected')}>
                  추천에서 제외
                </button>
              )}
              <button className="btn primary" onClick={() => void decide('accepted')}>
                지원 준비 시작
              </button>
            </>
          )}
          {!job.archived && !flow && group === '작성 중' && (
            <button className="btn" onClick={() => setFlow('submit')}>
              <Check size={15} />
              지원서 제출함
            </button>
          )}
          {!job.archived && !flow && group === '제출·전형' && (
            <button className="btn" onClick={() => setFlow('process')}>
              전형 단계 변경
            </button>
          )}
          {!job.archived && !flow && isCommitted(job) && (
            <button
              className={'btn' + (group === '제출·전형' ? ' primary' : '')}
              onClick={() => setFlow('result')}
            >
              {group === '결과 기록' ? '결과 수정' : '결과 기록'}
            </button>
          )}
          <button
            className="btn"
            onClick={() => {
              set(withRecordedDates(job))
              initialEdit.current = existing
              setEdit(true)
            }}
          >
            <PenLine size={14} />
            수정
          </button>
        </div>
      </div>
      {existing && <JobGlance job={job} state={s} open={openJob} show={setSection} />}
      {flow && (
        <FlowForm
          key={flow}
          mode={flow}
          job={job}
          onSave={move}
          onCancel={() => setFlow(undefined)}
          settings={s.settings}
          onSettings={saveSettings}
        />
      )}
      {group === '결과 기록' && !flow && (
        <div className="result-summary">
          <ResultFacts job={job} />
          {job.resultNote && <p>{job.resultNote}</p>}
        </div>
      )}
      <nav className="tabs job-sections" aria-label="공고 상세">
        {['공고', '회사 정보', '지원 준비', '변경 기록'].map((x) => (
          <button
            key={x}
            aria-current={section === x ? 'page' : undefined}
            className={section === x ? 'selected' : ''}
            onClick={() => setSection(x)}
          >
            {x}
          </button>
        ))}
      </nav>
      {section === '공고' && (
        <>
          <div className="job-links">
            <CompanyActions job={job} />
            <small>
              {job.source} {job.checked && '　수집·등록일 ' + job.checked}
            </small>
          </div>
          <FitPanel job={job} state={s} />
          <PostingBody job={job} />
        </>
      )}
      {section === '회사 정보' && <CompanyBrief job={job} state={s} />}
      {section === '지원 준비' && (
        <>
          <CompanyOverview key={job.id} job={job} state={s} compact />
          <Preparation
            job={job}
            state={s}
            patch={patch}
            go={go}
            toast={toast}
            onAddSubmissions={addSubmissions}
            importing={busy}
          />
          <div className="actions wrap job-next-links">
            <button
              className="text-link"
              onClick={() => {
                const useDeadline = group === '작성 중' && !!job.deadline && job.deadline >= iso()
                go('planner', {
                  jobId: id,
                  title:
                    job.company +
                    ' ' +
                    (useDeadline ? '지원 마감' : group === '제출·전형' ? '전형 일정' : '지원 일정'),
                  date: useDeadline ? job.deadline : iso(),
                  time: useDeadline ? job.time : undefined,
                })
              }}
            >
              <CalendarPlus size={15} />
              일정 추가
            </button>
            <button className="text-link" onClick={() => go('interview', { jobId: id })}>
              <Mic size={15} />
              면접 연습
            </button>
          </div>
          {events.map((e) => (
            <button className="related" key={e.id} onClick={() => go('planner', { eventId: e.id })}>
              <CalendarPlus size={15} />
              {e.date} {e.time}　{e.title}
              <ChevronRight size={14} />
            </button>
          ))}
        </>
      )}
      {section === '변경 기록' && (
        <section className="flow-history">
          <h3>지원 단계 변경 기록</h3>
          {job.history?.length ? (
            <ol>
              {job.history.map((h, i) => (
                <li key={h.at + i}>
                  <time>{h.beforeChange ? '변경 직전 상태' : new Date(h.at).toLocaleString('ko-KR')}</time>
                  <b>{statusLabel(h)}</b>
                  {(h.appliedAt || h.closedAt) && (
                    <small>
                      {h.appliedAt && '제출 ' + dateLabel(h.appliedAt)}{' '}
                      {h.closedAt && '종료 ' + dateLabel(h.closedAt)}
                    </small>
                  )}
                  {h.resultNote && <p>{h.resultNote}</p>}
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">아직 기록한 변경이 없어요.</p>
          )}
        </section>
      )}
      <div className="modal-foot">
        <button
          className="sub-link"
          onClick={() => {
            patch({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, archived: !j.archived } : j)) })
            close()
            toast(job.archived ? '공고를 복원했어요.' : '보관함으로 옮겼어요.')
          }}
        >
          {job.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
          {job.archived ? '복원' : '보관함으로 이동'}
        </button>
      </div>
    </Modal>
  )
}
