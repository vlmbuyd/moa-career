'use strict'
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')
const { execFile, spawn } = require('node:child_process')
const run = require('node:util').promisify(execFile)

const repo = 'vlmbuyd/moa-career'
const bundleId = 'page.moa.career'
const publicKey =
  '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAHsRFUeVA2zfcMz3WFK+wuRTRfeKDFwoI1LMmF8+nMM0=\n-----END PUBLIC KEY-----\n'
const maxSize = 600 * 1024 * 1024

// Publish and install stable three-part versions only.
function versionParts(version) {
  if (typeof version !== 'string' || !/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(version)) {
    throw Error('정식 릴리스 버전을 확인할 수 없어요.')
  }
  return version.split('.').map(Number)
}
function newer(next, current) {
  const a = versionParts(next),
    b = versionParts(current)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}
function archiveName(version) {
  versionParts(version)
  return 'Moa-' + version + '-arm64.zip'
}
async function digest(file) {
  const hash = crypto.createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}
function verifyManifest(bytes, signature, tag, key = publicKey) {
  if (bytes.length > 4096 || signature.length !== 64 || !crypto.verify(null, bytes, key, signature)) {
    throw Error('업데이트 서명이 일치하지 않아 설치를 중단했어요.')
  }
  const data = JSON.parse(bytes)
  if (
    data.id !== bundleId ||
    data.platform !== 'darwin-arm64' ||
    data.asset !== archiveName(data.version) ||
    tag !== 'v' + data.version ||
    !Number.isSafeInteger(data.size) ||
    data.size < 1 ||
    data.size > maxSize ||
    !/^[a-f0-9]{64}$/.test(data.sha256)
  )
    throw Error('업데이트 대상이나 버전이 일치하지 않아요.')
  return data
}
async function verifyArchive(file, data) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.size !== data.size || (await digest(file)) !== data.sha256) {
    throw Error('받은 설치 파일이 서명된 원본과 달라서 설치를 중단했어요.')
  }
}
async function inspectBundle(bundle, version) {
  const plist = path.join(bundle, 'Contents', 'Info.plist')
  const read = async (key) =>
    (await run('/usr/libexec/PlistBuddy', ['-c', 'Print :' + key, plist])).stdout.trim()
  if (
    !fs.lstatSync(bundle).isDirectory() ||
    (await read('CFBundleIdentifier')) !== bundleId ||
    (await read('CFBundleShortVersionString')) !== version ||
    (await read('CFBundleExecutable')) !== 'Moa'
  ) {
    throw Error('받은 앱의 식별자 또는 버전을 확인해 주세요.')
  }
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle])
  const detail = (await run('/usr/bin/codesign', ['-dv', '--verbose=4', bundle])).stderr
  const hash = /^CDHash=([0-9a-f]+)$/m.exec(detail)?.[1]
  if (!hash) throw Error('앱 서명을 확인하지 못했어요.')
  return hash
}
// The change list of a release, as plain text for the update dialog.
function releaseNotes(body) {
  return String(body || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('[') && !line.startsWith('#') && !/^이번 버전에/.test(line))
    .map((line) => line.replace(/^[-*] /, '').slice(0, 300))
    .slice(0, 12)
}
async function publicRelease() {
  const response = await fetch('https://api.github.com/repos/' + repo + '/releases/latest', {
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw Error('GitHub에서 최신 버전을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.')
  const info = await response.json()
  return { ...info, tagName: info.tag_name, isDraft: info.draft, isPrerelease: info.prerelease }
}
async function downloadAsset(tag, name, stage, size, progress) {
  const url =
    'https://github.com/' +
    repo +
    '/releases/download/' +
    encodeURIComponent(tag) +
    '/' +
    encodeURIComponent(name)
  const response = await fetch(url, { signal: AbortSignal.timeout(240000) })
  if (!response.ok || !response.body) throw Error('업데이트 파일을 받지 못했어요.')
  const out = await fs.promises.open(path.join(stage, name), 'wx', 0o600)
  let total = 0
  try {
    for await (const chunk of response.body) {
      total += chunk.length
      if (total > size) throw Error('업데이트 파일이 예상보다 커요.')
      await out.writeFile(chunk)
      progress?.(Math.floor((total / size) * 100))
    }
    if (total !== size) throw Error('업데이트 파일을 끝까지 받지 못했어요.')
  } finally {
    await out.close()
  }
}

// Positional arguments keep paths with spaces or shell metacharacters intact.
// The current bundle is restored on a failed swap. Never touch the user's Library.
const installScript = [
  'set -eu',
  'pid=$1; target=$2; stage=$3; expected=$4; restart=$5; inode=$6',
  'n=0',
  'while /bin/kill -0 "$pid" 2>/dev/null; do n=$((n+1)); [ "$n" -le 300 ] || exit 1; /bin/sleep 0.2; done',
  '[ "$(/usr/bin/stat -f %i "$target")" = "$inode" ] || exit 1',
  '[ -d "$stage/Moa.app" ] && [ ! -e "$stage/Previous.app" ] || exit 1',
  '/usr/bin/codesign --verify --deep --strict "$stage/Moa.app" || exit 1',
  '/usr/bin/codesign -dv --verbose=4 "$stage/Moa.app" 2>&1 | /usr/bin/grep -Fxq "CDHash=$expected" || exit 1',
  '/bin/mv "$target" "$stage/Previous.app"',
  'if ! /bin/mv "$stage/Moa.app" "$target"; then /bin/mv "$stage/Previous.app" "$target"; exit 1; fi',
  'if [ "$restart" = 1 ]; then /usr/bin/open "$target"; fi',
  '/bin/rm -rf "$stage/Previous.app"',
  '/bin/rmdir "$stage" 2>/dev/null || true',
].join('\n')

// Downloads, verifies and unpacks a release next to the installed app.
async function prepareBundle({ tag, next, asset, size, progress, target }) {
  const parent = path.dirname(target)
  try {
    fs.accessSync(parent, fs.constants.W_OK)
  } catch {
    throw Error('Moa.app을 쓰기 가능한 응용 프로그램 폴더에 설치해 주세요.')
  }
  const stage = fs.mkdtempSync(path.join(parent, '.moa-update-'))
  const archive = path.join(stage, asset)
  try {
    const download = async (names) =>
      Promise.all(names.map((name) => downloadAsset(tag, name, stage, size(name))))
    await download(['moa-update.json', 'moa-update.sig'])
    const manifest = path.join(stage, 'moa-update.json'),
      signature = path.join(stage, 'moa-update.sig')
    const data = verifyManifest(fs.readFileSync(manifest), fs.readFileSync(signature), tag)
    if (data.size !== size(asset)) throw Error('릴리스의 파일 크기가 서명 정보와 달라요.')
    let shown = 0
    await downloadAsset(tag, asset, stage, size(asset), (percent) => {
      if (percent < shown + 2) return
      shown = percent
      progress(percent)
    })
    await verifyArchive(archive, data)
    await run('/usr/bin/ditto', ['-x', '-k', archive, stage], { timeout: 120000 })
    const hash = await inspectBundle(path.join(stage, 'Moa.app'), next)
    for (const file of [archive, manifest, signature]) fs.unlinkSync(file)
    return { stage, hash }
  } catch (error) {
    fs.rmSync(stage, { recursive: true, force: true })
    if (error.code) throw Error('설치 파일을 검증하지 못했어요. 저장 공간과 폴더 권한을 확인해 주세요.')
    throw error
  }
}

function createUpdater(app, onProgress = () => {}, overrides = {}) {
  let staged,
    inflight,
    restart = false,
    sequence = 0
  const version = app.getVersion()
  const target = overrides.target || path.resolve(process.execPath, '../../..')
  const release = overrides.release || publicRelease
  const prepare = overrides.prepare || prepareBundle
  const enabled =
    overrides.enabled ??
    (app.isPackaged &&
      process.platform === 'darwin' &&
      process.arch === 'arm64' &&
      path.basename(target) === 'Moa.app')
  const ready = () => ({
    status: 'ready',
    version: staged.version,
    notes: staged.notes,
    message:
      '새 버전 ' +
      staged.version +
      ' 설치 준비가 끝났어요. 지금 업데이트하거나 앱을 종료할 때 설치할 수 있어요.',
  })
  async function checkNow(ticket) {
    if (!enabled)
      return {
        status: 'disabled',
        version,
        message: '설치한 Apple Silicon용 Moa.app에서 업데이트를 확인할 수 있어요.',
      }
    if (!staged) return prepareLatest(ticket)
    // A newer release may have come out while this one waited. Keep the waiting one if that check fails.
    try {
      return await prepareLatest(ticket)
    } catch (error) {
      if (!staged) throw error
      return ready()
    }
  }
  async function prepareLatest(ticket) {
    const info = await release()
    const tag = info.tagName
    if (info.isDraft || info.isPrerelease || typeof tag !== 'string' || !tag.startsWith('v'))
      throw Error('정식 릴리스를 찾지 못했어요.')
    const next = tag.slice(1)
    if (staged && !newer(next, staged.version)) return ready()
    if (!newer(next, version))
      return { status: 'current', version, message: '최신 버전을 사용하고 있어요.' }
    const asset = archiveName(next)
    const size = (name) => info.assets?.find((a) => a.name === name)?.size
    if (
      !(
        size('moa-update.json') > 0 &&
        size('moa-update.json') <= 4096 &&
        size('moa-update.sig') === 64 &&
        size(asset) > 0 &&
        size(asset) <= maxSize
      )
    )
      throw Error('배포 파일이 완성되지 않았어요. 나중에 다시 확인해 주세요.')
    const progress = (percent) =>
      onProgress({
        status: 'downloading',
        version: next,
        percent,
        message: '새 버전 ' + next + '을 받고 있어요. ' + percent + '%',
      })
    progress(0)
    const { stage, hash } = await prepare({ tag, next, asset, size, progress, target })
    if (ticket !== sequence) {
      fs.rmSync(stage, { recursive: true, force: true })
      throw Error('업데이트 예약을 취소했어요.')
    }
    const previous = staged
    staged = {
      stage,
      hash,
      version: next,
      notes: releaseNotes(info.body),
      inode: String(fs.lstatSync(target, { bigint: true }).ino),
    }
    if (previous) fs.rmSync(previous.stage, { recursive: true, force: true })
    return ready()
  }
  app.once('quit', () => {
    if (!staged) return
    const helper = spawn(
      '/bin/sh',
      [
        '-c',
        installScript,
        'moa-update',
        String(process.pid),
        target,
        staged.stage,
        staged.hash,
        restart ? '1' : '0',
        staged.inode,
      ],
      { detached: true, stdio: 'ignore', cwd: '/' },
    )
    helper.unref()
  })
  return {
    check() {
      if (!inflight)
        inflight = checkNow(sequence).finally(() => {
          inflight = undefined
        })
      return inflight
    },
    restart() {
      if (!staged) throw Error('설치할 업데이트가 없어요.')
      restart = true
      app.quit()
    },
    cancel() {
      sequence++
      if (staged) fs.rmSync(staged.stage, { recursive: true, force: true })
      staged = undefined
      restart = false
    },
  }
}
module.exports = {
  createUpdater,
  newer,
  archiveName,
  publicKey,
  bundleId,
  digest,
  releaseNotes,
  verifyManifest,
  verifyArchive,
  inspectBundle,
  installScript,
}
