'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  { createHash } = require('node:crypto')
const { save } = require('./library.cjs')
const { applyUrl, applyCandidates } = require('./apply-page.cjs')
const eligible = (job) => typeof job?.id === 'string' && !!job.id.trim() && !job.archived
function createArchive({ root, capture, open }) {
  const base = path.join(root, 'Postings')
  fs.mkdirSync(base, { recursive: true, mode: 0o700 })
  const hashDir = (id, url) =>
    path.join(
      base,
      createHash('sha256')
        .update(id + '\0' + (url || ''))
        .digest('hex'),
    )
  const dir = (j) => hashDir(j.id, j.url)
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
  // Application pages get their own line so a long list of postings cannot delay them.
  let applyQueue = Promise.resolve()
  // An application page saved earlier by pointing the posting's address at it lives in the
  // folder for that address. Keep reading it there, and never write into it.
  const legacyApply = (j) => {
    for (const url of applyCandidates(j)) {
      if (url === j.url) continue
      const folder = hashDir(j.id, url)
      if (!exists(path.join(folder, 'index.html'))) continue
      let meta = {}
      try {
        meta = JSON.parse(fs.readFileSync(path.join(folder, 'archive.json'), 'utf8'))
      } catch {}
      return { folder, meta: { ...meta, url: meta.url || url, status: 'saved', legacy: true } }
    }
    return null
  }
  const ownApply = (j, name) => path.join(dir(j), 'apply', name)
  const readOwn = (j) => {
    try {
      return JSON.parse(fs.readFileSync(ownApply(j, 'archive.json'), 'utf8'))
    } catch {
      return null
    }
  }
  const useLegacy = (j) => {
    const own = readOwn(j)
    if (own?.status === 'saved' && exists(ownApply(j, 'index.html'))) return null
    return legacyApply(j)
  }
  const applyFile = (j, name) => {
    const legacy = useLegacy(j)
    return legacy ? path.join(legacy.folder, name) : ownApply(j, name)
  }
  const readApply = (j) => useLegacy(j)?.meta || readOwn(j)
  function applyStatus(j) {
    const meta = readApply(j)
    if (!meta) {
      const url = applyUrl(j)
      return url ? { status: 'none', url } : { status: 'unknown' }
    }
    if (meta.status === 'saved' && !exists(applyFile(j, 'index.html'))) meta.status = 'failed'
    return meta
  }
  function ensureApply(job, found, retry = false) {
    const key = path.join(dir(job), 'apply')
    if (!eligible(job)) return Promise.resolve(applyStatus(job))
    if (running.has(key)) return running.get(key)
    const old = readApply(job)
    const url = found || old?.url || applyUrl(job)
    if (!url) return Promise.resolve({ status: 'unknown' })
    // A saved copy is kept as it is: the form may no longer be online to save again.
    if (old?.status === 'saved' && exists(applyFile(job, 'index.html'))) return Promise.resolve(old)
    if (
      !retry &&
      !found &&
      old?.status === 'failed' &&
      Date.now() - Date.parse(old.attemptAt || old.savedAt) < 6 * 3600000
    )
      return Promise.resolve(old)
    fs.mkdirSync(key, { recursive: true, mode: 0o700 })
    const now = new Date().toISOString()
    const meta = { url, savedAt: old?.savedAt || now, attemptAt: now, status: 'pending' }
    save(ownApply(job, 'archive.json'), meta)
    const task = applyQueue
      .then(async () => {
        try {
          // A separate session with no sign-in, so the form is kept blank and nothing is sent.
          await capture(url, key)
          if (!exists(ownApply(job, 'index.html'))) throw Error('페이지 파일이 비어 있어요.')
          meta.status = 'saved'
          meta.savedAt = new Date().toISOString()
          delete meta.message
        } catch (e) {
          meta.status = 'failed'
          meta.message = String(e.message || '지원 페이지를 저장하지 못했어요.').slice(0, 180)
        }
        save(ownApply(job, 'archive.json'), meta)
        return meta
      })
      .finally(() => running.delete(key))
    applyQueue = task.catch(() => {})
    running.set(key, task)
    return task
  }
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
    meta.apply = applyStatus(j)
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
  function openApply(job) {
    const meta = applyStatus(job)
    if (meta.status !== 'saved') throw Error('보관된 지원 페이지가 없어요.')
    let text = ''
    try {
      text = fs.readFileSync(applyFile(job, 'page.txt'), 'utf8')
    } catch {}
    return open(applyFile(job, 'index.html'), {
      id: job.id,
      company: job.company + ' 지원 페이지',
      text,
      plain: true,
      savedAt: meta.savedAt,
      html: true,
    })
  }
  // The saved HTML file itself, so it can be opened outside Moa.
  function savedFile(job, kind) {
    const target = kind === 'apply' ? applyFile(job, 'index.html') : file(job, 'index.html')
    if (exists(target)) return target
    if (kind !== 'apply' && exists(file(job, 'description.md'))) return file(job, 'description.md')
    throw Error('보관된 파일이 없어요.')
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
    ensureApply,
    openApply,
    savedFile,
    open: openSaved,
    syncApply: (jobs) => {
      for (const job of jobs)
        if (eligible(job) && !job.closedAt && (readApply(job) || applyUrl(job)))
          try {
            void ensureApply({ ...job }).catch(console.error)
          } catch (e) {
            console.error(e)
          }
    },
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
