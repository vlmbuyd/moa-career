const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { createArchive } = require('../electron/posting-archive.cjs')
const { initial, library, reminders, save } = require('../electron/library.cjs')
const job = {
  id: 'sample',
  company: '샘플',
  role: '제품 개발자',
  stage: '관심 기업',
  url: 'https://example.org/jobs/1',
  notes: '# 개발자\nReact와 TypeScript로 개발합니다.',
}
test('JD originals survive closure, duplicate sync, restarts and edited notes', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-archive-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  let captures = 0,
    opened = ''
  const capture = async (url, folder) => {
    captures++
    fs.writeFileSync(path.join(folder, 'index.html'), 'saved layout')
  }
  const a = createArchive({
    root,
    capture,
    open: (file) => {
      opened = fs.readFileSync(file, 'utf8')
    },
  })
  const [x, y] = await Promise.all([a.ensure(job), a.ensure(job)])
  assert.equal(x.status, 'saved')
  assert.equal(y.status, 'saved')
  assert.equal(captures, 1)
  const b = createArchive({
    root,
    capture: async () => {
      throw Error('gone')
    },
    open: (file) => {
      opened = fs.readFileSync(file, 'utf8')
    },
  })
  await b.ensure({ ...job, notes: 'changed' }, true)
  await b.open(job)
  assert.equal(opened, 'saved layout')
  assert.equal(captures, 1)
  assert.equal(
    fs.readFileSync(
      path.join(root, 'Postings', fs.readdirSync(path.join(root, 'Postings'))[0], 'description.md'),
      'utf8',
    ),
    job.notes,
  )
})
test('blocked pages preserve immutable JD text and can be retried; ignored jobs are never fetched', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-archive-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  let calls = 0
  const a = createArchive({
    root,
    capture: async () => {
      calls++
      throw Error('403')
    },
    open: () => {
      throw Error('should not open')
    },
  })
  await a.ensure({ ...job, archived: true })
  await a.ensure({ ...job, id: '' })
  assert.equal(calls, 0)
  assert.equal((await a.ensure(job)).status, 'text')
  await a.ensure(job)
  assert.equal(calls, 1)
  await a.ensure({ ...job, notes: 'changed' }, true)
  assert.equal(calls, 2)
  assert.equal(a.status(job).text, job.notes)
})
test('stored jobs in legacy and custom stages keep the original text after edits', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-archive-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  let captures = 0
  const archive = createArchive({
    root,
    capture: async (_url, folder) => {
      captures++
      fs.writeFileSync(path.join(folder, 'index.html'), 'sample')
    },
    open: () => {},
  })
  const stages = ['서류 검토', '전형 진행', '서류 탈락', '면접 탈락', '직접 지정한 단계']
  for (const stage of stages) {
    const source = { ...job, id: stage, stage }
    assert.equal((await archive.ensure(source)).status, 'saved')
    const edited = { ...source, notes: '수정한 메모' }
    await archive.ensure(edited)
    assert.equal(archive.status(edited).text, source.notes)
  }
  assert.equal(captures, stages.length)
})

test('routines are backed up once and job deadline notices delegate to Daru when linked', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-routine-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const s = initial()
  s.routines = [{ id: 'old', time: '09:00' }]
  save(path.join(root, 'state.json'), s)
  assert.deepEqual(library(root).get().routines, [])
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(root, 'Backups', 'removed-routines.json'), 'utf8')),
    s.routines,
  )
  const linked = initial()
  linked.jobs = [{ ...job, stage: '서류 작성', decision: 'accepted', deadline: '2026-12-15' }]
  assert.equal(reminders(linked, new Date(2026, 11, 12, 10)).length, 1)
  linked.settings.daru = true
  assert.equal(reminders(linked, new Date(2026, 11, 12, 10)).length, 0)
})

