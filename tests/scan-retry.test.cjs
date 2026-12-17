const test = require('node:test')
const assert = require('node:assert/strict')
const { scan } = require('../electron/feeds.cjs')
const { createScanner } = require('../electron/scan-runner.cjs')
const { scanDue } = require('../electron/schedule.cjs')
const state = {
  jobs: [],
  dismissed: [],
  settings: {
    feeds: 'greenhouse:alpha:회사 A\ngreenhouse:beta:회사 B',
    include: 'Frontend',
    prefer: 'React',
    auto: true,
    scanInterval: 60,
    watchCompanies: false,
  },
}
const posting = (id) => ({
  title: 'Frontend Engineer',
  absolute_url: 'https://example.org/jobs/' + id,
  content: '<p>주니어 React 개발자</p>',
})
const respond = (jobs) => Response.json({ jobs })
const fail = () => new Response('unavailable', { status: 503 })

test('실패 회사만 다시 읽고 성공 회사의 공고 ID와 원래 수집 시각을 보존한다', async () => {
  const stale = {
    id: 'retained',
    company: '회사 B',
    sourceUrl: 'https://job-boards.greenhouse.io/beta',
    url: posting(2).absolute_url,
  }
  const full = await scan({ ...state, scan: { found: [stale] } }, async (url) =>
    url.includes('/alpha/') ? respond([posting(1)]) : fail(),
  )
  assert.equal(full.found.length, 2)
  assert.equal(full.checked, 1)
  assert.equal(full.failed, 1)
  const successful = full.sources[0]
  const original = '2020-03-01T02:03:00Z'
  full.fullAt = original
  successful.at = original
  const progress = [],
    urls = []
  const again = await scan(
    { ...state, scan: full },
    async (url) => {
      urls.push(url)
      return respond([])
    },
    [],
    { retryFailed: true, onProgress: (s) => progress.push(s) },
  )
  assert.equal(urls.length, 1)
  assert.ok(urls[0].includes('/beta/'))
  assert.deepEqual(progress, [
    { total: 1, completed: 0 },
    { total: 1, completed: 1 },
  ])
  assert.deepEqual(again.found, [full.found[0]])
  assert.deepEqual(again.sources[0], successful)
  assert.ok(again.sources[1].at)
  assert.equal(again.sources[1].ok, true)
  assert.equal(again.sources[1].total, 0)
  assert.equal(again.fullAt, original)
  assert.deepEqual(again.lastRun, {
    mode: 'retry',
    at: again.at,
    attempted: 1,
    succeeded: 1,
    failed: 0,
    added: 0,
  })
  assert.equal(again.failed, 0)
  assert.equal(again.checked, 2)
  assert.equal(scanDue({ ...state, scan: again }), true)
  await assert.rejects(
    scan({ ...state, scan: again }, () => assert.fail(), [], { retryFailed: true }),
    /실패 목록이 없어요/,
  )
})

test('실패한 회사의 주소를 고치면 새 주소에서 재시도하고 새 등록 회사는 정기 수집에서 읽는다', async () => {
  const settings = { ...state.settings, feeds: '', watchCompanies: true }
  const source = {
    ...state,
    settings,
    companies: {
      'org:예시': { name: '예시', careers: 'https://example.org/old' },
    },
  }
  const first = await scan(source, async () => fail())
  const urls = []
  const retry = await scan(
    {
      ...source,
      scan: first,
      companies: {
        'org:예시': { name: '예시', careers: 'https://example.org/new' },
        'org:추가': { name: '추가', careers: 'https://example.org/other' },
      },
    },
    async (url) => {
      urls.push(url)
      return new Response('<main><p>현재 진행 중인 채용 공고가 없습니다.</p></main>')
    },
    [],
    { retryFailed: true },
  )
  assert.deepEqual(urls, ['https://example.org/new'])
  assert.deepEqual(
    retry.sources.map((x) => [x.company, x.url, x.ok, x.total]),
    [['예시', 'https://example.org/new', true, 0]],
  )
})

