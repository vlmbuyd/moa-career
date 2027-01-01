import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { ArrowUpRight, BriefcaseBusiness, Globe2, FileText, ExternalLink } from 'lucide-react'
import type { CompanyLinks, Job, State } from './types'
import { companyKey } from './workflow'
import moaMark from '../assets/mark.svg'
import './company.css'

export { companyKey }
type Brand = CompanyLinks & { image?: string }
const Brands = createContext<Record<string, Brand>>({})
export const useBrand = (job: Job) => useContext(Brands)[job.id] || {}
const web = (raw?: string) => {
  try {
    const u = new URL(raw || '')
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''
  } catch {
    return ''
  }
}
export function Companies({ state, children }: { state: State; children: ReactNode }) {
  const [profiles, setProfiles] = useState<Record<string, Brand>>({})
  // Recompute only when a company, its source, or the user's saved company links change.
  const jobs = [...state.jobs, ...(state.scan?.found || []), ...(state.scan?.retired || [])]
  const sources = new Map(jobs.filter((j) => j.url).map((j) => [companyKey(j.company), j.url]))
  // A posting without its own URL can borrow a source for company discovery only.
  // The original posting button always comes from the selected job.
  const signature = JSON.stringify(
    jobs.map(({ id, company, url }) => {
      const name = companyKey(company)
      return { id, company, url: url || sources.get(name) || '', manual: state.companies?.[name] }
    }),
  )
  useEffect(() => {
    const requests: Array<Pick<Job, 'id' | 'company' | 'url'> & { manual?: CompanyLinks }> =
      JSON.parse(signature)
    let active = true
    const byCompany = new Map<string, string[]>()
    for (const r of requests) {
      const key = companyKey(r.company)
      const ids = byCompany.get(key) || []
      ids.push(r.id)
      byCompany.set(key, ids)
    }
    setProfiles(Object.fromEntries(requests.map((r) => [r.id, r.manual || {}])))
    for (const { id, ...data } of requests) {
      window.moa
        .call('company', data)
        .then((profile) => {
          if (active && profile && typeof profile === 'object')
            setProfiles((prev) => {
              const next = { ...prev, [id]: { ...profile, image: profile.image || prev[id]?.image } }
              if (profile.image)
                for (const sibling of byCompany.get(companyKey(data.company)) || []) {
                  if (!next[sibling]?.image) next[sibling] = { ...prev[sibling], image: profile.image }
                }
              return next
            })
        })
        .catch(() => {})
    }
    return () => {
      active = false
    }
  }, [signature])
  return <Brands.Provider value={profiles}>{children}</Brands.Provider>
}
export function Mark({ job, small = false }: { job: Job; small?: boolean }) {
  const { image } = useBrand(job)
  const [bad, failed] = useState<string>()
  if (image && image !== bad && image.startsWith('data:image/'))
    return (
      <span className={'mark brand-image' + (small ? ' brand-small' : '')}>
        <img src={image} onError={() => failed(image)} alt={job.company + ' 로고'} draggable={false} />
      </span>
    )
  return (
    <span aria-hidden="true" className={'mark brand-default' + (small ? ' brand-small' : '')}>
      <img src={moaMark} alt="" draggable={false} />
    </span>
  )
}
export function CompanyActions({
  job,
  compact = false,
  web: webLabels = false,
}: {
  job: Job
  compact?: boolean
  // Say that each button opens a web page, where a tab of the same name sits nearby.
  web?: boolean
}) {
  const brand = useBrand(job)
  const source = web(job.url)
  const list = [
    {
      name: source.startsWith('https://docs.google.com/') ? '지원 안내' : '공고 원문',
      url: source,
      Icon: FileText,
    },
    { name: '채용 페이지', url: web(brand.careers), Icon: BriefcaseBusiness },
    { name: '공식 사이트', url: web(brand.website), Icon: Globe2 },
    ...(!compact ? [{ name: '노션에서 보기', url: web(job.notion), Icon: ExternalLink }] : []),
  ].filter((x, i, a) => x.url && a.findIndex((r) => r.url === x.url) === i)
  if (!list.length)
    return compact ? null : <small>수정에서 공고나 공식 사이트 주소를 추가할 수 있어요.</small>
  return (
    <div className={compact ? 'company-actions quick' : 'company-actions'}>
      {list.map(({ name, url, Icon }) => (
        <button
          type="button"
          key={url}
          aria-label={job.company + ' ' + name}
          title={name + '  ↗  ' + new URL(url).hostname}
          onClick={() => window.moa.call('open', { url })}
        >
          <Icon size={15} />
          {!compact && (
            <>
              {webLabels ? (name === '공고 원문' ? '웹에서 공고 열기' : name + ' 열기') : name}
              <ArrowUpRight size={13} />
            </>
          )}
        </button>
      ))}
    </div>
  )
}
