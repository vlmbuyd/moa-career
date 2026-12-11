'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { setImmediate: nextTurn } = require('node:timers/promises')

const page = 'https://example.org/jobs/'
const detail = page + '1'
const bounds = { x: 400, y: 50, width: 900, height: 620 }

function browserModule(electron) {
  // Exercise the actual main-process module without starting Chromium or sharing the app's storage.
  const id = require.resolve('electron')
  const browser = require.resolve('../electron/browser.cjs')
  const previous = require.cache[id],
    loaded = require.cache[browser]
  try {
    require.cache[id] = { exports: electron }
    delete require.cache[browser]
    return require(browser)
  } finally {
    if (previous) require.cache[id] = previous
    else delete require.cache[id]
    if (loaded) require.cache[browser] = loaded
    else delete require.cache[browser]
  }
}

function fixture(t) {
  const loads = [],
    external = [],
    states = [],
    children = []
  const ses = Object.assign(new EventEmitter(), {
    setPermissionCheckHandler(fn) {
      this.check = fn
    },
    setPermissionRequestHandler(fn) {
      this.request = fn
    },
    setDevicePermissionHandler(fn) {
      this.device = fn
    },
    setDisplayMediaRequestHandler(fn) {
      this.capture = fn
    },
    resolveHost: async (host) => ({
      endpoints: [{ address: host === 'private.example.org' ? '10.1.2.3' : '93.184.216.34' }],
    }),
    webRequest: {
      onBeforeRequest(fn) {
        this.request = fn
      },
    },
  })
  class FakeView {
    constructor({ webPreferences }) {
      this.preferences = webPreferences
      let closed = false,
        committed = '',
        index = -1
      this.webContents = Object.assign(new EventEmitter(), {
        session: webPreferences.session,
        setWindowOpenHandler: (fn) => {
          this.popup = fn
        },
        getTitle: () => 'Jobs',
        getURL: () => committed,
        isLoadingMainFrame: () => false,
        navigationHistory: {
          canGoBack: () => index > 0,
          canGoForward: () => index + 1 < loads.length,
          goBack() {
            index--
          },
          goForward() {
            index++
          },
        },
        isDestroyed: () => closed,
        close() {
          closed = true
          this.emit('destroyed')
        },
        async loadURL(url) {
          index = loads.push(url) - 1
        },
        reload() {
          this.reloaded = true
        },
      })
      this.webContents.on('did-navigate', (_event, url) => {
        committed = url
      })
      this.webContents.on('did-navigate-in-page', (_event, url, main) => {
        if (main) committed = url
      })
    }
    setBounds(value) {
      this.bounds = value
    }
    setVisible(value) {
      this.visible = value
    }
  }
  const { createBrowser } = browserModule({
    WebContentsView: FakeView,
    session: {
      fromPartition(name) {
        assert.match(name, /^persist:.+/)
        return ses
      },
    },
    shell: { openExternal: async (url) => external.push(url) },
  })
  const owner = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    getContentSize: () => [1200, 720],
    webContents: { getZoomFactor: () => 1.25 },
    contentView: {
      addChildView(child) {
        children.push(child)
      },
      removeChildView(child) {
        assert.equal(children.pop(), child)
      },
    },
  })
  const manager = createBrowser(owner, (state) => states.push(state))
  t.after(() => manager.destroy())
  return { manager, ses, owner, children, loads, external, state: () => states.at(-1) }
}

test('the panel starts hidden and clips zoomed CSS bounds to the content area on resize', async (t) => {
  const { manager, children, owner } = fixture(t)
  assert.equal(manager.open(page).loading, true)
  const [child] = children
  assert.equal(child.visible, false)
  assert.equal(child.bounds.width, 0)
  await manager.action('bounds', bounds)
  assert.equal(child.visible, true)
  assert.deepEqual(child.bounds, { x: 500, y: 63, width: 700, height: 657 })
  owner.getContentSize = () => [900, 500]
  owner.emit('resize')
  assert.deepEqual(child.bounds, { x: 500, y: 63, width: 400, height: 437 })
  await manager.action('bounds', { x: -25, y: -50, width: 1500, height: 980 })
  assert.deepEqual(child.bounds, { x: 0, y: 36, width: 900, height: 464 })
  for (const width of [0, -10, NaN, Infinity]) {
    await manager.action('bounds', { ...bounds, width })
    assert.equal(child.visible, false)
    assert.equal(child.webContents.isDestroyed(), false)
  }
})

