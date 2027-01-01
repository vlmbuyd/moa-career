import Select from './Select'
import AIProvider, { resolveProvider } from './AIProvider'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FileText,
  Sparkles,
  Save,
  ArrowUpRight,
  Copy,
  LockKeyhole,
  ChevronDown,
  ChevronRight,
  Paperclip,
  History,
  FolderOpen,
} from 'lucide-react'
import { applicationKinds, isOriginal, isLocked, copyVersion } from './document-workflow'
import type { Job, State } from './types'
import { type Tools, err } from './shared'
import {
  preparationDestination,
  existingPreparationDoc,
  latestText,
  relevantDocuments,
  preparationPrompt,
} from './knowledge'
import Markdown from './Markdown'
import './preparation.css'

type Props = Pick<Tools, 'state' | 'patch' | 'go' | 'toast'> & {
  job: Job
  onAddSubmissions?: () => void
  importing?: boolean
}
type Result = NonNullable<State['preparations']>[string]
export default function Preparation(props: Props) {
  return <PreparationForm key={props.job.id} {...props} />
}

function PreparationForm({ job, state, patch, go, toast, onAddSubmissions, importing }: Props) {
  const [panel, setPanel] = useState<'copy' | 'ai' | null>(null)
  const [sourceId, setSourceId] = useState('')
  const [versionId, setVersionId] = useState('')
  const originals = state.docs
    .filter((d) => isOriginal(d) && d.versions.length)
    .sort(
      (a, b) =>
        Number(b.kind === '이력서') - Number(a.kind === '이력서') || b.updatedAt.localeCompare(a.updatedAt),
    )
  const source = originals.find((d) => d.id === sourceId)
  const version = source?.versions.find((v) => v.id === versionId)
  const attached = state.docs.filter(
    (d) => !d.trashedAt && (d.jobId === job.id || (!d.jobId && d.draftOriginJobId === job.id)),
  )
  const documents = attached.filter((d) => applicationKinds.includes(d.kind))
  function chooseSource(id: string) {
    setSourceId(id)
    setVersionId(originals.find((d) => d.id === id)?.versions.at(-1)?.id || '')
  }
  function beginCopy(kind?: string) {
    if (!kind && panel === 'copy') {
      setPanel(null)
      return
    }
    chooseSource((originals.find((d) => d.kind === kind) || originals[0])?.id || '')
    setPanel('copy')
  }
  function createCopy() {
    const source = current.current.docs.find((d) => d.id === sourceId)
    const liveJob = current.current.jobs.find((j) => j.id === job.id)
    if (!liveJob || !source || !isOriginal(source) || !source.versions.some((v) => v.id === versionId)) {
      toast('공고나 원본이 바뀌었어요. 복사할 버전을 다시 선택해 주세요.')
      return
    }
    const copy = copyVersion(source, versionId, preparationDestination(liveJob))
    patch({ docs: [copy, ...current.current.docs] })
    toast('선택한 버전으로 회사별 사본을 만들었어요.')
    go('docs', { focusId: copy.id })
  }
  const previous = state.preparations?.[job.id]
  const [kind, setKind] = useState(previous?.kind || '자기소개서')
  const [question, setQuestion] = useState(previous?.question || '')
  const [selected, setSelected] = useState<string[]>(previous?.sources || [])
  const [result, setResult] = useState<Result | undefined>(previous)
  const [override, setOverride] = useState('')
  const provider = resolveProvider(override, state?.settings)
  const [operation, setOperation] = useState<'' | 'generate' | 'save'>('')
  const [error, setError] = useState('')
  const lock = useRef(false)
  const alive = useRef(true)
  const current = useRef(state)
  current.current = state
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const related = useMemo(
    () => (panel === 'ai' ? relevantDocuments(state, job, question, kind, selected) : []),
    [panel, state.docs, state.profile, job, question, kind, selected],
  )
  const chosen = related.filter((row) => selected.includes(row.doc.id)).map((row) => row.doc.id)
  const other =
    panel === 'ai'
      ? state.docs.filter(
          (doc) => !doc.trashedAt && latestText(doc) && !related.some((row) => row.doc.id === doc.id),
        )
      : []
  const busy = !!operation
  const existing = result
    ? existingPreparationDoc(state.docs, job.id, result.kind, result.answer)
    : undefined

  async function generate() {
    if (lock.current) return
    if (!question.trim()) return toast('자기소개서 문항이나 다듬고 싶은 내용을 적어 주세요.')
    if (!chosen.length) return toast('참고할 내 자료를 골라 주세요.')
    lock.current = true
    setOperation('generate')
    setError('')
    try {
      const prompt = preparationPrompt(current.current, job, question, kind, chosen)
      const answer = await window.moa.coach('ask', { provider, prompt })
      if (!alive.current) return
      const next = { question, kind, answer, sources: chosen, updatedAt: new Date().toISOString() }
      setResult(next)
      patch({ preparations: { ...current.current.preparations, [job.id]: next } })
    } catch (e) {
      if (alive.current) setError(err(e))
    } finally {
      lock.current = false
      if (alive.current) setOperation('')
    }
  }

  async function save() {
    if (lock.current || !result) return
    if (existing) {
      go('docs', { focusId: existing.id })
      return
    }
    lock.current = true
    setOperation('save')
    setError('')
    const id = crypto.randomUUID(),
      title = job.company + ' ' + result.kind + ' 초안'
    try {
      const version = await window.moa.doc('snapshot', { docId: id, title, text: result.answer })
      if (!alive.current) return
      const found = existingPreparationDoc(current.current.docs, job.id, result.kind, result.answer)
      if (found) {
        go('docs', { focusId: found.id })
        return
      }
      const at = new Date().toISOString()
      const doc = {
        id,
        title,
        kind: result.kind,
        ...preparationDestination(current.current.jobs.find((j) => j.id === job.id) || job),
        updatedAt: at,
        versions: [
          {
            ...version,
            id: version.id || crypto.randomUUID(),
            text: result.answer,
            createdAt: version.createdAt || at,
            label: '맞춤 지원 초안',
          },
        ],
      }
      patch({ docs: [doc, ...current.current.docs] })
      toast('회사 폴더에 초안을 저장했어요.')
      go('docs', { focusId: id })
    } catch (e) {
      if (alive.current) setError(err(e))
    } finally {
      lock.current = false
      if (alive.current) setOperation('')
    }
  }

  return (
    <section className="preparation">
      <div className="prep-doc-head">
        <div>
          <h3>지원 서류</h3>
          <p>
            {preparationDestination(job).jobId
              ? documents.length
                ? job.company +
                  '에 낼 서류를 열어 수정하세요. 지원한 뒤 위쪽의 ‘제출 완료로 표시’를 눌러 제출일을 기록하세요.'
                : '원본을 골라 ' + job.company + '용으로 수정하거나 아래에서 새로 작성하세요.'
              : '제출한 서류를 열어 당시 버전을 확인하거나 빠진 제출본을 추가하세요.'}
          </p>
        </div>
        <button
          className="btn primary"
          disabled={busy}
          aria-expanded={panel === 'copy'}
          onClick={() => beginCopy()}
        >
          <Copy size={15} />
          원본에서 사본 만들기
        </button>
      </div>
      {panel === 'copy' && (
        <section className="prep-copy-panel" aria-label="복사할 원본 선택">
          <h4>복사할 원본과 버전</h4>
          {originals.length ? (
            <>
              <div className="prep-copy-fields">
                <label className="field">
                  원본 문서
                  <Select value={sourceId} onChange={(e) => chooseSource(e.target.value)}>
                    <option value="" disabled>
                      원본 선택
                    </option>
                    {originals.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}, {d.kind}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="field">
                  복사할 버전
                  <Select value={versionId} onChange={(e) => setVersionId(e.target.value)}>
                    {[...(source?.versions || [])].reverse().map((v, i) => (
                      <option key={v.id} value={v.id}>
                        v{source!.versions.length - i}, {v.label || '저장본'}
                        {i === 0 ? ' (최신)' : ''}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              <p>
                {preparationDestination(job).jobId
                  ? '사본을 열면 선택한 원본 버전과 비교하고 제출본을 잠글 수 있어요.'
                  : '이 공고는 작성을 마쳤어요. 새 사본은 회사 폴더에 보관하고 여기서 다시 열 수 있어요.'}
              </p>
              <div className="actions">
                <button className="btn" onClick={() => setPanel(null)}>
                  취소
                </button>
                <button className="btn primary" disabled={!version} onClick={createCopy}>
                  사본 만들고 열기 <ArrowUpRight size={14} />
                </button>
              </div>
            </>
          ) : (
            <>
              <p>공통 자료에 이력서, 포트폴리오 또는 자기소개서 원본을 먼저 보관해 주세요.</p>
              <button className="btn" onClick={() => go('resumes')}>
                이력서 원본 보관하기 <ArrowUpRight size={14} />
              </button>
            </>
          )}
        </section>
      )}
      <div className="prep-library">
        {applicationKinds.map((kind) => {
          const rows = documents.filter((d) => d.kind === kind)
          return (
            <section key={kind}>
              <h4>{kind}</h4>
              {rows.length ? (
                <div>
                  {rows.map((d) => {
                    const locked = isLocked(d, state.jobs)
                    const original = state.docs.find((x) => x.id === d.sourceId)
                    const sourceNumber =
                      original?.versions.findIndex((v) => v.id === d.sourceVersionId) ?? -1
                    return (
                      <button
                        key={d.id}
                        className="prep-open-doc"
                        onClick={() => go('docs', { focusId: d.id })}
                      >
                        {locked ? <LockKeyhole size={16} /> : <FileText size={16} />}
                        <span>
                          <b>{d.title}</b>
                          <small>
                            {[
                              locked ? '잠긴 제출본' : d.sourceId ? '회사별 사본' : '지원 문서',
                              sourceNumber >= 0 && original
                                ? original.title + ' v' + (sourceNumber + 1) + '에서 복사'
                                : '',
                              d.updatedAt
                                ? new Date(d.updatedAt).toLocaleDateString('ko-KR', {
                                    month: 'long',
                                    day: 'numeric',
                                  }) + ' 수정'
                                : '',
                            ]
                              .filter(Boolean)
                              .join(', ')}
                          </small>
                        </span>
                        <em>
                          <History size={13} />v{d.versions.length}
                        </em>
                        <ChevronRight size={15} />
                      </button>
                    )
                  })}
                </div>
              ) : preparationDestination(job).jobId ? (
                <div className="prep-create">
                  {originals.some((d) => d.kind === kind) && (
                    <button className="text-link" disabled={busy} onClick={() => beginCopy(kind)}>
                      원본 선택
                    </button>
                  )}
                  <button
                    className="text-link"
                    disabled={busy}
                    onClick={() => go('docs', { jobId: job.id, kind, filter: 'compose' })}
                  >
                    새로 작성
                  </button>
                  <button
                    className="text-link"
                    disabled={busy}
                    onClick={() => {
                      setKind(kind)
                      setPanel('ai')
                      requestAnimationFrame(() =>
                        document.querySelector<HTMLTextAreaElement>('.prep-ai-form textarea')?.focus(),
                      )
                    }}
                  >
                    AI 초안
                  </button>
                </div>
              ) : (
                <small>연결한 서류 없음</small>
              )}
            </section>
          )
        })}
      </div>
      <div className="prep-doc-actions">
        <button className="text-link" onClick={() => go('docs', { jobId: job.id, filter: 'folder' })}>
          <FolderOpen size={15} />
          회사 폴더 열기
        </button>
        {onAddSubmissions && (
          <button className="text-link" disabled={importing} onClick={onAddSubmissions}>
            <Paperclip size={14} />
            {importing ? '보관 중…' : '제출본 추가'}
          </button>
        )}
      </div>
      <div className="prep-ai">
        <button
          className="prep-ai-toggle"
          aria-expanded={panel === 'ai'}
          disabled={busy}
          onClick={() => setPanel(panel === 'ai' ? null : 'ai')}
        >
          <Sparkles size={16} />
          <b>{previous?.answer ? 'AI 초안 이어보기' : 'AI로 초안 작성'}</b>
          <ChevronDown size={15} />
        </button>
        {panel === 'ai' && (
          <div className="prep-ai-form">
            <div className="prep-form">
              <label className="field">
                준비할 문서
                <Select disabled={busy} value={kind} onChange={(e) => setKind(e.target.value)}>
                  {['자기소개서', '이력서', '포트폴리오', '지원 전략'].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </Select>
              </label>
              <label className="field stretch">
                자기소개서 문항 또는 요청
                <textarea
                  disabled={busy}
                  aria-label="자기소개서 문항 또는 요청"
                  rows={3}
                  maxLength={5000}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="예: 사용자 문제를 발견하고 개선했던 경험을 1,000자 이내로 작성해 주세요."
                />
              </label>
            </div>
            <h4>참고할 내 자료{chosen.length > 0 ? ' (' + chosen.length + '개 선택)' : ''}</h4>
            <p className="prep-meta">
              공고와 문항에 나온 표현으로 관련 문서를 찾습니다. 선택한 문서는 최신 버전을 사용합니다.
            </p>
            {!related.length && (
              <div className="prep-empty">
                자료함에 이력서나 이전 자기소개서를 추가하면 여기서 참고할 수 있어요.
              </div>
            )}
            <div className="prep-docs">
              {related.map(({ doc, matches }) => (
                <label key={doc.id}>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={selected.includes(doc.id)}
                    onChange={(e) =>
                      setSelected((v) =>
                        e.target.checked ? [...new Set([...v, doc.id])] : v.filter((x) => x !== doc.id),
                      )
                    }
                  />
                  <FileText size={16} />
                  <span>
                    <b>{doc.title}</b>
                    <small>
                      {doc.kind} / v{doc.versions.length}
                      {doc.locked ? ' / 잠금' : ''}
                      {matches.length ? ' / ' + matches.slice(0, 3).join(', ') : ''}
                    </small>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    className="icon-btn"
                    title="자료 열기"
                    onClick={(e) => {
                      e.preventDefault()
                      go('docs', { focusId: doc.id })
                    }}
                  >
                    <ArrowUpRight size={14} />
                  </button>
                </label>
              ))}
            </div>
            {!!other.length && (
              <label className="field">
                다른 자료 추가
                <Select
                  disabled={busy}
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setSelected((v) => [...new Set([...v, e.target.value])])
                  }}
                >
                  <option value="">문서 선택</option>
                  {other.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title} / {d.kind}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            <div className="actions">
              <AIProvider
                label="지원 준비 모델"
                settings={state?.settings}
                override={override}
                set={setOverride}
                disabled={!!busy}
              />
              <button className="btn primary" disabled={busy} onClick={generate}>
                <Sparkles size={15} />
                {operation === 'generate' ? '선택한 자료로 작성 중…' : '맞춤 초안 만들기'}
              </button>
            </div>
            <p className="prep-meta">
              내 지원 기준, 공고와 선택한 문서 본문 일부를 모델 서비스에 전달합니다. 이메일과 전화번호 등
              연락처 표현은 가립니다.
            </p>
            {error && (
              <p className="prep-error" role="alert">
                {error}
              </p>
            )}
            {result?.answer && (
              <div className="prep-answer">
                <div className="between">
                  <h3>
                    {job.company} {result.kind} 초안
                  </h3>
                  <button className="btn" disabled={busy} onClick={save}>
                    <Save size={14} />
                    {existing ? '저장한 초안 열기' : operation === 'save' ? '저장 중…' : '회사 폴더에 저장'}
                  </button>
                </div>
                <p className="prep-meta">{result.question}</p>
                <Markdown text={result.answer} />
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
