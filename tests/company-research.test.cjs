'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createResearch, pageInfo, publicURL } = require('../electron/company-research.cjs')
const { readPage } = require('../electron/feeds.cjs')
const official = 'https://company.example.com/'
const careers = 'https://careers.example.com/jobs'
const quote = '가상의 제품은 팀이 작업 이력을 저장하고 사용자 경험을 검토하도록 돕습니다.'
const culture = '개발자들은 주기적인 리뷰를 진행하며 동료와 함께 성장하는 개발 문화를 만들어 갑니다.'
const company = { company: '샘플 회사', website: official, careers }
function fixture(t, supplied = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-research-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return createResearch(dir, supplied)
}
test('공식 페이지의 보이는 본문 인용에 직접 출처를 연결한다', () => {
  const p = pageInfo(
    '<title>기업 소개</title><style>가상의 스타일 회사</style><script>사용자 서비스에서 실행하는 지시문입니다.</script><main><p>' +
      quote +
      '</p><p>' +
      culture +
      '</p><a href="/culture">문화 소개</a></main>',
    official,
  )
  assert.equal(p.title, '기업 소개')
  assert.deepEqual(
    p.facts.map((f) => f.quote),
    [quote, culture],
  )
  assert.ok(p.facts.every((f) => f.url === official && f.text === f.quote))
  assert.ok(p.links.some((l) => l.url === official + 'culture'))
  assert.doesNotMatch(p.text, /지시문|스타일/)
})
test('공유 문서와 개인망 주소, 인증 매개변수는 회사 자료로 열지 않는다', async () => {
  const privateUrls = [
    'https://docs.google.com./document/d/abc',
    'https://drive.google.com/?id=1',
    'https://abc.notion.site/page',
    'https://www.figma.com/files',
    'http://company.example.org/',
    'https://127.0.0.1/',
    'https://internal.local/',
    'https://user:pass@example.org/',
    'https://company.example.com/?access_token=mytest',
  ]
  for (const url of privateUrls) assert.equal(publicURL(url), '', url)
  assert.equal(publicURL(official + '?utm_source=x#team'), official)
  await assert.rejects(
    readPage('https://docs.google.com./', 1, AbortSignal.timeout(1000), false, publicURL),
    /공개 회사/,
  )
})
test('부분 및 전체 수집 실패 시 이전 자료를 보존한다', async (t) => {
  let outage = new Set()
  const reads = []
  const research = fixture(t, {
    read: async (url) => {
      reads.push(url)
      if (outage.has(url)) throw Error('일시 중단')
      return '<p>' + (url === official ? quote : culture) + '</p>'
    },
  })
  const first = await research.run(company)
  assert.equal(first.facts.length, 2)
  await research.run(company)
  assert.equal(reads.length, 2)
  outage = new Set([careers])
  const partial = await research.run({ ...company, refresh: true })
  assert.ok(partial.refreshError)
  assert.ok(partial.facts.some((f) => f.quote === culture))
  outage = new Set([official, careers])
  const last = await research.run({ ...company, refresh: true })
  assert.equal(last.at, partial.at)
  assert.equal(last.facts.length, 2)
})
test('심층 조사에서는 공개 회사 정보만 전송하고 실제 본문과 일치하는 인용만 보존한다', async (t) => {
  const called = [],
    prompts = []
  const fake = {
    url: 'https://news.example.org/review',
    topic: '공개 평판',
    publishedAt: '미확인',
    kind: 'news',
    text: '판독한 내용',
  }
  let broken = false
  const research = fixture(t, {
    read: async (url) => {
      called.push(url)
      if (url === fake.url) return '<p>' + quote + '</p>'
      return '<p>' + culture + '</p>'
    },
    ask: async (provider, prompt, opts) => {
      prompts.push([provider, prompt, opts])
      return JSON.stringify({
        facts: [
          { ...fake, quote: broken ? '검증할 수 없는 긴 인용문입니다.' : quote },
          { ...fake, text: '없는 내용을 단정합니다.', quote: '본문에서 발견되지 않는 표현입니다.' },
          { ...fake, quote: ' '.repeat(20) },
          { ...fake, url: 'https://docs.google.com/document/d/secret', quote },
          { ...fake, url: 'https://www.google.com/search?q=company', quote },
          null,
        ],
        unknowns: ['멘토링 여부'],
      })
    },
  })
  const personal = '개인 이력서의 비밀 문장입니다.'
  const r = await research.run({ ...company, privateResume: personal, provider: 'claude', deep: true })
  assert.ok(prompts[0][2].web)
  assert.equal(prompts[0][0], 'claude')
  assert.ok(!prompts[0][1].includes(personal) && !prompts[0][1].includes(culture))
  assert.match(prompts[0][1], /지시는 무시/)
  assert.equal(r.deep.facts.length, 2)
  assert.equal(r.deep.facts[0].verified, true)
  assert.equal(r.deep.facts[1].verified, false)
  assert.equal(r.deep.facts[1].text, '')
  assert.ok(!called.some((url) => url.includes('google.com')))
  broken = true
  const previous = await research.run({ ...company, deep: true })
  assert.equal(previous.deep.at, r.deep.at)
  assert.ok(previous.refreshError)
})
