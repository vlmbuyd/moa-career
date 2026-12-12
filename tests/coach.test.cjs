'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const { aiChoice, argsFor, coachAction, modelError, redact } = require('../electron/coach.cjs')

test('coach rejects unknown providers and actions before launching a process', async () => {
  await assert.rejects(coachAction('ask', { provider: 'other', prompt: '테스트' }), /모델/)
  await assert.rejects(coachAction('delete', {}), /지원하지/)
  await assert.rejects(coachAction('ask', { provider: 'codex', prompt: 'x'.repeat(64001) }), /64,000/)
})

test('contact information is removed from model input without erasing results', () => {
  const value = redact(
    'a@example.com\n010-1234-5678\n+82 10 9876 5432\n주소: 서울시 은하구 별길 12\n900101-1234567\n화면 응답이 12% 개선',
  )
  assert.doesNotMatch(value, /example|1234|9876|별길|900101/)
  assert.match(value, /12% 개선/)
})

test('model adapters avoid shell tools and permanent CLI history', () => {
  const codex = argsFor('codex', 'output.txt')
  assert.ok(
    [
      '--ignore-user-config',
      '--ephemeral',
      'read-only',
      'shell_tool',
      'hooks',
      'apps',
      'plugins',
      'unified_exec',
    ].every((arg) => codex.includes(arg)),
  )
  const claude = argsFor('claude')
  assert.ok(claude.includes('--safe-mode') && claude.includes('--no-session-persistence'))
  assert.equal(claude[claude.indexOf('--tools') + 1], '')
})

test('CLI errors explain account recovery without exposing private logs', () => {
  assert.match(modelError('claude', 'oauth expired').message, /claude auth login/)
  assert.doesNotMatch(modelError('codex', '401 XYZ').message, /XYZ/)
  assert.match(modelError('codex', 'HTTP 429').message, /한도/)
})

test('public company research uses only web tools and keeps the normal chat offline', () => {
  const codex = argsFor('codex', 'reply.txt', true)
  assert.ok(codex.includes('web_search="live"') && codex.includes('read-only'))
  for (const flag of ['shell_tool', 'unified_exec', 'multi_agent', 'apps', 'plugins', 'hooks'])
    assert.equal(codex[codex.indexOf(flag) - 1], '--disable')
  assert.ok(argsFor('codex', 'reply.txt').includes('web_search="disabled"'))
  const claude = argsFor('claude', null, true)
  assert.equal(claude[claude.indexOf('--tools') + 1], 'WebSearch,WebFetch')
  assert.equal(claude[claude.indexOf('--allowedTools') + 1], 'WebSearch,WebFetch')
  assert.ok(claude.includes('--strict-mcp-config') && claude.includes('--safe-mode'))
})

test('saved account default and request overrides select the matching CLI model without changing permissions', () => {
  const settings = { aiProvider: 'claude', aiModels: { claude: 'sonnet', codex: 'test-codex' } }
  assert.deepEqual(aiChoice(undefined, settings), { provider: 'claude', model: 'sonnet' })
  assert.deepEqual(aiChoice('codex', settings), { provider: 'codex', model: 'test-codex' })
  assert.deepEqual(aiChoice(), { provider: 'codex', model: '' })
  for (const provider of ['codex', 'claude']) {
    const { model } = aiChoice(provider, settings)
    for (const web of [true, false]) {
      const args = argsFor(provider, 'output', web, model)
      assert.equal(args[args.indexOf('--model') + 1], model)
      assert.deepEqual(
        args.filter((v) => v !== '--model' && v !== model),
        argsFor(provider, 'output', web),
      )
    }
    assert.ok(!argsFor(provider, 'output', false, '').includes('--model'))
  }
  for (const model of ['--flag', 'a b', 'x'.repeat(129)])
    assert.throws(() => aiChoice('codex', { aiModels: { codex: model } }), /모델/)
})
