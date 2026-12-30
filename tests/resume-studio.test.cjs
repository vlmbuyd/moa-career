const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  parseReply,
  applyEdit,
  canApply,
  locate,
  wordDiff,
  readResumeFile,
  writeResumeFile,
} = require('../src/resume-edits.ts')
const { keyStore } = require('../electron/ai-keys.cjs')
const { resumeChat, fitHistory, material, principles } = require('../electron/resume-chat.cjs')

const draft = '# 이력서\n\n- SSE로 AI 응답을 받았습니다.\n- 팀 회의록을 정리했습니다.\n'

test('AI 답에서 설명과 수정안을 나누고 형식이 깨지면 알려 준다', () => {
  const reply =
    '두 번째 문장을 구체적으로 바꿨습니다.\n\n```moa-edits\n[{"find":"팀 회의록을 정리했습니다.","replace":"회의록 작성 시간을 줄였습니다.","reason":"결과가 보이도록"}]\n```'
  const parsed = parseReply(reply)
  assert.equal(parsed.text, '두 번째 문장을 구체적으로 바꿨습니다.')
  assert.equal(parsed.edits.length, 1)
  assert.equal(parsed.edits[0].reason, '결과가 보이도록')
  assert.equal(parsed.invalid, false)
  assert.equal(parseReply('질문에만 답합니다.').edits.length, 0)
  assert.equal(parseReply('설명\n```moa-edits\n[{oops\n```').invalid, true)
})

test('수정안은 초안에 정확히 한 번 나오는 곳에만 적용된다', () => {
  const edit = {
    id: '0',
    find: '팀 회의록을 정리했습니다.',
    replace: '회의록 작성 시간을 줄였습니다.',
    reason: '',
  }
  assert.ok(canApply(draft, edit))
  const next = applyEdit(draft, edit)
  assert.match(next, /회의록 작성 시간을 줄였습니다\./)
  assert.doesNotMatch(next, /팀 회의록을 정리했습니다/)
  assert.equal(canApply(next, edit), false)
  assert.throws(() => applyEdit(next, edit))
  // Repeated passages are ambiguous and stay untouched.
  assert.equal(locate('같은 문장. 같은 문장.', '같은 문장.'), null)
  // Line wraps and spacing drift still match the one passage.
  assert.deepEqual(locate('앞\nSSE로  AI 응답을\n받았습니다.', 'SSE로 AI 응답을 받았습니다.'), [2, 21])
  const all = { id: '1', find: '', replace: '# 새 초안', reason: '', all: true }
  assert.equal(applyEdit(draft, all), '# 새 초안')
  assert.equal(applyEdit('', { id: '2', find: '', replace: '첫 내용', reason: '' }), '첫 내용')
})

test('단어 단위 비교는 바뀐 부분만 표시한다', () => {
  const pieces = wordDiff('응답을 받았습니다.', '응답을 끊김 없이 받았습니다.')
  assert.deepEqual(
    pieces.filter((p) => p.op !== '=').map((p) => p.op + p.text),
    ['+끊김 없이 '],
  )
})

test('작업 파일은 front matter와 본문을 오가며 보존된다', () => {
  const file = writeResumeFile(
    { title: '토스플레이스 이력서', company: '토스플레이스', docId: 'doc-1', note: '공고: 결제 화면' },
    '# 이름\n\n본문',
  )
  assert.match(file, /^---\nformat: moa-resume\/1\n/)
  const back = readResumeFile(file)
  assert.equal(back.title, '토스플레이스 이력서')
  assert.equal(back.company, '토스플레이스')
  assert.equal(back.docId, 'doc-1')
  assert.equal(back.note, '공고: 결제 화면')
  assert.equal(back.body, '# 이름\n\n본문')
  assert.equal(readResumeFile('# 머리말 없는 파일').body, '# 머리말 없는 파일')
})

test('API 키는 암호화해 보관함 밖에 저장하고 끝 네 자리만 알려 준다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-keys-'))
  const fake = {
    available: true,
    isEncryptionAvailable() {
      return this.available
    },
    encryptString: (s) => Buffer.from('enc:' + s),
    decryptString: (b) => b.toString().replace(/^enc:/, ''),
  }
  const keys = keyStore(dir, fake)
  const secret = 'sk-ant-test-' + 'x'.repeat(30) + 'ab12'
  assert.equal(keys.status().anthropic.saved, false)
  assert.throws(() => keys.save('anthropic', 'not-a-key-but-long-enough-0000'), /sk-ant-/)
  assert.throws(() => keys.save('openai', secret), /sk-로 시작/)
  assert.throws(() => keys.save('xai', secret), /xai-/)
  assert.throws(() => keys.save('unknown', secret), /지원하지 않는/)
  const status = keys.save('anthropic', secret)
  assert.deepEqual(status.anthropic, { saved: true, hint: 'ab12' })
  assert.equal(JSON.stringify(status).includes(secret), false)
  const raw = fs.readFileSync(path.join(dir, 'ai-keys.json'), 'utf8')
  assert.equal(raw.includes(secret), false)
  assert.equal(keys.get('anthropic'), secret)
  keys.remove('anthropic')
  assert.equal(keys.get('anthropic'), '')
  fake.available = false
  assert.throws(() => keys.save('anthropic', secret), /키체인/)
})

test('이력서 대화는 연락처를 가리고 최신 초안을 마지막 요청에 붙인다', async () => {
  const text = material({
    document: { title: '이력서', text: '연락처 010-1234-5678, me@example.com' },
    job: { company: '토스플레이스', role: 'Frontend', posting: '결제 단말 화면' },
  })
  assert.match(text, /\[전화번호\]/)
  assert.match(text, /\[이메일\]/)
  assert.match(text, /<채용공고>[\s\S]*토스플레이스/)
  const turns = fitHistory(
    [
      { role: 'assistant', text: '먼저 나온 답' },
      { role: 'user', text: '가'.repeat(50) },
      { role: 'assistant', text: '나'.repeat(50) },
      { role: 'user', text: '마지막 요청' },
    ],
    70,
  )
  assert.deepEqual(
    turns.map((t) => t.role),
    ['user'],
  )
  assert.equal(turns[0].text, '마지막 요청')
  assert.match(principles(), /없는 경력/)
  await assert.rejects(resumeChat({ provider: 'unknown', messages: [] }, {}, null), /지원하는 AI 연결/)
  const noKey = { get: () => '' }
  await assert.rejects(
    resumeChat(
      { provider: 'anthropic', document: { text: 'a' }, messages: [{ role: 'user', text: '고쳐 줘' }] },
      {},
      noKey,
    ),
    /API 키/,
  )
})
