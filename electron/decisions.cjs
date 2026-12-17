'use strict'

// Existing writing, application and outcome records are evidence of an earlier decision.
const committedStages = new Set([
  '서류 작성',
  '작성 중',
  '지원 완료',
  '서류 검토',
  '전형 진행',
  '과제',
  '면접',
  '합격',
  '불합격',
  '서류 탈락',
  '면접 탈락',
  '과제 탈락',
  '포기',
])
const reviewStages = new Set(['관심 기업', '관심 공고', '검토 전', ''])

function decisionOf(job) {
  if (committedStages.has(job?.stage) || job?.decision === 'accepted') return 'accepted'
  return job?.decision === 'rejected' ? 'rejected' : 'pending'
}
const isCommitted = (job) => decisionOf(job) === 'accepted'

function normalizeDecisions(state) {
  let changed = false
  const jobs = state.jobs.map((job) => {
    if (!reviewStages.has(job.stage)) return job
    const decision = decisionOf(job)
    const stage = decision === 'accepted' ? '서류 작성' : '검토 전'
    if (job.stage === stage && job.decision === decision) return job
    changed = true
    return { ...job, stage, decision }
  })
  return { jobs: changed ? jobs : state.jobs, changed }
}

function reviewCandidates(state) {
  const pending = [],
    rejected = [],
    archived = []
  const ids = new Set(),
    urls = new Set()
  const remember = (job) => {
    ids.add(job.id)
    if (job.url) urls.add(candidateKey(job))
  }
  const known = (job) => ids.has(job.id) || (!!job.url && urls.has(candidateKey(job)))
  // A recorded decision takes precedence over another import of the same posting.
  for (const job of state.jobs) if (isCommitted(job)) remember(job)
  const saved = state.jobs
    .filter((job) => !isCommitted(job))
    .sort(
      (a, b) =>
        Number(!!a.archived) - Number(!!b.archived) ||
        Number(decisionOf(b) === 'rejected') - Number(decisionOf(a) === 'rejected'),
    )
  for (const job of saved) {
    if (known(job)) continue
    remember(job)
    if (job.archived) archived.push(job)
    else if (decisionOf(job) === 'rejected') rejected.push(job)
    else pending.push(job)
  }
  const hiddenUrls = new Set((state.dismissed || []).map(postingKey))
  for (const job of state.scan?.found || []) {
    if (known(job) || (job.url && hiddenUrls.has(postingKey(job.url)))) continue
    remember(job)
    pending.push(job)
  }
  return { pending, rejected, archived }
}

// This command is shared by the renderer and the MCP inbox. Resolve all fields against the latest saved state.
function decideJob(state, { id, decision }, at = new Date().toISOString()) {
  if (typeof id !== 'string' || !['pending', 'accepted', 'rejected'].includes(decision))
    throw Error('공고와 지원 여부를 선택해 주세요.')
  const source = state.jobs.find((j) => j.id === id) || state.scan?.found?.find((j) => j.id === id)
  if (!source) throw Error('수집한 목록이 바뀌었어요. 공고를 다시 선택해 주세요.')
  const same = (job) =>
    job.id === id || (!!job.url && !!source.url && candidateKey(job) === candidateKey(source))
  const saved = state.jobs.find((j) => j.id === id) || state.jobs.find(same)
  const base = saved || source
  if (saved && isCommitted(saved)) {
    if (decision === 'accepted') return { changes: {}, job: saved, decision }
    throw Error('지원 중인 공고는 지원 관리에서 전형을 변경해 주세요.')
  }
  if (saved && !saved.archived && decisionOf(saved) === decision && saved.decision === decision)
    return { changes: {}, job: saved, decision }
  const stage = decision === 'accepted' ? '서류 작성' : '검토 전'
  const job = { ...base, stage, decision, decisionAt: at, archived: false }
  if (decision === 'accepted') {
    const history = [...(base.history || [])]
    if (saved && history[0]?.stage !== base.stage)
      history.unshift({ stage: base.stage, at, beforeChange: true })
    job.history = [{ stage, at }, ...history]
  }
  const jobs = saved ? state.jobs.map((j) => (j.id === saved.id ? job : j)) : [job, ...state.jobs]
  const changes = { jobs }
  if (state.scan?.found?.some(same))
    changes.scan = {
      ...state.scan,
      ...(state.scan.unread ? { unread: state.scan.unread.filter((key) => key !== id) } : {}),
      found: state.scan.found.filter((j) => !same(j)),
    }
  return { changes, job, decision }
}

// A company may use its homepage or one board URL for several different openings.
function candidateKey(job) {
  const key = postingKey(job.url)
  try {
    const url = new URL(job.url)
    const index =
      /^(?:\/(?:ko|en))?(?:\/(?:careers?|jobs?|recruit(?:ment)?|join|openings?|positions?)){0,2}\/?$/i.test(
        url.pathname,
      )
    if (
      index &&
      !url.hash &&
      ![...url.searchParams.keys()].some((k) =>
        /^(?:id|gh_jid|job_?id|sub_position_id|postingId|positionId|recruitNo)$/i.test(k),
      )
    ) {
      const normal = (v) =>
        String(v || '')
          .normalize('NFKC')
          .toLowerCase()
          .replace(/\s+/g, '')
      return JSON.stringify([key, normal(job.company), normal(job.role)])
    }
  } catch {}
  return key
}

function postingKey(raw) {
  if (!raw) return ''
  try {
    const url = new URL(raw)
    const id =
      url.searchParams.get('gh_jid') ||
      (/^(?:about|careers)\.daangn\.com$/.test(url.hostname) &&
        /^\/jobs\/(?:role\/)?(\d+)(?:\/|$)/.exec(url.pathname)?.[1]) ||
      (/^(?:job-)?boards\.greenhouse\.io$/.test(url.hostname) &&
        /\/jobs\/(\d+)(?:\/|$)/.exec(url.pathname)?.[1])
    if (id && /^\d+$/.test(id)) return 'gh:' + id
    for (const k of [...url.searchParams.keys()])
      if (/^(?:utm_.*|gh_src|ref|referrer|fbclid|gclid)$/i.test(k)) url.searchParams.delete(k)
    url.searchParams.sort()
    return url.host + url.pathname.replace(/\/(?:apply\/?)?$/, '') + url.search + url.hash
  } catch {
    return raw.trim()
  }
}

module.exports = { normalizeDecisions, isCommitted, decisionOf, decideJob, reviewCandidates, postingKey }
