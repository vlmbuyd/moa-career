const { chromium } = require('playwright-core')
const { chooseOption } = require('../tests/controls-helper.cjs')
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
    page.on('dialog', async (d) => {
      errors.push('Unexpected native ' + d.type())
      await d.dismiss()
    })
    const names = ['오렌지랩', '스튜디오 봄', '하루랩', '브리즈', '리프노트', '엔트리', '노을', '어반네트']
    s.jobs = names.map((company, i) => ({
      company,
      id: 'j' + i,
      role: ['Frontend Engineer', '프로덕트 엔지니어', '프론트엔드 개발자', 'React Developer'][i % 4],
      stage: i < 4 ? '관심 기업' : i < 6 ? '서류 작성' : '면접',
      notes:
        i === 0
          ? 'React와 TypeScript로 예약 화면을 개발합니다. 동료와 코드 리뷰를 하고 사용자 피드백을 반영합니다.\n\n4년제 학사 요건이 있습니다.\n\n## 이력서에서 먼저 보여줄 경험\n예약 흐름을 바꾼 뒤 사용자의 입력 오류가 얼마나 줄었는지 보여 주세요.'
          : '함께 제품을 설계하고 고객 경험을 개선합니다.',
      status: '모집 중',
      url: 'https://example.org/' + i,
      priority: ['우선 지원', '함께 지원', '조건 확인'][i % 3],
      deadline: i === 0 ? day(new Date()) : day(new Date(Date.now() + (i + 2) * 86400000)),
    }))
    const timestamp = new Date().toISOString()
    s.scan = {
      at: timestamp,
      fullAt: timestamp,
      found: [],
      checked: 19,
      failed: 5,
      lastRun: { mode: 'all', added: 0 },
      sources: Array.from({ length: 24 }, (_, i) => ({
        company: '예시 회사 ' + i,
        ok: i < 19,
        total: 2,
        matched: 0,
        provider: 'web',
      })),
    }

    const previous = new Date(Date.now() - 3 * 86400000).toISOString()
    const firstResume = '## 프론트엔드 개발 경험\n\n고객 피드백을 바탕으로 제품을 개선했습니다.'
    const resumeText = [
      '# 프론트엔드 개발자',
      'React와 TypeScript로 제품을 만들고 사용자 피드백으로 개선합니다.',
      '## 프로젝트 경험',
      '### 예약 페이지 개선',
      '- 예약 도중 이탈이 많았던 단계를 찾아 입력 항목을 정리했습니다.',
      '- 입력값 검증을 추가해 저장 전에 오류를 바로 고칠 수 있게 했습니다.',
      '## 사용 기술',
      '**React · TypeScript · Playwright**',
    ].join('\n\n')
    s.docs = [
      {
        id: 'sample-resume',
        title: '제품 개발 이력서',
        kind: '이력서',
        updatedAt: timestamp,
        versions: [
          { id: 'v1', text: firstResume, createdAt: previous, label: '첫 버전' },
          { id: 'v2', text: resumeText, createdAt: timestamp, label: '프로젝트 경험 추가' },
        ],
      },
      {
        id: 'sample-cover',
        title: '지원 동기와 프로젝트 경험',
        kind: '자기소개서',
        jobId: 'j1',
        locked: true,
        submittedAt: timestamp,
        updatedAt: timestamp,
        versions: [
          {
            id: 'v2',
            text: '## 지원 동기\n\n사용자 피드백을 제품에 반영하는 팀에서 일하고 싶습니다.',
            createdAt: timestamp,
          },
        ],
      },
    ]
    s.docs.push({
      id: 'sample-copy',
      title: '제품 개발 이력서 · 리프노트',
      kind: '이력서',
      sourceId: 'sample-resume',
      sourceVersionId: 'v1',
      jobId: 'j4',
      updatedAt: timestamp,
      versions: [{ id: 'company-v1', text: firstResume, createdAt: timestamp, label: '원본 v1에서 복사' }],
    })
    s.documentFolders = [{ id: 'test-studio', name: '아침 스튜디오' }]
    await page.addInitScript((s) => {
      const checked = s.jobs[0].deadline
      window.opened = []
      window.openedArchives = []
      const listeners = new Set()
      window.testSplit = (open, archive) => {
        for (const fn of listeners)
          fn({
            browser: {
              open,
              archive,
              url: 'https://example.org/',
              title: '테스트',
              loading: false,
              canGoBack: false,
              canGoForward: false,
            },
          })
      }
      window.moa = {
        subscribe: (fn) => {
          listeners.add(fn)
          return () => listeners.delete(fn)
        },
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
          if (a === 'companySnapshot')
            return p.jobId === 'j0'
              ? {
                  note: {
                    overview:
                      '오렌지랩은 작은 매장이 예약과 결제를 한곳에서 관리할 수 있는 서비스를 만들어요.',
                    practice:
                      '개발자와 디자이너가 함께 매장을 방문해 예약이 끊기는 지점을 찾고, 배포 후에는 예약 완료율을 확인해요.',
                    fit: '직접 고객의 문제를 찾고 출시 결과까지 확인하고 싶다는 기준과 잘 맞아요. 주니어가 과제 선정에 참여하는 범위는 공개하지 않았어요.',
                    question: '최근 매장 인터뷰를 계기로 개발팀이 우선순위를 바꾼 사례가 있나요?',
                    checked,
                    links: [{ url: 'https://example.org/team', label: '제품 팀 소개' }],
                  },
                }
              : {}
          if (a === 'company')
            return {
              website: p.manual?.website || 'https://example.org/',
              careers: 'https://example.org/careers',
              image: ['노을', '오렌지랩', '스튜디오 봄', '하루랩', '브리즈'].includes(p.company)
                ? undefined
                : 'data:image/svg+xml;base64,' +
                  btoa(
                    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="15" fill="#157"/><path d="M10 15l5 6 8-12" fill="none" stroke="white" stroke-width="3"/></svg>',
                  ),
            }
          if (a === 'postingRead') return { notes: p.notes, restored: false }
          if (a === 'browser' && p.action === 'close') window.testSplit(false)
          if (a === 'postingArchive') {
            if (p.action === 'open') {
              window.openedArchives.push(p.jobId)
              window.testSplit(true, { id: p.jobId, company: '리프노트', text: '보관한 내용', html: true })
              return true
            }
            return p.jobId === 'j4' || p.jobId === 'j0'
              ? {
                  status: 'saved',
                  pageText: '지원 공고를 기기에 저장했습니다.',
                  savedAt: '2026-12-10T09:00:00Z',
                }
              : { status: s.jobs.some((j) => j.id === p.jobId) ? 'none' : 'unsaved' }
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
    // Sample the rendered SVG so the check follows the app theme even when it differs from the OS.
    const checkAccent = async (logo) => {
      const png = await logo.screenshot({ animations: 'disabled' })
      const { actual, expected } = await page.evaluate(
        async (bytes) => {
          const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
          const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
          ctx.drawImage(image, 0, 0)
          const actual = [...ctx.getImageData(image.width / 2, image.height / 6, 1, 1).data]
          ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
          ctx.fillRect(0, 0, 1, 1)
          return { actual, expected: [...ctx.getImageData(0, 0, 1, 1).data] }
        },
        [...png],
      )
      assert.deepEqual(actual, expected, 'Moa logo background matches the active accent')
    }
    const capture = async (name) => {
      if (!output) return
      const toast = page.locator('.toast')
      if (await toast.count()) await toast.click()
      await page.screenshot({ path: path.join(output, name + '.png'), animations: 'disabled' })
    }
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.hostname !== 'localhost' || !/^\/(?:index\.html|assets\/[a-zA-Z0-9_.-]+)$/.test(url.pathname))
        return route.abort()
      return route.fulfill({ path: path.join('dist', url.pathname) })
    })
    await page.goto('http://localhost/index.html')
    if (errors.length) throw Error(errors.join(' | '))
    await page.getByText('이어서 준비하기', { exact: true }).waitFor()
    const jump = async (title) => {
      await page.locator('.nav-item').filter({ hasText: title }).first().click()
      await page.waitForTimeout(100)
    }
    await page.locator('.focus-banner img').waitFor()
    assert.ok(await page.locator('.focus-banner img').evaluate((i) => i.complete && i.naturalWidth === 32))
    for (const type of ['.mark.brand-image', '.mark:not(.brand-image)']) {
      const mark = page.locator('.home-job > ' + type).first()
      const size = await mark.boundingBox()
      assert.ok(
        // The page fades in while this runs, which leaves sub-pixel noise in the measured box.
        size && Math.abs(size.width - 36) < 0.01 && Math.abs(size.height - 36) < 0.01,
        'Home company marker ' + type + ' remains 36px',
      )
    }
    assert.match(await page.locator('.home-scan h2').innerText(), /검토할 추천 4개/)
    assert.deepEqual(await page.locator('.home-page .home-job b').allTextContents(), names.slice(4))
    assert.equal(await page.locator('.deadline-entry.focus-banner > span:first-child b').innerText(), 'D-6')
    assert.equal(
      await page.locator('.deadline-lane .deadline-entry').count(),
      await page.locator('.deadline-entry').count(),
    )
    assert.match(await page.locator('.deadline-entry').first().innerText(), /오늘 마감/)
    const fallback = page.locator('.deadline-entry .brand-default img').first()
    assert.equal(
      await fallback.getAttribute('src'),
      await page.locator('.rail .brand img').getAttribute('src'),
    )
    await checkAccent(fallback)
    await checkAccent(page.locator('.rail .brand img'))
    await capture('today')
    await page.locator('.deadline-entry').first().click()
    await page.locator('.posting-preview').waitFor()
    await page.keyboard.press('Escape')
    await jump('홈')
    assert.equal(await page.locator('.routine-box,.shortcut-list,.no-plans').count(), 0)
    await page.locator('.focus-banner').click()
    assert.ok(
      (await page.locator('.job-detail').boundingBox()).width >= 950,
      'Company detail uses the available desktop width',
    )
    await capture('detail')
    const detail = page.getByRole('dialog')
    await detail.getByRole('button', { name: '저장한 원문 보기' }).click()
    await page.locator('body.archive-open').waitFor()
    const left = await detail.boundingBox(),
      right = await page.locator('.mb-pane').boundingBox()
    assert.ok(left.x === 0 && left.height === right.height && Math.abs(left.width - right.x) < 2)
    const handle = page.getByRole('separator', { name: '웹 미리보기 너비 조절' })
    const bounds = await handle.boundingBox()
    await page.mouse.move(bounds.x + 8, bounds.height / 2)
    await page.mouse.down()
    await page.mouse.move(bounds.x - 112, bounds.height / 2, { steps: 6 })
    await page.mouse.up()
    assert.equal((await page.locator('.mb-pane').boundingBox()).width, right.width + 120)
    await handle.press('ArrowRight')
    assert.equal((await page.locator('.mb-pane').boundingBox()).width, right.width + 100)
    await handle.dblclick()
    assert.equal((await page.locator('.mb-pane').boundingBox()).width, right.width)
    await page.getByText('텍스트로 보기').click()
    await page.locator('.archive-text').getByText('보관한 내용').waitFor()
    await capture('archive')
    await page.getByLabel('웹 미리보기 닫기').click()
    await page.locator('.mb-pane').waitFor({ state: 'detached' })
    assert.deepEqual(await page.evaluate(() => window.openedArchives), ['j4'])
    await detail.getByRole('button', { name: '리프노트 공식 사이트' }).click()
    await detail.getByRole('button', { name: '리프노트 채용 페이지' }).click()
    await detail.getByRole('button', { name: '리프노트 공고 원문' }).click()
    assert.deepEqual(await page.evaluate(() => window.opened), [
      'https://example.org/',
      'https://example.org/careers',
      'https://example.org/4',
    ])
    await detail.locator('.jw-tabs button', { hasText: '기록' }).click()
    await page.getByRole('button', { name: '면접 연습', exact: true }).click()
    await page.locator('.iv-workspace').waitFor()
    await capture('coach')
    await jump('홈')
    await page.getByRole('button', { name: '공고 추가', exact: true }).click()

    const jobForm = page.getByRole('dialog', { name: '공고 추가' })
    const date = jobForm.getByRole('textbox', { name: '마감일', exact: true })
    await date.fill('2028-01-31')
    await jobForm.getByRole('button', { name: '마감일 날짜 선택', exact: true }).click()
    await page
      .getByRole('dialog', { name: '마감일', exact: true })
      .getByRole('button', { name: '2028-01-29' })
      .waitFor()
    await capture('deadline-calendar')
    await page.keyboard.press('Escape')
    const time = jobForm.getByRole('textbox', { name: '마감 시각 (선택)', exact: true })
    const fieldBoxes = await Promise.all([date.boundingBox(), time.boundingBox()])
    assert.ok(
      fieldBoxes.every((box) => box && box.width > 140 && box.height >= 34 && box.height < 56),
      'Date and time fields retain their form column',
    )
    assert.equal(await date.inputValue(), '2028-01-31')
    await page.getByLabel('직무', { exact: true }).fill('React')
    await page.locator('.org-fields summary').click()
    await page.getByLabel('공식 사이트', { exact: true }).fill('https://brand.example.com')
    await page.getByLabel('기업명', { exact: true }).fill('테스트 기엽')
    await page.getByLabel('기업명', { exact: true }).fill('테스트 기업')
    assert.equal(
      await page.getByLabel('공식 사이트', { exact: true }).inputValue(),
      'https://brand.example.com',
    )
    await chooseOption(page.getByRole('combobox', { name: '지원 단계', exact: true }), '서류 작성')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await jump('지원 관리')
    await page.getByText('테스트 기업', { exact: true }).waitFor()
    await capture('jobs')
    await page.getByRole('button', { name: '테스트 기업 공식 사이트' }).click()
    assert.equal(await page.evaluate(() => window.opened.at(-1)), 'https://brand.example.com/')
    assert.equal(await page.getByRole('dialog').count(), 0)
    assert.equal(await page.locator('.company-row .brand-image img').count(), 4)
    assert.equal(await page.locator('.company-row .mark:not(.brand-image)').count(), 1)
    await page.getByText('테스트 기업', { exact: true }).click()
    await page.getByRole('button', { name: '수정', exact: true }).click()
    await chooseOption(page.getByRole('combobox', { name: '지원 단계' }), '면접')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await page.getByRole('button', { name: '제출 후 진행', exact: true }).click()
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
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
    await capture('light-settings')
    await chooseOption(page.getByRole('combobox', { name: '테마', exact: true }), 'dark')
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
    await checkAccent(page.locator('.rail .brand img'))
    await capture('dark-settings')
    await chooseOption(page.getByRole('combobox', { name: '테마', exact: true }), 'light')
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
    for (const width of [1350, 1060]) {
      await page.setViewportSize({ width, height: width === 1350 ? 900 : 710 })
      for (const name of [
        '홈',
        '지원 관리',
        '이력서',
        '자료함',
        '지원 일정',
        '면접',
        'AI 코치',
        '맞춤 공고',
        '내 지원 기준',
        '설정',
      ]) {
        await jump(name)
        const overflow = await page.evaluate(() =>
          [...document.querySelectorAll('main,.content,.shell,.workspace')]
            .filter((el) => el.scrollWidth > el.clientWidth + 2)
            .map((el) => el.className),
        )
        assert.deepEqual(overflow, [], name + ' width ' + width + ': ' + overflow.join(','))
        if (name === '지원 관리') {
          const search = await page.getByRole('textbox', { name: '공고 검색' }).boundingBox()
          assert.ok(search && search.width >= 200, 'Search remains readable at ' + width + 'px')
          for (const box of await page
            .locator('.workflow-filters > .moa-select')
            .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().width)))
            assert.ok(box >= 120 && box <= 220, 'Filter has a compact, readable width: ' + box)
        }
        if (width === 1060) await capture('small-' + name)
      }
    }
    await page.setViewportSize({ width: 1350, height: 900 })
    await jump('맞춤 공고')
    const toggle = page.locator('.review-toggle')
    await toggle.click()
    const choice = page.locator('.review-key button').first()
    await choice.click()
    assert.equal(await choice.getAttribute('aria-pressed'), 'true')
    await choice.click()
    await toggle.click()
    const group = page.locator('.review-group h3 button').first()
    await group.click()
    assert.equal(await group.getAttribute('aria-expanded'), 'false')
    await page.locator('.review-group .fold-content[inert]').first().waitFor({ state: 'attached' })
    await group.click()
    await page.waitForTimeout(250)
    await capture('recommendations')
    await page.locator('.review-group .company').first().click()
    await page
      .locator('.fit-panel')
      .getByText(/학사 요건/)
      .waitFor()
    await page
      .locator('.company-overview')
      .getByText(/직접 고객의 문제/)
      .waitFor()
    await capture('review')
    await page.getByText('저장한 원문 보기', { exact: true }).click()
    await page.locator('body.archive-open .posting-preview').waitFor()
    await page.getByRole('button', { name: '원문 축소' }).click()
    await page.getByText('90%', { exact: true }).waitFor()
    await page.getByRole('button', { name: '닫기', exact: true }).click()
    await page.locator('.mb-pane').waitFor({ state: 'detached' })
    await jump('이력서')
    await page.locator('.resume-set').first().waitFor()
    await capture('resumes')
    await page.locator('.resume-set').first().locator('.resume-version').last().click()
    assert.equal(await page.locator('.mdoc-timeline [aria-current] b').innerText(), 'v1')
    await jump('자료함')
    await page.getByRole('button', { name: '공통 자료 폴더 열기', exact: true }).click()
    await page.getByRole('button', { name: /제품 개발 이력서/ }).click()
    await page.locator('.mdoc-render h1').waitFor()
    const rail = page.getByRole('navigation', { name: '문서 탐색' })
    const reader = page.locator('.mdoc-paper')
    const [railBox, readerBox] = await Promise.all([rail.boundingBox(), reader.boundingBox()])
    assert.ok(
      railBox &&
        readerBox &&
        railBox.x + railBox.width < readerBox.x &&
        readerBox.width > railBox.width * 2.5,
      'Document reader is wider than navigation',
    )
    await capture('document-reader')
    await rail.getByRole('button', { name: '버전 비교', exact: true }).click()
    assert.match(await page.locator('.mdoc-changes').innerText(), /프론트엔드 개발/)
    await rail.locator('.mdoc-nav-link').filter({ hasText: '제품 개발 이력서 · 리프노트' }).click()
    await rail.getByRole('button', { name: /이 사본의 원본 · v1/ }).click()
    assert.equal(await rail.locator('.mdoc-timeline [aria-current] b').innerText(), 'v1')
    // Measure the actual hit areas, since an oversized rail can cover the
    // beginning of document text without increasing scrollWidth.
    for (const width of [1350, 1060]) {
      await page.setViewportSize({ width, height: 710 })
      await page.evaluate(() => window.testSplit(true))
      await page.locator('.mb-pane').waitFor()
      await page.waitForFunction(() => document.body.classList.contains('browser-open'))
      const boxes = await page.evaluate(() =>
        ['.rail', '.workspace', '.mb-pane'].map((sel) => {
          const box = document.querySelector(sel).getBoundingClientRect()
          return { left: box.left, right: box.right, width: box.width }
        }),
      )
      assert.equal(boxes[0].width, 64)
      const navToggle = page.getByRole('button', { name: '폴더와 버전 보기' })
      await navToggle.click()
      const picker = rail.getByRole('combobox', { name: '탐색할 폴더' })
      await picker.click()
      const splitHit = await page.getByRole('listbox').evaluate((el) => {
        const popup = el.getBoundingClientRect()
        return (
          popup.width > 0 && popup.right <= document.querySelector('.mb-pane').getBoundingClientRect().left
        )
      })
      assert.ok(splitHit, 'Select options remain on the app side')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: '문서 탐색 닫기' }).click()
      assert.ok(
        boxes[0].right <= boxes[1].left + 1 && boxes[1].right <= boxes[2].left + 1,
        'split layout ' + width + 'px',
      )
    }
    await page.evaluate(() => window.testSplit(false))
    await page.locator('.mb-pane').waitFor({ state: 'detached' })
    await jump('AI 코치')
    await page.getByLabel('코치에게 질문하기').fill('초안을 작성해 주세요.')
    await page.getByRole('button', { name: '보내기', exact: true }).click()
    await page.getByRole('button', { name: '자료함에 초안 저장' }).click()
    await page.getByRole('button', { name: '초안 저장', exact: true }).click()
    await page.locator('.mdoc').waitFor()
    assert.equal(await page.locator('.mdoc textarea').first().inputValue(), '저장할 답변 본문입니다.')
    await page.locator('.search-box').click()
    await page.getByPlaceholder('공고, 문서 본문, 일정, 메뉴 검색').fill('테스트 기업')
    await page.locator('.results button').first().click()
    await page.getByRole('dialog', { name: '테스트 기업' }).waitFor()
    assert.deepEqual(errors, [])
    console.log(
      'Desktop flows OK: create, edit, filter, search, interview, preferences, 10 pages x 2 sizes',
    )
  } finally {
    await browser.close()
  }
}
verify().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
