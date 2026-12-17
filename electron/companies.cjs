'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { readPage, checkURL, plain, decode } = require('./feeds.cjs')
const { save } = require('./library.cjs')
const defaults = require('./brands.cjs')

// Recruiting platforms are not the employer. Never use a platform's own favicon.
const shared =
  /(^|\.)(?:greenhouse\.io|lever\.co|ashbyhq\.com|greetinghr\.com|ninehire\.(?:site|com)|wanted\.co\.kr|jobkorea\.co\.kr|saramin\.co\.kr|jumpit\.(?:co\.kr|saramin\.co\.kr)|rallit\.com|jobplanet\.co\.kr|superookie\.com|linkedin\.com|workable\.com|workdayjobs\.com|myworkdayjobs\.com|smartrecruiters\.com|teamtailor\.com|groupby\.kr|rocketpunch\.com|recruiter\.co\.kr|jobda\.im|catch\.co\.kr|jasoseol\.com|linkareer\.com|indeed\.com|rememberapp\.co\.kr|programmers\.co\.kr|flex\.team|recruitee\.com|career\.co\.kr)$/i
const documents =
  /(^|\.)(?:notion\.(?:site|so|com)|google\.(?:com|co.kr)|forms\.gle|github\.com|figma\.com|dropbox\.com|docs\.google\.com|naver\.me|bit\.ly|localhost)$/i
