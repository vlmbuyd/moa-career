const test = require('node:test')
const assert = require('node:assert/strict')
const { scanDue, retryDue } = require('../electron/schedule.cjs')
const { appendScan, dailyReport } = require('../electron/scan-log.cjs')
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m)
const settings = { auto: true, scanInterval: 1440, scanTime: '08:50' }
const posting = (id, company) => ({ id, company, role: '개발자', notes: '긴 본문' })

test('하루 한 번 수집은 정한 시각에 한 번만 하고 잠든 동안 지나친 시각은 깨어난 뒤 채운다', () => {
  const state = (d, h, m) => ({
    settings,
    scan: { at: at(d, h, m).toISOString(), fullAt: at(d, h, m).toISOString() },
  })
  assert.equal(scanDue({ settings }, +at(30, 3)), true)
  assert.equal(scanDue(state(29, 8, 51), +at(30, 8, 49)), false)
  assert.equal(scanDue(state(29, 8, 51), +at(30, 8, 50)), true)
  assert.equal(scanDue(state(30, 8, 51), +at(30, 23)), false)
  assert.equal(scanDue(state(28, 8, 51), +at(30, 1)), true)
  const failed = state(30, 8, 51)
  failed.scan.sources = [{ ok: false, url: 'https://example.org' }]
  assert.equal(retryDue(failed, +at(30, 9, 10)), true)
  assert.equal(retryDue(failed, +at(30, 9, 10), +at(30, 9, 5)), false)
  assert.equal(retryDue(failed, +at(30, 14)), false)
  assert.equal(retryDue({ ...failed, settings: { ...settings, scanInterval: 60 } }, +at(30, 14)), true)
})

test('수집 기록은 날짜별로 합치고 본문은 남기지 않는다', () => {
  let log = appendScan([], { at: at(29, 9).toISOString(), checked: 3, fresh: [posting('a', '가')] })
  log = appendScan(log, {
    at: at(29, 10).toISOString(),
    checked: 4,
    failed: 1,
    fresh: [posting('b', '나')],
  })
  log = appendScan(log, { at: at(30, 9).toISOString(), checked: 5 })
  assert.deepEqual(
    log.map((d) => [d.day, d.runs, d.added, d.checked, d.failed]),
    [
      ['2026-12-30', 1, 0, 5, 0],
      ['2026-12-29', 2, 2, 4, 1],
    ],
  )
  assert.deepEqual(
    log[1].postings.map((p) => p.id),
    ['b', 'a'],
  )
  assert.equal(log[1].postings[0].notes, undefined)
})

test('수집이 끝난 뒤 하루 한 번만 지난 알림 이후의 결과를 알린다', () => {
  let log = appendScan([], {
    at: at(29, 8, 30).toISOString(),
    checked: 3,
    fresh: [posting('old', '지난 회사')],
  })
  log = appendScan(log, { at: at(29, 15).toISOString(), checked: 3, fresh: [posting('a', '가')] })
  const scan = { log, reportedAt: at(29, 8, 52).toISOString() }
  assert.equal(dailyReport({ settings, scan }, +at(30, 8, 51)), undefined)
  scan.log = appendScan(log, {
    at: at(30, 8, 51).toISOString(),
    checked: 12,
    failed: 2,
    fresh: [posting('b', '나'), posting('c', '다')],
  })
  const report = dailyReport({ settings, scan }, +at(30, 8, 52))
  assert.match(report.title, /새 공고 3건/)
  assert.match(report.body, /12곳을 확인했어요. 나, 다, 가 \(2곳은 읽지 못했어요\)/)
  scan.reportedAt = at(30, 8, 52).toISOString()
  assert.equal(dailyReport({ settings, scan }, +at(30, 18)), undefined)
  const quiet = { log: appendScan([], { at: at(30, 9).toISOString(), checked: 12 }) }
  assert.match(dailyReport({ settings, scan: quiet }, +at(30, 9, 1)).title, /새로 올라온 공고가 없어요/)
  assert.equal(
    dailyReport({ settings: { ...settings, scanReport: false }, scan: quiet }, +at(30, 9, 1)),
    undefined,
  )
})
