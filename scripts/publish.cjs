#!/usr/bin/env node
'use strict'
// Produces release assets locally. Uploading is an independent, explicit operation.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const {
  archiveName,
  bundleId,
  digest,
  verifyManifest,
  verifyArchive,
  inspectBundle,
  publicKey,
} = require('../electron/updates.cjs')
const { version } = require('../package.json')

// The release workflow passes the key in MOA_RELEASE_KEY. On the Mac it is read from the
// user's library. Either way it must be the key whose public half the installed apps trust.
function releaseKey() {
  let pem = process.env.MOA_RELEASE_KEY
  if (!pem) {
    const signingFile = path.join(
      os.homedir(),
      'Library',
      'Application Support',
      'Moa',
      'Signing',
      'release-ed25519.pem',
    )
    const keyInfo = fs.lstatSync(signingFile)
    if (!keyInfo.isFile() || keyInfo.mode & 0o077 || keyInfo.uid !== process.getuid())
      throw Error('배포 키의 소유자와 파일 권한을 확인해 주세요.')
    pem = fs.readFileSync(signingFile, 'utf8')
  }
  const privateKey = crypto.createPrivateKey(pem)
  const derived = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' })
  if (derived !== publicKey) throw Error('설치된 앱이 믿는 배포 키와 다른 키예요. 서명을 멈췄습니다.')
  return privateKey
}
async function publish() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64')
    throw Error('Apple Silicon Mac에서 실행해 주세요.')
  const release = path.resolve(__dirname, '..', 'release')
  const bundle = path.join(release, 'mac-arm64', 'Moa.app')
  const privateKey = releaseKey()
  await inspectBundle(bundle, version)
  const asset = archiveName(version)
  const work = fs.mkdtempSync(path.join(release, '.publish-'))
  try {
    const archive = path.join(work, asset)
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, archive])
    const info = {
      id: bundleId,
      platform: 'darwin-arm64',
      version,
      asset,
      size: fs.statSync(archive).size,
      sha256: await digest(archive),
    }
    const bytes = Buffer.from(JSON.stringify(info, null, 2) + '\n')
    const signature = crypto.sign(null, bytes, privateKey)
    const manifest = verifyManifest(bytes, signature, 'v' + version)
    await verifyArchive(archive, manifest)
    fs.writeFileSync(path.join(work, 'moa-update.json'), bytes)
    fs.writeFileSync(path.join(work, 'moa-update.sig'), signature)
    for (const name of [asset, 'moa-update.json', 'moa-update.sig'])
      fs.renameSync(path.join(work, name), path.join(release, name))
    console.log('배포 파일 서명과 검증을 마쳤습니다.\n' + JSON.stringify(info, null, 2))
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}
publish().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
