#!/usr/bin/env node
'use strict'
// Works out the next version from the commits since the last release, writes it to
// package.json and the lock file, and adds a release notes entry. Prints the version.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()

const last = git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*.[0-9]*.[0-9]*')
const subjects = git('log', '--format=%s', last + '..HEAD')
  .split('\n')
  .map((s) => s.trim())
  .filter((s) => s && !/^Release Moa \d/.test(s))
if (!subjects.length) {
  console.log('')
  process.exit(0)
}
const [major, minor, patch] = last.slice(1).split('.').map(Number)
const wanted = process.env.BUMP || (subjects.some((s) => /^Add\b/.test(s)) ? 'minor' : 'patch')
const version =
  wanted === 'major'
    ? major + 1 + '.0.0'
    : wanted === 'minor'
      ? major + '.' + (minor + 1) + '.0'
      : major + '.' + minor + '.' + (patch + 1)

for (const file of ['package.json', 'package-lock.json']) {
  const target = path.join(root, file)
  const data = JSON.parse(fs.readFileSync(target, 'utf8'))
  data.version = version
  if (data.packages?.['']) data.packages[''].version = version
  fs.writeFileSync(target, JSON.stringify(data, null, 2) + '\n')
}
const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
const entry = [
  '## Moa ' + version + ' (' + day + ')',
  '',
  '[Apple Silicon Mac용 다운로드](https://github.com/vlmbuyd/moa-career/releases/download/v' +
    version +
    '/Moa-' +
    version +
    '-arm64.zip)',
  '',
  '이번 버전에 들어간 변경입니다.',
  '',
  ...subjects.map((s) => '- ' + s),
  '',
].join('\n')
const notes = path.join(root, 'RELEASE-NOTES.md')
fs.writeFileSync(notes, entry + '\n' + fs.readFileSync(notes, 'utf8'))
fs.writeFileSync(path.join(root, '.release-notes.md'), entry.split('\n').slice(2).join('\n'))
console.log(version)
