'use strict'
const {
  app,
  BrowserWindow,
  Menu,
  ipcMain,
  Notification,
  shell,
  dialog,
  clipboard,
  powerMonitor,
  nativeTheme,
  safeStorage,
} = require('electron')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { library, day, time, save, reminders } = require('./library.cjs')
const { directory, normal } = require('./companies.cjs')
const { scanDue, retryDue, daily } = require('./schedule.cjs')
const { dailyReport } = require('./scan-log.cjs')
const { stageSubmission, attachSubmission, pendingSubmissions } = require('./submissions.cjs')
let failedSubmissions = 0,
  importedHistory = null
const { daru } = require('./daru.cjs'),
  { documentAction } = require('./documents.cjs'),
  { coachAction } = require('./coach.cjs'),
  feeds = require('./feeds.cjs')
const readPosting = require('./posting-reader.cjs').createPostingReader(feeds.fetchPosting)
const smoke = process.argv.includes('--smoke')
const hidden = smoke || process.argv.includes('--hidden') || app.getLoginItemSettings().wasOpenedAtLogin
app.setPath(
  'userData',
  smoke ? fs.mkdtempSync(path.join(os.tmpdir(), 'moa-test-')) : path.join(app.getPath('appData'), 'Moa'),
)
const keys = require('./ai-keys.cjs').keyStore(app.getPath('userData'), safeStorage)
const root = path.join(app.getPath('userData'), 'Library'),
  alerts = path.join(root, 'alerts.json')
let win,
  db,
  updater,
  companies,
  research,
  browser,
  postingArchive,
  exiting = false,
  checking,
  lastSync = 0,
  syncing = false,
  lastUpdate = 0,
  announced = '',
  lastResearch = 0,
  researching = false,
  notified = {}
