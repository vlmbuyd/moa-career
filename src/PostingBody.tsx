import { useEffect, useState } from 'react'
import Markdown from './Markdown'
import type { Job } from './types'

export default function PostingBody({ job }: { job: Job }) {
  const [restored, setRestored] = useState<{ key: string; notes: string }>()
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
  return (
    <Markdown
      className="notes"
      text={(restored?.key === key ? restored.notes : job.notes) || '아직 작성한 메모가 없어요.'}
    />
  )
}
