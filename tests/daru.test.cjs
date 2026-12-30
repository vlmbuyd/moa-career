const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { makeDaru, mcpCall } = require('../electron/daru.cjs')
const { execute } = require('../electron/mcp.cjs')

function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-protocol-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
const event = {
  id: 'local',
  title: '모의 면접',
  date: '2034-04-02',
  time: '16:30',
  done: false,
  jobId: 'job',
}
const remote = { ...event, id: 'remote', kind: 'event', category: '취업' }
test('다루의 개인 할 일은 모아로 가져오지 않는다', async () => {
  const daru = makeDaru(() => {
    throw Error('must not call Daru')
  })
  assert.deepEqual(await daru('list', { from: event.date, to: event.date }), [])
})
test('같은 요청에서 경고를 받은 후에만 저장을 확정한다', async () => {
  const requests = []
  const daru = makeDaru(async (name, args) => {
    requests.push({ name, args })
    return { saved: !!args.confirm, items: [{ ...remote, warnings: ['시간이 겹쳐요.'] }] }
  })
  await assert.rejects(daru('save', { event, confirm: true }))
  assert.equal(requests.length, 0)
  assert.match((await daru('save', { event })).message, /겹쳐요/)
  await assert.rejects(daru('save', { event: { ...event, time: '10:00' }, confirm: true }))
  await daru('save', { event })
  const result = await daru('save', { event, confirm: true })
  assert.equal(result.event.daruId, remote.id)
  assert.equal(result.event.jobId, event.jobId)
  assert.equal(result.event.id, event.id)
  assert.deepEqual(requests[0].args.items[0], {
    title: event.title,
    date: event.date,
    time: event.time,
    done: false,
    category: '취업',
    kind: 'event',
  })
  assert.equal(requests[2].args.confirm, true)
  await assert.rejects(daru('save', { event, confirm: true }))
})
test(
  '다루 설치본과 독립된 임시 데이터로 등록, 충돌, 변경, 완료를 확인한다',
  {
    skip: !fs.existsSync('/Applications/Daru.app/Contents/MacOS/Daru'),
  },
  async (t) => {
    const root = temporary(t)
    const daru = makeDaru((name, args) => mcpCall(name, args, root))
    const { event: created } = await daru('save', { event })
    assert.ok(created.daruId)
    const second = { ...event, id: 'second', title: '지원서 검토' }
    assert.equal((await daru('save', { event: second })).saved, false)
    assert.deepEqual(await daru('list', { from: event.date, to: event.date }), [])
    assert.ok((await daru('save', { event: second, confirm: true })).saved)
    const changed = await daru('save', { event: { ...created, time: '' } })
    assert.equal(changed.event.time, '')
    assert.equal((await daru('complete', { event: { ...created, done: true } })).event.done, true)
    const rows = await daru('list', { from: event.date, to: event.date })
    assert.equal(rows.length, 0)
  },
)
function fixture(t) {
  const dir = temporary(t)
  const doc = {
    id: 'doc',
    title: '이력서',
    jobId: 'job',
    versions: [{ id: 'v1', file: '/private/path', text: '규모를 확인했다.' }],
  }
  const state = {
    jobs: [{ id: 'job', company: '테스트', role: '개발자', stage: '관심 기업', notes: '상세 설명' }],
    docs: [
      doc,
      { ...doc, id: 'locked', locked: true },
      { ...doc, id: 'master', jobId: '' },
      { ...doc, id: 'trash', trashedAt: '1' },
    ],
    events: [{ ...event, daruId: 'remote' }],
    coach: { private: true },
  }
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state))
  return { dir, state }
}
test('모아 MCP가 휴지통, 대화, 경로를 제외하고 요청한 문서만 읽는다', (t) => {
  const { dir } = fixture(t)
  const summary = execute(dir, 'moa_list')
  assert.equal(summary.docs.length, 3)
  assert.doesNotMatch(JSON.stringify(summary), /private|trash|규모|상세 설명/)
  const version = execute(dir, 'moa_read_document', { id: 'doc' })
  assert.equal(version.text, '규모를 확인했다.')
  assert.doesNotMatch(JSON.stringify(version), /private/)
  assert.throws(() => execute(dir, 'moa_read_document', { id: 'trash' }))
  for (const docId of ['locked', 'master', 'trash'])
    assert.throws(() => execute(dir, 'moa_add_version', { docId, text: '새 버전' }))
})
test('모아 MCP 요청은 상태 파일을 바꾸지 않고 앱 수신함에만 기록한다', (t) => {
  const { dir, state } = fixture(t)
  for (const input of [
    { date: '2031-02-30', title: '오류' },
    { id: 'unknown', done: true },
    { title: '날짜 누락' },
    { id: event.id, daruId: '임의 ID' },
  ]) {
    assert.throws(() => execute(dir, 'moa_upsert_event', input))
  }
  const request = execute(dir, 'moa_upsert_event', { id: event.id, done: true })
  assert.equal(request.queued, true)
  const added = execute(dir, 'moa_upsert_event', { title: '새 일정', date: event.date })
  assert.ok(added.id)
  const version = execute(dir, 'moa_add_version', { docId: 'doc', text: '새 버전' })
  const read = (id) => JSON.parse(fs.readFileSync(path.join(dir, 'inbox', id + '.json')))
  assert.deepEqual(read(request.requestId), {
    type: 'event',
    event: { ...event, done: true, daruId: 'remote', dirty: true },
  })
  assert.deepEqual(read(version.requestId), { type: 'version', docId: 'doc', text: '새 버전' })
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'state.json'))), state)
})
test('stdio의 초기화, 알림, 잘못된 JSON, 도구 호출에 순서대로 응답한다', (t) => {
  const { dir } = fixture(t)
  const input = [
    '{',
    ...['initialize', 'notifications/initialized', 'tools/list', 'tools/call'].map((method, id) =>
      JSON.stringify({
        jsonrpc: '2.0',
        id: id === 1 ? undefined : id,
        method,
        params: { name: 'moa_list_events', arguments: {} },
      }),
    ),
  ].join('\n')
  const result = spawnSync(process.execPath, [require.resolve('../electron/mcp.cjs')], {
    input,
    env: { ...process.env, MOA_LIBRARY: dir },
    encoding: 'utf8',
  })
  assert.equal(result.status, 0)
  const lines = result.stdout
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
  assert.equal(lines.length, 4)
  assert.equal(lines[0].error.code, -32700)
  assert.equal(lines[1].result.serverInfo.name, 'moa')
  assert.equal(new Set(lines[2].result.tools.map((t) => t.name)).size, lines[2].result.tools.length)
  assert.ok(lines[2].result.tools.some((tool) => tool.name === 'moa_record_interview'))
  assert.deepEqual(JSON.parse(lines[3].result.content[0].text), [event])
})
test('모아에서 MCP 요청을 처리하고 같은 버전의 중복 저장과 제출 후 수정을 막는다', (t) => {
  const { dir } = fixture(t)
  const store = require('../electron/library.cjs').library(dir)
  const request = execute(dir, 'moa_add_version', { docId: 'doc', text: '최신 본문' })
  execute(dir, 'moa_upsert_event', { id: event.id, time: '12:00' })
  const changed = store.receive()
  assert.equal(changed.docs[0].versions.at(-1).id, request.requestId)
  assert.equal(changed.docs[0].versions.at(-1).text, '최신 본문')
  assert.equal(changed.events[0].time, '12:00')
  assert.ok(changed.events[0].dirty)
  assert.deepEqual(store.receive(), {})
  const blocked = execute(dir, 'moa_add_version', { docId: 'doc', text: '제출 후' })
  store.patch({ jobs: [{ ...store.get().jobs[0], stage: '지원 완료' }] })
  assert.deepEqual(store.receive(), {})
  assert.ok(fs.existsSync(path.join(dir, 'inbox', blocked.requestId + '.json.blocked')))
  assert.throws(() => execute(dir, 'moa_add_version', { docId: 'doc', text: '다시 요청' }))
})

