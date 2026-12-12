'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')

const limit = 8 * 1024 * 1024
const phases = new Set(['지원 전', '서류', '과제', '면접', '최종', '기타'])
const own = (v, k) => Object.prototype.hasOwnProperty.call(v, k)
const record = (v) => v && typeof v === 'object' && !Array.isArray(v)
const fail = (message) => {
  throw new Error(message)
}
function string(v, name, max, required = false) {
  if (v === undefined && !required) return ''
  if (typeof v !== 'string' || v.length > max || v.includes('\0') || (required && !v.trim()))
    fail(name + ' 값을 확인해 주세요.')
  return v
}
function id(v) {
  const value = string(v, '기록 ID', 240, true)
  if (value !== value.trim() || /[\x00-\x1f\x7f/\\]/.test(value) || ['.', '..'].includes(value))
    fail('기록 ID 형식을 확인해 주세요.')
  return value
}
function web(v, required = false) {
  const raw = string(v, '주소', 8192, required).trim()
  if (!raw) return ''
  let u
  try {
    u = new URL(raw)
  } catch {}
  if (
    !u ||
    !['https:', 'http:'].includes(u.protocol) ||
    !u.hostname ||
    u.username ||
    u.password ||
    /[\x00-\x20\x7f]/.test(raw)
  )
    fail('공고와 출처에는 웹 주소를 입력해 주세요.')
  return raw
}
// Tracking links may point to the same posting. Keep role IDs, query values,
// ports and client-side routes so different openings remain distinct.
function postingKey(raw) {
  if (!raw || typeof raw !== 'string') return ''
  let u
  try {
    u = new URL(web(raw, true))
  } catch {
    return ''
  }
  const greenhouse =
    u.searchParams.get('gh_jid') ||
    (/^(?:about|careers)\.daangn\.com$/.test(u.hostname) &&
      /^\/jobs\/(?:role\/)?(\d+)(?:\/|$)/.exec(u.pathname)?.[1]) ||
    (/^(?:job-)?boards\.greenhouse\.io$/.test(u.hostname) && /\/jobs\/(\d+)(?:\/|$)/.exec(u.pathname)?.[1])
  if (greenhouse && /^\d+$/.test(greenhouse)) return 'greenhouse:' + greenhouse
  const q = new URLSearchParams()
  for (const [k, v] of u.searchParams)
    if (!/^(?:utm_.*|gh_src|ref|referrer|fbclid|gclid)$/i.test(k)) q.append(k, v)
  q.sort()
  const hash = /^#(?:[!?/]|[^#]*(?:=|\d))/.test(u.hash) ? u.hash : ''
  return u.host + u.pathname.replace(/\/(?:apply\/?)?$/, '') + (q.size ? '?' + q : '') + hash
}
function date(v, name = '마감일') {
  const value = string(v, name, 10)
  if (
    value &&
    (!/^\d{4}-\d\d-\d\d$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value)
  )
    fail(name + ' 날짜를 확인해 주세요.')
  return value
}
function job(v, source) {
  if (!record(v)) fail('공고 항목을 확인해 주세요.')
  const result = {
    id: id(v.id),
    company: string(v.company, '회사', 300, true).trim(),
    role: string(v.role, '직무', 600, true).trim(),
    stage: '검토 전',
    decision: 'pending',
    url: web(v.url),
    notes: string(v.notes, '공고 메모', 250000),
    deadline: date(v.deadline),
    source: string(v.source, '공고 출처', 2048).trim() || source,
  }
  if (v.notesFormat !== undefined && v.notesFormat !== 'markdown') fail('메모 형식을 확인해 주세요.')
  if (v.notesFormat === 'markdown') result.notesFormat = 'markdown'
  const t = string(v.time, '마감 시각', 5)
  if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) fail('마감 시각을 확인해 주세요.')
  if (t && result.deadline) result.time = t
  for (const [k, n] of [
    ['priority', 50],
    ['status', 50],
    ['checked', 80],
  ]) {
    const value = string(v[k], k, n).trim()
    if (value) result[k] = value
  }
  const notion = web(v.notion)
  if (notion) result.notion = notion
  return result
}
function envelope(value) {
  if (!record(value)) fail('가져오기 목록 형식을 확인해 주세요.')
  id(value.id)
  const source = string(value.source, '가져오기 출처', 2048, true).trim()
  const created = string(value.createdAt, '작성 시각', 48, true)
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(created) ||
    !Number.isFinite(Date.parse(created))
  )
    fail('가져오기 목록에 작성 시각을 기록해 주세요.')
  const sections = ['jobs', 'resultDetails', 'applicationDates']
  if (!sections.some((k) => own(value, k))) fail('가져올 기록 목록을 확인해 주세요.')
  for (const k of sections)
    if (own(value, k) && (!Array.isArray(value[k]) || value[k].length > 1000))
      fail('한 목록에 항목을 1,000개까지 넣을 수 있어요.')
  const jobs = (value.jobs || []).map((v) => job(v, source))
  const details = (value.resultDetails || []).map((v) => {
    if (!record(v) || v.expectedStage !== '불합격' || !phases.has(v.resultStage))
      fail('결과를 보충할 전형을 확인해 주세요.')
    return {
      id: id(v.id),
      expectedStage: v.expectedStage,
      resultStage: v.resultStage,
      sourceUrl: web(v.sourceUrl, true),
    }
  })
  const applicationDates = (value.applicationDates || []).map((v) => {
    if (!record(v) || !own(v, 'expectedAppliedAt') || !v.appliedAt)
      fail('기존 지원일과 수정할 지원일이 필요해요.')
    return {
      id: id(v.id),
      company: string(v.expectedCompany, '기존 회사명', 300, true),
      expected: v.expectedAppliedAt === null ? '' : date(v.expectedAppliedAt, '기존 지원일'),
      value: date(v.appliedAt, '지원일'),
    }
  })
  return { jobs, details, applicationDates }
}
const identity = (stat) => [stat.dev, stat.ino].join('/')
const stamp = (stat) => [identity(stat), stat.size, stat.mtimeNs, stat.ctimeNs].join('/')
function readFile(file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
  try {
    const stat = fs.fstatSync(fd, { bigint: true })
    if (!stat.isFile() || stat.nlink !== 1n || stat.size > BigInt(limit))
      fail('8MB 이하의 일반 JSON 파일만 가져올 수 있어요.')
    const bytes = Buffer.alloc(Number(stat.size) + 1)
    let length = 0
    while (length < bytes.length) {
      const n = fs.readSync(fd, bytes, length, bytes.length - length, null)
      if (!n) break
      length += n
    }
    if (length !== Number(stat.size) || stamp(stat) !== stamp(fs.fstatSync(fd, { bigint: true })))
      fail('파일을 읽는 동안 내용이 바뀌었어요.')
    const data = bytes.subarray(0, length)
    return { data, stamp: stamp(stat), digest: createHash('sha256').update(data).digest('hex') }
  } finally {
    fs.closeSync(fd)
  }
}
// No global index, preferences or library file is written here. The caller owns
// the atomic state write and acknowledges only after that write succeeds.
function consumeImports(root, state) {
  if (typeof root !== 'string' || !path.isAbsolute(root) || !record(state) || !Array.isArray(state.jobs))
    throw Error('보관함과 지원 기록을 확인해 주세요.')
  const dir = path.join(root, 'imports'),
    errors = [],
    receipts = [],
    batches = []
  const empty = () => ({
    state,
    changed: false,
    imported: 0,
    updated: 0,
    corrected: 0,
    errors,
    commit: () => [],
  })
  let folderId
  function folder() {
    const stat = fs.lstatSync(dir, { bigint: true })
    if (!stat.isDirectory()) fail('가져오기 폴더를 확인해 주세요.')
    return identity(stat)
  }
  let names
  try {
    folderId = folder()
    names = fs
      .readdirSync(dir)
      .filter((n) => !n.startsWith('.') && n.endsWith('.json'))
      .sort()
  } catch (e) {
    if (e.code !== 'ENOENT') errors.push('가져오기 폴더를 읽지 못했어요.')
    return empty()
  }
  for (const name of names) {
    if (/[\x00-\x1f\x7f/\\]/.test(name) || name.length > 210) {
      errors.push('파일 이름을 확인해 주세요.')
      continue
    }
    const file = path.join(dir, name)
    try {
      if (folder() !== folderId) fail('가져오기 폴더가 바뀌었어요.')
      const { data, stamp, digest } = readFile(file)
      let value
      try {
        value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
      } catch {
        fail('UTF-8 JSON 파일인지 확인해 주세요.')
      }
      const batch = envelope(value)
      for (const item of batch.applicationDates) {
        const matches = state.jobs.filter((job) => job.id === item.id)
        const job = matches[0]
        if (matches.length !== 1 || job.company !== item.company) fail('지원일을 고칠 대상이 달라졌어요.')
        if ((job.appliedAt || '') !== item.expected && job.appliedAt !== item.value)
          fail('기존 지원일이 달라졌어요.')
        if (job.closedAt && job.closedAt < item.value) fail('지원일이 결과일보다 늦어요.')
      }
      batches.push({ ...batch, receipt: { name, file, stamp, digest } })
    } catch (e) {
      errors.push(name + ' 파일을 건너뛰었어요. ' + (e.code ? '파일을 안전하게 열지 못했어요.' : e.message))
    }
  }
  const existing = state.jobs,
    ids = new Set(existing.map((j) => j.id)),
    urls = new Set(existing.map((j) => postingKey(j.url)).filter(Boolean)),
    added = []
  const wantedDates = new Map(),
    conflicting = new Set()
  for (const { applicationDates } of batches)
    for (const { id, value } of applicationDates) {
      if (wantedDates.has(id) && wantedDates.get(id) !== value) conflicting.add(id)
      wantedDates.set(id, value)
    }
  const ready = batches.filter(({ applicationDates, receipt }) => {
    if (applicationDates.some(({ id }) => conflicting.has(id))) {
      errors.push(receipt.name + ' 파일에 다른 요청과 충돌하는 지원일이 있어요.')
      return false
    }
    receipts.push(receipt)
    return true
  })
  const corrections = new Map()
  for (const { applicationDates } of ready)
    for (const { id, value } of applicationDates) corrections.set(id, value)
  for (const { jobs } of ready)
    for (const j of jobs) {
      const key = postingKey(j.url)
      if (ids.has(j.id)) continue
      ids.add(j.id)
      if (key && urls.has(key)) continue
      if (key) urls.add(key)
      added.push(j)
    }
  // Resolve only explicitly named records with an unchanged outcome. Never
  // import source text into an existing note, history or result memo.
  const pending = new Map()
  for (const { details } of ready)
    for (const d of details) {
      const previous = pending.get(d.id)
      if (previous === undefined) pending.set(d.id, d.resultStage)
      else if (previous !== d.resultStage) pending.set(d.id, null)
    }
  if ([...pending.values()].some((v) => v === null))
    errors.push('가져오기 목록의 결과 전형이 서로 다른 기록은 그대로 두었어요.')
  let updated = 0,
    corrected = 0
  const seen = new Set(),
    ambiguous = new Set()
  for (const j of existing) {
    if (seen.has(j.id)) ambiguous.add(j.id)
    seen.add(j.id)
  }
  const merged = existing.map((j) => {
    const phase = pending.get(j.id)
    let next = j
    if (
      phase &&
      !ambiguous.has(j.id) &&
      j.stage === '불합격' &&
      (j.resultStage == null || j.resultStage === '')
    ) {
      updated++
      next = { ...next, resultStage: phase }
    }
    const appliedAt = corrections.get(j.id)
    if (appliedAt && appliedAt !== j.appliedAt) {
      corrected++
      next = { ...next, appliedAt }
    }
    return next
  })
  const changed = added.length + updated + corrected > 0
  const completed = new Set()
  function commit() {
    const issues = []
    for (const receipt of receipts) {
      if (completed.has(receipt.file)) continue
      try {
        if (folder() !== folderId) fail('가져오기 폴더가 바뀌었어요.')
        const same = readFile(receipt.file)
        if (same.stamp !== receipt.stamp || same.digest !== receipt.digest)
          fail('읽은 뒤 파일이 바뀌었어요.')
        // Do not clobber a previous import that used the same filename.
        let dest =
          Buffer.byteLength(receipt.name + '.done') <= 255
            ? receipt.file + '.done'
            : path.join(dir, randomUUID() + '.done')
        try {
          fs.lstatSync(dest)
          dest = path.join(dir, randomUUID() + '.done')
        } catch (e) {
          if (e.code !== 'ENOENT') throw e
        }
        fs.renameSync(receipt.file, dest)
        completed.add(receipt.file)
      } catch (e) {
        if (e.code === 'ENOENT') completed.add(receipt.file)
        else issues.push(receipt.name + ' 파일을 완료로 표시하지 못했어요. 다음 실행에서 다시 확인해요.')
      }
    }
    return issues
  }
  return {
    state: changed ? { ...state, jobs: [...added, ...merged] } : state,
    changed,
    imported: added.length,
    updated,
    corrected,
    errors,
    commit,
  }
}
module.exports = { consumeImports }
