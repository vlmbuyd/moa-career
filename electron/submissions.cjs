'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { storeImport, resolveVersion } = require('./documents.cjs')
const { save } = require('./library.cjs')
const dir = (root) => path.join(root, 'Submissions')
const kinds = ['이력서', '자기소개서', '포트폴리오', '경험', '기타']
function classify(title) {
  if (/이력서|resume|\bcv\b/i.test(title)) return '이력서'
  if (/자기소개|자소서|cover[ _-]?letter/i.test(title)) return '자기소개서'
  if (/포트폴리오|portfolio/i.test(title)) return '포트폴리오'
  if (/활동|회고|경험|학습[ _-]?기록|retrospective/i.test(title)) return '경험'
  return '기타'
}
async function hash(file) {
  const digest = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) digest.update(chunk)
  return digest.digest('hex')
}
// Keep a verified batch separate until the app that owns state.json can attach it atomically.
async function stageSubmission(root, job, paths, existing) {
  if (!job?.id || !job.company || !paths.length || paths.length > 20)
    throw Error('한 번에 파일을 1개에서 20개까지 선택해 주세요.')
  const items = [],
    copies = []
  // An offline import may run while the desktop app still owns the live library.
  if (!existing) {
    const stateFile = path.join(root, 'state.json')
    existing = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')).docs : []
  }
  const known = new Set(
    existing
      .filter((d) => d.jobId === job.id && d.locked && !d.trashedAt)
      .flatMap((d) => d.versions.map((v) => v.sha256)),
  )
  fs.mkdirSync(dir(root), { recursive: true, mode: 0o700 })
  for (const name of fs.readdirSync(dir(root)).filter((n) => /^[\da-f-]{36}\.json$/i.test(n))) {
    try {
      const file = path.join(dir(root), name)
      if (!fs.lstatSync(file).isFile()) continue
      const entry = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (entry.jobId === job.id && entry.company === job.company) {
        const waiting = await readSubmission(root, file, { jobs: [job] })
        for (const doc of waiting) known.add(doc.versions[0].sha256)
      }
    } catch {
      /* An incomplete batch must not prevent a fresh copy. */
    }
  }
  try {
    for (const input of paths) {
      const stat = await fs.promises.stat(input)
      if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw Error('64MB 이하의 파일을 골라 주세요.')
      const original = await hash(input)
      if (known.has(original)) continue
      known.add(original)
      const { file, title, text } = await storeImport(root, input)
      const copy = await resolveVersion(root, file)
      copies.push(copy)
      const sha256 = await hash(copy)
      if (sha256 !== original) throw Error('복사하는 동안 원본이 변경됐어요. 다시 시도해 주세요.')
      items.push({ file, title, text, kind: classify(title), sha256 })
    }
    if (!items.length) return null
    const receipt = path.join(dir(root), randomUUID() + '.json')
    save(receipt, { company: job.company, jobId: job.id, createdAt: new Date().toISOString(), items })
    return receipt
  } catch (error) {
    for (const file of copies) await fs.promises.unlink(file).catch(() => {})
    throw error
  }
}
async function readSubmission(root, receipt, state) {
  const stat = fs.lstatSync(receipt)
  if (!stat.isFile() || stat.size > 24 * 1024 * 1024 || path.dirname(receipt) !== dir(root))
    throw Error('제출본 목록을 읽을 수 없어요.')
  const { company, jobId, items, createdAt } = JSON.parse(fs.readFileSync(receipt, 'utf8'))
  const job = state.jobs.find((j) => j.id === jobId && j.company === company)
  if (
    !job ||
    !Array.isArray(items) ||
    !items.length ||
    items.length > 20 ||
    !Number.isFinite(Date.parse(createdAt))
  )
    throw Error('제출본을 연결할 지원 기록을 확인해 주세요.')
  const docs = []
  for (const { file, kind, title, text, sha256 } of items) {
    const copy = await resolveVersion(root, file)
    if (
      !kinds.includes(kind) ||
      typeof title !== 'string' ||
      typeof text !== 'string' ||
      text.length > 250000 ||
      sha256 !== (await hash(copy))
    )
      throw Error('보관한 제출본과 원본이 일치하지 않아요.')
    const id = path.basename(path.dirname(copy))
    docs.push({
      id,
      jobId,
      title,
      kind,
      locked: true,
      updatedAt: createdAt,
      versions: [{ id, createdAt, label: '제출본', file, text, sha256 }],
    })
  }
  return docs
}
async function attachSubmission(root, receipt, db) {
  const docs = await readSubmission(root, receipt, db.get())
  const state = db.get()
  if (!state.jobs.some((j) => j.id === docs[0].jobId)) throw Error('지원 기록을 찾을 수 없어요.')
  const seen = new Set(
    state.docs
      .filter((d) => d.jobId === docs[0].jobId && d.locked && !d.trashedAt)
      .flatMap((d) => d.versions.map((v) => v.sha256)),
  )
  const added = docs.filter((d) => {
    const digest = d.versions[0].sha256
    if (state.docs.some((x) => x.id === d.id) || seen.has(digest)) return false
    seen.add(digest)
    return true
  })
  if (added.length) db.patch({ docs: [...added, ...state.docs] })
  await fs.promises.unlink(receipt)
  return added.length
}
async function pendingSubmissions(root, db) {
  if (!fs.existsSync(dir(root))) return 0
  let failures = 0
  for (const name of fs.readdirSync(dir(root)).filter((n) => /^[\da-f-]{36}\.json$/i.test(n))) {
    try {
      await attachSubmission(root, path.join(dir(root), name), db)
    } catch {
      failures++
    }
  }
  return failures
}
module.exports = { stageSubmission, readSubmission, attachSubmission, pendingSubmissions }
