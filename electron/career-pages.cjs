'use strict'
// This module is loaded after feeds.cjs has initialized its public page reader.
const {
  checkURL,
  plain,
  decode,
  parsePosting,
  readPage,
  key,
  roleMatches,
  validity,
} = require('./feeds.cjs')
const { normal, listing } = require('./companies.cjs')
const brands = require('./brands.cjs')
const { postingMarkdown } = require('./posting-markdown.cjs')
const boards = {
  당근: 'greenhouse:daangn',
  센드버드: 'greenhouse:sendbird',
  몰로코: 'greenhouse:moloco',
  쿠팡: 'greenhouse:coupang',
  스픽: 'ashby:speak',
  채널톡: 'lever:zoyi',
}
const toss = 'https://toss.im/career/jobs?job_category=engineering'
const personal =
  /(^|\.)(?:notion\.(?:site|so|com)|google\.(?:com|co\.kr)|forms\.gle|github\.com|figma\.com|dropbox\.com|naver\.me|bit\.ly|linkedin\.com|mail\.com|icloud\.com|slack\.com)$/i
const ats = {
  'job-boards.greenhouse.io': 'greenhouse',
  'boards.greenhouse.io': 'greenhouse',
  'jobs.lever.co': 'lever',
  'jobs.ashbyhq.com': 'ashby',
}
function publicUrl(raw, base) {
  if (!raw || typeof raw !== 'string' || /^\s*(?:#|javascript:|mailto:)/i.test(raw)) return null
  try {
    const u = checkURL(new URL(decode(raw.trim()), base).href)
    if (personal.test(u.hostname)) return null
    u.hash = ''
    // Only public filters and posting identifiers are needed for a recurring request.
    for (const k of [...u.searchParams.keys()]) {
      if (
        !/^(?:job_category|job_id|sub_position_id|gh_jid|id|jobId|positionId|recruitId|recruitNo|postingId|department|category|page|lang|company|team|location|group|jobGroup|part|position|type|division|career|locale|boardId|seq)$/i.test(
          k,
        )
      )
        u.searchParams.delete(k)
    }
    return u
  } catch {
    return null
  }
}
function boardSpec(line) {
  const [provider, slug, company] = line.split(':').map((s) => s.trim())
  if (!company || !/^[a-z\d_-]+$/i.test(slug) || !['greenhouse', 'lever', 'ashby'].includes(provider))
    return {
      company: company || '채용 목록',
      provider: 'invalid',
      url: '',
      error: '채용 목록 형식을 확인해 주세요.',
    }
  const host = {
    greenhouse: 'job-boards.greenhouse.io',
    lever: 'jobs.lever.co',
    ashby: 'jobs.ashbyhq.com',
  }[provider]
  const url =
    provider === 'greenhouse' && slug === 'daangn'
      ? 'https://careers.daangn.com/jobs/'
      : 'https://' + host + '/' + slug
  return { company, provider, slug, url }
}
function fromURL(company, url) {
  const provider = ats[url.hostname]
  const slug = url.pathname.split('/')[1]
  if (provider && slug && slug !== 'embed') return boardSpec([provider, slug, company].join(':'))
  if (/^(?:about|careers)\.daangn\.com$/.test(url.hostname))
    return boardSpec('greenhouse:daangn:' + company)
  if (/^(?:www\.)?toss\.im$/.test(url.hostname) && url.pathname.startsWith('/career'))
    return { company, provider: 'toss', url: toss }
  return { company, provider: 'web', url: url.href }
}
function inferred(raw) {
  const u = publicUrl(raw)
  if (!u) return null
  if (/^(?:about|careers)\.daangn\.com$/.test(u.hostname) || u.hostname === 'toss.im') return u
  const known = listing(u.href)
  if (known) return publicUrl(known)
  const path = u.pathname.match(
    /^((?:\/[a-z]{2}(?:-[a-z]{2})?)?\/(?:careers?|jobs?|recruit(?:ment)?|join|hiring|positions?|openings?))(?:\/|$)/i,
  )
  if (path) return publicUrl(path[1], u)
  if (/^\/(?:ko|en)\/o\//.test(u.pathname)) return publicUrl(u.pathname.slice(0, 4) + 'home', u)
  return null
}
function scanSources(s, directory = []) {
  const out = new Map()
  function add(item) {
    const id = item.slug
      ? item.provider + ':' + item.slug.toLowerCase()
      : item.provider + ':' + normal(item.company) + ':' + key(item.url)
    if (!out.has(id)) out.set(id, item)
  }
  for (const line of (s.settings.feeds || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean))
    add(boardSpec(line))
  if (s.settings.watchCompanies === false) return [...out.values()]
  const names = new Map()
  for (const item of [...brands, ...directory])
    for (const name of [item.company, ...(item.aliases || [])])
      if (typeof name === 'string') names.set(normal(name), item)
  const interests = new Map()
  for (const job of s.jobs || []) {
    if (job.decision === 'rejected') continue
    if (job.archived || !job.company) continue
    const id = normal(job.company)
    const current = interests.get(id) || { company: job.company }
    current.inferred ||= inferred(job.url)
    interests.set(id, current)
  }
  for (const [id, profile] of Object.entries(s.companies || {})) {
    if (!profile || !id.startsWith('org:') || !id.slice(4)) continue
    const name = id.slice(4)
    const item = interests.get(name) || { company: profile.name || names.get(name)?.company || name }
    item.manual = profile
    interests.set(name, item)
  }
  for (const [id, { company, inferred: hint, manual }] of interests) {
    const entry = names.get(id)
    const known = boards[entry?.company]
    if (known && (!manual?.careers || manual.careers === entry.careers)) {
      add(boardSpec(known + ':' + company))
      continue
    }
    const manualURL = manual?.careers && publicUrl(manual.careers)
    const url = manual?.careers
      ? manualURL
      : publicUrl(entry?.careers) || hint || publicUrl(manual?.website || entry?.website)
    if (url) add(fromURL(company, url))
    else if (![...out.values()].some((item) => normal(item.company) === id))
      add({ company, provider: 'web', url: '', error: '공개된 채용 페이지 주소를 등록해 주세요.' })
  }
  return [...out.values()]
}
function nextProps(html) {
  const raw = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)?.[1]
  if (raw)
    try {
      return JSON.parse(raw).props?.pageProps
    } catch {}
}
function tossRows(html, company) {
  const groups = nextProps(html)?.dehydratedState?.queries?.find((q) =>
    Array.isArray(q.state?.data?.listing?.groups),
  )?.state.data.listing.groups
  if (!groups) return null
  const name = normal(company).replace(/^(?:vivarepublica|비바리퍼블리카|toss)$/, '토스')
  return groups.flatMap((g) =>
    (g.positions || [])
      .filter(
        (p) =>
          p.category === 'engineering' &&
          p.id &&
          g.id &&
          (!name.startsWith('토스') || normal(p.company) === name),
      )
      .map((p) => ({
        role: [p.title, p.detailedPositionName].filter(Boolean).join(' '),
        company: p.company || company,
        url: 'https://toss.im/career/job-detail?job_id=' + g.id + '&sub_position_id=' + p.id,
        summary: [p.employment, ...(p.keywords || [])].join(' '),
      })),
  )
}
function listPage(html, base) {
  const jobs = new Map(),
    indexes = new Set()
  const origin = new URL(base).origin
  function add(row) {
    const link = publicUrl(row.url, base)
    if (!link || !row.role || link.href === base) return
    const id = key(link.href)
    if (!jobs.has(id) || row.notes) jobs.set(id, { ...row, url: link.href })
  }
  for (const [, raw] of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi,
  )) {
    try {
      const all = [].concat(JSON.parse(raw))
      for (const item of all) {
        if (!item || typeof item !== 'object') continue
        for (const k of ['@graph', 'mainEntity', 'itemListElement', 'item'])
          if (item[k]) all.push(...[].concat(item[k]))
        if ([].concat(item['@type']).includes('JobPosting')) {
          const role = plain(item.title || item.name || '')
          add({
            role,
            url: item.url || item['@id'],
            notes: postingMarkdown(
              item.description,
              publicUrl(item.url || item['@id'], base)?.href || base,
            ),
            notesFormat: 'markdown',
            summary: item.employmentType === 'INTERN' ? '고용 형태 인턴' : '',
            ...validity(item.validThrough),
          })
        }
      }
    } catch {}
  }
  const anchors = html.replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, '')
  for (const [, attrs, body] of anchors.matchAll(/<a\b([^>]{1,4096})>([\s\S]*?)<\/a\s*>/gi)) {
    const href = attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1]
    const u = publicUrl(href, base)
    if (
      !u ||
      u.href === base ||
      (!ats[u.hostname] &&
        u.origin !== origin &&
        !/(?:\.career\.greetinghr\.com|\.ninehire\.site)$/.test(u.hostname))
    )
      continue
    const label = plain(body).trim() || plain(attrs.match(/aria-label=["']([^"']+)["']/i)?.[1] || '')
    const role =
      label
        .split('\n')
        .find((line) => /프론트|front[ -]?end|engineer|개발|\bFE\b|software|developer/i.test(line)) ||
      label.split('\n')[0]
    if (
      /^(?:(?:채용\s*중인\s*)?(?:채용|공고|채용\s*공고|모집\s*공고|채용\s*정보|채용\s*포지션|포지션)(?:\s*(?:보러가기|보기|바로가기|확인하기|더보기|목록|전체보기))?|careers?|open positions|all jobs|jobs|join us|view (?:all )?(?:jobs|openings|positions))\s*[→↗]?$/i.test(
        label,
      )
    ) {
      indexes.add(u.href)
      continue
    }
    if (
      !role ||
      /\/(?:apply|application|benefits|culture|interviews?|faq|stories|blog|about|process|privacy|life|articles?)(?:\/|$)/i.test(
        u.pathname,
      ) ||
      /^(?:복지|복리후생|문화|회사 소개|채용 절차|채용 과정|자주 묻는 질문|문의하기|채용 소식|인터뷰|팀 소개|지원하기|FAQ|Benefits|Culture|About|Apply(?: now)?)$/i.test(
        label,
      )
    )
      continue
    if (
      /\/(?:o|jobs?|jobs?[_-]posting|positions?|postings?|careers?|openings?|recruit(?:ment)?|job-detail|join|vacancies|roles?)\b[/?_-]/i.test(
        u.pathname + u.search,
      ) ||
      ats[u.hostname] ||
      /프론트|front[ -]?end|engineer|개발자|\bFE\b|developer/i.test(role)
    )
      add({ role: role.slice(0, 240), url: u.href, summary: label.slice(0, 600) })
  }
  return { rows: [...jobs.values()], indexes: [...indexes] }
}
function detail(html, base) {
  const parsed = parsePosting(html, base)
  const props = nextProps(html)
  const posting = props?.jobPosting
  const info = props?.recruitment
  if (posting && info) {
    const min = info.career?.range?.over
    const career = info.career?.type === 'newcomer' ? '신입' : min ? '경력 ' + min + '년 이상' : ''
    return {
      ...parsed,
      role: info.externalTitle || parsed.role,
      notes: [career, postingMarkdown(posting.content, base), parsed.notes]
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 24000),
      ...validity(info.endAt),
    }
  }
  if (parsed.notes.length < 150 && !/<(?:main|article)\b|["']JobPosting["']/i.test(html)) {
    const body = postingMarkdown(html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1], base)
    if (body.length > parsed.notes.length) parsed.notes = body.slice(0, 24000)
  }
  return parsed
}
async function publicPage(url, request, signal) {
  if (!request) return readPage(url, 0, AbortSignal.any([signal, AbortSignal.timeout(9000)]))
  const r = await request(url, { signal, redirect: 'error' })
  if (!r.ok) throw Error('HTTP ' + r.status)
  return r.text()
}
function statesNoOpenings(html) {
  const text = plain(html.replace(/<(?:noscript|template)\b[^>]*>[\s\S]*?<\/(?:noscript|template)>/gi, ' '))
  return (
    /(?:^|[.!?\n]\s*)(?:현재\s*)?(?:(?:채용|모집|진행)\s*중인\s*(?:채용\s*)?(?:공고|포지션|직무)|채용\s*중인\s*포지션)(?:이|가|은|는)?\s*(?:없습니다|없어요)(?:[.!?\s]|$)/i.test(
      text,
    ) ||
    /(?:^|[.!?\n]\s*)(?:there are (?:currently )?no (?:open positions|job openings)|no (?:current )?(?:job openings|open positions)(?: at (?:this|the) (?:time|moment))?)(?:[.!?\s]*$|[.!?\n])/im.test(
      text,
    )
  )
}
async function readCareers(source, settings, request, cache = new Map(), render) {
  const { company, url, provider } = source
  // Pages built by scripts are opened in a hidden window, so the scan gets more time.
  const signal = AbortSignal.timeout(render ? 75000 : 30000)
  function read(link) {
    if (!cache.has(link)) cache.set(link, publicPage(link, request, signal))
    return cache.get(link)
  }
  let renders = 0
  function shown(link) {
    const id = 'rendered:' + link
    if (!render || signal.aborted || (!cache.has(id) && renders >= 8)) return Promise.resolve('')
    if (!cache.has(id)) {
      renders++
      cache.set(
        id,
        render(link).catch(() => ''),
      )
    }
    return cache.get(id)
  }
  const html = await read(url)
  const tossJobs = provider === 'toss' ? tossRows(html, company) : null
  const { rows, indexes } = tossJobs ? { rows: tossJobs, indexes: [] } : listPage(html, url)
  if (!tossJobs && !rows.some((row) => roleMatches(row.role, settings)) && !statesNoOpenings(html)) {
    const page = await shown(url)
    if (page) {
      const seen = new Set(rows.map((row) => key(row.url)))
      rows.push(...listPage(page, url).rows.filter((row) => !seen.has(key(row.url))))
    }
  }
  if (!tossJobs && !rows.some((row) => roleMatches(row.role, settings))) {
    let explicitEmpty = statesNoOpenings(html)
    for (const link of indexes.slice(0, 3)) {
      const page = await read(link)
      explicitEmpty ||= statesNoOpenings(page)
      const others = listPage(page, link).rows
      if (others.length) {
        const seen = new Set(rows.map((row) => key(row.url)))
        rows.push(...others.filter((row) => !seen.has(key(row.url))))
        break
      }
    }
    if (!rows.length && !explicitEmpty) {
      const visible = plain(html)
      const jsOnly =
        visible.length < 600 &&
        /enable javascript|javascript.{0,20}(?:required|disabled)|자바스크립트.{0,20}필요/i.test(visible)
      const reason = jsOnly
        ? '자바스크립트를 실행해야 내용을 볼 수 있는 페이지예요.'
        : !indexes.length && new URL(url).pathname === '/'
          ? '회사 홈페이지에서 채용 목록으로 이어지는 링크를 찾지 못했어요.'
          : '이 주소에서 공고 목록이나 상세 공고 링크를 찾지 못했어요.'
      throw Error('공개된 공고 목록을 읽지 못했어요. ' + reason)
    }
  }
  const wanted = rows.filter((row) => roleMatches(row.role, settings))
  const result = []
  let failures = 0
  for (let i = 0; i < wanted.length; i += 3) {
    if (signal.aborted) {
      failures += wanted.length - i
      break
    }
    const batch = await Promise.allSettled(
      wanted.slice(i, i + 3).map(async (row) => {
        const blocked = (text) =>
          !text?.trim() ||
          /(?:enable|activate|turn on)\s+javascript|javascript\s+(?:is\s+)?(?:required|disabled)|자바스크립트.{0,10}(?:허용|활성화)|just a moment\.\.\./i.test(
            text,
          )
        let parsed = row.notes ? row : detail(await read(row.url).catch(() => ''), row.url)
        if (blocked(parsed.notes)) {
          const page = await shown(row.url)
          if (page) parsed = detail(page, row.url)
        }
        const notes = [postingMarkdown(row.summary, row.url), parsed.notes].filter(Boolean).join('\n\n')
        if (blocked(parsed.notes)) throw Error('empty')
        return {
          company: row.company || company,
          source: provider,
          role: row.role,
          url: row.url,
          notes,
          notesFormat: 'markdown',
          deadline: parsed.deadline || '',
          time: parsed.time,
        }
      }),
    )
    for (const item of batch)
      if (item.status === 'fulfilled') result.push(item.value)
      else failures++
  }
  return {
    rows: result,
    total: rows.length,
    error: failures ? '공고 ' + failures + '건의 상세 내용을 읽지 못했어요.' : '',
  }
}
module.exports = { scanSources, readCareers, boardSpec, detail }
