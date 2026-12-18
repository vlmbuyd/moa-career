import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowLeft,
  Check,
  CopyPlus,
  Download,
  Eye,
  GitCompare,
  KeyRound,
  PencilLine,
  RotateCcw,
  Send,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react'
import type { Doc, Job, ResumeChat, ResumeChatMessage, ResumeEdit, Settings, Version } from './types'
import Markdown from './Markdown'
import Select from './Select'
import { Changes } from './Documents'
import { confirmDialog, promptDialog } from './Dialogs'
import { isLocked } from './document-workflow'
import { applyEdit, canApply, parseReply, wordDiff, writeResumeFile } from './resume-edits'
import './resume-studio.css'

export type StudioProvider = 'anthropic' | 'claude' | 'codex'
export const studioProviders: Record<StudioProvider, string> = {
  anthropic: 'Claude API (내 API 키)',
  claude: 'Claude Code',
  codex: 'ChatGPT (Codex)',
}
type KeyStatus = { anthropic: { saved: boolean; hint: string }; secure: boolean }
type Props = {
  doc: Doc
  docs: Doc[]
  jobs: Job[]
  settings: Settings
  chat?: ResumeChat
  onChat: (chat: ResumeChat | null) => void
  onDocs: (docs: Doc[]) => void
  back: () => void
  copy: (doc: Doc) => void
  openSettings: () => void
  toast: (message: string) => void
}

const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()
const message = (e: unknown) =>
  String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )
const prompts = [
  '연결한 공고 기준으로 이 이력서에서 강조할 경험과 빠진 요구사항을 정리해 줘',
  '성과 문장을 문제, 행동, 결과가 보이도록 다듬어 줘. 수치는 지어내지 마',
  '읽기 어렵거나 추상적인 문장을 찾아서 바로 이해되게 고쳐 줘',
  '이 이력서를 처음 읽는 채용 담당자 입장에서 아쉬운 점을 알려 줘',
]

function startChat(doc: Doc, provider?: StudioProvider): ResumeChat {
  const latest = doc.versions.at(-1)
  return {
    baseVersionId: latest?.id || '',
    draft: latest?.text || '',
    messages: [],
    provider,
    jobId: doc.jobId || doc.draftOriginJobId,
    updatedAt: now(),
  }
}

function Proposal({
  edit,
  draft,
  apply,
  skip,
}: {
  edit: ResumeEdit
  draft: string
  apply: () => void
  skip: () => void
}) {
  const pieces = useMemo(() => wordDiff(edit.all ? draft : edit.find, edit.replace), [edit, draft])
  const ready = !edit.status && canApply(draft, edit)
  return (
    <div className="rs-edit" data-status={edit.status || (ready ? 'open' : 'stale')}>
      {edit.reason && <p className="rs-edit-reason">{edit.reason}</p>}
      <div className="rs-diff">
        {pieces
          .slice(0, 400)
          .map((p, i) =>
            p.op === '=' ? (
              <span key={i}>{p.text}</span>
            ) : p.op === '-' ? (
              <del key={i}>{p.text}</del>
            ) : (
              <ins key={i}>{p.text}</ins>
            ),
          )}
      </div>
      <div className="rs-edit-foot">
        {edit.status === 'applied' ? (
          <span className="rs-chip ok">
            <Check size={13} />
            적용함
          </span>
        ) : edit.status === 'skipped' ? (
          <span className="rs-chip">건너뜀</span>
        ) : ready ? (
          <>
            <button className="btn" onClick={skip}>
              건너뛰기
            </button>
            <button className="btn primary" onClick={apply}>
              <Check size={14} />
              적용
            </button>
          </>
        ) : (
          <span className="rs-chip warn">초안이 바뀌어 이 위치를 찾지 못했어요</span>
        )}
      </div>
    </div>
  )
}

