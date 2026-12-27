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
  assert.match(result.message, /수집 실패/)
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

const { scanSources } = require('../electron/feeds.cjs')
const empty = { settings: { ...settings, feeds: '' }, jobs: [], dismissed: [] }
const html = (s) => new Response(s, { headers: { 'content-type': 'text/html' } })
const ld = (value) => '<script type="application/ld+json">' + JSON.stringify(value) + '</script>'
const next = (pageProps) =>
  '<script id="__NEXT_DATA__" type="application/json">' +
  JSON.stringify({ props: { pageProps } }) +
  '</script>'

test('Daangn exposes the public detail page, Korean deadline and employment fields without unrelated metadata', async () => {
  const row = {
    id: 6338693003,
    title: 'Software Engineer, Frontend (인턴) - 중고차',
    absolute_url: 'https://about.daangn.com?gh_jid=6338693003',
    updated_at: '2026-12-10T04:46:04-05:00',
    first_published: '2025-01-25T06:58:29-05:00',
    metadata: [
      { name: 'Employment Type', value: '인턴' },
      { name: 'Prior Experience', value: '신입/경력' },
      { name: 'Other', value: 'do-not-import' },
    ],
    content:
      '&lt;p&gt;프론트엔드: React, TypeScript&lt;/p&gt;서류는 12월 27일 일요일 23시 59분 마감 예정입니다.',
  }
  const [job] = await feed('greenhouse:daangn:당근', async () => Response.json({ jobs: [row] }))
  assert.equal(job.url, 'https://careers.daangn.com/jobs/role/6338693003/')
  assert.equal(key(job.url), key(row.absolute_url))
  assert.equal(key(job.url), key('https://job-boards.greenhouse.io/daangn/jobs/6338693003'))
  assert.equal(job.deadline, '2026-12-27')
  assert.equal(job.time, '23:59')
  assert.doesNotMatch(job.notes, /do-not-import/)
  assert.ok(evaluate(job.role, job.notes, settings))
})

test('a new URL for the same role is offered once, refreshed every scan and suppressed by its canonical ID', async () => {
  const job = {
    id: 200,
    title: 'Frontend Engineer',
    content: 'ReactJS',
    metadata: [{ name: 'Employment Type', value: 'Internship' }],
  }
  let calls = 0
  const request = async () => {
    calls++
    return Response.json({ jobs: [job] })
  }
  const state = {
    ...empty,
    jobs: [{ company: '당근', role: job.title, url: 'https://about.daangn.com?gh_jid=100' }],
  }
  const first = await scan(state, request)
  assert.equal(first.found.length, 1)
  assert.equal(first.found[0].url, 'https://careers.daangn.com/jobs/role/200/')
  job.content = 'ReactJS 코드 리뷰'
  const second = await scan({ ...state, scan: first }, request)
  assert.equal(second.found[0].id, first.found[0].id)
  assert.equal(second.found[0].priority, '우선 지원')
  assert.equal(
    (await scan({ ...state, dismissed: ['https://about.daangn.com?gh_jid=200'] }, request)).found.length,
    0,
  )
  assert.equal(calls, 3)
})

test('interests combine saved company names, directory aliases and ATS links without scanning private documents', () => {
  const state = {
    ...empty,
    settings,
    jobs: [
      { company: '이전', archived: true, url: 'https://jobs.lever.co/former/some' },
      { company: 'Another', url: 'https://jobs.ashbyhq.com/newfirm/123?ref=xyz' },
      { company: '예시', url: 'https://job-boards.greenhouse.io/example/jobs/1' },
      { company: '로컬', url: 'https://notion.site/secret' },
      { company: '기타', url: 'https://docs.google.com/document/abc' },
    ],
    companies: {
      'org:새회사': { name: '새 회사', careers: 'https://work.example.org/jobs?token=secret#section' },
    },
  }
  const profiles = [
    { company: '이름', aliases: ['로컬'], careers: 'https://jobs.lever.co/local' },
    { company: '무관', careers: 'https://jobs.lever.co/no' },
  ]
  const sources = scanSources(state, profiles)
  assert.deepEqual(sources.map((s) => s.slug).filter(Boolean), ['example', 'foo', 'newfirm', 'local'])
  assert.equal(sources.find((s) => s.company === '새 회사').url, 'https://work.example.org/jobs')
  assert.ok(sources.find((s) => s.company === '기타').error)
  assert.doesNotMatch(JSON.stringify(sources), /secret|google|notion|former|무관/)
  assert.equal(
    scanSources({ ...state, settings: { ...settings, watchCompanies: false } }, profiles).length,
    2,
  )
})