test('public pages use a separate sandboxed session with no app bridge, device or display access', (t) => {
  const { manager, children, ses } = fixture(t)
  manager.open(page)
  const [child] = children
  const prefs = child.preferences
  assert.equal(prefs.session, ses)
  assert.equal(prefs.preload, undefined)
  for (const name of ['sandbox', 'contextIsolation', 'webSecurity', 'disableDialogs'])
    assert.equal(prefs[name], true, name)
  for (const name of [
    'nodeIntegration',
    'devTools',
    'webviewTag',
    'nodeIntegrationInSubFrames',
    'nodeIntegrationInWorker',
    'allowRunningInsecureContent',
  ])
    assert.equal(prefs[name], false, name)
  assert.equal(ses.check(), false)
  assert.equal(ses.device(), false)
  let granted, capture
  ses.request(child.webContents, 'camera', (result) => {
    granted = result
  })
  ses.capture({}, (result) => {
    capture = result
  })
  assert.equal(granted, false)
  assert.equal(capture, null)
})

test('local and credential-bearing URLs are rejected at open, navigation, redirect and request time', async (t) => {
  const { manager, children, ses } = fixture(t)
  for (const url of [
    'file:///tmp/foo',
    'https://user:pass@example.org',
    'http://localhost:1234',
    'https://10.0.0.3',
    'https://site.home.arpa',
    'javascript:void(0)',
    'mailto:job@example.org',
    'https://example.local',
    'https://127.1/',
    'https://[::1]/',
  ]) {
    assert.throws(() => manager.open(url), /주소/)
  }
  assert.equal(children.length, 0)
  manager.open(page)
  let denied = 0
  const preventDefault = () => denied++
  const wc = children[0].webContents
  wc.emit('will-frame-navigate', { isMainFrame: true, url: 'file:///tmp/foo', preventDefault })
  wc.emit('will-redirect', { isMainFrame: true, url: 'http://localhost/login', preventDefault })
  assert.equal(denied, 2)
  for (const [url, blocked] of [
    [page, false],
    ['https://private.example.org/', true],
    ['file:///tmp/foo', true],
  ]) {
    const { cancel } = await new Promise((done) =>
      ses.webRequest.request({ resourceType: 'mainFrame', url }, done),
    )
    assert.equal(cancel, blocked)
  }
})

test('popups reuse the panel, navigation state follows the actual page, and only an explicit action launches the current URL externally', async (t) => {
  const { manager, children, state, loads, external } = fixture(t)
  manager.open(page)
  const [child] = children
  const wc = child.webContents
  wc.emit('did-navigate', {}, page)
  wc.emit('did-stop-loading')
  assert.equal(state().loading, false)
  assert.equal(state().title, 'Jobs')
  for (const request of [
    { url: 'mailto:jobs@example.org' },
    { url: detail, postBody: {} },
    { url: detail },
  ]) {
    assert.deepEqual(child.popup(request), { action: 'deny' })
  }
  await nextTurn()
  assert.deepEqual(loads, [page, detail])
  assert.equal(children.length, 1)
  wc.emit('did-navigate', {}, detail)
  assert.equal(state().canGoBack, true)
  await manager.action('back')
  wc.emit('did-navigate', {}, page)
  assert.equal(state().canGoForward, true)
  await manager.action('forward')
  wc.emit('did-redirect-navigation', { isMainFrame: true, url: detail })
  assert.equal(state().url, detail)
  wc.emit('did-navigate-in-page', {}, detail + '#apply', true)
  assert.equal(state().url, detail + '#apply')
  assert.deepEqual(external, [])
  await manager.action('external', { url: 'https://different.example.org/' })
  assert.deepEqual(external, [detail + '#apply'])
})

