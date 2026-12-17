const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { directory, listing, resolveBrand, metadata } = require('../electron/companies.cjs')

// An actual 1x1 PNG, read entirely in memory. Never resolve or contact a real domain.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB9sAAAAASUVORK5CYII=',
  'base64',
)
const image = 'data:image/png;base64,' + png.toString('base64')
const website = 'https://sprout.example.org/'
const careers = website + 'career/'
const logo = website + 'public/app.png'
const hint = { company: '새싹', aliases: ['Sprout'], website, careers, logo }
const posting = 'https://jobs.lever.co/sprout/abc'
const blank = { website: '', careers: '', logo: '', image: '' }
function fixture(routes = {}) {
  const visits = []
  const read = async (url, _redirects, _signal, binary) => {
    visits.push({ url, binary })
    if (!Object.hasOwn(routes, url)) throw new Error('No fixture for this resource')
    return routes[url]
  }
  return { read, visits, urls: () => visits.map((v) => v.url) }
}
function temporaryLibrary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-company-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

test('new direct employer postings yield an official site, careers link and touch icon', async () => {
  const publicURL = website + 'jobs/42'
  const req = fixture({
    [publicURL]: `
      <a href="/career/"><strong>채용 공고</strong></a>
      <link href="/favicon.png" rel="shortcut icon" sizes="16x16">
      <link rel="apple-touch-icon" href="/public/app.png" sizes="180x180">`,
    [logo]: png,
  })
  const profile = await resolveBrand({ url: publicURL + '?ref=private#application' }, {}, req.read)
  assert.deepEqual(profile, { website, careers, logo, image })
  assert.deepEqual(req.urls(), [publicURL, logo])
  assert.equal(req.visits.at(-1).binary, true)
})

test('a company homepage can supply links and logo absent from a direct job page', async () => {
  const url = website + 'vacancies/10'
  const req = fixture({
    [url]: '<h1>Frontend developer</h1>',
    [website]: '<a href="./career/">Open positions</a><link rel=icon href="/public/app.png">',
    [logo]: png,
  })
  assert.deepEqual(await resolveBrand({ url }, {}, req.read), { website, careers, logo, image })
})

test('ATS boards derive a tenant-specific listing without forwarding job IDs, queries or fragments', () => {
  const cases = [
    [posting + '?from=mail#apply', 'https://jobs.lever.co/sprout'],
    ['https://job-boards.greenhouse.io/acme/jobs/456', 'https://job-boards.greenhouse.io/acme'],
    ['https://boards.greenhouse.io/acme/jobs/123', 'https://boards.greenhouse.io/acme'],
    ['https://jobs.ashbyhq.com/acme/uuid', 'https://jobs.ashbyhq.com/acme'],
    ['https://acme.career.greetinghr.com/ko/o/77', 'https://acme.career.greetinghr.com/ko/home'],
    ['https://acme.career.greetinghr.com/en/o/77', 'https://acme.career.greetinghr.com/en/home'],
    ['https://acme.ninehire.site/job_posting/abc', 'https://acme.ninehire.site/'],
    ['https://jobs.example.org/team/opportunity', 'https://jobs.example.org/'],
    ['https://jobs.lever.co/', ''],
  ]
  for (const [url, expected] of cases) assert.equal(listing(url), expected, url)
})

test('ATS JSON-LD uses hiringOrganization, follows sameAs past social links and reads employer logos', async () => {
  const graph = {
    '@graph': [
      { '@type': 'Organization', url: 'https://lever.co/', logo: 'https://lever.co/favicon.ico' },
      {
        '@type': ['JobPosting'],
        hiringOrganization: {
          '@type': 'Organization',
          sameAs: ['https://www.linkedin.com/company/sprout', 'https://instagram.com/sprout', website],
          logo: { '@type': 'ImageObject', contentUrl: logo },
        },
      },
    ],
  }
  const req = fixture({
    [posting]:
      '<link rel="icon" href="/favicon.ico"><script type="application/ld+json">' +
      JSON.stringify(graph) +
      '</script>',
    [logo]: png,
  })
  assert.deepEqual(await resolveBrand({ url: posting }, {}, req.read), {
    website,
    careers: 'https://jobs.lever.co/sprout',
    logo,
    image,
  })
  assert.deepEqual(req.urls(), [posting, logo])
})