test('public career lists follow a jobs index, parse Korean job cards and retain partial failures', async () => {
  const url = 'https://demo.ninehire.site/'
  const state = {
    ...empty,
    companies: { 'org:신규': { name: '신규', careers: url } },
    scan: { found: [{ company: '신규', role: 'FE', url: url + 'job_posting/b', sourceUrl: url }] },
  }
  const pages = new Map([
    [url, '<a href="/recruit">Open Positions</a>'],
    [
      url + 'recruit',
      '<a href="/job_posting/a"><div>FE 인턴</div><div>신입</div></a><a href="/job_posting/b">Front End Intern</a><a href="/job_posting/c">Designer</a>',
    ],
    [
      url + 'job_posting/a',
      next({
        jobPosting: { content: '<p>Next.js</p>' },
        recruitment: { externalTitle: 'FE 인턴', endAt: '2099-09-01T16:00:00Z' },
      }),
    ],
  ])
  const calls = []
  const result = await scan(state, async (link) => {
    calls.push(link)
    return pages.has(link) ? html(pages.get(link)) : new Response('', { status: 503 })
  })
  assert.equal(result.found.length, 2)
  assert.equal(result.found[0].deadline, '2099-09-02')
  assert.equal(result.found[0].time, '01:00')
  // The list was read, so the company counts as collected and only the posting is retried.
  assert.equal(result.failed, 0)
  assert.equal(result.sources[0].ok, true)
  assert.equal(result.sources[0].total, 3)
  assert.match(result.sources[0].warning, /1건/)
  assert.ok(!calls.includes(url + 'job_posting/c'))
})

test('a GreetingHR card keeps the actual description and an internship without a stated stack is flagged for review', async () => {
  const state = {
    ...empty,
    jobs: [{ company: '예시', url: 'https://sample.career.greetinghr.com/ko/o/1' }],
  }
  const result = await scan(state, async (url) =>
    url.endsWith('/ko/home')
      ? html('<a href="/ko/o/2"><div>프론트엔드 인턴</div></a>')
      : html(
          '<meta name="description" content="공고"><body><p>웹 브라우저에서 일할 개발자를 찾아요.</p></body>',
        ),
  )
  assert.equal(result.checked, 1)
  assert.equal(result.found[0].priority, '조건 확인')
  assert.match(result.found[0].notes, /웹 브라우저/)
  assert.equal(evaluate('FE 인턴', 'React Native', settings), null)
  assert.equal(evaluate('FE 인턴', 'React 경력 3년 이상', settings), null)
})

test('Toss family listings source each employer and position separately from one fresh shared index', async () => {
  const state = {
    ...empty,
    companies: {
      'org:토스': { careers: 'https://toss.im/career' },
      'org:토스뱅크': { careers: 'https://toss.im/career/jobs' },
    },
  }
  const groups = [
    {
      id: 111,
      positions: ['토스', '토스뱅크', '토스증권'].map((company, i) => ({
        id: 111 + i,
        category: 'engineering',
        company,
        title: 'Frontend Developer (인턴)',
        keywords: ['React'],
      })),
    },
  ]
  let indexes = 0
  const result = await scan(state, async (link) => {
    if (link.includes('/jobs?')) {
      indexes++
      return html(next({ dehydratedState: { queries: [{ state: { data: { listing: { groups } } } }] } }))
    }
    return html('<main>TypeScript</main>')
  })
  assert.equal(indexes, 1)
  assert.deepEqual(
    result.found.map((j) => j.company),
    ['토스', '토스뱅크'],
  )
  assert.notEqual(key(result.found[0].url), key(result.found[1].url))
})

test('structured job lists skip expired postings and failing sites keep their last usable results without exposing error details', async () => {
  const state = {
    ...empty,
    companies: {
      'org:공개': { careers: 'https://jobs.example.org/' },
      'org:비공개': { careers: 'https://unreadable.example.org/' },
    },
  }
  const post = {
    '@type': 'JobPosting',
    title: 'Frontend Developer',
    employmentType: 'INTERN',
    description: 'React',
  }
  const page = ld({
    '@type': 'ItemList',
    itemListElement: [
      { item: { ...post, url: '/jobs/1' } },
      { item: { ...post, url: '/jobs/2', validThrough: '2000-01-01' } },
    ],
  })
  const first = await scan(state, async (link) =>
    link.includes('unreadable') ? html('<body>Enable JavaScript</body>') : html(page),
  )
  assert.equal(first.found.length, 1)
  assert.equal(first.found[0].url, 'https://jobs.example.org/jobs/1')
  assert.equal(first.failed, 1)
  assert.match(first.sources[1].error, /읽지 못했어요/)
  const failed = await scan({ ...state, scan: first }, async () => {
    throw Error('personal-input-that-must-not-leak')
  })
  assert.deepEqual(failed.found, first.found)
  assert.equal(failed.failed, 2)
  assert.doesNotMatch(JSON.stringify(failed), /personal-input/)
})

