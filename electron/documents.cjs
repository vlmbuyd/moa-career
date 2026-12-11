'use strict'
const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID, createHash } = require('node:crypto')
const { createReadStream } = require('node:fs')
const MarkdownIt = require('markdown-it')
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
const imageFormats = new Set(['jpg', 'jpeg', 'png', 'webp'])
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
      const data = buf.subarray(0, bytesRead)
      const encoding =
        data[0] === 0xff && data[1] === 0xfe
          ? 'utf-16le'
          : data[0] === 0xfe && data[1] === 0xff
            ? 'utf-16be'
            : 'utf-8'
      text = new TextDecoder(encoding).decode(data)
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

// Same Markdown rules as the in-app preview. No remote image loads or raw HTML.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true })
md.validateLink = (value) => {
  try {
    const u = new URL(value)
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
  } catch {
    return false
  }
}
md.renderer.rules.image = (tokens, i) => escapeHTML(tokens[i].content || '이미지')
function printHTML(title, text) {
  const markup = md
    .render(text)
    .replace(
      /<li>(<p>)?\[([ xX])\]\s/g,
      (_, p, check) => '<li class="check-item">' + (p || '') + (check === ' ' ? '☐ ' : '☑ '),
    )
  // Both "# Title" and an underlined Setext title render an h1. Code samples do not.
  const heading = markup.trimStart().startsWith('<h1>') ? '' : '<h1>' + escapeHTML(title) + '</h1>'
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>${escapeHTML(title)}</title><style>
      @page {size:A4; margin:18mm 19mm}
      body{margin:0;color:#222b32;overflow-wrap:anywhere;font:10.5pt/1.72 -apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo',sans-serif}
      h1,h2,h3{line-height:1.4;break-after:avoid;letter-spacing:-.035em;margin:1.1em 0 .45em}
      h1{font-size:21pt} h2{font-size:14pt;border-bottom:1px solid #d9e0df;padding-bottom:5pt}
      h3{font-size:12pt} :first-child{margin-top:0} p{margin:0 0 5pt;widows:2;orphans:2}
      ul,ol{padding-left:16pt;margin:4pt 0 8pt} li{margin:2pt 0} li.check-item{list-style:none;margin-left:-12pt}
      hr{border:0;border-top:1px solid #d9e0df;margin:12pt 0} a{color:#12675b;text-underline-offset:2px}
      pre,blockquote,code{background:#f3f5f6;border-radius:3pt} code{font-size:.9em;padding:1pt 2pt}
      pre,blockquote{margin:8pt 0;padding:7pt 10pt}pre{white-space:pre-wrap;word-break:break-word}
      blockquote{border-left:2pt solid #5e7d79}table{border-collapse:collapse;font-size:9.5pt}
      th,td{border:1px solid #d9e0df;text-align:left;padding:4pt 6pt}th{background:#f3f5f6}tr{break-inside:avoid}
    </style></head><body>${heading}${markup}</body></html>`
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
  const absolute = await resolveVersion(root, file)
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(absolute)) digest.update(chunk)
  const text = await extractText(absolute).catch(() => '')
  const warning =
    !text.trim() && !imageFormats.has(ext.slice(1).toLowerCase())
      ? '원본 파일을 보관했지만 본문을 읽지 못했어요. 스캔한 문서나 암호가 있는 파일인지 확인해 주세요.'
      : text.length > maxText
        ? '앞 25만 자를 가져왔어요. 전체 내용은 보관한 원본에서 볼 수 있어요.'
        : undefined
  return { file, title, text: text.slice(0, maxText), warning, sha256: digest.digest('hex') }
}

// Accept only a picker result or paths extracted by preload from native File objects.
// Generic renderer IPC never accepts caller-provided local paths.
async function importFiles(root, paths) {
  if (!Array.isArray(paths) || !paths.length || paths.length > 20)
    throw Error('한 번에 파일을 1개에서 20개까지 선택해 주세요.')
  const files = [],
    errors = []
  for (const file of new Set(paths)) {
    try {
      if (typeof file !== 'string' || !path.isAbsolute(file))
        throw Error('Finder에서 파일을 선택해 주세요.')
      files.push(await storeImport(root, file))
    } catch (error) {
      const name = typeof file === 'string' && file ? path.basename(file) : '선택한 파일'
      const reason = error.code ? '파일을 열 수 없어요. 위치와 읽기 권한을 확인해 주세요.' : error.message
      errors.push(name + ' — ' + reason)
    }
  }
  return { files, errors }
}

// Render only the visible page. The untrusted original never enters the web view.
const thumbnail = `ObjC.import('PDFKit'); ObjC.import('AppKit');
function run(argv) {
  const pdf = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (!pdf || pdf.isLocked) return '';
  const pages=Number(pdf.pageCount), n=Number(argv[1]);
  if(!pages || n>pages) return '';
  const page=pdf.pageAtIndex(n-1);
  const image=page.thumbnailOfSizeForBox($.NSMakeSize(1500,2122),1);
  const rep=$.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation);
  const data=rep.representationUsingTypeProperties(4,$.NSDictionary.dictionary);
  return JSON.stringify({pages:pages, page:n, image:'data:image/png;base64,'+ObjC.unwrap(data.base64EncodedStringWithOptions(0))});
}`
async function previewPage(root, file, page = 1) {
  const absolute = await resolveVersion(root, file)
  if (!Number.isInteger(page) || page < 1 || page > 100000) throw Error('페이지 번호를 확인해 주세요.')
  if (process.platform !== 'darwin' || path.extname(absolute).toLowerCase() !== '.pdf')
    throw Error('Mac에서 PDF 파일을 선택해 주세요.')
  try {
    const { stdout } = await run(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', thumbnail, '--', absolute, String(page)],
      { ...runOptions, maxBuffer: 24 * 1024 * 1024 },
    )
    return JSON.parse(stdout)
  } catch {
    throw Error(
      'PDF를 표시할 수 없어요. 암호가 걸려 있거나 페이지를 읽을 수 없으면 Finder에서 원본을 확인해 주세요.',
    )
  }
}

async function documentAction(action, payload, root, owner) {
  const { BrowserWindow, dialog, shell } = require('electron')
  const show = (method, options) => (owner ? dialog[method](owner, options) : dialog[method](options))
  if (action === 'import' || action === 'import-many') {
    const many = action === 'import-many'
    const { canceled, filePaths } = await show('showOpenDialog', {
      title: '문서함에 파일 가져오기',
      buttonLabel: '가져오기',
      message: many
        ? '파일을 20개까지 선택할 수 있어요. 원본은 기존 폴더에 두고 문서함에 복사합니다.'
        : '선택한 파일을 새 버전으로 가져옵니다.',
      properties: many ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [
        { name: '문서와 코드', extensions: ['pdf', ...plainText, ...richText, ...imageFormats] },
        { name: '모든 파일', extensions: ['*'] },
      ],
    })
    return canceled || !filePaths[0]
      ? null
      : many
        ? importFiles(root, filePaths)
        : storeImport(root, filePaths[0])
  }
  if (action === 'preview-page') return previewPage(root, payload.file, payload.page)
  if (action === 'preview-image') {
    const file = await resolveVersion(root, payload.file)
    if (!imageFormats.has(path.extname(file).slice(1).toLowerCase()))
      throw Error('이미지 파일을 골라 주세요.')
    const image = require('electron').nativeImage.createFromPath(file)
    if (image.isEmpty()) throw Error('이미지를 표시할 수 없어요.')
    const { width, height } = image.getSize()
    const ratio = Math.min(1, 1800 / Math.max(width, height))
    return {
      pages: 1,
      page: 1,
      image: image.resize({ width: Math.max(1, Math.round(width * ratio)) }).toDataURL(),
    }
  }
  if (action === 'reveal') {
    shell.showItemInFolder(await resolveVersion(root, payload?.file))
    return true
  }
  const original = action === 'original' ? await resolveVersion(root, payload?.file) : null
  const title = safeName(payload?.title)
  const text = original ? '' : payload?.text
  if (typeof text !== 'string' || text.length > maxText)
    throw new Error('본문은 25만 자까지 저장할 수 있어요.')
  if (action === 'snapshot') {
    const file = await writeVersion(root, title + '.md', (target) =>
      fs.writeFile(target, text, { mode: 0o600, flag: 'wx' }),
    )
    return { file }
  }
  if (action !== 'pdf' && action !== 'markdown' && !original)
    throw new Error('지원하지 않는 문서 작업이에요.')
  const pdf = action === 'pdf'
  const ext = original ? path.extname(original).slice(1) || 'bin' : pdf ? 'pdf' : 'md'
  const { canceled, filePath } = await show('showSaveDialog', {
    title: original ? '원본 파일 복사' : pdf ? 'A4 PDF 저장' : 'Markdown 저장',
    buttonLabel: '저장',
    defaultPath: original ? path.basename(original) : title + '.' + ext,
    filters: [{ name: original ? '원본 파일' : pdf ? 'PDF' : 'Markdown', extensions: [ext] }],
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
    if (original) {
      await fs.copyFile(original, pending, fs.constants.COPYFILE_EXCL)
      await fs.chmod(pending, 0o600)
    } else await fs.writeFile(pending, data, { flag: 'wx', mode: 0o600 })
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
  importFiles,
  previewPage,
  resolveVersion,
  writeVersion,
}
