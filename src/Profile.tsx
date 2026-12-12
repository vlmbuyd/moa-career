import { useState } from 'react'
import { Save, FileText, ArrowUpRight } from 'lucide-react'
import { type Tools } from './shared'
import './preparation.css'
export default function Profile({ state, patch, toast, go }: Tools) {
  const [form, setForm] = useState(
      state.profile || { strengths: '', preferences: '', avoid: '', lessons: '' },
    ),
    [goal, setGoal] = useState(state.settings.goal)
  const docs = state.docs.filter((d) => !d.trashedAt),
    results = state.jobs.filter((j) => /합격|탈락|포기|철회/.test(j.stage)),
    interviews = state.interviews || []
  return (
    <div className="profile-page">
      <header className="page-head">
        <div>
          <h1>내 지원 기준</h1>
          <p className="muted">
            지원하고 싶은 환경과 실제 경험을 기록합니다. 맞춤 준비에 이 기준과 최신 자료를 함께 사용합니다.
          </p>
        </div>
        <button
          className="btn primary"
          onClick={() => {
            patch({
              profile: { ...form, updatedAt: new Date().toISOString() },
              settings: { ...state.settings, goal },
            })
            toast('지원 기준을 저장했어요. 다음 맞춤 초안부터 반영합니다.')
          }}
        >
          <Save size={15} />
          기준 저장
        </button>
      </header>
      <section className="panel profile-form">
        <label className="field">
          어떤 일을 하고 싶은가요?
          <textarea rows={4} value={goal} onChange={(e) => setGoal(e.target.value)} />
        </label>
        {(
          [
            ['strengths', '내가 직접 해 본 일과 강점', '역할, 판단한 이유와 확인한 결과를 적어 주세요.'],
            [
              'preferences',
              '중요하게 생각하는 팀 문화',
              '예: 프론트엔드 동료의 코드 리뷰, 제품 결정 참여, 출시 후 지표 확인',
            ],
            ['avoid', '피하고 싶은 조건', '예: SI와 파견, 주니어에게 리뷰 없이 맡기는 환경'],
            [
              'lessons',
              '지난 지원과 면접에서 배운 점',
              '피드백으로 확인한 점과 다음 지원에서 바꿀 내용을 적어 주세요.',
            ],
          ] as const
        ).map(([key, label, placeholder]) => (
          <label className="field" key={key}>
            {label}
            <textarea
              rows={3}
              value={form[key]}
              placeholder={placeholder}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            />
          </label>
        ))}
      </section>
      <section className="panel block">
        <h2>함께 참고하는 기록</h2>
        <div className="profile-counts">
          <button onClick={() => go('docs')}>
            <b>{docs.length}</b>자료
          </button>
          <button onClick={() => go('jobs', { filter: '결과 기록' })}>
            <b>{results.length}</b>지원 결과
          </button>
          <button onClick={() => go('interview')}>
            <b>{interviews.length}</b>외부 면접 기록
          </button>
        </div>
        <p className="muted">
          새 이력서와 자기소개서가 쌓이면 회사별 지원 준비에서 관련 자료를 다시 찾아 제안합니다. 사실과
          선호를 자동으로 확정하지 않으며, AI에 보낼 자료는 직접 고를 수 있습니다.
        </p>
        {docs
          .slice()
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, 4)
          .map((d) => (
            <button className="related" key={d.id} onClick={() => go('docs', { focusId: d.id })}>
              <FileText size={16} />
              {d.title}
              <ArrowUpRight size={14} />
            </button>
          ))}
      </section>
    </div>
  )
}
