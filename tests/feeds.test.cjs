const test = require('node:test')
const assert = require('node:assert/strict')
const {
  evaluate,
  key,
  feed,
  scan,
  plain,
  checkURL,
  isPublicV4,
  parsePosting,
  fetchPosting,
} = require('../electron/feeds.cjs')
const settings = {
  include: 'Frontend, 프론트엔드, Product Engineer, Software Engineer',
  exclude: '시니어, 백엔드',
  prefer: 'React, 코드 리뷰, 지표',
  feeds: 'greenhouse:example:예시\nlever:foo:두번째',
}
const role = 'Frontend Engineer'

test('junior web roles must use React or Next.js and accept junior applicants', () => {
  for (const requirements of [
    '웹 프론트엔드 신입',
    'React Native 신입',
    'React 3년 이상',
    'React 주니어 / 최소 2년',
    'React 인턴십 수료 우대. 경력 3년 이상',
    'React 인턴 경험 우대',
    'Next.js 시니어',
    'React 주니어 (4+ years of experience)',
    'React 업무 경력 12년 신입 불가',
  ])
    assert.equal(evaluate(role, requirements, settings), null, requirements)
  assert.equal(evaluate(role, '신입 ~ 3년 이하, React와 코드 리뷰', settings).priority, '우선 지원')
  assert.equal(evaluate(role, '경력 1년 이상 React 필수', settings).priority, '조건 확인')
  assert.equal(evaluate('프론트엔드 인턴', 'Next.js를 사용합니다.', settings).priority, '함께 지원')
  assert.equal(evaluate('Senior Software Engineer', 'React 신입', settings), null)
  assert.equal(evaluate('Product Engineer', '주니어 React, Vue.js 필수', settings), null)
})

test('job keys and rejected listings survive query variation and reruns', async () => {
  assert.equal(key('https://example.com/jobs/4/?utm_source=mail'), key('https://example.com/jobs/4'))
  const fixture = {
    title: '프론트엔드 주니어',
    content: '&lt;p&gt;React, 코드 리뷰&lt;/p&gt;',
    absolute_url: 'https://example.com/jobs/4',
  }
  const request = async (uri) =>
    uri.includes('lever')
      ? new Response('offline', { status: 500 })
      : Response.json({ jobs: [fixture, fixture] })
  const prev = { company: '두번째', url: 'https://example.org/10' }
  const state = { jobs: [], dismissed: [], settings, scan: { found: [prev] } }
  const result = await scan(state, request)
  assert.equal(result.found.length, 2)
  assert.equal(result.found[0].priority, '우선 지원')
  assert.match(result.message, /확인 실패/)
  assert.deepEqual(result.found[1], prev)
  assert.equal((await scan({ ...state, dismissed: [fixture.absolute_url] }, request)).found.length, 1)
  assert.equal(
    (await scan({ ...state, jobs: [{ url: fixture.absolute_url, stage: '포기' }] }, request)).found.length,
    1,
  )
})

test('all supported feed formats map to displayable data', async () => {
  const request = async (url) =>
    url.includes('ashby')
      ? Response.json({
          jobs: [{ title: 'Frontend', jobUrl: 'https://example.com', descriptionHtml: '<i>React</i>' }],
        })
      : Response.json([
          {
            text: 'Frontend',
            hostedUrl: 'https://example.org',
            lists: [{ text: '업무', content: '<p>React</p>' }],
          },
        ])
  assert.match((await feed('lever:example:예시', request))[0].notes, /React/)
  assert.match((await feed('ashby:example:예시', request))[0].notes, /React/)
  await assert.rejects(feed('unknown:example:예시', request))
})

test('posting URLs are limited to public HTTPS pages', async () => {
  for (const raw of [
    'file:///Users/name',
    'http://example.org/',
    'https://127.0.0.1',
    'https://0x7f000001',
    'https://example.local',
    'https://u:p@example.com',
    'https://[::1]/',
    'https://example.com:444/',
  ]) {
    await assert.rejects(fetchPosting(raw), /https/)
  }
  assert.equal(checkURL('https://jobs.example.org/abc').hostname, 'jobs.example.org')
  for (const ip of [
    '172.19.0.2',
    '100.65.1.1',
    '192.168.1.10',
    '10.0.0.1',
    '169.254.0.1',
    '::1',
    '127.0.0.1',
    '192.0.2.1',
    '198.51.100.12',
    '0.0.0.0',
  ])
    assert.equal(isPublicV4(ip), false)
  assert.equal(isPublicV4('1.1.1.1'), true)
})

test('posting metadata prefers JSON-LD and preserves date precision in Korea', () => {
  const raw = (value) =>
    '<meta property="og:title" content="Fallback"><script type="application/ld+json">' +
    JSON.stringify({
      '@graph': [
        {
          '@type': 'JobPosting',
          title: 'FE',
          hiringOrganization: { name: '채용사' },
          description: '<p>개발 &amp; 리뷰</p><script>ignore()</script>',
          validThrough: value,
        },
      ],
    }) +
    '</script>'
  const r = parsePosting(raw('2026-12-31T16:30:00Z').replace('</script>\",', '<\\/script>\",'))
  assert.equal(r.company, '채용사')
  assert.equal(r.role, 'FE')
  assert.equal(r.deadline, '2027-01-01')
  assert.equal(r.time, '01:30')
  assert.equal(r.notes, '개발 & 리뷰')
  const dateOnly = parsePosting(raw('2026-12-31').replace('</script>\",', '<\\/script>\",'))
  assert.equal(dateOnly.deadline, '2026-12-31')
  assert.equal(dateOnly.time, undefined)
  assert.equal(parsePosting('<meta content="공고 소개" name="description">').notes, '공고 소개')
  assert.equal(plain('&lt;script&gt;test&lt;/script&gt;<p>채용</p>'), '채용')
})
