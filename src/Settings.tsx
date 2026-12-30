import Select from './Select'
import {
  allProviders,
  apiProviders,
  cliProviders,
  providerNames,
  resolveProvider,
  type ApiProvider,
  type KeyStatus,
  type Provider,
} from './AIProvider'
import { TimeField } from './DateTimeField'
import { companyKey } from './Company'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Archive,
  Moon,
  ArrowRight,
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  KeyRound,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { call, err, type Tools } from './shared'
import type { Settings as Preferences } from './types'
import './settings.css'

type Connection = 'missing' | 'login' | 'unknown' | 'connected' | 'key'
const editLabels: Record<string, string> = {
  moa_create_job: '공고 등록',
  moa_update_job: '공고 수정',
  moa_update_profile: '지원 기준 수정',
  moa_create_document: '자료 만들기',
  moa_copy_document: '회사별 사본 만들기',
  moa_update_document: '자료 수정',
  moa_decide_recommendation: '추천 검토',
}
const connectionLabels = {
  key: 'CLI에 API 키 연결됨',
  missing: '미설치',
  login: '로그인 필요',
  unknown: '로그인 상태 확인 필요',
  connected: '로그인됨',
}
type Update = { status: string; message: string; version: string }
type Props = Tools & {
  meta: { version: string; root: string; login: boolean }
  update?: Update
  daruStatus?: string
  initial?: string
}
const tabs = [
  ['general', '일반', SlidersHorizontal],
  ['jobs', '맞춤 공고', Search],
  ['connect', '다루와 AI', Link2],
  ['library', '보관함', HardDrive],
] as const
type Tab = (typeof tabs)[number][0]
type Save = (delta: Partial<Preferences>) => void

