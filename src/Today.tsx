import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  FileText,
  Mic,
  Plus,
  Search,
  Stars,
  CalendarClock,
  BriefcaseBusiness,
} from 'lucide-react'
import { Mark } from './Company'
import { active, Empty, iso, nice, dday, gap, sortJobs, Row, stages, type Tools } from './shared'

// Four ticks represent each of the last fourteen days.
function DeadlineDial({ date }: { date?: string }) {
  if (!date)
    return (
      <span className="countdown" aria-hidden="true">
        <svg viewBox="0 0 144 144" fill="none">
          <circle cx="72" cy="72" r="62" stroke="var(--dial-track)" strokeDasharray="1.5 5" />
          <circle cx="72" cy="72" r="49" stroke="var(--dial-track)" strokeWidth="1" />
          <path d="M98 46 80 80 64 64Z" fill="currentColor" />
          <path d="M46 98 80 80 64 64Z" fill="var(--dial-track)" />
          <circle cx="72" cy="72" r="4" fill="var(--focus-bg)" />
        </svg>
      </span>
    )
  const days = Math.max(0, gap(date))
  const windowDays = 14
  const lit = Math.min(days, windowDays)
  return (
    <span
      className={'countdown' + (days <= 1 ? ' last-call' : '')}
      title={days ? '마감 14일 전부터 하루에 네 칸씩 줄어들어요.' : '오늘 마감해요.'}
    >
      <svg viewBox="0 0 144 144" aria-hidden="true" fill="none">
        {Array.from({ length: windowDays * 4 }, (_, i) => (
          <line
            key={i}
            x1="72"
            x2="72"
            y1="8"
            y2={i % 4 === 0 ? 20 : 16}
            strokeLinecap="round"
            stroke={days === 0 || i < lit * 4 ? 'currentColor' : 'var(--dial-track)'}
            strokeWidth={i % 4 === 0 ? 2.6 : 2}
            transform={'rotate(' + (i * 360) / (windowDays * 4) + ' 72 72)'}
          />
        ))}
      </svg>
      <span className="dial-text">
        <small>마감까지</small>
        <strong className={days > 99 || !days ? 'long' : ''}>{dday(date)}</strong>
      </span>
    </span>
  )
}
export default function Today({ state: s, go, openJob, patch, toast }: Tools) {
  const now = new Date(),
    today = iso(),
    jobs = s.jobs.filter((j) => !j.archived),
    pending = jobs.filter(active),
    due = pending
      .filter((j) => j.deadline)
      .sort((a, b) => (a.deadline + (a.time || '24')).localeCompare(b.deadline + (b.time || '24')))
  const focus = due[0] || [...pending].sort(sortJobs)[0]
  const routines = s.routines
    .filter((r) => r.days.includes(now.getDay()))
    .sort((a, b) => a.time.localeCompare(b.time))
  const events = s.events.filter((e) => e.date === today).sort((a, b) => a.time.localeCompare(b.time))
  const completed = routines.filter((r) => r.done.includes(today)).length
  const progress = routines.length ? completed / routines.length : 0
  const groups = [
    { name: '관심 기업', stages: [stages[0]] },
    { name: '서류 작성', stages: [stages[1]] },
    { name: '전형 진행', stages: stages.slice(2, 5) },
    { name: '합격', stages: [stages[5]] },
  ]
  const recent = s.docs
    .filter((d) => !d.trashedAt)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 3)
  return (
    <div className="today">
      <header className="page-head">
        <div>
          <h1>오늘의 준비</h1>
          <p className="muted">
            {now.toLocaleDateString('ko-KR', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
              weekday: 'long',
            })}
          </p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => go('planner', { date: today })}>
            <CalendarDays size={16} />
            일정 추가
          </button>
          <button className="btn primary" onClick={() => openJob()}>
            <Plus size={17} />
            공고 추가
          </button>
        </div>
      </header>
      <div className="home-grid">
        <div className="stack">
          <button className="focus-banner" onClick={() => (focus ? openJob(focus.id) : go('discover'))}>
            <div className="focus-content">
              <div className="focus-kicker">
                {focus?.deadline ? (
                  <>
                    <CalendarClock size={15} />
                    <time dateTime={focus.deadline + (focus.time ? 'T' + focus.time : '')}>
                      {nice(focus.deadline)}
                      {focus.time && ' ' + focus.time} 마감
                    </time>
                  </>
                ) : (
                  <>
                    <BriefcaseBusiness size={15} />
                    {focus ? '지원할 기업' : '맞춤 공고'}
                  </>
                )}
              </div>
              <div className="focus-org">
                {focus && <Mark job={focus} />}
                <div>
                  <h2 title={focus?.company}>{focus?.company || '지원할 팀을 찾아보세요'}</h2>
                  <p title={focus?.role}>
                    {focus ? focus.role || '직무 미정' : '원하는 직무와 근무 조건으로 공고를 모아요.'}
                  </p>
                </div>
              </div>
              <span className="banner-link">
                {focus ? '공고 살펴보기' : '맞춤 공고 찾기'}
                <ArrowRight size={15} />
              </span>
            </div>
            <DeadlineDial date={focus?.deadline} />
          </button>
          <section className="panel block">
            <div className="between">
              <h2>지원 현황</h2>
              <button className="sub-link" onClick={() => go('jobs')}>
                전체 보기
                <ChevronRight size={14} />
              </button>
            </div>
            <div className="metrics">
              {groups.map((g, i) => (
                <button key={g.name} onClick={() => go('jobs', { filter: g.name })}>
                  <span>
                    <i className={'bullet c' + i} />
                    {g.name}
                  </span>
                  <b>{jobs.filter((j) => g.stages.includes(j.stage)).length}</b>
                </button>
              ))}
            </div>
          </section>
          <section className="panel block">
            <div className="between">
              <h2>
                다가오는 마감 <span className="number">{due.length}</span>
              </h2>
              <button className="sub-link" onClick={() => go('planner')}>
                달력 보기
                <ChevronRight size={14} />
              </button>
            </div>
            <div className="rows">
              {due.slice(0, 5).map((j) => (
                <Row key={j.id} job={j} onClick={() => openJob(j.id)} />
              ))}
              {!due.length && <Empty>마감일을 등록하면 여기에 표시돼요.</Empty>}
            </div>
          </section>
        </div>
        <div className="stack">
          <section className="panel block routine-box">
            <div className="between">
              <h2>오늘의 루틴</h2>
              <button className="sub-link" onClick={() => go('planner')}>
                관리
                <ChevronRight size={14} />
              </button>
            </div>
            <div className="progress">
              <div>
                <b>{completed}</b> / {routines.length}개 완료
              </div>
              <div
                className="progressbar"
                role="progressbar"
                aria-label="오늘의 루틴 달성률"
                aria-valuenow={Math.round(progress * 100)}
              >
                <div style={{ width: progress * 100 + '%' }} />
              </div>
            </div>
            {routines.map((r) => {
              const done = r.done.includes(today)
              return (
                <button
                  className={'task ' + (done ? 'checked' : '')}
                  key={r.id}
                  aria-pressed={done}
                  onClick={() => {
                    patch({
                      routines: s.routines.map((x) =>
                        x !== r
                          ? x
                          : { ...x, done: done ? r.done.filter((d) => d !== today) : [...r.done, today] },
                      ),
                    })
                    if (!done && completed + 1 === routines.length) toast('오늘의 루틴을 모두 마쳤어요.')
                  }}
                >
                  <span className="tick">{done && <Check size={12} strokeWidth={3} />}</span>
                  <span>{r.title}</span>
                  <small>{r.time}</small>
                </button>
              )
            })}
            {!routines.length && (
              <button className="text-link" onClick={() => go('planner')}>
                루틴 만들기
                <Plus size={14} />
              </button>
            )}
          </section>
          <section className="panel block">
            <div className="between">
              <h2>
                오늘 일정 <span className="number">{events.length}</span>
              </h2>
              <button
                className="icon-btn"
                aria-label="오늘 일정 추가"
                onClick={() => go('planner', { date: today })}
              >
                <Plus size={17} />
              </button>
            </div>
            {events.map((e) => (
              <button
                className={'today-plan ' + (e.done ? 'finished' : '')}
                key={e.id}
                onClick={() => go('planner', { eventId: e.id })}
              >
                <Clock3 size={14} />
                <b>{e.time || '종일'}</b>
                {e.title}
              </button>
            ))}
            {!events.length && (
              <button className="no-plans" onClick={() => go('planner', { date: today })}>
                <CalendarDays size={20} />
                오늘은 등록한 일정이 없어요.
              </button>
            )}
          </section>
          <section className="panel shortcut-list">
            {[
              {
                icon: Search,
                title: '맞춤 공고',
                label: s.scan?.found.length
                  ? '새로 살펴볼 공고 ' + s.scan.found.length + '건'
                  : '내 조건에 맞는 공고 찾기',
                page: 'discover' as const,
              },
              {
                icon: Mic,
                title: '모의 면접',
                label: '이력서와 공고로 질문 연습하기',
                page: 'interview' as const,
              },
              {
                icon: Stars,
                title: 'AI 코치',
                label: '지원서와 경험에 관해 질문하기',
                page: 'chat' as const,
              },
            ].map((m) => (
              <button key={m.page} onClick={() => go(m.page)}>
                <span className={'tile ' + m.page}>
                  <m.icon size={18} />
                </span>
                <span className="stretch">
                  <b>{m.title}</b>
                  <small>{m.label}</small>
                </span>
                <ArrowUpRight size={15} />
              </button>
            ))}
          </section>
          {recent.length > 0 && (
            <section className="panel block">
              <h2>최근 문서</h2>
              {recent.map((d) => (
                <button className="today-plan" key={d.id} onClick={() => go('docs', { focusId: d.id })}>
                  <FileText size={16} />
                  {d.title}
                </button>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
