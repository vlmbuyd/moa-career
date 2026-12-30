'use strict'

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

// These services accept the same chat completions request. Keys are only sent to these fixed addresses.
const SERVICES = {
  xai: {
    name: 'xAI',
    base: 'https://api.x.ai/v1',
    usable: /^grok-/,
  },
  openai: {
    name: 'OpenAI',
    base: 'https://api.openai.com/v1',
    usable: /^(?:gpt-|o\d)/,
  },
  gemini: {
    name: 'Gemini',
    base: 'https://generativelanguage.googleapis.com/v1beta/openai',
    usable: /^gemini-/,
  },
}
const OTHER_USES =
  /image|imagine|video|vision|audio|realtime|voice|tts|transcri|speech|embed|search|instruct|moderation|live|robotics|computer|codex|build/

function serviceError(name, status, detail) {
  if (status === 401 || /api.?key/i.test(detail))
    return Error(name + ' API 키가 거절되었습니다. 설정에서 키를 다시 저장해 주세요.')
  if (status === 402 || /credit|balance|billing|insufficient_quota/i.test(detail))
    return Error(name + ' 계정의 결제 잔액을 확인해 주세요.')
  if (status === 403)
    return Error(
      '이 API 키로는 선택한 모델을 사용할 수 없습니다. ' + name + ' 계정의 권한을 확인해 주세요.',
    )
  if (status === 404)
    return Error('선택한 모델을 찾지 못했습니다. 설정에서 모델 목록을 다시 불러와 주세요.')
  if (status === 429) return Error(name + ' API 사용 한도에 닿았습니다. 잠시 뒤에 다시 시도해 주세요.')
  if (status >= 500) return Error(name + ' API에서 오류가 났습니다. 잠시 뒤에 다시 시도해 주세요.')
  return Error('요청을 처리하지 못했습니다. 대화를 줄이거나 다른 모델로 다시 시도해 주세요.')
}

async function request(provider, keys, route, body, fetcher = fetch) {
  const service = SERVICES[provider]
  const key = keys.get(provider)
  if (!key) throw Error('설정의 AI 연결에서 ' + service.name + ' API 키를 먼저 저장해 주세요.')
  let response
  try {
    response = await fetcher(service.base + route, {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: 'Bearer ' + key,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(300000),
    })
  } catch (error) {
    if (error?.name === 'TimeoutError')
      throw Error('답을 받는 데 너무 오래 걸렸습니다. 범위를 좁혀 다시 시도해 주세요.')
    throw Error(service.name + ' API에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.')
  }
  const text = await response.text().catch(() => '')
  if (!response.ok) throw serviceError(service.name, response.status, text.slice(0, 2000))
  try {
    return JSON.parse(text)
  } catch {
    throw Error(service.name + ' API의 답을 읽지 못했습니다. 잠시 뒤에 다시 시도해 주세요.')
  }
}

async function listModels(provider, keys, fetcher) {
  if (provider === 'anthropic') return anthropicModels(keys)
  const service = SERVICES[provider]
  if (!service) throw Error('지원하는 AI 연결을 선택해 주세요.')
  const { data } = await request(provider, keys, '/models', undefined, fetcher)
  return (Array.isArray(data) ? data : [])
    .map((m) => ({ id: String(m.id || '').replace(/^models\//, ''), created: Number(m.created) || 0 }))
    .filter((m) => service.usable.test(m.id) && !OTHER_USES.test(m.id))
    .sort((a, b) => b.created - a.created || b.id.localeCompare(a.id, 'en', { numeric: true }))
    .slice(0, 60)
    .map(({ id }) => ({ id, name: id }))
}

async function chat(provider, { keys, model, system, turns, fetcher }) {
  if (provider === 'anthropic') return askAnthropic(keys, model, system, turns)
  let chosen = model
  if (!chosen) {
    const list = await listModels(provider, keys, fetcher)
    // Prefer a full stable model over small, dated or preview variants when the user has not chosen one.
    chosen = (list.find((m) => !/mini|nano|lite|preview|exp|latest|\d{4}/.test(m.id)) || list[0])?.id
    if (!chosen) throw Error('사용할 수 있는 모델이 없습니다. 설정에서 모델을 선택해 주세요.')
  }
  const reply = await request(
    provider,
    keys,
    '/chat/completions',
    {
      model: chosen,
      messages: [
        { role: 'system', content: system },
        ...turns.map((t) => ({ role: t.role, content: t.text })),
      ],
    },
    fetcher,
  )
  const choice = reply.choices?.[0]
  if (choice?.finish_reason === 'content_filter' || choice?.message?.refusal)
    throw Error('모델이 이 요청에 답하지 않았습니다. 질문을 바꿔 다시 시도해 주세요.')
  const text = String(choice?.message?.content || '').trim()
  if (!text) throw Error('모델에서 빈 답을 받았습니다. 다시 시도해 주세요.')
  return { text, model: chosen, cut: choice.finish_reason === 'length' }
}

module.exports = { chat, listModels }
