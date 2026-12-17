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
}

export default function PostingBody({ job }: { job: Job }) {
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
        if (value.status === 'pending' || value.status === 'none') timer = window.setTimeout(check, 3000)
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

  async function act(action: 'open' | 'save') {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await window.moa.call('postingArchive', { jobId: job.id, action })
      if (action === 'save') setRefresh((n) => n + 1)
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
                : archive.message || '공고를 받으면 이 Mac에 자동으로 저장합니다.'}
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
        {error && <small role="alert">{error}</small>}
      </div>
      <Markdown className="notes" text={currentNotes || original || '아직 작성한 메모가 없어요.'} />
    </>
  )
}
