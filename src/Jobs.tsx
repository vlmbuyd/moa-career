import './discovery.css'
import Markdown from './Markdown'
import { Mark, CompanyActions, companyKey, useBrand } from './Company'
import { useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  LockKeyhole,
  Paperclip,
  ArrowRight,
  Bookmark,
  BriefcaseBusiness,
  CalendarPlus,
  Check,
  ChevronRight,
  ExternalLink,
  FileText,
  Globe2,
  Link2,
  MessageCircle,
  Mic,
  PenLine,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  X,
} from 'lucide-react'
import {
  active,
  call,
  Due,
  Empty,
  err,
  iso,
  Link,
  Modal,
  nice,
  priorities,
  sortJobs,
  stages,
  Row,
  Tag,
  type Tools,
} from './shared'
import type { CompanyLinks, Job } from './types'
const blank = (): Job => ({
  id: crypto.randomUUID(),
  company: '',
  role: '',
  stage: stages[0],
  notes: '',
  url: '',
  deadline: '',
  priority: '조건 확인',
  status: '재확인',
})
const filters = ['전체', '관심 기업', '서류 작성', '전형 진행', '합격', '불합격', '포기', '보관함']
export function Jobs({ state: s, go, openJob, filter }: Tools & { filter?: string }) {
  const [tab, setTab] = useState(filter || '전체'),
    [query, setQuery] = useState(''),
    [sort, setSort] = useState('추천순'),
    [priority, setPriority] = useState(''),
    [recruit, setRecruit] = useState('')
  const list = s.jobs.filter(
    (j) =>
      (tab === '보관함'
        ? j.archived
        : !j.archived &&
          (tab === '전체' ||
            (tab === '전형 진행' ? stages.slice(2, 5).includes(j.stage) : j.stage === tab))) &&
      [j.company, j.role, j.notes, j.stage, j.source]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (!priority || j.priority === priority) &&
      (!recruit || j.status === recruit),
  )
  if (sort === '추천순') list.sort(sortJobs)
  else if (sort === '마감순')
    list.sort(
      (a, b) =>
        Number(!active(a)) - Number(!active(b)) ||
        ((a.deadline || 'z') + (a.time || '24')).localeCompare((b.deadline || 'z') + (b.time || '24')),
    )
  else if (sort === '기업명순') list.sort((a, b) => a.company.localeCompare(b.company, 'ko'))
  return (
    <>
      <div className="page-head">
        <div>
          <h1>지원 관리</h1>
          <p className="muted">회사별 지원 단계와 제출한 문서, 다음 일정을 관리하세요.</p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => go('discover')}>
            <Search size={15} />
            맞춤 공고
          </button>
          <button className="btn primary" onClick={() => openJob()}>
            <Plus size={16} />
            공고 추가
          </button>
        </div>
      </div>
      <div className="tabs">
        {filters.map((t) => (
          <button className={tab === t ? 'selected' : ''} onClick={() => setTab(t)} key={t}>
            {t}
          </button>
        ))}
      </div>
      <div className="filters">
        <div className="search-input">
          <Search size={15} />
          <input
            aria-label="공고 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="기업명, 직무, 메모 검색"
          />
        </div>
        {[
          [priority, setPriority, ['모든 추천', ...priorities]],
          [recruit, setRecruit, ['모든 접수 상태', '모집 중', '재확인', '마감']],
          [sort, setSort, ['추천순', '마감순', '등록순', '기업명순']],
        ].map(([val, fn, opts]: any, i) => (
          <select
            key={i}
            value={val}
            aria-label={['추천', '접수 상태', '정렬'][i]}
            onChange={(e) => fn(e.target.value)}
          >
            {opts.map((x: string, k: number) => (
              <option key={x} value={!k && i < 2 ? '' : x}>
                {x}
              </option>
            ))}
          </select>
        ))}
      </div>
      <section className="panel table">
        <div className="jobline labels">
          <span>기업과 직무　{list.length}</span>
          <span>추천</span>
          <span>지원 단계</span>
          <span>접수</span>
          <span>마감일</span>
          <span className="col-links">바로가기</span>
          <span />
        </div>
        {list.map((j) => (
          <div key={j.id} className="jobline company-row">
            <button className="company" onClick={() => openJob(j.id)}>
              <Mark job={j} />
              <span className="stretch">
                <b>{j.company}</b>
                <small>{j.role}</small>
              </span>
            </button>
            <span>
              <Tag text={j.priority} />
            </span>
            <span>{j.stage}</span>
            <span className="muted">{j.status || '미확인'}</span>
            <span className="jobdate">
              {j.deadline ? (
                <>
                  {j.deadline.replaceAll('-', '.')}
                  <small>{j.time || '시각 미정'}</small>
                </>
              ) : (
                '미정'
              )}
            </span>
            <div className="col-links">
              <CompanyActions compact job={j} />
            </div>
            <ChevronRight size={15} />
          </div>
        ))}
        {!list.length && (
          <Empty>해당하는 공고가 없어요. 검색 조건을 바꾸거나 새 공고를 추가해 보세요.</Empty>
        )}
      </section>
    </>
  )
}
export function Discover({ state: s, patch, go, toast, openJob }: Tools) {
  const [busy, setBusy] = useState(false),
    [preview, setPreview] = useState<Job>()
  const found = s.scan?.found || []
  const saved = s.jobs
    .filter(
      (j) => active(j) && j.stage === '관심 기업' && j.priority === '우선 지원' && j.status === '모집 중',
    )
    .sort(sortJobs)
  async function scan() {
    setBusy(true)
    try {
      const result = await call('scan')
      toast(result.message)
    } catch (e) {
      toast(err(e))
    } finally {
      setBusy(false)
    }
  }
  function take(j: Job, add: boolean) {
    if (!s.scan) return
    const changes = { scan: { ...s.scan, found: found.filter((x) => x.id !== j.id) } }
    if (add) {
      patch({ ...changes, jobs: [{ ...j, checked: iso() }, ...s.jobs] })
      toast('관심 기업에 추가했어요.')
    } else {
      patch({ ...changes, dismissed: [...s.dismissed, j.url] })
      toast('다음 검색부터 이 공고를 제외해요.')
    }
    setPreview(undefined)
  }
  return (
    <>
      <div className="page-head">
        <div>
          <h1>맞춤 공고</h1>
          <p className="muted">
            {s.settings.auto
              ? (s.settings.scanInterval || 60) + '분마다 관심 기업과 등록한 채용 목록을 확인해요.'
              : '직접 검색할 때만 채용 목록을 확인해요.'}
          </p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => go('settings', { filter: 'jobs' })}>
            <Settings2 size={15} />
            조건 설정
          </button>
          <button disabled={busy} className="btn primary" onClick={scan}>
            <RefreshCw className={busy ? 'spin' : ''} size={15} />
            {busy ? '확인 중…' : '지금 확인'}
          </button>
        </div>
      </div>
      <section className="panel block preferences">
        <div className="between">
          <h2>찾고 있는 팀</h2>
          <span className="tag">
            {s.scan?.sources?.length ?? s.settings.feeds.split('\n').filter(Boolean).length}개 채용 목록
          </span>
        </div>
        <p>{s.settings.goal}</p>
        <small>
          신입, 인턴, 주니어, 경력 무관 등 조건이 드러난 공고를 골라요. 지원 전 원문에서 자격과 접수 여부를
          확인하세요.
        </small>
      </section>
      {!!saved.length && (
        <section className="panel block" style={{ marginBottom: 18 }}>
          <div className="between">
            <h2>
              관심 기업 중 우선 지원 <span className="number">{saved.length}</span>
            </h2>
            <button className="sub-link" onClick={() => go('jobs', { filter: '관심 기업' })}>
              관심 기업 전체
              <ChevronRight size={14} />
            </button>
          </div>
          <div className="rows">
            {saved.map((j) => (
              <Row key={j.id} job={j} onClick={() => openJob(j.id)} />
            ))}
          </div>
        </section>
      )}
      {s.scan && (
        <div className="scan-note">
          {new Date(s.scan.at).toLocaleString('ko-KR')}　{s.scan.message}
        </div>
      )}
      {!!s.scan?.sources?.length && (
        <details className="panel scan-sources" open={!!s.scan.failed}>
          <summary>
            회사별 확인 결과{' '}
            <span>
              {s.scan.sources.filter((x) => x.ok).length}/{s.scan.sources.length}곳 확인
              {s.scan.failed ? ' · 확인 필요 ' + s.scan.failed + '곳' : ''}
            </span>
          </summary>
          <div>
            {s.scan.sources.map((source, i) => (
              <div className="scan-source" key={source.url + i}>
                <div>
                  <b>{source.company}</b>
                  <small>
                    {source.ok
                      ? '공고 ' + source.total + '건 확인 · 조건에 맞는 공고 ' + source.matched + '건'
                      : source.error || '채용 페이지를 확인하지 못했어요.'}
                  </small>
                </div>
                <span className={source.ok ? 'source-ok' : 'source-failed'}>
                  {source.ok ? '확인됨' : '재확인 필요'}
                </span>
                {source.url && <Link url={source.url}>채용 페이지</Link>}
              </div>
            ))}
          </div>
        </details>
      )}
      <section className="panel block">
        <div className="between">
          <h2>
            새로 찾은 공고 <span className="number">{found.length}</span>
          </h2>
          {!!s.dismissed.length && (
            <button
              className="sub-link"
              onClick={() => {
                patch({ dismissed: [] })
                toast('다음 검색부터 숨긴 공고도 확인해요.')
              }}
            >
              숨긴 공고 {s.dismissed.length}건 다시 포함
            </button>
          )}
        </div>
        {found.map((j) => (
          <div className="found" key={j.id}>
            <button onClick={() => setPreview(j)} className="company">
              <Mark job={j} />
              <span className="stretch">
                <b>{j.company}</b>
                <small>{j.role}</small>
              </span>
            </button>
            <CompanyActions compact job={j} />
            <Tag text={j.priority} />
            <button className="btn" onClick={() => take(j, true)}>
              <Bookmark size={14} />
              관심 기업에 추가
            </button>
            <button className="icon-btn" title="숨기기" onClick={() => take(j, false)}>
              <X size={15} />
            </button>
          </div>
        ))}
        {!found.length && (
          <Empty>
            <Globe2 size={28} />
            <h3>
              {!s.scan
                ? '채용 목록을 확인해 보세요.'
                : s.scan.checked === 0 && s.scan.failed
                  ? '채용 페이지를 한 곳도 확인하지 못했어요.'
                  : s.scan.failed
                    ? '확인한 회사에서 새 공고를 찾지 못했어요.'
                    : '새로 추가할 공고가 없어요.'}
            </h3>
            <p>
              {!s.scan
                ? '원하는 조건은 설정에서 바꿀 수 있어요.'
                : s.scan.failed
                  ? '위의 회사별 결과에서 실패한 이유와 채용 페이지를 확인해 주세요.'
                  : '이미 등록하거나 숨긴 공고는 제외했어요.'}
            </p>
            <button className="btn" onClick={() => openJob()}>
              <Plus size={15} />
              주소로 공고 추가
            </button>
          </Empty>
        )}
      </section>
      {preview && (
        <Modal title={preview.company} company={preview} close={() => setPreview(undefined)} wide>
          <h3>{preview.role}</h3>
          <div className="preview-links">
            <CompanyActions job={preview} />
          </div>
          <Markdown className="notes" text={preview.notes} />
          <div className="modal-foot">
            <button className="btn primary" onClick={() => take(preview, true)}>
              관심 기업에 추가
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}

export function JobDialog({
  id,
  close,
  state: s,
  patch,
  toast,
  go,
}: Tools & { id: string; close: () => void }) {
  const existing = s.jobs.find((j) => j.id === id)
  const [job, set] = useState<Job>(() => existing || blank()),
    [edit, setEdit] = useState(!existing),
    [busy, setBusy] = useState(false)
  const brand = useBrand(job)
  const org = companyKey(job.company)
  const [draft, setDraft] = useState<{ key: string; data: CompanyLinks }>()
  const manual = { ...s.companies?.[org], ...draft?.data }
  const changedCompany =
    !!draft &&
    Object.entries(draft.data).some(
      ([key, value]) => value !== (s.companies?.[org]?.[key as keyof CompanyLinks] || ''),
    )
  const same = existing && companyKey(existing.company) === org
  function changeLink(field: keyof CompanyLinks, text: string) {
    setDraft({ key: draft?.key || org, data: { ...draft?.data, [field]: text } })
  }
  const docs = s.docs.filter((d) => d.jobId === id && !d.trashedAt),
    events = s.events.filter((e) => e.jobId === id)
  function update(p: Partial<Job>) {
    set((j) => ({ ...j, ...p }))
  }
  function cancel() {
    if (
      edit &&
      (changedCompany || JSON.stringify(job) !== JSON.stringify(existing)) &&
      !!(job.company || job.notes || job.url || job.role || changedCompany) &&
      !confirm('저장하지 않은 변경을 버릴까요?')
    )
      return
    if (existing && edit) {
      setDraft(undefined)
      set(existing)
      setEdit(false)
    } else close()
  }
  async function fetchURL() {
    if (!job.url.trim()) return toast('채용 공고 주소를 입력해 주세요.')
    setBusy(true)
    try {
      const result = await call('fetch', { url: job.url.trim() })
      set((j) => ({
        ...j,
        role: j.role || result.role || '',
        company: j.company || result.company || '',
        deadline: j.deadline || result.deadline || '',
        time: j.time || (!j.deadline && result.time) || '',
        notes: j.notes || result.notes || '',
      }))
      toast('불러온 내용과 마감일을 원문에서 확인해 주세요.')
    } catch (e) {
      toast(err(e))
    } finally {
      setBusy(false)
    }
  }
  function save() {
    if (!job.company.trim() || !job.role.trim()) return toast('기업명과 직무를 입력해 주세요.')
    if (job.url && !/^https?:\/\//i.test(job.url)) return toast('공고 주소에 https://를 포함해 주세요.')
    if (
      job.url &&
      s.jobs.some((j) => j.id !== id && j.url === job.url) &&
      !confirm('같은 주소의 공고가 있어요. 새로 저장할까요?')
    )
      return
    const links: CompanyLinks = { name: job.company.trim() }
    if (changedCompany) {
      for (const k of ['website', 'careers', 'logo'] as const) {
        const v = manual[k]?.trim()
        if (!v) continue
        try {
          const url = new URL(v)
          if (
            url.protocol !== 'https:' ||
            url.username ||
            url.password ||
            url.port ||
            !url.hostname.includes('.')
          )
            throw Error()
          links[k] = url.href
        } catch {
          return toast('회사 정보에는 공개된 https:// 주소를 입력해 주세요.')
        }
      }
    }
    if (
      changedCompany &&
      draft.key !== org &&
      (draft.key !== 'org:' || s.companies?.[org]) &&
      !confirm(job.company.trim() + '의 공고에 지금 입력한 회사 링크와 로고를 적용할까요?')
    )
      return
    const changed = job.stage !== existing?.stage
    const lock = changed && stages.slice(2, 7).includes(job.stage)
    const submitted = docs.filter(
      (d) => !d.locked && ['이력서', '포트폴리오', '자기소개서'].includes(d.kind),
    )
    if (
      lock &&
      submitted.length &&
      !confirm('연결된 지원 문서 ' + submitted.length + '개를 제출본으로 잠급니다. 계속할까요?')
    )
      return
    const entry = {
      ...job,
      company: job.company.trim(),
      role: job.role.trim(),
      url: job.url.trim(),
      time: job.deadline ? job.time : '',
      history: changed
        ? [{ stage: job.stage, at: new Date().toISOString() }, ...(job.history || [])]
        : job.history,
    }
    patch({
      ...(changedCompany ? { companies: { ...s.companies, [org]: links } } : {}),
      jobs: existing ? s.jobs.map((j) => (j.id === id ? entry : j)) : [entry, ...s.jobs],
      ...(lock ? { docs: s.docs.map((d) => (submitted.includes(d) ? { ...d, locked: true } : d)) } : {}),
    })
    toast('지원 기록을 저장했어요.')
    close()
  }
  async function addSubmissions() {
    setBusy(true)
    try {
      const count = await call('submitFiles', { jobId: id })
      if (count !== null)
        toast(count ? '제출본 ' + count + '개를 보관했어요.' : '이미 보관한 제출본이에요.')
    } catch (error) {
      toast(err(error))
    } finally {
      setBusy(false)
    }
  }
  if (edit)
    return (
      <Modal wide title={existing ? '공고 수정' : '공고 추가'} close={cancel}>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <div className="field">
            채용 공고 주소
            <div className="actions">
              <input
                aria-label="채용 공고 주소"
                type="url"
                placeholder="https://"
                value={job.url}
                onChange={(e) => update({ url: e.target.value })}
              />
              <button type="button" className="btn" onClick={fetchURL} disabled={busy}>
                <Link2 size={15} />
                {busy ? '불러오는 중…' : '내용 불러오기'}
              </button>
            </div>
          </div>
          <div className="form-grid">
            <label className="field">
              기업명
              <input
                required
                autoFocus
                value={job.company}
                onChange={(e) => update({ company: e.target.value })}
              />
            </label>
            <label className="field">
              직무
              <input required value={job.role} onChange={(e) => update({ role: e.target.value })} />
            </label>
            <label className="field">
              지원 단계
              <select value={job.stage} onChange={(e) => update({ stage: e.target.value })}>
                {stages.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="field">
              접수 상태
              <select value={job.status || ''} onChange={(e) => update({ status: e.target.value })}>
                <option value="">미확인</option>
                {['모집 중', '재확인', '마감'].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="field">
              마감일
              <input
                type="date"
                value={job.deadline}
                onChange={(e) => update({ deadline: e.target.value })}
              />
            </label>
            <label className="field">
              마감 시각 (선택)
              <input
                type="time"
                disabled={!job.deadline}
                value={job.time || ''}
                onChange={(e) => update({ time: e.target.value })}
              />
            </label>
            <label className="field">
              추천
              <select value={job.priority || ''} onChange={(e) => update({ priority: e.target.value })}>
                <option value="">미정</option>
                {priorities.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="field">
              출처
              <input
                placeholder="공식 홈페이지, 우테코 등"
                value={job.source || ''}
                onChange={(e) => update({ source: e.target.value })}
              />
            </label>
          </div>
          <details className="org-fields">
            <summary>{same && <Mark job={job} small />}회사 링크와 로고</summary>
            <small>
              비워 두면 공고와 공식 사이트에서 찾아요. 직접 입력한 주소는 같은 회사의 다른 공고에도
              적용돼요.
            </small>
            <div className="form-grid">
              <label className="field">
                공식 사이트
                <input
                  type="url"
                  value={manual.website || ''}
                  placeholder={(same && brand.website) || 'https://'}
                  onChange={(e) => changeLink('website', e.target.value)}
                />
              </label>
              <label className="field">
                채용 페이지
                <input
                  type="url"
                  value={manual.careers || ''}
                  placeholder={(same && brand.careers) || 'https://'}
                  onChange={(e) => changeLink('careers', e.target.value)}
                />
              </label>
            </div>
            <label className="field">
              로고 이미지 주소
              <input
                type="url"
                value={manual.logo || ''}
                placeholder={(same && brand.logo) || 'https://'}
                onChange={(e) => changeLink('logo', e.target.value)}
              />
            </label>
          </details>
          <label className="field">
            공고 내용과 지원 메모
            <textarea
              rows={6}
              value={job.notes}
              onChange={(e) => update({ notes: e.target.value })}
              placeholder="자격 요건, 전형 순서, 이력서에 담을 경험을 기록하세요."
            />
          </label>
          <div className="modal-foot">
            <button type="button" className="btn" onClick={cancel}>
              취소
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              <Check size={15} />
              저장
            </button>
          </div>
        </form>
      </Modal>
    )
  return (
    <Modal wide title={job.company} company={job} close={close}>
      <div className="between">
        <h3>{job.role}</h3>
        <button className="btn" onClick={() => setEdit(true)}>
          <PenLine size={14} />
          수정
        </button>
      </div>
      <div className="job-info">
        <Tag text={job.priority} />
        <b>{job.stage}</b>
        {job.status && <span>{job.status}</span>}
        <span>
          {nice(job.deadline)} {job.time}
        </span>
        {job.deadline && <Due job={job} />}
      </div>
      <div className="actions wrap">
        <button className="btn" onClick={() => go('docs', { jobId: id })}>
          <FileText size={15} />
          지원 문서{docs.length ? ' ' + docs.length : ''}
        </button>
        <button
          className="btn"
          onClick={addSubmissions}
          disabled={busy}
          title="이 회사에 이미 제출한 파일을 복사하고 잠급니다."
        >
          <Paperclip size={15} />
          {busy ? '보관하는 중…' : '제출본 추가'}
        </button>
        <button
          className="btn"
          onClick={() =>
            go('planner', {
              jobId: id,
              title: job.company + ' ' + (job.deadline ? '지원 마감' : '지원 준비'),
              date: job.deadline || iso(),
              time: job.time,
            })
          }
        >
          <CalendarPlus size={15} />
          일정 추가
        </button>
        <button className="btn" onClick={() => go('chat', { jobId: id })}>
          <MessageCircle size={15} />
          코치에게 질문
        </button>
        <button className="btn primary" onClick={() => go('interview', { jobId: id })}>
          <Mic size={15} />
          면접 연습
        </button>
      </div>
      {docs.map((d) => (
        <button className="related" key={d.id} onClick={() => go('docs', { focusId: d.id })}>
          {d.locked ? <LockKeyhole size={15} /> : <FileText size={15} />}
          {d.title}　{d.locked ? '제출본' : 'v' + d.versions.length}
          <ChevronRight size={14} />
        </button>
      ))}
      {events.map((e) => (
        <button className="related" key={e.id} onClick={() => go('planner', { eventId: e.id })}>
          <CalendarPlus size={15} />
          {e.date} {e.time}　{e.title}
          <ChevronRight size={14} />
        </button>
      ))}
      <div className="job-links">
        <CompanyActions job={job} />
        <small>
          {job.source} {job.checked && '　확인일 ' + job.checked}
        </small>
      </div>
      <Markdown className="notes" text={job.notes || '아직 작성한 메모가 없어요.'} />
      {!!job.history?.length && (
        <details className="history">
          <summary>지원 단계 변경 기록</summary>
          {job.history.map((h) => (
            <p key={h.at}>
              {new Date(h.at).toLocaleString('ko-KR')}　{h.stage}
            </p>
          ))}
        </details>
      )}
      <div className="modal-foot">
        <button
          className="sub-link"
          onClick={() => {
            patch({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, archived: !j.archived } : j)) })
            close()
            toast(job.archived ? '공고를 복원했어요.' : '보관함으로 옮겼어요.')
          }}
        >
          {job.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
          {job.archived ? '복원' : '보관함으로 이동'}
        </button>
      </div>
    </Modal>
  )
}
