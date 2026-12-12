const test = require('node:test')
const assert = require('node:assert/strict')
const { chooseOption } = require('./controls-helper.cjs')

const app = `
import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import Select from './src/Select'
import {DateField,TimeField} from './src/DateTimeField'
import {DialogHost,confirmDialog,promptDialog,alertDialog} from './src/Dialogs'
function App(){
 const [value,setValue]=useState('a')
 const [date,setDate]=useState('2028-02-27'), [time,setTime]=useState('13:16')
 return <main>
  <label>문서 종류<Select value={value} onChange={e=>setValue(e.target.value)}>
   <option value="a">Alpha</option>
   <optgroup label="다른 종류"><option value="b" disabled>Beta</option><option value="c">Charlie</option></optgroup>
   <optgroup label="보관" disabled><option value="x">보관 파일</option></optgroup>
   <option value="d">Delta</option>
  </Select></label>
  <button id="next">바깥</button>
  <form onSubmit={e=>{e.preventDefault();window.formValue=new FormData(e.currentTarget).get('folder')}}>
   <label htmlFor="folder">저장 위치</label>
   <Select id="folder" name="folder" defaultValue="" required>
    <option value="">폴더 선택</option><option value="library">공통 자료</option>
   </Select><button type="submit">저장</button>
  </form>
  <label id="long-label">긴 목록</label>
  <Select aria-labelledby="long-label" id="long" defaultValue="0">
   {Array.from({length:32},(_,i)=><option key={i} value={i}>항목 {i+1}</option>)}
  </Select>
  <button id="ask" onClick={async()=>{window.answer=await confirmDialog('계속 진행할까요?',{title:'문서 변경',confirmLabel:'변경',danger:true})}}>문서 변경</button>
  <button id="text" onClick={async()=>{window.answer=await promptDialog('새 이름을 입력하세요.',{title:'폴더 이름',label:'이름',initialValue:'기존 이름',required:true})}}>이름 변경</button>
  <button id="queue" onClick={()=>{window.answers=[];alertDialog('첫 메시지').then(()=>window.answers.push('확인'));confirmDialog('두 번째 메시지').then(v=>window.answers.push(v))}}>알림 두 개</button>
  <form onSubmit={e=>{e.preventDefault();window.temporalValue=[date,time]}}>
   <label>제출일<DateField required value={date} min="2028-02-26" max="2028-03-03" onChange={e=>setDate(e.target.value)} /></label>
   <label>면접 시각<TimeField value={time} onChange={e=>setTime(e.target.value)}/></label>
   <button type="submit">일정 기록</button>
  </form>
  <div className="mb-pane"></div>
 </main>
}
createRoot(document.getElementById('root')).render(<><App/><DialogHost/></>)
`
let bundle
async function fixture(t) {
  const { chromium } = require('playwright-core')
  bundle ||= require('esbuild').build({
    stdin: { contents: app, loader: 'tsx', resolveDir: process.cwd() },
    jsx: 'automatic',
    bundle: true,
    write: false,
    outdir: 'out',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 800, height: 640 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', async (d) => {
    errors.push('native ' + d.type())
    await d.dismiss()
  })
  t.after(() => assert.deepEqual(errors, []))
  await page.setContent(
    '<style>*{box-sizing:border-box}body{font-family:sans-serif;margin:16px;--ink:#222;--muted:#555;--card:white;--line:#888;--accent:teal;--soft:#eef}main{max-width:320px}button{margin:0}button:focus-visible{outline:2px solid teal}</style><div id="root"></div>',
  )
  for (const out of (await bundle).outputFiles) {
    if (out.path.endsWith('.js')) await page.addScriptTag({ content: out.text })
    else await page.addStyleTag({ content: out.text })
  }
  page.setDefaultTimeout(2200)
  return page
}
const opts = { skip: process.env.MOA_UI_TEST !== '1' }

