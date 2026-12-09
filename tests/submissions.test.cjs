const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createHash, randomUUID } = require('node:crypto')
const { library } = require('../electron/library.cjs')
const { stageSubmission, pendingSubmissions } = require('../electron/submissions.cjs')

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-submission-test-'))
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }))
  const root = path.join(temp, 'Library')
  const db = library(root)
  const job = {
    id: 'selected',
    company: '예시 기업',
    role: '프론트엔드',
    stage: '서류 작성',
    notes: '기존 메모',
  }
  const sibling = { ...job, id: 'other', role: '제품 개발' }
  db.patch({
    jobs: [sibling, job],
    docs: [
      {
        id: 'existing',
        jobId: job.id,
        title: '초안',
        kind: '이력서',
        locked: false,
        versions: [{ id: 'old', text: '이전 내용' }],
      },
    ],
    events: [
      { id: 'plan', jobId: job.id, title: '면접 연습', date: '2027-01-02', time: '14:00', done: false },
    ],
    companies: { 'org:예시기업': { website: 'https://example.org/' } },
  })
  const source = (name, bytes) => {
    const file = path.join(temp, name)
    fs.writeFileSync(file, bytes)
    return file
  }
  const resume = source('resume.md', '# 테스트 이력서\n')
  const letter = source('자소서.txt', '지원 동기 예시')
  const snapshot = () => readJSON(path.join(root, 'state.json'))
  const copies = () =>
    fs
      .readdirSync(path.join(root, 'Documents'), { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
  return { root, db, job, sibling, source, resume, letter, snapshot, copies }
}

test('staging snapshots the files and leaves existing data untouched until a single job receives the complete batch', async (t) => {
  const { root, db, job, resume, letter, snapshot } = fixture(t)
  const before = snapshot()
  const bytes = [resume, letter].map((p) => fs.readFileSync(p))
  const receipt = await stageSubmission(root, job, [resume, letter])
  assert.deepEqual(snapshot(), before)
  assert.deepEqual(db.get(), before)
  fs.writeFileSync(resume, '저장한 뒤 수정한 원본')
  fs.unlinkSync(letter)
  // Simulate reopening the app with unrelated edits after a desktop import was queued.
  db.patch({ events: [...db.get().events, { id: 'new', title: '추가 일정' }] })
  const latest = snapshot()
  const reopened = library(root)
  assert.equal(await pendingSubmissions(root, reopened), 0)
  assert.equal(fs.existsSync(receipt), false)
  const after = snapshot()
  const submitted = after.docs.filter((d) => d.locked)
  assert.deepEqual(submitted.map((d) => d.kind).sort(), ['이력서', '자기소개서'].sort())
  assert.deepEqual({ ...after, docs: after.docs.filter((d) => !d.locked) }, latest)
  assert.deepEqual(reopened.get(), after)
  for (const doc of submitted) {
    assert.equal(doc.jobId, job.id)
    assert.equal(doc.versions.length, 1)
    const v = doc.versions[0]
    const original = bytes[doc.kind === '이력서' ? 0 : 1]
    assert.equal(v.label, '제출본')
    assert.equal(v.sha256, digest(original))
    assert.equal(v.text, original.toString('utf8'))
    assert.deepEqual(fs.readFileSync(path.join(root, v.file)), original)
  }
  // Even when the job stage permits edits, the existing MCP queue may not amend a submitted file.
  const request = path.join(root, 'inbox', randomUUID() + '.json')
  fs.writeFileSync(
    request,
    JSON.stringify({ type: 'version', docId: submitted[0].id, text: 'unwanted change' }),
  )
  assert.deepEqual(reopened.receive(), {})
  assert.deepEqual(reopened.get(), after)
  assert.deepEqual(snapshot(), after)
})

test('a modified second copy rejects the entire batch until both files pass integrity checks', async (t) => {
  const { root, db, job, resume, letter, snapshot } = fixture(t)
  const before = snapshot()
  const receipt = await stageSubmission(root, job, [resume, letter])
  const second = path.join(root, readJSON(receipt).items[1].file)
  fs.writeFileSync(second, '손상된 사본')
  assert.equal(await pendingSubmissions(root, db), 1)
  assert.deepEqual(snapshot(), before)
  assert.deepEqual(db.get(), before)
  assert.ok(fs.existsSync(receipt))
  fs.copyFileSync(letter, second)
  assert.equal(await pendingSubmissions(root, db), 0)
  assert.equal(snapshot().docs.filter((d) => d.locked).length, 2)
  assert.equal(fs.existsSync(receipt), false)
})

test('missing job IDs and renamed companies do not attach to a different role or block valid receipts', async (t) => {
  const { root, db, job, sibling, resume, letter } = fixture(t)
  const missing = await stageSubmission(root, { ...job, id: 'missing' }, [resume])
  const renamed = await stageSubmission(root, { ...job, company: '다른 회사' }, [letter])
  const valid = await stageSubmission(root, sibling, [letter])
  assert.equal(await pendingSubmissions(root, db), 2)
  assert.deepEqual(
    db
      .get()
      .docs.filter((d) => d.locked)
      .map((d) => d.jobId),
    [sibling.id],
  )
  assert.ok(fs.existsSync(missing))
  assert.ok(fs.existsSync(renamed))
  assert.equal(fs.existsSync(valid), false)
})

test('a failed state write leaves the receipt for one successful retry', async (t) => {
  const { root, db, job, resume, snapshot } = fixture(t)
  const before = snapshot()
  const receipt = await stageSubmission(root, job, [resume])
  const unavailable = {
    get: db.get,
    patch() {
      throw Error('synthetic write failure')
    },
  }
  assert.equal(await pendingSubmissions(root, unavailable), 1)
  assert.ok(fs.existsSync(receipt))
  assert.deepEqual(snapshot(), before)
  assert.equal(await pendingSubmissions(root, db), 0)
  assert.equal(await pendingSubmissions(root, db), 0)
  assert.equal(snapshot().docs.filter((d) => d.locked).length, 1)
  assert.equal(fs.existsSync(receipt), false)
})

test('receipt replay after a completed write preserves the referenced file and creates no duplicate', async (t) => {
  const { root, db, job, resume, snapshot } = fixture(t)
  const receipt = await stageSubmission(root, job, [resume])
  const payload = fs.readFileSync(receipt)
  assert.equal(await pendingSubmissions(root, db), 0)
  const before = snapshot()
  // Recreate the crash window after state was committed but before unlinking its receipt.
  fs.writeFileSync(receipt, payload)
  assert.equal(await pendingSubmissions(root, library(root)), 0)
  assert.deepEqual(snapshot(), before)
  assert.equal(fs.existsSync(receipt), false)
  const copy = before.docs.find((d) => d.locked).versions[0].file
  assert.deepEqual(fs.readFileSync(path.join(root, copy)), fs.readFileSync(resume))
})

test('deduplication uses content within one job, allowing the same bytes for a different job', async (t) => {
  const { root, db, job, sibling, resume, source, copies } = fixture(t)
  const renamed = source('이력서 사본.md', fs.readFileSync(resume))
  await stageSubmission(root, job, [resume, renamed])
  assert.equal(await pendingSubmissions(root, db), 0)
  await stageSubmission(root, job, [renamed])
  await stageSubmission(root, sibling, [resume])
  assert.equal(await pendingSubmissions(root, db), 0)
  const docs = db.get().docs.filter((d) => d.locked)
  assert.deepEqual(docs.map((d) => d.jobId).sort(), [job.id, sibling.id].sort())
  assert.equal(copies().length, 2)
  for (const d of docs)
    assert.deepEqual(fs.readFileSync(path.join(root, d.versions[0].file)), fs.readFileSync(resume))
})

test('staging against current submissions skips an identical file and queues only the new file', async (t) => {
  const { root, db, job, resume, letter, snapshot, copies } = fixture(t)
  await stageSubmission(root, job, [resume])
  assert.equal(await pendingSubmissions(root, db), 0)
  const before = snapshot()
  assert.equal(await stageSubmission(root, job, [resume], db.get().docs), null)
  assert.equal(copies().length, 1)
  const receipt = await stageSubmission(root, job, [resume, letter], db.get().docs)
  assert.deepEqual(
    readJSON(receipt).items.map((item) => item.sha256),
    [digest(fs.readFileSync(letter))],
  )
  assert.deepEqual(snapshot(), before)
  assert.equal(await pendingSubmissions(root, db), 0)
  assert.equal(copies().length, 2)
  assert.equal(snapshot().docs.filter((doc) => doc.locked).length, 2)
})

test('failure while staging the second source leaves neither a receipt nor the first copy', async (t) => {
  const { root, db, job, resume, letter, snapshot, copies } = fixture(t)
  const before = snapshot()
  fs.unlinkSync(letter)
  await assert.rejects(stageSubmission(root, job, [resume, letter]))
  assert.equal(copies().length, 0)
  assert.equal(await pendingSubmissions(root, db), 0)
  assert.deepEqual(snapshot(), before)
  assert.equal(fs.readFileSync(resume, 'utf8'), '# 테스트 이력서\n')
})

test('repeated offline imports before launch keep one verified copy', async (t) => {
  const { root, db, job, resume, copies } = fixture(t)
  await stageSubmission(root, job, [resume])
  assert.equal(await stageSubmission(root, job, [resume]), null)
  assert.equal(copies().length, 1)
  assert.equal(await pendingSubmissions(root, db), 0)
  assert.equal(db.get().docs.filter((d) => d.locked).length, 1)
})
