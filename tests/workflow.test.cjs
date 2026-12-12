const test = require('node:test'),
  assert = require('node:assert/strict')
const { workflowGroup, groupFilter, changeWorkflow, resultLabel } = require('../src/workflow.ts')
const now = '2026-12-12T10:00:00.000Z'
test('compatibility with saved stages and old filters', () => {
  for (const stage of ['면접', '과제', '전형 진행', '서류 검토', '지원 완료'])
    assert.equal(workflowGroup(stage), '제출·전형')
  for (const stage of ['서류 탈락', '면접 탈락', '합격', '불합격', '포기'])
    assert.equal(workflowGroup(stage), '결과 기록')
  assert.equal(groupFilter('관심 기업'), '관심 공고')
  assert.equal(groupFilter('서류 작성'), '작성 중')
  assert.equal(groupFilter('보관함'), '보관함')
  assert.equal(groupFilter('unknown'), '전체')
  assert.equal(workflowGroup('unknown'), undefined)
})
test('prepare, submit, reject and correct a result without mutating older records', () => {
  const initial = Object.freeze({ id: 'job', stage: '관심 기업', history: Object.freeze([]) })
  const draft = changeWorkflow(initial, { stage: '서류 작성' }, now)
  assert.equal(draft.appliedAt, undefined)
  const applied = changeWorkflow(draft, { stage: '지원 완료', appliedAt: '2026-12-01' }, now)
  const rejected = changeWorkflow(
    applied,
    {
      stage: '불합격',
      appliedAt: applied.appliedAt,
      closedAt: '2026-12-10',
      resultStage: '면접',
      resultNote: '면접 피드백',
    },
    now,
  )
  const corrected = changeWorkflow(
    rejected,
    { ...rejected, closedAt: '2026-12-11', resultNote: '추가 피드백' },
    now,
  )
  assert.equal(resultLabel(corrected), '면접 탈락')
  assert.equal(corrected.history[1].resultNote, '면접 피드백')
  assert.equal(corrected.history[1].closedAt, '2026-12-10')
  assert.equal(initial.history.length, 0)
  assert.equal(changeWorkflow(corrected, corrected, now), corrected)
  assert.throws(() =>
    changeWorkflow(applied, { stage: '포기', closedAt: '2026-11-30', appliedAt: applied.appliedAt }, now),
  )
  assert.throws(() => changeWorkflow(draft, { stage: '지원 완료', appliedAt: '2026-02-31' }, now))
})
test('legacy result notes survive reopening, and missing application dates stay unknown', () => {
  const old = {
    stage: '서류 탈락',
    resultNote: '보관 메모',
    history: [{ stage: '서류 탈락', at: '2026-12-01' }],
  }
  const opened = changeWorkflow(old, { stage: '서류 작성' }, now)
  assert.equal(resultLabel(old), '서류 탈락')
  assert.equal(opened.resultNote, undefined)
  assert.equal(opened.history[1].resultNote, '보관 메모')
  assert.deepEqual(opened.history.slice(2), old.history)
  assert.equal(
    changeWorkflow({ stage: '관심 기업' }, { stage: '포기', closedAt: '2026-12-11' }, now).appliedAt,
    undefined,
  )
})

