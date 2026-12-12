const test = require('node:test')
const assert = require('node:assert/strict')
const {
  normalizeDecisions,
  isCommitted,
  decisionOf,
  reviewCandidates,
  decideJob,
} = require('../electron/decisions.cjs')
const now = '2026-12-13T10:00:00Z'
const make = (id, stage = '관심 기업', more = {}) => ({
  id,
  company: '예시 ' + id,
  role: '개발자',
  stage,
  url: 'https://example.org/jobs/' + id,
  notes: '원래 메모',
  ...more,
})

test('기존 관심 자료를 다시 검토하고 실제 지원 기록과 문서·일정 참조는 그대로 보존한다', () => {
  const old = make('old', '관심 공고', {
    history: [{ stage: '관심 공고', at: now }],
    notion: 'https://example.org/ref',
  })
  const active = [
    '서류 작성',
    '작성 중',
    '지원 완료',
    '서류 검토',
    '전형 진행',
    '면접',
    '과제',
    '서류 탈락',
    '면접 탈락',
    '포기',
  ].map((stage, i) => make('used' + i, stage))
  const archived = make('archived', '관심 기업', { archived: true })
  const manual = make('manual', '관심 기업', { decision: 'accepted' })
  const state = {
    jobs: [old, ...active, archived, manual],
    docs: [{ jobId: old.id }],
    events: [{ jobId: old.id }],
    dismissed: [],
  }
  const baseline = structuredClone(state)
  const out = normalizeDecisions(state)
  assert.ok(out.changed)
  assert.deepEqual(state, baseline)
  assert.deepEqual(out.jobs[0], { ...old, stage: '검토 전', decision: 'pending' })
  assert.equal(out.jobs[0].history, old.history)
  for (let i = 0; i < active.length; i++) {
    assert.equal(out.jobs[i + 1], active[i])
    assert.ok(isCommitted(active[i]))
  }
  assert.equal(out.jobs.at(-1).stage, '서류 작성')
  assert.deepEqual(
    reviewCandidates({ ...state, jobs: out.jobs }).pending.map((j) => j.id),
    ['old'],
  )
  assert.deepEqual(
    reviewCandidates({ ...state, jobs: out.jobs }).archived.map((j) => j.id),
    ['archived'],
  )
  assert.equal(normalizeDecisions({ jobs: out.jobs }).jobs, out.jobs)
  assert.equal(normalizeDecisions({ jobs: out.jobs }).changed, false)
})

test('새 추천과 이미 저장한 추천은 한 번 표시하고 명시 결정에서만 지원을 시작한다', () => {
  const old = make('saved', '검토 전', { decision: 'pending', history: [{ stage: '관심 기업', at: now }] })
  const duplicate = { ...old, id: 'scraped', url: old.url + '?utm_source=a', notes: '새로 수집한 설명' }
  const fresh = make('fresh')
  const seen = make('submitted', '지원 완료')
  const hidden = make('hidden')
  const state = {
    jobs: [old, seen],
    scan: { found: [duplicate, fresh, { ...seen, id: 'again' }, hidden] },
    dismissed: [hidden.url],
    docs: [{ id: 'doc', jobId: old.id }],
  }
  const baseline = structuredClone(state)
  assert.deepEqual(
    reviewCandidates(state).pending.map((j) => j.id),
    [old.id, fresh.id],
  )
  const no = decideJob(state, { id: duplicate.id, decision: 'rejected' }, now)
  assert.equal(no.job.id, old.id)
  assert.equal(no.job.notes, old.notes)
  assert.equal(no.job.history, old.history)
  const declined = { ...state, ...no.changes }
  assert.equal(isCommitted(no.job), false)
  assert.deepEqual(
    reviewCandidates(declined).rejected.map((j) => j.id),
    [old.id],
  )
  assert.deepEqual(
    reviewCandidates(declined).pending.map((j) => j.id),
    [fresh.id],
  )
  const restored = decideJob(declined, { id: old.id, decision: 'pending' }, now)
  const reconsidered = { ...declined, ...restored.changes }
  assert.deepEqual(
    reviewCandidates(reconsidered).pending.map((j) => j.id),
    [old.id, fresh.id],
  )
  assert.equal(restored.job.history, old.history)
  const yes = decideJob(reconsidered, { id: old.id, decision: 'accepted' }, now)
  assert.equal(yes.job.stage, '서류 작성')
  assert.equal(yes.job.decisionAt, now)
  assert.equal(yes.job.history[0].stage, '서류 작성')
  assert.ok(yes.job.history.some((h) => h.stage === '관심 기업'))
  const after = { ...reconsidered, ...yes.changes }
  assert.equal(after.docs[0].jobId, yes.job.id)
  assert.equal(after.jobs.length, 2)
  assert.equal(decisionOf(yes.job), 'accepted')
  assert.deepEqual(decideJob(after, { id: old.id, decision: 'accepted' }).changes, {})
  assert.throws(() => decideJob(after, { id: old.id, decision: 'rejected' }), /지원 관리/)
  assert.throws(() => decideJob(after, { id: 'invalid', decision: 'accepted' }), /다시 선택/)
  assert.deepEqual(state, baseline)
})

test('공고 원문이 없는 노션 기록도 각각 검토하고 거절한 수집 추천을 다시 수집해도 되살리지 않는다', () => {
  const local = make('local', '관심 기업', { url: '' }),
    other = make('other', '관심 기업', { url: '' })
  const fresh = make('fresh'),
    state = { jobs: [local, other], scan: { found: [fresh] }, dismissed: [] }
  const no = decideJob(state, { id: fresh.id, decision: 'rejected' }, now)
  const next = { ...state, ...no.changes, scan: { found: [{ ...fresh, id: 'next' }] } }
  assert.deepEqual(
    reviewCandidates(next).pending.map((j) => j.id),
    ['local', 'other'],
  )
  assert.equal(reviewCandidates(next).rejected[0].id, fresh.id)
})

test('채용 목록 주소를 공유하는 다른 직무의 검토 여부를 덮어쓰지 않는다', () => {
  const sent = make('done', '지원 완료', {
    url: 'https://example.org/careers',
    company: '같은 회사',
    role: '기획자',
  })
  const review = make('next', '관심 기업', {
    url: 'https://example.org/careers?utm_source=notion',
    company: '같은 회사',
    role: '개발자',
  })
  const state = { jobs: [sent], scan: { found: [review] }, dismissed: [] }
  assert.deepEqual(reviewCandidates(state).pending, [review])
  const out = decideJob(state, { id: review.id, decision: 'rejected' }, now)
  assert.equal(out.job.id, 'next')
  assert.equal(out.changes.jobs[1], sent)
})