test('automatic capture stays hidden and blocks page dialogs while collecting the rendered page', async (t) => {
  const { EventEmitter } = require('node:events')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-hidden-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const session = Object.assign(new EventEmitter(), {
    setPermissionRequestHandler() {},
    setPermissionCheckHandler() {},
    webRequest: { onBeforeRequest() {} },
  })
  let options,
    destroyed = false
  const executed = []
  class HiddenWindow {
    constructor(input) {
      options = input
      this.webContents = Object.assign(new EventEmitter(), {
        setWindowOpenHandler() {},
        async executeJavaScript(code) {
          executed.push(code)
          return code.includes('innerText') ? '채용 공고 원문입니다. '.repeat(32) : undefined
        },
        async savePage(file) {
          fs.writeFileSync(file, '입력 자료'.repeat(100))
        },
        async printToPDF() {
          return Buffer.from('fixture')
        },
      })
    }
    async loadURL(url) {
      this.webContents.emit('did-navigate', {}, url, 200)
    }
    show() {
      assert.fail('자동 캡처 창이 열렸습니다.')
    }
    focus() {
      assert.fail('자동 캡처가 포커스를 가져갔습니다.')
    }
    isDestroyed() {
      return destroyed
    }
    destroy() {
      destroyed = true
    }
  }
  const electron = require.resolve('electron'),
    file = require.resolve('../electron/posting-capture.cjs')
  const previous = require.cache[electron],
    captureModule = require.cache[file]
  require.cache[electron] = {
    id: electron,
    filename: electron,
    loaded: true,
    exports: { BrowserWindow: HiddenWindow, session: { fromPartition: () => session } },
  }
  delete require.cache[file]
  try {
    const { capture } = require(file)
    await capture(job.url, dir)
    assert.equal(options.show, false)
    assert.equal(options.focusable, false)
    assert.equal(options.webPreferences.disableDialogs, true)
    assert.notEqual(options.webPreferences.javascript, false)
    assert.ok(executed.some((s) => s.includes('window.scrollBy')))
    assert.ok(fs.existsSync(path.join(dir, 'index.html')))
    assert.ok(destroyed)
  } finally {
    if (previous) require.cache[electron] = previous
    else delete require.cache[electron]
    if (captureModule) require.cache[file] = captureModule
    else delete require.cache[file]
  }
})

test(
  'edited notes remain the main posting and the original text opens separately',
  { skip: process.env.MOA_UI_TEST !== '1' },
  async () => {
    const { chromium } = require('playwright-core')
    const browser = await chromium.launch({
      headless: true,
      executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    })
    try {
      const s = initial(),
        original = '# 처음 보관한 모집 공고',
        current = '## 수정한 공고 메모'
      s.jobs = [{ ...job, stage: '서류 작성', notes: current, notesFormat: 'markdown' }]
      const page = await browser.newPage()
      page.setDefaultTimeout(6000)
      await page.addInitScript(
        ({ s, original }) => {
          const listeners = new Set()
          window.moa = {
            subscribe: (fn) => {
              listeners.add(fn)
              return () => listeners.delete(fn)
            },
            doc: async () => null,
            coach: async () => ({}),
            daru: async () => ({}),
            call: async (action, p) =>
              action === 'postingArchive' && p.action === 'open'
                ? listeners.forEach((fn) =>
                    fn({
                      browser: {
                        open: true,
                        url: '',
                        archive: { id: p.jobId, text: original, html: false },
                      },
                    }),
                  )
                : action === 'init'
                  ? { state: s, version: 'fixture' }
                  : action === 'postingArchive'
                    ? { status: 'text', text: original, message: '공개 페이지가 닫혔어요.' }
                    : null,
          }
        },
        { s, original },
      )
      const root = path.resolve(process.env.MOA_TEST_DIST || path.join(__dirname, '../dist'))
      await page.route('**/*', (r) => {
        const url = new URL(r.request().url())
        return url.origin === 'http://localhost'
          ? r.fulfill({ path: path.join(root, url.pathname) })
          : r.abort()
      })
      await page.goto('http://localhost/index.html')
      await page.getByRole('button', { name: '지원 관리', exact: true }).first().click()
      await page.getByText(job.company, { exact: true }).first().click()
      const d = page.getByRole('dialog')
      await d.getByRole('button', { name: '공고 원문', exact: true }).click()
      await d.getByText('공고 텍스트 보관됨', { exact: true }).waitFor()
      assert.equal((await d.locator('.notes').innerText()).trim(), '수정한 공고 메모')
      const stored = d.getByRole('heading', { name: '처음 보관한 모집 공고' })
      assert.equal(await stored.isVisible(), false)
      await d.getByText('저장한 본문 보기', { exact: true }).click()
      await page.locator('.archive-text').getByRole('heading', { name: '처음 보관한 모집 공고' }).waitFor()
      assert.equal(await stored.isVisible(), false)
      assert.equal((await d.locator('.notes').innerText()).trim(), '수정한 공고 메모')
    } finally {
      await browser.close()
    }
  },
)
test('수집 즉시 본문을 저장하고 페이지 파일이 사라지면 원본 본문을 유지하며 복구한다', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-repair-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  let file,
    attempts = 0
  const archive = createArchive({
    root,
    capture: async (url, folder) => {
      attempts++
      file = path.join(folder, 'index.html')
      fs.writeFileSync(file, 'saved')
    },
  })
  archive.sync([job])
  assert.equal(archive.status(job).text, job.notes)
  await archive.ensure(job)
  fs.unlinkSync(file)
  assert.equal(archive.status(job).status, 'text')
  await archive.ensure({ ...job, notes: 'edited' })
  assert.equal(attempts, 2)
  assert.equal(archive.status(job).text, job.notes)
  assert.equal(archive.status(job).status, 'saved')
})

