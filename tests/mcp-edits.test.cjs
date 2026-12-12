'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execute } = require('../electron/mcp.cjs')
const { library } = require('../electron/library.cjs')

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-edits-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const db = library(root)
  const run = (name, args) => execute(root, 'moa_' + name, args)
  const status = (id) => run('list_changes', { requestId: id })
  const use = (name, args) => {
    const result = run(name, args)
    if (result.queued) db.receive()
    return status(args.requestId)
  }
  return { root, db, run, status, use }
}
test('candidate CRUD, partial edits and confirmed decisions keep a single posting and its receipts', (t) => {
  const { run, status, use, db } = fixture(t)
  const create = {
    requestId: 'new-job',
    client: 'Claude',
    company: '예시',
    role: '엔지니어',
    url: 'https://example.org/jobs/1',
    notes: '원문',
  }
  assert.equal(run('create_job', create).status, 'queued')
  assert.equal(run('create_job', create).status, 'queued')
  assert.equal(status(create.requestId).status, 'queued')
  assert.throws(() => run('create_job', { ...create, role: '다름' }), /요청 ID/)
  db.receive()
  const id = status(create.requestId).entityId
  assert.equal(run('create_job', create).status, 'applied')
  assert.equal(db.get().jobs.length, 1)
  assert.equal(run('list_recommendations', {})[0].id, id)
  assert.throws(
    () => run('create_job', { ...create, requestId: 'different', url: create.url + '?utm_source=x' }),
    /같은 주소/,
  )
  assert.throws(() => run('update_job', { id, requestId: 'bad', stage: '서류 작성' }))
  assert.throws(() => run('update_job', { id, requestId: 'bad', deadline: '2025-02-30' }), /날짜/)
  assert.equal(
    use('update_job', { id, requestId: 'fix', deadline: '2027-01-20', time: '18:00' }).status,
    'applied',
  )
  assert.equal(db.get().jobs[0].notes, '원문')
  assert.throws(() =>
    run('decide_recommendation', { id, requestId: 'maybe', decision: 'accepted', userConfirmed: false }),
  )
  assert.equal(
    use('decide_recommendation', { id, requestId: 'decline', decision: 'rejected', userConfirmed: true })
      .status,
    'applied',
  )
  assert.equal(run('list_recommendations', { status: 'rejected' })[0].id, id)
  assert.equal(
    use('decide_recommendation', { id, requestId: 'accept', decision: 'accepted', userConfirmed: true })
      .status,
    'applied',
  )
  assert.equal(db.get().jobs[0].stage, '서류 작성')
  assert.deepEqual(run('list_recommendations', {}), [])
  assert.equal(status(create.requestId).source, 'MCP · Claude')
  assert.ok(!('hash' in status('new-job')))
})
test('source-version copies, optimistic edits, submitted snapshots and blocked receipts survive restart', (t) => {
  const { db, root, run, use, status } = fixture(t)
  db.patch({ jobs: [{ id: 'job', company: '예시', stage: '서류 작성', role: '개발' }] })
  const master = use('create_document', {
    title: '원본',
    kind: '이력서',
    text: '첫 본문',
    requestId: 'create-master',
  }).entityId
  const v1 = run('read_document', { id: master }).versionId
  const edit = { id: master, requestId: 'edit-master', expectedVersionId: v1, text: '둘째 본문' }
  assert.equal(use('update_document', edit).status, 'applied')
  assert.equal(run('read_document', { id: master, versionId: v1 }).text, '첫 본문')
  assert.throws(() => run('update_document', { ...edit, requestId: 'stale' }), /최신/)
  const copy = use('copy_document', {
    sourceId: master,
    sourceVersionId: v1,
    jobId: 'job',
    requestId: 'copy',
  }).entityId
  const doc = run('read_document', { id: copy })
  assert.equal(doc.text, '첫 본문')
  assert.equal(doc.sourceId, master)
  assert.equal(doc.sourceVersionId, v1)
  const held = { id: copy, expectedVersionId: doc.versionId, text: '늦은 요청', requestId: 'hold' }
  assert.equal(run('update_document', held).queued, true)
  db.patch({ jobs: [{ ...db.get().jobs[0], stage: '지원 완료' }] })
  assert.equal(library(root).receive().mcpChanges[0].status, 'blocked')
  assert.equal(status('hold').status, 'blocked')
  assert.equal(run('update_document', held).status, 'blocked')
  assert.equal(run('read_document', { id: copy }).text, '첫 본문')
  assert.throws(
    () =>
      run('copy_document', { sourceId: master, sourceVersionId: v1, jobId: 'job', requestId: 'new-copy' }),
    /작성 중/,
  )
  assert.deepEqual(fs.readdirSync(path.join(root, 'inbox')), [])
  assert.ok(fs.existsSync(path.join(root, db.get().docs.find((d) => d.id === master).versions[0].file)))
})
test('profile edits change only requested fields and leave account settings intact', (t) => {
  const { db, use, run } = fixture(t)
  use('update_profile', { requestId: 'goals', goal: '제품', avoid: '야근' })
  use('update_profile', { requestId: 'later', strengths: '검증' })
  assert.equal(run('read_profile').profile.avoid, '야근')
  assert.equal(run('read_profile').profile.strengths, '검증')
  assert.equal(db.get().settings.goal, '제품')
  assert.equal(db.get().settings.notify, true)
  assert.deepEqual(
    run('list_changes').map((r) => r.action),
    ['moa_update_profile', 'moa_update_profile'],
  )
  assert.throws(() => run('update_profile', { requestId: 'extra', aiModels: { codex: 'x' } }))
})