test('ATS logos and favicons never stand in for the employer when its identity is missing', async () => {
  const html = `
    <link rel="apple-touch-icon" sizes="192x192" href="/favicon.png">
    <img alt="Powered by Greenhouse" src="/product-symbol.png">
    <img alt="logo" src="https://cdn.greenhouse.io/branding/greenhouse-logo.png">
    <img class="logo" src="/logo.png">`
  const url = 'https://job-boards.greenhouse.io/acme/jobs/456'
  const index = 'https://job-boards.greenhouse.io/acme'
  assert.deepEqual(metadata(html, url).icons, [])
  const req = fixture({ [url]: html, [index]: html })
  assert.deepEqual(await resolveBrand({ url }, {}, req.read), { ...blank, careers: index })
  assert.deepEqual(req.urls(), [url, index])
})

test('user-supplied links and logo outrank all cached directory defaults', async (t) => {
  const root = temporaryLibrary(t)
  const manual = {
    website: 'https://new.example.org/',
    careers: 'https://team.example.org/openings',
    logo: 'https://assets.example.org/updated.png',
  }
  const req = fixture({ [logo]: png, [manual.logo]: png })
  const dir = directory(root, req.read, [hint])
  const job = { company: hint.company, url: posting }
  await dir.lookup(job)
  assert.deepEqual(await dir.lookup({ ...job, manual }), { ...manual, image })
  assert.deepEqual(req.urls(), [logo, manual.logo])
  assert.deepEqual(await dir.lookup(job), { website, careers, logo, image })
})

test('switching the official site discards automatic links and branding from the previous site', async () => {
  const url = 'https://other.example.org/'
  const req = fixture({
    [url]: '<a href="/join">채용</a><link rel="icon" href="/other.png">',
    [url + 'other.png']: png,
  })
  const result = await resolveBrand({ manual: { website: url } }, hint, req.read)
  assert.deepEqual(result, { website: url, careers: url + 'join', logo: url + 'other.png', image })
  assert.deepEqual(req.urls(), [url, url + 'other.png'])
})

test('parallel requests for aliases share one download and later sessions reuse the disk cache', async (t) => {
  const root = temporaryLibrary(t)
  const req = fixture({ [logo]: png })
  const dir = directory(root, req.read, [hint])
  const fromName = dir.lookup({ company: '주식회사 새싹', url: website + 'jobs/1' })
  const fromAlias = dir.lookup({ company: 'SPROUT', url: posting })
  const [one, two] = await Promise.all([fromName, fromAlias])
  assert.deepEqual(one, two)
  assert.equal(one.image, image)
  assert.deepEqual(req.urls(), [logo])
  const offline = fixture()
  const reopened = directory(root, offline.read, [hint])
  assert.deepEqual(await reopened.lookup({ company: '(주) 새싹' }), one)
  assert.deepEqual(offline.urls(), [])
})

test('an expired cache retains the last good company icon during an outage', async (t) => {
  const root = temporaryLibrary(t)
  const job = { company: hint.company }
  const expected = await directory(root, fixture({ [logo]: png }).read, [hint]).lookup(job)
  const folder = path.join(root, 'Companies')
  const files = fs.readdirSync(folder).filter((name) => name.endsWith('.json') && name !== 'directory.json')
  assert.equal(files.length, 1)
  const file = path.join(folder, files[0])
  const cache = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...cache, at: 0 }))
  const offline = fixture()
  const reloaded = await directory(root, offline.read, [hint]).lookup(job)
  assert.ok(offline.urls().includes(logo))
  assert.deepEqual(reloaded, expected)
})

test('a missing image or a login page returned as the image does not discard verified links', async () => {
  const req = fixture({ [logo]: Buffer.from('<html>Login required</html>') })
  const result = await resolveBrand({ url: posting }, hint, req.read)
  assert.equal(result.image, '')
  assert.equal(result.website, website)
  assert.equal(result.careers, careers)
  assert.equal((await resolveBrand({ url: posting }, {}, fixture().read)).careers, listing(posting))
})

