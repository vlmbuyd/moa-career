const fs = require('node:fs'),
  path = require('node:path'),
  { randomUUID } = require('node:crypto')
const { normalizeDecisions, isCommitted } = require('./decisions.cjs')
const pad = (n) => String(n).padStart(2, '0')
const day = (d = new Date()) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
const time = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes())
const initial = () => ({
  daruOutboundV1: true,
  jobs: [],
  events: [],
  docs: [],
  coach: {},
  interviews: [],
  dismissed: [],
  routines: [],
  settings: {
    theme: 'light',
    themeVersion: 2,
    scanInterval: 60,
    watchCompanies: true,
    researchAuto: true,
    notify: true,
    login: false,
    auto: true,
    scanTime: '08:50',
    scanReport: true,
    updates: true,
    daru: false,
    goal: 'React와 TypeScript로 사용자 문제를 풀고, 제품 방향을 함께 결정하는 주니어 프론트엔드 개발자. 동료의 코드 리뷰, 멘토링과 출시 후 측정을 중시합니다.',
    include:
      '프론트엔드, 프론트엔드 개발, Frontend, Front-end, Front End, Product Engineer, Software Engineer, Problem Solver, AI Native, AI-Native, 프로덕트 엔지니어, 소프트웨어 엔지니어',
    exclude:
      '파견, SI 전문, Senior, 시니어, 리드 개발자, 팀장, Staff Engineer, Backend, Back-end, 백엔드, iOS, Android',
    prefer:
      'React, Next.js, TypeScript, 코드 리뷰, 코드리뷰, 멘토링, 스쿼드, 사일로, 사용자 피드백, A/B, 제품 개선, 지표, 자율',
    feeds:
      'greenhouse:daangn:당근\nlever:zoyi:채널톡\ngreenhouse:sendbird:센드버드\ngreenhouse:moloco:몰로코\ngreenhouse:coupang:쿠팡\nashby:speak:스픽',
  },
})
function save(file, data) {
  const temp = file + '.' + randomUUID() + '.tmp'
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), { mode: 0o600, flag: 'wx', flush: true })
  fs.renameSync(temp, file)
}
function library(root) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 })
  const file = path.join(root, 'state.json'),
    inbox = path.join(root, 'inbox'),
    backup = path.join(root, 'Backups')
  for (const dir of [backup, inbox]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  let state = initial()
  if (fs.existsSync(file)) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!Array.isArray(raw.jobs) || !Array.isArray(raw.docs) || !Array.isArray(raw.events))
      throw Error('보관함 형식을 확인해 주세요.')
    state = { ...state, ...raw, settings: { ...state.settings, ...raw.settings } }
    // Earlier versions persisted the dark default even if no choice was made.
    if (!raw.settings?.themeVersion && state.settings.theme === 'dark') state.settings.theme = 'light'
    if (!raw.daruOutboundV1) {
      save(path.join(backup, 'before-daru-outbound.json'), state)
      state = {
        ...state,
        daruOutboundV1: true,
        events: state.events.filter((e) => e.id !== 'daru-' + e.daruId || e.dirty || e.jobId),
      }
      save(file, state)
    }
    if (state.routines?.length) {
      const saved = path.join(backup, 'removed-routines.json')
      if (!fs.existsSync(saved)) save(saved, state.routines)
      state.routines = []
      save(file, state)
    }
    const decisions = normalizeDecisions(state)
    if (decisions.changed) {
      const saved = path.join(backup, 'before-recommendation-review.json')
      if (!fs.existsSync(saved)) save(saved, state)
      state = { ...state, jobs: decisions.jobs }
      save(file, state)
    }
    const copy = path.join(backup, day() + '.json')
    if (!fs.existsSync(copy)) save(copy, state)
    for (const name of fs
      .readdirSync(backup)
      .filter((n) => /^\d{4}-\d\d-\d\d\.json$/.test(n))
      .sort()
      .slice(0, -30))
      fs.unlinkSync(path.join(backup, name))
  } else save(file, state)
  function patch(changes) {
    const next = { ...state, ...changes }
    if (changes.jobs) next.jobs = normalizeDecisions(next).jobs
    save(file, next)
    state = next
    return state
  }
  function receive() {
    const files = fs
      .readdirSync(inbox)
      .filter((n) => n.endsWith('.json'))
      .map((n) => path.join(inbox, n))
      .map((f) => [f, fs.lstatSync(f)])
      .filter((x) => x[1].isFile())
      .sort((a, b) => a[1].mtimeMs - b[1].mtimeMs)
    const changed = new Set()
    for (const [f] of files) {
      let item
      try {
        item = JSON.parse(fs.readFileSync(f, 'utf8'))
      } catch {
        fs.renameSync(f, f + '.invalid')
        continue
      }
      if (item.type === 'edit') {
        const { makeEdit, editChanges, receiptFor } = require('./mcp.cjs')
        const files = item.upload && require('./mcp-files.cjs')
        let request
        try {
          request = makeEdit(item.action, item.args)
          if (request.hash !== item.hash) throw Error('접수한 요청과 내용이 다릅니다.')
          if (receiptFor(request, state)) {
            if (files) files.removeStaged(root, item.upload)
            fs.unlinkSync(f)
            continue
          }
        } catch (error) {
          if (error.code) throw error
          if (files) files.removeStaged(root, item.upload)
          fs.renameSync(f, f + '.invalid')
          continue
        }
        // A PDF sent by path waits in inbox/files until this request is applied.
        const staged = files && request.args.filePath ? files.checkStaged(root, item.upload) : false
        if (staged) request.upload = item.upload
        const at = new Date().toISOString()
        const receipt = {
          requestId: request.args.requestId,
          hash: request.hash,
          action: request.action,
          source: 'MCP' + (request.args.client ? ' · ' + request.args.client : ''),
          at,
        }
        let changes = {}
        try {
          const result = editChanges(state, request, at)
          if (result.file) {
            const target = path.join(root, result.file.path)
            fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 })
            if (result.file.from) fs.renameSync(staged, target)
            else fs.writeFileSync(target, result.file.text, { mode: 0o600, flush: true })
          }
          changes = result.changes
          receipt.status = 'applied'
          receipt.entityId = result.entityId
        } catch (error) {
          if (error.code) throw error
          receipt.status = 'blocked'
          receipt.message = error.message
        }
        changes.mcpChanges = [receipt, ...(state.mcpChanges || [])]
        patch(changes)
        if (files && receipt.status !== 'applied') files.removeStaged(root, item.upload)
        for (const key of Object.keys(changes)) changed.add(key)
      } else if (item.type === 'interview') {
        const { recordInterview } = require('./interviews.cjs')
        try {
          const result = recordInterview(root, state, item.data)
          if (!result.duplicate) {
            patch(result.changes)
            changed.add('interviews')
            changed.add('docs')
          }
        } catch (error) {
          if (error.code) throw error
          fs.renameSync(f, f + '.blocked')
          continue
        }
      } else if (item.type === 'event' && item.event?.id && item.event.title) {
        const old = state.events.find((e) => e.id === item.event.id)
        patch({
          events: [
            { ...old, ...item.event, daruId: old?.daruId, dirty: !!old?.daruId },
            ...state.events.filter((e) => e !== old),
          ],
        })
        changed.add('events')
      } else if (item.type === 'version' && item.text?.trim()) {
        const doc = state.docs.find((d) => d.id === item.docId)
        const job = state.jobs.find((j) => j.id === doc?.jobId)
        if (
          !job ||
          job.archived ||
          !['관심 기업', '관심 공고', '검토 전', '서류 작성', '작성 중'].includes(job.stage) ||
          doc.locked ||
          doc.submittedAt ||
          doc.trashedAt
        ) {
          fs.renameSync(f, f + '.blocked')
          continue
        }
        const id = path.basename(f, '.json'),
          createdAt = new Date().toISOString()
        if (!doc.versions.some((v) => v.id === id)) {
          const local = path.join('Documents', id, 'MCP.md')
          fs.mkdirSync(path.dirname(path.join(root, local)), { recursive: true, mode: 0o700 })
          fs.writeFileSync(path.join(root, local), item.text, { mode: 0o600 })
          patch({
            docs: state.docs.map((d) =>
              d !== doc
                ? d
                : {
                    ...d,
                    updatedAt: createdAt,
                    versions: [
                      ...d.versions,
                      { id, text: item.text, createdAt, label: 'MCP', file: local },
                    ],
                  },
            ),
          })
          changed.add('docs')
        }
      } else {
        fs.renameSync(f, f + '.invalid')
        continue
      }
      fs.unlinkSync(f)
    }
    require('./mcp-files.cjs').cleanStaged(root)
    return Object.fromEntries([...changed].map((k) => [k, state[k]]))
  }
  return { get: () => state, patch, receive }
}
function reminders(s, now = new Date()) {
  const today = day(now),
    clock = time(now),
    list = []
  const add = (id, at, title, body) => {
    if (clock >= at) list.push({ id: today + ':' + id, title, body })
  }
  for (const e of s.events)
    if (e.date === today && !e.done)
      add(e.id, e.time || '09:00', e.time ? '일정이 시작돼요' : '오늘 할 일', e.title)
  for (const j of s.settings.daru ? [] : s.jobs) {
    if (
      !j.deadline ||
      j.archived ||
      !isCommitted(j) ||
      !['서류 작성', '작성 중'].includes(j.stage) ||
      j.status === '마감'
    )
      continue
    const days = (Date.parse(j.deadline) - Date.parse(today)) / 86400000
    const when = j.deadline.replaceAll('-', '.') + (j.time ? ' ' + j.time : '')
    if ([3, 1, 0].includes(days)) {
      if (!days && j.time && clock >= j.time) continue
      add(j.id, '09:00', j.company + ' 지원 ' + (days ? days + '일 전' : '오늘 마감'), j.role + '  ' + when)
    }
    if (j.time) {
      const ms = new Date(j.deadline + 'T' + j.time) - now
      if (ms > 0 && ms <= 3600000)
        add(
          j.id + 'hour',
          '00:00',
          j.company + ' 지원 마감까지 ' + Math.ceil(ms / 60000) + '분',
          when + ' 마감',
        )
    }
  }
  return list
}
module.exports = { library, initial, day, time, save, reminders }
