import CompanyOverview from './CompanyOverview'
import AIProvider, { isApi, providerNames, resolveProvider, type Provider } from './AIProvider'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Building2, RefreshCw, Search } from 'lucide-react'
import { useBrand } from './Company'
import { call, err, Link } from './shared'
import type { Job, State } from './types'
import Markdown from './Markdown'
import { comparisonMaterials, comparisonMarkdown, type ComparisonInput } from './knowledge'
import './preparation.css'
export default function CompanyBrief({ job, state }: { job: Job; state?: State }) {
  const brand = useBrand(job),
    [data, setData] = useState<any>(),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [override, setOverride] = useState('')
  const provider = resolveProvider(override, state?.settings)
  // Research needs live web search, which only the CLI connections offer.
  const researcher = isApi(provider) ? 'codex' : provider
  const latest = useRef(0)
  const inputs = { company: job.company, url: job.url, website: brand.website, careers: brand.careers }
  const fingerprint = JSON.stringify(inputs)
  async function load(deep = false, refresh = false) {
    const ticket = ++latest.current
    setBusy(deep ? 'deep' : 'official')
    setError('')
    try {
      const r = await call('companyResearch', { ...inputs, deep, refresh, provider: researcher })
      if (ticket === latest.current) setData(r)
    } catch (e) {
      if (ticket === latest.current) setError(err(e))
    } finally {
      if (ticket === latest.current) setBusy('')
    }
  }
  useEffect(() => {
    setData(undefined)
    if (
      job.company &&
      (brand.website || brand.careers || job.url) &&
      state?.settings.researchAuto !== false
    )
      void load()
    else {
      const ticket = ++latest.current
      setBusy('')
      call('companySnapshot', { ...inputs, role: job.role, jobId: job.id })
        .then((s) => {
          if (ticket === latest.current) setData(s?.cached)
        })
        .catch(() => {})
    }
    return () => {
      latest.current++
    }
  }, [fingerprint, state?.settings.researchAuto])
  const facts = data?.facts || [],
    deep = data?.deep
  return (
    <>
      {state && <CompanyOverview key={job.id} job={job} state={state} research={data} />}
      <section className="company-brief">
        <div className="between">
          <div>
            <h3>
              <Building2 size={17} /> 조사 자료
            </h3>
          </div>
          <button className="btn" disabled={!!busy} onClick={() => load(false, true)}>
            <RefreshCw size={14} className={busy === 'official' ? 'spin' : ''} />
            {busy === 'official' ? '공식 자료 읽는 중…' : '공식 정보 갱신'}
          </button>
        </div>
        {error && (
          <p className="prep-error" role="alert">
            {error}
          </p>
        )}
        {data?.refreshError && <p className="prep-error">{data.refreshError}</p>}
        {data?.at && (
          <p className="prep-meta">공식 자료 수집 {new Date(data.at).toLocaleString('ko-KR')}</p>
        )}
        {facts.length > 0 ? (
          <div className="brief-facts">
            {facts.map((f: any, i: number) => (
              <article key={i}>
                <h4>{f.topic}</h4>
                <p>{f.text}</p>
                <Link url={f.url}>공식 출처</Link>
              </article>
            ))}
          </div>
        ) : (
          <div className="prep-empty">
            {busy === 'official'
              ? '공개된 회사 소개를 읽고 있어요.'
              : '아직 읽을 수 있는 공식 소개가 없어요. 공개 자료 조사를 실행하거나 아래 원문을 확인해 주세요.'}
          </div>
        )}
        {!!data?.sources?.length && (
          <div className="brief-sources">
            {data.sources.map((s: any) => (
              <div key={s.url}>
                <Link url={s.url}>{s.title || new URL(s.url).hostname}</Link>
                <small>{s.ok ? '본문 수집 완료' : '본문을 읽지 못했어요'}</small>
              </div>
            ))}
          </div>
        )}
        <div className="brief-research">
          <div>
            <h3>문화와 공개 평판 조사</h3>
            <p>
              공식 글, 기사와 공개 블라인드 글을 연결된 AI로 조사합니다. 회사 이름과 공개 주소만 전달합니다.
            </p>
            <p className="prep-meta">
              블라인드 글은 개인의 경험입니다. 게시 시점과 직군을 함께 보고, 로그인해야 하는 내용은
              미확인으로 남깁니다.
            </p>
            {isApi(provider) && (
              <p className="prep-meta">
                {providerNames[provider]}는 웹 검색을 쓰지 않아 공개 자료 조사는 {providerNames[researcher]}
                로 진행합니다.
              </p>
            )}
          </div>
          <div className="actions">
            <AIProvider
              label="회사 조사 모델"
              settings={state?.settings}
              override={override}
              set={setOverride}
              disabled={!!busy}
            />
            <button className="btn primary" disabled={!!busy} onClick={() => load(true, true)}>
              <Search size={14} />
              {busy === 'deep' ? '공개 자료 조사 중…' : '공개 자료 조사'}
            </button>
          </div>
        </div>
        {deep && (
          <>
            <p className="prep-meta">
              AI 조사 {new Date(deep.at).toLocaleString('ko-KR')} · 각 원문도 함께 읽어 주세요.
            </p>
            <div className="brief-facts">
              {deep.facts.map((f: any, i: number) => (
                <article key={i}>
                  <div className="between">
                    <h4>{f.topic}</h4>
                    <span className="tag">
                      {f.kind === 'review' ? '개인 후기' : f.kind === 'news' ? '기사' : '공식 자료'}
                    </span>
                  </div>
                  {f.verified ? (
                    <>
                      <p>{f.text}</p>
                      <blockquote>{f.quote}</blockquote>
                    </>
                  ) : (
                    <p className="muted">
                      원문 인용을 대조하지 못했습니다. 아래 출처에서 직접 확인해 주세요.
                    </p>
                  )}
                  <div className="between">
                    <Link url={f.url}>근거 원문</Link>
                    <small>{f.publishedAt}</small>
                  </div>
                </article>
              ))}
            </div>
            {!!deep.unknowns?.length && (
              <div className="prep-empty">
                <h4>추가로 확인할 내용</h4>
                <ul>
                  {deep.unknowns.map((x: string) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {state && (
          <CompanyFit
            key={job.id}
            job={job}
            state={state}
            data={data}
            provider={provider}
            collecting={!!busy}
          />
        )}
      </section>
    </>
  )
}

type SavedFit = { stamp: string; text: string; at: string }
async function digestFit(input: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}
function CompanyFit({
  job,
  state,
  data,
  provider,
  collecting,
}: {
  job: Job
  state: State
  data?: ComparisonInput
  provider: Provider
  collecting: boolean
}) {
  const key = 'moa.company-comparison.v1.' + job.id
  const materials = useMemo(
    () => comparisonMaterials(state, job, data || {}),
    [state.settings.goal, state.profile, job.company, job.notes, job.url, job.role, data],
  )
  const signature = provider + '\n' + (state.settings.aiModels?.[provider] || '') + '\n' + materials.prompt
  const [fingerprint, setFingerprint] = useState<{ input: string; stamp: string }>()
  const [saved, setSaved] = useState<SavedFit | null>(() => {
    try {
      const entry = JSON.parse(localStorage.getItem(key) || 'null')
      return entry && typeof entry.text === 'string' && typeof entry.stamp === 'string' ? entry : null
    } catch {
      return null
    }
  })
  const [loading, setLoading] = useState(false),
    [message, setMessage] = useState('')
  const current = useRef(signature)
  current.current = signature
  const active = useRef(true),
    lock = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    let live = true
    setMessage('')
    digestFit(signature)
      .then((stamp) => {
        if (live) setFingerprint({ input: signature, stamp })
      })
      .catch(() => {
        if (live) setMessage('비교 자료를 준비하지 못했어요.')
      })
    return () => {
      live = false
    }
  }, [signature])
  const stamp = fingerprint?.input === signature ? fingerprint.stamp : ''
  const ready = !!materials.sources.length && !!materials.profile.trim() && !!stamp
  const matching = !!stamp && saved?.stamp === stamp
  async function compare() {
    if (lock.current || !ready || collecting) return
    lock.current = true
    setLoading(true)
    setMessage('')
    try {
      const answer = await window.moa.coach('ask', { provider, prompt: materials.prompt })
      if (!active.current || current.current !== signature) return
      const text = comparisonMarkdown(answer, materials)
      const next = { stamp, text, at: new Date().toISOString() }
      setSaved(next)
      try {
        localStorage.setItem(key, JSON.stringify(next))
      } catch {
        setMessage('이번 비교 결과는 현재 화면에서만 볼 수 있어요.')
      }
    } catch (e) {
      if (active.current && current.current === signature) setMessage(err(e))
    } finally {
      lock.current = false
      if (active.current) setLoading(false)
    }
  }
  return (
    <section className="prep-answer">
      <div className="between">
        <h3>내 지원 기준과 비교</h3>
        <button className="btn" disabled={!ready || collecting || loading} onClick={compare}>
          <Search size={15} />
          {loading ? '비교하는 중…' : matching ? '다시 비교' : '내 기준과 비교'}
        </button>
      </div>
      <p className="prep-meta">
        누르면 저장한 목표, 강점, 선호 조건, 지원 회고와 공고 본문 일부, 출처를 확인한 회사 자료를{' '}
        {providerNames[provider]}에 보냅니다. 웹 검색은 꺼져 있습니다.
      </p>
      {!materials.sources.length && (
        <p className="muted">공식 정보를 갱신하거나 공개 자료 조사를 실행하면 비교할 수 있어요.</p>
      )}
      {!materials.profile.trim() && <p className="muted">‘내 지원 기준’에 비교할 조건을 입력하세요.</p>}
      {saved && !matching && ready && (
        <p className="prep-meta">
          지원 기준, 회사 자료 또는 선택한 모델이 달라졌습니다. 현재 자료로 다시 비교하세요.
        </p>
      )}
      {message && (
        <p className="prep-error" role="alert">
          {message}
        </p>
      )}
      {matching && saved && (
        <>
          <p className="prep-meta">{new Date(saved.at).toLocaleString('ko-KR')} 비교</p>
          <Markdown text={saved.text} />
        </>
      )}
    </section>
  )
}
