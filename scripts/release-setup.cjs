#!/usr/bin/env node
'use strict'
// Run once on the Mac that holds the release key. It stores the existing key as the
// MOA_RELEASE_KEY secret of the repository and starts the first automatic release.
// The key is never printed, logged or written anywhere else, and a new key is never made.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { publicKey } = require('../electron/updates.cjs')

const repo = 'vlmbuyd/moa-career'
const keyFile = path.join(
  os.homedir(),
  'Library',
  'Application Support',
  'Moa',
  'Signing',
  'release-ed25519.pem',
)

function stop(message) {
  console.error(message + '\n새 키는 만들지 않았고 아무것도 바꾸지 않았어요.')
  process.exit(1)
}
function gh(args, input) {
  const out = spawnSync('gh', args, {
    input,
    encoding: 'utf8',
    stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
  })
  if (out.error?.code === 'ENOENT')
    stop('GitHub CLI(gh)가 없어요. brew install gh 로 설치한 뒤 다시 실행해 주세요.')
  return out
}

if (process.platform !== 'darwin') stop('배포 키가 있는 Mac에서 실행해 주세요.')
let info
try {
  info = fs.lstatSync(keyFile)
} catch {
  stop('배포 키를 찾지 못했어요: ' + keyFile)
}
if (!info.isFile() || info.uid !== process.getuid())
  stop('배포 키 파일의 소유자를 확인해 주세요: ' + keyFile)
let pem
try {
  pem = fs.readFileSync(keyFile, 'utf8')
  const derived = crypto
    .createPublicKey(crypto.createPrivateKey(pem))
    .export({ type: 'spki', format: 'pem' })
  if (derived !== publicKey)
    stop('이 키는 설치된 모아가 믿는 키와 달라요. 다른 키를 등록하면 업데이트가 막혀서 멈췄어요.')
} catch (e) {
  if (e?.status) throw e
  stop('배포 키를 읽지 못했어요. 파일이 손상됐는지 확인해 주세요.')
}
if (gh(['auth', 'status', '--hostname', 'github.com']).status !== 0)
  stop('GitHub에 로그인되어 있지 않아요. gh auth login 을 먼저 실행해 주세요.')
const set = gh(['secret', 'set', 'MOA_RELEASE_KEY', '--repo', repo, '--app', 'actions'], pem)
pem = undefined
if (set.status !== 0)
  stop('GitHub secret을 저장하지 못했어요. 저장소 관리 권한이 있는 계정인지 확인해 주세요.')
console.log('배포 키를 GitHub에 등록했어요. 키 값은 화면과 파일 어디에도 남기지 않았습니다.')
const run = gh(['workflow', 'run', 'release.yml', '--repo', repo, '--ref', 'main'])
if (run.status !== 0) {
  console.log('첫 릴리스는 다음에 main에 변경을 올릴 때 자동으로 시작돼요.')
} else {
  console.log(
    '첫 자동 릴리스를 시작했어요. 진행 상황: https://github.com/' + repo + '/actions/workflows/release.yml',
  )
}
