const { randomUUID } = require('node:crypto')
const https = require('node:https')
const dns = require('node:dns')
const net = require('node:net')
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
function evaluate(role, description, settings) {
  const all = (role + '\n' + description).normalize('NFKC')
  if (!matching(role, settings.include).length || matching(role, settings.exclude).length) return null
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
  const web = /\bReact\b(?![\s.-]*Native)(?!ive)|\bNext\.?js\b/i.test(all)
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
    /(?:채용\s*연계형|전환형|체험형)\s*인턴|고용\s*형태.{0,12}인턴/.test(description)
  if (!web || !(entry || internship || one)) return null
  const reasons = matching(all, settings.prefer)
  const strong = reasons.some((s) => /리뷰|멘토|스쿼드|피드백|지표|A\/B|사일로|자율/i.test(s))
  const check = one || /전공\s*필수|풀스택|full[ -]?stack|React Native/i.test(all)
  return { priority: check ? '조건 확인' : strong ? '우선 지원' : '함께 지원', reasons }
}
function key(value) {
  try {
    const u = new URL(value)
    const id =
      u.searchParams.get('gh_jid') ||
      u.searchParams.get('job_id') ||
      u.pathname.match(/[a-f0-9]{8}-[a-f0-9-]{27}/i)?.[0]
    return (
      id ||
      u.hostname +
        u.pathname.replace(/\/(apply\/?)?$/, '') +
        '?' +
        [...u.searchParams]
          .filter(([k]) => !/^utm_|ref$/.test(k))
          .sort()
          .join('&')
    )
  } catch {
    return value
  }
}
async function feed(line, request = fetch) {
  const [provider, slug, company] = line.split(':').map((x) => x.trim())
  if (!company || !/^[-a-z0-9_]+$/i.test(slug) || !['greenhouse', 'lever', 'ashby'].includes(provider))
    throw Error('목록 형식 오류')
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
  return rows
    .map((j) => ({
      role: j.title || j.text || '',
      url: j.absolute_url || j.hostedUrl || j.jobUrl,
      company,
      notes:
        plain(j.content || j.descriptionPlain || j.descriptionHtml || j.description || '') +
        '\n' +
        (j.lists || []).map((x) => plain(x.text) + '\n' + plain(x.content)).join('\n'),
      source: provider,
    }))
    .filter((j) => /^https:\/\//i.test(j.url))
}
async function scan(s, request = fetch) {
  const sources = s.settings.feeds
    .split(/\n/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 25)
  if (!sources.length) throw Error('설정에서 채용 목록을 추가해 주세요.')
  const result = await Promise.allSettled(sources.map((x) => feed(x, request)))
  const failed = [],
    seen = new Set([...s.jobs.map((j) => key(j.url)), ...s.dismissed.map(key)])
  const found = []
  let total = 0
  result.forEach((res, i) => {
    if (res.status === 'rejected') {
      failed.push(sources[i].split(':').at(-1))
      return
    }
    total += res.value.length
    for (const job of res.value) {
      const score = evaluate(job.role, job.notes, s.settings)
      if (
        !score ||
        seen.has(key(job.url)) ||
        s.jobs.some((j) => j.company === job.company && j.role === job.role)
      )
        continue
      seen.add(key(job.url))
      found.push({
        ...job,
        id: randomUUID(),
        deadline: '',
        stage: '관심 기업',
        status: '재확인',
        priority: score.priority,
        notes:
          (score.reasons.length ? '공고에 나온 표현  ' + score.reasons.join(', ') + '\n\n' : '') +
          job.notes.trim().slice(0, 24000),
      })
    }
  })
  for (const prev of s.scan?.found || [])
    if (failed.includes(prev.company) && !seen.has(key(prev.url))) found.push(prev)
  return {
    at: new Date().toISOString(),
    message:
      sources.length -
      failed.length +
      '곳의 공고 ' +
      total +
      '건을 확인했어요.' +
      (failed.length ? ' 확인 실패  ' + failed.join(', ') : ''),
    found,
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
async function readPage(raw, redirects = 0, signal = AbortSignal.timeout(16000), image = false) {
  const url = checkURL(raw)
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
            resolve(readPage(new URL(res.headers.location, url).href, redirects + 1, signal, image))
          } catch (e) {
            reject(e)
          }
          return
        }
        if (
          res.statusCode !== 200 ||
          !(
            image
              ? /^(image\/|application\/octet-stream)/i
              : /^(text\/html|application\/(?:ld\+)?json|application\/xhtml\+xml)/i
          ).test(res.headers['content-type'] || '')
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
function parsePosting(html) {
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
  const notes =
    clean(post.description) ||
    clean(article) ||
    meta['og:description'] ||
    meta.description ||
    clean(html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1])
  return {
    company: company.slice(0, 120),
    role: role.slice(0, 240),
    notes: notes.slice(0, 24000),
    ...validity(post.validThrough),
  }
}
async function fetchPosting(raw) {
  const url = checkURL(raw)
  let result
  const gh =
    url.hostname.match(/^(?:boards|job-boards)\.greenhouse\.io$/) &&
    url.pathname.match(/^\/([a-z0-9_-]+)\/jobs\/(\d+)\/?$/i)
  const daangn = url.hostname === 'about.daangn.com' && url.searchParams.get('gh_jid')
  const lever =
    url.hostname === 'jobs.lever.co' &&
    url.pathname.match(/^\/([a-z0-9_-]+)\/([a-f0-9-]{36})(?:\/apply)?\/?$/i)
  if (gh || (daangn && /^\d+$/.test(daangn))) {
    const data = JSON.parse(
      await readPage(
        'https://boards-api.greenhouse.io/v1/boards/' +
          (gh ? gh[1] : 'daangn') +
          '/jobs/' +
          (gh ? gh[2] : daangn),
      ),
    )
    result = {
      role: plain(data.title),
      company: daangn ? '당근' : plain(data.company_name),
      notes: plain(data.content).slice(0, 24000),
    }
  } else if (lever) {
    const data = JSON.parse(
      await readPage('https://api.lever.co/v0/postings/' + lever[1] + '/' + lever[2] + '?mode=json'),
    )
    result = {
      role: plain(data.text),
      company: lever[1] === 'zoyi' ? '채널톡' : '',
      notes: [
        data.descriptionPlain,
        ...(data.lists || []).map((v) => v.text + '\n' + v.content),
        data.additionalPlain,
      ]
        .map(plain)
        .join('\n')
        .trim()
        .slice(0, 24000),
    }
  } else result = parsePosting(await readPage(url.href))
  if (!result.notes && !result.role)
    throw Error('공고 정보를 찾지 못했습니다. 본문을 직접 붙여 넣어 주세요.')
  return result
}
module.exports = {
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
