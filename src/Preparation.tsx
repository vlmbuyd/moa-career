import Select from './Select'
import AIProvider, { resolveProvider } from './AIProvider'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Sparkles, Save, ArrowUpRight } from 'lucide-react'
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

type Props = Pick<Tools, 'state' | 'patch' | 'go' | 'toast'> & { job: Job }
type Result = NonNullable<State['preparations']>[string]
export default function Preparation(props: Props) {
  return <PreparationForm key={props.job.id} {...props} />
}

function PreparationForm({ job, state, patch, go, toast }: Props) {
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
    () => relevantDocuments(state, job, question, kind, selected),
    [state.docs, state.profile, job, question, kind, selected],
  )
  const chosen = related.filter((row) => selected.includes(row.doc.id)).map((row) => row.doc.id)
  const other = state.docs.filter(
    (doc) => !doc.trashedAt && latestText(doc) && !related.some((row) => row.doc.id === doc.id),
  )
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
      <div className="between">
        <div>
          <h3>내 자료로 지원 준비</h3>
          <p className="muted">이력서와 이전 자소서에서 경험을 골라 이번 공고에 맞는 초안을 작성하세요.</p>
        </div>
        <button className="text-link" disabled={busy} onClick={() => go('profile')}>
          내 지원 기준 <ArrowUpRight size={14} />
        </button>
      </div>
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
        내 지원 기준, 공고와 선택한 문서 본문 일부를 모델 서비스에 전달합니다. 이메일과 전화번호 등 연락처
        표현은 가립니다.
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
    </section>
  )
}
