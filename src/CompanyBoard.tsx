import { useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { Mark } from './Company'
import { dday, Empty, gap, type Tools } from './shared'
import type { Job } from './types'
import {
  companyBoard,
  companyStatuses,
  statusLabel,
  workflowGroup,
  type CompanyEntry,
  type CompanyStatus,
} from './workflow'

const hints: Record<CompanyStatus, string> = {
  '지원 중': '지원서를 쓰고 있거나 전형이 진행 중인 회사',
  '지원하지 않음': '추천 공고가 있거나 지켜보고 있는 회사',
  '지원 종료': '결과가 나온 지원만 있는 회사',
}
export default function CompanyBoard({ state, go, openJob }: Pick<Tools, 'state' | 'go' | 'openJob'>) {
  const [status, setStatus] = useState<CompanyStatus | ''>('')
  const [query, setQuery] = useState('')
  const all = companyBoard(state)
  const term = query.trim().toLowerCase()
  const list = all.filter((c) =>
    [c.name, ...[...c.jobs, ...c.candidates].map((j) => j.role)].join(' ').toLowerCase().includes(term),
  )
  const line = (job: Job, candidate = false) => (
    <button
      key={job.id}
      className="board-job"
      onClick={() => (candidate ? go('discover', { jobId: job.id }) : openJob(job.id))}
    >
      <span>{job.role}</span>
      {(candidate || workflowGroup(job.stage) === '작성 중') && job.deadline && gap(job.deadline) >= 0 && (
        <em data-tone={gap(job.deadline) <= 3 ? 'soon' : undefined}>
          {gap(job.deadline) === 0 ? '오늘 마감' : dday(job.deadline)}
        </em>
      )}
      <b data-kind={candidate ? 'candidate' : workflowGroup(job.stage)}>
        {candidate ? '추천 공고' : statusLabel(job)}
      </b>
      <ChevronRight size={14} />
    </button>
  )
  const row = (c: CompanyEntry) => (
    <article className="board-company" key={c.key}>
      <div className="board-name">
        <Mark job={c.jobs[0] || c.candidates[0]} />
        <b>{c.name}</b>
      </div>
      <div className="board-jobs">
        {c.jobs.map((j) => line(j))}
        {c.candidates.slice(0, 3).map((j) => line(j, true))}
        {c.candidates.length > 3 && (
          <button className="text-link" onClick={() => go('discover', { search: c.name })}>
            추천 공고 {c.candidates.length - 3}건 더 보기
          </button>
        )}
      </div>
    </article>
  )
  return (
    <>
      <div className="filters workflow-filters">
        <nav className="facets" aria-label="지원 여부">
          <button aria-pressed={!status} onClick={() => setStatus('')}>
            모든 회사 <small>{all.length}</small>
          </button>
          {companyStatuses.map((s) => (
            <button key={s} aria-pressed={status === s} onClick={() => setStatus(status === s ? '' : s)}>
              {s} <small>{all.filter((c) => c.status === s).length}</small>
            </button>
          ))}
        </nav>
        <label className="search-input">
          <Search size={15} />
          <input
            aria-label="회사 검색"
            placeholder="회사, 직무 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      {companyStatuses
        .filter((s) => !status || s === status)
        .map((s) => {
          const group = list.filter((c) => c.status === s)
          const listed = group.filter((c) => c.jobs.length || c.candidates.length)
          const waiting = group.filter((c) => !c.jobs.length && !c.candidates.length)
          if (!group.length) return null
          return (
            <section className="board-group" key={s} aria-label={s}>
              <h2>
                {s} <small>{group.length}</small>
                <span>{hints[s]}</span>
              </h2>
              {!!listed.length && <div className="panel">{listed.map(row)}</div>}
              {!!waiting.length && (
                <p className="board-waiting">
                  <b>조건에 맞는 공고를 기다리는 회사 {waiting.length}곳</b>
                  {waiting.map((c) => c.name).join(', ')}
                </p>
              )}
            </section>
          )
        })}
      {!list.some((c) => !status || c.status === status) && (
        <section className="panel">
          <Empty>
            {term ? '검색 조건에 맞는 회사가 없어요.' : '아직 이 상태에 해당하는 회사가 없어요.'}
          </Empty>
        </section>
      )}
    </>
  )
}
