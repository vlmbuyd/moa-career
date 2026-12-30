const DAILY = 1440
const intervals = [15, 30, 60, 180, 360, DAILY]
function interval(settings) {
  return intervals.includes(Number(settings.scanInterval)) ? Number(settings.scanInterval) : 60
}
const daily = (settings) => interval(settings) === DAILY
// The most recent moment the clock passed the chosen time, today or yesterday.
function lastSlot(settings, now) {
  const [hour, minute] = (/^([01]\d|2[0-3]):[0-5]\d$/.test(settings.scanTime) ? settings.scanTime : '08:50')
    .split(':')
    .map(Number)
  const slot = new Date(now)
  slot.setHours(hour, minute, 0, 0)
  if (slot.getTime() > now) slot.setDate(slot.getDate() - 1)
  return slot.getTime()
}
function scanDue(state, now = Date.now(), lastAttempt = 0) {
  if (!state.settings.auto || now - lastAttempt < 5 * 60000) return false
  const last = Date.parse(state.scan?.fullAt || state.scan?.at || '')
  if (!Number.isFinite(last) || last > now) return true
  if (daily(state.settings)) return last < lastSlot(state.settings, now)
  return now - last >= interval(state.settings) * 60000
}
// Failed pages are read again every 15 minutes. A daily schedule stops trying two hours after its scan.
function retryDue(state, now = Date.now(), lastRetry = 0) {
  if (!state.settings.auto || !state.scan?.sources?.some((source) => !source.ok && source.url)) return false
  if (now - Date.parse(state.scan.at) < 900000 || now - lastRetry < 900000) return false
  return !daily(state.settings) || now - Date.parse(state.scan.fullAt || state.scan.at) < 2 * 3600000
}
module.exports = { interval, daily, lastSlot, scanDue, retryDue }
