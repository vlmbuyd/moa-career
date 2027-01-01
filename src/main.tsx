import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  Command,
  FileText,
  FolderOpen,
  HardDrive,
  LayoutDashboard,
  MessageCircle,
  Mic,
  PanelsTopLeft,
  Plus,
  ScanSearch,
  Search,
  Settings as Cog,
  BriefcaseBusiness,
  SunMedium,
  Download,
  RefreshCw,
  UserRound,
  X,
  ChevronLeft,
} from 'lucide-react'
import './style.css'
import { Companies, Mark } from './Company'
import Today from './Today'
import UpdateDialog, { type Update } from './UpdateDialog'
import Documents from './Documents'
import Coach from './Coach'
import InterviewRecords from './InterviewRecords'
import Profile from './Profile'
import './workspace.css'
import Planner from './Planner'
import Settings from './Settings'
import { Discover, Jobs, JobDialog } from './Jobs'
import {
  call,
  err,
  iso,
  Modal,
  active,
  gap,
  dday,
  Empty,
  type Tools,
  type Target,
  type Page,
} from './shared'
import type { Job, State } from './types'
import logo from '../assets/mark.svg'
import './theme.css'
import BrowserPane from './BrowserPane'
import Markdown from './Markdown'
import Select from './Select'
import { DialogHost } from './Dialogs'
import { isCommitted, reviewCandidates } from './workflow'
import './motion.css'
import './review.css'
import './unify.css'
const nav = [
  { id: 'today', name: '홈', icon: LayoutDashboard },
  { id: 'jobs', name: '지원 관리', icon: BriefcaseBusiness },
  { id: 'discover', name: '맞춤 공고', icon: ScanSearch },
  { id: 'resumes', name: '이력서', icon: FileText },
  { id: 'docs', name: '자료함', icon: FolderOpen },
  { id: 'interview', name: '면접 연습', icon: Mic },
  { id: 'chat', name: 'AI 코치', icon: MessageCircle },
] as const
const secondary = [
  { id: 'planner', name: '지원 일정', icon: CalendarDays },
  { id: 'profile', name: '내 지원 기준', icon: UserRound },
  { id: 'settings', name: '설정', icon: Cog },
] as const
type Location = { page: Page; target?: Target; key: number; jobId?: string }
const start: Location = { page: 'today', key: 0 }
function App({ meta }: { meta: any }) {
  const [state, setState] = useState<State>(meta.state),
    [loc, locate] = useState<Location>(start),
    [job, setJob] = useState<string>(),
    [search, searchFor] = useState<string>(),
    [message, setMessage] = useState(''),
    [error, setError] = useState(''),
    [pendingSave, setPendingSave] = useState(false),
    [update, setUpdate] = useState<Update>(),
    [updating, setUpdating] = useState(false),
    [updateOpen, setUpdateOpen] = useState(false),
    [sync, setSync] = useState(''),
    [alerts, setAlerts] = useState(false),
    [, clock] = useState(0)
  const currentState = useRef(state)
  currentState.current = state
  const timer = useRef(0),
    main = useRef<HTMLElement>(null),
    history = useRef<Location[]>([]),
    here = useRef(loc),
    saveSeq = useRef(0),
    retry = useRef<Partial<State>>({})
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      document.documentElement.dataset.theme =
        state.settings.theme === 'system'
          ? media.matches
            ? 'dark'
            : 'light'
          : state.settings.theme || 'light'
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [state.settings.theme])
  const { page, target } = loc
  const [answer, setAnswer] = useState<{ text: string; jobId?: string; kind: string; title: string }>()
  const [saving, setSaving] = useState(false)
  async function saveAnswer() {
    if (!answer || saving || !answer.title.trim()) return
    setSaving(true)
    try {
      const { file } = await window.moa.doc('snapshot', answer)
      const createdAt = new Date().toISOString(),
        id = crypto.randomUUID()
      const job = currentState.current.jobs.find((j) => j.id === answer.jobId)
      const linked =
        job && isCommitted(job) && ['서류 작성', '작성 중'].includes(job.stage) && !job.archived
      const doc = {
        id,
        title: answer.title.trim(),
        kind: answer.kind,
        jobId: linked ? answer.jobId : undefined,
        company: job?.company,
        updatedAt: createdAt,
        versions: [{ id: crypto.randomUUID(), text: answer.text, createdAt, label: 'AI 코치 초안', file }],
      }
      patch({ docs: [doc, ...currentState.current.docs] })
      setAnswer(undefined)
      go('docs', { focusId: id })
      toast('자료함에 새 초안을 저장했어요.')
    } catch (e) {
      toast(err(e))
    } finally {
      setSaving(false)
    }
  }
  // Looks for the newest version, downloads it and then offers to install it.
  async function checkUpdate() {
    setUpdateOpen(true)
    if (updating) return
    setUpdating(true)
    try {
      setUpdate(await call('update'))
    } catch (e) {
      setUpdate({ status: 'error', version: meta.version, message: err(e) })
    } finally {
      setUpdating(false)
    }
  }
  const latestCheck = useRef(checkUpdate)
  latestCheck.current = checkUpdate
  const ready = update?.status === 'ready'
  function toast(msg: string) {
    clearTimeout(timer.current)
    setMessage(msg)
    timer.current = window.setTimeout(() => setMessage(''), 4000)
  }
  function patch(c: Partial<State>) {
    if (c.settings && !c.settings.updates && state.settings.updates) setUpdate(undefined)
    setState((s) => ({ ...s, ...c }))
    setPendingSave(true)
    const seq = ++saveSeq.current
    retry.current = { ...retry.current, ...c }
    call('patch', retry.current)
      .then(() => {
        if (saveSeq.current === seq) {
          retry.current = {}
          setError('')
          setPendingSave(false)
        }
      })
      .catch((e) => {
        setPendingSave(false)
        setError('저장하지 못했어요. ' + err(e))
      })
  }
  function openJob(id?: string) {
    searchFor(undefined)
    setAlerts(false)
    setJob(id || 'new')
  }
  function go(page: Page, target?: Target, back = false) {
    setJob(undefined)
    searchFor(undefined)
    setAlerts(false)
    if (!back) {
      history.current.push({ ...here.current, jobId: job && job !== 'new' ? job : undefined })
      if (history.current.length > 40) history.current.shift()
    }
    const next = { page, target, key: here.current.key + 1 }
    locate(next)
    here.current = next
    main.current?.scrollTo(0, 0)
  }
  function previous() {
    const last = history.current.pop()
    if (last) {
      go(last.page, last.target, true)
      if (last.jobId && currentState.current.jobs.some((j) => j.id === last.jobId)) openJob(last.jobId)
    }
  }
  useEffect(() => {
    if (meta.importedHistory?.imported || meta.importedHistory?.updated)
      toast(
        `노션에서 검토할 공고 ${meta.importedHistory.imported}개를 가져오고 과거 결과 ${meta.importedHistory.updated}개를 보완했어요.`,
      )
    if (meta.importedHistory?.corrected)
      toast(
        `지원일 ${meta.importedHistory.corrected}건을 수정했어요. 지원 관리의 결과에서 확인할 수 있습니다.`,
      )
    if (meta.importedHistory?.errors?.length)
      toast('일부 기록을 가져오지 못했어요. 원본은 보관함에 남아 있습니다.')
    if (meta.failedSubmissions)
      toast('연결하지 못한 제출본이 있어요. 보관함의 Submissions 폴더를 확인해 주세요.')
    const unsub = window.moa.subscribe((msg) => {
      if (msg.changes) setState((s) => ({ ...s, ...msg.changes }))
      if (msg.tab) go(msg.tab, msg.filter ? { filter: msg.filter } : undefined)
      if (msg.info || msg.error) toast(msg.info || msg.error)
      if (msg.update) setUpdate(msg.update)
      if (msg.openUpdate) void latestCheck.current()
      if (msg.daruStatus) setSync(msg.daruStatus)
    })
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('.moa-dialog-backdrop, .moa-select-popup')) return
      if (e.key === 'Escape') {
        if (document.body.classList.contains('archive-open')) {
          void window.moa.call('browser', { action: 'close' })
          return
        }
        const closers = document.querySelectorAll<HTMLElement>('.overlay .modal-head .icon-btn')
        closers[closers.length - 1]?.click()
        return
      }
      if (document.querySelector('.overlay .modal')) return
      if (!(e.metaKey || e.ctrlKey)) return
      if (e.key === 'k') {
        e.preventDefault()
        searchFor('')
      }
      if (e.key === 'n') {
        e.preventDefault()
        openJob()
      }
      if (e.key === '[') previous()
      if (/^[1-7]$/.test(e.key)) go(nav[Number(e.key) - 1].id)
    }
    const fail = (e: PromiseRejectionEvent) => toast(err(e.reason))
    window.addEventListener('unhandledrejection', fail)
    window.addEventListener('keydown', key)
    const tick = setInterval(() => clock(Date.now()), 30000)
    return () => {
      unsub()
      clearInterval(tick)
      window.removeEventListener('keydown', key)
      window.removeEventListener('unhandledrejection', fail)
    }
  }, [])
  const tools: Tools = { state, patch, go, openJob, toast }
  const jobs = state.jobs.filter((j) => !j.archived),
    docs = state.docs.filter((d) => !d.trashedAt)
  const pendingCount = reviewCandidates(state).pending.length
  const unread = state.scan?.found.filter((j) => state.scan?.unread?.includes(j.id)) || []
  const soon = jobs
    .filter((j) => active(j) && j.deadline && gap(j.deadline) <= 3)
    .sort((a, b) => gap(a.deadline) - gap(b.deadline))
  const upcoming = state.events.filter((e) => !e.done && e.date === iso())
  const all: {
    label: string
    desc: string
    icon: typeof FileText
    click: () => void
    other: string
    job?: Job
  }[] = [
    ...[...nav, ...secondary].map((t) => ({
      label: t.name,
      desc: '메뉴',
      icon: t.icon,
      click: () => go(t.id),
      other: '',
    })),
    ...jobs.map((j) => ({
      job: j,
      label: j.company,
      desc: j.role,
      icon: BriefcaseBusiness,
      click: () => openJob(j.id),
      other: j.notes,
    })),
    ...docs.map((d) => ({
      label: d.title,
      desc: d.kind,
      icon: FileText,
      click: () => go('docs', { focusId: d.id }),
      other: d.versions.at(-1)?.text || '',
    })),
    ...state.events.map((e) => ({
      label: e.title,
      desc: e.date + ' ' + e.time,
      icon: CalendarDays,
      click: () => go('planner', { eventId: e.id }),
      other: '',
    })),
  ]
  const matches =
    search === undefined
      ? []
      : all
          .filter((r) =>
            [r.label, r.desc, r.other].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
          )
          .slice(0, 50)
  return (
    <Companies state={state}>
      <div className="shell">
        <aside className="rail">
          <div className="brand">
            <img src={logo} width="34" height="34" alt="" />
            Moa
          </div>
          <button className="search-box" title="검색 (⌘K)" aria-label="검색" onClick={() => searchFor('')}>
            <Search size={15} />
            검색
            <span>
              <Command size={11} /> K
            </span>
          </button>
          <nav>
            {nav.map((t, i) => (
              <div key={t.id}>
                <button
                  onClick={() => go(t.id)}
                  className={'nav-item ' + (page === t.id ? 'selected' : '')}
                  title={t.name + ' (⌘' + (i + 1) + ')'}
                  aria-label={t.name}
                >
                  <t.icon size={17} />
                  <span className="nav-label">{t.name}</span>
                  {t.id === 'discover' && pendingCount > 0 && (
                    <span className="counter">{pendingCount}</span>
                  )}
                </button>
              </div>
            ))}
          </nav>
          <div className="rail-foot">
            {secondary.map((t) => (
              <button
                key={t.id}
                className={'nav-item ' + (page === t.id ? 'selected' : '')}
                onClick={() => go(t.id)}
                title={t.name}
                aria-label={t.name}
              >
                <t.icon size={17} />
                <span className="nav-label">{t.name}</span>
              </button>
            ))}
            <button
              className={'nav-item update-action ' + (ready ? 'available' : '')}
              onClick={checkUpdate}
              aria-label={ready ? '새 버전 ' + update.version + ' 업데이트' : '앱 업데이트 확인'}
              title={ready ? '새 버전 ' + update.version + ' 업데이트' : '앱 업데이트 확인'}
            >
              {updating || update?.status === 'downloading' ? (
                <RefreshCw size={17} className="spin" />
              ) : (
                <Download size={17} />
              )}
              <span className="nav-label">
                {update?.status === 'downloading'
                  ? '받는 중 ' + update.percent + '%'
                  : ready
                    ? '업데이트'
                    : updating
                      ? '업데이트 확인 중…'
                      : '업데이트 확인'}
              </span>
              {update?.status !== 'downloading' && (
                <small className="nav-label nav-version">{ready ? update.version : meta.version}</small>
              )}
            </button>
            <button
              className="vault"
              title="로컬 보관함"
              aria-label="로컬 보관함"
              onClick={() => call('folder')}
            >
              <HardDrive size={16} />
              <span>
                {error ? '저장 상태 확인' : '내 Mac에 저장'}
                <small>로컬 보관함</small>
              </span>
              <ChevronRight size={13} />
            </button>
          </div>
        </aside>
        <div className="workspace">
          <div className="toolbar">
            <button
              className="icon-btn"
              aria-label="뒤로 가기"
              disabled={!history.current.length}
              onClick={previous}
            >
              <ChevronLeft size={17} />
            </button>
            <span className="crumb">
              내 작업 공간 <ChevronRight size={13} />{' '}
              <b>{[...nav, ...secondary].find((x) => x.id === page)?.name}</b>
            </span>
            <span className="grow" />
            {pendingSave && (
              <span className="save-progress" role="status">
                <RefreshCw size={12} className="spin" />
                저장 중…
              </span>
            )}
            {ready && (
              <button className="text-link" onClick={checkUpdate}>
                새 버전 {update.version} 업데이트
              </button>
            )}
            <button className="icon-btn bell" aria-label="알림" onClick={() => setAlerts(true)}>
              <Bell size={17} />
              {(!!soon.length || !!upcoming.length || !!unread.length) && <i />}
            </button>
          </div>
          {error && (
            <div className="save-error">
              {error}{' '}
              <button className="btn" onClick={() => patch(retry.current)}>
                다시 저장
              </button>
            </div>
          )}
          <main ref={main}>
            <div className="content" key={loc.key}>
              {page === 'today' && <Today {...tools} />}
              {page === 'jobs' && <Jobs {...tools} filter={target?.filter} />}
              {page === 'discover' && <Discover {...tools} jobId={target?.jobId} initial={target} />}
              {(page === 'docs' || page === 'resumes') && (
                <Documents
                  resumes={page === 'resumes'}
                  docs={state.docs}
                  jobs={state.jobs}
                  folders={state.documentFolders || []}
                  onFoldersChange={(documentFolders) => patch({ documentFolders })}
                  onChange={(docs) => patch({ docs })}
                  toast={toast}
                  settings={state.settings}
                  resumeChats={state.resumeChats}
                  onResumeChats={(resumeChats) => patch({ resumeChats })}
                  openSettings={() => go('settings', { filter: 'connect' })}
                  {...target}
                />
              )}
              {page === 'planner' && <Planner {...tools} initial={target} />}
              {page === 'interview' && <InterviewRecords {...tools} jobId={target?.jobId} />}
              {page === 'profile' && <Profile {...tools} />}
              {page === 'chat' && (
                <Coach
                  mode={page}
                  settings={state.settings}
                  jobs={jobs}
                  docs={docs}
                  value={state.coach}
                  onChange={(coach) => patch({ coach })}
                  toast={toast}
                  jobId={target?.jobId}
                  goal={[
                    state.settings.goal,
                    ...Object.entries(state.profile || {})
                      .filter(([k]) => k !== 'updatedAt')
                      .map(([k, v]) => k + ': ' + v),
                  ].join('\n')}
                  saveAnswer={(text, jobId) =>
                    setAnswer({
                      text,
                      jobId,
                      kind: '자기소개서',
                      title: [jobs.find((j) => j.id === jobId)?.company, 'AI 코치 초안', iso()]
                        .filter(Boolean)
                        .join(' '),
                    })
                  }
                />
              )}
              {page === 'settings' && (
                <Settings
                  {...tools}
                  initial={target?.filter}
                  meta={meta}
                  update={update}
                  checkUpdate={checkUpdate}
                  daruStatus={sync}
                />
              )}
            </div>
          </main>
        </div>
        {updateOpen && (
          <UpdateDialog
            update={update}
            version={meta.version}
            checking={updating}
            check={checkUpdate}
            close={() => setUpdateOpen(false)}
          />
        )}
        {job && <JobDialog key={job} id={job} close={() => setJob(undefined)} {...tools} />}
        {search !== undefined && (
          <Modal title="전체 검색" close={() => searchFor(undefined)}>
            <div className="search-input">
              <Search size={16} />
              <input
                autoFocus
                value={search}
                onChange={(e) => searchFor(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) matches[0]?.click()
                }}
                placeholder="공고, 문서 본문, 일정, 메뉴 검색"
              />
            </div>
            <div className="results">
              {matches.map((r, i) => (
                <button className="related" key={i} onClick={r.click}>
                  {r.job ? <Mark job={r.job} small /> : <r.icon size={16} />}
                  <b>{r.label}</b>
                  <small>{r.desc}</small>
                  <ChevronRight size={14} />
                </button>
              ))}
              {!matches.length && <Empty>검색 결과가 없어요.</Empty>}
            </div>
          </Modal>
        )}
        {alerts && (
          <Modal title="알림" close={() => setAlerts(false)}>
            {!!unread.length && (
              <button
                className="related"
                onClick={() => {
                  setAlerts(false)
                  go('discover')
                }}
              >
                새 맞춤 공고 {unread.length}건 보기　{unread[0].company}
              </button>
            )}
            {state.scan?.log?.[0]?.day === iso() && (
              <button
                className="related"
                onClick={() => {
                  setAlerts(false)
                  go('discover', { filter: 'log' })
                }}
              >
                오늘 채용 페이지 {state.scan.log[0].checked}곳 확인, 새 공고 {state.scan.log[0].added}건
              </button>
            )}
            {soon.map((j) => (
              <button className="related" key={j.id} onClick={() => openJob(j.id)}>
                <Mark job={j} small />
                {j.company} 지원 마감　{dday(j.deadline)} {j.time}
              </button>
            ))}
            {upcoming.map((e) => (
              <button className="related" key={e.id} onClick={() => go('planner', { eventId: e.id })}>
                {e.time}　{e.title}
              </button>
            ))}
            {!unread.length && !soon.length && !upcoming.length && (
              <Empty>오늘 일정과 3일 안에 마감하는 공고가 없어요.</Empty>
            )}
            <div className="modal-foot">
              <button className="btn" onClick={() => go('settings')}>
                알림 설정
              </button>
            </div>
          </Modal>
        )}
        {answer && (
          <Modal title="코치의 답변을 새 문서로 저장" close={() => setAnswer(undefined)}>
            <label className="field">
              제목
              <input
                autoFocus
                value={answer.title}
                onChange={(e) => setAnswer({ ...answer, title: e.target.value })}
              />
            </label>
            <label className="field" style={{ margin: '14px 0' }}>
              문서 종류
              <Select value={answer.kind} onChange={(e) => setAnswer({ ...answer, kind: e.target.value })}>
                {['자기소개서', '이력서', '포트폴리오', '경험', '기타'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </Select>
            </label>
            <Markdown className="notes" text={answer.text} />
            <div className="modal-foot">
              <button className="btn" onClick={() => setAnswer(undefined)}>
                취소
              </button>
              <button
                className="btn primary"
                disabled={saving || !answer.title.trim()}
                onClick={saveAnswer}
              >
                초안 저장
              </button>
            </div>
          </Modal>
        )}
        {message && (
          <button role="status" className="toast" onClick={() => setMessage('')}>
            {message}
            <X size={15} />
          </button>
        )}
      </div>
      <BrowserPane />
      <DialogHost />
    </Companies>
  )
}
const root = createRoot(document.getElementById('root')!)
call('init')
  .then((meta) => root.render(<App meta={meta} />))
  .catch((e) => root.render(<p>{err(e)}</p>))
