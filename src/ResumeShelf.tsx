import { useState } from 'react'
import { ArrowUpRight, FileText, History, LockKeyhole, Plus, Search, Upload } from 'lucide-react'
import type { Doc, Job } from './types'
import { collectionOf } from './document-workflow'

type Props = {
  docs: Doc[]
  jobs: Job[]
  busy: boolean
  draft: boolean
  create: () => void
  upload: () => void
  open: (id: string, version?: string) => void
}
const date = (value: string) =>
  new Date(value).toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' })
const labels = { originals: '공통 원본', company: '회사별 이력서', submitted: '제출본' }

export default function ResumeShelf({ docs, jobs, busy, draft, create, upload, open }: Props) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('전체')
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
  return (
    <div className="resume-shelf">
      <div className="page-head">
        <div>
          <h1>이력서</h1>
          <p className="muted">버전을 선택하면 당시 내용을 열고 최신본과 비교할 수 있어요.</p>
        </div>
        <div className="actions">
          <button className="btn" disabled={busy} onClick={upload}>
            <Upload size={15} />
            {busy ? '가져오는 중…' : '파일 가져오기'}
          </button>
          <button className="btn primary" onClick={create}>
            <Plus size={15} />
            {draft ? '이어서 쓰기' : '새 이력서'}
          </button>
        </div>
      </div>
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
          {list.map((d) => {
            const job = resolve(d)
            const source = resumes.find((x) => x.id === d.sourceId)
            const index = source?.versions.findIndex((v) => v.id === d.sourceVersionId) ?? -1
            const copies = resumes.filter((c) => c.sourceId === d.id)
            return (
              <article key={d.id}>
                <div className="resume-row">
                  <button className="resume-open" onClick={() => open(d.id)}>
                    {key === 'submitted' ? <LockKeyhole size={19} /> : <FileText size={19} />}
                    <span>
                      <b>{d.title}</b>
                      <small>
                        {[
                          job?.company || d.company,
                          job?.role,
                          d.submittedAt ? date(d.submittedAt) + ' 제출' : date(d.updatedAt) + ' 수정',
                          copies.length ? '회사별 사본 ' + copies.length + '개' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                  </button>
                  {source && index >= 0 && (
                    <button className="text-link" onClick={() => open(source.id, d.sourceVersionId)}>
                      원본 v{index + 1} <ArrowUpRight size={13} />
                    </button>
                  )}
                  <button className="btn" onClick={() => open(d.id)}>
                    최신 v{d.versions.length} 열기
                  </button>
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
                        {!i && ' · 최신'}
                      </span>
                      <small>{date(v.createdAt)}</small>
                      <ArrowUpRight size={14} />
                    </button>
                  ))}
                </details>
              </article>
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