test('a benefits link does not obscure the actual careers index, and script-only detail pages remain unconfirmed', async () => {
  const base = 'https://company.example.org'
  const state = { ...empty, companies: { 'org:예시': { careers: base + '/careers' } } }
  const request = async (url) => {
    if (url === base + '/careers')
      return html('<a href="/careers/benefits">복지</a><a href="/jobs">채용 공고 보기</a>')
    if (url === base + '/jobs') return html('<a href="/careers/1234">Frontend Intern</a>')
    if (url === base + '/careers/1234') return html('<body>Please enable Javascript.</body>')
    throw Error()
  }
  const result = await scan(state, request)
  assert.equal(result.failed, 1)
  assert.equal(result.sources[0].total, 1)
  assert.match(result.sources[0].error, /상세/)
  assert.equal(result.found.length, 0)
  const retry = await scan(state, async (link) =>
    link.endsWith('1234') ? html('<main>주니어 React</main>') : request(link),
  )
  assert.equal(retry.failed, 0)
  assert.equal(retry.found[0].url, base + '/careers/1234')
})

test('a missing ATS description keeps the previous recommendation and reports an incomplete check', async () => {
  const prev = { company: '예시', role: 'Frontend Engineer', url: 'https://example.org/job/1' }
  const state = {
    ...empty,
    settings: { ...settings, feeds: 'greenhouse:example:예시' },
    scan: { found: [prev] },
  }
  const result = await scan(state, async () =>
    Response.json({
      jobs: [
        {
          title: prev.role,
          absolute_url: prev.url,
          metadata: [{ name: 'Employment Type', value: '인턴' }],
        },
      ],
    }),
  )
  assert.equal(result.failed, 1)
  assert.match(result.sources[0].error, /상세/)
  assert.deepEqual(result.found, [prev])
})

test('Daangn career cards still supply results when the public board API is temporarily unavailable', async () => {
  const state = { ...empty, settings: { ...settings, feeds: 'greenhouse:daangn:당근' } }
  const result = await scan(state, async (url) => {
    if (url.includes('boards-api')) return new Response('', { status: 503 })
    if (url.endsWith('/jobs/'))
      return html(
        '<a href="/jobs/role/1234/"><div>Software Engineer, Frontend (인턴)</div><div>New</div></a>',
      )
    return html(
      ld({
        '@type': 'JobPosting',
        title: 'Software Engineer, Frontend (인턴)',
        description: 'React, TypeScript',
      }),
    )
  })
  assert.equal(result.found[0].url, 'https://careers.daangn.com/jobs/role/1234/')
  assert.equal(result.found[0].source, 'web')
})

const { postingMarkdown } = require('../electron/posting-markdown.cjs')
const { readableText } = require('../electron/posting-reader.cjs')
const md = new (require('markdown-it'))({ html: false, linkify: true, breaks: true })
const asEntities = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

test('escaped Greenhouse descriptions retain the employer’s own headings, emphasis, nested lists and deadline in both entry paths', async () => {
  const source =
    '<h3>팀을 소개합니다</h3><p>React와 <strong>TypeScript</strong>를 씁니다.</p><hr>' +
    '<h4><strong>모집 절차</strong></h4><ul><li>서류는 <strong>12월 27일 일요일 23시 59분</strong> 마감입니다.' +
    '<ol><li>지원서 준비</li><li><a href="/guide?role=web&amp;lang=ko">안내 읽기</a></li></ol></li><li>면접</li></ul>'
  const row = {
    title: 'Frontend Intern',
    id: 1234,
    content: asEntities(source),
    updated_at: '2026-12-10T04:46:04-05:00',
  }
  const [board] = await feed('greenhouse:daangn:당근', async () => Response.json({ jobs: [row] }))
  const direct = await fetchPosting(board.url, async () => JSON.stringify(row))
  assert.equal(board.notesFormat, 'markdown')
  assert.equal(direct.notesFormat, 'markdown')
  assert.equal(board.notes, direct.notes)
  assert.equal(direct.deadline, '2026-12-27')
  assert.equal(direct.time, '23:59')
  const rendered = md.render(direct.notes)
  assert.match(rendered, /<h3>팀을 소개합니다<\/h3>/)
  assert.match(rendered, /<h4><strong>모집 절차<\/strong><\/h4>/)
  assert.match(rendered, /<strong>TypeScript<\/strong>를/)
  assert.match(
    rendered,
    /<ul>\s*<li>서류는 <strong>12월 27일 일요일 23시 59분<\/strong> 마감입니다.\s*<ol>\s*<li>지원서 준비<\/li>/,
  )
  assert.match(rendered, /href="https:\/\/careers\.daangn\.com\/guide\?role=web&amp;lang=ko"/)
  assert.equal(readableText(direct.notes).replace(/\s/g, ''), plain(row.content).replace(/\s/g, ''))
})

