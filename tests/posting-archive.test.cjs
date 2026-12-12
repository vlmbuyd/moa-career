const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {createArchive}=require('../electron/posting-archive.cjs')
const {initial,library,reminders,save}=require('../electron/library.cjs')
const job={id:'sample',company:'샘플',role:'제품 개발자',stage:'관심 기업',url:'https://example.org/jobs/1',notes:'# 개발자\nReact와 TypeScript로 개발합니다.'}
test('JD originals survive closure, duplicate sync, restarts and edited notes',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'moa-archive-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 let captures=0,opened='';const capture=async(url,folder)=>{captures++;fs.writeFileSync(path.join(folder,'index.html'),'saved layout')}
 const a=createArchive({root,capture,open:file=>{opened=fs.readFileSync(file,'utf8')}})
 const [x,y]=await Promise.all([a.ensure(job),a.ensure(job)]);assert.equal(x.status,'saved');assert.equal(y.status,'saved');assert.equal(captures,1)
 const b=createArchive({root,capture:async()=>{throw Error('gone')},open:file=>{opened=fs.readFileSync(file,'utf8')}})
 await b.ensure({...job,notes:'changed'},true);await b.open(job);assert.equal(opened,'saved layout');assert.equal(captures,1)
 assert.equal(fs.readFileSync(path.join(root,'Postings',fs.readdirSync(path.join(root,'Postings'))[0],'description.md'),'utf8'),job.notes)
})
test('blocked pages preserve immutable JD text and can be retried; ignored jobs are never fetched',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'moa-archive-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 let calls=0;const a=createArchive({root,capture:async()=>{calls++;throw Error('403')},open:()=>{throw Error('should not open')}})
 await a.ensure({...job,archived:true});await a.ensure({...job,stage:'미발견'});assert.equal(calls,0)
 assert.equal((await a.ensure(job)).status,'text');await a.ensure(job);assert.equal(calls,1)
 await a.ensure({...job,notes:'changed'},true);assert.equal(calls,2);assert.equal(a.status(job).text,job.notes)
})
test('routines are backed up once and job deadline notices delegate to Daru when linked',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'moa-routine-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const s=initial();s.routines=[{id:'old',time:'09:00'}];save(path.join(root,'state.json'),s)
 assert.deepEqual(library(root).get().routines,[]);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'Backups','removed-routines.json'),'utf8')),s.routines)
 const linked=initial();linked.jobs=[{...job,deadline:'2026-12-15'}];assert.equal(reminders(linked,new Date(2026,11,12,10)).length,1)
 linked.settings.daru=true;assert.equal(reminders(linked,new Date(2026,11,12,10)).length,0)
})