test('공고 0건 명시, 자바스크립트 필요, 목록 링크 누락을 구분하고 각각 원문을 제공한다', async () => {
  const cases = [
    ['공고없음', 'jobs', '<main><p>현재 진행 중인 채용 공고가 없습니다.</p></main>', null],
    [
      '스크립트',
      'js',
      '<html><body><noscript>You need to enable JavaScript to run this app.</noscript></body></html>',
      /자바스크립트/,
    ],
    [
      '홈페이지',
      'info',
      '<main><a href="/tech">기술</a><script>현재 진행 중인 공고가 없습니다.</script></main>',
      /목록으로 이어지는 링크/,
    ],
  ]
  const companies = Object.fromEntries(
    cases.map(([name, host]) => ['org:' + name, { name, website: 'https://' + host + '.example.org/' }]),
  )
  const result = await scan(
    { ...state, settings: { ...state.settings, feeds: '', watchCompanies: true }, companies },
    async (url) => new Response(cases.find(([, host]) => url.includes('//' + host + '.'))[2]),
  )
  assert.equal(result.checked, 1)
  assert.equal(result.failed, 2)
  assert.equal(result.found.length, 0)
  for (const [name, host, , problem] of cases) {
    const info = result.sources.find((x) => x.company === name)
    assert.equal(info.url, 'https://' + host + '.example.org/')
    assert.equal(info.ok, !problem)
    if (problem) assert.match(info.error, problem)
    else assert.equal(info.total, 0)
  }
})

test('진행 상태를 알리고 중복 실행을 합치며 수집 중 사용자가 저장하거나 숨긴 공고를 되살리지 않는다', async () => {
  const statuses = [],
    notices = []
  let persisted, unblock
  const current = { ...state }
  const barrier = new Promise((r) => {
    unblock = r
  })
  const runner = createScanner({
    getState: () => current,
    getDirectory: () => [],
    save: (v) => {
      persisted = v
    },
    broadcast: (v) => statuses.push(v),
    notifyNew: (n) => notices.push(n),
    scan: async (s, _, dir, options) =>
      scan(
        s,
        async () => {
          await barrier
          return respond([posting(1), posting(2), posting(3)])
        },
        dir,
        options,
      ),
  })
  const first = runner.run()
  assert.equal(runner.status().state, 'running')
  assert.equal(runner.run({ retryFailed: true }), first)
  await new Promise(setImmediate)
  current.jobs = [{ url: posting(1).absolute_url }]
  current.dismissed = [posting(2).absolute_url]
  unblock()
  await first
  assert.equal(statuses.filter((x) => x.state === 'running').at(-1).completed, 2)
  assert.equal(runner.status().state, 'idle')
  assert.deepEqual(notices, [1])
  assert.deepEqual(
    persisted.found.map((j) => j.url),
    [posting(3).absolute_url],
  )
  assert.equal(persisted.lastRun.added, 1)
  assert.match(persisted.message, /새 공고 1건/)
  current.scan = persisted
  const observed = runner.lastFullAttempt()
  await assert.rejects(runner.run({ retryFailed: true }), /실패 목록이 없어요/)
  assert.equal(runner.status().state, 'error')
  assert.equal(runner.lastFullAttempt(), observed)
  assert.equal(persisted.lastRun.mode, 'all')
})
test('새 추천을 한 번 알리고 읽지 않은 상태와 목록에서 사라진 공고를 보존한다', async () => {
  const current = { jobs: [], dismissed: [] },
    notices = []
  let rows = [{ url: 'https://example.org/jobs/123', id: 'sample', company: 'sample' }]
  const scanner = createScanner({
    getState: () => current,
    getDirectory: () => [],
    broadcast: () => {},
    save: (scan) => (current.scan = scan),
    notifyNew: (n) => notices.push(n),
    scan: async () => ({ found: rows, lastRun: { attempted: 1, succeeded: 1, failed: 0 } }),
  })
  await scanner.run()
  await scanner.run()
  assert.deepEqual(current.scan.unread, ['sample'])
  assert.deepEqual(notices, [1])
  rows = []
  await scanner.run()
  assert.equal(current.scan.retired[0].id, 'sample')
  assert.deepEqual(current.scan.unread, [])
})