const normal = (name = '') =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+|주식회사|\(주\)/g, '')
const clean = (val, base) => {
  try {
    if (typeof val !== 'string' || !val.trim() || /^(?:#|javascript:)/i.test(val.trim())) return ''
    return checkURL(new URL(decode(val.trim()), base).href).href
  } catch {
    return ''
  }
}
const host = (url) => (url ? new URL(url).hostname : '')
const platform = (h) => documents.test(h) || shared.test(h)
const unique = (xs) => [...new Set(xs.filter(Boolean))]
function listing(raw) {
  const url = clean(raw)
  if (!url) return ''
  const u = new URL(url),
    h = u.hostname
  const tenant = u.pathname.split('/')[1]
  if (
    /^(?:boards|job-boards)\.greenhouse\.io$|^jobs\.(?:lever\.co|ashbyhq\.com)$/.test(h) &&
    /^[\w-]+$/.test(tenant)
  )
    return new URL('/' + tenant, u).href
  if (/^[\w-]+\.career\.greetinghr\.com$/i.test(h))
    return u.origin + (/^\/en\//.test(u.pathname) ? '/en/home' : '/ko/home')
  if (/^[\w-]+\.ninehire\.site$/i.test(h)) return u.origin + '/'
  if (!platform(h) && /^(?:jobs?|careers?|recruit|hiring|join)\./i.test(h)) return u.origin + '/'
  return ''
}
function attrs(tag) {
  const obj = {}
  for (const [, k, q, v, w] of tag.matchAll(/([\w:-]+)\s*=\s*(?:(["'])(.*?)\2|([^\s"'=<>\x60]+))/gis))
    obj[k.toLowerCase()] = v || w
  return obj
}
function metadata(html, base) {
  const h = host(base),
    icons = [],
    logos = []
  let website = '',
    careers = ''
  const parsed = []
  for (const [, str] of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi,
  )) {
    try {
      for (const n of [].concat(JSON.parse(str)))
        if (n) parsed.push(n, ...[].concat(n['@graph'] || []), n.mainEntity)
    } catch {}
  }
  const type = (x, k) => [].concat(x?.['@type']).includes(k)
  const employer = parsed.find((n) => type(n, 'JobPosting'))?.hiringOrganization
  const org =
    [].concat(employer || [])[0] ||
    (!platform(h) && parsed.find((n) => type(n, 'Organization') || type(n, 'Corporation')))
  if (org) {
    for (const href of [org.url, ...[].concat(org.sameAs || [])]) {
      const link = clean(href, base)
      if (
        link &&
        !platform(host(link)) &&
        !/(^|\.)(instagram|facebook|twitter|x|youtube|medium)\.com$/.test(host(link))
      ) {
        website = link
        break
      }
    }
    const logo = org.logo
    logos.push(clean(logo?.url || logo?.contentUrl || logo, base))
  }
  for (const [tag] of html.matchAll(/<a\b[^>]{1,3000}>[\s\S]{0,360}?<\/a>/gi)) {
    const href = clean(attrs(tag.split('>')[0]).href, base)
    if (!href || href === base) continue
    const title = plain(tag).trim()
    if (
      !website &&
      /^(?:회사\s*홈페이지|공식\s*(?:사이트|홈페이지)|홈페이지(?:\s*바로가기)?|(?:visit\s+)?(?:company\s+)?website|company homepage|view company website)$/i.test(
        title,
      ) &&
      !platform(host(href))
    )
      website = href
    if (
      !careers &&
      /^(?:채용(?:\s*(?:공고|정보|홈|사이트|페이지|목록))?|모든 공고|전체 공고|Careers|All jobs|Open positions|View all jobs|Jobs|채용 중인 포지션)$/i.test(
        title,
      )
    )
      careers = href
  }
  if (!platform(h))
    for (const [tag] of html.matchAll(/<link\b[^>]{1,6000}>/gi)) {
      const a = attrs(tag),
        rel = a.rel || ''
      if (!/(^|\s)(?:apple-touch-icon(?:-precomposed)?|icon)(?:\s|$)/i.test(rel)) continue
      const src = clean(a.href, base)
      if (src)
        icons.push({
          src,
          score: (/apple-touch/i.test(rel) ? 200 : 0) + Math.min(192, parseInt(a.sizes) || 0),
        })
    }
  if (!documents.test(h))
    for (const [tag] of html.matchAll(/<img\b[^>]{1,8000}>/gi)) {
      const a = attrs(tag)
      if (
        /partner|client|sponsor|고객사|협력사/i.test([a.alt, a.class, a.id, a.src].join(' ')) ||
        !/logo|로고/i.test([a.alt, a.class, a.id, a.src].join(' ')) ||
        /lever|greenhouse|ashby|greetinghr|ninehire|powered.by/i.test([a.alt, a.class, a.id].join(' '))
      )
        continue
      const src = clean(a.src || a['data-src'], base)
      if (
        src &&
        !/(?:lever|greenhouse|ashby|greetinghr|ninehire)/i.test(new URL(src).pathname.split('/').pop()) &&
        (!platform(host(src)) || !/\/(?:favicon|logo|icon)(?:[-_.]\w+)?\.(png|svg|ico)$/i.test(src))
      )
        logos.push(src)
    }
  return {
    website,
    careers,
    icons: unique([...icons.sort((a, b) => b.score - a.score).map((x) => x.src), ...logos]),
  }
}
function imageData(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16 || buffer.length > 768 * 1024) return ''
  const sig = buffer.subarray(0, 12).toString('hex')
  let format = ''
  if (sig.startsWith('89504e470d0a1a0a')) format = 'png'
  else if (sig.startsWith('ffd8ff')) format = 'jpeg'
  else if (sig.startsWith('00000100')) format = 'x-icon'
  else if (sig.startsWith('52494646') && sig.endsWith('57454250')) format = 'webp'
  else if (/^47494638(?:37|39)61/.test(sig)) format = 'gif'
  else {
    const body = buffer.toString('utf8').trim()
    if (
      /^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(body) &&
      !/<(?:script|foreignObject|iframe|image|animate|set)\b|<!ENTITY|\bon\w+\s*=|(?:href|src)\s*=\s*['"](?!#)|@import|url\s*\(\s*['"]?(?!#)/i.test(
        body,
      )
    )
      format = 'svg+xml'
  }
  return format ? 'data:image/' + format + ';base64,' + buffer.toString('base64') : ''
}
async function resolveBrand(input, hint = {}, read = readPage) {
  const overrides = input.manual || {}
  const website = clean(overrides.website)
  const changed = website && host(website) !== host(clean(hint.website))
  const job = clean(input.url)
  const entry = {
    website: website || clean(hint.website),
    careers: clean(overrides.careers) || (!changed && clean(hint.careers)) || listing(job),
    logo: clean(overrides.logo) || (!changed && clean(hint.logo)) || '',
    image: '',
  }
  const visited = new Set(),
    signal = AbortSignal.timeout(22000)
  async function get(url, image = false) {
    if (!url || visited.has(url) || signal.aborted || documents.test(host(url))) return null
    visited.add(url)
    try {
      return await read(url, 0, AbortSignal.any([signal, AbortSignal.timeout(6500)]), image)
    } catch {
      return null
    }
  }
  async function icon(url) {
    if (!url) return false
    const data = imageData(await get(url, true))
    if (data) {
      entry.image = data
      entry.logo = url
      return true
    }
    return false
  }
  if (entry.logo) await icon(entry.logo)
  if (entry.website && entry.careers && entry.image) return entry
  let candidates = []
  if (job && !entry.website && !documents.test(host(job))) {
    // Do not fetch personal query strings or tracking IDs.
    const publicPage = new URL(job)
    publicPage.search = ''
    publicPage.hash = ''
    const html = await get(publicPage.href)
    const data = metadata(html || '', publicPage.href)
    const direct = !platform(publicPage.hostname) && !listing(job)
    entry.website = data.website || (direct ? publicPage.origin + '/' : '')
    entry.careers = entry.careers || data.careers
    candidates.push(...data.icons)
  }
  if (entry.website && (!entry.careers || (!entry.image && !candidates.length))) {
    const home = metadata((await get(entry.website)) || '', entry.website)
    entry.careers = entry.careers || home.careers
    candidates.unshift(...home.icons)
  }
  if (!entry.image && entry.careers && !entry.website && !candidates.length) {
    const data = metadata((await get(entry.careers)) || '', entry.careers)
    entry.website = data.website
    candidates.push(...data.icons)
  }
  if (entry.website && !platform(host(entry.website)))
    candidates.push(new URL('/favicon.ico', entry.website).href)
  if (!entry.image) for (const url of unique(candidates).slice(0, 6)) if (await icon(url)) break
  if (!entry.image && entry.careers && !visited.has(entry.careers)) {
    const page = metadata((await get(entry.careers)) || '', entry.careers)
    for (const url of page.icons.slice(0, 4)) if (await icon(url)) break
  }
  return entry
}
function directory(root, read = readPage, base = defaults) {
  const dir = path.join(root, 'Companies')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  let local = []
  try {
    const x = JSON.parse(fs.readFileSync(path.join(dir, 'directory.json'), 'utf8'))
    if (Array.isArray(x)) local = x
  } catch {}
  const names = new Map()
  for (const item of [...base, ...local])
    for (const n of [item.company, ...(item.aliases || [])])
      if (typeof n === 'string' && n.trim()) names.set(normal(n), item)
  const pending = new Map(),
    queue = []
  let running = 0
  function schedule() {
    while (running < 5 && queue.length) {
      running++
      queue
        .shift()()
        .finally(() => {
          running--
          schedule()
        })
    }
  }
  function lookup({ company, url, manual }) {
    const name = normal(company)
    const hint = names.get(name) || {}
    const page = clean(url)
    const identity = hint.website ? normal(hint.company) : name + '|' + (listing(page) || host(page))
    const settings = {
      website: clean(manual?.website),
      careers: clean(manual?.careers),
      logo: clean(manual?.logo),
    }
    const id = createHash('sha256')
      .update(JSON.stringify([identity, settings, hint.website, hint.careers, hint.logo]))
      .digest('hex')
    const file = path.join(dir, id + '.json')
    // Keep the existing company-level file and share successful profiles across job URLs.
    // A closed or sparse posting must not suppress discovery on a different public page.
    const source =
      page && !hint.website && !settings.website && !documents.test(host(page))
        ? createHash('sha256').update(new URL(page).pathname).digest('hex')
        : ''
    const requestId = source ? id + ':' + source : id
    function load() {
      try {
        return JSON.parse(fs.readFileSync(file, 'utf8'))
      } catch {
        return undefined
      }
    }
    const complete = (p) => p?.image && p.website && p.careers
    function reusable(cached) {
      if (!cached?.profile) return false
      const ttl = cached.profile.image ? 14 * 86400000 : 6 * 3600000
      if (Date.now() - cached.at >= ttl) return false
      return !source || complete(cached.profile) || Date.now() - cached.tried?.[source] < 6 * 3600000
    }
    const cached = load()
    if (reusable(cached)) return Promise.resolve(cached.profile)
    if (pending.has(requestId)) return pending.get(requestId)
    const task = new Promise((resolve, reject) => {
      queue.push(async () => {
        try {
          const profile = await resolveBrand({ url: page, manual: settings }, hint, read)
          // A different posting might have finished while this request was in flight.
          const current = source ? load() || cached : cached
          if (reusable(current) && complete(current.profile)) return resolve(current.profile)
          const previous = current?.profile
          if (previous) {
            if (!profile.image && previous.image) profile.logo = previous.logo
            for (const key of ['website', 'careers', 'image', 'logo'])
              if (!profile[key]) profile[key] = previous[key]
          }
          const at = Date.now()
          let tried
          if (source && !complete(profile)) {
            const recent = Object.entries(current?.tried || {})
              .filter(([key, time]) => key !== source && at - time < 6 * 3600000)
              .slice(-63)
            tried = Object.fromEntries([...recent, [source, at]])
          }
          save(file, { at, profile, tried })
          resolve(profile)
        } catch (e) {
          if (cached?.profile) resolve(cached.profile)
          else reject(e)
        } finally {
          pending.delete(requestId)
        }
      })
    })
    pending.set(requestId, task)
    schedule()
    return task
  }
  return { lookup }
}
module.exports = { directory, normal, metadata, listing, imageData, resolveBrand }
