const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { initial, day, library, reminders } = require('../electron/library.cjs')
test('마감 시각이 없으면 시각을 만들지 않고 D-3, D-1, 당일에만 알린다', () => {
  const s = initial()
  s.routines = []
  s.jobs = [{ id: 'abc', company: '테스트', role: 'FE', stage: '관심 기업', deadline: '2026-12-24' }]
  const count = (d, h) => reminders(s, new Date(2026, 11, d, h)).length
  assert.deepEqual(
    [count(21, 8), count(21, 9), count(22, 12), count(23, 10), count(24, 9), count(25, 11)],
    [0, 1, 0, 1, 1, 0],
  )
  s.jobs[0].time = '13:00'
  assert.equal(count(24, 12), 2)
  assert.equal(count(24, 13), 0)
  for (const stage of ['지원 완료', '과제', '면접', '합격', '불합격', '포기']) {
    s.jobs[0].stage = stage
    assert.equal(count(23, 10), 0)
  }
})
test('완료한 일정과 선택하지 않은 요일은 알리지 않는다', () => {
  const s = initial(),
    now = new Date(2026, 11, 7, 18),
    date = day(now)
  s.routines = [{ id: 'r', days: [1], time: '10:00', done: [] }]
  s.events = [{ id: 'p', title: '면접', date, time: '17:30', done: false }]
  assert.equal(reminders(s, now).length, 2)
  s.routines[0].done = [date]
  s.events[0].done = true
  assert.equal(reminders(s, now).length, 0)
  assert.equal(reminders(s, new Date(2026, 11, 8, 18)).length, 0)
})
test('로컬 저장 후 다시 열고 손상된 파일을 자동으로 덮어쓰지 않는다', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-unit-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const db = library(root)
  db.patch({ jobs: [{ id: 'test' }] })
  assert.equal(library(root).get().jobs[0].id, 'test')
  assert.equal(fs.readdirSync(path.join(root, 'Backups')).length, 1)
  const file = path.join(root, 'state.json')
  fs.writeFileSync(file, '{bad')
  assert.throws(() => library(root))
  assert.equal(fs.readFileSync(file, 'utf8'), '{bad')
})

test('periodic polling catches startup and wake-up without retry storms', () => {
  const { scanDue } = require('../electron/schedule.cjs')
  const s = initial(),
    now = Date.parse('2026-12-11T07:40:00+09:00')
  assert.equal(scanDue(s, now), true)
  s.scan = { at: new Date(now - 61 * 60000).toISOString() }
  assert.equal(scanDue(s, now), true)
  s.scan.at = new Date(now - 59 * 60000).toISOString()
  assert.equal(scanDue(s, now), false)
  s.settings.scanInterval = 30
  assert.equal(scanDue(s, now), true)
  assert.equal(scanDue(s, now, now - 60000), false)
  s.settings.auto = false
  assert.equal(scanDue(s, now), false)
})
