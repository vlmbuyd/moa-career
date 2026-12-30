'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

// API keys live outside the Library folder so backups, MCP clients and exports never see them.
// The renderer only learns whether a key is saved and its last four characters.
const PROVIDERS = ['anthropic', 'xai', 'openai', 'gemini']
const formats = {
  anthropic: [/^sk-ant-/, 'Anthropic Console에서 발급한 sk-ant-로 시작하는 키를 붙여 넣어 주세요.'],
  xai: [/^xai-/, 'xAI Console에서 발급한 xai-로 시작하는 키를 붙여 넣어 주세요.'],
  openai: [/^sk-(?!ant-)/, 'OpenAI에서 발급한 sk-로 시작하는 키를 붙여 넣어 주세요.'],
  gemini: [/^(?!sk-|xai-)/, 'Google AI Studio에서 발급한 Gemini API 키를 붙여 넣어 주세요.'],
}

function keyStore(dir, safeStorage) {
  const file = path.join(dir, 'ai-keys.json')
  const read = () => {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
      return raw && typeof raw === 'object' ? raw : {}
    } catch {
      return {}
    }
  }
  const write = (data) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const temp = file + '.' + randomUUID() + '.tmp'
    fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600, flag: 'wx' })
    fs.renameSync(temp, file)
  }
  const check = (provider) => {
    if (!PROVIDERS.includes(provider)) throw Error('지원하지 않는 AI 서비스입니다.')
  }
  return {
    status() {
      const data = read()
      const out = {}
      for (const id of PROVIDERS)
        out[id] = data[id] ? { saved: true, hint: data[id].hint || '' } : { saved: false, hint: '' }
      out.secure = safeStorage.isEncryptionAvailable()
      return out
    },
    save(provider, key) {
      check(provider)
      const value = String(key || '').trim()
      if (!/^[\x21-\x7e]{20,300}$/.test(value)) throw Error('API 키 형식을 확인해 주세요.')
      const [format, message] = formats[provider]
      if (!format.test(value)) throw Error(message)
      if (!safeStorage.isEncryptionAvailable())
        throw Error('이 컴퓨터의 키체인을 사용할 수 없어 API 키를 안전하게 저장하지 못했습니다.')
      const data = read()
      data[provider] = {
        secret: safeStorage.encryptString(value).toString('base64'),
        hint: value.slice(-4),
        savedAt: new Date().toISOString(),
      }
      write(data)
      return this.status()
    },
    remove(provider) {
      check(provider)
      const data = read()
      delete data[provider]
      write(data)
      return this.status()
    },
    // Main process only. Never send the result to the renderer.
    get(provider) {
      check(provider)
      const entry = read()[provider]
      if (!entry?.secret) return ''
      try {
        return safeStorage.decryptString(Buffer.from(entry.secret, 'base64'))
      } catch {
        return ''
      }
    },
  }
}

module.exports = { keyStore }
