const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
const {
  storeImport,
  importFiles,
  previewPage,
  resolveVersion,
  printHTML,
  renderPDF,
  extractText,
} = require('../electron/documents.cjs')

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'moa-file-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  return root
}

test('a file import copies bytes, keeping distinct immutable versions and Korean names', async (t) => {
  const root = await fixture(t),
    name = path.join(root, '이력서.md')
  await fs.writeFile(name, '# 첫 버전\r\n테스트')
  const first = await storeImport(root, name)
  await fs.writeFile(name, '수정한 이력서')
  const second = await storeImport(root, name)
  assert.equal(first.text, '# 첫 버전\n테스트')
  assert.equal(second.text, '수정한 이력서')
  assert.notEqual(first.file, second.file)
  assert.equal(await fs.readFile(await resolveVersion(root, first.file), 'utf8'), '# 첫 버전\r\n테스트')
  assert.equal((await fs.stat(await resolveVersion(root, first.file))).mode & 0o777, 0o600)
  assert.equal(first.title, '이력서')
})

test('reveal accepts version files only, including MCP versions', async (t) => {
  const root = await fixture(t)
  const name = path.join(root, 'draft.md')
  await fs.writeFile(name, 'local')
  const { file } = await storeImport(root, name)
  assert.equal(await resolveVersion(root, file), await fs.realpath(path.join(root, file)))
  await assert.rejects(resolveVersion(root, '../draft.md'))
  const link = path.join(path.dirname(file), 'other.md')
  await fs.symlink(name, path.join(root, link))
  await assert.rejects(resolveVersion(root, link))
})

test('PDF title uses the first rendered h1 in both ATX and Setext syntax', () => {
  const body = (text) => printHTML('파일 제목', text).split('<body>')[1]
  for (const text of ['# 이름\n\n본문', '\n이름\n===\n\n본문', '  # 이름\n\n본문']) {
    const result = body(text)
    assert.equal(result.match(/<h1>/g)?.length, 1)
    assert.match(result, /^<h1>이름<\/h1>/)
    assert.ok(!result.includes('파일 제목'))
  }
  for (const text of ['소개\n---', '## 소개', '    # 코드 예시', '<h1>본문 예시</h1>']) {
    assert.match(body(text), /^<h1>파일 제목<\/h1>/)
  }
})

test('A4 export renders headings and escapes imported markup', async () => {
  const html = printHTML('제목', '## 소개\n- <img src=x>\n**결과**')
  assert.match(html, /<h2>소개<\/h2>/)
  assert.ok(!html.includes('<img'))
  assert.match(html, /<strong>결과<\/strong>/)
  assert.match(html, /size:A4/)
  let closed = false
  class Window {
    constructor(options) {
      assert.equal(options.show, false)
    }
    webContents = {
      setWindowOpenHandler() {},
      printToPDF(options) {
        assert.equal(options.pageSize, 'A4')
        throw Error('no PDF')
      },
    }
    loadURL(url) {
      assert.ok(url.startsWith('data:text/html'))
    }
    destroy() {
      closed = true
    }
  }
  await assert.rejects(renderPDF(Window, '테스트', '본문'))
  assert.ok(closed)
})

test(
  'PDFKit reads text from a local PDF without opening an app',
  { skip: process.platform !== 'darwin' },
  async (t) => {
    const root = await fixture(t)
    const file = path.join(root, 'Read me.pdf')
    const stream = 'BT /F1 14 Tf 40 720 Td (Moa Resume) Tj ET'
    const objects = [
      '<</Type/Catalog/Pages 2 0 R>>',
      '<</Type/Pages/Kids[3 0 R]/Count 1>>',
      '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>',
      '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
      '<</Length ' + stream.length + '>>\nstream\n' + stream + '\nendstream',
    ]
    let pdf = '%PDF-1.4\n',
      xref = 'xref\n0 6\n0000000000 65535 f \n'
    objects.forEach((obj, i) => {
      xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
      pdf += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
    })
    pdf += xref + 'trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n' + pdf.length + '\n%%EOF'
    await fs.writeFile(file, pdf)
    assert.equal(await extractText(file), 'Moa Resume')
    const attached = await storeImport(root, file)
    const preview = await previewPage(root, attached.file, 1)
    assert.equal(preview.pages, 1)
    assert.equal(preview.page, 1)
    assert.ok(preview.image.startsWith('data:image/png;base64,iVBORw0K'))
    const png = Buffer.from(preview.image.split(',')[1], 'base64')
    assert.ok(png.readUInt32BE(16) > 1000 && png.readUInt32BE(20) > 1200)
    await assert.rejects(previewPage(root, attached.file, 2))
    await assert.rejects(previewPage(root, attached.file, 0))
  },
)

