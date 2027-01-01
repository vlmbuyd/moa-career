import { useState } from 'react'
import { ArrowRight, CalendarDays, ChevronRight, Plus, Search, Clock3 } from 'lucide-react'
import { Mark } from './Company'
import { active, iso, nice, dday, gap, type Tools } from './shared'
import { fitSummary } from './review'
import './pipeline.css'
import {
  sortApplications,
  workflowGroup,
  stepLabel,
  bucketOf,
  nextAction,
  isCommitted,
  reviewCandidates,
} from './workflow'
export default function Today({ state: s, go, openJob }: Tools) {
  const jobs = s.jobs.filter((j) => !j.archived && isCommitted(j)),
    writing = jobs.filter((j) => workflowGroup(j.stage) === '작성 중'),
    readyCount = (id: string) =>
      new Set(
        s.docs
          .filter((d) => !d.trashedAt && (d.jobId === id || (!d.jobId && d.draftOriginJobId === id)))
          .map((d) => d.kind),
      ).size,
    ongoing = jobs.filter((j) => workflowGroup(j.stage) === '제출 후 진행')
  const due = jobs
    .filter((j) => active(j) && j.deadline)
    .sort((a, b) => (a.deadline + (a.time || '24')).localeCompare(b.deadline + (b.time || '24')))
  const focus = due[0]
  const events = s.events
    .filter((e) => !e.done && e.date >= iso())
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
    .slice(0, 4)
  const pending = reviewCandidates(s).pending
  const pendingCount = pending.length
  const [expanded, setExpanded] = useState('')
  const deadlines = [
    ...due,
    ...pending.filter(
      (j) =>
        j.status !== '마감' &&
        j.deadline &&
        (gap(j.deadline) > 0 ||
          (gap(j.deadline) === 0 && (!j.time || Date.now() < Date.parse(j.deadline + 'T' + j.time)))),
    ),
  ].sort(
    (a, b) =>
      (a.deadline + (a.time || '24')).localeCompare(b.deadline + (b.time || '24')) ||
      Number(isCommitted(b)) - Number(isCommitted(a)),
  )
  // Three lanes that do not overlap, so each posting shows once.
  const span = (from: number, to: number) => {
    const at = (n: number) => {
      const d = new Date()
      d.setDate(d.getDate() + n)
      return d.getMonth() + 1 + '월 ' + d.getDate() + '일'
    }
    return from === to ? at(from) : at(from) + '부터 ' + at(to) + '까지'
  }
  const lanes = [
    { label: '오늘 마감', from: -Infinity, to: 0, tone: 'today', range: span(0, 0) },
    { label: '3일 이내', from: 1, to: 3, tone: 'soon', range: span(1, 3) },
    { label: '7일 이내', from: 4, to: 7, tone: 'week', range: span(4, 7) },
  ]
  const later = deadlines.filter((j) => gap(j.deadline) > 7)
  // What to check before applying, or what is left to do on a draft.
  const hint = (j: (typeof deadlines)[number]) => {
    if (isCommitted(j)) return nextAction(j, s)
    const fit = fitSummary(j, s, true)
    return fit.caution || fit.preferences.join(', ') || fit.evidence
  }
  const count = (bucket: string) => ongoing.filter((j) => bucketOf(j) === bucket).length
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
      <section className="deadline-lanes" aria-label="마감이 가까운 공고">
        {lanes.map((lane) => {
          const items = deadlines.filter((j) => lane.from <= gap(j.deadline) && gap(j.deadline) <= lane.to)
          const open = expanded === lane.label
          return (
            <div
              key={lane.label}
              className="deadline-lane"
              data-tone={items.length ? lane.tone : undefined}
            >
              <header>
                <h2>
                  {lane.label} <strong>{items.length}</strong>
                </h2>
                <small>{lane.range}</small>
              </header>
              {items.length ? (
                (open ? items : items.slice(0, 4)).map((j) => (
                  <button
                    key={j.id}
                    className={'deadline-entry' + (j === focus ? ' focus-banner' : '')}
                    onClick={() => (isCommitted(j) ? openJob(j.id) : go('discover', { jobId: j.id }))}
                  >
                    <span className="deadline-when">
                      <b>{gap(j.deadline) === 0 ? '오늘 마감' : dday(j.deadline)}</b>
                      <small>
                        {Number(j.deadline.slice(5, 7))}월 {Number(j.deadline.slice(8))}일 {j.time}
                      </small>
                    </span>
                    <span className="deadline-company">
                      <Mark job={j} />
                      <span className="deadline-name">
                        <b title={j.company}>{j.company}</b>
                        <small title={j.role}>{j.role}</small>
                      </span>
                    </span>
                    <span className="deadline-hint">
                      {isCommitted(j) ? (
                        <em className={readyCount(j.id) ? 'ready' : 'missing'}>
                          {readyCount(j.id) ? '서류 ' + readyCount(j.id) + '개' : '서류 없음'}
                        </em>
                      ) : (
                        <em className="review-label">추천 검토</em>
                      )}
                      {hint(j)}
                    </span>
                  </button>
                ))
              ) : (
                <p className="lane-empty">마감하는 공고가 없어요.</p>
              )}
              {items.length > 4 && (
                <button
                  className="text-link more-dates"
                  onClick={() => setExpanded(open ? '' : lane.label)}
                >
                  {open ? '접기' : items.length - 4 + '건 더 보기'}
                </button>
              )}
            </div>
          )
        })}
      </section>
      <section className="home-summary" aria-label="지원 현황">
        {later.length > 0 && (
          <button onClick={() => go('planner')}>
            <CalendarDays size={15} />
            8일 이후 마감 <strong>{later.length}</strong>
          </button>
        )}
        {(
          [
            ['작성 중', writing.length],
            ['서류 결과 대기', count('서류 결과 대기')],
            ['면접과 과제', count('면접과 과제')],
          ] as const
        ).map(([label, value]) => (
          <button key={label} onClick={() => go('jobs', { filter: label })}>
            {label} <strong>{value}</strong>
            <ChevronRight size={14} />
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
              sortApplications(writing, '작성 중', '마감 임박순')
                .slice(0, 5)
                .map((j) => (
                  <button className="home-job" key={j.id} onClick={() => openJob(j.id)}>
                    <Mark job={j} />
                    <span>
                      <b>{j.company}</b>
                      <small>
                        {j.role}
                        {readyCount(j.id) ? ', 서류 ' + readyCount(j.id) + '개 준비' : ', 준비한 서류 없음'}
                      </small>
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
                <p>맞춤 공고에서 ‘지원 준비 시작’을 누르면 작성을 시작할 수 있어요.</p>
                <button className="btn" onClick={() => go('discover')}>
                  지원할 공고 선택하기 <ArrowRight size={14} />
                </button>
              </div>
            )}
          </section>
          {ongoing.length > 0 && (
            <section className="panel home-section">
              <header>
                <h2>제출 후 진행 상황</h2>
                <button className="text-link" onClick={() => go('jobs', { filter: '제출 후 진행' })}>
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
                  <em>{stepLabel(j)}</em>
                  <ChevronRight size={15} />
                </button>
              ))}
            </section>
          )}
        </div>
        <aside className="stack home-aside">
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
            <h2>검토할 추천 {pendingCount}개</h2>
            {s.scan?.log?.[0]?.day === iso() && (
              <button className="text-link" onClick={() => go('discover', { filter: 'log' })}>
                오늘 {s.scan.log[0].runs}번 수집, 새 공고 {s.scan.log[0].added}건
              </button>
            )}
            {!!s.scan?.unread?.length && <strong>새 공고 {s.scan.unread.length}건</strong>}
            <p>
              {s.scan
                ? `${s.scan.checked || 0}개 채용 페이지 확인, 추천은 선택한 뒤 지원 관리에 추가됩니다.`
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
            {!!s.scan?.missing && (
              <p>
                {s.scan.missing}개 회사는 채용 페이지 주소가 없어 확인하지 못했어요. 공고 수정의 회사 링크에
                채용 페이지를 넣으면 다음 수집부터 확인합니다.
              </p>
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
