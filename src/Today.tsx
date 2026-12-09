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
} from 'lucide-react'
import { Mark } from './Company'
import { active, Empty, iso, nice, dday, sortJobs, Row, stages, type Tools } from './shared'

function Landscape() {
  return (
    <svg className="hills" viewBox="0 0 490 200" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
      <defs>
        <linearGradient id="moss" x1="0" x2="1" y1="0" y2="1">
          <stop stopColor="#77b29d" />
          <stop offset="1" stopColor="#509784" />
        </linearGradient>
        <linearGradient id="mint">
          <stop stopColor="#c4e9cb" />
          <stop offset="1" stopColor="#96d5af" />
        </linearGradient>
      </defs>
      <circle cx="343" cy="102" r="67" fill="#f5df95" />
      <path fill="#52947c" d="M90 200Q218 54 335 128Q406 179 490 79V200" />
      <path fill="url(#mint)" d="M98 200Q173 143 246 145Q335 145 397 108Q452 72 490 91V200Z" />
      <path fill="url(#moss)" d="M-5 200Q102 135 217 164Q311 186 400 151Q452 130 490 136V200Z" />
      <path fill="#246754" d="M194 200Q260 182 333 182Q394 180 490 140V200" />
      <path
        fill="#fbefbe"
        d="M365 129Q325 147 267 157Q235 162 275 171Q343 184 304 200H225Q310 184 240 172Q201 163 256 154Q324 145 365 129"
      />
      <g fill="#f7f7e9" opacity=".86">
        <path d="M155 77q2-9 11-8 5-13 17-9 7 2 8 9 9-1 13 8z" />
        <path d="M394 45q4-9 11-7 5-9 12-6 4 2 6 6 7-1 10 7z" />
      </g>
      <g stroke="#20594a" strokeWidth="2.4" strokeLinecap="round">
        <path d="M346 137v-34" />
        <path d="M363 130V89" />
      </g>
      <path fill="#f18453" d="M362 89l31 7-31 11z" />
      <path fill="#214f44" d="M346 102l-9 24h18z" />
      <g fill="#1e5748">
        <path d="M425 155l12-47 12 47zM450 148l10-34 10 34zM130 173l9-31 9 31z" />
      </g>
      <path
        d="M100 115C182 126 283 62 243 45S219 111 290 53"
        stroke="#ecfaf4"
        strokeWidth="1.4"
        strokeDasharray="4 5"
        fill="none"
      />
      <path d="M284 46l38-16-18 33-5-12z" fill="white" />
      <path d="M299 51l23-21-28 19 1 10z" fill="#9fd7be" />
    </svg>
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
            <Landscape />
            <div className="focus-content">
              <div className="focus-kicker">
                {focus?.deadline ? (
                  <>
                    <span>{dday(focus.deadline)}</span>
                    {nice(focus.deadline)} {focus.time} 마감
                  </>
                ) : focus ? (
                  '다음 지원을 준비해 보세요'
                ) : (
                  '오늘의 맞춤 공고'
                )}
              </div>
              <h2>
                {focus && <Mark job={focus} />}
                {focus?.company || '나와 맞는 팀을 찾아보세요'}
              </h2>
              <p>{focus?.role || '원하는 직무와 근무 조건으로 공고를 모아요.'}</p>
              <span className="banner-link">
                {focus ? '공고 살펴보기' : '맞춤 공고 찾기'}
                <ArrowRight size={15} />
              </span>
            </div>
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
              <div className="progressbar">
                <div style={{ width: progress * 100 + '%' }} />
              </div>
            </div>
            {routines.map((r) => {
              const done = r.done.includes(today)
              return (
                <button
                  className={'task ' + (done ? 'checked' : '')}
                  key={r.id}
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
