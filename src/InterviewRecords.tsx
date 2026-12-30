import Select from './Select'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CalendarPlus,
  Check,
  ClipboardCopy,
  Download,
  FileText,
  FolderOpen,
  History,
  Mic,
  Paperclip,
  Upload,
} from 'lucide-react'
import Coach, {
  buildVoiceBundle,
  interviewReference,
  interviewRules,
  redactForInterview,
  type Kind,
} from './Coach'
import { companyKey } from './Company'
import Markdown from './Markdown'
import { profileForCoach } from './knowledge'
import { err, iso, type Tools } from './shared'
import './interviews.css'

type Parsed = {
  questions: { question: string; answer: string; feedback: string }[]
  feedback: string
  nextSteps: string[]
}
export type InterviewRecord = Parsed & {
  id: string
  docId: string
  jobId?: string
  company?: string
  title: string
  kind: Kind
  provider: string
  raw: string
  createdAt: string
}
type Props = Tools & { jobId?: string }
type Step = 'materials' | 'bundle' | 'import' | 'review'
type Pane = 'voice' | 'records' | 'practice'
type Draft = {
  company: string
  job: string
  kind: Kind
  docs: string[]
  extra: string
  text: string
  provider: string
  title: string
  useProfile: boolean
}
const blank: Draft = {
  company: '',
  job: '',
  kind: '종합',
  docs: [],
  extra: '',
  text: '',
  provider: 'ChatGPT',
  title: '',
  useProfile: true,
}
const kinds: Kind[] = ['종합', '이력서', '기술', '컬처핏', '과제']
const badge = (company?: string) => company || '공통 자료'
const when = (stamp: string) =>
  new Date(stamp).toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' })
