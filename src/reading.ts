// Read structure that is already in a document's text. Nothing here adds words that are not in the text.

export type QAItem = { n: string; question: string; prompt: string; answer: string; answerLabel: string }

const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/
const questionWord = /^(?:지문|문항|질문|자기소개서\s*문항|Q)\s*\.?\s*(\d+)?(?=$|[\s.:)\]])/i
const answerWord = /^(?:답변|답|A)\s*\.?\s*(\d+)?(?=$|[\s.:)\]])/i

// A cover letter written as "## 지문 1 … ### 답변 1 …", or with 문항, 질문, Q and A.
export function parseQA(text: string) {
  const lines = String(text || '').split('\n')
  const items: (QAItem & { mode: 'prompt' | 'answer' })[] = []
  const intro: string[] = []
  for (const line of lines) {
    const h = line.match(heading)
    const title = h?.[2].replace(/\*\*/g, '').trim() || ''
    const q = h && title.match(questionWord)
    const a = h && !q && title.match(answerWord)
    const current = items.at(-1)
    if (q) {
      items.push({
        n: q[1] || String(items.length + 1),
        question: title,
        prompt: '',
        answer: '',
        answerLabel: '',
        mode: 'prompt',
      })
    } else if (a && current && current.mode === 'prompt') {
      current.mode = 'answer'
      current.answerLabel = title
    } else if (a) {
      items.push({
        n: a[1] || String(items.length + 1),
        question: '',
        prompt: '',
        answer: '',
        answerLabel: title,
        mode: 'answer',
      })
    } else if (current) {
      current[current.mode] += line + '\n'
    } else intro.push(line)
  }
  const found = items
    .map(({ mode, ...item }) => ({ ...item, prompt: item.prompt.trim(), answer: item.answer.trim() }))
    .filter((item) => item.answerLabel)
  if (!found.length || found.length < items.length / 2) return null
  return { intro: intro.join('\n').trim(), items: found }
}

// Character counts as application forms count them: spaces included, Markdown marks left out.
export function plainLength(markdown: string) {
  const plain = String(markdown || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/^\s{0,3}(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_`>#]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\n+/g, ' ')
    .trim()
  return {
    withSpaces: Array.from(plain).length,
    withoutSpaces: Array.from(plain.replace(/\s/g, '')).length,
  }
}

export function lengthLimit(prompt: string) {
  const m = String(prompt || '').match(
    /(?:최대|이내|까지|제한)?\s*\(?\s*([\d,]{2,6})\s*자\s*(?:이내|까지|내외)?/,
  )
  const n = m ? Number(m[1].replace(/,/g, '')) : 0
  return n >= 50 && n <= 20000 ? n : undefined
}

export type Fact = {
  kind: 'schedule' | 'process' | 'documents' | 'conditions'
  title: string
  lines: string[]
  steps?: string[]
}

const kinds: [Fact['kind'], RegExp][] = [
  [
    'documents',
    /제출\s*서류|지원\s*서류|필요\s*서류|제출물|서류\s*제출|첨부\s*(?:서류|파일)|submission|required documents/i,
  ],
  ['process', /전형|채용\s*(?:절차|과정|프로세스)|절차|프로세스|hiring process|interview process/i],
  ['schedule', /(?:접수|모집|지원|채용)\s*(?:기간|일정|마감)|마감\s*일|일정|application period|deadline/i],
  [
    'conditions',
    /근무\s*(?:조건|형태|지|장소|시간|환경)|고용\s*형태|처우|급여|연봉|location|employment type/i,
  ],
]
const sectionTitle = (line: string) => {
  const h = line.match(heading)
  if (h) return h[2].replace(/\*\*/g, '').trim()
  const bracket = line
    .trim()
    .match(/^(?:\[([^\]]{2,20})\]|【([^】]{2,20})】|[■□▶◆●]\s*(.{2,20})|\*\*([^*]{2,20})\*\*:?)$/)
  return bracket ? (bracket[1] || bracket[2] || bracket[3] || bracket[4]).trim() : ''
}

// Sections a posting already has under headings such as 전형 절차 or 제출 서류, with their own words.
export function postingFacts(notes: string) {
  const facts: Fact[] = []
  let current: Fact | null = null
  for (const raw of String(notes || '').split('\n')) {
    const title = sectionTitle(raw)
    if (title) {
      const kind = kinds.find(([, re]) => re.test(title))?.[0]
      current = kind && !facts.some((f) => f.kind === kind) ? { kind, title, lines: [] } : null
      if (current) facts.push(current)
      continue
    }
    const line = raw.replace(/^\s{0,3}(?:[-*+•·]|\d+[.)])\s+/, '').trim()
    if (current && line) current.lines.push(line)
  }
  for (const fact of facts) {
    if (fact.kind !== 'process') continue
    const joined = fact.lines.length === 1 ? fact.lines[0] : ''
    const parts = joined.split(/\s*(?:→|->|>|⇒|➔|▶)\s*/).filter(Boolean)
    if (parts.length >= 2) fact.steps = parts
    else if (fact.lines.length >= 2 && fact.lines.every((l) => l.length <= 30)) fact.steps = fact.lines
  }
  const order: Fact['kind'][] = ['process', 'schedule', 'documents', 'conditions']
  return facts.filter((f) => f.lines.length).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
}
