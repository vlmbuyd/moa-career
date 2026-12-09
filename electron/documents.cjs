'use strict'
const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { execFile } = require('node:child_process')
const run = require('node:util').promisify(execFile)

const maxText = 250_000
const maxSize = 64 * 1024 * 1024
const plainText = new Set([
  'txt',
  'md',
  'markdown',
  'mdx',
  'js',
  'jsx',
  'tsx',
  'ts',
  'py',
  'swift',
  'java',
  'css',
  'csv',
  'json',
])
const richText = new Set(['doc', 'docx', 'odt', 'rtf', 'html', 'htm'])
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
const runOptions = { timeout: 20000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' }

async function extractText(file) {
  const ext = path.extname(file).slice(1).toLowerCase()
  let text = ''
  if (plainText.has(ext)) {
    const fd = await fs.open(file, 'r')
    try {
      const buf = Buffer.alloc((maxText + 1) * 4)
      const { bytesRead } = await fd.read(buf, 0, buf.length, 0)
      text = buf.toString('utf8', 0, bytesRead).replace(/^\uFEFF/, '')
    } finally {
      await fd.close()
    }
  } else if (ext === 'pdf' && process.platform === 'darwin') {
    // PDFKit reads only the selected local file. The path is a separate argument.
    text = (
      await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', pdfKit, '--', file], runOptions)
    ).stdout.trimEnd()
  } else if (richText.has(ext) && process.platform === 'darwin') {
    text = (
      await run(
        '/usr/bin/textutil',
        ['-convert', 'txt', '-noload', '-nostore', '-encoding', 'UTF-8', '-stdout', '--', file],
        runOptions,
      )
    ).stdout
  }
  return text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '')
}

function safeName(input) {
  const cleaned = String(input || '')
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
  return Array.from(cleaned).slice(0, 55).join('') || '문서'
}

