const test = require('node:test')
const assert = require('node:assert/strict')
const { initial } = require('../electron/library.cjs')
const { reviewGroups, fitSummary } = require('../src/review.ts')

test('추천은 오늘 남은 시간부터 정렬하고 마감과 미정을 분리한다', () => {
  const today = '2026-12-17'
  const jobs = [
    ['과거', '2025-12-07'],
    ['미정', ''],
    ['일주일 뒤', '2026-12-24'],
    ['다음 달', '2027-01-02'],
    ['오늘', today],
    ['오후', today, '15:10'],
    ['방금', today, '15:00'],
  ].map(([company, deadline, time]) => ({ id: company, company, deadline, time, role: '개발' }))
  const get = (sort) =>
    reviewGroups(jobs, sort, ['미정'], today, '15:00').map(([label, rows]) => [
      label,
      rows.map((j) => j.company),
    ])
  assert.deepEqual(get('마감일순'), [
    ['오늘 마감', ['오후', '오늘']],
    ['7일 이내 마감', ['일주일 뒤']],
    ['이후 마감', ['다음 달']],
    ['마감일 미정', ['미정']],
    ['마감된 공고', ['방금', '과거']],
  ])
  assert.deepEqual(get('새 공고 먼저')[0], ['읽지 않은 공고', ['미정']])
  jobs[3].priority = '우선 지원'
  assert.deepEqual(get('추천순')[0], ['잘 맞는 공고', ['다음 달']])
})
test('추천 근거는 지원 조언, 쓰레기통, 과거 버전과 구분한다', () => {
  const state = initial()
  state.docs = [
    { title: '원본', kind: '이력서', versions: [{ text: 'Next.js' }, { text: 'React' }] },
    { title: '이전', kind: '경험', trashedAt: '2026-01-01', versions: [{ text: 'Next.js' }] },
  ]
  const job = {
    role: '프론트엔드',
    notes:
      'React와 Next.js로 웹을 개선합니다.<br />학사 요건이 있습니다.\n## 지원 준비\n**TypeScript** 사례를 보여주세요.',
  }
  const result = fitSummary(job, state)
  assert.deepEqual(result.preferences, ['React', 'Next.js'])
  assert.deepEqual(result.source, { title: '원본', terms: ['React'] })
  assert.equal(result.caution, '학사 요건이 있습니다.')
  assert.equal(result.resume, 'TypeScript 사례를 보여주세요.')
  assert.equal(fitSummary({ ...job, notes: 'React Native' }, state).preferences.length, 0)
})
