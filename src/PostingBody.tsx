import { useEffect, useState } from 'react'
import Markdown from './Markdown'
import type { Job } from './types'

type Archive = {
  status: string
  savedAt?: string
  message?: string
  text?: string
  pageMarkdown?: string
  pageText?: string
  apply?: { status: string; url?: string; savedAt?: string; message?: string }
}
type Action = 'open' | 'save' | 'openApply' | 'saveApply' | 'reveal' | 'revealApply'

// Saved archives can carry a raw browser error in English. Show what happened and what to press.
export function friendlyArchiveError(message: string | undefined, what: string) {
  if (!message) return ''
  if (!/ERR_|net::|\berror\b|loading '|HTTP \d{3}|timed? ?out/i.test(message) && /[가-힣]/.test(message))
    return message
  if (
    /BLOCKED_BY_CLIENT|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|NETWORK_CHANGED|CONNECTION_|ADDRESS_UNREACHABLE|PROXY|TIMED_OUT|timed? ?out/i.test(
      message,
    )
  )
    return what + '에 연결하지 못했어요. 인터넷 연결을 확인하고 ‘다시 저장’을 눌러 주세요.'
  if (/HTTP_RESPONSE_CODE|ERR_ABORTED|ERR_FAILED|HTTP [45]\d\d|404|410/i.test(message))
    return (
      what +
      '가 열리지 않았어요. 공고가 내려갔을 수 있으니 웹에서 공고를 확인하고 ‘다시 저장’을 눌러 주세요.'
    )
  return what + '를 저장하지 못했어요. ‘다시 저장’을 눌러 다시 시도해 주세요.'
}

export default function PostingBody({ job, apply = true }: { job: Job; apply?: boolean }) {
  const [restored, setRestored] = useState<{ key: string; notes: string }>()
  const [archive, setArchive] = useState<Archive>({ status: 'unsaved' })
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true,
      timer: number | undefined
    setError('')
    const check = async () => {
      try {
        const value = await window.moa.call('postingArchive', { jobId: job.id })
        if (!alive || !value?.status) return
        setArchive(value)
        if (
          value.status === 'pending' ||
          value.status === 'none' ||
          value.apply?.status === 'pending' ||
          value.apply?.status === 'none'
        )
          timer = window.setTimeout(check, 3000)
      } catch {
        // A temporary IPC failure can recover while the posting remains open.
        if (alive) timer = window.setTimeout(check, 3000)
      }
    }
    setArchive({ status: 'unsaved' })
    void check()
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [job.id, job.url, refresh])
  const key = job.url + '\0' + job.notes
  useEffect(() => {
    if (!job.url || !job.notes || job.notesFormat === 'markdown') return
    let alive = true
    window.moa
      .call('postingRead', { url: job.url, notes: job.notes, notesFormat: job.notesFormat })
      .then((result) => {
        if (alive && result?.restored && typeof result.notes === 'string') {
          setRestored({ key, notes: result.notes })
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [key, job.url, job.notes, job.notesFormat])

  async function act(action: Action) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (action === 'reveal' || action === 'revealApply')
        await window.moa.call('postingArchive', {
          jobId: job.id,
          action: 'reveal',
          kind: action === 'revealApply' ? 'apply' : 'posting',
        })
      else {
        const pending = window.moa.call('postingArchive', { jobId: job.id, action })
        if (action === 'saveApply') {
          setArchive((a) => ({ ...a, apply: { ...a.apply, status: 'pending' } }))
          setBusy(false)
        }
        await pending
      }
      if (action === 'save' || action === 'saveApply') setRefresh((n) => n + 1)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const currentNotes = restored?.key === key ? restored.notes : job.notes
  const original = archive.text || ''
  const labels: Record<string, string> = {
    saved: '페이지 보관됨',
    pending: '원문을 보관하고 있어요',
    text: '공고 텍스트 보관됨',
  }
  return (
    <>
      <div className="posting-archive">
        <div>
          <strong>{labels[archive.status] || '원문 보관'}</strong>
          <small>
            {archive.savedAt && new Date(archive.savedAt).toLocaleDateString('ko-KR') + ' · '}
            {archive.status === 'saved'
              ? '공고가 내려가도 이 Mac에서 볼 수 있어요.'
              : archive.status === 'text' && !!job.url
                ? '페이지를 가져오지 못해 본문을 보관했어요. 원문은 자동으로 다시 확인합니다.'
                : friendlyArchiveError(archive.message, '공고 페이지') ||
                  '공고를 받으면 이 Mac에 자동으로 저장합니다.'}
          </small>
        </div>
        {(archive.pageText || original || archive.status === 'saved') && (
          <button className="btn" disabled={busy} onClick={() => void act('open')}>
            {archive.status === 'saved' ? '저장한 원문 보기' : '저장한 본문 보기'}
          </button>
        )}
        {['failed', 'text'].includes(archive.status) && job.url && (
          <button className="text-link" disabled={busy} onClick={() => void act('save')}>
            {busy ? '확인 중…' : '다시 저장'}
          </button>
        )}
        {archive.status === 'saved' && (
          <button className="text-link" disabled={busy} onClick={() => void act('reveal')}>
            파일 위치 열기
          </button>
        )}
        {error && <small role="alert">{error}</small>}
      </div>
      {apply && <ApplyArchive apply={archive.apply} busy={busy} act={act} />}
      <Markdown className="notes" text={currentNotes || original || '아직 작성한 메모가 없어요.'} />
    </>
  )
}

function ApplyArchive({
  apply,
  busy,
  act,
}: {
  apply?: Archive['apply']
  busy: boolean
  act: (action: Action) => Promise<void>
}) {
  if (!apply) return null
  const saved = apply.status === 'saved'
  const pending = apply.status === 'pending'
  const message = saved
    ? '빈 지원서 양식을 이 Mac에 저장했어요. 공고가 내려가도 항목을 다시 볼 수 있어요.'
    : pending
      ? '지원 페이지를 저장하고 있어요. 양식은 빈 상태로 저장하고 아무것도 제출하지 않아요.'
      : apply.status === 'unknown'
        ? '모아 안의 브라우저에서 이 공고의 지원하기를 누르면 그 페이지도 함께 저장해요.'
        : apply.status === 'failed'
          ? friendlyArchiveError(apply.message, '지원 페이지') || '지원 페이지를 저장하지 못했어요.'
          : '지원 페이지도 곧 함께 저장해요.'
  return (
    <div className="posting-archive apply-archive">
      <div>
        <strong>{saved ? '지원 페이지 보관됨' : '지원 페이지'}</strong>
        <small
          title={apply.status === 'failed' && apply.message ? '자세한 오류: ' + apply.message : undefined}
        >
          {saved && apply.savedAt && new Date(apply.savedAt).toLocaleDateString('ko-KR') + ', '}
          {message}
        </small>
      </div>
      {saved && (
        <button className="btn" disabled={busy} onClick={() => void act('openApply')}>
          저장한 지원 페이지 보기
        </button>
      )}
      {saved && (
        <button className="text-link" disabled={busy} onClick={() => void act('revealApply')}>
          파일 위치 열기
        </button>
      )}
      {!!apply.url && !saved && !pending && (
        <button className="text-link" disabled={busy} onClick={() => void act('saveApply')}>
          {apply.status === 'failed' ? '다시 저장' : '지금 저장'}
        </button>
      )}
    </div>
  )
}