test('multi-import keeps valid files when one fails and correctly reads UTF-16', async (t) => {
  const root = await fixture(t),
    file = path.join(root, '한글 이력서.md'),
    file2 = path.join(root, '자기소개서.txt')
  await fs.writeFile(file, '# 한글 이력서')
  await fs.writeFile(file2, Buffer.from('\uFEFF한글 문서', 'utf16le'))
  const result = await importFiles(root, [file, path.join(root, '없음.md'), file, file2])
  assert.equal(result.files.length, 2)
  assert.equal(result.files[1].text, '한글 문서')
  assert.match(result.files[0].sha256, /^[0-9a-f]{64}$/)
  assert.equal(result.errors.length, 1)
  assert.ok(result.errors[0].includes('없음.md'))
  assert.ok(!result.errors[0].includes(root))
  await assert.rejects(importFiles(root, Array(21).fill(file)))
})
test('Markdown PDF retains tables, source code and safe links without running remote content', () => {
  const html = printHTML(
    '소개',
    [
      '## 소개',
      '| 도구 | 환경 |',
      '| --- | --- |',
      '| React | Mac |',
      '',
      '[설명](https://example.org)',
      '![배너](https://example.org/x.png)',
      '<script>throw 1</script>',
      '~~~js',
      'a < b',
      '~~~',
    ].join('\n'),
  )
  assert.ok(html.includes('<table>') && html.includes('<td>React</td>'))
  assert.ok(html.includes('href="https://example.org"'))
  assert.ok(!html.includes('<img') && !html.includes('<script>'))
  assert.match(html, /a &lt; b/)
})

