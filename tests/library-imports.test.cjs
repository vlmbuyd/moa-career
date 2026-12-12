'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { consumeImports } = require('../electron/library-imports.cjs')

const sample = (id, other = {}) => ({
  id,
  company: '테스트 회사',
  role: '프론트엔드',
  stage: '관심 기업',
  url: '',
  notes: '',
  deadline: '',
  ...other,
})
const detail = (id, phase = '서류') => ({
  id,
  expectedStage: '불합격',
  resultStage: phase,
  sourceUrl: 'https://example.org/results',
})
const batch = (objects) => ({
  id: 'test-import',
  source: '테스트 목록',
  createdAt: '2026-12-12T12:34:00+09:00',
  ...objects,
})
const state = (jobs = []) => ({
  jobs,
  docs: [{ id: 'untouched' }],
  companies: { keep: { name: '기존 값' } },
  settings: { notify: true },
})
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-queue-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = path.join(root, 'imports')
  fs.mkdirSync(dir, { mode: 0o700 })
  const write = (name, body) => {
    const file = path.join(dir, name)
    fs.writeFileSync(file, JSON.stringify(body), { mode: 0o600 })
    return file
  }
  return { root, dir, write }
}
test('apply a queue without writing the library or acknowledging anything before the caller saves', (t) => {
  const { root, write, dir } = fixture(t)
  const existing = sample('rejected', {
    stage: '불합격',
    url: 'https://EXAMPLE.org/jobs/42/?b=2&a=1&utm_medium=mail',
    notes: '개인 메모',
    resultNote: '사용자 결과 메모',
    history: [{ stage: '불합격', at: '2026-12-02T10:01:01Z' }],
  })
  const s = state([
      existing,
      sample('progress', { stage: '면접' }),
      sample('enriched', { stage: '불합격', resultStage: '과제' }),
    ]),
    before = structuredClone(s)
  const incoming = sample('new', {
    stage: '지원 완료',
    history: [{ stage: '지원 완료' }],
    archived: true,
    notes: '# 글\n\n본문',
    notesFormat: 'markdown',
    deadline: '2026-12-31',
    time: '23:59',
    notion: 'https://example.org/note',
  })
  const file = write(
    'batch.json',
    batch({
      jobs: [
        incoming,
        sample('rejected', { notes: '기존 메모 덮어쓰기' }),
        sample('duplicate-url', { url: 'https://example.org/jobs/42?a=1&b=2#overview' }),
      ],
      resultDetails: [detail('rejected'), detail('progress'), detail('enriched'), detail('missing')],
    }),
  )
  const read = consumeImports(root, s)
  assert.deepEqual(read.errors, [])
  assert.equal(read.changed, true)
  assert.equal(read.imported, 1)
  assert.equal(read.updated, 1)
  assert.deepEqual(s, before)
  assert.equal(read.state.docs, s.docs)
  assert.equal(read.state.settings, s.settings)
  const [fresh, filled, progress, enriched] = read.state.jobs
  assert.equal(fresh.id, 'new')
  assert.equal(fresh.stage, '검토 전')
  assert.equal(fresh.decision, 'pending')
  assert.equal(fresh.history, undefined)
  assert.equal(fresh.archived, undefined)
  assert.equal(fresh.notes, incoming.notes)
  assert.equal(fresh.notion, incoming.notion)
  assert.equal(fresh.deadline, '2026-12-31')
  assert.deepEqual(filled, { ...existing, resultStage: '서류' })
  assert.equal(progress, s.jobs[1])
  assert.equal(enriched, s.jobs[2])
  assert.deepEqual(fs.readdirSync(dir), ['batch.json'])
  assert.equal(fs.existsSync(path.join(root, 'state.json')), false)
  // A failed save leaves the original untouched. A completed save before a crash
  // is recognized on the next start, without duplicate jobs or result updates.
  assert.equal(consumeImports(root, s).imported, 1)
  const retry = consumeImports(root, read.state)
  assert.equal(retry.changed, false)
  assert.equal(retry.state, read.state)
  assert.deepEqual(retry.commit(), [])
  assert.deepEqual(retry.commit(), [])
  assert.deepEqual(read.commit(), [])
  assert.equal(fs.existsSync(file), false)
  assert.equal(fs.existsSync(file + '.done'), true)
})
test('deduplicate across files and known provider links while retaining distinct queries, routes and URL-less jobs', (t) => {
  const { root, write } = fixture(t)
  const urls = [
    'https://careers.daangn.com/jobs/482931',
    'https://boards.greenhouse.io/test/jobs/482931?gh_src=test',
    'https://jobs.example.org/view?id=1',
    'http://JOBS.example.org/view/?utm_source=test&id=1',
    'https://jobs.example.org/view?id=2',
    'https://example.org/#/jobs/red',
    'https://example.org/#/jobs/green',
    '',
    '',
  ]
  write('a.json', batch({ jobs: urls.slice(0, 4).map((url, i) => sample('job-' + i, { url })) }))
  write('b.json', batch({ jobs: urls.slice(4).map((url, i) => sample('job-' + (i + 4), { url })) }))
  const r = consumeImports(root, state())
  assert.deepEqual(r.errors, [])
  assert.deepEqual(
    r.state.jobs.map((j) => j.id),
    ['job-0', 'job-2', 'job-4', 'job-5', 'job-6', 'job-7', 'job-8'],
  )
})
test('invalid JSON, dangerous URLs, invalid modes/dates and broken batches cannot partially apply or acknowledge', (t) => {
  const { root, dir, write } = fixture(t)
  write('valid.json', batch({ jobs: [sample('yes')] }))
  write('bad-date.json', batch({ jobs: [sample('first'), sample('bad', { deadline: '2026-02-30' })] }))
  write('bad-time.json', batch({ jobs: [sample('bad', { time: '24:01' })] }))
  write('bad-id.json', batch({ jobs: [sample('../outside')] }))
  write('bad-url.json', batch({ jobs: [sample('bad', { url: 'file:///outside' })] }))
  write('creds.json', batch({ jobs: [sample('bad', { notion: 'https://secret@example.org/private' })] }))
  write('bad-stage.json', batch({ resultDetails: [{ ...detail('previous'), expectedStage: '면접' }] }))
  write(
    'bad-source.json',
    batch({ resultDetails: [{ ...detail('previous'), sourceUrl: 'javascript:alert(0)' }] }),
  )
  write('missing.json', batch({ jobs: {} }))
  write('missing-role.json', batch({ jobs: [{ id: 'id', company: '회사' }] }))
  fs.writeFileSync(path.join(dir, 'bad-json.json'), '{')
  fs.writeFileSync(path.join(dir, 'binary.json'), Buffer.from([123, 34, 97, 34, 58, 34, 255, 34, 125]))
  write('.incomplete.json', batch({ jobs: [sample('tmp')] }))
  const r = consumeImports(root, state())
  assert.deepEqual(
    r.state.jobs.map((x) => x.id),
    ['yes'],
  )
  assert.equal(r.errors.length, 11)
  assert.equal(
    r.errors.some((s) => s.includes('secret@')),
    false,
  )
  assert.deepEqual(r.commit(), [])
  assert.equal(fs.existsSync(path.join(dir, 'bad-url.json')), true)
  assert.equal(fs.existsSync(path.join(dir, 'valid.json')), false)
})
test('only regular files directly inside the intended directory are accepted; missing imports are inert', (t) => {
  const { root, dir, write } = fixture(t)
  const outside = path.join(root, 'outside.json')
  fs.writeFileSync(outside, JSON.stringify(batch({ jobs: [sample('outside')] })))
  fs.symlinkSync(outside, path.join(dir, 'link.json'))
  fs.linkSync(outside, path.join(dir, 'hard.json'))
  fs.mkdirSync(path.join(dir, 'nested.json'))
  fs.truncateSync(write('large.json', {}), 8 * 1024 * 1024 + 1)
  const s = state(),
    r = consumeImports(root, s)
  assert.equal(r.state, s)
  assert.equal(r.errors.length, 4)
  assert.deepEqual(r.commit(), [])
  fs.renameSync(dir, path.join(root, 'saved'))
  fs.symlinkSync(path.join(root, 'saved'), dir)
  assert.equal(consumeImports(root, s).errors.length, 1)
  assert.equal(fs.existsSync(outside), true)
  fs.unlinkSync(dir)
  const none = consumeImports(root, s)
  assert.equal(none.changed, false)
  assert.deepEqual(none.errors, [])
  assert.deepEqual(none.commit(), [])
})
test('changed queue files survive acknowledgement, and a reused name never overwrites an old receipt', (t) => {
  const { root, dir, write } = fixture(t),
    s = state()
  const file = write('reuse.json', batch({ jobs: [sample('one')] })),
    one = consumeImports(root, s)
  write('reuse.json', batch({ jobs: [sample('two')] }))
  assert.equal(one.commit().length, 1)
  assert.equal(fs.existsSync(file), true)
  assert.deepEqual(fs.readdirSync(dir), ['reuse.json'])
  const two = consumeImports(root, one.state)
  assert.equal(two.imported, 1)
  assert.deepEqual(two.commit(), [])
  const archived = fs.readFileSync(file + '.done', 'utf8')
  write('reuse.json', batch({ jobs: [sample('three')] }))
  const three = consumeImports(root, two.state)
  assert.deepEqual(three.commit(), [])
  assert.equal(fs.readFileSync(file + '.done', 'utf8'), archived)
  assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.done')).length, 2)
})
test('conflicting result details or duplicate target IDs do not decide a result for the user', (t) => {
  const { root, write } = fixture(t),
    s = state([
      sample('one', { stage: '불합격' }),
      sample('dup', { stage: '불합격' }),
      sample('dup', { stage: '불합격' }),
    ])
  write('a.json', batch({ resultDetails: [detail('one'), detail('dup')] }))
  write('b.json', batch({ resultDetails: [detail('one', '면접')] }))
  const r = consumeImports(root, s)
  assert.equal(r.changed, false)
  assert.equal(r.state, s)
  assert.equal(r.updated, 0)
})

