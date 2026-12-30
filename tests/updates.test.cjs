'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { EventEmitter } = require('node:events')
const { execFileSync } = require('node:child_process')
const {
  createUpdater,
  newer,
  archiveName,
  bundleId,
  digest,
  verifyManifest,
  verifyArchive,
  inspectBundle,
  publicKey,
  installScript,
  releaseNotes,
} = require('../electron/updates.cjs')

function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moa-update-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('정식 릴리스의 버전을 숫자로 비교하고 구버전은 받지 않는다', () => {
  assert.ok(newer('1.10.0', '1.9.10'))
  assert.ok(newer('2.0.0', '1.99.99'))
  assert.ok(newer('1.0.11', '1.0.9'))
  assert.ok(!newer('1.0.0', '1.0.0'))
  assert.ok(!newer('0.99.99', '1.0.0'))
  for (const value of [
    '1',
    'v1.2.3',
    '1.2.3-beta.1',
    '1.2.3+build',
    '01.2.3',
    '1.2.3/foo',
    '1.2.3\n',
    null,
  ]) {
    assert.throws(() => archiveName(value))
  }
})
test('릴리스 서명, 앱 식별자, 플랫폼, 버전, 파일 이름, 크기, 해시를 검증한다', async (t) => {
  const dir = temporary(t)
  const file = path.join(dir, 'archive.zip')
  fs.writeFileSync(file, 'sample')
  const info = {
    id: bundleId,
    platform: 'darwin-arm64',
    version: '2.0.0',
    asset: archiveName('2.0.0'),
    size: 6,
    sha256: await digest(file),
  }
  const { publicKey: key, privateKey } = crypto.generateKeyPairSync('ed25519')
  const bytes = Buffer.from(JSON.stringify(info))
  const signature = crypto.sign(null, bytes, privateKey)
  assert.equal(crypto.createPublicKey(publicKey).asymmetricKeyType, 'ed25519')
  assert.deepEqual(verifyManifest(bytes, signature, 'v2.0.0', key), info)
  assert.throws(() => verifyManifest(bytes, signature, 'v2.0.0'))
  assert.throws(() => verifyManifest(Buffer.concat([bytes, Buffer.from(' ')]), signature, 'v2.0.0', key))
  assert.throws(() => verifyManifest(bytes, signature, 'v2.0.1', key))
  for (const delta of [
    { id: 'other.app' },
    { platform: 'darwin-x64' },
    { asset: '../a.zip' },
    { size: 0 },
    { size: 1e10 },
    { sha256: 'abc' },
  ]) {
    const other = Buffer.from(JSON.stringify({ ...info, ...delta }))
    assert.throws(() => verifyManifest(other, crypto.sign(null, other, privateKey), 'v2.0.0', key))
  }
  await verifyArchive(file, info)
  const alias = path.join(dir, 'alias.zip')
  fs.symlinkSync(file, alias)
  await assert.rejects(verifyArchive(alias, info))
  fs.writeFileSync(file, 'sample.')
  await assert.rejects(verifyArchive(file, info))
  fs.writeFileSync(file, 'tamper')
  await assert.rejects(verifyArchive(file, info))
})
test('개발 모드에서는 다운로드와 재시작을 하지 않는다', async () => {
  const app = Object.assign(new EventEmitter(), {
    isPackaged: false,
    getVersion: () => '1.0.0',
    quit: () => assert.fail('실행 중인 앱 종료'),
  })
  const updater = createUpdater(app)
  const first = updater.check()
  assert.equal(updater.check(), first)
  assert.equal((await first).status, 'disabled')
  updater.cancel()
  assert.throws(() => updater.restart())
  app.emit('quit')
})
test('받는 동안 진행률을 알리고 기다리는 사이 더 새 버전이 나오면 바꿔 받는다', async (t) => {
  const dir = temporary(t)
  const target = path.join(dir, 'Moa.app')
  fs.mkdirSync(target)
  const app = Object.assign(new EventEmitter(), { getVersion: () => '1.0.0', isPackaged: true })
  let latest = '1.1.0'
  const prepared = []
  const seen = []
  const updater = createUpdater(app, (p) => seen.push(p.status + ' ' + p.version + ' ' + p.percent), {
    enabled: true,
    target,
    release: async () => {
      if (!latest) throw Error('오프라인')
      return {
        tagName: 'v' + latest,
        body: '[다운로드](https://example.org)\n\n이번 버전에 들어간 변경입니다.\n\n- Add a view',
        assets: [
          { name: 'moa-update.json', size: 10 },
          { name: 'moa-update.sig', size: 64 },
          { name: archiveName(latest), size: 100 },
        ],
      }
    },
    prepare: async ({ next, progress }) => {
      const stage = path.join(dir, next)
      fs.mkdirSync(stage)
      prepared.push(next)
      progress(50)
      return { stage, hash: 'abc' }
    },
  })
  const first = await updater.check()
  assert.equal(first.status, 'ready')
  assert.deepEqual(first.notes, ['Add a view'])
  assert.deepEqual(seen, ['downloading 1.1.0 0', 'downloading 1.1.0 50'])
  await updater.check()
  assert.deepEqual(prepared, ['1.1.0'])
  latest = ''
  assert.equal((await updater.check()).version, '1.1.0')
  latest = '1.2.0'
  assert.equal((await updater.check()).version, '1.2.0')
  assert.ok(!fs.existsSync(path.join(dir, '1.1.0')))
  updater.cancel()
  assert.ok(!fs.existsSync(path.join(dir, '1.2.0')))
  latest = '1.0.0'
  assert.equal((await updater.check()).status, 'current')
  assert.deepEqual(releaseNotes(undefined), [])
})
test(
  'macOS의 임시 테스트 앱을 압축하고 풀어 번들 서명을 검사한다',
  { skip: process.platform !== 'darwin' },
  async (t) => {
    const root = temporary(t)
    const bundle = path.join(root, 'Moa.app'),
      contents = path.join(bundle, 'Contents')
    fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true })
    fs.writeFileSync(
      path.join(contents, 'Info.plist'),
      '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>' +
        '<key>CFBundleIdentifier</key><string>page.moa.career</string><key>CFBundleShortVersionString</key><string>1.2.3</string>' +
        '<key>CFBundlePackageType</key><string>APPL</string><key>CFBundleExecutable</key><string>Moa</string></dict></plist>',
    )
    fs.copyFileSync('/usr/bin/true', path.join(contents, 'MacOS', 'Moa'))
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', bundle], { stdio: 'pipe' })
    const archive = path.join(root, 'test.zip'),
      unpack = path.join(root, 'out')
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, archive])
    execFileSync('/usr/bin/ditto', ['-x', '-k', archive, unpack])
    const extracted = path.join(unpack, 'Moa.app')
    const hash = await inspectBundle(extracted, '1.2.3')
    assert.match(hash, /^[0-9a-f]+$/)
    await assert.rejects(inspectBundle(extracted, '1.2.4'))
    // Validate the helper in an isolated temporary folder. No app runs or quits.
    const prior = path.join(root, 'Previous test.app')
    fs.mkdirSync(prior)
    const inode = String(fs.statSync(prior, { bigint: true }).ino)
    const swap = (expected) =>
      execFileSync(
        '/bin/sh',
        ['-c', installScript, 'test-update', '99999999', prior, unpack, expected, '0', inode],
        { stdio: 'pipe' },
      )
    assert.throws(() => swap('mismatched'))
    assert.ok(fs.existsSync(prior))
    swap(hash)
    assert.equal(await inspectBundle(prior, '1.2.3'), hash)
    assert.ok(!fs.existsSync(extracted))
    fs.appendFileSync(path.join(prior, 'Contents', 'Info.plist'), '\n')
    await assert.rejects(inspectBundle(prior, '1.2.3'))
  },
)