test('외부 AI는 명시적으로 요청한 지원 기준을 읽는다', (t) => {
  const { dir } = fixture(t)
  const store = require('../electron/library.cjs').library(dir)
  store.patch({
    profile: {
      strengths: '제품 개발',
      preferences: '코드 리뷰',
      avoid: '파견',
      lessons: '근거를 먼저 설명',
    },
  })
  const profile = execute(dir, 'moa_read_profile', {})
  assert.equal(profile.profile.preferences, '코드 리뷰')
  assert.ok(!Object.hasOwn(profile, 'docs'))
  assert.ok(!Object.hasOwn(profile, 'events'))
})

// A stand-in app bundle whose MCP server answers like plop or Daru.
function bundle(root, name, { id = 'local.daru.desktop', binary = name, server = 'plop' } = {}) {
  const contents = path.join(root, name + '.app', 'Contents')
  fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true })
  fs.mkdirSync(path.join(contents, 'Resources', 'app.asar', 'electron'), { recursive: true })
  fs.writeFileSync(
    path.join(contents, 'Info.plist'),
    '<plist><dict><key>CFBundleIdentifier</key><string>' +
      id +
      '</string><key>CFBundleExecutable</key><string>' +
      binary +
      '</string></dict></plist>',
  )
  const command = path.join(contents, 'MacOS', binary)
  fs.writeFileSync(command, '#!/bin/sh\nexec ' + JSON.stringify(process.execPath) + ' "$@"\n', {
    mode: 0o755,
  })
  fs.writeFileSync(
    path.join(contents, 'Resources', 'app.asar', 'electron', 'mcp.cjs'),
    `const rl = require('node:readline').createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const msg = JSON.parse(line)
  const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\\n')
  if (msg.method === 'initialize') reply({ serverInfo: { name: ${JSON.stringify(server)} } })
  if (msg.method === 'tools/call') {
    const item = { id: 'remote', title: msg.params.arguments.items[0].title, date: msg.params.arguments.items[0].date }
    reply({ content: [{ type: 'text', text: JSON.stringify({ saved: true, items: [item], folder: process.env.DARU_DATA_DIR || '' }) }] })
  }
})
`,
  )
  return command
}
test('이름이 바뀐 plop 앱을 먼저 찾고 남아 있는 Daru.app은 그다음에 쓴다', (t) => {
  const { installed } = require('../electron/daru.cjs')
  const apps = temporary(t)
  assert.equal(installed([apps]), null)
  const daru = bundle(apps, 'Daru', { server: 'daru' })
  assert.equal(installed([apps]).command, daru)
  assert.equal(installed([apps]).legacy, true)
  const plop = bundle(apps, 'plop')
  assert.equal(installed([apps]).command, plop)
  assert.equal(installed([apps]).legacy, false)
  const other = temporary(t)
  bundle(other, 'plop', { id: 'com.example.other' })
  assert.equal(installed([other]), null)
  const renamed = temporary(t)
  assert.match(installed([renamed, apps]).command, /plop\.app/)
  bundle(renamed, 'plop', { binary: 'Plop Helper' })
  assert.match(installed([renamed]).command, /Plop Helper$/)
})
test('plop에는 데이터 폴더를 강제하지 않고 일정을 저장한다', async (t) => {
  const apps = temporary(t)
  bundle(apps, 'plop')
  const saved = await mcpCall('daru_add', { items: [{ title: '면접', date: '2034-04-02' }] }, undefined, [
    apps,
  ])
  assert.equal(saved.saved, true)
  assert.equal(saved.folder, '')
  const legacy = temporary(t)
  bundle(legacy, 'Daru', { server: 'daru' })
  const old = await mcpCall('daru_add', { items: [{ title: '면접', date: '2034-04-02' }] }, undefined, [
    legacy,
  ])
  assert.match(old.folder, /daru-desktop$/)
  await assert.rejects(async () => mcpCall('daru_add', {}, undefined, [temporary(t)]), /plop\.app/)
})
