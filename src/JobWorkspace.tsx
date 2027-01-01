import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  FileText,
  Lock,
  Mic,
  PenLine,
  Wrench,
} from 'lucide-react'
import { DocumentText, PostingFacts } from './ReadingViews'
import PostingBody from './PostingBody'
import CompanyBrief from './CompanyBrief'
import { CompanyActions, companyKey } from './Company'
import { isLocked } from './document-workflow'
import { iso, type Tools } from './shared'
import { isCommitted, statusLabel, workflowGroup, type WorkflowGroup } from './workflow'
import type { Doc, Job, State } from './types'
import './workspace-job.css'

// The company card opens as a workspace: the application documents on one side and the
// posting and company on the other. Everything else stays one click further in.

const kindOrder = ['이력서', '자기소개서', '포트폴리오', '경험', '기타']
const visual = (file?: string) => /\.(pdf|png|jpe?g|webp)$/i.test(file || '')
const shortDate = (at?: string) =>
  at ? new Date(at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' }) : ''

export function jobDocs(state: State, job: Job) {
  return state.docs
    .filter((d) => !d.trashedAt && (d.jobId === job.id || (!d.jobId && d.draftOriginJobId === job.id)))
    .sort(
      (a, b) =>
        (kindOrder.indexOf(a.kind) + 1 || 9) - (kindOrder.indexOf(b.kind) + 1 || 9) ||
        b.updatedAt.localeCompare(a.updatedAt),
    )
}

type Layout = 'split' | 'docs' | 'info'
const layoutKey = 'moa.jobLayout.workspace'
// Below this width the two panes take turns instead of sitting side by side.
const splitWidth = 900

export function useWorkspaceLayout() {
  const host = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(true)
  const [chosen, setChosen] = useState<Layout>(() => {
    try {
      const saved = localStorage.getItem(layoutKey)
      return saved === 'docs' || saved === 'info' ? saved : 'split'
    } catch {
      return 'split'
    }
  })
  // On a narrow window "side by side" falls back to one pane; remember which one.
  const [single, setSingle] = useState<'docs' | 'info'>('docs')
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    const measure = () => {
      const next = el.clientWidth >= splitWidth
      setWide((was) => {
        // Opening the saved posting beside the app narrows this pane: show the documents next to it.
        if (was && !next && document.body.classList.contains('archive-open')) setSingle('docs')
        return next
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const layout: Layout = wide ? chosen : chosen === 'split' ? single : chosen
  function choose(next: Layout) {
    if (next !== 'split') setSingle(next)
    setChosen(next)
    try {
      localStorage.setItem(layoutKey, next)
    } catch {}
  }
  return { host, wide, layout, choose }
}

export function LayoutSwitch({
  wide,
  layout,
  choose,
  docs,
}: {
  wide: boolean
  layout: Layout
  choose: (l: Layout) => void
  docs: number
}) {
  const items: [Layout, string][] = [
    ...(wide ? ([['split', '지원서와 공고']] as [Layout, string][]) : []),
    ['docs', '지원서만' + (docs ? ' ' + docs : '')],
    ['info', '공고만'],
  ]
  return (
    <div className="jw-layout" role="group" aria-label="보는 방법">
      {items.map(([value, label]) => (
        <button key={value} aria-pressed={layout === value} onClick={() => choose(value)}>
          {value === 'split' && <Columns2 size={14} />}
          {label}
        </button>
      ))}
    </div>
  )
}

const steps: { group: WorkflowGroup; label: string }[] = [
  { group: '작성 중', label: '작성 중' },
  { group: '제출 후 진행', label: '제출 후 진행' },
  { group: '결과 기록', label: '결과' },
]

// One row that shows where the application stands and the next change to make.
export function StatusSteps({
  job,
  busy,
  onFlow,
  decide,
}: {
  job: Job
  busy: boolean
  onFlow: (mode: 'submit' | 'process' | 'result') => void
  decide: (d: 'accepted' | 'rejected') => void
}) {
  const group = workflowGroup(job.stage)
  if (!isCommitted(job))
    return (
      <div className="jw-status" aria-label="지원 상태">
        <div className="jw-steps">
          <span className="jw-step current">
            <b>추천 검토</b>
            <small>{statusLabel(job)}</small>
          </span>
        </div>
        {!job.archived && (
          <div className="jw-status-actions">
            {job.decision !== 'rejected' && (
              <button className="btn" disabled={busy} onClick={() => decide('rejected')}>
                추천에서 제외
              </button>
            )}
            <button className="btn primary" disabled={busy} onClick={() => decide('accepted')}>
              지원 준비 시작
            </button>
          </div>
        )}
      </div>
    )
  const index = steps.findIndex((s) => s.group === group)
  // Each later step opens the form that records it.
  const flowFor = (i: number) =>
    i === 1 ? (group === '작성 중' ? 'submit' : 'process') : i === 2 ? 'result' : undefined
  return (
    <div className="jw-status" aria-label="지원 상태">
      <ol className="jw-steps">
        {steps.map((s, i) => {
          const mode = flowFor(i)
          const state = i < index ? 'done' : i === index ? 'current' : 'next'
          const label = (
            <>
              <span className="jw-dot">{i < index ? <Check size={11} /> : i + 1}</span>
              <b>{s.label}</b>
              {i === index && statusLabel(job) !== s.label && <small>{statusLabel(job)}</small>}
            </>
          )
          return (
            <li key={s.group} className={'jw-step ' + state}>
              {mode && !job.archived && i >= index ? (
                <button
                  title={i === index ? s.label + ' 안에서 단계 바꾸기' : s.label + '으로 바꾸기'}
                  onClick={() => onFlow(mode)}
                >
                  {label}
                </button>
              ) : (
                <span>{label}</span>
              )}
            </li>
          )
        })}
      </ol>
      {!job.archived && (
        <div className="jw-status-actions">
          {group === '작성 중' && (
            <button className="btn primary" onClick={() => onFlow('submit')}>
              <Check size={15} />
              제출 완료로 표시
            </button>
          )}
          {group === '제출 후 진행' && (
            <>
              <button className="btn" onClick={() => onFlow('process')}>
                전형 단계 바꾸기
              </button>
              <button className="btn primary" onClick={() => onFlow('result')}>
                결과 입력
              </button>
            </>
          )}
          {group === '결과 기록' && (
            <button className="btn" onClick={() => onFlow('result')}>
              결과 수정
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Preview({ doc }: { doc: Doc }) {
  const version = doc.versions.at(-1)
  const [page, setPage] = useState(1)
  const [image, setImage] = useState<{ file: string; page: number; pages: number; src: string }>()
  const [failed, setFailed] = useState('')
  const file = version?.file
  const shown = visual(file) && !failed
  useEffect(() => setPage(1), [file])
  useEffect(() => {
    if (!file || !visual(file)) return
    let alive = true
    setFailed('')
    const pdf = /\.pdf$/i.test(file)
    window.moa
      .doc(pdf ? 'preview-page' : 'preview-image', { file, page })
      .then((r: any) => {
        if (alive && r?.image) setImage({ file, page: r.page || 1, pages: r.pages || 1, src: r.image })
      })
      .catch(() => alive && setFailed(file))
    return () => {
      alive = false
    }
  }, [file, page])
  const img = image && image.file === file ? image : undefined
  if (!version) return <p className="muted">저장한 버전이 없어요.</p>
  if (shown)
    return (
      <div className="jw-original">
        {img ? (
          <img src={img.src} alt={doc.title + ' ' + img.page + '쪽'} />
        ) : (
          <p className="muted">원본 파일을 불러오고 있어요.</p>
        )}
        {img && img.pages > 1 && (
          <div className="jw-pages">
            <button
              className="icon-btn"
              aria-label="이전 쪽"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            <span>
              {img.page} / {img.pages}
            </span>
            <button
              className="icon-btn"
              aria-label="다음 쪽"
              disabled={page >= img.pages}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
    )
  return (
    <>
      {failed && <p className="jw-note">원본 파일을 표시하지 못해 가져온 본문을 보여 드려요.</p>}
      <DocumentText className="jw-doc-text" text={version.text || '본문이 비어 있어요.'} />
    </>
  )
}

export function DocPane({
  job,
  state,
  go,
  tools,
}: {
  job: Job
  state: State
  go: Tools['go']
  tools: ReactNode
}) {
  const docs = jobDocs(state, job)
  const [picked, pick] = useState(docs[0]?.id)
  const [open, setOpen] = useState(false)
  const doc = docs.find((d) => d.id === picked) || docs[0]
  const version = doc?.versions.at(-1)
  const locked = doc && isLocked(doc, state.jobs)
  return (
    <section className="jw-pane jw-docs" aria-label="지원서">
      <header className="jw-pane-head">
        <h4>지원서</h4>
        {!!docs.length && (
          <div className="jw-doc-tabs" role="tablist" aria-label="지원 서류">
            {docs.map((d) => (
              <button
                key={d.id}
                role="tab"
                aria-selected={d === doc}
                title={d.title}
                onClick={() => pick(d.id)}
              >
                {isLocked(d, state.jobs) ? <Lock size={12} /> : <FileText size={12} />}
                {d.kind} <small>v{d.versions.length}</small>
              </button>
            ))}
          </div>
        )}
      </header>
      {doc ? (
        <>
          <div className="jw-doc-bar">
            <div>
              <b title={doc.title}>{doc.title}</b>
              <small>
                {locked ? '제출본, ' : ''}v{doc.versions.length}
                {version?.label && !(locked && version.label === '제출본') ? ', ' + version.label : ''}
                {version ? ', ' + shortDate(version.createdAt) + ' 저장' : ''}
              </small>
            </div>
            <button className="btn" onClick={() => go('docs', { focusId: doc.id })}>
              <PenLine size={14} />
              {locked ? '자료함에서 열기' : '자료함에서 편집'}
            </button>
          </div>
          <div className="jw-doc-body">
            <Preview key={doc.id} doc={doc} />
          </div>
        </>
      ) : (
        <div className="jw-empty">
          <p>아직 이 공고에 연결한 지원서가 없어요.</p>
          <p className="muted">아래 서류 준비에서 원본을 복사하거나 새로 작성할 수 있어요.</p>
        </div>
      )}
      <div className={'jw-tools' + (open || !doc ? ' open' : '')}>
        {doc && (
          <button className="jw-tools-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Wrench size={14} />
            서류 준비
            <small>사본 만들기, 새로 작성, AI 초안, 제출본 추가</small>
            <ChevronRight size={14} />
          </button>
        )}
        {(open || !doc) && tools}
      </div>
    </section>
  )
}

type InfoTab = '공고 원문' | '회사 정보' | '일정과 기록'
export function InfoPane({
  job,
  state,
  go,
  openJob,
  fit,
  history,
  tab,
  setTab,
}: {
  job: Job
  state: State
  go: Tools['go']
  openJob: Tools['openJob']
  fit: ReactNode
  history: ReactNode
  tab: InfoTab
  setTab: (t: InfoTab) => void
}) {
  const others = state.jobs.filter(
    (j) => j.id !== job.id && !j.archived && companyKey(j.company) === companyKey(job.company),
  )
  const events = state.events.filter((e) => e.jobId === job.id)
  const group = workflowGroup(job.stage)
  const [fitOpen, setFitOpen] = useState(false)
  return (
    <section className="jw-pane jw-info" aria-label="공고와 회사">
      <header className="jw-pane-head">
        <nav className="jw-tabs" aria-label="공고와 회사">
          {(['공고 원문', '회사 정보', '일정과 기록'] as InfoTab[]).map((x) => (
            <button
              key={x}
              aria-current={tab === x ? 'page' : undefined}
              className={tab === x ? 'selected' : ''}
              onClick={() => setTab(x)}
            >
              {x}
              {x === '일정과 기록' && others.length + events.length > 0 && (
                <small>{others.length + events.length}</small>
              )}
            </button>
          ))}
        </nav>
      </header>
      <div className="jw-info-body">
        {tab === '공고 원문' && (
          <>
            <div className="job-links">
              <CompanyActions job={job} web />
              <small>
                {job.source} {job.checked && ', 수집한 날 ' + job.checked}
              </small>
            </div>
            {!job.url && !job.notes ? (
              <div className="jw-empty">
                <p>저장된 공고 원문이 없어요.</p>
                <p className="muted">공고 주소나 본문을 넣으면 이 Mac에 원문을 보관합니다.</p>
              </div>
            ) : (
              <>
                <PostingFacts notes={job.notes} />
                <PostingBody job={job} />
              </>
            )}
            <div className="jw-fold">
              <button className="text-link" aria-expanded={fitOpen} onClick={() => setFitOpen(!fitOpen)}>
                내 서류와 맞는 점 <ChevronRight size={14} />
              </button>
              {fitOpen && fit}
            </div>
          </>
        )}
        {tab === '회사 정보' && <CompanyBrief job={job} state={state} />}
        {tab === '일정과 기록' && (
          <>
            <section className="jw-record">
              <h5>일정</h5>
              {events.map((e) => (
                <button className="related" key={e.id} onClick={() => go('planner', { eventId: e.id })}>
                  <CalendarPlus size={15} />
                  {e.date} {e.time}　{e.title}
                  <ChevronRight size={14} />
                </button>
              ))}
              <div className="actions wrap job-next-links">
                <button
                  className="text-link"
                  onClick={() => {
                    const useDeadline = group === '작성 중' && !!job.deadline && job.deadline >= iso()
                    go('planner', {
                      jobId: job.id,
                      title:
                        job.company +
                        ' ' +
                        (useDeadline ? '지원 마감' : group === '제출 후 진행' ? '전형 일정' : '지원 일정'),
                      date: useDeadline ? job.deadline : iso(),
                      time: useDeadline ? job.time : undefined,
                    })
                  }}
                >
                  <CalendarPlus size={15} />
                  일정 추가
                </button>
                <button className="text-link" onClick={() => go('interview', { jobId: job.id })}>
                  <Mic size={15} />
                  면접 연습
                </button>
              </div>
            </section>
            {!!others.length && (
              <section className="jw-record">
                <h5>같은 회사 공고</h5>
                {others.map((j) => (
                  <button key={j.id} className="related" onClick={() => openJob(j.id)}>
                    {j.role}　<small>{statusLabel(j)}</small>
                    <ChevronRight size={14} />
                  </button>
                ))}
              </section>
            )}
            {history}
          </>
        )}
      </div>
    </section>
  )
}
