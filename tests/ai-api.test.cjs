const test = require('node:test')
const assert = require('node:assert/strict')
const { chat, listModels } = require('../electron/ai-api.cjs')
const { aiChoice, coachAction } = require('../electron/coach.cjs')

const keys = { get: (id) => (id === 'xai' ? 'xai-secret' : '') }
const turns = [{ role: 'user', text: '질문' }]
const models = {
  data: [
    { id: 'grok-imagine-image', created: 9 },
    { id: 'grok-9-mini', created: 8 },
    { id: 'grok-8', created: 7 },
    { id: 'grok-7', created: 6 },
  ],
}

test('저장한 키로 모델 목록을 읽고 고르지 않으면 최신 기본 모델로 답을 받는다', async () => {
  const calls = []
  const fetcher = async (url, options) => {
    calls.push([url, options])
    return Response.json(
      url.endsWith('/models')
        ? models
        : { choices: [{ message: { content: ' 답변 ' }, finish_reason: 'length' }] },
    )
  }
  assert.deepEqual(
    (await listModels('xai', keys, fetcher)).map((m) => m.id),
    ['grok-9-mini', 'grok-8', 'grok-7'],
  )
  const reply = await chat('xai', { keys, model: '', system: '규칙', turns, fetcher })
  assert.deepEqual(reply, { text: '답변', model: 'grok-8', cut: true })
  const [url, options] = calls.at(-1)
  assert.equal(url, 'https://api.x.ai/v1/chat/completions')
  assert.equal(options.headers.authorization, 'Bearer xai-secret')
  assert.deepEqual(
    JSON.parse(options.body).messages.map((m) => m.role),
    ['system', 'user'],
  )
})

test('키가 없거나 거절되면 키를 드러내지 않고 다음 행동을 안내한다', async () => {
  await assert.rejects(chat('openai', { keys, model: 'x', system: '', turns }), /OpenAI API 키를 먼저 저장/)
  const answer = (status, text) => async () => new Response(text, { status })
  const send = (fetcher) => chat('xai', { keys, model: 'grok-8', system: '', turns, fetcher })
  await assert.rejects(
    send(answer(401, 'bad xai-secret')),
    (e) => /거절/.test(e.message) && !/secret/.test(e.message),
  )
  await assert.rejects(send(answer(429, '')), /한도/)
  await assert.rejects(send(answer(200, '<html>')), /읽지 못했습니다/)
  await assert.rejects(
    send(async () => {
      throw TypeError('fetch failed')
    }),
    /연결하지 못했습니다/,
  )
  assert.equal(aiChoice('', { aiProvider: 'xai', aiModels: { xai: 'grok-8' } }).model, 'grok-8')
  await assert.rejects(
    coachAction('ask', { provider: 'gemini', prompt: '질문' }, {}, keys),
    /Gemini API 키/,
  )
})

test('웹 검색이 없는 연결로는 회사 공개 자료를 조사하지 않는다', async () => {
  const { createResearch } = require('../electron/company-research.cjs')
  const root = require('node:fs').mkdtempSync(
    require('node:path').join(require('node:os').tmpdir(), 'moa-'),
  )
  await assert.rejects(
    createResearch(root, {}).run({ company: '예시', deep: true, provider: 'xai' }),
    /웹 검색/,
  )
})
