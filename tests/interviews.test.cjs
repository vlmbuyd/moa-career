const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { library } = require('../electron/library.cjs')
const { reply, execute } = require('../electron/mcp.cjs')
const { parseInterview, recordInterview } = require('../electron/interviews.cjs')
const { resolveVersion } = require('../electron/documents.cjs')

const text =
  [
    '## 질문 1. 최근에 어떤 제품을 개발했나요?',
    '답변: 가상 메모 서비스입니다.',
    '피드백: 추적한 수치를 설명해 보세요.',
    '### 질문 2. 어떤 지표를 보셨나요?',
    '**답변**: 조회 시간입니다.',
    '피드백: 기준을 제시하세요.',
    '## 종합 피드백',
    '측정 기간이 빠졌습니다.',
    '## 다음 준비 사항',
    '- [ ] 지표 선정 근거 정리',
    '2. 리뷰 사례 다시 설명',
  ].join('\r\n') + '\r\n'
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-interviews-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const db = library(root)
  db.patch({
    jobs: [
      { id: 'a', company: '테스트 연구소', role: '웹 개발', stage: '면접' },
      { id: 'b', company: '가상 공방', role: '웹 개발', stage: '면접' },
    ],
  })
  return { root, db }
}
test('면접 결과에서 질문, 실제 답변, 질문별 의견, 다음 할 일을 분리한다', () => {
  const r = parseInterview(text)
  assert.equal(r.questions.length, 2)
  assert.equal(r.questions[0].question, '최근에 어떤 제품을 개발했나요?')
  assert.equal(r.questions[1].answer, '조회 시간입니다.')
  assert.equal(r.questions[1].feedback, '기준을 제시하세요.')
  assert.equal(r.feedback, '측정 기간이 빠졌습니다.')
  assert.deepEqual(r.nextSteps, ['지표 선정 근거 정리', '리뷰 사례 다시 설명'])
  assert.deepEqual(parseInterview('다른 형식으로 작성한 면접 기록입니다.'), {
    questions: [],
    feedback: '',
    nextSteps: [],
  })
  for (const value of ['', '\0', 'x'.repeat(150001)]) assert.throws(() => parseInterview(value))
})
test('기록 원문과 회사별 문서를 보존하고 같은 결과를 다시 가져와도 복제하지 않는다', async (t) => {
  const { root, db } = setup(t)
  const data = {
    jobId: 'a',
    kind: '기술',
    provider: 'Claude',
    text,
    feedback: '복습 때 정리한 내용',
    nextSteps: '답변 다시 녹음',
  }
  const one = recordInterview(root, db.get(), data)
  db.patch(one.changes)
  const item = db.get().interviews[0],
    doc = db.get().docs[0]
  assert.equal(item.jobId, 'a')
  assert.equal(item.feedback, data.feedback)
  assert.equal(item.raw, text)
  assert.deepEqual(item.nextSteps, ['답변 다시 녹음'])
  assert.equal(doc.company, '테스트 연구소')
  assert.equal(doc.jobId, 'a')
  assert.equal(doc.kind, '면접 기록')
  const view = await resolveVersion(root, doc.versions[0].file)
  assert.equal(fs.readFileSync(view, 'utf8'), doc.versions[0].text)
  assert.equal(fs.readFileSync(path.join(path.dirname(view), 'original.md'), 'utf8'), text)
  assert.match(doc.versions[0].text, /## 다음 준비 사항\n\n- \[ \] 답변 다시 녹음/)
  const dup = recordInterview(root, db.get(), { ...data, text: text.replace(/\r\n/g, '\n') })
  assert.equal(dup.duplicate, true)
  assert.equal(dup.id, one.id)
  const distinct = recordInterview(root, db.get(), { ...data, jobId: 'b' })
  assert.equal(distinct.duplicate, false)
  assert.equal(distinct.changes.interviews.length, 2)
  assert.throws(() => recordInterview(root, db.get(), { ...data, jobId: 'missing' }))
  assert.deepEqual(library(root).get().interviews[0], item)
})
test('MCP 음성 기록은 앱 수신 전까지 pending이며 재요청과 재수신을 안전하게 처리한다', (t) => {
  const { root, db } = setup(t)
  const params = { text, jobId: 'a', provider: 'ChatGPT', kind: '이력서' }
  const tools = reply(root, { jsonrpc: '2.0', id: 1, method: 'tools/list' }).result.tools
  assert.ok(tools.some((tool) => tool.name === 'moa_record_interview'))
  const submit = () => execute(root, 'moa_record_interview', params)
  assert.equal(submit().queued, true)
  submit()
  assert.equal(db.get().docs.length, 0)
  assert.equal(fs.readdirSync(path.join(root, 'inbox')).length, 2)
  const changes = db.receive()
  assert.deepEqual(Object.keys(changes).sort(), ['docs', 'interviews'])
  assert.equal(changes.interviews.length, 1)
  assert.equal(changes.docs.length, 1)
  assert.ok(submit().queued)
  assert.deepEqual(db.receive(), {})
  assert.equal(fs.readdirSync(path.join(root, 'inbox')).length, 0)
  assert.throws(() => execute(root, 'moa_record_interview', { text, provider: 'invalid' }))
})
test('공고가 보관되면 대기 중인 MCP 기록을 보존하고 다른 폴더로 옮기지 않는다', (t) => {
  const { root, db } = setup(t)
  const ticket = execute(root, 'moa_record_interview', { text, jobId: 'a' })
  db.patch({ jobs: db.get().jobs.map((j) => ({ ...j, archived: true })) })
  assert.deepEqual(db.receive(), {})
  const denied = path.join(root, 'inbox', ticket.requestId + '.json.blocked')
  assert.equal(JSON.parse(fs.readFileSync(denied, 'utf8')).data.text, text)
  assert.equal(db.get().interviews.length, 0)
})