test('Lever uses formatted description, list sections and additional text instead of flattened fallbacks', async () => {
  const hostedUrl = 'https://jobs.lever.co/zoyi/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
  const row = {
    text: 'Frontend Intern',
    hostedUrl,
    description: '<h2>팀 소개</h2><p>웹과 <em>앱</em></p>',
    descriptionPlain: 'flattened',
    lists: [{ text: '자격 요건', content: '<li>React</li><li><b>TypeScript</b></li>' }],
    additional: '<p><a href="https://example.org/join">지원 안내</a></p>',
    additionalPlain: 'flattened',
  }
  const [board] = await feed('lever:zoyi:채널톡', async () => Response.json([row]))
  const direct = await fetchPosting(hostedUrl, async () => JSON.stringify(row))
  assert.equal(direct.notes, board.notes)
  assert.doesNotMatch(direct.notes, /flattened/)
  const rendered = md.render(direct.notes)
  assert.match(rendered, /<h2>팀 소개<\/h2>/)
  assert.match(rendered, /<em>앱<\/em>/)
  assert.match(rendered, /<h3>자격 요건<\/h3>\s*<ul>\s*<li>React<\/li>\s*<li><strong>TypeScript<\/strong>/)
  assert.match(rendered, /href="https:\/\/example.org\/join"/)
})

test('Ashby direct imports select the right job from the public board and preserve its rich text', async () => {
  const id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
  const jobUrl = 'https://jobs.ashbyhq.com/example/' + id
  const row = {
    id,
    title: 'FE 인턴',
    jobUrl,
    descriptionHtml: '<h2>과제</h2><p><span style="font-weight: 700">React</span>로 구현</p>',
  }
  const data = {
    jobs: [{ ...row, id: 'other', jobUrl: 'https://example.org/other', descriptionHtml: '다른 공고' }, row],
  }
  const direct = await fetchPosting(jobUrl + '/application', async (uri) => {
    assert.equal(uri, 'https://api.ashbyhq.com/posting-api/job-board/example')
    return JSON.stringify(data)
  })
  const board = await feed('ashby:example:예시', async () => Response.json(data))
  assert.equal(direct.notes, board[1].notes)
  assert.equal(direct.notesFormat, 'markdown')
  assert.match(md.render(direct.notes), /<h2>과제<\/h2>\s*<p><strong>React<\/strong>로 구현/)
})

test('job text and link labels survive sanitization without scripts, unsafe links or remote images', () => {
  const source =
    '<script>badCode()</script><iframe>ignored</iframe><style>hidden{}</style>' +
    '<p>1 &lt; 2 &amp; 3 &gt; 2. [문자](bad) **별표**</p>' +
    '<a href="javas&#99;ript:alert(1)">설명</a> <a href="data:text/html,ignored">자료</a>' +
    '<img src="https://tracking.example.org/img" onerror="badCode()">' +
    '<a href="file:///tmp/sample">파일</a> <a href="http://127.0.0.1">내부 링크</a>' +
    '<a href="https://u:p@example.org/">계정</a> <a href="../guide(1)">안내</a>'
  const rendered = md.render(postingMarkdown(source, 'https://example.org/jobs/3'))
  assert.doesNotMatch(
    rendered,
    /badCode|ignored|tracking|<img|<iframe|<script|<style|<strong>|javascript:|file:|127\.0\.0\.1|u:p@/,
  )
  assert.match(rendered, /1 &lt; 2 &amp; 3 &gt; 2. \[문자\]\(bad\) \*\*별표\*\*/)
  assert.match(rendered, /설명 자료파일 내부 링크계정/)
  assert.equal((rendered.match(/<a /g) || []).length, 1)
  assert.match(rendered, /href="https:\/\/example.org\/guide%281%29"/)
})

