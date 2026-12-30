import { Fragment, useState } from 'react'
import {
  ArrowUpRight,
  Building2,
  FileText,
  History,
  LockKeyhole,
  Plus,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react'
import type { Doc, Job, ResumeChat } from './types'
import Select from './Select'
import { collectionOf, copyVersion } from './document-workflow'
import { isCommitted, statusLabel } from './workflow'
import './resume-studio.css'

type Props = {
  docs: Doc[]
  jobs: Job[]
  busy: boolean
  draft: boolean
  chats?: Record<string, ResumeChat>
  create: () => void
  upload: () => void
  open: (id: string, version?: string) => void
  studio?: (id: string) => void
  add?: (doc: Doc) => void
}
const date = (value: string) =>
  new Date(value).toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' })
const labels = { originals: '공통 원본', company: '회사별 이력서', submitted: '제출본' }

function CompanyCopy({
  resumes,
  jobs,
  done,
  cancel,
}: {
  resumes: Doc[]
  jobs: Job[]
  done: (doc: Doc) => void
  cancel: () => void
}) {
  const sources = resumes.filter((d) => d.versions.length)
  const [sourceId, setSourceId] = useState(sources[0]?.id || '')
  const source = sources.find((d) => d.id === sourceId)
  const [versionId, setVersionId] = useState(source?.versions.at(-1)?.id || '')
  const [jobId, setJobId] = useState('')
  const [company, setCompany] = useState('')
  const [error, setError] = useState('')
  const open = jobs.filter((j) => !j.archived)
  const name = (jobs.find((j) => j.id === jobId)?.company || company).trim()
  return (
    <form
      className="resume-copy"
      onSubmit={(e) => {
        e.preventDefault()
        if (!source) return setError('복사할 이력서를 골라 주세요.')
        if (!name) return setError('공고를 고르거나 회사 이름을 적어 주세요.')
        try {
          const copy = copyVersion(source, versionId, {
            company: name,
            // A posting already in review would lock the copy, so keep it as the origin only.
            draftOriginJobId: jobId || undefined,
          })
          copy.title = name + ' 이력서'
          done(copy)
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        }
      }}
    >
      <div className="resume-copy-head">
        <b>회사용 이력서 만들기</b>
        <button type="button" className="icon-btn" aria-label="닫기" onClick={cancel}>
          <X size={16} />
        </button>
      </div>
      <p>고른 버전을 복사해 회사용 이력서를 만들어요. 원본은 바뀌지 않아요.</p>
      <div className="resume-copy-grid">
        <label>
          어떤 이력서에서
          <Select
            value={sourceId}
            onChange={(e) => {
              setSourceId(e.target.value)
              setVersionId(sources.find((d) => d.id === e.target.value)?.versions.at(-1)?.id || '')
            }}
          >
            {sources.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </Select>
        </label>
        <label>
          어느 버전을
          <Select value={versionId} onChange={(e) => setVersionId(e.target.value)}>
            {[...(source?.versions || [])].reverse().map((v, i, all) => (
              <option key={v.id} value={v.id}>
                v{all.length - i} {v.label || '저장본'}
              </option>
            ))}
          </Select>
        </label>
        <label>
          지원할 공고
          <Select value={jobId} onChange={(e) => setJobId(e.target.value)}>
            <option value="">공고 없이 회사 이름만</option>
            {open.map((j) => (
              <option key={j.id} value={j.id}>
                {[j.company, j.role].filter(Boolean).join(' / ')}
              </option>
            ))}
          </Select>
        </label>
        {!jobId && (
          <label>
            회사 이름
            <input
              className="input"
              value={company}
              maxLength={60}
              placeholder="예: 토스플레이스"
              onChange={(e) => setCompany(e.target.value)}
            />
          </label>
        )}
      </div>
      {error && (
        <p className="resume-copy-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn" onClick={cancel}>
          취소
        </button>
        <button className="btn primary" disabled={!source}>
          만들고 AI와 고치기
        </button>
      </div>
    </form>
  )
}

const companyOf = (d: Doc, resolve: (d: Doc) => Job | undefined) =>
  resolve(d)?.company || d.company || '회사 미지정'
// Company copies are listed under their company, newest company first.
function byCompany(list: Doc[], resolve: (d: Doc) => Job | undefined) {
  const order = [...new Set(list.map((d) => companyOf(d, resolve)))]
  return [...list].sort(
    (a, b) => order.indexOf(companyOf(a, resolve)) - order.indexOf(companyOf(b, resolve)),
  )
}
export default function ResumeShelf({
  docs,
  jobs,
  busy,
  draft,
  chats,
  create,
  upload,
  open,
  studio,
  add,
}: Props) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('전체')
  const [copying, setCopying] = useState(false)
  const resumes = docs
    .filter((d) => !d.trashedAt && d.kind === '이력서')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const resolve = (d: Doc) => jobs.find((j) => j.id === (d.jobId || d.draftOriginJobId))
  const folders = Object.entries(labels).map(([key, label]) => ({
    key,
    label,
    list: resumes.filter(
      (d) =>
        (collectionOf(d, jobs) || 'company') === key &&
        [d.title, d.company, resolve(d)?.company, resolve(d)?.role, ...d.versions.map((v) => v.label)]
          .join(' ')
          .normalize('NFC')
          .toLowerCase()
          .includes(search.trim().normalize('NFC').toLowerCase()),
    ),
  }))
  const visible = folders.filter((f) => f.list.length && (filter === '전체' || filter === f.label))
  const working = (d: Doc) => {
    const chat = chats?.[d.id]
    if (!chat) return false
    const base = d.versions.find((v) => v.id === chat.baseVersionId)
    return !!base && base.text !== chat.draft
  }
  return (
    <div className="resume-shelf">
      <div className="page-head">
        <div>
          <h1>이력서</h1>
          <p className="muted">
            AI와 고치기를 누르면 채팅으로 수정안을 받고, 마음에 드는 것만 적용해 새 버전으로 저장해요.
          </p>
        </div>
        <div className="actions">
          <button
            className="btn"
            disabled={busy}
            onClick={upload}
            title="PDF, Word, 마크다운, 다른 AI가 만든 작업 파일"
          >
            <Upload size={15} />
            {busy ? '가져오는 중…' : '파일 가져오기'}
          </button>
          {add && !!resumes.length && (
            <button className="btn" aria-expanded={copying} onClick={() => setCopying((v) => !v)}>
              <Building2 size={15} />
              회사용 이력서 만들기
            </button>
          )}
          <button className="btn primary" onClick={create}>
            <Plus size={15} />
            {draft ? '이어서 쓰기' : '새 이력서'}
          </button>
        </div>
      </div>
      {copying && add && (
        <CompanyCopy
          resumes={resumes}
          jobs={jobs}
          cancel={() => setCopying(false)}
          done={(doc) => {
            setCopying(false)
            add(doc)
          }}
        />
      )}
      <div className="resume-tools">
        <nav aria-label="이력서 구분">
          {['전체', ...Object.values(labels)].map((t) => (
            <button key={t} aria-pressed={filter === t} onClick={() => setFilter(t)}>
              {t}
            </button>
          ))}
        </nav>
        <label className="search-input">
          <Search size={15} />
          <input
            aria-label="이력서 검색"
            placeholder="제목, 회사, 버전 메모 검색"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      {visible.map(({ key, label, list }) => (
        <section className="resume-set" key={key}>
          <h2>
            {label} <span>{list.length}</span>
          </h2>
          {(key === 'company' ? byCompany(list, resolve) : list).map((d, i, all) => {
            const job = resolve(d)
            const firm = companyOf(d, resolve)
            const heading = key === 'company' && (i === 0 || companyOf(all[i - 1], resolve) !== firm)
            const source = resumes.find((x) => x.id === d.sourceId)
            const index = source?.versions.findIndex((v) => v.id === d.sourceVersionId) ?? -1
            const copies = resumes.filter((c) => c.sourceId === d.id)
            const unsaved = working(d)
            return (
              <Fragment key={d.id}>
                {heading && (
                  <h3 className="resume-company">
                    {firm}
                    <span>{all.filter((x) => companyOf(x, resolve) === firm).length}</span>
                  </h3>
                )}
                <article>
                  <div className="resume-row">
                    <button className="resume-open" onClick={() => open(d.id)}>
                      {key === 'submitted' ? <LockKeyhole size={19} /> : <FileText size={19} />}
                      <span>
                        <b>{d.title}</b>
                        <small>
                          {[
                            [job?.company || d.company, job?.role].filter(Boolean).join(' / '),
                            d.submittedAt ? date(d.submittedAt) + ' 제출' : date(d.updatedAt) + ' 수정',
                            !d.submittedAt && job?.deadline ? '마감 ' + date(job.deadline) : '',
                            copies.length ? '회사별 사본 ' + copies.length + '개' : '',
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </small>
                      </span>
                    </button>
                    {job && isCommitted(job) && key !== 'originals' && (
                      <span className="resume-status">{statusLabel(job)}</span>
                    )}
                    {unsaved && <span className="resume-badge">저장 안 한 AI 초안</span>}
                    {source && index >= 0 && (
                      <button className="text-link" onClick={() => open(source.id, d.sourceVersionId)}>
                        원본 v{index + 1} <ArrowUpRight size={13} />
                      </button>
                    )}
                    <button className="btn" onClick={() => open(d.id)}>
                      v{d.versions.length} 열기
                    </button>
                    {studio && (
                      <button
                        className={'btn' + (key === 'submitted' ? '' : ' primary')}
                        onClick={() => studio(d.id)}
                      >
                        <Sparkles size={15} />
                        {unsaved ? 'AI와 이어서 고치기' : 'AI와 고치기'}
                      </button>
                    )}
                  </div>
                  <details open={key === 'originals' && list[0] === d}>
                    <summary>
                      <History size={14} /> 버전 기록 {d.versions.length}개
                    </summary>
                    {[...d.versions].reverse().map((v, i) => (
                      <button className="resume-version" key={v.id} onClick={() => open(d.id, v.id)}>
                        <b>v{d.versions.length - i}</b>
                        <span>
                          {v.label || '저장본'}
                          {!i && <em className="resume-badge">최신</em>}
                        </span>
                        <small>{date(v.createdAt)}</small>
                        <ArrowUpRight size={14} />
                      </button>
                    ))}
                  </details>
                </article>
              </Fragment>
            )
          })}
        </section>
      ))}
      {!visible.length && (
        <div className="empty">
          {!resumes.length
            ? '공통으로 쓸 이력서를 작성하거나 파일을 가져오세요.'
            : search
              ? '검색 결과가 없어요.'
              : '이곳에 보관한 이력서가 없어요.'}
        </div>
      )}
    </div>
  )
}
