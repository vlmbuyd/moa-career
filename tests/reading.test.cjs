const test = require('node:test')
const assert = require('node:assert/strict')
const { parseQA, plainLength, lengthLimit, postingFacts } = require('../src/reading.ts')

test('자기소개서의 지문과 답변을 문항별로 나누고 다른 글은 그대로 둔다', () => {
  const text = [
    '## 지문 1',
    '',
    '지원한 이유를 적어 주세요. (최대 700자)',
    '',
    '- 경험과 연결해 주세요.',
    '',
    '### 답변 1',
    '',
    '첫 문단입니다.',
    '',
    '둘째 문단입니다.',
    '## 지문 2',
    '',
    '협업 경험을 적어 주세요.',
    '',
    '### 답변 2',
    '',
    '**굵게** 쓴 답변',
  ].join('\n')
  const qa = parseQA(text)
  assert.equal(qa.items.length, 2)
  assert.equal(qa.items[0].question, '지문 1')
  assert.equal(qa.items[0].answerLabel, '답변 1')
  assert.match(qa.items[0].prompt, /경험과 연결/)
  assert.equal(qa.items[0].answer, '첫 문단입니다.\n\n둘째 문단입니다.')
  assert.equal(lengthLimit(qa.items[0].prompt), 700)
  assert.equal(lengthLimit(qa.items[1].prompt), undefined)
  assert.deepEqual(plainLength(qa.items[1].answer), { withSpaces: 7, withoutSpaces: 5 })
  assert.equal(parseQA('## 지원 동기\n\n본문\n\n## 협업 경험\n\n본문'), null)
  assert.equal(parseQA('# 이력서\n\n## 경험'), null)
  assert.equal(parseQA('## 문항 1. 지원 동기\n\n질문\n\n## 답변\n\n내용').items[0].n, '1')
})

test('공고 글에 있는 일정, 전형 절차, 제출 서류만 그 문장 그대로 꺼낸다', () => {
  const notes = [
    '## 하는 일',
    '- 화면 개발',
    '## 전형 절차',
    '서류 전형 → 과제 전형 → 직무 인터뷰',
    '## 제출 서류',
    '- 이력서 (필수)',
    '- 포트폴리오 (선택)',
    '## 접수 기간',
    '- 2027.01.01 23:59까지',
    '## 근무 조건',
    '- 근무지: 서울',
  ].join('\n')
  const facts = postingFacts(notes)
  assert.deepEqual(
    facts.map((f) => f.kind),
    ['process', 'schedule', 'documents', 'conditions'],
  )
  assert.deepEqual(facts[0].steps, ['서류 전형', '과제 전형', '직무 인터뷰'])
  assert.deepEqual(facts[2].lines, ['이력서 (필수)', '포트폴리오 (선택)'])
  assert.equal(facts[1].title, '접수 기간')
  assert.deepEqual(postingFacts('## 하는 일\n- 화면 개발\n## 자격 요건\n- React'), [])
  assert.deepEqual(
    postingFacts('[채용 절차]\n1. 서류\n2. 면접\n\n[제출서류]\n- 이력서').map((f) => f.kind),
    ['process', 'documents'],
  )
})