const crypto = require('node:crypto')
const daangn = { ...job, id: 'carrot', url: 'https://careers.daangn.com/jobs/role/101/' }
const applyAt = 'https://careers.daangn.com/jobs/role/101/apply/'
const folderFor = (root, id, url) =>
  path.join(
    root,
    'Postings',
    crypto
      .createHash('sha256')
      .update(id + '\0' + url)
      .digest('hex'),
  )

test('지원 페이지는 공고와 따로 빈 양식으로 저장하고 다시 받지 않는다', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-apply-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const seen = []
  const a = createArchive({
    root,
    capture: async (url, folder) => {
      seen.push(url)
      fs.writeFileSync(path.join(folder, 'index.html'), 'page of ' + url)
      fs.writeFileSync(path.join(folder, 'page.txt'), 'text of ' + url)
    },
    open: (file, meta) => ({ body: fs.readFileSync(file, 'utf8'), meta }),
  })
  assert.equal(a.status(daangn).apply.status, 'none')
  assert.equal(a.status(daangn).apply.url, applyAt)
  const [x, y] = await Promise.all([a.ensureApply(daangn), a.ensureApply(daangn)])
  assert.equal(x.status, 'saved')
  assert.equal(y.status, 'saved')
  assert.deepEqual(seen, [applyAt])
  await a.ensureApply(daangn, undefined, true)
  await a.ensureApply(daangn, applyAt + '?step=2')
  assert.deepEqual(seen, [applyAt])
  assert.equal(a.openApply(daangn).body, 'page of ' + applyAt)
  assert.match(a.savedFile(daangn, 'apply'), /apply[/\\]index\.html$/)
  assert.equal(a.status({ ...job, id: 'other' }).apply.status, 'unknown')
})

test('주소를 바꿔 저장해 둔 예전 지원 페이지 폴더를 찾아 보여 주고 덮어쓰지 않는다', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-apply-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const old = folderFor(root, daangn.id, applyAt)
  fs.mkdirSync(old, { recursive: true })
  fs.writeFileSync(path.join(old, 'index.html'), 'kept form')
  fs.writeFileSync(path.join(old, 'page.txt'), 'kept text')
  fs.writeFileSync(
    path.join(old, 'archive.json'),
    JSON.stringify({ url: applyAt, status: 'saved', savedAt: '2026-12-27T00:00:00.000Z' }),
  )
  const before = fs.readdirSync(old).sort()
  let captures = 0
  const a = createArchive({
    root,
    capture: async (url, folder) => {
      captures++
      fs.writeFileSync(path.join(folder, 'index.html'), 'new')
    },
    open: (file) => fs.readFileSync(file, 'utf8'),
  })
  const status = a.status(daangn).apply
  assert.equal(status.status, 'saved')
  assert.equal(status.savedAt, '2026-12-27T00:00:00.000Z')
  await a.ensureApply(daangn, undefined, true)
  await a.ensureApply(daangn, applyAt)
  a.syncApply([daangn])
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(captures, 0)
  assert.equal(a.openApply(daangn), 'kept form')
  assert.equal(a.savedFile(daangn, 'apply'), path.join(old, 'index.html'))
  await a.ensure(daangn)
  assert.deepEqual(fs.readdirSync(old).sort(), before)
  assert.equal(fs.readFileSync(path.join(old, 'index.html'), 'utf8'), 'kept form')
})

test('모아 브라우저에서 연 지원 페이지만 그 공고의 지원 페이지로 본다', () => {
  const { isApplyPage, applyUrl } = require('../electron/apply-page.cjs')
  assert.equal(isApplyPage(daangn, applyAt), true)
  assert.equal(isApplyPage(daangn, 'https://careers.daangn.com/jobs/role/101'), false)
  assert.equal(isApplyPage(daangn, 'https://careers.daangn.com/jobs/role/102/apply/'), false)
  assert.equal(isApplyPage(job, 'https://example.org/jobs/1/apply'), true)
  assert.equal(isApplyPage(job, 'https://other.org/jobs/1/apply'), false)
  assert.equal(applyUrl(job), '')
})