const steps: { key: Step; title: string }[] = [
  { key: 'materials', title: '자료 선택' },
  { key: 'bundle', title: '질문지 준비' },
  { key: 'import', title: '결과 가져오기' },
  { key: 'review', title: '검토하고 저장' },
]
function QuestionList({ value }: { value: Parsed }) {
  return (
    <div className="iv-questions">
      {value.questions.map((item, i) => (
        <details key={i}>
          <summary>
            <span>Q{i + 1}</span>
            {item.question || '질문 내용 미기재'}
          </summary>
          <div className="iv-qa">
            {item.answer && (
              <>
                <h4>답변</h4>
                <Markdown text={item.answer} />
              </>
            )}
            {item.feedback && (
              <>
                <h4>피드백</h4>
                <Markdown text={item.feedback} />
              </>
            )}
            {!item.answer && !item.feedback && <p>이 질문의 답변과 피드백은 가져온 원문에서 확인하세요.</p>}
          </div>
        </details>
      ))}
    </div>
  )
}
export default function InterviewRecords(props: Props) {
  return <InterviewWorkspace key={props.jobId || 'general'} {...props} />
}
function InterviewWorkspace({ state, patch, toast, go, jobId }: Props) {
  const initialJob = state.jobs.find((j) => j.id === jobId)
  const draftKey = 'moa.voice-interview.v1.' + (jobId || 'general')
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) || 'null')
      if (saved && Array.isArray(saved.docs) && kinds.includes(saved.kind)) return { ...blank, ...saved }
    } catch {
      /* Private draft storage may be unavailable. */
    }
    return {
      ...blank,
      provider:
        { claude: 'Claude', anthropic: 'Claude', xai: 'Grok', gemini: 'Gemini' }[
          state.settings.aiProvider as string
        ] || 'ChatGPT',
      job: initialJob?.id || '',
      company: initialJob?.company || '',
    }
  })
  const [pane, setPane] = useState<Pane>('voice')
  const [step, setStep] = useState<Step>('materials')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [feedback, setFeedback] = useState('')
  const [actions, setActions] = useState('')
  const [selected, setSelected] = useState('')
  const [recordFilter, setRecordFilter] = useState(initialJob?.company || '')
  const fileRef = useRef<HTMLInputElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const jobs = useMemo(() => new Map(state.jobs.map((j) => [j.id, j])), [state.jobs])
  const job = jobs.get(draft.job)
  const company = job?.company || draft.company
  const records = state.interviews || []
  const companies = useMemo(() => {
    const names = [
      ...state.jobs.filter((j) => !j.archived).map((j) => j.company),
      ...(state.documentFolders || []).map((f) => f.name),
      ...state.docs.filter((d) => !d.trashedAt).map((d) => d.company || ''),
      ...records.map((r) => r.company || ''),
    ].filter(Boolean)
    return [...new Map(names.map((n) => [companyKey(n), n])).values()].sort((a, b) =>
      a.localeCompare(b, 'ko'),
    )
  }, [state.jobs, state.documentFolders, state.docs, records])
  const availableDocs = state.docs.filter((d) => {
    if (d.trashedAt) return false
    const owner = jobs.get(d.jobId || '')?.company || d.company
    return !owner || (!!company && companyKey(owner) === companyKey(company))
  })
  const picked = availableDocs.filter((d) => draft.docs.includes(d.id))
  const goal = profileForCoach(state)
  const context = useMemo(
    () =>
      redactForInterview(
        [
          company && '[회사]\n' + company,
          draft.useProfile && goal && '[내 지원 기준]\n' + goal,
          job && '[공고] ' + job.role + '\n' + (job.notes || '').slice(0, 5500),
          ...picked.map(
            (d) => '[' + d.kind + '] ' + d.title + '\n' + (d.versions.at(-1)?.text || '').slice(0, 7000),
          ),
          draft.extra.trim() && '[추가 자료]\n' + draft.extra.trim().slice(0, 7500),
        ]
          .filter(Boolean)
          .join('\n\n'),
      ).slice(0, 30000),
    [company, job, picked, draft.extra, draft.useProfile, goal],
  )
  const prepared = useMemo(() => buildVoiceBundle(draft.kind, context, job), [draft.kind, context, job])
  const docTitle = (company ? company + ' ' : '') + draft.kind + ' 면접'
  const revision = useRef(0)
  const switchPane = (next: Pane) => {
    revision.current++
    setPane(next)
    setError('')
    setBusy(false)
  }
  function update(part: Partial<Draft>) {
    if (Object.hasOwn(part, 'text')) {
      revision.current++
      setParsed(null)
    }
    setDraft((old) => ({ ...old, ...part }))
  }
  useEffect(() => {
    try {
      localStorage.setItem(draftKey, JSON.stringify(draft))
    } catch {
      /* The Mac library still stores saved interviews. */
    }
  }, [draft, draftKey])
  useEffect(
    () => () => {
      revision.current++
    },
    [],
  )
  const stepTo = (value: Step) => {
    setError('')
    setStep(value)
    areaRef.current?.scrollIntoView({ block: 'nearest' })
  }
  async function run(action: () => Promise<void>) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await action()
    } catch (e) {
      setError(err(e))
    } finally {
      setBusy(false)
    }
  }
  function changeCompany(name: string) {
    update({ company: name, job: '', docs: [], extra: '' })
  }
  function bundleReady() {
    if (draft.kind === '과제' && !draft.extra.trim() && !picked.length) {
      setError('과제 면접에서 검토할 코드나 설계 설명을 추가해 주세요.')
      return
    }
    stepTo('bundle')
  }
  function selectRecord(id: string) {
    setSelected(id)
    setPane('records')
    setError('')
  }
  const contextPicker = (
    <div className="iv-two">
      <label className="iv-field">
        회사 폴더
        <Select value={company} onChange={(e) => changeCompany(e.target.value)}>
          <option value="">공통 자료</option>
          {companies.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </Select>
      </label>
      <label className="iv-field">
        지원 공고
        <Select value={draft.job} onChange={(e) => update({ job: e.target.value, docs: [], extra: '' })}>
          <option value="">공고 연결 안 함</option>
          {state.jobs
            .filter((j) => !j.archived && !!company && companyKey(j.company) === companyKey(company))
            .map((j) => (
              <option value={j.id} key={j.id}>
                {j.role}
              </option>
            ))}
        </Select>
      </label>
    </div>
  )
  const kindPicker = (
    <label className="iv-field">
      면접 유형
      <Select value={draft.kind} onChange={(e) => update({ kind: e.target.value as Kind })}>
        {kinds.map((k) => (
          <option key={k}>{k}</option>
        ))}
      </Select>
    </label>
  )
  function materialUI() {
    return (
      <>
        <h2>면접에 가져갈 자료</h2>
        {contextPicker}
        <div className="iv-field">
          <span>면접 유형</span>
          <div className="iv-kinds">
            {kinds.map((k) => (
              <button key={k} aria-pressed={k === draft.kind} onClick={() => update({ kind: k })}>
                {k}
              </button>
            ))}
          </div>
        </div>
        <div className="iv-field">
          <label htmlFor="iv-doc">참고 문서</label>
          <Select
            id="iv-doc"
            value=""
            disabled={picked.length >= 3}
            onChange={(e) => {
              if (e.target.value) update({ docs: [...draft.docs, e.target.value] })
            }}
          >
            <option value="">
              {picked.length === 3 ? '문서 3개 선택됨' : '공통 자료와 회사 폴더에서 선택'}
            </option>
            {availableDocs
              .filter((d) => !picked.includes(d))
              .map((d) => (
                <option key={d.id} value={d.id} disabled={!d.versions.at(-1)?.text?.trim()}>
                  {d.title} / {d.kind}
                  {d.versions.at(-1)?.text?.trim() ? '' : ' (텍스트 없음)'}
                </option>
              ))}
          </Select>
          {picked.length > 0 && (
            <div className="iv-tags">
              {picked.map((d) => (
                <button
                  key={d.id}
                  onClick={() => update({ docs: draft.docs.filter((id) => id !== d.id) })}
                  aria-label={d.title + ' 선택 해제'}
                >
                  <Paperclip size={13} />
                  {d.title} ×
                </button>
              ))}
            </div>
          )}
        </div>
        {!!goal && (
          <label className="iv-profile-check">
            <input
              type="checkbox"
              checked={draft.useProfile}
              onChange={(e) => update({ useProfile: e.target.checked })}
            />
            내 지원 기준 포함 <small>목표, 강점, 선호와 이전 지원에서 배운 점</small>
          </label>
        )}
        <label className="iv-field">
          {draft.kind === '과제' ? '과제 코드나 설계 설명' : '추가 자료'}
          <textarea
            rows={4}
            value={draft.extra}
            maxLength={7500}
            placeholder="질문을 받고 싶은 경험이나 코드 일부를 붙여 넣으세요."
            onChange={(e) => update({ extra: e.target.value })}
          />
        </label>
        <div className="iv-end">
          <button className="btn primary" onClick={bundleReady}>
            질문지 만들기 <ArrowRight size={15} />
          </button>
        </div>
      </>
    )
  }
  function bundleUI() {
    return (
      <>
        <h2>{docTitle} 질문지</h2>
        <p className="iv-caption">
          기본 질문 {draft.kind === '종합' ? 10 : 6}개
          {['종합', '이력서', '과제'].includes(draft.kind) ? '와 회고 질문 3개' : ''}에 꼬리 질문을
          붙였습니다.
        </p>
        <div className="iv-transfer">
          <button
            className="btn primary"
            onClick={() =>
              run(async () => {
                await window.moa.call('copyInterviewBundle', { text: prepared })
                toast('면접 질문지를 복사했어요.')
              })
            }
          >
            <ClipboardCopy size={15} />
            질문지 복사
          </button>
          <button
            className="btn"
            onClick={() =>
              run(async () => {
                if (await window.moa.doc('markdown', { title: docTitle + ' 질문지', text: prepared }))
                  toast('질문지를 저장했어요.')
              })
            }
          >
            <Download size={15} />
            Markdown 저장
          </button>
        </div>
        <details className="iv-disclose">
          <summary>외부 AI에 전달할 내용 확인</summary>
          <Markdown text={prepared} />
        </details>
        <p className="iv-caption">
          문서당 처음 7,000자까지 담고 이메일, 전화번호, 주소 표현을 가립니다. 전달 전에 본문을 확인하세요.
        </p>
        <div className="iv-block">
          <h3>ChatGPT나 Claude에서 진행하기</h3>
          <ol>
            <li>새 대화에 질문지를 붙여 넣거나 저장한 파일을 첨부하세요.</li>
            <li>
              음성 모드에서 “모의 면접 시작”이라고 말하세요. 평가를 받으려면 “면접 끝”이라고 말하세요.
            </li>
            <li>“기록 정리해 줘”라고 한 뒤 받은 답을 복사해 모아로 돌아오세요.</li>
          </ol>
        </div>
        <div className="iv-navigation">
          <button className="btn" onClick={() => stepTo('materials')}>
            <ArrowLeft size={15} />
            자료 수정
          </button>
          <button className="btn primary" onClick={() => stepTo('import')}>
            결과 가져오기 <ArrowRight size={15} />
          </button>
        </div>
      </>
    )
  }
  async function importFile(file?: File) {
    if (!file) return
    if (!/\.(?:md|markdown|txt)$/i.test(file.name) || file.size > 600000)
      throw Error('600KB 이내의 Markdown 또는 텍스트 파일을 선택해 주세요.')
    const source = await file.text()
    if (!source.trim() || source.length > 150000 || source.includes('\0'))
      throw Error('150,000자 이내의 텍스트 기록을 열어 주세요.')
    update({ text: source })
  }
  async function review() {
    const token = revision.current
    const result: Parsed = await window.moa.call('previewInterview', { text: draft.text })
    if (revision.current !== token) return
    setParsed(result)
    setFeedback(result.feedback)
    setActions(result.nextSteps.join('\n'))
    stepTo('review')
  }
  function importUI() {
    return (
      <>
        <h2>외부 면접 결과 가져오기</h2>
        <p className="iv-caption">
          정리된 질문, 답변, 피드백을 붙여 넣거나 파일을 선택하세요. 저장할 때 원문도 함께 보관합니다.
        </p>
        {contextPicker}
        <div className="iv-two">
          {kindPicker}
          <label className="iv-field">
            면접을 진행한 곳
            <Select value={draft.provider} onChange={(e) => update({ provider: e.target.value })}>
              <option>ChatGPT</option>
              <option>Claude</option>
              <option>Grok</option>
              <option>Gemini</option>
              <option>기타</option>
            </Select>
          </label>
        </div>
        <label className="iv-field">
          결과 원문
          <textarea
            aria-label="결과 원문"
            rows={9}
            value={draft.text}
            maxLength={150000}
            placeholder={'질문 1. 어떤 결정을 했나요?\n답변: …\n피드백: …\n\n## 다음 준비 사항\n- …'}
            onChange={(e) => update({ text: e.target.value })}
          />
        </label>
        <div className="iv-navigation">
          <button className="btn" onClick={() => fileRef.current?.click()}>
            <Upload size={15} />
            파일 가져오기
          </button>
          <input
            hidden
            type="file"
            ref={fileRef}
            accept=".md,.markdown,.txt"
            aria-label="면접 결과 파일"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              run(() => importFile(file))
            }}
          />
          <button className="btn primary" disabled={busy || !draft.text.trim()} onClick={() => run(review)}>
            기록 검토 <ArrowRight size={15} />
          </button>
        </div>
      </>
    )
  }
  async function save() {
    const result = await window.moa.call('recordInterview', {
      text: draft.text,
      company,
      jobId: job?.id,
      kind: draft.kind,
      provider: draft.provider,
      title: draft.title.trim() || docTitle,
      feedback,
      nextSteps: actions,
    })
    setRecordFilter(company)
    selectRecord(result.id)
    update({ text: '', title: '' })
    setParsed(null)
    setStep('materials')
    toast(result.duplicate ? '이미 저장한 기록을 열었어요.' : '면접 기록과 다음 준비 사항을 저장했어요.')
  }
  function reviewUI() {
    if (!parsed) return importUI()
    return (
      <>
        <h2>기록 검토</h2>
        <p className="iv-caption">{badge(company)} 폴더에 저장합니다.</p>
        <label className="iv-field">
          기록 제목
          <input
            value={draft.title}
            maxLength={256}
            placeholder={docTitle}
            onChange={(e) => update({ title: e.target.value })}
          />
        </label>
        {!!parsed.questions.length && (
          <>
            <h3>질문과 답변 {parsed.questions.length}개</h3>
            <QuestionList value={parsed} />
          </>
        )}
        <details className="iv-disclose" open={!parsed.questions.length}>
          <summary>가져온 원문</summary>
          <Markdown text={draft.text} />
        </details>
        <label className="iv-field">
          종합 피드백
          <textarea
            aria-label="종합 피드백"
            rows={3}
            maxLength={30000}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="면접에서 받은 피드백을 보완할 수 있어요."
          />
        </label>
        <label className="iv-field">
          다음 준비 사항
          <textarea
            aria-label="다음 준비 사항"
            rows={3}
            maxLength={20000}
            value={actions}
            onChange={(e) => setActions(e.target.value)}
            placeholder="준비할 일을 한 줄에 하나씩 입력하세요."
          />
        </label>
        <div className="iv-navigation">
          <button className="btn" onClick={() => stepTo('import')}>
            <ArrowLeft size={15} />
            원문 수정
          </button>
          <button disabled={busy} className="btn primary" onClick={() => run(save)}>
            <Check size={15} />
            면접 기록 저장
          </button>
        </div>
      </>
    )
  }
  function recordUI() {
    const getCompany = (r: InterviewRecord) => r.company || jobs.get(r.jobId || '')?.company || ''
    const visible = records.filter(
      (r) => !recordFilter || companyKey(getCompany(r)) === companyKey(recordFilter),
    )
    const current = visible.find((r) => r.id === selected) || visible[0]
    return (
      <div className="iv-history-layout">
        <aside className="iv-panel iv-list">
          <label className="iv-field">
            회사별 기록
            <Select
              value={recordFilter}
              onChange={(e) => {
                setRecordFilter(e.target.value)
                setSelected('')
              }}
            >
              <option value="">모든 회사</option>
              {companies.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </Select>
          </label>
          {visible.map((r) => (
            <button
              className="iv-history-button"
              key={r.id}
              aria-pressed={current?.id === r.id}
              onClick={() => setSelected(r.id)}
            >
              <strong>{r.title}</strong>
              <small>
                {when(r.createdAt)} / {r.provider}
              </small>
            </button>
          ))}
          {!visible.length && <p className="iv-caption">저장한 면접 기록이 없습니다.</p>}
        </aside>
        {current ? (
          <section className="iv-panel">
            <div className="iv-result-head">
              <div>
                <span className="iv-caption">
                  {badge(getCompany(current))} / {when(current.createdAt)}
                </span>
                <h2>{current.title}</h2>
              </div>
              {state.docs.some((d) => d.id === current.docId && !d.trashedAt) && (
                <button
                  className="btn"
                  onClick={() => go('docs', { focusId: current.docId, jobId: current.jobId })}
                >
                  <FolderOpen size={14} />
                  자료함에서 열기
                </button>
              )}
            </div>
            {current.nextSteps.length > 0 && (
              <section className="iv-section">
                <h3>다음 준비 사항</h3>
                <ul className="iv-next">
                  {current.nextSteps.map((task, i) => (
                    <li key={i}>
                      <span>{task}</span>
                      <button
                        className="icon-btn"
                        title="일정에 추가"
                        aria-label={task + ' 일정에 추가'}
                        onClick={() => go('planner', { title: task, jobId: current.jobId, date: iso() })}
                      >
                        <CalendarPlus size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {current.feedback && (
              <section className="iv-section">
                <h3>종합 피드백</h3>
                <Markdown text={current.feedback} />
              </section>
            )}
            {current.questions.length > 0 && (
              <section className="iv-section">
                <h3>질문과 답변 {current.questions.length}개</h3>
                <QuestionList value={current} />
              </section>
            )}
            <details className="iv-disclose" open={!current.questions.length && !current.feedback}>
              <summary>저장한 원문</summary>
              <Markdown text={current.raw} />
            </details>
          </section>
        ) : (
          <section className="iv-panel iv-empty">
            <FileText size={26} />
            <h2>면접을 마쳤나요?</h2>
            <p>외부 대화에서 받은 기록을 가져오면 이곳에서 답변과 피드백을 다시 읽을 수 있어요.</p>
            <button
              className="btn"
              onClick={() => {
                switchPane('voice')
                stepTo('import')
              }}
            >
              <Upload size={15} />
              결과 가져오기
            </button>
          </section>
        )}
      </div>
    )
  }
  return (
    <div className="iv-workspace coach">
      <div className="page-head">
        <h1>모의 면접</h1>
      </div>
      <div className="iv-tabs" aria-label="면접 도구">
        <button aria-pressed={pane === 'voice'} onClick={() => switchPane('voice')}>
          <Mic size={16} />
          음성 면접
        </button>
        <button aria-pressed={pane === 'records'} onClick={() => switchPane('records')}>
          <History size={16} />
          면접 기록{records.length > 0 && <span>{records.length}</span>}
        </button>
        <button aria-pressed={pane === 'practice'} onClick={() => switchPane('practice')}>
          앱에서 텍스트 연습
        </button>
      </div>
      {pane === 'practice' ? (
        <Coach
          embedded
          mode="interview"
          settings={state.settings}
          jobs={state.jobs}
          docs={state.docs}
          value={state.coach}
          onChange={(coach) => patch({ coach })}
          toast={toast}
          jobId={jobId}
          goal={goal}
        />
      ) : pane === 'records' ? (
        recordUI()
      ) : (
        <div className="iv-layout">
          <section className="iv-panel iv-main" ref={areaRef}>
            <nav aria-label="음성 면접 단계" className="iv-steps">
              {steps.map((item, i) => (
                <button
                  key={item.key}
                  aria-current={step === item.key ? 'step' : undefined}
                  disabled={busy || (item.key === 'review' && !parsed)}
                  onClick={() => (item.key === 'bundle' ? bundleReady() : stepTo(item.key))}
                >
                  <span>{i + 1}</span>
                  {item.title}
                </button>
              ))}
            </nav>
            {step === 'materials'
              ? materialUI()
              : step === 'bundle'
                ? bundleUI()
                : step === 'import'
                  ? importUI()
                  : reviewUI()}
            {error && (
              <p role="alert" className="iv-error">
                {error}
              </p>
            )}
          </section>
          <aside className="iv-side">
            <section className="iv-panel iv-guide">
              <Mic size={22} />
              <h3>음성 면접 지침</h3>
              <strong className="iv-included">모아에 내장 · 질문지에 자동 포함</strong>
              <details className="iv-rules">
                <summary>면접관에게 전달할 지침 보기</summary>
                <p>{interviewRules}</p>
              </details>
              <p>
                질문지를 ChatGPT나 Claude 대화로 옮겨 말로 연습하고, 면접이 끝나면 모아에 결과를 보관하세요.
              </p>
              <button
                className="iv-text-link"
                onClick={() =>
                  window.moa.call('open', { url: interviewReference }).catch((e) => setError(err(e)))
                }
              >
                참고한 면접 스킬 소개 ↗
              </button>
            </section>
            <section className="iv-panel">
              <h3>이미 받은 결과가 있나요?</h3>
              <button className="btn" onClick={() => stepTo('import')}>
                <Upload size={14} />
                기록 가져오기
              </button>
              <details className="iv-mcp">
                <summary>MCP로 기록 보내기</summary>
                <p>
                  설정에서 모아 MCP 연결 정보를 복사하세요. 사용할 AI 클라이언트에서 로컬 MCP를 지원하고
                  연결했다면, 결과를 정리한 뒤 “모아에 면접 기록을 저장해 줘”라고 요청할 수 있어요. 접수한
                  결과는 모아를 열면 반영됩니다.
                </p>
                <button className="iv-text-link" onClick={() => go('settings')}>
                  연결 설정 열기 ↗
                </button>
              </details>
            </section>
          </aside>
        </div>
      )}
    </div>
  )
}