test('a failed main frame hides the native surface until retry, while aborted loads and subframe errors do not', async (t) => {
  const { manager, children, state, loads } = fixture(t)
  manager.open(page)
  await manager.action('bounds', bounds)
  const [child] = children
  const wc = child.webContents
  wc.emit('did-fail-load', {}, -3, '', page, true)
  wc.emit('did-fail-load', {}, -105, '', page, false)
  assert.equal(state().error, undefined)
  assert.equal(child.visible, true)
  wc.emit('did-fail-load', {}, -105, '', page, true)
  assert.ok(state().error)
  assert.equal(child.visible, false)
  await manager.action('reload')
  assert.deepEqual(loads, [page, page])
  assert.equal(child.visible, true)
  assert.equal(state().error, undefined)
  await manager.action('reload')
  assert.equal(wc.reloaded, true)
})

test('downloads are cancelled and show a notice only in the initiating panel until navigation', async (t) => {
  const { manager, children, ses, state, external } = fixture(t)
  manager.open(page)
  await manager.action('bounds', bounds)
  const [child] = children
  let blocked = 0
  const event = {
    preventDefault() {
      blocked++
    },
  }
  ses.emit('will-download', event, {}, {})
  assert.equal(state().notice, undefined)
  ses.emit('will-download', event, {}, child.webContents)
  assert.equal(blocked, 2)
  assert.match(state().notice, /기본 브라우저/)
  assert.equal(child.visible, true)
  child.webContents.emit('did-navigate-in-page', {}, page + '#details', true)
  assert.equal(state().notice, undefined)
  assert.deepEqual(external, [])
})

test('an interrupted attachment navigation restores the visible posting and never opens the download URL externally', async (t) => {
  const { manager, children, ses, state, external } = fixture(t)
  const attachment = 'https://downloads.example.org/form.zip'
  manager.open(page)
  const wc = children[0].webContents
  wc.emit('did-navigate', {}, page)
  for (const noticeFirst of [true, false]) {
    wc.emit('did-start-navigation', { isMainFrame: true, url: attachment })
    assert.equal(state().url, attachment)
    const download = () => ses.emit('will-download', { preventDefault() {} }, {}, wc)
    if (noticeFirst) download()
    wc.emit('did-fail-load', {}, -3, 'ERR_ABORTED', attachment, true)
    wc.emit('did-stop-loading')
    assert.equal(state().url, page)
    if (!noticeFirst) download()
    assert.equal(state().title, 'Jobs')
    assert.match(state().notice, /내려받/)
    assert.equal(state().error, undefined)
    assert.equal(state().loading, false)
    await manager.action('external')
  }
  assert.deepEqual(external, [page, page])
})

test('a failed page may still be opened in the default browser instead of the previously committed page', async (t) => {
  const { manager, children, external } = fixture(t)
  manager.open(page)
  const wc = children[0].webContents
  wc.emit('did-navigate', {}, page)
  manager.open(detail)
  wc.emit('did-fail-load', {}, -105, '', detail, true)
  wc.emit('did-stop-loading')
  await manager.action('external')
  assert.deepEqual(external, [detail])
})

test('POST and blank popups explain how to continue without launching or replaying the request', async (t) => {
  const { manager, children, state, external, loads } = fixture(t)
  manager.open(page)
  const [child] = children
  const wc = child.webContents
  wc.emit('did-navigate', {}, page)
  for (const request of [{ url: detail, postBody: {} }, { url: 'about:blank' }, { url: '' }]) {
    assert.deepEqual(child.popup(request), { action: 'deny' })
    await nextTurn()
    assert.match(state().notice, /기본 브라우저/)
    assert.equal(state().url, page)
    wc.emit('did-navigate-in-page', {}, page, true)
    assert.equal(state().notice, undefined)
  }
  assert.deepEqual(loads, [page])
  assert.deepEqual(external, [])
})

test('closing disposes web contents, drops queued popups, and reopening never duplicates session listeners', async (t) => {
  const { manager, owner, children, loads, ses, state } = fixture(t)
  manager.open(page)
  const [child] = children
  child.popup({ url: detail })
  await manager.action('close')
  assert.equal(child.webContents.isDestroyed(), true)
  assert.equal(children.length, 0)
  assert.equal(state().open, false)
  manager.open('http://example.org/login')
  await nextTurn()
  assert.deepEqual(loads, [page, 'http://example.org/login'])
  assert.equal(children[0].visible, false)
  assert.equal(ses.listenerCount('will-download'), 1)
  owner.emit('closed')
  manager.destroy()
  assert.equal(children.length, 0)
  assert.equal(owner.listenerCount('resize'), 0)
  assert.throws(() => manager.open(page))
})
