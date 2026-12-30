'use strict'
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const readline = require('node:readline')

const locations = ['/Applications', path.join(os.homedir(), 'Applications')]
const defaultData = path.join(os.homedir(), 'Library', 'Application Support', 'daru-desktop')
const bundleId = 'local.daru.desktop'
// Daru was renamed plop. Look for plop first, then a Daru.app that may still be installed.
const names = ['plop', 'Daru']
function plistValue(xml, key) {
  return xml.match(new RegExp('<key>' + key + '</key>\\s*<string>([^<]*)</string>'))?.[1]
}
function installed(roots = locations) {
  for (const name of names)
    for (const dir of roots) {
      const contents = path.join(dir, name + '.app', 'Contents')
      let plist = ''
      try {
        plist = fs.readFileSync(path.join(contents, 'Info.plist'), 'utf8')
      } catch {}
      const id = plistValue(plist, 'CFBundleIdentifier')
      if (id && id !== bundleId) continue
      const binary = plistValue(plist, 'CFBundleExecutable') || name
      if (!binary || binary.includes('/')) continue
      const command = path.join(contents, 'MacOS', binary),
        asar = path.join(contents, 'Resources', 'app.asar')
      if (!fs.existsSync(command) || !fs.existsSync(asar)) continue
      return { command, args: [path.join(asar, 'electron', 'mcp.cjs')], legacy: name === 'Daru' }
    }
  return null
}

// Use Daru's supported stdio interface. Its own store handles locking and conflict checks.
// plop finds its own data folder the same way its app does, so it gets no folder unless a
// test names one. An older Daru.app keeps the folder Moa has always passed to it.
function mcpCall(tool, args, dataDir, roots) {
  const server = installed(roots)
  if (!server) throw new Error('응용 프로그램 폴더에서 plop.app을 찾을 수 없어요.')
  const folder = dataDir || (server.legacy ? defaultData : '')
  return new Promise((resolve, reject) => {
    const child = spawn(server.command, server.args, {
      env: {
        HOME: os.homedir(),
        PATH: '/usr/bin:/bin',
        ELECTRON_RUN_AS_NODE: '1',
        ...(folder && { DARU_DATA_DIR: folder }),
        LANG: 'ko_KR.UTF-8',
        TZ: 'Asia/Seoul',
      },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    })
    const lines = readline.createInterface({ input: child.stdout, crlfDelay: Infinity })
    let settled = false,
      initialized = false
    const timeout = setTimeout(
      () => finish(new Error('다루 응답이 늦어지고 있어요. 저장 여부를 다루에서 확인해 주세요.')),
      12000,
    )
    function finish(error, value) {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      lines.close()
      child.stdin.end()
      if (error) {
        child.kill()
        reject(error)
      } else resolve(value)
    }
    const unavailable = () =>
      finish(new Error('다루 MCP에 연결하지 못했어요. 다루를 업데이트한 뒤 다시 시도해 주세요.'))
    child.on('error', unavailable)
    child.stdin.on('error', unavailable)
    child.on('close', unavailable)
    function send(msg) {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
    }
    lines.on('line', (line) => {
      if (settled) return
      try {
        const msg = JSON.parse(line)
        if (msg.error) return unavailable()
        if (msg.id === 1 && !initialized && ['plop', 'daru'].includes(msg.result?.serverInfo?.name)) {
          initialized = true
          send({ method: 'notifications/initialized' })
          send({ id: 2, method: 'tools/call', params: { name: tool, arguments: args } })
        } else if (msg.id === 2 && initialized) {
          const content = msg.result?.content?.[0]?.text
          if (msg.result?.isError) {
            let message
            try {
              message = JSON.parse(content).message
            } catch {
              /* no structured error */
            }
            return finish(
              new Error(message || '다루가 요청을 처리하지 못했어요. 일정 내용을 확인해 주세요.'),
            )
          }
          finish(null, JSON.parse(content))
        }
      } catch {
        unavailable()
      }
    })
    send({
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'moa', version: '1.0.0' },
      },
    })
  })
}

