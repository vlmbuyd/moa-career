'use strict'
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto')
const {save}=require('./library.cjs')
// Callers provide saved records only. Older and user-defined stages retain their originals too.
const eligible = (job) => typeof job?.id === 'string' && !!job.id.trim() && !job.archived
function createArchive({root,capture,open}) {
  const base=path.join(root,'Postings');fs.mkdirSync(base,{recursive:true,mode:0o700})
  const dir=j=>path.join(base,createHash('sha256').update(j.id+'\0'+(j.url||'')).digest('hex'))
  const read=j=>{try{return JSON.parse(fs.readFileSync(path.join(dir(j),'archive.json'),'utf8'))}catch{return {status:'none'}}}
  const status=j=>{const meta=read(j);if(['saved','text'].includes(meta.status)){try{meta.text=fs.readFileSync(path.join(dir(j),'description.md'),'utf8')}catch{}}return meta}
  const running=new Map();let queue=Promise.resolve()
  function ensure(job,retry=false){
    if(!eligible(job))return Promise.resolve(read(job))
    const key=dir(job),old=read(job)
    if(running.has(key))return running.get(key)
    if(old.status==='saved'||(!retry&&['text','failed'].includes(old.status)))return Promise.resolve(old)
    fs.mkdirSync(key,{recursive:true,mode:0o700})
    const meta={company:job.company,role:job.role,url:job.url,savedAt:new Date().toISOString(),status:'pending'}
    // The original text remains available even when the live site is already gone.
    if(job.notes&&!fs.existsSync(path.join(key,'description.md')))fs.writeFileSync(path.join(key,'description.md'),job.notes,{mode:0o600})
    save(path.join(key,'archive.json'),meta)
    const task=queue.then(async()=>{
      try{
        if(!job.url)throw Error('원문 주소가 없어요.')
        await capture(job.url,key)
        meta.status='saved'
      }catch(e){meta.status=fs.existsSync(path.join(key,'description.md'))?'text':'failed';meta.message=String(e.message||'원문을 저장하지 못했어요.').slice(0,180)}
      save(path.join(key,'archive.json'),meta);running.delete(key);return meta
    })
    queue=task.catch(()=>{});running.set(key,task);return task
  }
  function openSaved(job){const meta=read(job);if(meta.status!=='saved')throw Error('페이지 사본이 아직 없어요. 아래에 저장된 JD 내용을 확인하세요.');return open(path.join(dir(job),'index.html'))}
  return {status,ensure,open:openSaved,sync:jobs=>{for(const job of jobs)if(eligible(job))void ensure({...job}).catch(()=>{})}}
}
module.exports={createArchive,eligible}
