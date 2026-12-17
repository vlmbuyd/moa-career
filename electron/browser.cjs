'use strict'

const { WebContentsView, session, shell } = require('electron')
const { isIPv6 } = require('node:net')
const { checkURL, isPublicV4 } = require('./feeds.cjs')

const partition = 'persist:moa-public-web'
const configured = new WeakSet()
const downloadNotices = new WeakMap()
const hidden = { x: 0, y: 0, width: 0, height: 0 }
const empty = {
  archive: undefined,
  open: false,
  url: '',
  title: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
}

function webURL(raw) {
  if (typeof raw !== 'string' || !/^https?:\/\//i.test(raw.trim())) return null
  try {
    const url = new URL(raw)
    // Apply the same public-host policy to HTTP links as to imported HTTPS postings.
    if (url.port) return null
    checkURL(url.href.replace(/^http:/, 'https:'))
    return url
  } catch {
    return null
  }
}

async function publicHost(ses, name) {
  try {
    const { endpoints } = await ses.resolveHost(name)
    return (
      endpoints.length > 0 &&
      endpoints.every(
        ({ address }) =>
          isPublicV4(address) || (isIPv6(address) && /^[23]/.test(address) && !/^2001:db8:/i.test(address)),
      )
    )
  } catch {
    return false
  }
}

function browserSession() {
  const ses = session.fromPartition(partition)
  if (configured.has(ses)) return ses
  ses.setPermissionCheckHandler(() => false)
  ses.setPermissionRequestHandler((_wc, _permission, reply) => reply(false))
  ses.setDevicePermissionHandler(() => false)
  ses.setDisplayMediaRequestHandler((_request, reply) => reply(null))
  ses.on('will-download', (event, _item, source) => {
    event.preventDefault()
    downloadNotices.get(source)?.()
  })
  // This handler belongs to the isolated partition, and never retains a window or its state.
  ses.webRequest.onBeforeRequest(({ url, resourceType }, reply) => {
    const frame = resourceType === 'mainFrame' || resourceType === 'subFrame'
    if (!frame && /^(?:data|blob):/i.test(url)) return reply({})
    if (resourceType === 'subFrame' && /^about:(?:blank|srcdoc)$/.test(url)) return reply({})
    const target = webURL(frame ? url : url.replace(/^ws(s?):/i, 'http$1:'))
    if (!target) return reply({ cancel: true })
    if (!frame) return reply({})
    publicHost(ses, target.hostname).then((ok) => reply({ cancel: !ok }))
  })
  configured.add(ses)
  return ses
}

function createBrowser(owner, onState) {
  let view,
    box,
    disposed = false,
    revision = 0,
    state = { ...empty }
  function current(wc) {
    return !disposed && view?.webContents === wc && !wc.isDestroyed() && !owner.isDestroyed()
  }
  // The renderer reports CSS pixels. Electron child views are positioned in window DIPs.
  function layout() {
    if (!view || owner.isDestroyed()) return
    const [width, height] = owner.getContentSize()
    const scale = owner.webContents.getZoomFactor()
    let bounds = hidden
    if (!state.error && box && [box.x, box.y, box.width, box.height].every(Number.isFinite)) {
      const x = Math.max(0, Math.ceil(box.x * scale))
      const y = Math.max(36, Math.ceil(box.y * scale))
      const right = Math.min(width, Math.floor((box.x + box.width) * scale))
      const bottom = Math.min(height, Math.floor((box.y + box.height) * scale))
      if (right > x && bottom > y) bounds = { x, y, width: right - x, height: bottom - y }
    }
    if (bounds === hidden) view.setVisible(false)
    view.setBounds(bounds)
    if (bounds !== hidden) view.setVisible(true)
  }
  function publish(next) {
    if (disposed || owner.isDestroyed()) return
    const wc = view?.webContents
    const history = wc && !wc.isDestroyed() ? wc.navigationHistory : null
    const value = {
      ...state,
      ...next,
      canGoBack: history?.canGoBack() || false,
      canGoForward: history?.canGoForward() || false,
    }
    if (Object.keys(value).every((k) => state[k] === value[k])) return
    const visibility = !!state.error !== !!value.error
    state = value
    if (visibility) layout()
    onState({ ...state })
  }
  function fail(wc) {
    if (current(wc))
      publish({
        loading: false,
        error: '인터넷 연결을 확인한 뒤 다시 시도하거나 기본 브라우저에서 열어 주세요.',
      })
  }
  // A download or cancelled navigation can leave the previous document on screen.
  // Keep the requested URL only for a failed load or when nothing has committed yet.
  function displayedPage(wc) {
    if (state.error) return {}
    const url = webURL(wc.getURL())
    return url ? { url: url.href, title: wc.getTitle().slice(0, 300) } : {}
  }
  function create() {
    const child = new WebContentsView({
      webPreferences: {
        session: browserSession(),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        nodeIntegrationInWorker: false,
        webviewTag: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        disableDialogs: true,
        devTools: false,
      },
    })
    const wc = child.webContents
    child.setVisible(false)
    child.setBounds(hidden)
    view = child
    owner.contentView.addChildView(child)
    downloadNotices.set(wc, () => {
      if (current(wc))
        publish({
          ...displayedPage(wc),
          loading: false,
          notice: '파일을 내려받으려면 기본 브라우저에서 열어 주세요.',
        })
    })
    wc.setWindowOpenHandler(({ url, postBody }) => {
      // A POST cannot be safely replayed as an ordinary GET.
      if (postBody || !url || /^about:blank(?:[?#]|$)/i.test(url)) {
        if (current(wc)) publish({ notice: '새 창이 필요한 작업은 기본 브라우저에서 진행해 주세요.' })
      } else if (webURL(url)) {
        const token = revision
        setImmediate(() => {
          if (current(wc) && revision === token) open(url)
        })
      }
      return { action: 'deny' }
    })
    function guard(event) {
      if (
        !webURL(event.url) &&
        (event.isMainFrame !== false || !/^about:(?:blank|srcdoc)$/.test(event.url))
      )
        event.preventDefault()
    }
    wc.on('will-frame-navigate', guard)
    wc.on('will-redirect', guard)
    wc.on('did-redirect-navigation', (event) => {
      if (current(wc) && event.isMainFrame && webURL(event.url)) publish({ url: event.url })
    })
    wc.on('will-attach-webview', (event) => event.preventDefault())
    wc.on('will-prevent-unload', (event) => event.preventDefault())
    wc.on('did-start-navigation', (event) => {
      if (!current(wc) || !event.isMainFrame || event.isSameDocument || !webURL(event.url)) return
      publish({ url: event.url, title: '', error: undefined, notice: undefined, loading: true })
    })
    wc.on('did-navigate', (_event, url) => {
      if (current(wc) && webURL(url)) publish({ url, title: wc.getTitle().slice(0, 300) })
    })
    wc.on('did-navigate-in-page', (_event, url, main) => {
      if (main && current(wc) && webURL(url)) publish({ url, notice: undefined })
    })
    wc.on('page-title-updated', (_event, title) => {
      if (current(wc)) publish({ title: title.slice(0, 300) })
    })
    wc.on('did-stop-loading', () => {
      if (current(wc) && !wc.isLoadingMainFrame()) publish({ ...displayedPage(wc), loading: false })
    })
    wc.on('did-fail-load', (_event, code, _description, url, main) => {
      if (main && code !== -3 && (!url || state.url === url)) fail(wc)
    })
    wc.on('render-process-gone', () => fail(wc))
    wc.once('destroyed', () => {
      if (view === child) close()
    })
    return wc
  }
  function openArchive(file, archive) {
    if (disposed || owner.isDestroyed()) throw Error('창을 다시 열어 주세요.')
    close()
    const fallback = () =>
      publish({
        loading: false,
        archive: { ...archive, html: false },
        notice: archive.text
          ? '페이지를 열 수 없어 보관한 본문을 표시합니다.'
          : '페이지 파일을 읽지 못했어요.',
      })
    archive = { ...archive, revision }
    publish({ open: true, title: archive.company, archive, loading: !!file })
    if (!file) return true
    try {
      const child = new WebContentsView({
        webPreferences: require('./posting-capture.cjs').offlinePreferences(file),
      })
      child.setVisible(false)
      view = child
      owner.contentView.addChildView(child)
      const wc = child.webContents
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      for (const event of ['will-frame-navigate', 'will-redirect', 'will-attach-webview'])
        wc.on(event, (e) => e.preventDefault())
      wc.on('render-process-gone', () => {
        if (current(wc)) fallback()
      })
      wc.loadFile(file)
        .then(() => {
          if (current(wc)) publish({ loading: false })
        })
        .catch(() => {
          if (current(wc)) fallback()
        })
    } catch {
      fallback()
    }
    return true
  }
  function open(raw) {
    const url = webURL(raw)
    if (!url) throw Error('공개된 웹사이트의 주소를 확인해 주세요.')
    if (disposed || owner.isDestroyed()) throw Error('브라우저를 사용할 수 없어요.')
    if (state.archive) close()
    const wc = view?.webContents || create()
    const token = ++revision
    publish({ open: true, url: url.href, title: '', error: undefined, notice: undefined, loading: true })
    wc.loadURL(url.href).catch((e) => {
      if (token === revision && e.errno !== -3 && e.code !== 'ERR_ABORTED') fail(wc)
    })
    return { ...state }
  }
  function close() {
    revision++
    const child = view
    view = undefined
    box = undefined
    if (child) {
      downloadNotices.delete(child.webContents)
      if (!owner.isDestroyed()) owner.contentView.removeChildView(child)
      if (!child.webContents.isDestroyed()) child.webContents.close({ waitForBeforeUnload: false })
    }
    publish({ ...empty, error: undefined, notice: undefined })
  }
  async function action(name, payload) {
    if (name === 'state') return { ...state }
    if (name === 'close') {
      close()
      return { ...state }
    }
    const wc = view?.webContents
    if (!wc || !current(wc)) return { ...state }
    if (state.archive && name !== 'bounds') {
      if (name === 'archiveZoom' && Number.isFinite(payload?.percent))
        wc.setZoomFactor(Math.max(0.3, Math.min(1.8, payload.percent / 100)))
      return { ...state }
    }
    const nav = wc.navigationHistory
    switch (name) {
      case 'bounds':
        box = payload
        layout()
        break
      case 'back':
        if (nav.canGoBack()) nav.goBack()
        break
      case 'forward':
        if (nav.canGoForward()) nav.goForward()
        break
      case 'reload':
        if (state.error) return open(state.url)
        wc.reload()
        break
      case 'external': {
        const target = () => webURL(displayedPage(wc).url || state.url)
        const url = target()
        if (!url || !(await publicHost(wc.session, url.hostname)))
          throw Error('공개된 웹사이트의 주소를 확인해 주세요.')
        if (current(wc) && url.href === target()?.href) await shell.openExternal(url.href)
        break
      }
      default:
        throw Error('지원하지 않는 브라우저 동작이에요.')
    }
    return { ...state }
  }
  function destroy() {
    if (disposed) return
    disposed = true
    owner.off('resize', layout)
    owner.off('closed', destroy)
    close()
    state = { ...empty }
  }
  owner.on('resize', layout)
  owner.once('closed', destroy)
  return { open, openArchive, action, destroy }
}
module.exports = { createBrowser, webURL, publicHost }
