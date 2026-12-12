import { ArrowRight, CalendarDays, ChevronRight, FileText, Plus, Search, Clock3 } from 'lucide-react'
import { Mark } from './Company'
import { active, iso, nice, dday, gap, type Tools } from './shared'
import { workflowGroup, workflowGroups, stageLabel } from './workflow'
export default function Today({ state: s, go, openJob }: Tools) {
  const jobs = s.jobs.filter((j) => !j.archived),
    writing = jobs.filter((j) => workflowGroup(j.stage) === '작성 중'),
    ongoing = jobs.filter((j) => workflowGroup(j.stage) === '제출·전형')
  const due = jobs
    .filter((j) => active(j) && j.deadline)
    .sort((a, b) => (a.deadline + (a.time || '24')).localeCompare(b.deadline + (b.time || '24')))
  const focus = due[0]
  const events = s.events
    .filter((e) => !e.done && e.date >= iso())
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
    .slice(0, 4)
  const docs = s.docs
    .filter((d) => !d.trashedAt)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 4)
  return (
    <div className="home-page">
      <header className="page-head">
        <div>
          <p className="home-date">
            {new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })}
          </p>
          <h1>이어서 준비하기</h1>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => go('discover')}>
            <Search size={15} />
            맞춤 공고 보기
          </button>
          <button className="btn primary" onClick={() => openJob()}>
            <Plus size={16} />
            공고 추가
          </button>
        </div>
      </header>
      <section className="home-stages" aria-label="지원 현황">
        {workflowGroups.map((g, i) => (
          <button key={g} onClick={() => go('jobs', { filter: g })}>
            <span>
              <i>{String(i + 1).padStart(2, '0')}</i>
              {g}
            </span>
            <strong>{jobs.filter((j) => workflowGroup(j.stage) === g).length}</strong>
            <ChevronRight size={16} />
          </button>
        ))}
      </section>
      <div className="home-columns">
        <div className="stack">
          <section className="panel home-section">
            <header>
              <div>
                <h2>작성 중인 지원서</h2>
                <p>지원하기로 정한 공고와 준비 자료를 이어서 확인하세요.</p>
              </div>
              <button className="text-link" onClick={() => go('jobs', { filter: '작성 중' })}>
                모두 보기 <ChevronRight size={14} />
              </button>
            </header>
            {writing.length ? (
              writing
                .slice()
                .sort((a, b) => (a.deadline || 'z').localeCompare(b.deadline || 'z'))
                .slice(0, 5)
                .map((j) => (
                  <button className="home-job" key={j.id} onClick={() => openJob(j.id)}>
                    <Mark job={j} />
                    <span>
                      <b>{j.company}</b>
                      <small>{j.role}</small>
                    </span>
                    <em className={j.deadline && gap(j.deadline) <= 3 ? 'urgent' : ''}>
                      {j.deadline ? dday(j.deadline) : '작성 중'}
                    </em>
                    <ArrowRight size={16} />
                  </button>
                ))
            ) : (
              <div className="home-empty">
                <p>아직 작성 중인 지원서가 없어요.</p>
                <p>관심 공고에서 ‘지원 준비 시작’을 누르면 여기에 모입니다.</p>
                <button className="btn" onClick={() => go('jobs', { filter: '관심 공고' })}>
                  관심 공고에서 선택하기 <ArrowRight size={14} />
                </button>
              </div>
            )}
          </section>
          {ongoing.length > 0 && (
            <section className="panel home-section">
              <header>
                <h2>제출 후 진행 상황</h2>
                <button className="text-link" onClick={() => go('jobs', { filter: '제출·전형' })}>
                  모두 보기 <ChevronRight size={14} />
                </button>
              </header>
              {ongoing.slice(0, 4).map((j) => (
                <button className="home-job" key={j.id} onClick={() => openJob(j.id)}>
                  <Mark job={j} />
                  <span>
                    <b>{j.company}</b>
                    <small>{j.role}</small>
                  </span>
                  <em>{stageLabel(j.stage)}</em>
                  <ChevronRight size={15} />
                </button>
              ))}
            </section>
          )}
          <section className="panel home-section">
            <header>
              <h2>최근 자료</h2>
              <button className="text-link" onClick={() => go('docs')}>
                자료함 <ChevronRight size={14} />
              </button>
            </header>
            {docs.length ? (
              docs.map((d) => (
                <button className="home-doc" key={d.id} onClick={() => go('docs', { focusId: d.id })}>
                  <FileText size={18} />
                  <span>
                    <b>{d.title}</b>
                    <small>
                      {d.company || jobs.find((j) => j.id === d.jobId)?.company || '공통 자료'} · {d.kind}
                      {d.locked ? ' · 제출본' : ''}
                    </small>
                  </span>
                  <ChevronRight size={14} />
                </button>
              ))
            ) : (
              <p className="home-empty">자료함에 이력서나 이전 자기소개서를 추가해 주세요.</p>
            )}
          </section>
        </div>
        <aside className="stack home-aside">
          {focus && (
            <button className="focus-banner home-deadline" onClick={() => openJob(focus.id)}>
              <span className="home-deadline-top">
                가장 가까운 지원 마감 <b>{dday(focus.deadline)}</b>
              </span>
              <div className="focus-org">
                <Mark job={focus} />
                <div>
                  <h2>{focus.company}</h2>
                  <p>{focus.role}</p>
                </div>
              </div>
              <span>
                {nice(focus.deadline)} {focus.time}
              </span>
              <span className="banner-link">
                공고와 준비 자료 열기 <ArrowRight size={15} />
              </span>
            </button>
          )}
          {due.length > 1 && (
            <section className="panel home-section">
              <header>
                <h2>다음 마감</h2>
                <button className="icon-btn" aria-label="지원 일정 보기" onClick={() => go('planner')}>
                  <CalendarDays size={16} />
                </button>
              </header>
              {due
                .filter((j) => j.id !== focus?.id)
                .slice(0, 3)
                .map((j) => (
                  <button className="home-small-row" key={j.id} onClick={() => openJob(j.id)}>
                    <span>
                      {j.company}
                      <small>{nice(j.deadline)}</small>
                    </span>
                    <b>{dday(j.deadline)}</b>
                  </button>
                ))}
            </section>
          )}
          {events.length > 0 && (
            <section className="panel home-section">
              <header>
                <h2>예정된 지원 일정</h2>
                <button
                  className="icon-btn"
                  aria-label="일정 추가"
                  onClick={() => go('planner', { date: iso() })}
                >
                  <Plus size={16} />
                </button>
              </header>
              {events.map((e) => (
                <button
                  className="home-small-row"
                  key={e.id}
                  onClick={() => go('planner', { eventId: e.id })}
                >
                  <Clock3 size={15} />
                  <span>
                    {e.title}
                    <small>
                      {nice(e.date)} {e.time || '종일'}
                    </small>
                  </span>
                </button>
              ))}
            </section>
          )}
          <section className="panel home-section home-scan">
            <h2>새 공고 확인</h2>
            <p>
              {s.scan
                ? `${s.scan.checked || 0}개 채용 페이지 확인 · 후보 ${s.scan.found.length}건`
                : '관심 회사의 공고를 정기적으로 확인합니다.'}
            </p>
            {s.scan?.at && (
              <small>
                최근 수집{' '}
                {new Date(s.scan.at).toLocaleString('ko-KR', {
                  month: 'numeric',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </small>
            )}
            {!!s.scan?.failed && (
              <p>{s.scan.failed}개 회사는 수집되지 않았어요. 맞춤 공고에서 사유를 확인할 수 있습니다.</p>
            )}
            <button className="btn" onClick={() => go('discover')}>
              공고 목록과 수집 상태 <ArrowRight size={14} />
            </button>
          </section>
        </aside>
      </div>
    </div>
  )
}
