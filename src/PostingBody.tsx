import { useEffect, useState } from 'react'
import Markdown from './Markdown'
import type { Job } from './types'

export default function PostingBody({ job }: { job: Job }) {
  const [restored, setRestored] = useState<{ key: string; notes: string }>()
  const [archive,setArchive]=useState<{status:string;savedAt?:string;message?:string;text?:string}>({status:'unsaved'})
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{setArchive({status:'unsaved'});setError('');let alive=true;const check=()=>void window.moa.call('postingArchive',{jobId:job.id}).then(r=>{if(alive&&r)setArchive(r)}).catch(()=>{});check();const timer=setInterval(check,3000);return ()=>{alive=false;clearInterval(timer)}},[job.id,job.url])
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
    <>
      <div className="posting-archive">
        <div><strong>{archive.status==='saved'?'원문 보관됨':archive.status==='pending'?'원문을 보관하고 있어요':archive.status==='text'?'JD 텍스트 보관됨':'원문 보관'}</strong>
          <small>{archive.savedAt?new Date(archive.savedAt).toLocaleDateString('ko-KR')+' · ':''}{archive.status==='saved'?'공고가 내려가도 이 Mac에서 볼 수 있어요.':archive.message||'관심 공고는 원문을 자동으로 보관해요.'}</small></div>
        {archive.status==='saved'?<button className="btn" type="button" onClick={()=>void window.moa.call('postingArchive',{jobId:job.id,action:'open'}).catch(e=>setError(String(e.message)))}>저장한 원문 보기</button>
          :archive.status==='unsaved'?null:<button className="btn" type="button" disabled={busy||archive.status==='pending'} onClick={()=>{setBusy(true);setError('');void window.moa.call('postingArchive',{jobId:job.id,action:'save'}).then(setArchive).catch(e=>setError(String(e.message))).finally(()=>setBusy(false))}}>보관 다시 시도</button>}
        {error&&<small role="alert">{error}</small>}
      </div>
    <Markdown
      className="notes"
      text={(archive.status==='text'&&archive.text ? archive.text : restored?.key === key ? restored.notes : job.notes) || '아직 작성한 메모가 없어요.'}
    />
    </>
  )
}