test(
  'discovery, separate saves, submission, outcome and retry work together in the renderer',
  { skip: process.env.MOA_UI_TEST !== '1' },
  async () => {
    const { chromium } = require('playwright-core'),
      path = require('node:path')
    const s = require('../electron/library.cjs').initial()
    const seed = {
      company: '예시 준비 회사',
      role: '제품 개발자',
      stage: '관심 기업',
      id: 'a',
      url: 'https://example.org/a',
      deadline: '',
      notes: '예시 업무',
      notesFormat: 'markdown',
    }
    s.scan = {
      at: now,
      found: [seed, { ...seed, company: '예시 저장 회사', id: 'b', url: 'https://example.org/b' }],
      sources: [
        {
          company: '예시 수집 회사',
          url: 'https://example.org/jobs',
          provider: 'web',
          ok: false,
          total: 0,
          matched: 0,
          error: '접속 실패',
        },
      ],
      checked: 0,
      failed: 1,
      message: '실패 1곳',
    }
    const browser = await chromium.launch({
      headless: true,
      executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    })
    try {
      const p = await browser.newPage({ viewport: { width: 1180, height: 830 } })
      p.setDefaultTimeout(4500)
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      await p.addInitScript((state) => {
        window.workflowData = state
        window.workflowCalls = []
        const listeners = new Set()
        window.workflowScanStatus = { state: 'running', mode: 'all', completed: 2, total: 6 }
        window.workflowProgress = (status) => {
          window.workflowScanStatus = status
          for (const f of listeners) f({ scanStatus: status })
        }
        window.moa = {
          subscribe(f) {
            listeners.add(f)
            return () => listeners.delete(f)
          },
          coach: async () => ({}),
          daru: async () => ({}),
          doc: async () => null,
          call: async (a, payload) => {
            if (a === 'init') return { state, version: 'test', root: 'demo' }
            if (a === 'patch') Object.assign(state, payload)
            if (a === 'scanStatus') return window.workflowScanStatus
            if (a === 'scan') {
              window.workflowCalls.push(payload)
              return { failed: 1 }
            }
            if (a === 'company') return {}
            return null
          },
        }
      }, s)
      const dir = process.env.MOA_TEST_DIST || path.resolve(__dirname, '../dist')
      await p.route('**/*', (r) => {
        const url = new URL(r.request().url())
        return url.hostname === 'localhost' ? r.fulfill({ path: path.join(dir, url.pathname) }) : r.abort()
      })
      await p.goto('http://localhost/index.html')
      const click = (name, loc = p) => loc.getByRole('button', { name, exact: true }).first().click()
      const data = () => p.evaluate(() => window.workflowData)
      await click('맞춤 공고')
      await p.getByText(/전체 공고 수집 중.*2 \/ 6곳 완료/).waitFor()
      assert.ok(await p.getByRole('button', { name: '불러오는 중…', exact: true }).isDisabled())
      await p.evaluate(() =>
        window.workflowProgress({ state: 'idle', mode: 'all', completed: 6, total: 6 }),
      )
      await click('실패한 회사만 다시 수집')
      assert.deepEqual(await p.evaluate(() => window.workflowCalls), [{ retryFailed: true }])
      await click('관심에 저장', p.locator('.candidate').filter({ hasText: '예시 저장 회사' }))
      assert.equal((await data()).jobs[0].stage, '관심 기업')
      await click('지원 준비 시작', p.locator('.candidate').filter({ hasText: '예시 준비 회사' }))
      const d = p.getByRole('dialog')
      await d.locator('.preparation').waitFor()
      assert.equal((await data()).jobs[0].stage, '서류 작성')
      await click('지원서 제출함', d)
      assert.equal((await data()).jobs[0].stage, '서류 작성')
      await d.getByLabel('제출일', { exact: true }).fill('2026-12-01')
      await click('제출 기록 저장', d)
      assert.equal((await data()).jobs[0].appliedAt, '2026-12-01')
      await click('전형 단계 변경', d)
      await d.getByLabel('진행 중인 전형').selectOption('면접')
      await click('단계 저장', d)
      await click('결과 기록', d)
      await d.getByLabel('지원 결과', { exact: true }).selectOption('불합격')
      await d.getByLabel('종료일').fill('2026-12-10')
      await d.getByLabel('결과 메모').fill('면접에서 받은 피드백')
      await click('결과 저장', d)
      assert.equal((await data()).jobs[0].resultStage, '면접')
      await click('결과 수정', d)
      await d.getByLabel('결과 메모').fill('면접에서 받은 피드백과 다음 준비 계획')
      await click('결과 저장', d)
      assert.equal((await data()).jobs[0].history[1].resultNote, '면접에서 받은 피드백')
      await click('닫기', d)
      await click('지원 관리')
      await click('결과 기록')
      const result = p.locator('button.result-row')
      await result.waitFor()
      assert.match(await result.innerText(), /면접 탈락/)
      assert.match(await result.innerText(), /2026\.12\.01/)
      assert.match(await result.innerText(), /2026\.12\.10/)
      assert.match(await result.innerText(), /다음 준비 계획/)
      await click('카드 보기')
      assert.equal(await p.locator('.job-card').count(), 1)
      await click('관심 공고')
      assert.match(await p.locator('.job-card').innerText(), /예시 저장 회사/)
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  },
)
