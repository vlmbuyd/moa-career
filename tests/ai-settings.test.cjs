const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { chromium } = require('playwright-core')
const { initial } = require('../electron/library.cjs')
const { chooseOption } = require('./controls-helper.cjs')

test(
  '기본 AI 연결은 채팅과 텍스트 면접에 전달되고 화면에서 고른 연결은 해당 요청에만 쓰인다',
  { skip: process.env.MOA_UI_TEST !== '1' },
  async () => {
    const browser = await chromium.launch({
      headless: true,
      executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    })
    try {
      const page = await browser.newPage({ viewport: { width: 1300, height: 800 } })
      page.setDefaultTimeout(6000)
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.addInitScript((state) => {
        window.aiFixture = { state, asks: [] }
        window.moa = {
          subscribe: () => () => {},
          call: async (a, p) => {
            if (a === 'init') return { state: structuredClone(state), version: 'test', root: 'fixture' }
            if (a === 'patch') Object.assign(state, structuredClone(p))
            return {}
          },
          coach: async (a, p) => {
            if (a === 'connections') return { codex: 'connected', claude: 'login' }
            if (a === 'key-status' || a === 'key-save') {
              if (p) window.aiFixture.saved = p.provider
              const entry = (id) => ({ saved: window.aiFixture.saved === id, hint: 'ab12' })
              return {
                xai: entry('xai'),
                openai: entry('openai'),
                gemini: entry('gemini'),
                anthropic: entry('anthropic'),
                secure: true,
              }
            }
            if (a === 'api-models') return [{ id: 'grok-test', name: 'grok-test' }]
            if (a === 'providers') return { codex: true, claude: true }
            if (a === 'ask') {
              window.aiFixture.asks.push(p.provider)
              return '예시 답변입니다.'
            }
          },
          daru: async () => ({ available: true }),
          doc: async () => ({}),
        }
      }, initial())
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (
          url.hostname !== 'localhost' ||
          !/^\/(?:index\.html|assets\/[A-Za-z0-9_.-]+)$/.test(url.pathname)
        )
          return route.abort()
        return route.fulfill({ path: path.join(__dirname, '../dist', url.pathname) })
      })
      await page.goto('http://localhost/index.html')
      const nav = async (name) => page.getByRole('button', { name, exact: true }).first().click()
      await nav('설정')
      await nav('다루와 AI')
      await page.getByText('로그인 필요', { exact: true }).waitFor()
      await chooseOption(page.getByRole('combobox', { name: '기본 AI 연결', exact: true }), 'claude')
      const model = page.getByRole('textbox', { name: 'Claude Code 모델 ID', exact: true })
      await model.fill('fixture-claude')
      await model.press('Enter')
      await page.waitForFunction(
        () => window.aiFixture.state.settings.aiModels?.claude === 'fixture-claude',
      )
      await nav('AI 코치')
      const picker = page.getByRole('combobox', { name: '연결할 AI' })
      assert.match(await picker.textContent(), /기본 연결.*Claude Code/)
      const ask = async (text) => {
        await page.getByLabel('코치에게 질문하기').fill(text)
        await nav('보내기')
      }
      await ask('예시 질문 하나')
      await chooseOption(picker, 'codex')
      await ask('예시 질문 둘')
      assert.deepEqual(await page.evaluate(() => window.aiFixture.asks), ['claude', 'codex'])
      await chooseOption(picker, 'xai')
      await ask('예시 질문 셋')
      assert.equal(await page.evaluate(() => window.aiFixture.asks.at(-1)), 'xai')
      await nav('설정')
      await nav('다루와 AI')
      await page.getByLabel('xAI API 키').fill('xai-fixture-key-000000000000')
      await page.locator('.ms-key').first().getByRole('button', { name: '저장', exact: true }).click()
      await nav('모델 고르기')
      await chooseOption(page.getByRole('combobox', { name: 'Grok API 모델' }), 'grok-test')
      await page.waitForFunction(() => window.aiFixture.state.settings.aiModels?.xai === 'grok-test')
      await nav('면접')
      await nav('앱에서 텍스트 연습')
      assert.match(await picker.textContent(), /기본 연결.*Claude Code/)
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  },
)
