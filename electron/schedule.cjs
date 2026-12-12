const intervals = [15, 30, 60, 180, 360]
function interval(settings) {
  return intervals.includes(Number(settings.scanInterval)) ? Number(settings.scanInterval) : 60
}
function scanDue(state, now = Date.now(), lastAttempt = 0) {
  if (!state.settings.auto || now - lastAttempt < 5 * 60000) return false
  const last = Date.parse(state.scan?.fullAt || state.scan?.at || '')
  return !Number.isFinite(last) || last > now || now - last >= interval(state.settings) * 60000
}
module.exports = { interval, scanDue }
