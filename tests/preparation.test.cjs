const test = require('node:test'),
  assert = require('node:assert/strict')
const { relevantDocuments, preparationPrompt, existingPreparationDoc } = require('../src/knowledge.ts')
const job = {
  id: 'j',
  company: '예시 회사',
  role: '웹 제품 개발',
  url: 'https://company.example.org',
  notes: '제품 팀의 사용자 경험',
}
const baseDoc = (n, extra = {}) => ({
  id: 'd' + n,
  title: '문서 ' + n,
  kind: '기타',
  updatedAt: '2026-12-' + String(n).padStart(2, '0'),
  versions: [{ text: '특별한 주제 ' + n }],
  ...extra,
})
const state = {
  docs: Array.from({ length: 13 }, (_, i) => baseDoc(i + 1)),
  settings: { goal: '제품 팀에서 일하기' },
  profile: { strengths: '리뷰', preferences: '리서치', avoid: '파견', lessons: '가설 검증' },
}
test('추천 목록 밖의 선택 문서도 질문을 바꾸면 계속 표시하고 해제할 수 있다', () => {
  const docs = state.docs.map((d, i) => (i === 0 ? { ...d, title: '실험 설계 성과' } : d))
  const s = { ...state, docs }
  assert.ok(relevantDocuments(s, job, '실험 설계 성과').some((x) => x.doc.id === 'd1'))
  assert.ok(!relevantDocuments(s, job, '바뀐 조건').some((x) => x.doc.id === 'd1'))
  assert.ok(relevantDocuments(s, job, '바뀐 조건', '', ['d1']).some((x) => x.doc.id === 'd1'))
})
test('사용자가 선택한 최신 본문만 프롬프트에 넣고 삭제한 자료와 빈 버전은 배제한다', () => {
  const docs = [
    baseDoc(1, { versions: [{ text: '이전 본문' }, { text: '최신 사실' }] }),
    baseDoc(2, { trashedAt: '2026-01-01', versions: [{ text: '폐기한 자료' }] }),
    baseDoc(3, { versions: [] }),
    baseDoc(4, { title: '선택하지 않은 자료', versions: [{ text: '읽지 않을 자료' }] }),
  ]
  const s = { ...state, docs }
  const prompt = preparationPrompt(s, job, '문항입니다.', '자기소개서', ['d1', 'd2', 'd3'])
  assert.match(prompt, /문서 1, v2/)
  assert.match(prompt, /최신 사실/)
  assert.doesNotMatch(prompt, /이전 본문|폐기한 자료|읽지 않을 자료|선택하지 않은 자료/)
  assert.match(prompt, /원하는 조건: 리서치/)
  assert.match(prompt, /이번 공고/)
  assert.throws(() => preparationPrompt(s, job, '문항입니다.', '이력서', ['d2', 'd3']))
})
test('저장한 초안을 다시 열 때 원래 문서와 다른 회사 문서는 포함하지 않는다', () => {
  const mark = { text: '같은 답변', label: '맞춤 지원 초안' }
  const doc = baseDoc(4, { jobId: job.id, kind: '자기소개서', versions: [mark, { text: '편집한 답변' }] })
  const all = [
    baseDoc(1, { jobId: 'others', kind: '자기소개서', versions: [mark] }),
    baseDoc(2, { jobId: job.id, kind: '자기소개서', versions: [{ text: '같은 답변' }] }),
    doc,
  ]
  assert.equal(existingPreparationDoc(all, job.id, '자기소개서', '같은 답변')?.id, doc.id)
  assert.equal(existingPreparationDoc(all, job.id, '이력서', '같은 답변'), undefined)
})

test('제출 후의 회사용 초안은 편집 가능한 문서로 보관하고 원래 공고 ID로 중복을 찾는다', () => {
  const { preparationDestination } = require('../src/knowledge.ts')
  for (const stage of ['지원 완료', '면접', '불합격', '합격', '포기']) {
    const target = preparationDestination({ ...job, stage })
    assert.equal(target.jobId, undefined)
    assert.equal(target.company, job.company)
    const doc = baseDoc(1, {
      ...target,
      kind: '이력서',
      versions: [{ text: '새 텍스트', label: '맞춤 지원 초안' }],
    })
    assert.equal(existingPreparationDoc([doc], job.id, '이력서', '새 텍스트'), doc)
  }
  assert.equal(preparationDestination({ ...job, stage: '서류 작성' }).jobId, job.id)
})

test('회사 기준 비교에는 정확한 원문 인용과 명시된 지원 기준을 사용하고 다른 개인 자료는 제외한다', () => {
  const { comparisonMaterials, comparisonMarkdown } = require('../src/knowledge.ts')
  const official = {
    kind: 'official',
    url: 'https://company.example.org/culture',
    topic: '문화',
    quote: '주마다 코드 리뷰를 합니다.',
  }
  const deep = {
    kind: 'review',
    verified: true,
    url: 'https://www.teamblind.com/review/1',
    quote: '개인 경험을 공개합니다.',
  }
  const unverified = {
    verified: false,
    url: 'https://fake.example.org/',
    quote: '미검증된 비밀 문장',
    text: '잘못된 요약',
  }
  const data = { facts: [official], deep: { facts: [deep, unverified] } }
  const s = {
    ...state,
    docs: [baseDoc(1, { versions: [{ text: '이력서 원문 보안 정보' }] })],
    coach: { chat: '개인 대화' },
  }
  const input = comparisonMaterials(s, job, data)
  assert.equal(input.sources.length, 2)
  assert.match(input.prompt, /이전 지원에서 배운 점/)
  assert.doesNotMatch(input.prompt, /개인 대화|이력서 원문 보안 정보|잘못된 요약|미검증된 비밀/)
  const output = comparisonMarkdown(
    JSON.stringify({
      matches: [
        { text: '업무의 근거', sources: ['S1'] },
        { text: '가짜 근거 설명', sources: ['S700'] },
      ],
      unknowns: ['평가는 https://fake.example.org 확인'],
      questions: ['실제 사례를 들을 수 있나요?'],
    }),
    input,
  )
  assert.match(output, /https:\/\/company.example.org\/culture/)
  assert.doesNotMatch(output, /가짜 근거 설명|fake.example/)
  assert.match(output, /면접에서 확인할 질문/)
  assert.throws(() => comparisonMarkdown('not json', input))
})
