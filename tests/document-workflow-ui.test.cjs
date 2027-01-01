const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { initial, day } = require('../electron/library.cjs')
const { chooseOption } = require('./controls-helper.cjs')

test(
  'find resume history, branch a chosen version for a company, compare, submit and retrieve it',
  { skip: process.env.MOA_UI_TEST !== '1' },
  async (t) => {
    const { chromium } = require('playwright-core')
    const browser = await chromium.launch({ headless: true })
    t.after(() => browser.close())
    const p = await browser.newPage({ viewport: { width: 1350, height: 900 } })
    p.setDefaultTimeout(4800)
    const state = initial(),
      previous = '2026-12-02T01:00:00.000Z',
      now = new Date().toISOString()
    const original = {
      id: 'docv-orig',
      title: '프론트엔드 개발 이력서',
      kind: '이력서',
      updatedAt: now,
      versions: [
        {
          id: 'src-v1',
          text: '## 프로젝트 경험\n\n예약 과정의 입력 단계를 줄였습니다.',
          file: 'Documents/sample/v1.md',
          sha256: '1'.repeat(64),
          createdAt: previous,
          label: '첫 원본',
        },
        {
          id: 'src-v2',
          text: '## 프로젝트 경험\n\n예약 과정 개선 후 화면을 검증했습니다.',
          file: 'Documents/sample/v2.md',
          sha256: '2'.repeat(64),
          createdAt: now,
          label: '검증 결과 추가',
        },
      ],
    }
    const job = {
      id: 'test-j',
      company: '봄스튜디오',
      role: '제품 개발자',
      stage: '서류 작성',
      notes: '고객에게 필요한 제품을 만듭니다.',
      url: 'https://example.org/job',
      deadline: day(new Date(Date.now() + 3 * 86400000)),
    }
    state.jobs = [job]
    state.docs = [
      original,
      {
        ...original,
        id: 'portfolio',
        title: '예약 서비스 포트폴리오',
        kind: '포트폴리오',
        company: job.company,
        jobId: job.id,
        sourceId: undefined,
        versions: [{ id: 'p1', text: '예약 서비스 설계', createdAt: now }],
      },
    ]
    await p.addInitScript((state) => {
      window.sampleState = state
      window.calls = []
      window.moa = {
        subscribe: () => () => {},
        coach: async (action) => {
          window.calls.push('coach:' + action)
          return { codex: true }
        },
        daru: async () => ({ available: false }),
        doc: async (action, payload) => ({ file: 'Documents/sample/edited.md' }),
        call: async (action, payload) => {
          if (action === 'init') return { state: structuredClone(state), version: 'test' }
          if (action === 'patch') {
            Object.assign(state, payload)
            return true
          }
          if (action === 'company') return {}
          if (action === 'postingArchive') return { status: 'none' }
          if (action === 'postingRead') return { notes: payload.notes, restored: false }
          if (action === 'browserState') return { open: false }
          return true
        },
      }
    }, state)
    await p.route('**/*', (r) => {
      const u = new URL(r.request().url())
      return u.host === 'localhost'
        ? r.fulfill({ path: path.join(__dirname, '../dist', u.pathname) })
        : r.abort()
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    const screenshot = async (name) => {
      const dir = process.env.MOA_DOC_SCREENSHOTS
      if (!dir) return
      await fs.mkdir(dir, { recursive: true })
      const toast = p.locator('.toast')
      if (await toast.count()) await toast.click()
      await p.screenshot({ path: path.join(dir, name + '.png'), animations: 'disabled' })
    }
    await p.goto('http://localhost/index.html')
    const navToDocs = () =>
      p
        .locator('.nav-item')
        .filter({ hasText: /자료함/ })
        .first()
        .click()
    const click = (name, loc = p) => loc.getByRole('button', { name, exact: true }).click()
    await navToDocs()
    await p.getByRole('heading', { name: '자료함', exact: true }).waitFor()
    assert.match(
      await p.getByRole('button', { name: '이력서 원본 보기' }).innerText(),
      /프론트엔드 개발 이력서 · v2/,
    )
    assert.equal(await p.locator('.mdoc-collections [aria-current]').count(), 0)
    await screenshot('resume-library')
    await click('이력서 원본 보기')
    assert.equal(await p.getByRole('heading', { name: '이력서 원본', exact: true }).count(), 1)
    const first = p.locator('button.mdoc-row').filter({ hasText: '프론트엔드 개발 이력서' })
    assert.equal(
      await p.getByRole('button', { name: '이력서 원본 보기' }).getAttribute('aria-current'),
      'page',
    )
    assert.match(await first.innerText(), /v2/)
    assert.equal(await p.locator('button.mdoc-row').count(), 1)
    await first.click()
    assert.equal(await p.locator('.mdoc-timeline button').count(), 2)
    await p.locator('.mdoc-back').click()
    await p.getByRole('heading', { name: '이력서 원본', exact: true }).waitFor()
    await p.locator('.nav-item').filter({ hasText: '홈' }).first().click()
    await p.locator('.focus-banner').click()
    const detail = p.getByRole('dialog', { name: '봄스튜디오' })
    // Preparation tools sit under the document preview in the company workspace.
    await detail.locator('.jw-tools-toggle').click()
    const prep = detail.locator('.preparation')
    await prep.getByRole('heading', { name: '지원 서류', exact: true }).waitFor()
    assert.match(await prep.locator('.prep-library').innerText(), /예약 서비스 포트폴리오/)
    assert.equal(await prep.getByRole('textbox').count(), 0)
    await click('AI로 초안 작성', prep)
    await prep.getByRole('textbox', { name: '자기소개서 문항 또는 요청' }).waitFor()
    assert.deepEqual(await p.evaluate(() => window.calls.filter((x) => x === 'coach:ask')), [])
    await click('AI로 초안 작성', prep)
    await screenshot('company-preparation')
    for (const width of [1350, 1060]) {
      await p.setViewportSize({ width, height: width === 1350 ? 900 : 710 })
      const bounds = await prep.evaluate((el) => {
        const r = el.getBoundingClientRect(),
          host = el.closest('[role="dialog"]').getBoundingClientRect()
        const b = el.querySelector('.prep-doc-head button').getBoundingClientRect()
        return {
          width: r.width,
          body: host.width,
          fits:
            el.scrollWidth <= el.clientWidth + 1 &&
            b.right <= r.right + 1 &&
            b.left >= r.left &&
            r.right <= host.right,
        }
      })
      assert.ok(
        bounds.fits && bounds.body >= width * 0.7 && bounds.width > 420,
        'Application documents fit the detail dialog ' + JSON.stringify(bounds),
      )
    }
    await p.setViewportSize({ width: 1350, height: 900 })
    await click('원본에서 사본 만들기', prep)
    await chooseOption(prep.getByRole('combobox', { name: '복사할 버전', exact: true }), 'src-v1')
    await screenshot('choose-source-version')
    await click('사본 만들고 열기', prep)
    await p.locator('.mdoc-paper').waitFor()
    await p.waitForFunction(() => window.sampleState.docs.length === 3)
    const snapshot = () => p.evaluate(() => window.sampleState.docs)
    const copied = (await snapshot())[0]
    assert.equal(copied.jobId, job.id)
    assert.equal(copied.sourceId, original.id)
    assert.equal(copied.sourceVersionId, 'src-v1')
    assert.equal(copied.versions[0].sha256, original.versions[0].sha256)
    assert.equal(copied.versions[0].file, original.versions[0].file)
    assert.deepEqual(
      (await snapshot()).find((d) => d.id === original.id),
      original,
    )
    await click('편집')
    await p.getByLabel('문서 본문').fill('## 프로젝트 경험\n\n예약 오류를 자동으로 검사했습니다.')
    await p.keyboard.press('Control+s')
    await p.waitForFunction(() => window.sampleState.docs[0].versions.length === 2)
    await click('원본과 비교')
    const diff = p.getByRole('region', { name: '복사 당시 원본과 비교' })
    assert.match(await diff.innerText(), /원본 v1 → 사본 v2 비교/)
    assert.match(await diff.innerText(), /예약 과정의 입력 단계를 줄였습니다/)
    assert.match(await diff.innerText(), /예약 오류를 자동으로 검사했습니다/)
    await p.locator('main').evaluate((el) => el.scrollTo(0, 0))
    await screenshot('compare-source-version')
    await click('제출본 잠그기')
    await click('잠그기')
    await p.waitForFunction(() => window.sampleState.docs[0].locked === true)
    assert.deepEqual(
      (await snapshot()).find((d) => d.id === original.id),
      original,
    )
    await p.locator('.nav-item').filter({ hasText: '홈' }).first().click()
    await navToDocs()
    await click('제출본 보기')
    assert.equal(await p.locator('button.mdoc-row').count(), 1)
    assert.match(await p.locator('button.mdoc-row').innerText(), /봄스튜디오/)
    await p.locator('button.mdoc-row').click()
    assert.equal(await p.getByRole('button', { name: '파일 버전 추가', exact: true }).count(), 0)
    await p.locator('.nav-item').filter({ hasText: '홈' }).first().click()
    await p.locator('.focus-banner').click()
    const cover = prep.locator('.prep-library section').filter({ hasText: '자기소개서' })
    await click('새로 작성', cover)
    await p.getByLabel('문서 본문').fill('지원할 회사에만 보일 자기소개서')
    await click('뒤로 가기')
    await click('새로 작성', cover)
    assert.equal(await p.getByLabel('문서 본문').inputValue(), '지원할 회사에만 보일 자기소개서')
    await p.keyboard.press('Control+s')
    await p.waitForFunction(() => window.sampleState.docs.length === 4)
    assert.equal((await snapshot())[0].jobId, job.id)
    assert.equal((await snapshot())[0].kind, '자기소개서')
    await click('뒤로 가기')
    await cover.locator('.prep-open-doc').waitFor()
    assert.deepEqual(errors, [])
  },
)