test('dated application corrections are guarded, replayable and retain unrelated dates and full history', (t) => {
  const { root, write } = fixture(t)
  const first = sample('a', {
    stage: '불합격',
    closedAt: '2022-07-03',
    deadline: '2022-07-01',
    history: [{ stage: '서류 검토', at: '2022-07-02T12:00:00Z' }],
  })
  const second = sample('b', { stage: '면접', appliedAt: '2021-06-01', deadline: '2021-06-30' })
  const apply = (id, expectedAppliedAt, appliedAt) => ({
    id,
    expectedCompany: '테스트 회사',
    expectedAppliedAt,
    appliedAt,
  })
  const s = state([first, second])
  const f = write(
    'dates.json',
    batch({ applicationDates: [apply('a', null, '2022-07-01'), apply('b', '2021-06-01', '2021-06-03')] }),
  )
  const r = consumeImports(root, s)
  assert.deepEqual(r.errors, [])
  assert.equal(r.corrected, 2)
  assert.equal(r.updated, 0)
  assert.deepEqual(r.state.jobs, [
    { ...first, appliedAt: '2022-07-01' },
    { ...second, appliedAt: '2021-06-03' },
  ])
  assert.deepEqual(s.jobs, [first, second])
  const replay = consumeImports(root, r.state)
  assert.equal(replay.corrected, 0)
  assert.deepEqual(replay.commit(), [])
  assert.ok(fs.existsSync(f + '.done'))
})
test('conflicts and stale or absent targets keep the original queue and existing records', (t) => {
  const { root, write } = fixture(t)
  const row = sample('a', { appliedAt: '2021-05-02', closedAt: '2021-06-01' })
  const s = state([row])
  const valid = {
    id: 'a',
    expectedCompany: row.company,
    expectedAppliedAt: row.appliedAt,
    appliedAt: '2021-05-03',
  }
  const files = [
    { ...valid, appliedAt: '2021-05-04' },
    valid,
    { ...valid, expectedAppliedAt: null },
    { ...valid, expectedCompany: '다른 회사' },
    { ...valid, id: 'missing' },
    { ...valid, appliedAt: '2021-07-01' },
    { ...valid, appliedAt: '2021-02-29' },
  ].map((item, i) => write('date-' + i + '.json', batch({ applicationDates: [item] })))
  const r = consumeImports(root, s)
  assert.equal(r.state, s)
  assert.equal(r.changed, false)
  assert.equal(r.errors.length, files.length)
  assert.deepEqual(r.commit(), [])
  assert.ok(files.every((f) => fs.existsSync(f)))
})
