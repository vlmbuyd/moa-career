'use strict'
const feeds = require('./feeds.cjs')
function createScanner({
  getState,
  getDirectory,
  save,
  broadcast,
  notifyNew,
  scan = feeds.scan,
  now = Date.now,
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
        result.lastRun.added = result.found.filter((j) => !old.has(feeds.key(j.url))).length
        result.message = feeds.scanSummary(result.lastRun)
        save(result)
        update({ state: 'idle' })
        if (result.lastRun.added) notifyNew(result.lastRun.added)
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