function Toggle({
  label,
  checked,
  set,
  busy = false,
}: {
  label: string
  checked: boolean
  set: (v: boolean) => void
  busy?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      className="ms-switch"
      aria-checked={checked}
      aria-label={label}
      disabled={busy}
      onClick={() => set(!checked)}
    >
      <span />
    </button>
  )
}
function Section({
  icon: Icon,
  title,
  action,
  children,
}: {
  icon: LucideIcon
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="panel ms-box">
      <header>
        <h2>
          <Icon size={18} />
          {title}
        </h2>
        {action}
      </header>
      {children}
    </section>
  )
}
function Row({ name, children, action }: { name: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ms-row">
      <div className="ms-copy">
        <strong>{name}</strong>
        {children && <div>{children}</div>}
      </div>
      {action && <div className="ms-control">{action}</div>}
    </div>
  )
}
function Status({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span className={'ms-state' + (active ? ' is-ok' : '')}>
      <i />
      {children}
    </span>
  )
}
function ModelId({
  value,
  label,
  onSave,
}: {
  value: string
  label: string
  onSave: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const valid = !draft.trim() || /^[a-zA-Z0-9][a-zA-Z0-9._:/[\]-]{0,127}$/.test(draft.trim())
  const commit = () => {
    if (valid && draft.trim() !== value) onSave(draft.trim())
  }
  return (
    <span>
      <input
        aria-label={label}
        placeholder="CLI 기본 모델"
        value={draft}
        maxLength={128}
        aria-invalid={!valid}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
      {!valid && <small role="alert">공백 없이 모델 ID를 입력해 주세요.</small>}
    </span>
  )
}
type ModelInfo = { id: string; name: string }
const keyServices: Record<ApiProvider, { label: string; hint: string; billing: string }> = {
  xai: { label: 'xAI', hint: 'xai-로 시작하는 키', billing: 'xAI Console' },
  openai: { label: 'OpenAI', hint: 'sk-로 시작하는 키', billing: 'OpenAI' },
  gemini: { label: 'Gemini', hint: 'Google AI Studio 키', billing: 'Google AI Studio' },
  anthropic: { label: 'Anthropic', hint: 'sk-ant-로 시작하는 키', billing: 'Anthropic Console' },
}
function ApiKey({
  id,
  status,
  setStatus,
  model,
  saveModel,
  toast,
}: {
  id: ApiProvider
  status?: KeyStatus
  setStatus: (status: KeyStatus) => void
  model: string
  saveModel: (model: string) => void
  toast: (message: string) => void
}) {
  const service = keyServices[id]
  const name = providerNames[id]
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState('')
  const [list, setList] = useState<ModelInfo[]>()
  const act = async (task: string, action: () => Promise<void>) => {
    if (busy) return
    setBusy(task)
    try {
      await action()
    } catch (e) {
      toast(err(e))
    } finally {
      setBusy('')
    }
  }
  const entry = status?.[id]
  const saved = !!entry?.saved
  return (
    <Row
      name={name}
      action={
        saved ? (
          <div className="actions">
            {list ? (
              <Select aria-label={name + ' 모델'} value={model} onChange={(e) => saveModel(e.target.value)}>
                <option value="">최신 모델 자동 선택</option>
                {model && !list.some((m) => m.id === model) && <option value={model}>{model}</option>}
                {list.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            ) : (
              <button
                className="btn"
                disabled={!!busy}
                onClick={() =>
                  act('models', async () => {
                    setList(await window.moa.coach('api-models', { provider: id }))
                  })
                }
              >
                {busy === 'models' ? '불러오는 중…' : '모델 고르기'}
              </button>
            )}
            <button
              className="btn"
              aria-label={name + ' 키 지우기'}
              disabled={!!busy}
              onClick={() =>
                act('delete', async () => {
                  setStatus(await window.moa.coach('key-delete', { provider: id }))
                  setList(undefined)
                  toast('API 키를 지웠어요.')
                })
              }
            >
              키 지우기
            </button>
          </div>
        ) : (
          <form
            className="ms-key"
            onSubmit={(e) => {
              e.preventDefault()
              act('save', async () => {
                setStatus(await window.moa.coach('key-save', { provider: id, key }))
                setKey('')
                toast('API 키를 저장했어요.')
              })
            }}
          >
            <input
              type="password"
              aria-label={service.label + ' API 키'}
              placeholder={service.hint}
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <button className="btn" disabled={!!busy || !key.trim()}>
              {busy === 'save' ? '저장 중…' : '저장'}
            </button>
          </form>
        )
      }
    >
      <Status active={saved}>
        {!status ? '확인 중…' : saved ? '저장됨, 끝자리 ' + entry.hint : '저장하지 않음'}
      </Status>
      <span className="ms-model-hint">
        {saved && model
          ? '선택한 모델: ' + model
          : '사용한 만큼 ' + service.billing + ' 계정에 요금이 청구돼요.'}
      </span>
    </Row>
  )
}
function ApiKeys({
  prefs,
  save,
  toast,
}: {
  prefs: Preferences
  save: (provider: ApiProvider, model: string) => void
  toast: (message: string) => void
}) {
  const [status, setStatus] = useState<KeyStatus>()
  useEffect(() => {
    window.moa
      .coach('key-status')
      .then(setStatus)
      .catch(() => {})
  }, [])
  return (
    <Section icon={KeyRound} title="API 키로 연결하는 AI">
      <p className="ms-note">
        Grok, OpenAI, Gemini, Claude의 API 키를 저장하면 AI 코치, 지원 준비, 텍스트 면접과 이력서 작업실에서
        골라 쓸 수 있어요. 키는 이 컴퓨터의 키체인으로 암호화해 보관함 밖에 저장하고, 화면에는 끝 네 자리만
        보여요.
      </p>
      {apiProviders.map((id) => (
        <ApiKey
          key={id}
          id={id}
          status={status}
          setStatus={setStatus}
          model={prefs.aiModels?.[id] || ''}
          saveModel={(model) => save(id, model)}
          toast={toast}
        />
      ))}
    </Section>
  )
}
function PreferenceText({
  label,
  value,
  set,
  hint,
  rows = 2,
}: {
  label: string
  value: string
  set: (v: string) => void
  hint?: string
  rows?: number
}) {
  const [draft, update] = useState(value)
  const pending = useRef(false)
  const commit = () => {
    if (pending.current) {
      pending.current = false
      if (draft !== value) set(draft)
    }
  }
  const flush = useRef(commit)
  flush.current = commit
  useEffect(() => () => flush.current(), [])
  useEffect(() => {
    if (!pending.current) update(value)
  }, [value])
  useEffect(() => {
    if (!pending.current) return
    const timer = window.setTimeout(commit, 550)
    return () => window.clearTimeout(timer)
  }, [draft, value, set])
  return (
    <label className="ms-text">
      <span>{label}</span>
      <textarea
        rows={rows}
        value={draft}
        onChange={(e) => {
          pending.current = true
          update(e.target.value)
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') e.currentTarget.blur()
        }}
      />
      {hint && <small>{hint}</small>}
    </label>
  )
}

const providers: Record<string, string> = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby' }
function Sources({
  prefs,
  save,
  toast,
  hasWatchedCompanies,
}: {
  prefs: Preferences
  save: Save
  toast: Tools['toast']
  hasWatchedCompanies: boolean
}) {
  const feeds = prefs.feeds
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const [editing, edit] = useState<number | null>(null)
  const [removing, remove] = useState<number | null>(null)
  const [provider, choose] = useState('greenhouse'),
    [slug, key] = useState(''),
    [name, title] = useState('')
  const [warning, warn] = useState('')
  const begin = (index: number) => {
    const [source = 'greenhouse', id = '', company = ''] =
      feeds[index]?.split(':').map((v) => v.trim()) || []
    choose(source)
    key(id)
    title(company)
    edit(index)
    remove(null)
    warn('')
  }
  function submit() {
    const id = slug.trim(),
      company = name.trim()
    if (editing === null) return
    if (!/^[-_a-zA-Z0-9]+$/.test(id) || !company || company.includes(':'))
      return warn(
        '공고판 ID에는 영문, 숫자, 붙임표, 밑줄만 사용할 수 있어요. 회사 이름에서는 콜론을 빼 주세요.',
      )
    if (
      feeds.some(
        (f, i) =>
          i !== editing &&
          f.split(':').slice(0, 2).join(':').toLowerCase() === (provider + ':' + id).toLowerCase(),
      )
    )
      return warn('이미 등록한 공고판이에요.')
    const next = [...feeds]
    next[editing] = [provider, id, company].join(':')
    save({ feeds: next.join('\n') })
    edit(null)
    toast('채용 목록을 저장했어요.')
  }
  return (
    <Section
      icon={Link2}
      title={'채용 목록 ' + feeds.length + '개'}
      action={
        editing === null &&
        feeds.length < 25 && (
          <button className="btn" onClick={() => begin(feeds.length)}>
            <Plus size={15} />
            목록 추가
          </button>
        )
      }
    >
      {feeds.map((line, i) => {
        const [source, id, company] = line.split(':').map((x) => x.trim())
        return (
          <div className="ms-source" key={line + i}>
            <b>{company}</b>
            <span>{providers[source] || source}</span>
            <code>{id}</code>
            {removing === i ? (
              <div className="actions">
                <button className="text-link" onClick={() => remove(null)}>
                  취소
                </button>
                <button
                  className="btn ms-danger"
                  onClick={() => {
                    const next = feeds.filter((_, n) => n !== i)
                    save(
                      next.length || hasWatchedCompanies
                        ? { feeds: next.join('\n') }
                        : { feeds: '', auto: false },
                    )
                    remove(null)
                    toast(
                      next.length || hasWatchedCompanies
                        ? '목록에서 제외했어요.'
                        : '마지막 목록을 제외하고 자동 검색을 껐어요.',
                    )
                  }}
                >
                  목록에서 제외
                </button>
              </div>
            ) : (
              <div className="actions">
                <button className="icon-btn" aria-label={company + ' 수정'} onClick={() => begin(i)}>
                  <Pencil size={14} />
                </button>
                <button
                  className="icon-btn"
                  aria-label={company + ' 제외'}
                  onClick={() => {
                    edit(null)
                    remove(i)
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            )}
          </div>
        )
      })}
      {editing !== null && (
        <form
          className="ms-add"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <label>
            채용 서비스
            <Select value={provider} onChange={(e) => choose(e.target.value)}>
              {Object.entries(providers).map(([id, item]) => (
                <option key={id} value={id}>
                  {item}
                </option>
              ))}
            </Select>
          </label>
          <label>
            공고판 ID
            <input
              value={slug}
              placeholder="daangn"
              autoFocus
              onChange={(e) => key(e.target.value)}
              required
            />
          </label>
          <label>
            회사 이름
            <input value={name} placeholder="당근" onChange={(e) => title(e.target.value)} required />
          </label>
          <button className="btn primary" type="submit">
            <Check size={15} />
            저장
          </button>
          <button type="button" className="icon-btn" aria-label="편집 취소" onClick={() => edit(null)}>
            <X size={17} />
          </button>
          {warning && (
            <div className="ms-error" role="alert">
              {warning}
            </div>
          )}
        </form>
      )}
      <p className="ms-note">
        Greenhouse, Lever, Ashby의 공개 공고판을 최대 25개까지 등록할 수 있어요. 예를 들어
        jobs.lever.co/zoyi의 공고판 ID는 zoyi예요.
      </p>
    </Section>
  )
}

export default function Settings({ state, patch, go, toast, meta, update, daruStatus, initial }: Props) {
  const [tab, select] = useState<Tab>(() => tabs.find((t) => t[0] === initial)?.[0] || 'general')
  const [login, setLogin] = useState(meta.login)
  const [busy, setBusy] = useState<Record<string, boolean>>({})
  const [latest, setLatest] = useState<Update | undefined>(update)
  const [daru, setDaru] = useState<boolean>()
  const [models, setModels] = useState<Record<Provider, Connection>>()
  const [watchForm, setWatchForm] = useState(false)
  const [watchName, setWatchName] = useState('')
  const [watchURL, setWatchURL] = useState('')
  const watched = new Map(
    state.jobs.filter((j) => !j.archived).map((j) => [companyKey(j.company), j.company]),
  )
  for (const [key, value] of Object.entries(state.companies || {}))
    if (value.careers) watched.set(key, value.name || watched.get(key) || key.replace(/^org:/, ''))
  function saveWatch(e: React.FormEvent) {
    e.preventDefault()
    try {
      const url = new URL(watchURL.trim())
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        !url.hostname.includes('.') ||
        !watchName.trim()
      )
        throw Error()
      const key = companyKey(watchName)
      patch({
        companies: {
          ...state.companies,
          [key]: { ...state.companies?.[key], name: watchName.trim(), careers: url.href },
        },
      })
      setWatchForm(false)
      setWatchName('')
      setWatchURL('')
      toast('관심 기업을 등록했어요. 다음 확인부터 채용 페이지를 함께 읽어요.')
    } catch {
      toast('기업명과 공개된 https:// 채용 페이지 주소를 입력해 주세요.')
    }
  }
  const prefs = state.settings
  const current = useRef(prefs)
  current.current = prefs
  const save: Save = (delta) => {
    current.current = { ...current.current, ...delta }
    patch({ settings: current.current })
  }
  useEffect(() => {
    setLatest(update)
  }, [update])
  useEffect(() => {
    let mounted = true
    call('init')
      .then((result) => {
        if (mounted) setLogin(result.login)
      })
      .catch(() => {})
    window.moa
      .daru('status')
      .then((result) => {
        if (mounted) setDaru(result.available)
      })
      .catch(() => {
        if (mounted) setDaru(false)
      })
    window.moa
      .coach('connections')
      .then((result) => {
        if (mounted) setModels(result)
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [])
  const run = async (task: string, action: () => Promise<void>) => {
    if (busy[task]) return
    setBusy((prev) => ({ ...prev, [task]: true }))
    try {
      await action()
    } catch (e) {
      toast(err(e))
    } finally {
      setBusy((prev) => ({ ...prev, [task]: false }))
    }
  }
  const changeLogin = (enabled: boolean) =>
    run('login', async () => {
      const actual = !!(await call('login', { enabled }))
      setLogin(actual)
      save({ login: actual })
      if (enabled !== actual) toast('시스템 설정에서 모아의 로그인 항목을 확인해 주세요.')
    })
  const scan = () =>
    run('scan', async () => {
      const result = await call('scan')
      toast(result.message)
      go('discover')
    })
  const check = () =>
    run('update', async () => {
      try {
        setLatest(await call('update'))
      } catch (e) {
        setLatest({ version: meta.version, status: 'error', message: err(e) })
      }
    })
  const monitor = () =>
    run('daru', async () => {
      const status = await window.moa.daru('status')
      setDaru(status.available)
      if (!status.available) throw Error('응용 프로그램 폴더에 Daru.app을 설치해 주세요.')

      toast(
        prefs.daru
          ? '다루가 설치되어 있고 채용 마감 연동이 켜져 있어요.'
          : '다루가 설치되어 있어요. 위에서 채용 마감 연동을 켤 수 있어요.',
      )
    })
  const hasWatchedCompanies =
    prefs.watchCompanies !== false &&
    (state.jobs.some((j) => !j.archived && j.company) || Object.values(state.companies || {}).some(Boolean))
  const showSource =
    (!!prefs.feeds.trim() || hasWatchedCompanies) && prefs.include.split(',').some((word) => word.trim())
  return (
    <div className="moa-settings">
      <header className="page-head">
        <div>
          <h1>설정</h1>
          <p className="muted">변경한 설정은 이 Mac에 저장돼요.</p>
        </div>
        <span className="ms-ver">Moa {meta.version}</span>
      </header>
      <nav className="ms-tabs" aria-label="설정 항목">
        {tabs.map(([key, label, Icon]) => (
          <button key={key} aria-current={key === tab ? 'page' : undefined} onClick={() => select(key)}>
            <Icon size={16} />
            {label}
          </button>
        ))}
      </nav>
      {tab === 'general' && (
        <>
          <Section icon={Moon} title="화면">
            <Row
              name="테마"
              action={
                <Select
                  aria-label="테마"
                  value={prefs.theme || 'light'}
                  onChange={(e) => save({ theme: e.target.value as Preferences['theme'] })}
                >
                  <option value="light">라이트</option>
                  <option value="dark">다크</option>
                  <option value="system">시스템 설정</option>
                </Select>
              }
            >
              기본 테마는 라이트예요. 다크 모드나 시스템 설정으로 바꿀 수 있어요.
            </Row>
          </Section>
          <Section
            icon={Bell}
            title="알림과 시작"
            action={
              <button className="text-link" onClick={() => go('planner')}>
                지원 일정
                <ChevronRight size={15} />
              </button>
            }
          >
            <Row
              name="마감과 일정 알림"
              action={
                <Toggle
                  label="마감과 일정 알림"
                  checked={prefs.notify}
                  set={(notify) => save({ notify })}
                />
              }
            >
              {prefs.daru
                ? '채용 마감은 다루에서 알려 드려요. 모아에서는 직접 등록한 일정의 알림을 받을 수 있어요.'
                : '지원 마감 3일 전과 하루 전, 당일 오전 9시에 알려 드려요. 마감 시각을 등록하면 한 시간 전에도 알려 드려요.'}
            </Row>
            {prefs.notify && (
              <Row
                name="알림 확인"
                action={
                  <button
                    className="btn"
                    onClick={() =>
                      run('notify', async () => {
                        await call('notify')
                        toast('알림이 보이지 않으면 시스템 설정에서 모아의 알림을 허용해 주세요.')
                      })
                    }
                  >
                    테스트 알림 보내기
                  </button>
                }
              >
                새 맞춤 공고도 알려 드려요. 알림에 회사 이름과 일정 제목이 표시될 수 있어요.
              </Row>
            )}
            <Row
              name="Mac에 로그인할 때 모아 시작"
              action={
                <Toggle label="로그인할 때 모아 시작" checked={login} set={changeLogin} busy={busy.login} />
              }
            >
              창을 닫아도 모아는 백그라운드에서 실행돼요. 앱을 종료하면 알림과 자동 검색이 멈춰요.
            </Row>
          </Section>
          <Section icon={Download} title="소프트웨어 업데이트">
            <Row
              name="자동 업데이트"
              action={
                <Toggle
                  label="자동 업데이트"
                  checked={prefs.updates}
                  set={(updates) => {
                    if (!updates) setLatest(undefined)
                    save({ updates })
                  }}
                />
              }
            >
              12시간마다 GitHub 릴리스를 확인해요. 새 버전은 서명을 검증한 뒤 앱을 종료할 때 설치해요.
            </Row>
            <Row
              name={'현재 버전 ' + meta.version}
              action={
                latest?.status === 'ready' ? (
                  <button className="btn primary" onClick={() => run('restart', () => call('restart'))}>
                    <RefreshCw size={15} />
                    설치하고 다시 열기
                  </button>
                ) : (
                  <button className="btn" disabled={busy.update} onClick={check}>
                    <RefreshCw size={15} />
                    {busy.update ? '확인 중…' : '업데이트 확인'}
                  </button>
                )
              }
            >
              <span role="status" className={latest?.status === 'error' ? 'ms-error' : ''}>
                {latest?.message || '새 버전을 받기 전에 앱 서명을 확인해요.'}
              </span>
            </Row>
          </Section>
        </>
      )}
      {tab === 'jobs' && (
        <>
          <Section
            icon={Search}
            title="맞춤 공고 검색"
            action={
              <button
                className="btn"
                disabled={busy.scan}
                onClick={() =>
                  showSource ? scan() : toast('직무 키워드와 채용 목록을 먼저 등록해 주세요.')
                }
              >
                <RefreshCw size={15} />
                {busy.scan ? '검색 중…' : '새 공고 불러오기'}
              </button>
            }
          >
            <Row
              name="회사 공식 정보 매일 갱신"
              action={
                <Toggle
                  label="회사 공식 정보 매일 갱신"
                  checked={prefs.researchAuto !== false}
                  set={(researchAuto) => save({ researchAuto })}
                />
              }
            >
              공고 자동 수집을 켜 두면 관심 회사의 공식 소개를 하루마다 갱신해요. AI를 이용한 문화와 공개
              평판 조사는 회사 정보에서 직접 실행할 수 있어요.
            </Row>
            <Row
              name="새 공고 주기적으로 확인"
              action={
                <div className="actions">
                  {prefs.auto && (
                    <Select
                      aria-label="공고 확인 간격"
                      value={prefs.scanInterval || 60}
                      onChange={(e) => save({ scanInterval: Number(e.target.value) })}
                    >
                      <option value={15}>15분마다</option>
                      <option value={30}>30분마다</option>
                      <option value={60}>1시간마다</option>
                      <option value={180}>3시간마다</option>
                      <option value={360}>6시간마다</option>
                      <option value={1440}>하루 한 번</option>
                    </Select>
                  )}
                  <Toggle
                    label="새 공고 주기적으로 확인"
                    checked={prefs.auto}
                    set={(auto) =>
                      auto && !showSource
                        ? toast('직무 키워드와 채용 목록을 먼저 등록해 주세요.')
                        : save({ auto })
                    }
                  />
                </div>
              }
            >
              앱 실행 시와 선택한 간격마다 확인해요. Mac이 잠들어 있으면 깨어난 뒤 밀린 확인을 진행해요. 새
              공고는 맞춤 공고와 알림으로 알려 드려요.
            </Row>
            {prefs.auto && (
              <Row
                name="하루 한 번 수집 결과 알림"
                action={
                  <div className="actions">
                    <TimeField
                      aria-label="수집 결과 알림 시각"
                      value={prefs.scanTime}
                      onChange={(e) => {
                        if (/^\d\d:\d\d$/.test(e.target.value)) save({ scanTime: e.target.value })
                      }}
                    />
                    <Toggle
                      label="하루 한 번 수집 결과 알림"
                      checked={prefs.scanReport !== false}
                      set={(scanReport) => save({ scanReport })}
                    />
                  </div>
                }
              >
                정한 시각이 지나면 확인한 채용 페이지 수와 새 공고를 모아 알려 드려요. 새 공고가 없는 날에도
                알려요. 확인 간격을 하루 한 번으로 고르면 이 시각에 수집해요.
                {!prefs.notify && ' 지금은 일반 설정의 알림이 꺼져 있어요.'}
              </Row>
            )}
            <Row
              name="등록한 회사도 계속 확인"
              action={
                <Toggle
                  label="등록한 회사의 채용 페이지 확인"
                  checked={prefs.watchCompanies !== false}
                  set={(watchCompanies) => save({ watchCompanies })}
                />
              }
            >
              지원 관리에 등록한 회사의 채용 페이지도 함께 확인해요. 회사 링크는 공고 수정에서 바꿀 수
              있어요.
            </Row>
            {state.scan && (
              <p className="ms-note">
                최근 검색　
                {new Date(state.scan.at).toLocaleString('ko-KR', {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                　{state.scan.message}
              </p>
            )}
          </Section>
          <Section icon={SlidersHorizontal} title="직무와 근무 조건">
            <div className="ms-fields">
              <PreferenceText
                label="희망 조건"
                value={prefs.goal}
                set={(goal) => save({ goal })}
                hint="AI 코치와 면접에서 ‘희망 조건 포함’을 선택하면 이 내용을 함께 보내요."
              />
              <PreferenceText
                label="공고 제목에 포함할 직무"
                value={prefs.include}
                set={(include) => save({ include })}
                hint="쉼표로 구분한 단어가 하나라도 제목에 있으면 검토해요. 주니어 React 또는 Next.js 웹 직무를 찾아요."
              />
              <PreferenceText
                label="제목에서 제외할 단어"
                value={prefs.exclude}
                set={(exclude) => save({ exclude })}
                hint="시니어 직무와 2년 이상 경력이 필수인 공고는 기본으로 걸러요."
              />
              <PreferenceText
                label="공고 본문에서 찾을 조건"
                value={prefs.prefer}
                set={(prefer) => save({ prefer })}
                hint="코드 리뷰, 멘토링, 사용자 피드백 같은 표현을 찾으면 추천 이유에 표시해요."
              />
            </div>
          </Section>
          <Section
            icon={Search}
            title={'계속 확인할 회사 ' + watched.size + '곳'}
            action={
              <button className="btn" onClick={() => setWatchForm(!watchForm)}>
                <Plus size={15} />
                회사 추가
              </button>
            }
          >
            <p className="ms-note">
              지원 관리의 회사와 아래에서 추가한 회사의 신규 공고를 함께 찾아요. 채용 페이지 주소만 있으면
              등록할 수 있어요.
            </p>
            {watchForm && (
              <form className="watch-form" onSubmit={saveWatch}>
                <label className="field">
                  기업명
                  <input
                    required
                    value={watchName}
                    onChange={(e) => setWatchName(e.target.value)}
                    placeholder="회사 이름"
                  />
                </label>
                <label className="field">
                  채용 페이지
                  <input
                    required
                    type="url"
                    value={watchURL}
                    onChange={(e) => setWatchURL(e.target.value)}
                    placeholder="https://"
                  />
                </label>
                <button className="btn primary">등록</button>
              </form>
            )}
            <div className="watch-companies">
              {[...watched].map(([key, name]) => (
                <button
                  className="btn"
                  key={key}
                  onClick={() => {
                    setWatchName(name)
                    setWatchURL(state.companies?.[key]?.careers || '')
                    setWatchForm(true)
                  }}
                >
                  {name}
                  <Pencil size={12} />
                </button>
              ))}
            </div>
          </Section>
          <details className="advanced-sources">
            <summary>외부 채용 서비스 설정</summary>
            <Sources prefs={prefs} save={save} toast={toast} hasWatchedCompanies={hasWatchedCompanies} />
          </details>
        </>
      )}
      {tab === 'connect' && (
        <>
          <Section
            icon={CalendarDays}
            title="다루 일정"
            action={
              daru !== undefined && <Status active={daru}>{daru ? '설치됨' : '설치 확인 필요'}</Status>
            }
          >
            <Row
              name="채용 마감을 다루에 연결하기"
              action={
                <Toggle
                  label="채용 마감을 다루에 연결하기"
                  checked={prefs.daru}
                  set={(daru) => save({ daru })}
                />
              }
            >
              다루 0.23.0부터 15분마다 관심 공고와 작성 중인 공고의 마감을 확인해요. 앞으로 7일 이내인
              마감을 연결하며, 다루 0.24.0부터 3일 전과 당일에 알림을 받을 수 있어요.
            </Row>
            <Row
              name="다루로 일정 보내기"
              action={
                <div className="actions">
                  <button className="btn" disabled={busy.daru} onClick={monitor}>
                    {busy.daru ? '확인 중…' : '연결 확인'}
                  </button>
                  <button className="btn" onClick={() => go('planner')}>
                    일정 보기
                    <ArrowRight size={14} />
                  </button>
                </div>
              }
            >
              일정 화면에서 보낼 항목을 선택해요. 시간이 겹치면 저장하기 전에 알려 드려요.
              {prefs.daru && daruStatus && (
                <span className="ms-feedback" role="status">
                  {daruStatus}
                </span>
              )}
            </Row>
          </Section>
          <Section
            icon={Sparkles}
            title="AI 코치와 모의 면접"
            action={
              <button className="text-link" onClick={() => go('chat')}>
                AI 코치 열기
                <ChevronRight size={15} />
              </button>
            }
          >
            <Row
              name="기본 AI 연결"
              action={
                <Select
                  aria-label="기본 AI 연결"
                  value={resolveProvider(undefined, prefs)}
                  onChange={(e) => save({ aiProvider: e.target.value as Provider })}
                >
                  {allProviders.map((id) => (
                    <option key={id} value={id}>
                      {providerNames[id]}
                    </option>
                  ))}
                </Select>
              }
            >
              채팅, 지원 준비, 회사 조사와 텍스트 면접에서 먼저 사용할 AI를 선택하세요. 각 화면에서 이번
              요청의 연결을 바꿀 수 있어요.
            </Row>
            {cliProviders.map((id) => (
              <Row
                key={id}
                name={providerNames[id]}
                action={
                  <label className="ms-model-edit">
                    모델 ID
                    <ModelId
                      key={id}
                      value={prefs.aiModels?.[id] || ''}
                      label={providerNames[id] + ' 모델 ID'}
                      onSave={(model) => save({ aiModels: { ...current.current.aiModels, [id]: model } })}
                    />
                  </label>
                }
              >
                <Status active={models?.[id] === 'connected'}>
                  {models ? connectionLabels[models[id]] : '확인 중…'}
                </Status>
                <span className="ms-model-hint">
                  터미널 연결 명령 <code>{id === 'codex' ? 'codex login' : 'claude auth login'}</code>
                </span>
              </Row>
            ))}
            <Row
              name="구독 계정과 모델"
              action={
                <button
                  className="btn"
                  disabled={busy.ai}
                  onClick={() =>
                    run('ai', async () => {
                      setModels(await window.moa.coach('connections'))
                    })
                  }
                >
                  {busy.ai ? '확인 중…' : '로그인 상태 확인'}
                </button>
              }
            >
              설치한 CLI의 로그인을 사용해요. 모델 ID를 비우면 CLI가 모델을 선택해요. 질문과 선택한 자료는
              해당 서비스에 전송돼요.
            </Row>
            <Row
              name="외부 AI에 모아 연결하기"
              action={
                <button
                  className="btn"
                  onClick={() =>
                    run('mcp', async () => {
                      await call('mcp')
                      toast('MCP 설정을 복사했어요. 연결할 앱의 MCP 설정에 붙여 넣으세요.')
                    })
                  }
                >
                  <Copy size={15} />
                  MCP 설정 복사
                </button>
              }
            >
              로컬 MCP 서버를 추가할 수 있는 앱이면 어떤 AI든 연결돼요. 연결한 AI가 공고와 내 지원 기준을
              수정하거나 자료에 새 버전을 추가할 수 있어요. 자료 원문에는 연락처가 포함될 수 있어요.
            </Row>
            {!!state.mcpChanges?.length && (
              <details className="ms-mcp-history">
                <summary>외부 AI 편집 기록</summary>
                <ul>
                  {state.mcpChanges.slice(0, 30).map((entry) => (
                    <li key={entry.requestId}>
                      <strong>
                        {editLabels[entry.action] || entry.action} ·{' '}
                        {entry.status === 'blocked' ? '미반영' : '반영됨'}
                      </strong>
                      <span>
                        {entry.source} · {new Date(entry.at).toLocaleString('ko-KR')}
                      </span>
                      {entry.message && <span>{entry.message}</span>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Section>
          <ApiKeys
            prefs={prefs}
            save={(id, model) => save({ aiModels: { ...current.current.aiModels, [id]: model } })}
            toast={toast}
          />
        </>
      )}
      {tab === 'library' && (
        <>
          <Section icon={FolderOpen} title="내 Mac의 보관함">
            <Row
              name="저장 위치"
              action={
                <button
                  className="btn"
                  onClick={() =>
                    run('folder', async () => {
                      const message = await call('folder')
                      if (message) throw Error(message)
                    })
                  }
                >
                  <FolderOpen size={15} />
                  Finder에서 열기
                </button>
              }
            >
              <code className="ms-path">{meta.root}</code>
            </Row>
            <Row
              name="보관함 전체 백업"
              action={
                <button
                  className="btn primary"
                  disabled={busy.backup}
                  onClick={() =>
                    run('backup', async () => {
                      if (await call('backup')) toast('선택한 폴더에 모아 보관함을 백업했어요.')
                    })
                  }
                >
                  <Archive size={15} />
                  {busy.backup ? '복사 중…' : '백업 폴더 선택'}
                </button>
              }
            >
              문서의 모든 버전과 첨부 파일, 공고, 일정, 면접과 대화 기록을 복사해요. 백업에는 개인 정보가
              포함되니 나만 볼 수 있는 폴더를 골라 주세요.
            </Row>
          </Section>
          <Section icon={ShieldCheck} title="개인 자료 관리">
            <Row name="로컬 저장과 자동 백업">
              모아는 개인 자료를 GitHub에 올리지 않아요. 앱을 시작할 때 하루 한 번 기록 파일을 복사하고 최근
              30개를 보관해요. 첨부 파일까지 보관하려면 전체 백업을 사용하세요.
            </Row>
            <Row
              name="외부 서비스 연결"
              action={
                <button className="text-link" onClick={() => select('connect')}>
                  연동 설정
                  <ChevronRight size={15} />
                </button>
              }
            >
              연결한 AI가 읽은 자료는 서비스에 전달될 수 있어요. 다루에는 임박한 채용 마감과 직접 보낼
              일정을 구분해요.
            </Row>
          </Section>
        </>
      )}
    </div>
  )
}