function dateOK(s) {
  return (
    typeof s === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  )
}
function eventFrom(item, local) {
  if (
    !item ||
    typeof item.id !== 'string' ||
    !item.id ||
    !dateOK(item.date) ||
    typeof item.title !== 'string'
  ) {
    throw new Error('다루의 일정 정보가 불완전해요. 다루에서 다시 확인해 주세요.')
  }
  return {
    id: local?.id || 'daru-' + item.id,
    title: item.title,
    date: item.date,
    time: item.time || '',
    done: !!item.done,
    daruId: item.id,
    ...(local?.jobId ? { jobId: local.jobId } : {}),
  }
}

function makeDaru(call = mcpCall) {
  const awaiting = new Map()
  const busy = new Set()
  return async function daru(action, payload = {}) {
    if (action === 'status') return { available: !!installed() }
    if (action === 'list') return [] // Daru records never flow into Moa.
    if (!['save', 'complete'].includes(action)) throw new Error('지원하지 않는 다루 요청이에요.')
    const { event, confirm } = payload
    if (
      !event ||
      typeof event.id !== 'string' ||
      !event.id ||
      typeof event.done !== 'boolean' ||
      (event.daruId != null && typeof event.daruId !== 'string')
    )
      throw new Error('일정 정보를 확인해 주세요.')
    const key = event.daruId || event.id
    if (busy.has(key)) throw new Error('같은 일정을 다루에 저장하고 있어요.')
    let tool, args
    if (action === 'complete') {
      if (!event.daruId) throw new Error('먼저 다루에 일정을 보내 주세요.')
      tool = 'daru_complete'
      args = { id: event.daruId, done: event.done }
    } else {
      if (
        typeof event.title !== 'string' ||
        !event.title.trim() ||
        !dateOK(event.date) ||
        (event.time !== '' &&
          (typeof event.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(event.time)))
      ) {
        throw new Error('제목과 날짜, 시간을 확인해 주세요.')
      }
      const fields = { title: event.title.trim(), date: event.date, done: event.done }
      if (event.daruId) {
        tool = 'daru_update'
        args = { id: event.daruId, fields: { ...fields, time: event.time } }
      } else {
        tool = 'daru_add'
        args = {
          items: [
            {
              ...fields,
              category: '취업',
              kind: event.time ? 'event' : 'task',
              ...(event.time && { time: event.time }),
            },
          ],
        }
      }
      const request = JSON.stringify(args)
      const pending = awaiting.get(key)
      awaiting.delete(key)
      if (confirm === true) {
        if (!pending || pending.request !== request || pending.until < Date.now())
          throw new Error('일정이 바뀌었거나 확인 시간이 지났어요. 다시 보내 주세요.')
        args.confirm = true
      }
    }
    busy.add(key)
    try {
      const result = await call(tool, args)
      const item = result?.items?.[0]
      if (!result?.saved) {
        if (!item || action === 'complete' || confirm === true)
          throw new Error(result?.message || '다루에 저장하지 못했어요.')
        for (const [id, entry] of awaiting) if (entry.until < Date.now()) awaiting.delete(id)
        awaiting.set(key, { request: JSON.stringify(args), until: Date.now() + 5 * 60 * 1000 })
        const warnings = Array.isArray(item.warnings)
          ? item.warnings.filter((x) => typeof x === 'string')
          : []
        return {
          saved: false,
          message: [
            warnings.join('\n') || '다루에서 일정 확인을 요청했어요.',
            event.date + ' ' + (event.time || '') + ' ' + event.title,
            '기존 일정을 바꾸지 않고 저장할까요?',
          ].join('\n'),
        }
      }
      return { saved: true, message: result.message || '다루에 저장했어요.', event: eventFrom(item, event) }
    } finally {
      busy.delete(key)
    }
  }
}
module.exports = { daru: makeDaru(), makeDaru, mcpCall, installed }