test('career-page HTML and JSON-LD use the posting URL for links and return rich content even for short descriptions', async () => {
  const base = 'https://work.example.org/jobs/'
  const description = '<h2>지원 조건</h2><p>인턴 포지션<br><a href="./guide">가이드</a>와 <b>React</b></p>'
  const item = { '@type': 'JobPosting', title: 'Frontend Engineer', url: '/jobs/1', description }
  for (const content of [ld(item), '<article>' + description + '</article>']) {
    const result = await fetchPosting(
      base + '1',
      async () => '<body><nav>탐색</nav>' + content + '<footer>바닥글</footer></body>',
    )
    assert.equal(result.notesFormat, 'markdown')
    assert.match(result.notes, /^## 지원 조건/)
    assert.match(result.notes, /\[가이드\]\(https:\/\/work.example.org\/jobs\/guide\)/)
    assert.doesNotMatch(result.notes, /탐색|바닥글/)
  }
  const result = await scan({ ...empty, companies: { 'org:예시': { careers: base } } }, async () =>
    html(ld(item)),
  )
  assert.equal(result.found[0].notesFormat, 'markdown')
  assert.match(result.found[0].notes, /## 지원 조건/)
})

test('formatting inside a minimum experience requirement and technology names in URLs do not distort filtering', async () => {
  const rows = [
    '<p>React, 경력 <b>3년</b> 이상</p>',
    '<p><a href="https://example.org/React">웹</a> 신입</p>',
    '<p>React와 코드 <strong>리뷰</strong>, 신입</p>',
  ].map((content, id) => ({ title: role, content, absolute_url: 'https://example.org/jobs/' + id }))
  const result = await scan(
    { ...empty, settings: { ...settings, feeds: 'greenhouse:example:예시' } },
    async () => Response.json({ jobs: rows }),
  )
  assert.deepEqual(
    result.found.map((j) => j.url),
    ['https://example.org/jobs/2'],
  )
  assert.equal(result.found[0].priority, '우선 지원')
  assert.match(md.render(result.found[0].notes), /<strong>리뷰<\/strong>/)
})

test('스크립트로 목록을 그리는 채용 페이지는 화면에 그린 목록과 상세 공고를 읽는다', async () => {
  const url = 'https://careers.example.org/jobs'
  const state = { ...empty, companies: { 'org:샘플': { name: '샘플', careers: url } } }
  const shell = '<div id="root"></div><script src="/app.js"></script>'
  const rendered = new Map([
    [url, '<main><a href="/jobs/7">Frontend Engineer (신입)</a><a href="/jobs/8">Designer</a></main>'],
    [
      url.replace('/jobs', '/jobs/7'),
      '<main><h1>Frontend Engineer</h1><p>React와 Next.js로 웹을 만드는 신입 개발자를 찾습니다.</p></main>',
    ],
  ])
  const opened = []
  const result = await scan(state, async () => html(shell), [], {
    render: async (link) => {
      opened.push(link)
      return rendered.get(link) || ''
    },
  })
  assert.equal(result.sources[0].ok, true)
  assert.equal(result.found.length, 1)
  assert.equal(result.found[0].url, 'https://careers.example.org/jobs/7')
  assert.deepEqual(opened, [url, 'https://careers.example.org/jobs/7'])
  const plainScan = await scan(state, async () => html(shell))
  assert.equal(plainScan.sources[0].ok, false)
})

test('채용 페이지 주소가 없는 회사는 수집 실패가 아니라 주소 필요로 센다', async () => {
  const state = { ...empty, jobs: [{ company: '주소없음', role: 'FE', url: '' }] }
  const result = await scan(state, async () => assert.fail('no request'))
  assert.equal(result.failed, 0)
  assert.equal(result.missing, 1)
  assert.equal(result.sources[0].missing, true)
  assert.match(result.message, /주소 필요 1곳/)
})

test('경력 조건이 없는 React 공고와 웹 개발 직무도 확인할 추천으로 남긴다', () => {
  const unstated = evaluate(role, 'React와 TypeScript로 결제 화면을 만듭니다.', settings)
  assert.equal(unstated.priority, '조건 확인')
  assert.match(unstated.note, /경력 조건/)
  assert.equal(evaluate(role, 'React 경력 우대', settings), null)
  assert.equal(evaluate(role, 'Next.js 시니어', settings), null)
  assert.equal(evaluate('웹 개발자', 'React 신입', settings).priority, '함께 지원')
  assert.equal(evaluate('Web Engineer', 'Next.js new grad', settings).priority, '함께 지원')
  assert.equal(evaluate('Backend Engineer', 'React 신입', settings), null)
})
