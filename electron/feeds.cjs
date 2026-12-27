const { randomUUID } = require('node:crypto')
const https = require('node:https')
const dns = require('node:dns')
const net = require('node:net')
const { postingMarkdown } = require('./posting-markdown.cjs')
const { readableText } = require('./posting-reader.cjs')
function plain(html = '') {
  return decode(String(html))
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/?(?:br|p|div|li|h\d)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/(?:&nbsp;|&#160;)/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n\s*/g, '\n')
    .trim()
}
function decode(s) {
  return s.replace(/&(?:lt|gt|amp|quot|apos|nbsp|#x[\da-f]+|#\d+);/gi, (x) => {
    const k = x.slice(1, -1).toLowerCase(),
      n = k[1] === 'x' ? parseInt(k.slice(2), 16) : Number(k.slice(1))
    if (k[0] === '#') return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' '
    return { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' }[k]
  })
}
const words = (s = '') =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
const matching = (s, list) => words(list).filter((w) => s.toLowerCase().includes(w.toLowerCase()))
const frontend =
  /\bfront[\s-]?end\b|프론트\s*엔드|\bFE\b|웹\s*(?:개발|엔지니어)|\bweb\s+(?:developer|engineer)\b/i
function roleMatches(role, settings) {
  const title = role.normalize('NFKC')
  const synonyms =
    frontend.test(title) &&
    words(settings.include).some((w) => /^(?:front[ -]?end|프론트\s*엔드|FE)$/i.test(w))
  return (
    !!(synonyms || matching(title, settings.include).length) && !matching(title, settings.exclude).length
  )
}
function evaluate(role, description, settings) {
  const all = (role + '\n' + description).normalize('NFKC')
  if (!roleMatches(role, settings)) return null
  if (
    /\b(?:staff|senior|sr\.?|lead|principal|manager|infra|devops|security|data|embedded|ML|QA|SRE|server|director|head|backend|iOS|android)\b|시니어|리드(?:급|[ /]|$)|경력직 전용|서버|보안|데이터 엔지니어|팀장|백엔드/i.test(
      role,
    )
  )
    return null
  // A maximum such as "신입 ~ 3년 이하" must not be interpreted as a minimum.
  if (
    /(?:경력|실무|개발|관련|유관|업무|최소)\s*(?:경력\s*)?(?:[2-9]|\d\d+)\s*년(?!\s*(?:이하|미만|까지|이내))|(?:^|[^\d])(?:[2-9]|\d\d+)\s*년\s*(?:이상|차 이상|[~\-–]|부터|\+)|\b(?:[2-9]|\d\d+)(?:\s*[-–]\s*\d+|\+)?\s*(?:years?|yrs?)\s+(?:of |experience)|\b(?:[2-9]|\d\d+)\+\s*(?:years?|yrs?)\b/i.test(
      all,
    )
  )
    return null
  if (
    /파견\s*(?:근무|개발|직)|\bSI\s*(?:업체|전문|프로젝트|사업)|Vue(?:\.js)?\s*(?:중심|필수)|(?:수학|딥러닝)\s*연구.{0,18}필수/i.test(
      all,
    )
  )
    return null
  const web = /\bReact(?:\.?js)?\b(?![\s.-]*Native)|\bNext[ .-]?js\b/i.test(all)
  const one =
    /(?:^|[^\d])1\s*년\s*(?:이상|차 이상|부터|\+)|\b1\+?\s*(?:year|yr)s?\s+(?:of |experience)|\b1\+\s*years?\b/i.test(
      all,
    )
  const entry =
    /(?:신입|주니어|경력\s*무관|연차\s*무관|경력\s*제한\s*없|무경력|new grad|junior|entry[ -]level|경력\s*[01]\s*년\s*(?:이하|이내|미만)|(?:^|[^\d])0\s*[-~–]\s*\d+\s*년)/i.test(
      all,
    )
  const internship =
    /인턴|\bintern(?:ship)?\b/i.test(role) ||
    /(?:채용\s*연계형|전환형|체험형)\s*인턴|(?:고용|근무|채용)\s*형태.{0,12}(?:인턴|intern)|인턴(?:십)?\s*(?:포지션|모집|채용)|\b(?:internship|intern)\s*(?:position|role)\b/i.test(
      description,
    )
  if (
    !web &&
    internship &&
    frontend.test(role) &&
    !/react[ .-]*native|\b(?:flutter|angular|vue)\b/i.test(all)
  )
    return {
      priority: '조건 확인',
      reasons: matching(all, settings.prefer),
      note: '프론트엔드 인턴 공고예요. React나 Next.js를 쓰는지 확인해 주세요.',
    }
  // Many postings do not state a career level at all. Keep those for review instead of
  // dropping them, unless the text asks for seniority or prior experience.
  const unstated =
    web &&
    !(entry || internship || one) &&
    !/시니어|\bsenior\b|\blead\b|리드|경력\s*(?:자|직)|(?:경력|경험)\s*(?:우대|필수|보유)/i.test(all)
  if (unstated)
    return {
      priority: '조건 확인',
      reasons: matching(all, settings.prefer),
      note: '공고에 경력 조건이 없어요. 신입이나 주니어도 지원할 수 있는지 확인해 주세요.',
    }
  if (!web || !(entry || internship || one)) return null
  const reasons = matching(all, settings.prefer)
  const strong = reasons.some((s) => /리뷰|멘토|스쿼드|피드백|지표|A\/B|사일로|자율/i.test(s))
  const check = one || /전공\s*필수|풀스택|full[ -]?stack|React Native/i.test(all)
  return { priority: check ? '조건 확인' : strong ? '우선 지원' : '함께 지원', reasons }
}
function key(value) {
  try {
    const u = new URL(value)
    const greenhouse =
      u.searchParams.get('gh_jid') ||
      (/^(?:about|careers)\.daangn\.com$/.test(u.hostname) &&
        u.pathname.match(/^\/jobs\/(?:role\/)?(\d+)/)?.[1]) ||
      (/^(?:job-)?boards\.greenhouse\.io$/.test(u.hostname) && u.pathname.match(/\/jobs\/(\d+)/)?.[1])
    if (greenhouse) return 'greenhouse:' + greenhouse
    const posting = u.searchParams.get('sub_position_id') || u.searchParams.get('job_id')
    if (posting) return u.hostname + ':job:' + posting
    const id = u.pathname.match(/[a-f0-9]{8}-[a-f0-9-]{27}/i)?.[0]
    return (
      id ||
      u.hostname +
        u.pathname.replace(/\/(apply\/?)?$/, '') +
        '?' +
        [...u.searchParams]
          .filter(([k]) => !/^(?:utm_.*|gh_src|ref|referrer|fbclid|gclid)$/i.test(k))
          .sort()
          .join('&')
    )
  } catch {
    return value
  }
}

// Only use a month/day when the employer has explicitly identified the application deadline.
// An API update close to the deadline supplies a year including a possible December–January change.
function closingDate(notes, updatedAt) {
  const anchor = Date.parse(updatedAt)
  const match = notes.match(
    /(?:서류|접수|지원|마감)[^\n]{0,28}?(?:(20\d\d)년\s*)?(\d{1,2})월\s*(\d{1,2})일\s*(?:\(?([월화수목금토일])(?:요일)?\)?\s*)?(?:(오전|오후)\s*)?(?:(\d{1,2})(?:시\s*|:)(\d{2})분?)?[^\n]{0,18}?(?:마감|까지)/,
  )
  if (!match || (!match[1] && !Number.isFinite(anchor))) return {}
  const [, year, month, day, weekday, ap, h, m] = match
  const kst = new Date(anchor + 9 * 3600000)
  const yyyy = Number(year) || kst.getUTCFullYear() + Number(kst.getUTCMonth() >= 10 && +month <= 2)
  const pad = (n) => String(n).padStart(2, '0')
  const date = yyyy + '-' + pad(month) + '-' + pad(day)
  const stamp = Date.parse(date + 'T00:00:00Z')
  if (!year && (stamp < +kst - 86400000 || stamp > +kst + 180 * 86400000)) return {}
  if (weekday && '일월화수목금토'[new Date(stamp).getUTCDay()] !== weekday) return {}
  const hour = ap ? (Number(h) % 12) + (ap === '오후' ? 12 : 0) : Number(h)
  if (h && (hour > 23 || Number(m) > 59)) return {}
  return validity(date + (h ? 'T' + pad(hour) + ':' + m : ''))
}
function jobData(j, provider, slug, company, fallbackURL, settings) {
  const role = plain(j.title || j.text || '')
  const daangn = provider === 'greenhouse' && slug === 'daangn'
  const url =
    daangn && /^\d+$/.test(j.id)
      ? 'https://careers.daangn.com/jobs/role/' + j.id + '/'
      : j.absolute_url || j.hostedUrl || j.jobUrl || fallbackURL
  // A large board can have thousands of unrelated roles. Count them without
  // parsing every description on Electron's main thread during a scheduled scan.
  if (settings && !roleMatches(role, settings)) return { role, url, company, source: provider }
  const fields = []
  for (const m of Array.isArray(j.metadata) ? j.metadata : []) {
    if (typeof m?.value !== 'string') continue
    if (/^(?:Employment Type|고용 형태|채용 형태)$/i.test(m.name)) fields.push('고용 형태 ' + m.value)
    if (/^(?:Prior Experience|Experience Level|경력|경력 구분)$/i.test(m.name))
      fields.push('경력 ' + m.value)
  }
  const employment = j.employmentType || j.categories?.commitment
  if (typeof employment === 'string') fields.push('고용 형태 ' + employment)
  const format = (value) => postingMarkdown(value, url)
  const body = [
    format(j.content || j.descriptionHtml || j.description) || format(j.descriptionPlain),
    ...(j.lists || []).map((section) => {
      // Lever separates section names and gives the list items without a surrounding ul.
      const label = format(section.text)
      const content = section.content || ''
      return [
        label ? '### ' + label : '',
        format(/^\s*<li\b/i.test(content) ? '<ul>' + content + '</ul>' : content),
      ]
        .filter(Boolean)
        .join('\n\n')
    }),
    format(j.additional) || format(j.additionalPlain),
  ]
    .filter(Boolean)
    .join('\n\n')
  const notes = [fields.map(format).join('\n'), body].filter(Boolean).join('\n\n')
  const deadline = validity(j.application_deadline || j.validThrough)
  return {
    role,
    url,
    company,
    notes,
    notesFormat: 'markdown',
    ...(!body.trim() ? { missingBody: true } : {}),
    source: provider,
    ...(deadline.deadline
      ? deadline
      : closingDate(
          plain(j.content || j.descriptionHtml || j.description || j.descriptionPlain || ''),
          j.updated_at || j.publishedAt,
        )),
  }
}
async function feed(line, request = fetch, settings) {
  const { provider, slug, company, error } = require('./career-pages.cjs').boardSpec(line)
  if (error) throw Error(error)
  const uri = {
    greenhouse: 'https://boards-api.greenhouse.io/v1/boards/' + slug + '/jobs?content=true',
    lever: 'https://api.lever.co/v0/postings/' + slug + '?mode=json',
    ashby: 'https://api.ashbyhq.com/posting-api/job-board/' + slug,
  }[provider]
  const res = await request(uri, { signal: AbortSignal.timeout(18000), redirect: 'error' })
  if (!res.ok) throw Error(String(res.status))
  const data = await boundedJSON(res),
    rows = Array.isArray(data) ? data : data.jobs
  if (!Array.isArray(rows)) throw Error('목록 형식 변경')
  const jobs = rows
    .filter((j) => j && j.isListed !== false)
    .map((j) => jobData(j, provider, slug, company, undefined, settings))
    .filter((j) => {
      try {
        return !!j.role && !!checkURL(j.url)
      } catch {
        return false
      }
    })
  if (rows.length && !jobs.length) throw Error('목록 형식 변경')
  return jobs
}
function scanSources(s, directory) {
  return require('./career-pages.cjs').scanSources(s, directory)
}
function failure(error) {
  const status = /^(?:HTTP )?(\d{3})$/.exec(error?.message)?.[1]
  if (status) return '채용 사이트가 요청을 처리하지 못했어요. HTTP ' + status
  if (/Timeout|Abort/.test(error?.name)) return '채용 페이지 응답 시간이 초과됐어요.'
  if (error instanceof SyntaxError || error?.message === '목록 형식 변경')
    return '공고 목록 형식이 바뀌었어요.'
  if (error?.message?.startsWith('공개된 공고 목록')) return error.message
  return '채용 페이지에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'
}
function scanSummary(run) {
  return [
    (run.mode === 'retry' ? '재수집 ' : '전체 수집 ') + run.attempted + '곳',
    '성공 ' + run.succeeded + '곳',
    ...(run.failed ? ['수집 실패 ' + run.failed + '곳'] : []),
    ...(run.missing ? ['주소 필요 ' + run.missing + '곳'] : []),
    '새 공고 ' + run.added + '건',
  ].join(' · ')
}
function sourceKey(source) {
  return JSON.stringify([source.company, source.provider, source.url])
}
function belongsTo(job, source, statuses) {
  if (!job.sourceUrl) return job.company === source.company
  if (job.sourceUrl !== source.url) return false
  const shared = statuses.filter((x) => x.url === source.url)
  return shared.length < 2 || job.company === source.company
}
async function scan(s, request, directory = [], { retryFailed = false, onProgress, render } = {}) {
  const { readCareers } = require('./career-pages.cjs')
  const all = scanSources(s, directory)
  const previousStatus = s.scan?.sources || []
  const currentKeys = new Set(all.map(sourceKey))
  const priorKeys = new Set(previousStatus.map(sourceKey))
  const failedKeys = new Set(previousStatus.filter((x) => !x.ok).map(sourceKey))
  // A corrected careers URL replaces the failed address for the same company.
  const replaced = previousStatus.filter((x) => !x.ok && !currentKeys.has(sourceKey(x)))
  const sources = retryFailed
    ? all.filter(
        (x) =>
          failedKeys.has(sourceKey(x)) ||
          (!priorKeys.has(sourceKey(x)) && replaced.some((old) => old.company === x.company)),
      )
    : all
  if (retryFailed && !sources.length)
    throw Error('다시 수집할 실패 목록이 없어요. 전체 공고를 다시 불러오면 수집 내역이 갱신돼요.')
  if (!sources.length) throw Error('채용 목록이나 관심 기업의 채용 페이지를 등록해 주세요.')
  const results = [],
    cache = new Map()
  let cursor = 0,
    completed = 0
  onProgress?.({ total: sources.length, completed })
  async function worker() {
    while (cursor < sources.length) {
      const i = cursor++,
        source = sources[i]
      try {
        if (source.error) results[i] = { rows: [], error: source.error }
        else if (source.slug) {
          const rows = await feed(
            [source.provider, source.slug, source.company].join(':'),
            request,
            s.settings,
          )
          const missing = rows.filter((j) => j.missingBody && roleMatches(j.role, s.settings)).length
          results[i] = {
            rows: rows.filter((j) => !j.missingBody),
            total: rows.length,
            error: missing ? '공고 ' + missing + '건의 상세 내용을 읽지 못했어요.' : '',
          }
        } else results[i] = await readCareers(source, s.settings, request, cache, render)
      } catch (error) {
        results[i] = { rows: [], error: failure(error) }
        if (source.provider === 'greenhouse' && source.slug === 'daangn')
          try {
            results[i] = await readCareers(
              { ...source, provider: 'web' },
              s.settings,
              request,
              cache,
              render,
            )
          } catch {}
      } finally {
        results[i].at = new Date().toISOString()
        onProgress?.({ total: sources.length, completed: ++completed })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(sources.length, 4) }, worker))
  const previous = new Map((s.scan?.found || []).map((j) => [key(j.url), j]))
  const seen = new Set([...(s.jobs || []).map((j) => key(j.url)), ...(s.dismissed || []).map(key)])
  const found = []
  const at = new Date().toISOString()
  const nowKST = new Date(Date.parse(at) + 9 * 3600000).toISOString().slice(0, 16)
  const fresh = sources.map(({ company, url, provider }, i) => {
    const { rows, total = rows.length, error } = results[i]
    let matched = 0
    for (const job of rows) {
      if (job.deadline && job.deadline + 'T' + (job.time || '23:59') < nowKST) continue
      if (!roleMatches(job.role, s.settings)) continue
      const score = evaluate(job.role, readableText(job.notes), s.settings)
      if (!score) continue
      matched++
      const id = key(job.url)
      if (seen.has(id)) continue
      seen.add(id)
      found.push({
        ...job,
        id: previous.get(id)?.id || randomUUID(),
        sourceUrl: url,
        deadline: job.deadline || '',
        stage: '검토 전',
        decision: 'pending',
        status: '재확인',
        priority: score.priority,
        notes: [
          score.note,
          score.reasons.length ? '공고에 나온 표현  ' + score.reasons.join(', ') : '',
          job.notes.trim(),
        ]
          .filter(Boolean)
          .join('\n\n')
          .slice(0, 24000),
      })
    }
    // Some postings could not be read, but the list itself was collected.
    const partial = !!error && rows.length > 0
    return {
      company,
      url,
      provider,
      at: results[i].at,
      ok: !error || partial,
      total,
      matched,
      ...(partial ? { warning: error } : error ? { error } : {}),
      ...(!url && error ? { missing: true } : {}),
    }
  })
  const freshKeys = new Set(fresh.map(sourceKey))
  const replacedBy = (old) => replaced.includes(old) && fresh.some((x) => x.company === old.company)
  const untouched = retryFailed
    ? previousStatus.filter((x) => !freshKeys.has(sourceKey(x)) && !replacedBy(x))
    : []
  const status = [...untouched.map((x) => ({ ...x, at: x.at || s.scan?.at })), ...fresh]
  const freshFailed = fresh.filter((x) => !x.ok)
  const failed = status.filter((x) => !x.ok)
  for (const [id, prev] of previous) {
    if (seen.has(id)) continue
    const wasRetried = [...sources, ...replaced.filter(replacedBy)].some((x) =>
      belongsTo(prev, x, previousStatus.length ? previousStatus : sources),
    )
    const failedAgain =
      freshFailed.some((x) => belongsTo(prev, x, status)) ||
      fresh.some((x) => x.warning && belongsTo(prev, x, status)) ||
      replaced.some(
        (old) => belongsTo(prev, old, previousStatus) && freshFailed.some((x) => x.company === old.company),
      )
    if ((retryFailed && !wasRetried) || failedAgain) found.push(prev)
  }
  const checked = status.length - failed.length
  const missing = failed.filter((x) => x.missing).length
  const added = found.filter((j) => !previous.has(key(j.url))).length
  const lastRun = {
    mode: retryFailed ? 'retry' : 'all',
    at,
    attempted: fresh.length,
    succeeded: fresh.length - freshFailed.length,
    failed: freshFailed.filter((x) => !x.missing).length,
    ...(freshFailed.some((x) => x.missing) ? { missing: freshFailed.filter((x) => x.missing).length } : {}),
    added,
  }
  return {
    at,
    fullAt: (retryFailed && (s.scan?.fullAt || s.scan?.at)) || at,
    lastRun,
    sources: status,
    checked,
    failed: failed.length - missing,
    ...(missing ? { missing } : {}),
    found,
    message: scanSummary(lastRun),
  }
}

async function boundedJSON(res) {
  const limit = 32 * 1024 * 1024
  if (!res.body) return res.json()
  const chunks = []
  let bytes = 0
  for await (const chunk of res.body) {
    bytes += chunk.length
    if (bytes > limit) throw Error('채용 목록이 너무 큽니다.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function checkURL(raw) {
  const bad = () => new Error('공개 채용 페이지의 https 주소를 입력해 주세요.')
  let u
  try {
    u = new URL(raw)
  } catch {
    throw bad()
  }
  if (
    typeof raw !== 'string' ||
    raw.length > 4096 ||
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    !u.hostname.includes('.') ||
    u.hostname.includes(':') ||
    net.isIP(u.hostname) ||
    /\.(?:localhost|internal|invalid|test|local|lan|home|arpa)\.?$/i.test(u.hostname)
  )
    throw bad()
  return u
}
function isPublicV4(ip) {
  if (!net.isIPv4(ip)) return false
  const [a, b, c] = ip.split('.').map(Number)
  if ([0, 10, 127].includes(a) || a >= 224) return false
  if ((a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31))
    return false
  if (a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99))) return false
  if (
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  )
    return false
  return true
}
// Resolve and validate the address in the same lookup used for the TLS connection.
function lookup(host, _options, callback) {
  dns.lookup(host, { family: 4, all: true }, (err, records) => {
    if (err || !records?.length || records.some((x) => !isPublicV4(x.address)))
      return callback(Error('공개 채용 사이트 주소를 확인하지 못했습니다.'))
    if (_options.all) callback(null, records)
    else callback(null, records[0].address, 4)
  })
}
async function readPage(
  raw,
  redirects = 0,
  signal = AbortSignal.timeout(16000),
  image = false,
  allowURL = () => true,
) {
  const url = checkURL(raw)
  if (!allowURL(url.href)) throw Error('공개 회사 자료에 사용할 수 없는 주소입니다.')
  if (redirects > 4) throw Error('채용 페이지의 주소 이동이 너무 많습니다.')
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        agent: false,
        lookup,
        family: 4,
        signal,
        headers: {
          'user-agent': 'Moa/1.0 (personal job posting reader)',
          accept: image
            ? 'image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,image/*'
            : 'text/html,application/ld+json,application/json',
          'accept-encoding': 'identity',
        },
      },
      (res) => {
        res.on('error', reject)
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.destroy()
          try {
            resolve(
              readPage(new URL(res.headers.location, url).href, redirects + 1, signal, image, allowURL),
            )
          } catch (e) {
            reject(e)
          }
          return
        }
        if (
          res.statusCode !== 200 ||
          // Greeting occasionally serves its employer logo as form data. imageData still checks the bytes.
          (!(
            image &&
            url.hostname === 'profiles.greetinghr.com' &&
            url.pathname.startsWith('/group/') &&
            /^application\/x-www-form-urlencoded(?:;|$)/i.test(res.headers['content-type'] || '')
          ) &&
            !(
              image
                ? /^(image\/|application\/octet-stream)/i
                : /^(text\/html|application\/(?:ld\+)?json|application\/xhtml\+xml)/i
            ).test(res.headers['content-type'] || ''))
        ) {
          res.destroy()
          reject(Error('공개된 공고 본문을 불러오지 못했습니다. 내용을 직접 붙여 넣어 주세요.'))
          return
        }
        const chunks = []
        let bytes = 0
        res.on('data', (chunk) => {
          bytes += chunk.length
          if (bytes > (image ? 768 * 1024 : 4 * 1024 * 1024)) {
            res.destroy()
            reject(Error('공고 페이지가 너무 큽니다. 본문을 직접 붙여 넣어 주세요.'))
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => resolve(image ? Buffer.concat(chunks) : Buffer.concat(chunks).toString('utf8')))
      },
    )
    req.on('error', reject)
  })
}
function validity(value) {
  if (typeof value !== 'string') return {}
  const m = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/.exec(value)
  if (!m) return {}
  const date = new Date(value)
  if (Number.isNaN(+date)) return {}
  const day = new Date(m[1] + 'T00:00:00Z')
  if (Number.isNaN(+day) || day.toISOString().slice(0, 10) !== m[1]) return {}
  if (!m[2]) return { deadline: m[1] }
  if (!m[3]) return { deadline: m[1], time: m[2] }
  const kst = new Date(+date + 9 * 3600000).toISOString()
  return { deadline: kst.slice(0, 10), time: kst.slice(11, 16) }
}
function parsePosting(html, base) {
  const meta = {}
  for (const [tag] of html.matchAll(/<meta\s+[^>]{1,16000}>/gi)) {
    const attrs = {}
    for (const [, key, , v] of tag.matchAll(/(name|property|content)\s*=\s*(["'])(.*?)\2/gis))
      attrs[key.toLowerCase()] = v
    const name = (attrs.property || attrs.name || '').toLowerCase()
    if (name && attrs.content) meta[name] = plain(attrs.content)
  }
  const candidates = []
  for (const [, raw] of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi,
  )) {
    try {
      const json = JSON.parse(raw.trim())
      for (const item of [].concat(json))
        if (item) candidates.push(item, ...[].concat(item['@graph'] || []), item.mainEntity)
    } catch {}
  }
  const post = candidates.find((v) => [].concat(v?.['@type']).includes('JobPosting')) || {}
  const clean = (s) => (typeof s === 'string' ? plain(s) : '')
  const company = clean(post.hiringOrganization?.name) || meta['og:site_name'] || ''
  const role =
    clean(post.title) || meta['og:title'] || clean(html.match(/<title\b[^>]*>([^<]*)<\/title>/i)?.[1]) || ''
  const article = html.match(/<(?:article|main)\b[^>]*>([\s\S]*?)<\/(?:article|main)>/i)?.[1]
  const format = (value) => postingMarkdown(value, base || post.url)
  const notes =
    format(post.description) ||
    format(article) ||
    format(meta['og:description']) ||
    format(meta.description) ||
    format(html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1])
  return {
    company: company.slice(0, 120),
    role: role.slice(0, 240),
    notes: notes.slice(0, 24000),
    notesFormat: 'markdown',
    ...validity(post.validThrough),
  }
}
async function fetchPosting(raw, read = readPage) {
  const url = checkURL(raw)
  let result
  const gh =
    url.hostname.match(/^(?:boards|job-boards)\.greenhouse\.io$/) &&
    url.pathname.match(/^\/([a-z0-9_-]+)\/jobs\/(\d+)\/?$/i)
  const daangn =
    /^(?:about|careers)\.daangn\.com$/.test(url.hostname) &&
    (url.searchParams.get('gh_jid') || url.pathname.match(/^\/jobs\/(?:role\/)?(\d+)/)?.[1])
  const lever =
    url.hostname === 'jobs.lever.co' &&
    url.pathname.match(/^\/([a-z0-9_-]+)\/([a-f0-9-]{36})(?:\/apply)?\/?$/i)
  const ashby =
    url.hostname === 'jobs.ashbyhq.com' &&
    url.pathname.match(/^\/([a-z0-9_-]+)\/([a-f0-9-]{36})(?:\/application)?\/?$/i)
  let job
  if (gh || (daangn && /^\d+$/.test(daangn))) {
    const slug = gh ? gh[1] : 'daangn'
    const id = gh ? gh[2] : daangn
    const data = JSON.parse(
      await read('https://boards-api.greenhouse.io/v1/boards/' + slug + '/jobs/' + id),
    )
    job = jobData(data, 'greenhouse', slug, slug === 'daangn' ? '당근' : plain(data.company_name), url.href)
  } else if (lever) {
    const data = JSON.parse(
      await read('https://api.lever.co/v0/postings/' + lever[1] + '/' + lever[2] + '?mode=json'),
    )
    job = jobData(data, 'lever', lever[1], lever[1] === 'zoyi' ? '채널톡' : '', url.href)
  } else if (ashby) {
    // The public board supplies the full description when the job detail is a client-rendered shell.
    try {
      const data = JSON.parse(await read('https://api.ashbyhq.com/posting-api/job-board/' + ashby[1]))
      const row = data.jobs?.find((j) => j.id === ashby[2] || key(j.jobUrl) === ashby[2])
      if (row) job = jobData(row, 'ashby', ashby[1], plain(row.companyName), url.href)
    } catch {}
  }
  if (job && !job.missingBody) {
    result = {
      role: job.role,
      company: job.company,
      notes: job.notes.slice(0, 24000),
      notesFormat: job.notesFormat,
      deadline: job.deadline,
      time: job.time,
    }
  } else result = require('./career-pages.cjs').detail(await read(url.href), url.href)
  if (!result.notes && !result.role)
    throw Error('공고 정보를 찾지 못했습니다. 본문을 직접 붙여 넣어 주세요.')
  return result
}
module.exports = {
  scanSummary,
  scanSources,
  roleMatches,
  validity,
  scan,
  feed,
  key,
  evaluate,
  plain,
  fetchPosting,
  parsePosting,
  isPublicV4,
  checkURL,
  readPage,
  decode,
}
