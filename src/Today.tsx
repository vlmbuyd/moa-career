import { useState } from 'react'
import { ArrowRight, CalendarDays, ChevronRight, Plus, Search, Clock3 } from 'lucide-react'
import { Mark } from './Company'
import { active, iso, nice, dday, deadlineTone, gap, type Tools } from './shared'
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
    ongoing = jobs.filter((j) => workflowGroup(j.stage) === '제출·전형')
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
  const [expanded, setExpanded] = useState(false)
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
  const [within, setWithin] = useState<number>()
  const inRange = (days: number) => deadlines.filter((j) => gap(j.deadline) <= days)
  const board = within === undefined ? deadlines : inRange(within)
  const visible = within === undefined ? deadlines.slice(0, Math.max(3, inRange(0).length)) : [...board]
  if (within === undefined && focus && !visible.includes(focus)) {
    if (visible.length === 3 && gap(visible[2].deadline) > 0) visible.pop()
    visible.push(focus)
  }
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
      <section className="stat-tiles" aria-label="지원 현황">
        {(
          [
            [0, '오늘 마감', 'today'],
            [3, '3일 이내', 'soon'],
            [7, '7일 이내', 'week'],
          ] as const
        ).map(([days, label, tone]) => (
          <button
            key={days}
            data-tone={inRange(days).length ? tone : undefined}
            aria-pressed={within === days}
            onClick={() => setWithin(within === days ? undefined : days)}
          >
            <span>{label}</span>
            <strong>{inRange(days).length}</strong>
          </button>
        ))}
        {(
          [
            ['작성 중', writing.length],
            ['서류 결과 대기', count('서류 결과 대기')],
            ['면접과 과제', count('면접과 과제')],
          ] as const
        ).map(([label, value]) => (
          <button key={label} onClick={() => go('jobs', { filter: label })}>
            <span>
              {label}
              <ChevronRight size={14} />
            </span>
            <strong>{value}</strong>
          </button>
        ))}
      </section>
      <section className="panel home-section deadline-board">
        <header>
          <h2>
            {within === undefined ? '다가오는 마감' : within ? within + '일 이내 마감' : '오늘 마감'}{' '}
            <small>{board.length}</small>
          </h2>
          <button className="text-link" onClick={() => go('planner')}>
            <CalendarDays size={15} />
            지원 일정
          </button>
        </header>
        {(expanded ? board : visible).map((j) => (
          <button
            key={j.id}
            className={'deadline-entry ' + (j === focus ? 'focus-banner' : '')}
            onClick={() => (isCommitted(j) ? openJob(j.id) : go('discover', { jobId: j.id }))}
          >
            <span className="time-left" data-tone={deadlineTone(gap(j.deadline))}>
              <b>{gap(j.deadline) === 0 ? '오늘 마감' : dday(j.deadline)}</b>
              <small>
                {Number(j.deadline.slice(5, 7))}월 {Number(j.deadline.slice(8))}일 {j.time}
              </small>
            </span>
            <Mark job={j} />
            <span className="deadline-name">
              <b>{j.company}</b>
              <small>{j.role}</small>
            </span>
            <span className="deadline-hint">{hint(j)}</span>
            <span className={isCommitted(j) ? 'writing-label' : 'review-label'}>
              {isCommitted(j) ? '작성 중' : '추천 검토'}
            </span>
            <ChevronRight size={15} />
          </button>
        ))}
        {!board.length && (
          <p className="muted">
            {deadlines.length
              ? '이 기간에 마감하는 공고가 없어요.'
              : '마감일이 정해진 지원서나 추천 공고가 없어요.'}
          </p>
        )}
        {board.length > visible.length && (
          <button className="text-link more-dates" onClick={() => setExpanded(!expanded)}>
            {expanded ? '접기' : '마감 ' + (board.length - visible.length) + '건 더 보기'}
          </button>
        )}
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
                ? `${s.scan.checked || 0}개 채용 페이지 확인 · 추천은 선택한 뒤 지원 관리에 추가됩니다.`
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
