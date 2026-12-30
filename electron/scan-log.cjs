'use strict'
const { day } = require('./library.cjs')
const { lastSlot } = require('./schedule.cjs')
const KEEP_DAYS = 30
const KEEP_POSTINGS = 100

// One entry per day, newest first, so frequent scans do not grow the library.
function appendScan(log = [], { at, checked = 0, failed = 0, missing = 0, fresh = [] }) {
  const date = day(new Date(at))
  const [today, rest] = log[0]?.day === date ? [log[0], log.slice(1)] : [undefined, log]
  const postings = fresh.map(({ id, company, role }) => ({ id, company, role, at }))
  return [
    {
      day: date,
      runs: (today?.runs || 0) + 1,
      added: (today?.added || 0) + fresh.length,
      checked,
      failed,
      missing,
      lastAt: at,
      postings: [...postings, ...(today?.postings || [])].slice(0, KEEP_POSTINGS),
    },
    ...rest,
  ].slice(0, KEEP_DAYS)
}

// Once a day, report what the scans since the previous report found, including when nothing was new.
function dailyReport(state, now = Date.now()) {
  const { settings, scan } = state
  if (!settings.auto || settings.scanReport === false || !scan?.log?.length) return
  const slot = lastSlot(settings, now)
  const previous = Date.parse(scan.reportedAt || '') || 0
  if (previous >= slot) return
  // A report covers a finished scan from this slot on; otherwise wait for the pending one.
  if (Date.parse(scan.log[0].lastAt) < slot) return
  const since = Math.max(previous, now - 86400000)
  const found = scan.log.flatMap((entry) => entry.postings).filter((p) => Date.parse(p.at) > since)
  const added = found.length
  const { checked, failed } = scan.log[0]
  const names = [...new Set(found.map((p) => p.company))]
  return {
    title: added ? '하루 동안 새 공고 ' + added + '건을 모았어요' : '하루 동안 새로 올라온 공고가 없어요',
    body:
      '채용 페이지 ' +
      checked +
      '곳을 확인했어요.' +
      (names.length
        ? ' ' + names.slice(0, 3).join(', ') + (names.length > 3 ? ' 외 ' + (names.length - 3) + '곳' : '')
        : '') +
      (failed ? ' (' + failed + '곳은 읽지 못했어요)' : ''),
  }
}
module.exports = { appendScan, dailyReport }
