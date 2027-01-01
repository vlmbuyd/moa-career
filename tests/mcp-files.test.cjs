'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { execute, reply } = require('../electron/mcp.cjs')
const { library } = require('../electron/library.cjs')
const { resolveVersion } = require('../electron/documents.cjs')
const files = require('../electron/mcp-files.cjs')

const pdf = (body = '캐시노트 이력서') => Buffer.from('%PDF-1.7\n' + body + '\n%%EOF\n')
const sha = (data) => createHash('sha256').update(data).digest('hex')

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-pdf-test-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const root = path.join(base, 'Library')
  const outside = path.join(base, 'Desktop')
  fs.mkdirSync(outside)
  const db = library(root)
  const run = (name, args) => execute(root, 'moa_' + name, args)
  const status = (id) => run('list_changes', { requestId: id })
  const staged = () => {
    try {
      return fs.readdirSync(path.join(root, 'inbox', 'files'))
    } catch {
      return []
    }
  }
  const put = (name, data = pdf()) => {
    const file = path.join(outside, name)
    fs.writeFileSync(file, data)
    return file
  }
  return { root, outside, db, run, status, staged, put }
}

test('Mac의 PDF 경로로 새 문서를 만들면 원본 파일이 버전으로 보관된다', async (t) => {
  const { root, db, run, status, staged, put } = fixture(t)
  const data = pdf()
  const file = put('캐시노트 이력서.pdf', data)
  const request = {
    requestId: 'pdf-new',
    client: 'Claude',
    kind: '이력서',
    filePath: file,
    company: '한국신용데이터',
  }
  const queued = run('create_document', request)
  assert.equal(queued.status, 'queued')
  assert.equal(queued.file.title, '캐시노트 이력서')
  assert.equal(queued.file.bytes, data.length)
  assert.match(queued.warning, /본문 글을 읽지 못했어요/)
  // While Moa is closed the copy waits in the inbox, so moving the original changes nothing.
  assert.equal(staged().length, 1)
  fs.rmSync(file)
  assert.equal(run('create_document', request).status, 'queued')
  assert.equal(staged().length, 1)

  db.receive()
  const receipt = status('pdf-new')
  assert.equal(receipt.status, 'applied')
  const doc = db.get().docs.find((d) => d.id === receipt.entityId)
  assert.equal(doc.title, '캐시노트 이력서')
  assert.equal(doc.kind, '이력서')
  assert.equal(doc.company, '한국신용데이터')
  assert.equal(doc.versions.length, 1)
  const [version] = doc.versions
  assert.match(version.file, /^Documents\/[\da-f-]{36}\/캐시노트 이력서\.pdf$/)
  assert.equal(version.sha256, sha(data))
  assert.equal(version.label, 'MCP · Claude · 파일 가져오기')
  const absolute = await resolveVersion(root, version.file)
  assert.deepEqual(fs.readFileSync(absolute), data)
  assert.equal(fs.statSync(absolute).mode & 0o777, 0o600)
  assert.equal(staged().length, 0)
  assert.equal(run('create_document', request).status, 'applied')
  assert.equal(staged().length, 0)
  assert.throws(() => run('create_document', { ...request, kind: '기타' }), /요청 ID/)
})

test('기존 문서에 PDF 버전을 더하고 읽은 버전과 제출본 보호를 지킨다', (t) => {
  const { db, run, status, staged, put, root } = fixture(t)
  db.patch({
    jobs: [{ id: 'job', company: '예시', role: '프론트엔드', stage: '작성 중', decision: 'accepted' }],
    docs: [
      {
        id: 'doc',
        title: '예시 이력서',
        kind: '이력서',
        jobId: 'job',
        company: '예시',
        updatedAt: '2027-01-01T00:00:00.000Z',
        versions: [{ id: 'v1', text: '첫 본문', createdAt: '2027-01-01T00:00:00.000Z' }],
      },
      {
        id: 'sent',
        title: '제출본',
        kind: '이력서',
        submittedAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        versions: [{ id: 's1', text: '제출', createdAt: '2026-12-01T00:00:00.000Z' }],
      },
    ],
  })
  const file = put('새 버전.pdf')
  assert.throws(
    () => run('update_document', { requestId: 'old', id: 'doc', expectedVersionId: 'v0', filePath: file }),
    /새 버전이 있어요/,
  )
  assert.throws(
    () =>
      run('update_document', { requestId: 'lock', id: 'sent', expectedVersionId: 's1', filePath: file }),
    /제출본/,
  )
  assert.throws(
    () =>
      run('update_document', {
        requestId: 'both',
        id: 'doc',
        expectedVersionId: 'v1',
        filePath: file,
        text: '본문',
      }),
    /하나만/,
  )
  assert.equal(staged().length, 0)
  run('update_document', {
    requestId: 'add',
    client: 'Codex',
    id: 'doc',
    expectedVersionId: 'v1',
    filePath: file,
  })
  db.receive()
  assert.equal(status('add').status, 'applied')
  const doc = db.get().docs.find((d) => d.id === 'doc')
  assert.equal(doc.title, '예시 이력서')
  assert.deepEqual(
    doc.versions.map((v) => v.label),
    [undefined, 'MCP · Codex · 파일 가져오기'],
  )
  assert.ok(fs.existsSync(path.join(root, doc.versions[1].file)))
  // A version saved in the app after the request was queued still wins.
  run('update_document', {
    requestId: 'late',
    id: 'doc',
    expectedVersionId: doc.versions[1].id,
    filePath: file,
  })
  db.patch({
    docs: db
      .get()
      .docs.map((d) =>
        d.id === 'doc'
          ? { ...d, versions: [...d.versions, { id: 'v3', text: '앱에서 저장', createdAt: 'x' }] }
          : d,
      ),
  })
  db.receive()
  assert.equal(status('late').status, 'blocked')
  assert.match(status('late').message, /새 버전/)
  assert.equal(staged().length, 0)
})