export default function ResumeStudio(props: Props) {
  const { doc, jobs, settings, onChat, toast } = props
  const locked = isLocked(doc, jobs)
  const latest = doc.versions.at(-1)
  const [keys, setKeys] = useState<KeyStatus>()
  const fallback: StudioProvider = settings.aiProvider === 'claude' ? 'claude' : 'codex'
  const chat = props.chat || startChat(doc)
  const provider: StudioProvider = chat.provider || (keys?.anthropic.saved ? 'anthropic' : fallback)
  const base: Version | undefined = doc.versions.find((v) => v.id === chat.baseVersionId) || latest
  const baseIndex = base ? doc.versions.indexOf(base) + 1 : 0
  const dirty = chat.draft !== (base?.text || '')
  const behind = !!latest && base?.id !== latest.id
  const job = jobs.find((j) => j.id === chat.jobId)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'preview' | 'edit' | 'compare'>('preview')
  const [undo, setUndo] = useState<string[]>([])
  const live = useRef(chat)
  live.current = chat
  const docsRef = useRef(props.docs)
  docsRef.current = props.docs
  const end = useRef<HTMLDivElement>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    window.moa
      .coach('key-status')
      .then((s: KeyStatus) => alive.current && setKeys(s))
      .catch(() => {})
    return () => {
      alive.current = false
    }
  }, [])
  // A newer saved version replaces an untouched draft without asking.
  useEffect(() => {
    if (props.chat && behind && !dirty && latest)
      onChat({ ...props.chat, baseVersionId: latest.id, draft: latest.text, updatedAt: now() })
  }, [latest?.id])
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [chat.messages.length, busy])

  const update = (patch: Partial<ResumeChat>) =>
    onChat({
      ...live.current,
      ...patch,
      updatedAt: now(),
      messages: (patch.messages || live.current.messages).slice(-80),
    })
  const setDraft = (draft: string, remember = true) => {
    if (remember) setUndo((u) => [...u.slice(-30), live.current.draft])
    update({ draft })
  }
  const mark = (messageId: string, editIds: string[], status: ResumeEdit['status']) =>
    live.current.messages.map((m) =>
      m.id !== messageId
        ? m
        : { ...m, edits: m.edits?.map((e) => (editIds.includes(e.id) ? { ...e, status } : e)) },
    )
  const apply = (m: ResumeChatMessage, ids: string[]) => {
    let next = live.current.draft
    const done: string[] = []
    for (const e of m.edits || [])
      if (ids.includes(e.id) && !e.status && canApply(next, e)) {
        next = applyEdit(next, e)
        done.push(e.id)
      }
    if (!done.length) return toast('적용할 수 있는 수정안이 없어요.')
    setUndo((u) => [...u.slice(-30), live.current.draft])
    onChat({ ...live.current, draft: next, messages: mark(m.id, done, 'applied'), updatedAt: now() })
    if (done.length < ids.length) toast('위치를 찾지 못한 수정안은 그대로 두었어요.')
  }

  async function send(text = input) {
    const ask = text.trim()
    if (!ask || busy || locked) return
    if (provider === 'anthropic' && keys && !keys.anthropic.saved)
      return setError('설정에서 Anthropic API 키를 저장하거나 다른 연결을 선택해 주세요.')
    const user: ResumeChatMessage = { id: uid(), role: 'user', text: ask, at: now() }
    const history = [...live.current.messages.filter((m) => !m.error), user]
    update({ messages: [...live.current.messages, user], provider })
    setInput('')
    setError('')
    setBusy(true)
    try {
      const reply = await window.moa.coach('resume-chat', {
        provider,
        document: { title: doc.title, text: live.current.draft },
        job: job
          ? { company: job.company, role: job.role, posting: (job.notes || '').slice(0, 14000) }
          : undefined,
        messages: history.map((m) => ({
          role: m.role,
          text:
            m.role === 'assistant' && m.edits?.length
              ? m.text +
                '\n\n(수정안 ' +
                m.edits.length +
                '건 제안, ' +
                m.edits.filter((e) => e.status === 'applied').length +
                '건 적용됨)'
              : m.text,
        })),
      })
      const parsed = parseReply(reply.text)
      const answer: ResumeChatMessage = {
        id: uid(),
        role: 'assistant',
        text:
          (parsed.text || (parsed.edits.length ? '수정안을 정리했어요.' : '')) +
          (parsed.invalid ? '\n\n수정안 형식을 읽지 못했어요. 다시 요청해 주세요.' : '') +
          (reply.cut ? '\n\n답이 길어 중간에 끊겼어요. 범위를 좁혀 다시 요청해 주세요.' : ''),
        at: now(),
        edits: parsed.edits,
        model: reply.model || undefined,
      }
      update({ messages: [...live.current.messages, answer] })
    } catch (e) {
      if (!alive.current) return
      setError(message(e))
      update({
        messages: [
          ...live.current.messages,
          { id: uid(), role: 'assistant', text: message(e), at: now(), error: true },
        ],
      })
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  async function save() {
    if (locked || !dirty) return
    if (!chat.draft.trim()) return toast('본문이 비어 있어요.')
    const current = docsRef.current.find((d) => d.id === doc.id)
    if (!current || current.trashedAt) return toast('이력서가 삭제되었어요.')
    if (
      current.versions.at(-1)?.id !== chat.baseVersionId &&
      !(await confirmDialog(
        'v' +
          baseIndex +
          '에서 시작한 초안이에요. 그 사이 저장된 v' +
          current.versions.length +
          ' 위에 새 버전으로 저장할까요?',
        { title: '새 버전 저장', confirmLabel: '새 버전으로 저장' },
      ))
    )
      return
    const note = await promptDialog('이번 버전에서 바꾼 점을 짧게 남겨 두세요.', {
      title: '새 버전으로 저장',
      label: '버전 메모',
      initialValue: 'AI와 수정',
      maxLength: 80,
      confirmLabel: '저장',
    })
    if (note === null) return
    try {
      const { file } = await window.moa.doc('snapshot', { title: current.title, text: chat.draft })
      const at = now()
      const version: Version = {
        id: uid(),
        text: chat.draft,
        file,
        createdAt: at,
        label: note.trim() || 'AI와 수정',
      }
      const fresh = docsRef.current.find((d) => d.id === doc.id) || current
      const updated: Doc = { ...fresh, versions: [...fresh.versions, version], updatedAt: at }
      props.onDocs([updated, ...docsRef.current.filter((d) => d.id !== doc.id)])
      onChat({ ...live.current, baseVersionId: version.id, draft: version.text, updatedAt: at })
      setUndo([])
      toast('새 버전을 저장했어요. (v' + updated.versions.length + ')')
    } catch (e) {
      toast('저장하지 못했어요. ' + message(e))
    }
  }

  async function exportFile() {
    try {
      await window.moa.doc('markdown', {
        title: doc.title,
        text: writeResumeFile(
          {
            title: doc.title,
            company: job?.company || doc.company,
            role: job?.role,
            docId: doc.id,
            versionId: base?.id,
          },
          chat.draft,
        ),
      })
    } catch (e) {
      toast(message(e))
    }
  }

  const pending = (m: ResumeChatMessage) =>
    (m.edits || []).filter((e) => !e.status && canApply(chat.draft, e))
  return (
    <div className="mdoc resume-studio">
      <header className="rs-head">
        <button className="icon-btn" aria-label="이력서 목록으로" onClick={props.back}>
          <ArrowLeft size={18} />
        </button>
        <div className="rs-title">
          <h1>{doc.title}</h1>
          <p>
            {locked ? '제출본이라 읽기만 할 수 있어요' : 'v' + baseIndex + '에서 시작한 작업 초안'}
            {dirty && !locked && <span className="rs-chip accent">저장 안 한 변경</span>}
          </p>
        </div>
        <div className="actions">
          <Select
            aria-label="AI 연결"
            value={provider}
            disabled={busy || locked}
            onChange={(e) => update({ provider: e.target.value as StudioProvider })}
          >
            {(Object.keys(studioProviders) as StudioProvider[]).map((id) => (
              <option key={id} value={id}>
                {studioProviders[id]}
              </option>
            ))}
          </Select>
          <button
            className="btn"
            onClick={exportFile}
            title="다른 AI에서 이어 쓰도록 마크다운으로 내보내기"
          >
            <Download size={15} />
            내보내기
          </button>
          <button className="btn primary" disabled={locked || !dirty || busy} onClick={save}>
            새 버전으로 저장
          </button>
        </div>
      </header>
      {locked && (
        <div className="rs-banner">
          제출한 이력서는 바꾸지 않아요. 회사용 사본을 만들면 그 사본을 AI와 고칠 수 있어요.
          <button className="btn" onClick={() => props.copy(doc)}>
            <CopyPlus size={15} />
            사본 만들기
          </button>
        </div>
      )}
      {behind && dirty && latest && (
        <div className="rs-banner">
          다른 곳에서 v{doc.versions.length}을 저장했어요. 지금 초안은 v{baseIndex}에서 시작했어요.
          <button
            className="btn"
            onClick={async () => {
              if (
                await confirmDialog(
                  '작업 초안을 버리고 최신 v' + doc.versions.length + '로 다시 시작할까요?',
                  {
                    title: '최신 버전으로 다시 시작',
                    confirmLabel: '다시 시작',
                    danger: true,
                  },
                )
              )
                update({ baseVersionId: latest.id, draft: latest.text })
            }}
          >
            <RotateCcw size={15} />
            최신 버전으로 다시 시작
          </button>
        </div>
      )}
      <div className="rs-body">
        <section className="rs-chat" aria-label="AI와 대화">
          <div className="rs-context">
            <label>
              참고할 공고
              <Select
                aria-label="참고할 공고"
                value={chat.jobId || ''}
                disabled={busy}
                onChange={(e) => update({ jobId: e.target.value || undefined })}
              >
                <option value="">공고 없이 다듬기</option>
                {jobs
                  .filter((j) => !j.archived)
                  .map((j) => (
                    <option key={j.id} value={j.id}>
                      {[j.company, j.role].filter(Boolean).join(' / ')}
                    </option>
                  ))}
              </Select>
            </label>
            {provider === 'anthropic' && keys && !keys.anthropic.saved && (
              <button className="text-link" onClick={props.openSettings}>
                <KeyRound size={14} />
                API 키 저장하기
              </button>
            )}
          </div>
          <div className="rs-log" role="log" aria-live="polite">
            {!chat.messages.length && (
              <div className="rs-welcome">
                <Sparkles size={20} />
                <p>
                  고치고 싶은 점을 말하면 AI가 수정안을 보내요. 수정안은 한 건씩 적용하거나 건너뛸 수 있고,
                  저장하기 전까지 원본은 그대로예요.
                </p>
                <div className="rs-prompts">
                  {prompts.map((p) => (
                    <button key={p} disabled={locked || busy} onClick={() => void send(p)}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {chat.messages.map((m) => (
              <article key={m.id} className={'rs-msg ' + m.role + (m.error ? ' error' : '')}>
                {m.role === 'user' ? <p>{m.text}</p> : <Markdown text={m.text} />}
                {m.edits?.map((e) => (
                  <Proposal
                    key={e.id}
                    edit={e}
                    draft={chat.draft}
                    apply={() => apply(m, [e.id])}
                    skip={() => update({ messages: mark(m.id, [e.id], 'skipped') })}
                  />
                ))}
                {pending(m).length > 1 && (
                  <button
                    className="btn rs-all"
                    onClick={() =>
                      apply(
                        m,
                        pending(m).map((e) => e.id),
                      )
                    }
                  >
                    <Check size={14} />
                    남은 수정안 {pending(m).length}건 모두 적용
                  </button>
                )}
              </article>
            ))}
            {busy && <p className="rs-wait">답을 기다리는 중…</p>}
            <div ref={end} />
          </div>
          {error && (
            <p className="rs-error" role="alert">
              {error}
              <button className="icon-btn" aria-label="닫기" onClick={() => setError('')}>
                <X size={14} />
              </button>
            </p>
          )}
          <div className="rs-compose">
            <textarea
              aria-label="AI에게 보낼 메시지"
              placeholder={
                locked
                  ? '사본을 만들면 대화할 수 있어요'
                  : '예: 두 번째 프로젝트를 공고의 주요 업무에 맞춰 다시 써 줘'
              }
              value={input}
              disabled={locked}
              rows={3}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={keyDown}
            />
            <div className="rs-compose-foot">
              <small>Enter로 보내고 Shift+Enter로 줄을 바꿔요. 연락처는 가리고 보내요.</small>
              {!!chat.messages.length && (
                <button
                  className="text-link"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await confirmDialog('대화 기록을 지울까요? 작업 초안은 그대로 남아요.', {
                        title: '대화 지우기',
                        confirmLabel: '지우기',
                      })
                    )
                      update({ messages: [] })
                  }}
                >
                  대화 지우기
                </button>
              )}
              <button
                className="btn primary"
                disabled={busy || locked || !input.trim()}
                onClick={() => void send()}
              >
                <Send size={14} />
                보내기
              </button>
            </div>
          </div>
        </section>
        <section className="rs-paper" aria-label="작업 초안">
          <div className="rs-tabs" role="tablist">
            {(
              [
                ['preview', '미리보기', Eye],
                ['edit', '직접 고치기', PencilLine],
                ['compare', 'v' + baseIndex + '과 비교', GitCompare],
              ] as const
            ).map(([id, label, Icon]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                <Icon size={14} />
                {label}
              </button>
            ))}
            <span className="rs-spacer" />
            {!!undo.length && !locked && (
              <button
                className="text-link"
                onClick={() => {
                  const prev = undo.at(-1)!
                  setUndo((u) => u.slice(0, -1))
                  update({ draft: prev })
                }}
              >
                <Undo2 size={14} />
                실행 취소
              </button>
            )}
            {dirty && !locked && (
              <button
                className="text-link"
                onClick={async () => {
                  if (
                    await confirmDialog('작업 초안을 v' + baseIndex + ' 내용으로 되돌릴까요?', {
                      title: '초안 되돌리기',
                      confirmLabel: '되돌리기',
                      danger: true,
                    })
                  )
                    setDraft(base?.text || '')
                }}
              >
                <RotateCcw size={14} />v{baseIndex}로 되돌리기
              </button>
            )}
          </div>
          {tab === 'preview' && (
            <div className="rs-page">
              {chat.draft.trim() ? (
                <Markdown text={chat.draft} />
              ) : (
                <p className="muted">아직 내용이 없어요.</p>
              )}
            </div>
          )}
          {tab === 'edit' && (
            <textarea
              className="rs-editor"
              aria-label="작업 초안 직접 고치기"
              value={chat.draft}
              readOnly={locked}
              onChange={(e) => setDraft(e.target.value, false)}
              onFocus={() => setUndo((u) => [...u.slice(-30), chat.draft])}
            />
          )}
          {tab === 'compare' && <Changes before={base?.text || ''} after={chat.draft} />}
        </section>
      </div>
    </div>
  )
}
