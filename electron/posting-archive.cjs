'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  { createHash } = require('node:crypto')
const { save } = require('./library.cjs')
const eligible = (job) => typeof job?.id === 'string' && !!job.id.trim() && !job.archived
function createArchive({ root, capture, open }) {
  const base = path.join(root, 'Postings')
  fs.mkdirSync(base, { recursive: true, mode: 0o700 })
  const dir = (j) =>
    path.join(
      base,
      createHash('sha256')
        .update(j.id + '\0' + (j.url || ''))
        .digest('hex'),
    )
  const file = (j, name) => path.join(dir(j), name)
  const exists = (p) => {
    try {
      const st = fs.lstatSync(p)
      return st.isFile() && st.size > 0
    } catch {
      return false
    }
  }
  const read = (j) => {
    try {
      return JSON.parse(fs.readFileSync(file(j, 'archive.json'), 'utf8'))
    } catch {
      return { status: 'none' }
    }
  }
  const running = new Map()
  let queue = Promise.resolve()
  function status(j) {
    const meta = read(j)
    for (const [field, name] of [
      ['text', 'description.md'],
      ['pageText', 'page.txt'],
    ]) {
      try {
        meta[field] = fs.readFileSync(file(j, name), 'utf8')
      } catch {}
    }
    if (!meta.pageText && meta.status === 'saved') {
      try {
        const html = file(j, 'index.html')
        if (fs.statSync(html).size <= 10000000) {
          const markdown = require('./posting-markdown.cjs').postingMarkdown(
            fs.readFileSync(html, 'utf8'),
            j.url,
          )
          if (markdown.trim().length >= 160) meta.pageMarkdown = markdown
        }
      } catch {}
    }
    if (meta.status === 'saved' && !exists(file(j, 'index.html')))
      meta.status = meta.text || meta.pageText ? 'text' : 'failed'
    return meta
  }
  function ensure(job, retry = false) {
    const key = dir(job)
    if (!eligible(job)) return Promise.resolve(read(job))
    if (running.has(key)) return running.get(key)
    const old = read(job)
    fs.mkdirSync(key, { recursive: true, mode: 0o700 })
    const desc = file(job, 'description.md')
    if (job.notes?.trim() && !exists(desc)) fs.writeFileSync(desc, job.notes, { mode: 0o600, flush: true })
    if (old.status === 'saved' && exists(file(job, 'index.html'))) return Promise.resolve(old)
    if (
      !retry &&
      ['text', 'failed'].includes(old.status) &&
      (!job.url || Date.now() - Date.parse(old.attemptAt || old.savedAt) < 6 * 3600000)
    )
      return Promise.resolve(old)
    const now = new Date().toISOString()
    const meta = {
      company: job.company,
      role: job.role,
      url: job.url,
      savedAt: old.savedAt || now,
      attemptAt: now,
      status: 'pending',
    }
    save(file(job, 'archive.json'), meta)
    const task = queue
      .then(async () => {
        try {
          if (!job.url) throw Error('원문 주소가 없어요.')
          await capture(job.url, key)
          if (!exists(file(job, 'index.html'))) throw Error('페이지 파일이 비어 있어요.')
          meta.status = 'saved'
        } catch (e) {
          meta.status = exists(desc) || exists(file(job, 'page.txt')) ? 'text' : 'failed'
          meta.message = String(e.message || '원문을 저장하지 못했어요.').slice(0, 180)
        }
        save(file(job, 'archive.json'), meta)
        return meta
      })
      .finally(() => running.delete(key))
    queue = task.catch(() => {})
    running.set(key, task)
    return task
  }
  function openSaved(job) {
    const meta = status(job)
    const html = meta.status === 'saved'
    const text = meta.pageText || meta.pageMarkdown || meta.text || ''
    if (!html && !text) throw Error('보관된 페이지나 본문이 없어요.')
    return open(html ? file(job, 'index.html') : null, {
      id: job.id,
      company: job.company,
      text,
      plain: !!meta.pageText,
      savedAt: meta.savedAt,
      html,
    })
  }
  return {
    status,
    ensure,
    open: openSaved,
    sync: (jobs) => {
      for (const job of jobs)
        if (eligible(job))
          try {
            void ensure({ ...job }).catch(console.error)
          } catch (e) {
            console.error(e)
          }
    },
  }
}
module.exports = { createArchive, eligible }