// Run with MOA_UI_TEST=1 and an installed Playwright Chromium headless shell.
// This harness has no access to the device library or the actual Daru session.
test(
  'document submission, recovery, planner and Daru confirmation in a local renderer',
  { skip: process.env.MOA_UI_TEST !== '1' },
  async () => {
    const { chromium } = require('playwright-core'),
      esbuild = require('esbuild')
    const app = `
  import {createRoot} from 'react-dom/client'
  import {useState} from 'react'
  import Documents from './src/Documents'
  import Planner from './src/Planner'
  const jobs=[{id:'a',company:'테스트 기업',role:'웹 개발자',stage:'서류 작성',deadline:'2026-12-15'}]
  function App() {
   const [s,set]=useState({docs:[],jobs,events:[],routines:[]})
   const [screen,go]=useState('docs')
   const patch=values=>set(s=>({...s,...values}))
   const toast=console.log
   window.inspectMoa=s;window.switchScreen=go
   const sample={title:'샘플 이력서',file:'Documents/X/test.md',text:'# 소개\\n\\n- **강점**\\n- [회사](https://example.org)'}
   window.moa={call:async(a,p)=>{window.lastLink=p.url},dropDocuments:async(files)=>({files:[sample],errors:[]}),doc:async(action)=>{
     if(action==='import-many')return {files:[sample,{...sample,title:'두 번째 자료'}],errors:['누락.pdf 파일을 읽을 수 없어요.']}
     if(action==='import')return {...sample,file:'Documents/Y/portfolio.pdf',text:'원본 PDF'}
     if(action==='preview-page')return {page:1,pages:1,image:'data:image/png;base64,iVBORw0KGgo='}
     return {file:'Documents/X/X.md'}
   },daru: async(action,payload)=>{
     if(action==='list')return [{id:'daru-z',daruId:'z',title:'다루 세션',date:'2026-12-09',time:'10:00',done:false}]
     window.sendCount=(window.sendCount||0)+1
     if(action==='save'&&!payload.confirm)return {saved:false,message:'다루에서 같은 시간에 다른 일정을 찾았어요.'}
     return {saved:true,event:{...payload.event,daruId:'z'}}
   }}
   return screen==='docs'?<Documents docs={s.docs} onChange={docs=>patch({docs})} jobs={jobs} toast={toast}/>:<Planner state={s} patch={patch} toast={toast} openJob={console.log}/>
  }
  createRoot(document.getElementById('root')).render(<App/>)
  `
    const bundle = await esbuild.build({
      stdin: { contents: app, loader: 'tsx', resolveDir: process.cwd() },
      jsx: 'automatic',
      bundle: true,
      write: false,
      outdir: 'out',
      define: { 'process.env.NODE_ENV': '"production"' },
    })
    const browser = await chromium.launch({ headless: true })
    try {
      const page = await browser.newPage({
        viewport: { width: 1080, height: 800 },
        timezoneId: 'Asia/Seoul',
      })
      await page.clock.setFixedTime(new Date('2026-12-09T08:30:00+09:00'))
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('dialog', (d) => d.accept())
      page.setDefaultTimeout(2600)
      await page.route('**/*', (r) =>
        r.request().url().startsWith('https://moa.local/')
          ? r.fulfill({
              contentType: 'text/html',
              body: '<meta charset="utf-8"><style>*{box-sizing:border-box}:root{--accent:teal;--ink:#1a2228;--muted:#667777;--line:#ddd;--soft:#ddf3f0;--card:#fff;--bg:#fafafa}body{padding:35px;font-family:sans-serif;}.overlay{position:fixed;inset:0;background:white}.page-head{display:flex;justify-content:space-between}</style><div id="root"></div>',
            })
          : r.abort(),
      )
      await page.goto('https://moa.local/')
      for (const f of bundle.outputFiles) {
        if (f.path.endsWith('.js')) await page.addScriptTag({ content: f.text })
        else await page.addStyleTag({ content: f.text })
      }
      const txt = (v) => page.getByText(v, { exact: true })
      const click = async (v) => {
        await txt(v).first().click()
      }
      const data = async () => await page.evaluate(() => window.inspectMoa)
      const label = (v) => page.getByLabel(v, { exact: true })
      await click('새 문서')
      await label('문서 제목').fill('첫 문서')
      await label('문서 본문').fill('첫 번째 내용')
      await page.keyboard.press('Control+s')
      await txt('v1 저장됨').waitFor()
      await label('문서 본문').fill('수정 내용')
      await page.keyboard.press('Control+s')
      await txt('v2 저장됨').waitFor()
      await click('v1')
      await click('최신 버전과 비교')
      assert.ok((await page.locator('.mdoc-changes').innerText()).includes('수정 내용'))
      await click('이 버전 복원')
      assert.equal((await data()).docs[0].versions[2].text, '첫 번째 내용')
      await click('사본 만들기')
      await label('사본을 연결할 공고').selectOption('a')
      await click('복사')
      assert.equal((await data()).docs.length, 2)
      assert.equal((await data()).docs[0].jobId, 'a')
      await label('문서 본문').fill('기업용 수정')
      await page.keyboard.press('Control+s')
      await txt('v2 저장됨').waitFor()
      await click('제출본 잠그기')
      await click('잠그기')
      assert.equal(await label('문서 본문').isEditable(), false)
      assert.equal((await data()).docs[1].versions.at(-1).text, '첫 번째 내용')
      await click('휴지통으로 이동')
      await page.locator('.mdoc-confirm .primary').click()
      await page.locator('.mdoc-tabs button').last().click()
      await page.locator('button.mdoc-row').first().click()
      await click('문서 복원')
      assert.equal((await data()).docs[0].trashedAt, undefined)
      assert.deepEqual(errors, [])
      await click('전체')
      await click('파일 가져오기')
      await txt('누락.pdf 파일을 읽을 수 없어요.').waitFor()
      assert.equal((await data()).docs.length, 4)
      await click('샘플 이력서')
      await page.locator('.mdoc-render h1').waitFor()
      assert.equal(await page.locator('.mdoc-render li strong').textContent(), '강점')
      await page.locator('.mdoc-render a').click()
      assert.equal(await page.evaluate(() => window.lastLink), 'https://example.org')
      await click('나란히')
      await label('문서 본문').fill('## 변경한 제목')
      await page.locator('.mdoc-render h2').waitFor()
      await page.keyboard.press('Control+s')
      await txt('v2 저장됨').waitFor()
      await click('새 버전 가져오기')
      await page.getByAltText('PDF 원본 1페이지').waitFor()
      await click('편집')
      await label('문서 본문').fill('PDF에서 수정한 내용')
      await page.keyboard.press('Control+s')
      await txt('v4 저장됨').waitFor()
      assert.equal((await data()).docs[0].versions[2].file, 'Documents/Y/portfolio.pdf')
      assert.equal((await data()).docs[0].versions[3].text, 'PDF에서 수정한 내용')
      await page.locator('.mdoc-back').click()
      await page.locator('.mdoc-library').evaluate((el) => {
        const dt = new DataTransfer()
        dt.items.add(new File(['test'], 'test.md'))
        el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
      })
      await page.locator('.mdoc-render h1').waitFor()
      assert.equal((await data()).docs.length, 5)
      await page.evaluate(() => window.switchScreen('planner'))
      await click('다루에서 가져오기')
      await txt('다루 세션').first().waitFor()
      await page.locator('.mpl-detail').first().click()
      await label('일정 이름').fill('모아에서 변경')
      await click('모아에 저장')
      await click('다루에서 가져오기')
      assert.equal((await data()).events[0].title, '모아에서 변경')
      await page.locator('.mpl-detail').first().click()
      await click('다루에도 저장')
      await page.waitForFunction(() => window.sendCount === 2)
      assert.equal((await data()).events[0].dirty, false)
      await label('모아에서 변경 완료').click()
      await page.waitForFunction(() => window.sendCount === 3)
      assert.equal((await data()).events[0].done, true)
      await label('루틴 추가').click()
      await label('루틴 이름').fill('테스트 준비')
      await click('평일')
      await click('저장')
      await label('테스트 준비 완료').click()
      assert.deepEqual((await data()).routines[0].done, ['2026-12-09'])
      assert.equal((await data()).routines[0].days.length, 5)
      await page.locator('.mpl-cell').filter({ hasText: '마감' }).first().click()
      await page.locator('.mpl-deadline').waitFor()
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  },
)
