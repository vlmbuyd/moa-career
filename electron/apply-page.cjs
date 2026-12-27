'use strict'
// Finds the application form page that belongs to a posting, so it can be kept offline too.
function web(value) {
  try {
    const u = new URL(String(value || ''))
    return /^https?:$/.test(u.protocol) ? u : null
  } catch {
    return null
  }
}
const trim = (p) => p.replace(/\/+$/, '')
function applyUrl(job) {
  const u = web(job?.url)
  if (!u) return ''
  const path = trim(u.pathname)
  if (/^(?:about|careers)\.daangn\.com$/.test(u.hostname) && /^\/jobs\/(?:role\/)?\d+$/.test(path))
    return u.origin + path + '/apply/'
  if (u.hostname === 'jobs.lever.co' && /^\/[\w-]+\/[a-f0-9-]{36}$/i.test(path))
    return u.origin + path + '/apply'
  if (u.hostname === 'jobs.ashbyhq.com' && /^\/[\w-]+\/[a-f0-9-]{36}$/i.test(path))
    return u.origin + path + '/application'
  return ''
}
// Every address an earlier copy of the application page may have been saved under.
function applyCandidates(job) {
  const u = web(job?.url),
    first = applyUrl(job)
  if (!first) return []
  const out = [first, first.replace(/\/$/, '')]
  const id = u && /daangn\.com$/.test(u.hostname) && trim(u.pathname).match(/(\d+)$/)?.[1]
  if (id)
    for (const host of ['careers.daangn.com/jobs/role/', 'about.daangn.com/jobs/'])
      out.push('https://' + host + id + '/apply/', 'https://' + host + id + '/apply')
  return [...new Set(out)]
}
// True when a page opened in Moa's browser is the application form of this posting.
function isApplyPage(job, raw) {
  const u = web(raw),
    base = web(job?.url)
  if (!u || !base || u.hostname !== base.hostname) return false
  const derived = applyUrl(job)
  if (derived && trim(web(derived).pathname) === trim(u.pathname)) return true
  const root = trim(base.pathname)
  if (!root || !trim(u.pathname).startsWith(root + '/')) return false
  return /^\/(?:apply|application|applications\/new)$/i.test(trim(u.pathname).slice(root.length))
}
module.exports = { applyUrl, applyCandidates, isApplyPage }