test('select keyboard, disabled options, groups, labels, focus and form values', opts, async (t) => {
  const page = await fixture(t)
  const combo = page.getByRole('combobox', { name: '문서 종류', exact: true })
  const list = page.getByRole('listbox', { name: '문서 종류', exact: true })
  await combo.focus()
  await page.keyboard.press('Enter')
  await list.waitFor()
  assert.equal(await list.getByRole('group', { name: '다른 종류' }).count(), 1)
  assert.equal(await list.getByRole('option', { name: '보관 파일' }).isDisabled(), true)
  await list.getByRole('option', { name: 'Beta' }).dispatchEvent('click')
  assert.equal(await combo.getAttribute('value'), 'a')
  await page.keyboard.press('ArrowDown')
  const active = () =>
    combo.evaluate((el) => document.getElementById(el.getAttribute('aria-activedescendant'))?.dataset.value)
  assert.equal(await active(), 'c')
  await page.keyboard.press('Escape')
  assert.equal(await combo.getAttribute('value'), 'a')
  assert.equal(await combo.evaluate((el) => el === document.activeElement), true)
  await page.keyboard.press('c')
  assert.equal(await active(), 'c')
  await page.keyboard.press('Enter')
  assert.equal(await combo.getAttribute('value'), 'c')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('End')
  await page.keyboard.press('Tab')
  assert.equal(await combo.getAttribute('value'), 'd')
  assert.equal(await page.locator('#next').evaluate((el) => el === document.activeElement), true)
  await combo.click()
  await page.mouse.click(720, 470)
  assert.equal(await list.count(), 0)
  await page.getByRole('button', { name: '저장', exact: true }).click()
  const folder = page.getByRole('combobox', { name: '저장 위치', exact: true })
  assert.equal(await folder.getAttribute('aria-invalid'), 'true')
  assert.equal(await page.evaluate(() => window.formValue), undefined)
  await page.keyboard.press('Escape')
  await chooseOption(folder, 'library')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  assert.equal(await page.evaluate(() => window.formValue), 'library')
  assert.equal(await page.locator('select').count(), 0)
})

test(
  'selection popup stays on the app side of a split and scrolls to keyboard selection',
  opts,
  async (t) => {
    const page = await fixture(t)
    await page.addStyleTag({
      content:
        '.mb-pane{position:fixed;right:0;top:0;bottom:0;width:44%}#long{position:fixed;left:37%;bottom:10px;width:110px}',
    })
    await page.evaluate(() => document.body.classList.add('browser-open'))
    const trigger = page.getByRole('combobox', { name: '긴 목록', exact: true })
    const list = page.getByRole('listbox', { name: '긴 목록', exact: true })
    await trigger.click()
    const validate = () =>
      list.evaluate((el) => {
        const menu = el.getBoundingClientRect(),
          pane = document.querySelector('.mb-pane').getBoundingClientRect(),
          r = document.getElementById('long').getBoundingClientRect()
        return (
          menu.left >= 0 &&
          menu.top >= 0 &&
          menu.right <= pane.left &&
          menu.bottom <= r.top &&
          el.parentElement === document.body
        )
      })
    assert.equal(await validate(), true)
    await page.keyboard.press('End')
    assert.equal(await list.evaluate((el) => el.scrollTop > 0), true)
    await page.keyboard.press('Enter')
    assert.equal(await trigger.getAttribute('value'), '31')
    await page.setViewportSize({ width: 500, height: 380 })
    await trigger.click()
    assert.equal(await validate(), true)
  },
)

test(
  'in-app dialogs trap focus, restore it, validate prompts and resolve requests in order',
  opts,
  async (t) => {
    const page = await fixture(t)
    const focused = (selector) => page.locator(selector).evaluate((el) => el === document.activeElement)
    await page.locator('#ask').click()
    const dialog = page.getByRole('alertdialog', { name: '문서 변경' })
    assert.equal(
      await dialog.getByRole('button', { name: '취소' }).evaluate((el) => el === document.activeElement),
      true,
    )
    assert.equal(await page.locator('#root').evaluate((el) => el.inert), true)
    await page.keyboard.press('Shift+Tab')
    assert.equal(
      await dialog
        .getByRole('button', { name: '변경', exact: true })
        .evaluate((el) => el === document.activeElement),
      true,
    )
    await page.keyboard.press('Tab')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => window.answer === false)
    assert.equal(await focused('#ask'), true)
    assert.equal(await page.locator('#root').evaluate((el) => el.inert), false)
    await page.locator('#ask').click()
    await dialog.getByRole('button', { name: '변경', exact: true }).click()
    await page.waitForFunction(() => window.answer === true)
    await page.locator('#text').click()
    const text = page.getByRole('textbox', { name: '이름', exact: true })
    assert.equal(await text.inputValue(), '기존 이름')
    await text.fill('')
    assert.equal(await page.getByRole('dialog').getByRole('button', { name: '확인' }).isEnabled(), false)
    await text.fill('새 이름')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => window.answer === '새 이름')
    await page.locator('#text').click()
    await page.locator('.moa-dialog-backdrop').click({ position: { x: 5, y: 5 } })
    await page.waitForFunction(() => window.answer === null)
    await page.locator('#queue').click()
    await page.getByRole('alertdialog').getByText('첫 메시지').waitFor()
    await page.keyboard.press('Enter')
    await page.getByRole('alertdialog').getByText('두 번째 메시지').waitFor()
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => window.answers.length === 2)
    assert.deepEqual(await page.evaluate(() => window.answers), ['확인', false])
    assert.equal(await focused('#queue'), true)
  },
)

