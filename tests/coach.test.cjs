'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const { argsFor, coachAction, modelError, redact } = require('../electron/coach.cjs')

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
