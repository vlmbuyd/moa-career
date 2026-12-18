// AI replies in the resume studio end with a fenced `moa-edits` JSON block.
// Each edit replaces one exact passage of the working draft, so the user can accept them one by one.

import type { ResumeEdit } from './types'

export type Edit = ResumeEdit

const fence = /```moa-edits\s*\n([\s\S]*?)```/

export function parseReply(raw: string): { text: string; edits: Edit[]; invalid: boolean } {
  const match = raw.match(fence)
  const text = raw.replace(fence, '').trim()
  if (!match) return { text, edits: [], invalid: false }
  try {
    const data = JSON.parse(match[1])
    const list = Array.isArray(data) ? data : [data]
    const edits = list
      .filter((e) => e && typeof e.replace === 'string' && (e.all === true || typeof e.find === 'string'))
      .slice(0, 30)
      .map((e, i) => ({
        id: String(i),
        find: e.all ? '' : String(e.find),
        replace: String(e.replace),
        reason: String(e.reason || '').slice(0, 300),
        ...(e.all ? { all: true } : {}),
      }))
    return { text, edits, invalid: !edits.length }
  } catch {
    return { text, edits: [], invalid: true }
  }
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim()

// Find a passage exactly once. Fall back to whitespace-insensitive matching for line-wrap drift.
export function locate(draft: string, find: string): [number, number] | null {
  if (!find) return null
  const first = draft.indexOf(find)
  if (first >= 0) return draft.indexOf(find, first + 1) < 0 ? [first, first + find.length] : null
  const target = squash(find)
  if (!target) return null
  const pattern = target
    .split(' ')
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+')
  const all = [...draft.matchAll(new RegExp(pattern, 'g'))]
  return all.length === 1 ? [all[0].index!, all[0].index! + all[0][0].length] : null
}

export function canApply(draft: string, edit: Edit) {
  if (edit.all) return true
  if (!edit.find.trim()) return !draft.trim()
  return locate(draft, edit.find) !== null
}

export function applyEdit(draft: string, edit: Edit): string {
  if (edit.all || (!edit.find.trim() && !draft.trim())) return edit.replace
  const at = locate(draft, edit.find)
  if (!at) throw Error('초안이 바뀌어 이 수정안을 적용할 위치를 찾지 못했어요.')
  return draft.slice(0, at[0]) + edit.replace + draft.slice(at[1])
}

// Word-level diff for proposal cards. Splits on whitespace while keeping it.
export type Piece = { op: '=' | '-' | '+'; text: string }
export function wordDiff(before: string, after: string): Piece[] {
  const a = before.split(/(\s+)/).filter(Boolean)
  const b = after.split(/(\s+)/).filter(Boolean)
  if ((a.length + 1) * (b.length + 1) > 400000)
    return [
      { op: '-', text: before },
      { op: '+', text: after },
    ]
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? 1 + lcs[i + 1][j + 1] : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const out: Piece[] = []
  const push = (op: Piece['op'], text: string) => {
    const last = out.at(-1)
    if (last && last.op === op) last.text += text
    else out.push({ op, text })
  }
  let i = 0,
    j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push('=', a[i])
      i++
      j++
    } else if (j === b.length || (i < a.length && lcs[i + 1][j] >= lcs[i][j + 1])) push('-', a[i++])
    else push('+', b[j++])
  }
  return out
}

// Front matter lets one markdown file carry the resume plus where it belongs in Moa.
export type ResumeFile = {
  title?: string
  company?: string
  role?: string
  docId?: string
  versionId?: string
  note?: string
  body: string
}
export function readResumeFile(raw: string): ResumeFile {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!m) return { body: text.trim() }
  const meta: Record<string, string> = {}
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z]+)\s*:\s*(.*)$/)
    if (!kv) continue
    const value = kv[2].trim()
    try {
      meta[kv[1]] = value.startsWith('"') ? String(JSON.parse(value)) : value.replace(/^'(.*)'$/, '$1')
    } catch {
      meta[kv[1]] = value
    }
  }
  const pick = (k: string) => (meta[k] ? meta[k].slice(0, 200) : undefined)
  return {
    title: pick('title'),
    company: pick('company'),
    role: pick('role'),
    docId: pick('docId'),
    versionId: pick('versionId'),
    note: pick('note'),
    body: text.slice(m[0].length).trim(),
  }
}
export function writeResumeFile(meta: Omit<ResumeFile, 'body'>, body: string) {
  const quote = (v: string) => (/[:#"'\n]/.test(v) ? JSON.stringify(v) : v)
  const lines = Object.entries(meta)
    .filter(([, v]) => v)
    .map(([k, v]) => k + ': ' + quote(String(v)))
  return '---\nformat: moa-resume/1\n' + lines.join('\n') + '\n---\n\n' + body.trim() + '\n'
}
