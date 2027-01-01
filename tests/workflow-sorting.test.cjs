const test = require('node:test')
const assert = require('node:assert/strict')
const {
  matchesTab,
  groupFilter,
  sortOptions,
  sortApplications,
  recordedDate,
} = require('../src/workflow.ts')
const clock = new Date(2026, 11, 12, 10, 30)
const job = (id, stage, other = {}) => ({ id, company: id, role: '개발자', stage, deadline: '', ...other })
const order = (entries, tab, sort) =>
  sortApplications(
    entries.filter((j) => matchesTab(j, tab)),
    tab,
    sort,
    clock,
  ).map((j) => j.id)

test('기본 탭은 진행 중인 지원만 보여주며 예전 전체·결과 깊은 링크도 동작한다', () => {
  const rows = [
    job('예정', '서류 작성'),
    job('검토', '검토 전', { decision: 'pending' }),
    job('제외', '검토 전', { decision: 'rejected' }),
    job('과거', '면접 탈락'),
    job('진행', '서류 검토'),
    job('숨김', '면접', { archived: true }),
    job('보관추천', '관심 기업', { archived: true }),
  ]
  assert.equal(groupFilter(), '진행 중')
  assert.equal(groupFilter('전체'), '진행 중')
  assert.equal(groupFilter('지난 결과'), '결과 기록')
  assert.deepEqual(
    rows.filter((j) => matchesTab(j, groupFilter())).map((j) => j.id),
    ['예정', '진행'],
  )
  assert.deepEqual(
    rows.filter((j) => matchesTab(j, '보관함')).map((j) => j.id),
    ['숨김'],
  )
})

test('진행 기본 순서는 다가오는 마감과 시각, 진행 전형, 미정·지난 마감 순서다', () => {
  const rows = [
    job('기한 지남', '작성 중', { deadline: '2026-12-12', time: '09:15' }),
    job('작성 미정', '서류 작성'),
    job('서류 검토', '지원 완료', { appliedAt: '2026-12-09' }),
    job('오늘 밤', '서류 작성', { deadline: '2026-12-12' }),
    job('내일', '작성 중', { deadline: '2026-12-13', time: '09:00' }),
    job('면접', '면접', { appliedAt: '2026-12-01' }),
    job('오늘 낮', '서류 작성', { deadline: '2026-12-12', time: '12:00' }),
    job('종료', '불합격', { deadline: '2026-12-14' }),
  ]
  const before = structuredClone(rows)
  assert.deepEqual(order(rows, '진행 중', sortOptions('진행 중')[0]), [
    '오늘 낮',
    '오늘 밤',
    '내일',
    '면접',
    '서류 검토',
    '작성 미정',
    '기한 지남',
  ])
  assert.deepEqual(order(rows, '작성 중', '마감일순'), [
    '기한 지남',
    '오늘 낮',
    '오늘 밤',
    '내일',
    '작성 미정',
  ])
  assert.deepEqual(rows, before)
})

test('지정한 마감 분이 시작되면 지나간 공고로, 날짜만 적은 공고는 그날 끝까지 예정으로 정렬한다', () => {
  const rows = [
    job('시각 지정', '서류 작성', { deadline: '2026-12-12', time: '10:30' }),
    job('날짜 지정', '서류 작성', { deadline: '2026-12-12' }),
    job('진행 전형', '면접'),
  ]
  for (const now of [new Date(2026, 11, 12, 10, 30, 30), new Date(2026, 11, 12, 23, 59, 59)]) {
    const ids = sortApplications(rows, '진행 중', '다가오는 일정순', now).map((j) => j.id)
    assert.deepEqual(ids, ['날짜 지정', '진행 전형', '시각 지정'])
  }
})

test('지난 결과는 실제 지원일로 정렬한다. 지원일이 비면 결과일만 대체하고 수집일과 마감일은 사용하지 않는다', () => {
  const past = job('작년 지원', '불합격', {
    appliedAt: '2025-12-07',
    closedAt: '2026-12-10',
    checked: '2026-12-12',
    deadline: '2028-12-31',
  })
  const current = job('올해 지원', '서류 탈락', { appliedAt: '2026-12-01', closedAt: '2026-12-06' })
  const onlyClosed = job('결과만 기록', '포기', { closedAt: '2026-08-20' })
  const unknown = job('일자 미상', '불합격', {
    checked: '2030-12-31',
    deadline: '2030-11-30',
    decisionAt: '2030-11-30',
    history: [{ stage: '불합격', at: '2030-10-10T01:02:03Z' }],
  })
  const input = [unknown, past, onlyClosed, current]
  assert.deepEqual(order(input, '결과 기록', sortOptions('결과 기록')[0]), [
    '올해 지원',
    '결과만 기록',
    '작년 지원',
    '일자 미상',
  ])
  assert.deepEqual(order(input, '결과 기록', '최근 결과일순'), [
    '작년 지원',
    '올해 지원',
    '결과만 기록',
    '일자 미상',
  ])
  assert.deepEqual(
    order(input, '결과 기록', '회사명순'),
    [...input.map((j) => j.company)].sort((a, b) => a.localeCompare(b, 'ko')),
  )
  assert.equal(recordedDate(onlyClosed, 'appliedAt'), '')
  assert.equal(recordedDate(unknown, 'closedAt'), '')
})

test('현재 단계의 명시된 날짜만 되살리고 이전 지원 주기와 날짜 수정 전 스냅샷은 제외한다', () => {
  const explicit = job('날짜', '합격', {
    history: [{ stage: '합격', at: '2026-04-02', appliedAt: '2025-12-07' }],
  })
  assert.equal(recordedDate(explicit, 'appliedAt'), '2025-12-07')
  assert.equal(
    recordedDate(
      { ...explicit, history: [{ stage: '합격', at: '2026-12-01' }, ...explicit.history] },
      'appliedAt',
    ),
    '',
  )
  assert.equal(recordedDate({ ...explicit, stage: '서류 작성' }, 'appliedAt'), '')
  assert.equal(
    recordedDate({ ...explicit, history: [{ ...explicit.history[0], beforeChange: true }] }, 'appliedAt'),
    '',
  )
  assert.equal(recordedDate(job('날짜', '합격', { appliedAt: '2025-02-30' }), 'appliedAt'), '')
})
