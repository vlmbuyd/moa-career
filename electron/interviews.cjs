'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const KINDS = ['이력서', '기술', '컬처핏', '과제', '종합']
const MAX_TEXT = 150000

function validText(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > MAX_TEXT || value.includes('\0'))
    throw Error('면접 결과를 150,000자 이내의 텍스트로 입력해 주세요.')
  return value
}

function parseInterview(input) {
  const raw = validText(input)
  const questions = []
  const feedback = []
  const nextSteps = []
  let activeQuestion
  let field = ''
  function append(text) {
    if (field === 'next') {
      if (text) nextSteps.push(text.replace(/^(?:(?:[-*+•]|\d+[.)])\s+|\[[ xX]\]\s*)+/g, '').trim())
    } else if (field === 'review') feedback.push(text)
    else if (activeQuestion && ['question', 'answer', 'feedback'].includes(field))
      activeQuestion[field] += (activeQuestion[field] ? '\n' : '') + text
  }
  for (const original of raw.split(/\r\n|\r|\n/)) {
    const line = original
      .trim()
      .replace(/^#{1,6}\s*/, '')
      .replace(/^(?:[-*+•]\s+)?\*{2}([^*]+?)\*{2}/, '$1')
      .replace(/^(?:[-*+•]\s+)(?=(?:질문|답변|피드백|Q\d*|A)\s*[:：])/i, '')
    if (!line || /^\x60{3}/.test(line)) continue
    if (
      /^(?:질문별\s*(?:기록|피드백|회고)|질문과\s*답변|문답\s*기록|면접\s*기록|질문지)\s*[:：]?$/.test(line)
    ) {
      activeQuestion = undefined
      field = ''
      continue
    }
    const next =
      /^(?:다음\s*(?:준비\s*(?:사항|할\s*일)?|할\s*일|연습\s*(?:과제|계획)?)|우선\s*개선(?:할)?\s*(?:사항|과제|점)?|개선\s*과제|액션\s*아이템)(?:\s*\(?[1-9세]\s*(?:가지|개|순위)?\)?)?(?:\s*[:：]\s*(.*)|\s*)$/.exec(
        line,
      )
    if (next) {
      field = 'next'
      activeQuestion = undefined
      if (next[1]) append(next[1])
      continue
    }
    const overall =
      /^(?:종합\s*(?:피드백|평가)|총평|전체\s*피드백|전체\s*회고)(?:\s*[:：]\s*(.*)|\s*)$/.exec(line)
    if (overall) {
      field = 'review'
      activeQuestion = undefined
      if (overall[1]) append(overall[1])
      continue
    }
    const question = /^(?:(?:질문|Q)\s*(?:\d+\s*)?(?:[:：.)\-]\s*|$)|(?:질문|Q)\s+(\d+)\s+)(.*)$/i.exec(
      line,
    )
    if (question || (field !== 'next' && /^#{2,6}\s+\d+[.)]\s+/.test(original.trim()))) {
      activeQuestion = {
        question: (question?.[2] ?? line.replace(/^\d+[.)]\s+/, '')).trim(),
        answer: '',
        feedback: '',
      }
      questions.push(activeQuestion)
      field = 'question'
      continue
    }
    const answer = /^(?:내\s*)?(?:답변(?:\s*요약)?|응답|A)\s*(?:[:：.)]\s*(.*)|$)/i.exec(line)
    if (answer && activeQuestion) {
      field = 'answer'
      if (answer[1]) append(answer[1])
      continue
    }
    const review = /^(?:질문별\s*)?(?:피드백|복습\s*제안)\s*(?:[:：]\s*(.*)|$)/.exec(line)
    if (review) {
      field = activeQuestion ? 'feedback' : 'review'
      if (review[1]) append(review[1])
      continue
    }
    append(line)
  }
  return {
    questions: questions.filter((q) => q.question || q.answer || q.feedback),
    feedback: feedback.join('\n').trim(),
    nextSteps: [...new Set(nextSteps.filter(Boolean))],
  }
}

