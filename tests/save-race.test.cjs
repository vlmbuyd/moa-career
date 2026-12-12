const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { chromium } = require('playwright-core')
const { initial } = require('../electron/library.cjs')

test(
  '코치 초안 저장을 기다리는 동안 도착한 면접 자료를 함께 보존한다',
  { skip: process.env.MOA_UI_TEST !== '1' },
  async () => {
    const at = '2026-01-02T01:00:00Z'
    const interview = {
      id: 'incoming-interview-doc',
      title: '가상 면접 기록',
      kind: '면접 기록',
      updatedAt: at,
      versions: [{ id: 'interview-version', text: '면접 피드백 원문', createdAt: at }],
    }
    const reply = '가상 코치가 작성한 답변입니다.'
    const appDir = path.resolve(process.env.MOA_TEST_DIST || path.join(__dirname, '../dist'))
    const browser = await chromium.launch({
      headless: true,
      executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    })
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(6000)
      await page.addInitScript(
        ({ state, reply }) => {
          const listeners = new Set()
          // Cross the mock IPC boundary by value, as Electron's structured cloning does.
          window.raceFixture = {
            snapshot: null,
            savedDocs: null,
            receive(doc) {
              state.docs = [structuredClone(doc), ...state.docs]
              for (const f of listeners) {
                f({ changes: { docs: structuredClone(state.docs) }, info: '새 면접 자료를 받았습니다.' })
              }
            },
          }
          window.moa = {
            subscribe(f) {
              listeners.add(f)
              return () => listeners.delete(f)
            },
            coach: async (action) => (action === 'ask' ? reply : { codex: true }),
            daru: async () => ({}),
            doc: async (action) => {
              if (action !== 'snapshot') return null
              return new Promise((resolve) => {
                window.raceFixture.snapshot = () => resolve({ file: 'Documents/fake/draft.md' })
              })
            },
            call: async (action, payload) => {
              if (action === 'init')
                return { state: structuredClone(state), version: 'test', root: 'fixture' }
              if (action === 'patch') {
                Object.assign(state, structuredClone(payload))
                if (payload.docs) window.raceFixture.savedDocs = structuredClone(payload.docs)
              }
              return null
            },
          }
        },
        { state: initial(), reply },
      )
      await page.route('**/*', (r) => {
        const url = new URL(r.request().url())
        return url.origin === 'http://localhost'
          ? r.fulfill({ path: path.join(appDir, url.pathname) })
          : r.abort()
      })
      await page.goto('http://localhost/index.html')
      await page.getByRole('button', { name: 'AI 코치', exact: true }).first().click()
      await page.getByLabel('코치에게 질문하기').fill('자기소개서 초안을 작성해 주세요.')
      await page.getByRole('button', { name: '보내기', exact: true }).click()
      await page.getByRole('button', { name: '자료함에 초안 저장' }).click()
      await page.getByRole('button', { name: '초안 저장', exact: true }).click()
      await page.waitForFunction(() => typeof window.raceFixture.snapshot === 'function')
      await page.evaluate((doc) => window.raceFixture.receive(doc), interview)
      // Wait for the same renderer update that applies the incoming documents.
      await page.getByText('새 면접 자료를 받았습니다.', { exact: true }).waitFor()
      await page.evaluate(() => window.raceFixture.snapshot())
      await page.waitForFunction(() => Array.isArray(window.raceFixture.savedDocs))
      const saved = await page.evaluate(() => window.raceFixture.savedDocs)
      assert.deepEqual(
        saved.find((d) => d.id === interview.id),
        interview,
      )
      const drafts = saved.filter((d) => d.id !== interview.id)
      assert.equal(drafts.length, 1)
      assert.equal(drafts[0].versions.at(-1).text, reply)
      assert.equal(drafts[0].versions.at(-1).file, 'Documents/fake/draft.md')
    } finally {
      await browser.close()
    }
  },
)
