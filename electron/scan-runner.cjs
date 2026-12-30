'use strict'
const feeds = require('./feeds.cjs')
const { appendScan } = require('./scan-log.cjs')
function createScanner({
  getState,
  getDirectory,
  save,
  broadcast,
  notifyNew,
  scan = feeds.scan,
  now = Date.now,
  render,
}) {
  let pending,
    lastFullAttempt = 0
  let status = { state: 'idle', total: 0, completed: 0 }
  function update(changes) {
    status = { ...status, ...changes }
    broadcast(status)
  }
  function run({ retryFailed = false } = {}) {
    if (pending) {
      if (status.mode === 'retry' && !retryFailed)
        return Promise.reject(Error('실패한 회사의 재수집이 끝나면 전체 공고를 불러올 수 있어요.'))
      return pending
    }
    const start = now()
    if (!retryFailed) lastFullAttempt = start
    update({
      state: 'running',
      mode: retryFailed ? 'retry' : 'all',
      total: 0,
      completed: 0,
      startedAt: new Date(start).toISOString(),
      error: undefined,
    })
    pending = Promise.resolve()
      .then(async () => {
        const result = await scan(getState(), undefined, getDirectory(), {
          retryFailed,
          render,
          onProgress: (progress) => update(progress),
        })
        // The user can save or hide a listing while another company's request is pending.
        const current = getState()
        const suppressed = new Set([
          ...(current.jobs || []).map((j) => feeds.key(j.url)),
          ...(current.dismissed || []).map(feeds.key),
        ])
        const old = new Set((current.scan?.found || []).map((j) => feeds.key(j.url)))
        result.found = result.found.filter((j) => !suppressed.has(feeds.key(j.url)))
        const prior = new Map((current.scan?.retired || []).map((j) => [feeds.key(j.url), j.id]))
        for (const j of result.found) if (prior.has(feeds.key(j.url))) j.id = prior.get(feeds.key(j.url))
        const live = new Set(result.found.map((j) => feeds.key(j.url)))
        result.retired = [...(current.scan?.found || []), ...(current.scan?.retired || [])].filter(
          (j) => !live.has(feeds.key(j.url)) && !suppressed.has(feeds.key(j.url)),
        )
        const fresh = result.found.filter((j) => !old.has(feeds.key(j.url)))
        const unread = new Set(current.scan?.unread || [])
        result.unread = [
          ...fresh.map((j) => j.id),
          ...result.found.filter((j) => unread.has(j.id) && old.has(feeds.key(j.url))).map((j) => j.id),
        ]
        result.lastRun.added = fresh.length
        result.log = appendScan(current.scan?.log, {
          at: new Date(now()).toISOString(),
          checked: result.checked ?? result.lastRun.succeeded,
          failed: result.failed ?? result.lastRun.failed,
          missing: result.missing,
          fresh,
        })
        if (current.scan?.reportedAt) result.reportedAt = current.scan.reportedAt
        result.message = feeds.scanSummary(result.lastRun)
        save(result)
        update({ state: 'idle' })
        if (result.lastRun.added) notifyNew(result.lastRun.added, fresh[0])
        return result
      })
      .catch((error) => {
        update({ state: 'error', error: error.message })
        throw error
      })
      .finally(() => {
        pending = undefined
      })
    return pending
  }
  return { run, status: () => status, lastFullAttempt: () => lastFullAttempt }
}
module.exports = { createScanner }