test('PDF가 아니거나 크거나 링크인 파일은 복사하기 전에 거절한다', (t) => {
  const { root, outside, run, staged, put } = fixture(t)
  const create = (filePath, extra = {}) =>
    run('create_document', {
      requestId: 'r-' + Math.random().toString(36).slice(2),
      kind: '기타',
      filePath,
      ...extra,
    })
  assert.throws(() => create('Desktop/이력서.pdf'), /전체 경로/)
  assert.throws(() => create(put('이력서.docx')), /PDF 파일만/)
  assert.throws(() => create(put('가짜.pdf', Buffer.from('<html>'))), /PDF 형식/)
  assert.throws(() => create(put('빈 파일.pdf', Buffer.alloc(0))), /빈 파일/)
  assert.throws(() => create(path.join(outside, '없음.pdf')), /찾지 못했어요/)
  fs.mkdirSync(path.join(outside, '폴더.pdf'))
  assert.throws(() => create(path.join(outside, '폴더.pdf')), /PDF 파일의 경로|열 수 없어요/)
  const big = path.join(outside, '큰 파일.pdf')
  fs.writeFileSync(big, pdf())
  fs.truncateSync(big, files.maxSize + 1)
  assert.throws(() => create(big), /64MB/)
  const link = path.join(outside, '바로가기.pdf')
  fs.symlinkSync(put('진짜.pdf'), link)
  assert.throws(() => create(link), /심볼릭 링크/)
  const inside = path.join(root, 'Backups', '안쪽.pdf')
  fs.writeFileSync(inside, pdf())
  assert.throws(() => create(inside), /보관함 안/)
  assert.throws(() => create(put('본문도.pdf'), { text: '같이' }), /하나만/)
  assert.throws(
    () => run('create_document', { requestId: 'no-body', kind: '기타', title: '빈 문서' }),
    /본문/,
  )
  assert.throws(() => run('create_document', { requestId: 'no-title', kind: '기타', text: '본문' }), /제목/)
  assert.equal(staged().length, 0)
})

test('수신함에서 바뀐 사본은 반영하지 않고 오래 남은 사본은 정리한다', (t) => {
  const { root, db, run, status, staged, put } = fixture(t)
  run('create_document', { requestId: 'tampered', kind: '기타', filePath: put('이력서.pdf') })
  const [name] = staged()
  fs.appendFileSync(path.join(root, 'inbox', 'files', name), 'changed')
  db.receive()
  assert.equal(status('tampered').status, 'blocked')
  assert.equal(db.get().docs.length, 0)
  assert.equal(staged().length, 0)
  const orphan = path.join(root, 'inbox', 'files', '00000000-0000-4000-8000-000000000000.pdf')
  fs.writeFileSync(orphan, pdf())
  db.receive()
  assert.ok(fs.existsSync(orphan))
  const old = new Date(Date.now() - 2 * 86400000)
  fs.utimesSync(orphan, old, old)
  db.receive()
  assert.ok(!fs.existsSync(orphan))
})

test('본문을 읽을 수 있는 PDF는 글도 함께 보관하고 도구 목록에 filePath가 보인다', (t) => {
  const { root, put } = fixture(t)
  const upload = files.stagePdf(root, put('글.pdf'), () => '소개\r\n프론트엔드')
  assert.equal(upload.text, '소개\n프론트엔드')
  assert.equal(upload.warning, undefined)
  assert.ok(files.checkStaged(root, upload))
  files.removeStaged(root, upload)
  assert.equal(files.checkStaged(root, upload), false)
  const listed = reply(root, { jsonrpc: '2.0', id: 1, method: 'tools/list' }).result.tools
  for (const name of ['moa_create_document', 'moa_update_document']) {
    const schema = listed.find((tool) => tool.name === name).inputSchema
    assert.equal(schema.properties.filePath.type, 'string')
    assert.ok(!schema.required.includes('text'))
  }
})
