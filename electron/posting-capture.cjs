'use strict'
const { BrowserWindow, session } = require('electron')
const fs = require('node:fs/promises'),
  path = require('node:path')
const { fileURLToPath } = require('node:url')
const { webURL, publicHost } = require('./browser.cjs')
let configured = false
function captureSession() {
  const s = session.fromPartition('moa-jd-capture')
  if (configured) return s
  configured = true
  s.setPermissionRequestHandler((_w, _p, reply) => reply(false))
  s.setPermissionCheckHandler(() => false)
  s.on('will-download', (e) => e.preventDefault())
  s.webRequest.onBeforeRequest(({ url, resourceType }, reply) => {
    if (/^(data|blob):/.test(url) && resourceType !== 'mainFrame') return reply({})
    const u = webURL(url)
    if (!u) return reply({ cancel: true })
    publicHost(s, u.hostname)
      .then((ok) => reply({ cancel: !ok }))
      .catch(() => reply({ cancel: true }))
  })
  return s
}
async function capture(url, folder) {
  if (!webURL(url)) throw Error('공개 채용 페이지 주소를 확인해 주세요.')
  const win = new BrowserWindow({
    show: false,
    focusable: false,
    width: 1280,
    height: 1000,
    webPreferences: {
      session: captureSession(),
      disableDialogs: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  let status = 200
  win.webContents.on('did-navigate', (_e, _url, code) => {
    status = code
  })
  let timer
  try {
    await Promise.race([
      (async () => {
        await win.loadURL(url)
        if (status >= 400) throw Error('원문 페이지가 내려갔거나 접근을 허용하지 않아요.')
        // Let client-rendered text and fonts settle without foregrounding a window.
        await new Promise((r) => setTimeout(r, 1400))
        let text = ''
        for (let attempt = 0; attempt < 7; attempt++) {
          text = await win.webContents.executeJavaScript('document.body?.innerText || ""')
          if (text.trim().length >= 160) break
          await new Promise((r) => setTimeout(r, 600))
        }
        if (
          text.trim().length < 160 ||
          (/checking your browser|verify you are human|access denied|접근이 거부|로그인이 필요/i.test(
            text,
          ) &&
            text.length < 1500)
        )
          throw Error('자동 보관을 허용하지 않는 페이지예요. 저장된 JD 텍스트를 유지했어요.')
        for (let n = 0; n < 3; n++) {
          await win.webContents.executeJavaScript('window.scrollBy(0,innerHeight)')
          await new Promise((r) => setTimeout(r, 250))
        }
        await win.webContents.executeJavaScript('window.scrollTo(0,0)')
        const rendered = await win.webContents.executeJavaScript('document.body?.innerText || ""')
        await fs
          .writeFile(
            path.join(folder, 'page.txt'),
            (rendered.trim().length >= text.trim().length ? rendered : text).slice(0, 500000),
            { mode: 0o600, flag: 'wx' },
          )
          .catch((e) => {
            if (e.code !== 'EEXIST') throw e
          })
        await win.webContents.savePage(path.join(folder, 'original.mhtml'), 'MHTML').catch(() => {})
        await win.webContents.savePage(path.join(folder, 'index.html'), 'HTMLComplete')
        const st = await fs.stat(path.join(folder, 'index.html'))
        if (st.size < 100) throw Error('페이지 사본이 비어 있어요.')
        await fs.chmod(path.join(folder, 'original.mhtml'), 0o600).catch(() => {})
        await win.webContents
          .printToPDF({ printBackground: true })
          .then((pdf) => fs.writeFile(path.join(folder, 'original.pdf'), pdf, { mode: 0o600 }))
          .catch(() => {})
      })(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(Error('원문 보관 시간이 초과됐어요. 다시 시도할 수 있어요.')),
          30000,
        )
      }),
    ])
  } finally {
    clearTimeout(timer)
    if (!win.isDestroyed()) win.destroy()
  }
}
function open(file, { show = true } = {}) {
  const s = session.fromPartition('moa-jd-offline-' + require('node:crypto').randomUUID())
  const root = path.dirname(file) + path.sep
  s.webRequest.onBeforeRequest(({ url }, reply) => {
    let allowed = /^(data|cid):/.test(url)
    try {
      if (url.startsWith('file:'))
        allowed = require('node:fs').realpathSync(fileURLToPath(url)).startsWith(root)
    } catch {}
    reply({ cancel: !allowed })
  })
  s.setPermissionRequestHandler((_w, _p, reply) => reply(false))
  const win = new BrowserWindow({
    show: false,
    width: 1100,
    height: 800,
    title: '저장한 채용 공고',
    webPreferences: {
      session: s,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  return win
    .loadFile(file)
    .then(() => {
      if (show) win.show()
      return true
    })
    .catch((e) => {
      win.destroy()
      throw e
    })
}
module.exports = { capture, open }