function editableText(value, max, label) {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length > max || value.includes('\0'))
    throw Error(label + ' 길이와 내용을 확인해 주세요.')
  return value.trim()
}

function recordInterview(root, state, data) {
  const raw = validText(data?.text)
  const kind = data.kind || '종합'
  if (!KINDS.includes(kind)) throw Error('면접 유형을 확인해 주세요.')
  const job = data.jobId ? state.jobs.find((j) => j.id === data.jobId && !j.archived) : undefined
  if (data.jobId && !job) throw Error('면접과 연결할 공고를 찾지 못했어요.')
  const company = job?.company || editableText(data.company, 120, '회사명') || ''
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([job?.id || '', company.trim().normalize('NFC'), raw.replace(/\r\n?/g, '\n').trim()]),
    )
    .digest('hex')
  const records = state.interviews || []
  const old = records.find((item) => item.fingerprint === fingerprint)
  if (old) return { id: old.id, duplicate: true, changes: {} }
  const parsed = parseInterview(raw)
  const review = editableText(data.feedback, 30000, '피드백')
  const steps = editableText(data.nextSteps, 20000, '다음 준비 사항')
  if (review !== undefined) parsed.feedback = review
  if (steps !== undefined)
    parsed.nextSteps = [
      ...new Set(
        steps
          .split(/\r?\n/)
          .map((line) => line.trim().replace(/^(?:[-*•]\s+|\[[ xX]\]\s*)+/, ''))
          .filter(Boolean),
      ),
    ]
  const title = editableText(data.title, 256, '제목') || (company ? company + ' ' : '') + kind + ' 면접'
  const provider = ['ChatGPT', 'Claude', '기타'].includes(data.provider) ? data.provider : '기타'
  const id = 'interview-' + fingerprint.slice(0, 32)
  const docId = id + '-doc'
  const createdAt = new Date().toISOString()
  const item = {
    id,
    docId,
    fingerprint,
    company,
    jobId: job?.id,
    title,
    kind,
    provider,
    createdAt,
    raw,
    ...parsed,
  }
  const body = [
    '# ' + title,
    [company, job?.role, kind + ' 면접', provider].filter(Boolean).join(' / '),
    ...parsed.questions.map((q, index) =>
      [
        '## 질문 ' + (index + 1) + '. ' + q.question,
        q.answer && '**답변**\n\n' + q.answer,
        q.feedback && '**피드백**\n\n' + q.feedback,
      ]
        .filter(Boolean)
        .join('\n\n'),
    ),
    parsed.feedback && '## 종합 피드백\n\n' + parsed.feedback,
    parsed.nextSteps.length &&
      '## 다음 준비 사항\n\n' + parsed.nextSteps.map((t) => '- [ ] ' + t).join('\n'),
    '## 가져온 원문\n\n' + raw,
  ]
    .filter(Boolean)
    .join('\n\n')
  // Deterministic paths allow a pending request to recover after an interrupted state save.
  const folder = [
    fingerprint.slice(0, 8),
    fingerprint.slice(8, 12),
    fingerprint.slice(12, 16),
    fingerprint.slice(16, 20),
    fingerprint.slice(20, 32),
  ].join('-')
  const dir = path.join('Documents', folder)
  fs.mkdirSync(path.join(root, dir), { recursive: true, mode: 0o700 })
  for (const [file, text] of [
    ['original.md', raw],
    ['면접 기록.md', body],
  ]) {
    const target = path.join(root, dir, file)
    const temporary = target + '.part'
    fs.writeFileSync(temporary, text, { mode: 0o600, flush: true })
    fs.renameSync(temporary, target)
  }
  const doc = {
    id: docId,
    title,
    kind: '면접 기록',
    company,
    jobId: job?.id,
    updatedAt: createdAt,
    locked: true,
    versions: [
      { id: id + '-v1', text: body, file: path.join(dir, '면접 기록.md'), label: provider, createdAt },
    ],
  }
  return { id, duplicate: false, changes: { interviews: [item, ...records], docs: [doc, ...state.docs] } }
}

module.exports = { parseInterview, recordInterview }
