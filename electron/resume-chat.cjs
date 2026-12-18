'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { ask, redact } = require('./coach.cjs')

// The same principles file ships in skills/moa-resume so external agents follow identical rules.
let principlesCache = ''
function principles() {
  if (principlesCache) return principlesCache
  try {
    principlesCache = fs.readFileSync(
      path.join(__dirname, '..', 'skills', 'moa-resume', 'principles.md'),
      'utf8',
    )
  } catch {
    principlesCache = '없는 경력이나 수치를 만들지 말고, 사용자가 직접 쓴 문장은 제안만 하세요.'
  }
  return principlesCache
}

const PROTOCOL = `## 모아 작업실에서 답하는 방법

- 먼저 한국어로 짧게 답합니다. 질문에는 답만 하고, 고칠 내용이 있으면 무엇을 왜 바꾸는지 두세 문장으로 설명합니다.
- 이력서를 고칠 때는 답 끝에 아래 형식의 코드 블록을 하나만 붙입니다. 모아가 이 블록을 읽어 사용자가 한 건씩 적용하거나 건너뛸 수 있게 보여 줍니다.

\`\`\`moa-edits
[
  { "find": "현재 초안에 있는 문장을 한 글자도 바꾸지 않고 그대로", "replace": "바꿀 문장", "reason": "바꾸는 이유 한 줄" }
]
\`\`\`

- find는 현재 초안에 정확히 한 번 나오는 부분이어야 합니다. 겹치지 않게 문단이나 문장 단위로 잡습니다.
- 새 내용을 덧붙일 때는 바로 앞 문장을 find로 잡고, replace에 그 문장과 새 내용을 함께 씁니다.
- 초안 전체를 새로 써야 할 때만 { "all": true, "replace": "새 초안 전체", "reason": "..." } 한 건을 보냅니다.
- 고칠 것이 없거나 질문에만 답할 때는 코드 블록을 붙이지 않습니다.
- 수정안은 마크다운 초안의 형식(제목 #, 목록 -)을 유지합니다.`

const LIMITS = { anthropic: 400000, codex: 60000, claude: 60000 }

