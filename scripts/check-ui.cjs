const { chromium } = require('playwright-core')
const { initial, day } = require('../electron/library.cjs')
const path = require('node:path'),
  assert = require('node:assert/strict'),
  fs = require('node:fs')

async function verify() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  const s = initial()
  const output = process.env.MOA_SCREENSHOTS
  if (output) fs.mkdirSync(output, { recursive: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1350, height: 900 } })
    page.setDefaultTimeout(4500)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text().slice(0, 250))
    })
    page.on('dialog', (d) => d.accept())
    const names = ['리프노트', '스튜디오 봄', '하루랩', '브리즈', '오렌지북', '엔트리', '노을', '어반네트']
    s.jobs = names.map((company, i) => ({
      company,
      id: 'j' + i,
      role: ['Frontend Engineer', '프로덕트 엔지니어', '프론트엔드 개발자', 'React Developer'][i % 4],
      stage: i < 4 ? '관심 기업' : i < 6 ? '서류 작성' : '면접',
      notes: '함께 제품을 설계하고 고객 경험을 개선합니다.',
      status: '모집 중',
      url: 'https://example.org/' + i,
      priority: ['우선 지원', '함께 지원', '조건 확인'][i % 3],
      deadline: day(new Date(Date.now() + (i + 2) * 86400000)),
    }))
    await page.addInitScript((s) => {
      window.opened = []
      window.moa = {
        subscribe: () => () => {},
        doc: async () => ({ file: 'demo.md' }),
        daru: async () => ({ available: true }),
        coach: async (a) => (a === 'ask' ? '저장할 답변 본문입니다.' : { codex: true, claude: true }),
        call: async (a, p) => {
          if (a === 'init')
            return {
              state: JSON.parse(JSON.stringify(s)),
              version: '1.0.0',
              login: false,
              root: '~/Library/Application Support/Moa/Library',
            }
          if (a === 'company')
            return {
              website: p.manual?.website || 'https://example.org/',
              careers: 'https://example.org/careers',
              image:
                'data:image/svg+xml;base64,' +
                btoa(
                  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="15" fill="#157"/><path d="M10 15l5 6 8-12" fill="none" stroke="white" stroke-width="3"/></svg>',
                ),
            }
          if (a === 'open') {
            window.opened.push(p.url)
            return
          }
          if (a === 'patch') Object.assign(s, p)
          if (a === 'update') return { status: 'current', version: '1.0.0', message: '최신 버전입니다.' }
          return true
        },
      }
    }, s)
    const capture = async (name) => {
      if (output) await page.screenshot({ path: path.join(output, name + '.png') })
    }
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.hostname !== 'localhost' || !/^\/(?:index\.html|assets\/[a-zA-Z0-9_.-]+)$/.test(url.pathname))
        return route.abort()
      return route.fulfill({ path: path.join('dist', url.pathname) })
    })
    await page.goto('http://localhost/index.html')
    if (errors.length) throw Error(errors.join(' | '))
    await page.getByText('오늘의 준비', { exact: true }).waitFor()
    const jump = async (title) => {
      await page.locator('.nav-item').filter({ hasText: title }).first().click()
      await page.waitForTimeout(100)
    }
    await page.locator('.focus-banner img').waitFor()
    assert.ok(await page.locator('.focus-banner img').evaluate((i) => i.complete && i.naturalWidth === 32))
    await capture('today')
    await page.locator('.task').first().click()
    assert.equal(await page.locator('.task.checked').count(), 1)
    await page.locator('.focus-banner').click()
    await capture('detail')
    const detail = page.getByRole('dialog')
    await detail.getByRole('button', { name: '리프노트 공식 사이트' }).click()
    await detail.getByRole('button', { name: '리프노트 채용 페이지' }).click()
    await detail.getByRole('button', { name: '리프노트 공고 원문' }).click()
    assert.deepEqual(await page.evaluate(() => window.opened), [
      'https://example.org/',
      'https://example.org/careers',
      'https://example.org/0',
    ])
    await page.getByRole('button', { name: '면접 연습', exact: true }).click()
    await page.locator('.coach').waitFor()
    await capture('coach')
    await jump('오늘')
    await page.getByRole('button', { name: '공고 추가', exact: true }).click()

    await page.getByLabel('직무', { exact: true }).fill('React')
    await page.locator('.org-fields summary').click()
    await page.getByLabel('공식 사이트', { exact: true }).fill('https://brand.example.com')
    await page.getByLabel('기업명', { exact: true }).fill('테스트 기엽')
    await page.getByLabel('기업명', { exact: true }).fill('테스트 기업')
    assert.equal(
      await page.getByLabel('공식 사이트', { exact: true }).inputValue(),
      'https://brand.example.com',
    )
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await jump('지원 관리')
    await page.getByText('테스트 기업', { exact: true }).waitFor()
    await capture('jobs')
    await page.getByRole('button', { name: '테스트 기업 공식 사이트' }).click()
    assert.equal(await page.evaluate(() => window.opened.at(-1)), 'https://brand.example.com/')
    assert.equal(await page.getByRole('dialog').count(), 0)
    assert.equal(await page.locator('.company-row .brand-image img').count(), 9)
    await page.getByText('테스트 기업', { exact: true }).click()
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await page.getByRole('combobox', { name: '지원 단계' }).selectOption('면접')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await page.getByRole('button', { name: '전형 진행', exact: true }).click()
    await page.getByText('테스트 기업', { exact: true }).waitFor()
    await jump('맞춤 공고')
    await page.getByRole('button', { name: '조건 설정' }).click()
    await page.getByText('직무와 근무 조건', { exact: true }).waitFor()
    await capture('preferences')
    await page.getByRole('button', { name: '회사 추가', exact: true }).click()
    await page.locator('.watch-form').getByLabel('기업명').fill('새싹 팀')
    await page.locator('.watch-form').getByLabel('채용 페이지').fill('https://team.example.org/careers')
    await page.getByRole('button', { name: '등록', exact: true }).click()
    await page.locator('.watch-companies').getByRole('button', { name: '새싹 팀' }).waitFor()
    await page.getByRole('button', { name: '일반', exact: true }).click()
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
    await page.getByRole('combobox', { name: '테마', exact: true }).selectOption('light')
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
    await capture('light-settings')
    await page.getByRole('combobox', { name: '테마', exact: true }).selectOption('dark')
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
    for (const width of [1350, 1060]) {
      await page.setViewportSize({ width, height: width === 1350 ? 900 : 710 })
      for (const name of [
        '오늘',
        '지원 관리',
        '문서함',
        '일정과 루틴',
        '모의 면접',
        'AI 코치',
        '맞춤 공고',
        '설정',
      ]) {
        await jump(name)
        const overflow = await page.evaluate(() =>
          [...document.querySelectorAll('main,.content,.shell,.workspace')]
            .filter((el) => el.scrollWidth > el.clientWidth + 2)
            .map((el) => el.className),
        )
        assert.deepEqual(overflow, [], name + ' width ' + width + ': ' + overflow.join(','))
        if (width === 1060) await capture('small-' + name)
      }
    }
    await jump('AI 코치')
    await page.getByLabel('코치에게 질문하기').fill('초안을 작성해 주세요.')
    await page.getByRole('button', { name: '보내기', exact: true }).click()
    await page.getByRole('button', { name: '문서함에 초안 저장' }).click()
    await page.getByRole('button', { name: '초안 저장', exact: true }).click()
    await page.locator('.mdoc').waitFor()
    assert.equal(await page.locator('.mdoc textarea').first().inputValue(), '저장할 답변 본문입니다.')
    await page.locator('.search-box').click()
    await page.getByPlaceholder('공고, 문서 본문, 일정, 메뉴 검색').fill('테스트 기업')
    await page.locator('.results button').first().click()
    await page.getByRole('dialog', { name: '테스트 기업' }).waitFor()
    assert.deepEqual(errors, [])
    console.log(
      'Desktop flows OK: create, edit, filter, search, routine, interview, preferences, 8 pages x 2 sizes',
    )
  } finally {
    await browser.close()
  }
}
verify().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