test('company discovery does not fetch Notion, Sheets or other document URLs', async () => {
  const req = fixture()
  for (const url of [
    'https://app.notion.com/p/document',
    'https://acme.notion.site/restricted',
    'https://www.notion.so/acme/notes',
    'https://docs.google.com/spreadsheets/d/private/edit#gid=0',
    'https://drive.google.com/file/d/document/view',
    'https://forms.gle/abc',
    'https://github.com/team/private-repo',
  ]) {
    assert.deepEqual(await resolveBrand({ url }, {}, req.read), blank, url)
    assert.deepEqual(await resolveBrand({ url }, hint, fixture({ [logo]: png }).read), {
      website,
      careers,
      logo,
      image,
    })
  }
  assert.deepEqual(req.urls(), [])
})

const openJob = 'https://jobs.lever.co/sprout/open'
const closedJob = 'https://jobs.lever.co/sprout/closed'
const openPage =
  '<script type="application/ld+json">' +
  JSON.stringify({ '@type': 'JobPosting', hiringOrganization: { url: website, logo } }) +
  '</script>'
const complete = { website, careers: listing(openJob), logo, image }

test('a cached miss for a closed posting does not hide a new employer logo on another posting', async (t) => {
  const root = temporaryLibrary(t)
  const req = fixture({ [closedJob]: 'Closed', [openJob]: openPage, [logo]: png })
  const job = (url) => ({ company: '새싹', url })
  const dir = directory(root, req.read, [])
  assert.equal((await dir.lookup(job(closedJob + '?source=mail'))).image, '')
  const count = req.visits.length
  const reopened = directory(root, req.read, [])
  assert.equal((await reopened.lookup(job(closedJob + '#apply'))).image, '')
  assert.equal(req.visits.length, count)
  assert.deepEqual(await reopened.lookup(job(openJob)), complete)
  assert.deepEqual(await reopened.lookup(job(closedJob)), complete)
  assert.equal(req.urls().filter((url) => url === logo).length, 1)
  const offline = fixture()
  assert.deepEqual(await directory(root, offline.read, []).lookup(job(posting)), complete)
  assert.deepEqual(offline.urls(), [])
})

test('concurrent distinct postings can supply missing links, and a late miss cannot replace a success', async (t) => {
  const root = temporaryLibrary(t)
  const req = fixture({ [openJob]: openPage, [logo]: png })
  let finishClosed
  const delayed = new Promise((resolve) => {
    finishClosed = resolve
  })
  const dir = directory(root, (url, ...args) => (url === closedJob ? delayed : req.read(url, ...args)), [])
  const first = dir.lookup({ company: '새싹', url: closedJob })
  const next = dir.lookup({ company: '새싹', url: openJob })
  const duplicate = dir.lookup({ company: '새싹', url: openJob + '?source=job-board#apply' })
  try {
    assert.notEqual(first, next)
    assert.equal(next, duplicate)
    assert.deepEqual(await next, complete)
  } finally {
    finishClosed('Closed')
  }
  assert.deepEqual(await first, complete)
  assert.equal(req.urls().filter((url) => url === openJob).length, 1)
  const offline = fixture()
  assert.deepEqual(
    await directory(root, offline.read, []).lookup({ company: '새싹', url: closedJob }),
    complete,
  )
  assert.deepEqual(offline.urls(), [])
})

test('a logo without a website does not block a later employer link from the same board', async (t) => {
  const root = temporaryLibrary(t)
  const req = fixture({
    [posting]: '<img alt="Company logo" src="' + logo + '">',
    [logo]: png,
    [openJob]: openPage,
  })
  const dir = directory(root, req.read, [])
  const partial = await dir.lookup({ company: '새싹', url: posting })
  assert.equal(partial.image, image)
  assert.equal(partial.website, '')
  assert.deepEqual(await dir.lookup({ company: '새싹', url: openJob }), complete)
})

test('official header logo works without a favicon and partner logos are ignored', async () => {
  const req = fixture({
    [website]: '<img alt="partner logo" src="/partner.png"><img alt="로고" data-src="/public/app.png">',
    [logo]: png,
  })
  const brand = await resolveBrand({}, { website, careers }, req.read)
  assert.equal(brand.image, image)
  assert.equal(brand.logo, logo)
  assert.ok(!req.urls().includes(website + 'partner.png'))
})