function show() {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
}
function send(message) {
  if (win && !win.isDestroyed()) win.webContents.send('moa:change', message)
}
function push(changes) {
  db.patch(changes)
  send({ changes })
}
function notify(title, body, message = { tab: 'today' }) {
  if (!db.get().settings.notify || !Notification.isSupported() || smoke) return
  const n = new Notification({ title, body })
  n.on('click', () => {
    show()
    send(message)
  })
  n.show()
}
function companyDirectory() {
  let directory = []
  try {
    directory = JSON.parse(fs.readFileSync(path.join(root, 'Companies/directory.json'), 'utf8'))
  } catch {}
  return Array.isArray(directory) ? directory : []
}
const scanner = require('./scan-runner.cjs').createScanner({
  getState: () => db.get(),
  render: (url) => require('./posting-capture.cjs').renderPage(url),
  getDirectory: companyDirectory,
  save: (scan) => {
    push({ scan })
    if (!smoke) {
      postingArchive.sync(scan.found)
      const { settings } = db.get()
      if (settings.auto && settings.researchAuto !== false) void warmResearch()
    }
  },
  broadcast: (scanStatus) => send({ scanStatus }),
  notifyNew: (count, first) => {
    const title = '새 맞춤 공고 ' + count + '건이 도착했어요'
    const body = first.company + ' / ' + first.role + (count > 1 ? ' 외 ' + (count - 1) + '건' : '')
    if (db.get().settings.notify) send({ info: title + ' · ' + body })
    // On a daily schedule the report below carries the same news.
    const { settings } = db.get()
    if (!(settings.auto && daily(settings) && settings.scanReport !== false))
      notify(title, body, { tab: 'discover' })
  },
})
function check() {
  lastUpdate = Date.now()
  if (!checking)
    checking = updater
      .check()
      .then((result) => {
        send({ update: result })
        if (result.status === 'ready' && result.version !== announced) {
          announced = result.version
          if (!win?.isFocused())
            notify('모아 새 버전 ' + result.version, '눌러서 바뀐 점을 보고 바로 업데이트하세요.', {
              openUpdate: true,
            })
        }
        return result
      })
      .catch((e) => {
        send({ update: { status: 'error', version: app.getVersion(), message: e.message } })
        throw e
      })
      .finally(() => {
        checking = undefined
      })
  return checking
}
async function syncDaru() {
  if (syncing) return
  syncing = true
  lastSync = Date.now()
  try {
    const status = await daru('status')
    send({
      daruStatus: status.available
        ? '다루가 15분마다 7일 이내 채용 마감을 가져와요.'
        : '다루를 설치하면 임박한 채용 마감을 연결할 수 있어요.',
    })
  } catch {
    send({ daruStatus: '다루 연결 상태를 확인하지 못했어요. 설정에서 다시 확인해 주세요.' })
  } finally {
    syncing = false
  }
}
async function warmResearch() {
  if (researching) return
  researching = true
  lastResearch = Date.now()
  try {
    const s = db.get(),
      seen = new Set()
    const { pending } = require('./decisions.cjs').reviewCandidates(s)
    for (const job of [...pending, ...s.jobs].filter(
      (j) => !j.archived && j.decision !== 'rejected' && !['합격', '불합격', '포기'].includes(j.stage),
    )) {
      if (!db.get().settings.auto || db.get().settings.researchAuto === false) break
      const key = 'org:' + normal(job.company)
      const roleKey = JSON.stringify([key, job.url])
      if (seen.has(roleKey)) continue
      seen.add(roleKey)
      try {
        const brand = await companies.lookup({
          company: job.company,
          url: job.url,
          manual: s.companies?.[key],
        })
        if (brand.website || brand.careers || job.url)
          await research.run({
            company: job.company,
            url: job.url,
            website: brand.website,
            careers: brand.careers,
          })
      } catch {
        /* Existing research remains available; source errors are shown in the company view. */
      }
    }
  } finally {
    researching = false
  }
}
let lastRetry = 0
function checkAfter(wait) {
  if (!smoke && db.get().settings.updates && Date.now() - lastUpdate > wait) check().catch(() => {})
}
function tick() {
  const now = new Date(),
    s = db.get(),
    today = day(now)
  if (!smoke) {
    postingArchive.sync([...s.jobs, ...(s.scan?.found || [])])
    postingArchive.syncApply(s.jobs)
  }
  if (s.settings.notify) {
    const due = reminders({ ...s, routines: [] }, now).filter((n) => !notified[n.id])
    if (due.length > 2)
      notify(
        '오늘 확인할 항목 ' + due.length + '개',
        due
          .map((n) => n.body)
          .join(', ')
          .slice(0, 120),
      )
    else for (const n of due) notify(n.title, n.body)
    if (due.length) {
      notified = Object.fromEntries(Object.entries(notified).filter(([key]) => key.startsWith(today)))
      for (const n of due) notified[n.id] = true
      save(alerts, notified)
    }
  }
  if (scanner.status().state !== 'running' && scanDue(s, Date.now(), scanner.lastFullAttempt())) {
    scanner.run().catch((e) => send({ error: e.message }))
  } else if (scanner.status().state !== 'running' && retryDue(s, Date.now(), lastRetry)) {
    lastRetry = Date.now()
    scanner.run({ retryFailed: true }).catch((e) => send({ error: e.message }))
  } else if (scanner.status().state !== 'running') {
    const report = dailyReport(s)
    if (report) {
      push({ scan: { ...s.scan, reportedAt: now.toISOString() } })
      notify(report.title, report.body, { tab: 'discover', filter: 'log' })
      if (s.settings.notify) send({ info: report.title + '. ' + report.body })
    }
  }
  if (s.settings.auto && s.settings.researchAuto !== false && Date.now() - lastResearch > 3600000)
    void warmResearch()
  if (s.settings.daru && Date.now() - lastSync > 600000) syncDaru()
  checkAfter(3600000)
}
function handle(channel, fn) {
  ipcMain.handle('moa:' + channel, (evt, action, payload = {}) => {
    if (evt.sender !== win.webContents || evt.senderFrame !== win.webContents.mainFrame)
      throw Error('허용하지 않은 요청이에요.')
    return fn(action, payload)
  })
}
function setupIPC() {
  handle('document-drop', (_, p) => require('./documents.cjs').importFiles(root, p.paths))
  handle('doc', (a, p) => documentAction(a, p, root, win))
  handle('coach', (action, payload) => coachAction(action, payload, db.get().settings, keys))
  handle('daru', daru)
  handle('call', async (action, p) => {
    switch (action) {
      case 'init':
        return {
          state: db.get(),
          scanStatus: scanner.status(),
          failedSubmissions,
          importedHistory,
          version: app.getVersion(),
          root,
          login: app.getLoginItemSettings().openAtLogin,
        }
      case 'decideJob': {
        const out = require('./decisions.cjs').decideJob(db.get(), p)
        if (Object.keys(out.changes).length) push(out.changes)
        if (out.changes.jobs && !smoke) {
          postingArchive.sync(out.changes.jobs)
          postingArchive.syncApply(out.changes.jobs)
        }
        return { id: out.job.id, decision: out.job.decision }
      }
      case 'patch': {
        const changes = {}
        for (const field of [
          'jobs',
          'companies',
          'docs',
          'events',
          'settings',
          'coach',
          'dismissed',
          'scan',
          'documentFolders',
          'profile',
          'preparations',
          'resumeChats',
        ])
          if (Object.hasOwn(p, field)) changes[field] = p[field]
        const old = db.get(),
          prefs = changes.settings
        db.patch(changes)
        if (changes.jobs && !smoke) {
          postingArchive.sync(changes.jobs)
          postingArchive.syncApply(changes.jobs)
        }
        if (prefs)
          nativeTheme.themeSource =
            prefs.theme === 'dark' ? 'dark' : prefs.theme === 'system' ? 'system' : 'light'
        if (prefs && !smoke) {
          if (!prefs.updates && old.settings.updates) updater.cancel()
          if (prefs.daru && !old.settings.daru) syncDaru()
        }
        return true
      }
      case 'login':
        if (!app.isPackaged || smoke) throw Error('설치한 앱에서 변경할 수 있어요.')
        app.setLoginItemSettings({ openAtLogin: !!p.enabled, openAsHidden: true })
        return app.getLoginItemSettings().openAtLogin
      case 'notify':
        notify('모아 알림', '모아에서 새 공고 알림을 받을 수 있어요.')
        return true
      case 'readPostingNotice': {
        const scan = db.get().scan
        if (scan?.unread?.includes(p.id))
          push({ scan: { ...scan, unread: scan.unread.filter((id) => id !== p.id) } })
        return true
      }
      case 'scanStatus':
        return scanner.status()
      case 'scan':
        return scanner.run({ retryFailed: p.retryFailed === true })
      case 'submitFiles': {
        const job = db.get().jobs.find((j) => j.id === p.jobId)
        if (!job) throw Error('지원 기록을 찾을 수 없어요.')
        const choice = await dialog.showOpenDialog(win, {
          title: job.company + '에 이미 제출한 파일 보관',
          buttonLabel: '제출본으로 잠그기',
          properties: ['openFile', 'multiSelections'],
          message: '선택한 파일을 이 Mac에 복사하고 제출본으로 잠급니다. 회사에 전송하지 않습니다.',
        })
        if (choice.canceled || !choice.filePaths.length) return null
        const receipt = await stageSubmission(root, job, choice.filePaths, db.get().docs)
        if (!receipt) return 0
        const count = await attachSubmission(root, receipt, db)
        send({ changes: { docs: db.get().docs } })
        return count
      }
      case 'company':
        return companies.lookup(p)
      case 'fetch':
        return feeds.fetchPosting(p.url)
      case 'postingArchive': {
        const job =
          db.get().jobs.find((j) => j.id === p.jobId) ||
          db.get().scan?.found?.find((j) => j.id === p.jobId) ||
          db.get().scan?.retired?.find((j) => j.id === p.jobId)
        if (!job) {
          if (!p.action) return { status: 'unsaved' }
          throw Error('목록이 변경됐어요. 공고를 다시 열어 주세요.')
        }
        if (p.action === 'save') return postingArchive.ensure(job, true)
        if (p.action === 'open') return postingArchive.open(job)
        if (p.action === 'saveApply') return postingArchive.ensureApply(job, undefined, true)
        if (p.action === 'openApply') return postingArchive.openApply(job)
        if (p.action === 'reveal') {
          shell.showItemInFolder(postingArchive.savedFile(job, p.kind))
          return true
        }
        return postingArchive.status(job)
      }
      case 'postingRead':
        return readPosting(p)
      case 'recordInterview': {
        const out = require('./interviews.cjs').recordInterview(root, db.get(), p)
        if (!out.duplicate) push(out.changes)
        return { id: out.id, duplicate: out.duplicate }
      }
      case 'previewInterview':
        return require('./interviews.cjs').parseInterview(p.text)
      case 'copyInterviewBundle':
        if (typeof p.text !== 'string' || p.text.length > 150000)
          throw Error('면접 자료 길이를 확인해 주세요.')
        clipboard.writeText(p.text)
        return true
      case 'companySnapshot':
        return research.snapshot(p)
      case 'companyResearch':
        return research.run(p)
      case 'open':
        return browser.open(p.url)
      case 'browserState':
        return browser.action('state')
      case 'browser':
        return browser.action(p.action, p)
      case 'folder':
        return shell.openPath(root)
      case 'backup': {
        const out = await dialog.showOpenDialog(win, {
          title: '백업을 저장할 폴더',
          properties: ['openDirectory', 'createDirectory'],
        })
        if (out.canceled) return false
        const target = fs.realpathSync(out.filePaths[0])
        if (target === root || target.startsWith(root + path.sep))
          throw Error('모아 보관함 밖의 폴더를 골라 주세요.')
        await fs.promises.cp(root, path.join(target, 'Moa-' + day() + '-' + Date.now()), {
          recursive: true,
          errorOnExist: true,
          force: false,
        })
        return true
      }
      case 'mcp': {
        const script = app.isPackaged
          ? path.join(process.resourcesPath, 'mcp.cjs')
          : path.join(__dirname, 'mcp.cjs')
        clipboard.writeText(
          JSON.stringify(
            {
              mcpServers: {
                moa: {
                  command: '/usr/bin/env',
                  args: ['ELECTRON_RUN_AS_NODE=1', process.execPath, script],
                },
              },
            },
            null,
            2,
          ),
        )
        return true
      }
      case 'update':
        return check()
      case 'restart':
        return updater.restart()
      default:
        throw Error('지원하지 않는 기능이에요.')
    }
  })
}
// When the user opens a posting's application form in Moa's browser, keep a blank copy of it too.
function keepApplyPage(url) {
  const { isApplyPage } = require('./apply-page.cjs')
  const job = db.get().jobs.find((j) => !j.archived && isApplyPage(j, url))
  if (job) void postingArchive.ensureApply(job, url).catch(console.error)
}
function buildWindow() {
  win = new BrowserWindow({
    show: false,
    width: 1350,
    height: 900,
    minWidth: 1060,
    minHeight: 710,
    title: '모아',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 19, y: 18 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#18191b' : '#f8f8f7',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  browser = require('./browser.cjs').createBrowser(win, (state) => {
    send({ browser: state })
    if (state.url && !state.archive && !smoke) keepApplyPage(state.url)
  })
  // Coming back to the app looks for a new version right away.
  win.on('focus', () => updater && checkAfter(600000))
  win.on('closed', () => browser?.destroy())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.session.setPermissionRequestHandler((wc, perm, respond) => respond(false))
  win.on('close', (e) => {
    if (!exiting && !smoke) {
      e.preventDefault()
      win.hide()
    }
  })
  win.once('ready-to-show', () => {
    if (!hidden) show()
  })
  win.webContents.on('render-process-gone', () => {
    if (!exiting && !smoke) win.reload()
  })
  return win.loadFile(path.join(__dirname, '../dist/index.html'))
}
async function launch() {
  db = library(root)
  const imported = require('./library-imports.cjs').consumeImports(root, db.get())
  if (imported.changed) db.patch({ jobs: imported.state.jobs })
  const importErrors = imported.commit()
  importedHistory = {
    imported: imported.imported,
    updated: imported.updated,
    corrected: imported.corrected,
    errors: [...imported.errors, ...importErrors],
  }
  postingArchive = require('./posting-archive.cjs').createArchive({
    root,
    capture: require('./posting-capture.cjs').capture,
    open: (file, archive) => browser.openArchive(file, archive),
  })
  if (!smoke) {
    postingArchive.sync([...db.get().jobs, ...(db.get().scan?.found || [])])
    postingArchive.syncApply(db.get().jobs)
  }
  nativeTheme.themeSource = ['dark', 'system'].includes(db.get().settings.theme)
    ? db.get().settings.theme
    : 'light'
  failedSubmissions = await pendingSubmissions(root, db).catch(() => 1)
  companies = directory(root)
  research = require('./company-research.cjs').createResearch(root, {
    getAISettings: () => db.get().settings,
  })
  if (app.isPackaged && !smoke && process.argv.includes('--enable-login')) {
    app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true })
    db.patch({ settings: { ...db.get().settings, login: app.getLoginItemSettings().openAtLogin } })
  }
  if (fs.existsSync(alerts))
    try {
      notified = JSON.parse(fs.readFileSync(alerts, 'utf8'))
    } catch {}
  updater = require('./updates.cjs').createUpdater(app, (progress) => send({ update: progress }))
  setupIPC()
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: '모아',
        submenu: [
          { role: 'about', label: '모아 정보' },
          {
            label: '업데이트 확인…',
            click: () => {
              show()
              send({ openUpdate: true })
            },
          },
          {
            label: '설정',
            accelerator: 'CmdOrCtrl+,',
            click: () => {
              show()
              send({ tab: 'settings' })
            },
          },
          { type: 'separator' },
          { role: 'hide', label: '모아 가리기' },
          { role: 'quit', label: '모아 종료' },
        ],
      },
      {
        label: '편집',
        submenu: [
          { role: 'undo', label: '실행 취소' },
          { role: 'redo', label: '다시 실행' },
          { type: 'separator' },
          { role: 'cut', label: '오려두기' },
          { role: 'copy', label: '복사' },
          { role: 'paste', label: '붙여넣기' },
          { role: 'selectAll', label: '모두 선택' },
        ],
      },
      {
        label: '보기',
        submenu: [
          { role: 'resetZoom', label: '실제 크기' },
          { role: 'zoomIn', label: '확대' },
          { role: 'zoomOut', label: '축소' },
          { role: 'togglefullscreen', label: '전체 화면' },
        ],
      },
      {
        label: '윈도우',
        submenu: [
          { role: 'minimize', label: '최소화' },
          { role: 'close', label: '윈도우 닫기' },
        ],
      },
    ]),
  )
  const initialChanges = db.receive()
  if (initialChanges.jobs && !smoke) {
    postingArchive.sync(initialChanges.jobs)
    postingArchive.syncApply(initialChanges.jobs)
  }
  const loaded = buildWindow()
  if (smoke)
    return loaded.then(async () => {
      await new Promise((r) => setTimeout(r, 700))
      const result = await win.webContents.executeJavaScript(
        "document.querySelector('main')?.innerText.slice(0,100)",
      )
      if (!result) throw Error('첫 화면을 표시하지 못했습니다.')
      console.log('Moa smoke OK', result)
      app.exit(0)
    })
  setInterval(() => {
    try {
      const changes = db.receive()
      if (changes.jobs && !smoke) {
        postingArchive.sync(changes.jobs)
        postingArchive.syncApply(changes.jobs)
      }
      if (Object.keys(changes).length)
        send({ changes, info: '외부 AI 요청을 처리했어요. 설정에서 처리 결과를 확인할 수 있습니다.' })
    } catch {
      send({ error: 'MCP에서 받은 요청을 저장하지 못했어요.' })
    }
  }, 4000)
  setInterval(tick, 30000)
  powerMonitor.on('resume', tick)
  setTimeout(tick, 5500)
  return loaded
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_, args) => {
    if (!args.includes('--hidden')) show()
  })
  app.on('before-quit', () => {
    exiting = true
    browser?.destroy()
  })
  app.on('activate', () => {
    if (!smoke && win && !win.webContents.isLoading()) show()
  })
  app
    .whenReady()
    .then(launch)
    .catch((e) => {
      console.error(e)
      if (!hidden)
        dialog.showErrorBox(
          '모아를 시작하지 못했어요',
          '보관함과 앱 설치 상태를 확인해 주세요.\n' + e.message,
        )
      app.exit(1)
    })
}
