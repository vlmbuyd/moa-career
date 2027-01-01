'use strict'
// PDFs that an MCP client names by path. The MCP process copies the file into the
// library inbox right away, so Moa can file it later even if the original moves.
// Moa's renderer still accepts only picker and drop paths (documents.cjs).
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { randomUUID, createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')

const maxSize = 64 * 1024 * 1024
const maxText = 250_000
const staging = 'inbox/files'
const stagedName = /^inbox\/files\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.pdf$/
const pdfKit = `ObjC.import('PDFKit');
function run(argv) {
  const pdf = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (!pdf || pdf.isLocked) return '';
  const pages = [];
  let size = 0;
  for (let i = 0; i < pdf.pageCount && size < ${maxText + 1}; i++) {
    const text = ObjC.unwrap(pdf.pageAtIndex(i).string) || '';
    pages.push(text); size += text.length;
  }
  return pages.join('\\n\\n').slice(0, ${maxText + 1});
}`

function pdfText(file) {
  if (process.platform !== 'darwin') return ''
  return execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', pdfKit, '--', file], {
    timeout: 20000,
    maxBuffer: 4 * 1024 * 1024,
    encoding: 'utf8',
  }).trimEnd()
}

function safeName(input) {
  const cleaned = String(input || '')
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
  return Array.from(cleaned).slice(0, 55).join('') || '문서'
}

// Only the path check, so a request can be rejected before anything is copied.
function sourcePath(input) {
  let file = typeof input === 'string' ? input.trim() : ''
  if (file === '~' || file.startsWith('~/')) file = path.join(os.homedir(), file.slice(1))
  if (!file || !path.isAbsolute(file))
    throw Error('filePath에는 Mac의 전체 경로를 넣어 주세요. 예: /Users/이름/Desktop/이력서.pdf')
  if (path.extname(file).toLowerCase() !== '.pdf') throw Error('PDF 파일만 가져올 수 있어요.')
  const title = safeName(path.basename(file, path.extname(file)))
  return { file: path.normalize(file), title, name: title + '.pdf' }
}

function openError(error) {
  if (error.code === 'ELOOP')
    return Error('바로가기(심볼릭 링크)는 가져올 수 없어요. 원본 파일의 경로를 넣어 주세요.')
  if (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    return Error('PDF 파일을 찾지 못했어요. 경로를 확인해 주세요.')
  if (error.code === 'EACCES' || error.code === 'EPERM')
    return Error('PDF 파일을 열 수 없어요. 이 폴더의 읽기 권한을 확인해 주세요.')
  return Error('PDF 파일을 열 수 없어요. 위치와 읽기 권한을 확인해 주세요.')
}

function removeStaged(root, upload) {
  if (upload?.staged && stagedName.test(upload.staged))
    fs.rmSync(path.join(root, upload.staged), { force: true })
}

// Copies one PDF from an absolute path into the inbox and returns what Moa needs to file it.
function stagePdf(root, input, extract = pdfText) {
  const { file, title, name } = sourcePath(input)
  let fd
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
  } catch (error) {
    throw openError(error)
  }
  const staged = staging + '/' + randomUUID() + '.pdf'
  const target = path.join(root, staged)
  let out
  try {
    const stat = fs.fstatSync(fd)
    if (!stat.isFile()) throw Error('폴더가 아닌 PDF 파일의 경로를 넣어 주세요.')
    if (!stat.size) throw Error('빈 파일이에요. PDF 파일을 다시 확인해 주세요.')
    if (stat.size > maxSize) throw Error('64MB 이하의 PDF 파일만 가져올 수 있어요.')
    try {
      const vault = fs.realpathSync(root)
      const real = fs.realpathSync(file)
      if (real === vault || real.startsWith(vault + path.sep))
        throw Error('모아 보관함 안의 파일은 가져올 수 없어요. 원래 위치의 PDF를 선택해 주세요.')
    } catch (error) {
      if (!error.code) throw error
    }
    const head = Buffer.alloc(5)
    fs.readSync(fd, head, 0, 5, 0)
    if (head.toString('latin1') !== '%PDF-')
      throw Error('PDF 형식의 파일이 아니에요. 파일을 다시 확인해 주세요.')
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 })
    out = fs.openSync(target, 'wx', 0o600)
    const digest = createHash('sha256')
    const chunk = Buffer.alloc(1024 * 1024)
    let size = 0
    for (let read; (read = fs.readSync(fd, chunk, 0, chunk.length, size)); size += read) {
      if (size + read > maxSize) throw Error('64MB 이하의 PDF 파일만 가져올 수 있어요.')
      digest.update(chunk.subarray(0, read))
      fs.writeSync(out, chunk, 0, read)
    }
    fs.fsyncSync(out)
    fs.closeSync(out)
    out = undefined
    let text = ''
    try {
      text = String(extract(target) || '')
        .replace(/\r\n?/g, '\n')
        .replace(/\u0000/g, '')
    } catch {}
    const warning = !text.trim()
      ? '원본 PDF는 보관하지만 본문 글을 읽지 못했어요. 스캔한 문서나 암호가 있는 파일인지 확인해 주세요.'
      : text.length > maxText
        ? '앞 25만 자를 본문으로 가져왔어요. 전체 내용은 원본 보기에서 볼 수 있어요.'
        : undefined
    return {
      staged,
      title,
      name,
      size,
      sha256: digest.digest('hex'),
      text: text.slice(0, maxText),
      warning,
    }
  } catch (error) {
    if (out !== undefined) fs.closeSync(out)
    fs.rmSync(target, { force: true })
    if (error.code) throw openError(error)
    throw error
  } finally {
    fs.closeSync(fd)
  }
}

// Moa checks the staged copy again before it moves the file into Documents.
function checkStaged(root, upload) {
  if (
    !upload ||
    typeof upload.staged !== 'string' ||
    !stagedName.test(upload.staged) ||
    typeof upload.name !== 'string' ||
    upload.name !== safeName(upload.name.slice(0, -4)) + '.pdf' ||
    typeof upload.text !== 'string' ||
    upload.text.length > maxText ||
    typeof upload.sha256 !== 'string'
  )
    return false
  const file = path.join(root, upload.staged)
  try {
    const stat = fs.lstatSync(file)
    if (!stat.isFile() || stat.size !== upload.size) return false
    const digest = createHash('sha256').update(fs.readFileSync(file)).digest('hex')
    return digest === upload.sha256 && file
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

// Staged copies left behind when an MCP process stopped before its request was written.
function cleanStaged(root, keep = new Set(), now = Date.now()) {
  const dir = path.join(root, staging)
  let names = []
  try {
    names = fs.readdirSync(dir)
  } catch {
    return
  }
  for (const name of names) {
    const staged = staging + '/' + name
    if (keep.has(staged)) continue
    try {
      if (now - fs.lstatSync(path.join(dir, name)).mtimeMs > 86400000)
        fs.rmSync(path.join(dir, name), { force: true })
    } catch {}
  }
}

// A version folder must look like the ones the app makes (see resolveVersion).
function versionFolder(seed) {
  const hex = createHash('sha256').update(seed).digest('hex')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '4' + hex.slice(13, 16),
    '8' + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-')
}

module.exports = {
  stagePdf,
  sourcePath,
  checkStaged,
  cleanStaged,
  removeStaged,
  versionFolder,
  maxSize,
  pdfText,
}