function escapeHTML(input) {
  return input.replace(
    /[<>&"']/g,
    (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[char],
  )
}

function printHTML(title, text) {
  const lines = text.split(/\r?\n/)
  const markup = lines
    .map((line) => {
      const heading = line.match(/^(#{1,3})\s+(.+)$/)
      if (heading)
        return '<h' + heading[1].length + '>' + escapeHTML(heading[2]) + '</h' + heading[1].length + '>'
      const escaped = escapeHTML(line).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      if (/^\s*[-*] /.test(line)) return '<p class="bullet">' + escaped.replace(/^\s*[-*] /, '') + '</p>'
      return line.trim() ? '<p>' + escaped + '</p>' : '<div class="gap"></div>'
    })
    .join('')
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>${escapeHTML(title)}</title><style>
      @page {size:A4; margin:18mm 19mm}
      body{margin:0;color:#222b32;overflow-wrap:anywhere;font:10.5pt/1.72 -apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo',sans-serif}
      h1,h2,h3{line-height:1.4;break-after:avoid;letter-spacing:-.035em;margin:1.1em 0 .45em}
      h1{font-size:21pt} h2{font-size:14pt;border-bottom:1px solid #d9e0df;padding-bottom:5pt}
      h3{font-size:12pt} :first-child{margin-top:0} p{white-space:pre-wrap;margin:0 0 2pt;widows:2;orphans:2}
      p.bullet{padding-left:13pt;position:relative}p.bullet:before{content:"•";position:absolute;left:1pt}
      .gap{height:8pt}
    </style></head><body>${/^#\s/.test(text.trimStart()) ? '' : '<h1>' + escapeHTML(title) + '</h1>'}${markup}</body></html>`
}

async function renderPDF(BrowserWindow, title, text) {
  const preview = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    },
  })
  try {
    preview.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    await preview.loadURL(
      'data:text/html;charset=utf-8;base64,' + Buffer.from(printHTML(title, text)).toString('base64'),
    )
    return await preview.webContents.printToPDF({
      pageSize: 'A4',
      preferCSSPageSize: true,
      printBackground: true,
    })
  } finally {
    preview.destroy()
  }
}

async function writeVersion(root, name, write) {
  const dir = path.join(root, 'Documents', randomUUID())
  await fs.mkdir(dir, { mode: 0o700, recursive: true })
  const target = path.join(dir, name)
  try {
    await write(target)
    await fs.chmod(target, 0o600)
    return 'Documents/' + path.basename(dir) + '/' + name
  } catch (error) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

async function resolveVersion(root, file) {
  if (typeof file === 'string' && file.startsWith('Documents/')) file = file.slice(10)
  if (
    typeof file !== 'string' ||
    !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\/[^/\\\0]+$/i.test(file) ||
    ['.', '..'].includes(path.basename(file))
  ) {
    throw new Error('보관한 문서의 경로를 확인해 주세요.')
  }
  const base = await fs.realpath(path.join(root, 'Documents'))
  const absolute = await fs.realpath(path.join(base, file))
  if (!absolute.startsWith(base + path.sep) || !(await fs.stat(absolute)).isFile()) {
    throw new Error('문서함에서 파일을 찾을 수 없어요.')
  }
  return absolute
}

async function storeImport(root, input) {
  const stat = await fs.stat(input)
  if (!stat.isFile() || stat.size > maxSize) throw new Error('64MB 이하의 파일을 골라 주세요.')
  const ext = path.extname(input)
  const title = safeName(path.basename(input, ext))
  const suffix = /^\.[a-zA-Z\d]{1,12}$/.test(ext) ? ext : '.bin'
  const file = await writeVersion(root, title + suffix, (target) => fs.copyFile(input, target))
  const text = await extractText(await resolveVersion(root, file)).catch(() => '')
  const warning = !text.trim()
    ? '파일을 보관했어요. 글을 읽을 수 없어 원본은 Finder에서 확인해 주세요.'
    : text.length > maxText
      ? '앞 25만 자를 가져왔어요. 전체 내용은 보관한 원본에서 볼 수 있어요.'
      : undefined
  return { file, title, text: text.slice(0, maxText), warning }
}

async function documentAction(action, payload, root, owner) {
  const { BrowserWindow, dialog, shell } = require('electron')
  const show = (method, options) => (owner ? dialog[method](owner, options) : dialog[method](options))
  if (action === 'import') {
    const { canceled, filePaths } = await show('showOpenDialog', {
      title: '문서함에 파일 가져오기',
      buttonLabel: '가져오기',
      properties: ['openFile'],
      filters: [
        { name: '문서와 코드', extensions: ['pdf', ...plainText, ...richText] },
        { name: '모든 파일', extensions: ['*'] },
      ],
    })
    return canceled || !filePaths[0] ? null : storeImport(root, filePaths[0])
  }
  if (action === 'reveal') {
    shell.showItemInFolder(await resolveVersion(root, payload?.file))
    return true
  }
  const title = safeName(payload?.title)
  const text = payload?.text
  if (typeof text !== 'string' || text.length > maxText)
    throw new Error('본문은 25만 자까지 저장할 수 있어요.')
  if (action === 'snapshot') {
    const file = await writeVersion(root, title + '.md', (target) =>
      fs.writeFile(target, text, { mode: 0o600, flag: 'wx' }),
    )
    return { file }
  }
  if (action !== 'pdf' && action !== 'markdown') throw new Error('지원하지 않는 문서 작업이에요.')
  const pdf = action === 'pdf'
  const ext = pdf ? 'pdf' : 'md'
  const { canceled, filePath } = await show('showSaveDialog', {
    title: pdf ? 'A4 PDF 저장' : 'Markdown 저장',
    buttonLabel: '저장',
    defaultPath: title + '.' + ext,
    filters: [{ name: pdf ? 'PDF' : 'Markdown', extensions: [ext] }],
  })
  if (canceled || !filePath) return false
  // An export goes to a user-picked path, never back into immutable version files.
  const dir = await fs.realpath(path.dirname(filePath))
  const vault = await fs.realpath(root)
  if (dir === vault || dir.startsWith(vault + path.sep))
    throw new Error('문서함 밖에 저장할 폴더를 골라 주세요.')
  const data = pdf ? await renderPDF(BrowserWindow, title, text) : text
  const pending = path.join(dir, '.moa-export-' + randomUUID())
  try {
    await fs.writeFile(pending, data, { flag: 'wx', mode: 0o600 })
    await fs.rename(pending, filePath)
  } finally {
    await fs.unlink(pending).catch(() => {})
  }
  return true
}

module.exports = {
  documentAction,
  extractText,
  printHTML,
  renderPDF,
  storeImport,
  resolveVersion,
  writeVersion,
}
