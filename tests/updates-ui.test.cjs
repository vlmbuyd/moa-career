const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { initial } = require('../electron/library.cjs')

test(
  '최신 버전을 확인하고 받은 뒤 바뀐 점을 보고 바로 업데이트한다',
  { skip: process.env.MOA_UI_TEST !== '1' },
  async (t) => {
    const { chromium } = require('playwright-core')
    const browser = await chromium.launch({
      executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    })
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width: 1060, height: 800 } })
    page.setDefaultTimeout(4000)
    await page.addInitScript((state) => {
      const listeners = new Set()
      window.updateFixture = { calls: [], send: (msg) => listeners.forEach((fn) => fn(msg)) }
      window.moa = {
        subscribe(fn) {
          listeners.add(fn)
          return () => listeners.delete(fn)
        },
        doc: async () => null,
        daru: async () => ({}),
        coach: async () => ({}),
        call: async (action) => {
          if (action === 'init') return { state, version: '1.0.0', root: 'demo' }
          if (action === 'restart') window.updateFixture.calls.push(action)
          if (action !== 'update') return null
          window.updateFixture.calls.push(action)
          return new Promise((resolve, reject) => Object.assign(window.updateFixture, { resolve, reject }))
        },
      }
    }, initial())
    const dir = process.env.MOA_TEST_DIST || path.resolve(__dirname, '../dist')
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      return url.hostname === 'localhost'
        ? route.fulfill({ path: path.join(dir, url.pathname) })
        : route.abort()
    })
    await page.goto('http://localhost/index.html')
    const run = (fn, arg) => page.evaluate(fn, arg)
    const side = page.locator('.update-action')
    assert.match(await side.innerText(), /업데이트 확인\s*1\.0\.0/)
    await side.click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('최신 버전을 확인하고 있어요.').waitFor()
    await run(() => window.updateFixture.reject(Error('연결 실패')))
    await dialog.getByText('연결 실패').waitFor()
    await dialog.getByRole('button', { name: '다시 확인' }).click()
    await run(() =>
      window.updateFixture.send({
        update: { status: 'downloading', version: '1.1.0', percent: 40, message: '받고 있어요. 40%' },
      }),
    )
    assert.equal(await dialog.getByRole('progressbar').getAttribute('value'), '40')
    assert.match(await side.innerText(), /받는 중 40%/)
    if (process.env.MOA_SCREENSHOTS)
      await page.screenshot({ path: process.env.MOA_SCREENSHOTS + '/update-1.png' })
    await run(() =>
      window.updateFixture.resolve({
        status: 'ready',
        version: '1.1.0',
        message: '새 버전 1.1.0 설치 준비가 끝났어요.',
        notes: ['Add a company view', 'Show the latest version'],
      }),
    )
    await dialog.getByText('Add a company view').waitFor()
    if (process.env.MOA_SCREENSHOTS)
      await page
        .waitForTimeout(400)
        .then(() => page.screenshot({ path: process.env.MOA_SCREENSHOTS + '/update-2.png' }))
    await dialog.getByRole('button', { name: '나중에' }).click()
    assert.match(await side.innerText(), /업데이트\s*1\.1\.0/)
    // The menu bar and the system notification open the same dialog.
    await run(() => window.updateFixture.send({ openUpdate: true }))
    await run(() =>
      window.updateFixture.resolve({ status: 'ready', version: '1.1.0', message: '준비 완료', notes: [] }),
    )
    await dialog.getByRole('button', { name: '지금 업데이트' }).click()
    assert.deepEqual(await run(() => window.updateFixture.calls), ['update', 'update', 'update', 'restart'])
  },
)
