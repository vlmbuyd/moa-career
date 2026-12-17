const test = require('node:test'),
  assert = require('node:assert/strict')
const {
  workflowGroup,
  groupFilter,
  changeWorkflow,
  resultLabel,
  mergeJobEdit,
} = require('../src/workflow.ts')
const now = '2026-12-12T10:00:00.000Z'
test('compatibility with saved stages and old filters', () => {
  for (const stage of ['면접', '과제', '전형 진행', '서류 검토', '지원 완료'])
    assert.equal(workflowGroup(stage), '제출·전형')
  for (const stage of ['서류 탈락', '면접 탈락', '합격', '불합격', '포기'])
    assert.equal(workflowGroup(stage), '결과 기록')
  assert.equal(groupFilter('관심 기업'), '진행 중')
  assert.equal(groupFilter('서류 작성'), '작성 중')
  assert.equal(groupFilter('보관함'), '보관함')
  assert.equal(groupFilter('unknown'), '진행 중')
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

test('MCP로 지원을 결정하는 동안 편집한 메모를 저장해도 최신 결정과 이력이 유지된다', () => {
  const base = { id: 'j', stage: '검토 전', decision: 'pending', notes: '이전 메모' }
  const updated = {
    ...base,
    stage: '서류 작성',
    decision: 'accepted',
    decisionAt: now,
    history: [{ stage: '서류 작성', at: now }],
  }
  assert.deepEqual(mergeJobEdit(base, { ...base, notes: '수정 메모' }, updated), {
    ...updated,
    notes: '수정 메모',
  })
  assert.throws(() => mergeJobEdit(base, { ...base, stage: '불합격' }, updated), /다른 창/)
})

test(
  'review, decline, reconsider, explicit acceptance, submission and outcome work in the renderer',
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
    s.docs = [
      {
        id: 'linked',
        title: '보관한 이력서',
        kind: '이력서',
        jobId: seed.id,
        updatedAt: now,
        versions: [{ id: 'v1', createdAt: now, text: '기존 이력서 본문' }],
      },
    ]
    s.jobs = [
      {
        ...seed,
        id: 'old-result',
        company: '작년 지원 회사',
        stage: '불합격',
        decision: 'accepted',
        history: [{ stage: '불합격', at: now, appliedAt: '2025-12-07', closedAt: '2026-12-11' }],
        url: 'https://example.org/old',
      },
      { ...seed, stage: '검토 전', decision: 'pending' },
      {
        ...seed,
        id: 'existing',
        company: '가상 검토 회사',
        stage: '검토 전',
        decision: 'pending',
        url: 'https://example.org/pending',
      },
    ]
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
      await p.exposeFunction('decideFixture', (state, payload) =>
        require('../electron/decisions.cjs').decideJob(state, payload),
      )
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
            if (a === 'decideJob') {
              const out = await window.decideFixture(state, payload)
              Object.assign(state, out.changes)
              for (const f of listeners) f({ changes: out.changes })
              return { id: out.job.id, decision: out.decision }
            }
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
      const candidate = (company) => p.locator('.candidate').filter({ hasText: company })
      await candidate('가상 검토 회사').waitFor()
      await p.getByRole('textbox', { name: '추천 검색' }).fill('가상 검토 회사')
      assert.equal(await p.locator('.candidate').count(), 1)
      await p.getByRole('combobox', { name: '추천 구분' }).click()
      await p.getByRole('option', { name: '우선 검토' }).click()
      await p.getByText('검색 조건에 맞는 추천이 없어요.').waitFor()
      await click('검색 초기화')
      assert.equal(await p.locator('.candidate').count(), 3)
      await click('지원 관리')
      assert.equal(
        await p.getByRole('button', { name: '진행 중', exact: true }).getAttribute('aria-current'),
        'page',
      )
      assert.equal(await p.getByText('작년 지원 회사', { exact: true }).count(), 0)
      assert.equal(await p.getByText('가상 검토 회사', { exact: true }).count(), 0)
      await click('맞춤 공고')
      await click('추천에서 제외', candidate('예시 저장 회사'))
      await p.getByRole('button', { name: /제외한 추천 1/ }).click()
      assert.equal((await data()).jobs.find((j) => j.id === 'b').decision, 'rejected')
      await click('다시 검토', candidate('예시 저장 회사'))
      await p.getByRole('button', { name: /검토할 추천 3/ }).click()
      assert.equal((await data()).jobs.find((j) => j.id === 'b').decision, 'pending')
      await click('지원 준비 시작', candidate('예시 준비 회사'))
      const d = p.getByRole('dialog')
      await d.locator('.preparation').waitFor()
      assert.equal((await data()).jobs.find((j) => j.id === seed.id).stage, '서류 작성')
      await click('지원서 제출함', d)
      assert.equal((await data()).jobs.find((j) => j.id === seed.id).stage, '서류 작성')
      await d.getByLabel('제출일', { exact: true }).fill('2026-12-01')
      await click('제출 기록 저장', d)
      await click('취소', p.getByRole('alertdialog'))
      assert.equal((await data()).jobs.find((j) => j.id === seed.id).stage, '서류 작성')
      assert.ok(!(await data()).docs[0].locked)
      await click('제출 기록 저장', d)
      await click('제출본으로 잠그기', p.getByRole('alertdialog'))
      assert.ok((await data()).docs[0].locked)
      assert.equal((await data()).jobs.find((j) => j.id === seed.id).appliedAt, '2026-12-01')
      await click('전형 단계 변경', d)
      await require('./controls-helper.cjs').chooseOption(
        d.getByRole('combobox', { name: '진행 중인 전형' }),
        '면접',
      )
      await click('단계 저장', d)
      await click('결과 기록', d)
      await require('./controls-helper.cjs').chooseOption(
        d.getByRole('combobox', { name: '지원 결과', exact: true }),
        '불합격',
      )
      await d.getByRole('textbox', { name: '종료일', exact: true }).fill('2026-12-10')
      await d.getByLabel('결과 메모').fill('면접에서 받은 피드백')
      await click('결과 저장', d)
      assert.equal((await data()).jobs.find((j) => j.id === seed.id).resultStage, '면접')
      await click('결과 수정', d)
      await d.getByLabel('결과 메모').fill('면접에서 받은 피드백과 다음 준비 계획')
      await click('결과 저장', d)
      assert.equal(
        (await data()).jobs.find((j) => j.id === seed.id).history[1].resultNote,
        '면접에서 받은 피드백',
      )
      await click('닫기', d)
      await click('지원 관리')
      await click('지난 결과')
      const result = p.locator('button.result-row').first()
      await result.waitFor()
      assert.match(await result.innerText(), /면접 탈락/)
      assert.match(await result.innerText(), /2026\.12\.01/)
      assert.match(await result.innerText(), /2026\.12\.10/)
      assert.match(await result.innerText(), /다음 준비 계획/)
      assert.match(await p.locator('button.result-row').last().innerText(), /2025\.12\.07/)
      await require('./controls-helper.cjs').chooseOption(
        p.getByRole('combobox', { name: '정렬' }),
        '최근 결과일순',
      )
      assert.match(await result.innerText(), /작년 지원 회사/)
      await result.click()
      await click('수정', d)
      assert.equal(await d.getByLabel('제출일', { exact: true }).inputValue(), '2025-12-07')
      assert.equal(await d.getByLabel('종료일', { exact: true }).inputValue(), '2026-12-11')
      await click('취소', d)
      await click('결과 수정', d)
      assert.equal(await d.getByLabel('제출일', { exact: true }).inputValue(), '2025-12-07')
      assert.equal(await d.getByLabel('종료일', { exact: true }).inputValue(), '2026-12-11')
      await d.getByLabel('결과 메모').fill('기존 결과에 메모만 추가')
      await click('결과 저장', d)
      const oldResult = () => data().then((v) => v.jobs.find((j) => j.id === 'old-result'))
      assert.equal((await oldResult()).appliedAt, '2025-12-07')
      assert.equal((await oldResult()).closedAt, '2026-12-11')
      await click('수정', d)
      await d.getByLabel('종료일', { exact: true }).fill('')
      await click('저장', d)
      assert.equal((await oldResult()).closedAt, undefined)
      assert.equal((await oldResult()).appliedAt, '2025-12-07')
      assert.equal((await oldResult()).history[1].closedAt, '2026-12-11')
      await click('카드 보기')
      assert.equal(await p.locator('.job-card').count(), 2)
      await click('진행 중')
      assert.equal(await p.locator('.job-card').count(), 0)
      await click('맞춤 공고')
      await candidate('예시 저장 회사').waitFor()
      assert.equal(await candidate('예시 준비 회사').count(), 0)
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  },
)