test(
  'custom calendar and time controls respect leap days, min/max, form validity, focus and nested menus',
  opts,
  async (t) => {
    const p = await fixture(t)
    const date = p.getByRole('textbox', { name: '제출일', exact: true }),
      time = p.getByRole('textbox', { name: '면접 시각', exact: true })
    const openDate = p.getByRole('button', { name: '제출일 날짜 선택', exact: true }),
      openTime = p.getByRole('button', { name: '면접 시각 시간 선택', exact: true })
    await openDate.click()
    const cal = p.getByRole('dialog', { name: '제출일', exact: true })
    await cal.waitFor()
    assert.equal(await cal.getByRole('button', { name: '2028-02-25' }).isEnabled(), false)
    assert.equal(
      await cal.getByRole('button', { name: '2028-02-27' }).evaluate((el) => el === document.activeElement),
      true,
    )
    await p.keyboard.press('ArrowRight')
    await p.keyboard.press('ArrowRight')
    await p.keyboard.press('Space')
    assert.equal(await cal.getByRole('button', { name: '2028-02-29' }).getAttribute('aria-pressed'), 'true')
    await p.keyboard.press('ArrowRight')
    assert.equal(
      await cal.getByRole('button', { name: '2028-03-01' }).evaluate((el) => el === document.activeElement),
      true,
    )
    assert.equal(await cal.getByRole('button', { name: '2028-03-04' }).isDisabled(), true)
    await cal.getByRole('button', { name: '선택', exact: true }).click()
    assert.equal(await date.inputValue(), '2028-02-29')
    assert.equal(await openDate.evaluate((el) => el === document.activeElement), true)
    await openTime.click()
    const clock = p.getByRole('dialog', { name: '면접 시각', exact: true })
    const hours = clock.getByRole('combobox', { name: '시', exact: true })
    await hours.press('Enter')
    await p.keyboard.press('Escape')
    assert.equal(await clock.count(), 1)
    assert.equal(await p.getByRole('listbox').count(), 0)
    await chooseOption(hours, '11')
    await chooseOption(clock.getByRole('combobox', { name: '분', exact: true }), '07')
    await clock.getByRole('button', { name: '선택', exact: true }).click()
    assert.equal(await time.inputValue(), '11:07')
    await p.getByRole('button', { name: '일정 기록' }).click()
    assert.deepEqual(await p.evaluate(() => window.temporalValue), ['2028-02-29', '11:07'])
    await date.fill('')
    await p.getByRole('button', { name: '일정 기록' }).click()
    await p.getByRole('alert').getByText('날짜를 입력해 주세요.').waitFor()
    await date.fill('2028-02-30')
    await p.getByRole('button', { name: '일정 기록' }).click()
    assert.equal(await date.evaluate((el) => el.validity.customError), true)
    await date.fill('2028-03-01')
    await time.fill('25:04')
    await p.getByRole('button', { name: '일정 기록' }).click()
    assert.equal(await time.evaluate((el) => el.validity.customError), true)
    assert.deepEqual(await p.evaluate(() => window.temporalValue), ['2028-02-29', '11:07'])
    assert.equal(await p.locator('input[type=date],input[type=time],select').count(), 0)
  },
)
