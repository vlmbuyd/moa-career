'use strict'

const MarkdownIt = require('markdown-it')
const { createHash } = require('node:crypto')
const md = new MarkdownIt({ html: false, breaks: true })

function readableText(markdown) {
  const parts = []
  for (const token of md.parse(markdown, {})) {
    if (token.type === 'inline') {
      for (const child of token.children || []) {
        if (['text', 'code_inline', 'image'].includes(child.type)) parts.push(child.content)
        else if (['softbreak', 'hardbreak'].includes(child.type)) parts.push(' ')
      }
    } else if (['fence', 'code_block'].includes(token.type)) parts.push(token.content)
    else if (token.block) parts.push(' ')
  }
  return parts.join('')
}
const comparable = (text) => text.normalize('NFKC').replace(/\s+/gu, '')

// Only restore source formatting when every word still agrees. User notes and
// historical postings must never be replaced with a changed live job description.
function restoreNotes(original, formatted) {
  if (!original.trim() || !formatted.trim()) return null
  const lines = original.split('\n')
  let start = 0
  while (start < lines.length) {
    const line = lines[start].trim()
    if (
      !line ||
      /^공고에 나온 표현\s/.test(line) ||
      line === '프론트엔드 인턴 공고예요. React나 Next.js를 쓰는지 확인해 주세요.'
    )
      start++
    else break
  }
  const prefix = lines.slice(0, start).join('\n').trim()
  const body = lines.slice(start).join('\n')
  if (comparable(body) !== comparable(readableText(formatted))) return null
  return [prefix, formatted.trim()].filter(Boolean).join('\n\n')
}

function createPostingReader(fetchPosting) {
  const cache = new Map()
  return async ({ url, notes, notesFormat } = {}) => {
    if (typeof notes !== 'string' || notes.length > 30000) throw Error('공고 내용을 확인해 주세요.')
    const original = { notes, restored: false }
    if (notesFormat === 'markdown' || !notes.trim() || typeof url !== 'string' || !url) return original
    const key = createHash('sha256')
      .update(url + '\0' + notes)
      .digest('hex')
    const cached = cache.get(key)
    if (cached && Date.now() - cached.at < 30 * 60000) return cached.value
    const value = Promise.resolve()
      .then(() => fetchPosting(url))
      .then((result) => {
        const restored = restoreNotes(notes, result.notes || '')
        return restored === null ? original : { notes: restored, restored: true }
      })
      .catch(() => {
        if (cache.get(key)?.value === value) cache.delete(key)
        return original
      })
    cache.delete(key)
    cache.set(key, { at: Date.now(), value })
    if (cache.size > 100) cache.delete(cache.keys().next().value)
    return value
  }
}

module.exports = { createPostingReader, restoreNotes, readableText }
