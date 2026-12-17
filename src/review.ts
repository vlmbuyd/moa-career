import type { Job, State } from './types'

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
const clean = (text: string) =>
  text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+|<[^>]+>|[*_\x60#>]/g, '')
    .replace(/^\s*[-•]\s*/gm, '')
    .trim()
const split = (s: string) =>
  s
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
function hasTerm(text: string, word: string) {
  const term = normalize(word)
  if (term === 'react') return /\breact(?:\.?js)?\b(?![ .-]*native)/i.test(text)
  return normalize(text).includes(term)
}
const crop = (s: string) => (s.length > 135 ? s.slice(0, 132).trim() + '…' : s)

// Keep resume advice and company research out of the evidence for a job match.
export function fitSummary(job: Job, state: State, compact = false) {
  const advisory =
    /^#{1,4}\s*(?:이력서에서|지원 준비|지원 전략|어떻게 지원|전형과 사업|회사와 근무|추천 경험)/m
  const notes = job.notes || ''
  const text = clean(
    notes.split(advisory)[0].replace(/^공고에 나온 표현.*$|^프론트엔드 인턴 공고예요.*$/gm, ''),
  )
  const sentences = text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter(Boolean)
  const haystack = job.role + ' ' + text
  const matches = (list: string) =>
    [
      ...new Map(
        split(list)
          .filter((x) => hasTerm(haystack, x))
          .reverse()
          .map((x) => [normalize(x), x]),
      ).values(),
    ].reverse()
  const role =
    split(state.settings.include || '').find((x) => job.role.toLowerCase().includes(x.toLowerCase())) ||
    matches(state.settings.include || '').find((x) => normalize(job.role).includes(normalize(x)))
  const preferences = matches(state.settings.prefer || '').slice(0, 4)
  const source = compact
    ? undefined
    : state.docs
        .filter((d) => !d.trashedAt && ['이력서', '경험', '포트폴리오'].includes(d.kind))
        .map((d) => ({
          title: d.title,
          terms: preferences.filter((x) => hasTerm(d.versions.at(-1)?.text || '', x)),
        }))
        .filter((x) => x.terms.length)
        .sort((a, b) => b.terms.length - a.terms.length)[0]
  const strengths = compact ? [] : preferences.filter((x) => hasTerm(state.profile?.strengths || '', x))
  const caution =
    sentences.find((s) =>
      /학사|전공.{0,10}(?:필수|인정)|[1-9]\d*\s*년\s*(?:이상|차|부터)|산업기능요원|지원 자격|수료생 대상|접수 확인|지원 불가/.test(
        s,
      ),
    ) ||
    sentences.find((s) =>
      /확인하세요|확인 필요|웹 비중|서버 업무|풀스택|React Native|근무 기간|계약직/.test(s),
    )
  const resume = clean(
    notes.match(/^#{1,4}\s*(?:이력서에서[^\n]*|지원 준비|추천 경험)\s*\n([^#]+)/m)?.[1] || '',
  ).split(/\n|(?<=[.!?])\s+/)[0]
  const evidence =
    sentences
      .filter((s) => !/원문 보관본|지원서|우테코 최종 안내|통합 접수 화면|공고 보기/.test(s))
      .find(
        (s) =>
          s.length > 10 && s !== caution && preferences.some((x) => normalize(s).includes(normalize(x))),
      ) ||
    sentences.find(
      (s) =>
        s.length > 22 &&
        s !== caution &&
        !/지원서|링크|공고 보기|원문 보관본|통합 접수 화면|최종 안내/.test(s),
    )
  const culture = preferences.find((word) => /리뷰|멘토|스쿼드|피드백|지표|A\/B|사일로|자율/i.test(word))
  const benefit =
    culture && /리뷰|멘토/.test(culture)
      ? '동료에게 설계와 구현에 대한 피드백을 받고 싶다는 기준과 맞아요.'
      : culture && /피드백|지표|A\/B/.test(culture)
        ? '출시 후 사용자 반응을 확인하며 제품을 개선하는 일과 연결돼요.'
        : preferences.length && /성능/.test(text) && /프론트엔드|frontend/i.test(job.role)
          ? '관심 기술로 웹 성능을 개선한 경험을 보여주기 좋은 공고예요.'
          : ''
  return {
    benefit,
    role,
    preferences,
    source,
    strengths,
    caution: crop(caution || ''),
    resume: crop(resume),
    evidence: crop(evidence || ''),
  }
}

export const reviewSorts = ['마감일순', '추천순', '새 공고 먼저', '회사명순']
export const levels = ['우선 지원', '함께 지원', '조건 확인']
export const explanations = [
  '자동 수집 시 코드 리뷰, 멘토링, 사용자 피드백 등 내가 선호하는 일하는 방식이 나온 공고예요.',
  '직무와 기술이 맞지만 일하는 방식에 대한 단서가 적은 공고예요.',
  '경력, 전공이나 업무 범위 등 지원 전에 확인할 조건이 있어요.',
]
export function reviewGroups(jobs: Job[], sort: string, unread: string[], today: string, time: string) {
  const expired = (j: Job) =>
    j.status === '마감' ||
    (!!j.deadline && (j.deadline < today || (j.deadline === today && !!j.time && j.time <= time)))
  const byDate = (j: Job) => (j.deadline || '9999-12-31') + 'T' + (j.time || '23:59')
  const rank = (j: Job) => (levels.includes(j.priority || '') ? levels.indexOf(j.priority!) : 3)
  const fresh = new Set(unread)
  const group = (j: Job) => {
    if (expired(j)) return '마감된 공고'
    if (sort === '추천순') return ['우선 검토', '검토 후보', '요건 확인', '기타'][rank(j)]
    if (sort === '새 공고 먼저') return fresh.has(j.id) ? '읽지 않은 공고' : '확인한 공고'
    if (sort === '회사명순') return '회사별 공고'
    if (!j.deadline) return '마감일 미정'
    const days = (Date.parse(j.deadline) - Date.parse(today)) / 86400000
    return days === 0 ? '오늘 마감' : days <= 7 ? '7일 이내 마감' : '이후 마감'
  }
  const sorted = [...jobs].sort((a, b) => {
    const name = a.company.localeCompare(b.company, 'ko') || a.role.localeCompare(b.role, 'ko')
    const date = byDate(a).localeCompare(byDate(b))
    if (expired(a) || expired(b)) return Number(expired(a)) - Number(expired(b)) || -date || name
    if (sort === '회사명순') return name || date
    if (sort === '새 공고 먼저') return Number(fresh.has(b.id)) - Number(fresh.has(a.id)) || date || name
    if (sort === '추천순') return rank(a) - rank(b) || date || name
    return date || rank(a) - rank(b) || name
  })
  const groups = new Map<string, Job[]>()
  for (const j of sorted) {
    const key = group(j)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(j)
  }
  return [...groups]
}