function material({ document, job }) {
  const parts = []
  if (job && (job.company || job.role || job.posting)) {
    parts.push(
      '<채용공고>\n' +
        [job.company && '회사: ' + job.company, job.role && '직무: ' + job.role, job.posting]
          .filter(Boolean)
          .join('\n') +
        '\n</채용공고>',
    )
  }
  parts.push(
    '<현재초안 제목="' +
      String(document?.title || '이력서').replace(/"/g, "'") +
      '">\n' +
      String(document?.text || '') +
      '\n</현재초안>',
  )
  return redact(parts.join('\n\n'))
}

// Keep the newest turns that fit. The first user turn always carries the current draft.
function fitHistory(messages, room) {
  const clean = (messages || [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && String(m.text || '').trim())
    .map((m) => ({ role: m.role, text: redact(String(m.text)) }))
  const kept = []
  let used = 0
  for (let i = clean.length - 1; i >= 0; i--) {
    used += clean[i].text.length
    if (used > room && kept.length) break
    kept.unshift(clean[i])
  }
  while (kept.length && kept[0].role !== 'user') kept.shift()
  if (!kept.length || kept[kept.length - 1].role !== 'user') throw Error('보낼 메시지를 입력해 주세요.')
  return kept
}

function anthropicError(error, Anthropic) {
  if (error instanceof Anthropic.AuthenticationError)
    return Error('API 키가 거절되었습니다. 설정에서 키를 다시 저장해 주세요.')
  if (error instanceof Anthropic.PermissionDeniedError)
    return Error('이 API 키로는 선택한 모델을 사용할 수 없습니다. 설정에서 모델을 확인해 주세요.')
  if (error instanceof Anthropic.NotFoundError)
    return Error('선택한 모델을 찾지 못했습니다. 설정에서 모델 목록을 다시 불러와 주세요.')
  if (error instanceof Anthropic.RateLimitError)
    return Error('API 사용 한도에 닿았습니다. 잠시 뒤에 다시 시도해 주세요.')
  if (error instanceof Anthropic.BadRequestError) {
    if (/credit|balance|billing/i.test(error.message))
      return Error('Anthropic Console에서 결제 잔액을 확인해 주세요.')
    return Error('요청을 처리하지 못했습니다. 대화를 줄이거나 다른 모델로 다시 시도해 주세요.')
  }
  if (error instanceof Anthropic.APIConnectionError)
    return Error('Anthropic API에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.')
  if (error instanceof Anthropic.APIError)
    return Error('Anthropic API에서 오류가 났습니다. 잠시 뒤에 다시 시도해 주세요.')
  return Error('모델에서 응답을 받지 못했습니다.')
}

function client(keys) {
  const key = keys.get('anthropic')
  if (!key) throw Error('설정의 AI 연결에서 Anthropic API 키를 먼저 저장해 주세요.')
  const Anthropic = require('@anthropic-ai/sdk')
  return { api: new Anthropic({ apiKey: key, maxRetries: 2, timeout: 300000 }), Anthropic }
}

async function anthropicModels(keys) {
  const { api, Anthropic } = client(keys)
  try {
    const models = []
    for await (const info of api.models.list({ limit: 100 })) {
      if (/^claude-/.test(info.id)) models.push({ id: info.id, name: info.display_name || info.id })
      if (models.length >= 40) break
    }
    return models
  } catch (error) {
    throw anthropicError(error, Anthropic)
  }
}

async function askAnthropic(keys, model, system, turns) {
  const { api, Anthropic } = client(keys)
  try {
    let chosen = model
    if (!chosen) {
      const list = await anthropicModels(keys)
      if (!list.length) throw Error('사용할 수 있는 모델이 없습니다. 설정에서 모델을 선택해 주세요.')
      chosen = list[0].id
    }
    const message = await api.messages
      .stream({
        model: chosen,
        max_tokens: 16000,
        system,
        messages: turns.map((t) => ({ role: t.role, content: t.text })),
      })
      .finalMessage()
    if (message.stop_reason === 'refusal')
      throw Error('모델이 이 요청에 답하지 않았습니다. 질문을 바꿔 다시 시도해 주세요.')
    const text = message.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('')
      .trim()
    if (!text) throw Error('모델에서 빈 답을 받았습니다. 다시 시도해 주세요.')
    return { text, model: chosen, cut: message.stop_reason === 'max_tokens' }
  } catch (error) {
    if (error instanceof Anthropic.APIError || error instanceof Anthropic.APIConnectionError)
      throw anthropicError(error, Anthropic)
    throw error
  }
}

async function resumeChat(payload, settings, keys) {
  const provider = payload?.provider
  if (!['anthropic', 'codex', 'claude'].includes(provider)) throw Error('지원하는 AI 연결을 선택해 주세요.')
  const model = String(payload?.model || settings?.aiModels?.[provider] || '').trim()
  if (model && !/^[a-zA-Z0-9][a-zA-Z0-9._:/[\]-]{0,127}$/.test(model))
    throw Error('설정에서 모델 ID를 확인해 주세요.')
  const context = material(payload || {})
  const system = principles() + '\n\n' + PROTOCOL
  const room = LIMITS[provider] - context.length - (provider === 'anthropic' ? 0 : system.length)
  if (room < 2000) throw Error('이력서와 공고가 너무 깁니다. 공고를 줄이거나 다른 연결을 선택해 주세요.')
  const turns = fitHistory(payload.messages, room)
  // Put the current draft into the latest user turn so the model always edits the newest text.
  const last = turns[turns.length - 1]
  turns[turns.length - 1] = { role: 'user', text: context + '\n\n<요청>\n' + last.text + '\n</요청>' }
  if (provider === 'anthropic') return askAnthropic(keys, model, system, turns)
  const transcript = turns.map((t) => (t.role === 'user' ? '사용자: ' : '모아 AI: ') + t.text).join('\n\n')
  const text = await ask(provider, system + '\n\n## 대화\n\n' + transcript + '\n\n모아 AI:', { model })
  return { text, model, cut: false }
}

module.exports = { resumeChat, anthropicModels, fitHistory, material, PROTOCOL, principles }
