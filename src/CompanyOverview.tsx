import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { call, Link } from './shared'
import { useBrand } from './Company'
import type { Job, State } from './types'
import './overview.css'

type Source = { label: string; url: string }
type Note = {
  overview: string
  practice: string
  fit: string
  question: string
  checked: string
  links: Source[]
}
type Signal = { topic: string; text: string; url: string; stale?: boolean }
type Research = {
  at?: string
  signals?: Signal[]
  deep?: { facts?: Array<Signal & { verified: boolean; kind: string }> }
  refreshError?: string
}
type Snapshot = { note?: Note; cached?: Research }

const interests = [
  {
    topic: 'team',
    pattern: /스쿼드|목적\s*조직|사일로|주도|제품\s*팀|자율|오너십|의사\s*결정/,
    label: '팀의 결정권',
    reason:
      '팀 구성에 관한 설명이 있어요. 함께 일하는 직군과 팀이 직접 결정하는 과제의 범위를 확인해 보세요.',
    question: '최근 팀이 직접 선택한 고객 문제는 무엇이고 개발자는 어떻게 의견을 냈나요?',
  },
  {
    topic: 'customer',
    pattern: /고객|사용자|유저|인터뷰/,
    label: '고객 접점',
    reason: '고객의 목소리를 듣는 과정에 관한 설명이 있어요. 개발자가 직접 참여하는 범위를 확인해 보세요.',
    question: '최근 어떤 고객 의견이 팀의 우선순위를 바꿨나요?',
  },
  {
    topic: 'results',
    pattern: /출시|배포|검증|데이터|실험|지표|성과|A\/B/i,
    label: '출시 후 검증',
    reason:
      '성과를 어떻게 확인하는지 언급했어요. 배포 후에도 팀이 지표를 보고 제품을 개선하는지 살펴보세요.',
    question: '최근 배포한 기능의 지표를 보고 다음 작업을 어떻게 정했나요?',
  },
  {
    topic: 'feedback',
    pattern: /멘토|리뷰|주니어|피드백|페어/,
    label: '동료 피드백',
    reason:
      '개발 과정에서 피드백을 주고받는 방법을 언급했어요. 주니어가 받는 리뷰의 빈도와 깊이를 확인해 보세요.',
    question: '입사 첫 달에는 누가 어떤 기준으로 제 코드를 리뷰하나요?',
  },
]
function summarize(data: Research | undefined, job: Job, state: State) {
  const goals = [state.settings.goal, state.settings.prefer, state.profile?.preferences].join(' ')
  const desired = interests.filter((i) => i.pattern.test(goals))
  const signals = data?.signals || []
  const verified = data?.deep?.facts?.filter((f) => f.verified && f.kind !== 'review') || []
  const product =
    verified.find((f) => f.topic === '제품과 사업') || signals.find((s) => s.topic === 'product')
  const matching = desired.filter((i) => signals.some((s) => s.topic === i.topic))
  const practices: Signal[] = []
  for (const interest of [...matching, ...interests]) {
    const candidates = signals.filter((s) => s.topic === interest.topic)
    const source = candidates.find((s) => s.url === job.url) || candidates[0]
    if (source && source.text !== product?.text && !practices.some((p) => p.text === source.text))
      practices.push(source)
    if (practices.length >= 2) break
  }
  if (!practices.length) {
    const practice = verified.find((f) => ['일하는 방식', '개발과 성장'].includes(f.topic))
    if (practice) practices.push(practice)
  }
  const relevant = [...(product ? [product] : []), ...practices]
  const links = relevant.map((s) => ({
    url: s.url,
    label: s.url === job.url ? '채용 공고' : new URL(s.url).hostname,
  }))
  const missing = desired.find((i) => !matching.includes(i))
  const fit = matching.length
    ? matching[0].label + ' · ' + matching[0].reason
    : missing
      ? '공개 자료에서 ‘' + missing.label + '’에 대한 구체적인 사례를 찾지 못했어요.'
      : ''
  return {
    overview: product?.text,
    practice: practices.map((s) => s.text).join('\n'),
    fit,
    question: (missing || matching[0])?.question,
    links,
    checked: data?.at && new Date(data.at).toLocaleDateString('sv-SE'),
  }
}

export default function CompanyOverview({
  job,
  state,
  compact = false,
  research,
  quiet = false,
}: {
  job: Job
  state: State
  compact?: boolean
  // Leave the space empty when there is nothing to say yet.
  quiet?: boolean
  research?: Research
}) {
  const { company, role, url, id } = job
  const { website, careers } = useBrand(job)
  const auto = state.settings.researchAuto !== false && !research && !!(website || careers || url)
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    let current = true
    const inputs = { company, url, website, careers }
    setSnapshot(undefined)
    setLoading(auto)
    async function update() {
      const saved: Snapshot = await call('companySnapshot', { ...inputs, jobId: id, role }).catch(
        () => ({}),
      )
      if (!current) return
      setSnapshot(saved)
      if (!auto || saved?.note) return
      const cached = await call('companyResearch', inputs).catch(() => null)
      if (current && cached?.at) setSnapshot({ ...saved, cached })
    }
    void update().finally(() => {
      if (current) setLoading(false)
    })
    return () => {
      current = false
    }
  }, [company, url, website, careers, id, role, auto])
  const data = research || snapshot?.cached
  const note = snapshot?.note
  const summary = note || summarize(data, job, state)
  const { overview, practice, question, fit, checked } = summary
  const links = [...summary.links]
  if (note && url && !links.some((l) => l.url === url)) links.push({ url, label: '공고 원문' })
  const details = !compact || expanded
  if (!overview && !practice)
    return compact || quiet ? null : (
      <p className="overview-empty">
        {loading
          ? '회사 소개와 팀의 업무 방식을 확인하고 있어요.'
          : '회사와 팀을 설명할 근거가 부족해요. 회사 정보 탭에서 공개 자료를 더 찾아볼 수 있어요.'}
      </p>
    )
  return (
    <section className="company-overview" aria-label="회사와 추천 이유">
      <div className="overview-title">
        <h4>회사와 제품</h4>
        {compact && (
          <button className="text-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            팀 문화와 추천 이유 <ChevronDown size={14} />
          </button>
        )}
      </div>
      <p>{overview || '공개 자료에서 제품 설명을 확인하지 못했어요.'}</p>
      {details && (
        <>
          <h4>팀이 일하는 방식</h4>
          <p>{practice || '지원한 팀의 일하는 방식은 공개 자료만으로 판단하기 어려워요.'}</p>
          {!!fit && (
            <div className="culture-fit">
              <h4>{note ? '내 기준과 맞는 점' : '내 기준으로 살펴볼 점'}</h4>
              <p>{fit}</p>
            </div>
          )}
          {question && (
            <div className="culture-question">
              <b>면접에서 물어볼 질문</b>
              {question}
            </div>
          )}
          <div className="culture-sources">
            {checked && (
              <span>
                {checked} {note ? '조사' : '수집'}
              </span>
            )}
            {links
              .filter((l, i) => links.findIndex((x) => x.url === l.url) === i)
              .map((l) => (
                <Link key={l.url} url={l.url}>
                  {l.label}
                </Link>
              ))}
            {!note && data?.refreshError && <span>{data.refreshError}</span>}
          </div>
        </>
      )}
    </section>
  )
}
