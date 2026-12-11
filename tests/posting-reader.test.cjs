const test = require('node:test')
const assert = require('node:assert/strict')
const { createPostingReader, restoreNotes } = require('../electron/posting-reader.cjs')

const formatted =
  '## 함께할 일\n\n**제품 개발**을 해요.\n\n- React\n  - 접근성\n- [지원 안내](https://example.org/apply)\n\n### 채용 절차\n\n1. 서류\n2. 면접'
const old = '함께할 일\n제품 개발을 해요.\nReact\n접근성\n지원 안내\n채용 절차\n서류\n면접'

test('legacy posting formatting is restored only when its complete visible text agrees', () => {
  assert.equal(restoreNotes(old, formatted), formatted)
  const prefix = '공고에 나온 표현  React, 접근성'
  assert.equal(restoreNotes(prefix + '\n\n' + old, formatted), prefix + '\n\n' + formatted)
  assert.equal(restoreNotes(old + '\n내 메모: 이력서 준비 중', formatted), null)
  assert.equal(restoreNotes('내가 정리한 공고\n' + old, formatted), null)
  assert.equal(restoreNotes(old, formatted.replace('React', 'Vue')), null)
  assert.equal(restoreNotes('', formatted), null)
})

test('reopening a legacy posting reuses a result without sending private notes to the source', async () => {
  const requests = []
  const read = createPostingReader(async (url) => {
    requests.push(url)
    return { notes: formatted }
  })
  const job = { url: 'https://example.org/job', notes: old }
  const [a, b] = await Promise.all([read(job), read(job)])
  assert.deepEqual(a, { notes: formatted, restored: true })
  assert.deepEqual(b, a)
  assert.equal(job.notes, old)
  assert.deepEqual(requests, [job.url])
  assert.deepEqual(await read({ ...job, notes: '직접 쓴 메모' }), {
    notes: '직접 쓴 메모',
    restored: false,
  })
  assert.equal(requests.length, 2)
})

test('new Markdown postings and missing URLs skip fetching, while network failures retain the saved text', async () => {
  let calls = 0
  const read = createPostingReader(async () => {
    calls++
    throw Error('offline')
  })
  assert.equal(
    (await read({ url: 'https://example.org/job', notes: formatted, notesFormat: 'markdown' })).restored,
    false,
  )
  assert.equal((await read({ notes: old })).notes, old)
  assert.equal(calls, 0)
  assert.equal((await read({ url: 'https://example.org/job', notes: old })).notes, old)
  assert.equal(calls, 1)
  assert.equal((await read({ url: 'https://example.org/job', notes: old })).notes, old)
  assert.equal(calls, 2)
  await assert.rejects(read({ notes: 'x'.repeat(30001) }), /공고 내용/)
})
