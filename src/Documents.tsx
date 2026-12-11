import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArchiveRestore,
  Bold,
  ChevronLeft,
  Code2,
  Columns2,
  Eye,
  FileDown,
  Heading2,
  Image as ImageIcon,
  Link2,
  List,
  Paperclip,
  Pencil,
  ZoomIn,
  ZoomOut,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  BriefcaseBusiness,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  Download,
  FileText,
  Files,
  FolderOpen,
  History,
  Layers3,
  LockKeyhole,
  NotebookPen,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { Doc, Job, Version } from './types'
import Markdown from './Markdown'
import './documents.css'
import { Mark } from './Company'

type Props = {
  docs: Doc[]
  jobs: Job[]
  onChange: (docs: Doc[]) => void
  toast: (msg: string) => void
  focusId?: string
  jobId?: string
  kind?: string
}
type Draft = {
  title: string
  kind: string
  text: string
  jobId: string
  note: string
  file?: string
  base?: string
  warning?: string
  sha256?: string
  pendingImport?: Incoming
}
type Incoming = { title: string; file: string; text: string; warning?: string; sha256?: string }
type Batch = { files: Incoming[]; errors: string[] }
type Display = 'edit' | 'preview' | 'split' | 'original'
const ext = (file?: string) => file?.split('.').at(-1)?.toLowerCase() || ''
const visual = (file?: string) => ['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(ext(file))
const preferred = (file?: string, text = ''): Display =>
  visual(file)
    ? 'original'
    : /^(?:#{1,6} |[-*>] |\d+\. |[|]|```)|\*\*.+?\*\*|\[.+?\]\(/m.test(text)
      ? 'preview'
      : 'edit'

const templates = [
  {
    kind: '이력서',
    icon: FileText,
    help: '소개, 기술과 프로젝트',
    text: '## 소개\n\n\n## 기술\n\n\n## 프로젝트\n\n\n## 교육과 경력\n\n',
  },
  {
    kind: '자기소개서',
    icon: NotebookPen,
    help: '문항과 답변',
    text: '## 지원 동기\n\n\n## 직무와 관련된 경험\n\n\n## 입사 후 하고 싶은 일\n\n',
  },
  {
    kind: '포트폴리오',
    icon: Layers3,
    help: '프로젝트별 기여와 결과',
    text: '## 프로젝트 소개\n\n\n## 기간과 역할\n\n\n## 문제를 발견한 과정\n\n\n## 선택과 이유\n\n\n## 결과와 한계\n\n\n## 참고 링크\n\n',
  },
  {
    kind: '경험',
    icon: BookOpen,
    help: '문제, 선택과 배운 점',
    text: '## 언제 어떤 문제를 발견했나요?\n\n\n## 내 역할은 무엇이었나요?\n\n\n## 어떤 대안을 검토하고 무엇을 선택했나요?\n\n\n## 결과를 어떻게 확인했나요?\n\n\n## 다시 한다면 무엇을 바꾸고 싶나요?\n\n',
  },
  { kind: '기타', icon: Files, help: '메모와 참고 파일', text: '' },
]
const shortDate = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' })
const longDate = new Intl.DateTimeFormat('ko-KR', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const dateOf = (iso: string, time = false) =>
  Number.isFinite(Date.parse(iso)) ? (time ? longDate : shortDate).format(new Date(iso)) : ''
const uid = () => crypto.randomUUID()
const inferKind = (name: string) => {
  if (/자기소개|자소서|cover[ _-]?letter/i.test(name)) return '자기소개서'
  if (/포트폴리오|portfolio/i.test(name)) return '포트폴리오'
  if (/활동|회고|경험|학습[ _-]?기록|retrospective/i.test(name)) return '경험'
  if (/이력서|resume|\bcv\b/i.test(name)) return '이력서'
  return '기타'
}
const origin = (id?: string) => (id ? 'moa:document:' + id : 'moa:document:new')
const readDraft = (id?: string): Draft | null => {
  try {
    return JSON.parse(localStorage.getItem(origin(id)) || 'null')
  } catch {
    return null
  }
}
const clearDraft = (id?: string) => {
  try {
    localStorage.removeItem(origin(id))
  } catch {
    /* The saved version is authoritative. */
  }
}
const isLocked = (doc: Doc, jobs: Job[]) =>
  doc.locked ||
  (['이력서', '자기소개서', '포트폴리오'].includes(doc.kind) &&
    ['지원 완료', '과제', '면접', '합격', '불합격'].includes(
      jobs.find((j) => j.id === doc.jobId)?.stage || '',
    ))
const jobName = (j: Job) => [j.company, j.role].filter(Boolean).join(' / ')
const draftOf = (doc?: Doc, kind = '이력서', jobId = ''): Draft => ({
  title: doc?.title || '',
  kind: doc?.kind || kind,
  text: doc?.versions.at(-1)?.text || '',
  jobId: doc?.jobId || jobId,
  note: '',
  base: doc?.versions.at(-1)?.id,
})
const message = (e: unknown) =>
  String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )

function Changes({ before, after }: { before: string; after: string }) {
  const lines = useMemo(() => {
    const a = before.split('\n'),
      b = after.split('\n')
    const result: [string, string][] = []
    let i = 0,
      j = 0
    // Cap quadratic work for unusually long imports. Unchanged edges still collapse.
    if ((a.length + 1) * (b.length + 1) > 500000) {
      while (i < a.length && a[i] === b[i]) i++
      let tail = 0
      while (i + tail < Math.min(a.length, b.length) && a.at(-1 - tail) === b.at(-1 - tail)) tail++
      a.slice(i, a.length - tail).forEach((s) => result.push(['-', s]))
      b.slice(i, b.length - tail).forEach((s) => result.push(['+', s]))
      return result
    }
    const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
    for (i = a.length - 1; i >= 0; i--)
      for (j = b.length - 1; j >= 0; j--) {
        lcs[i][j] = a[i] === b[j] ? 1 + lcs[i + 1][j + 1] : Math.max(lcs[i + 1][j], lcs[i][j + 1])
      }
    i = j = 0
    while (i < a.length || j < b.length) {
      if (i < a.length && a[i] === b[j]) {
        i++
        j++
      } else if (j === b.length || (i < a.length && lcs[i + 1][j] >= lcs[i][j + 1]))
        result.push(['-', a[i++]])
      else result.push(['+', b[j++]])
    }
    return result
  }, [before, after])
  return (
    <div className="mdoc-changes">
      {lines.length === 0 ? (
        <p>본문이 같아요.</p>
      ) : (
        <>
          {lines.slice(0, 500).map(([op, line], i) => (
            <div key={i} data-op={op}>
              <span>{op}</span>
              <span>{line || ' '}</span>
            </div>
          ))}
          {lines.length > 500 && <p>변경된 부분 중 처음 500줄을 표시했어요.</p>}
        </>
      )}
    </div>
  )
}

export default function Documents(props: Props) {
  const { docs, jobs, onChange, toast, focusId, kind, jobId } = props
  const [active, setActive] = useState<string | null>(focusId || null)
  const [filter, setFilter] = useState(kind || '')
  const [company, setCompany] = useState(jobId || '')
  const [trash, setTrash] = useState(false)
  const [search, setSearch] = useState('')
  const [start, setStart] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [report, setReport] = useState<string[]>([])
  const latest = useRef(docs)
  latest.current = docs
  useEffect(() => {
    setActive(focusId || null)
    setCompany(jobId || '')
    setFilter(kind || '')
    setTrash(false)
    setSearch('')
  }, [focusId, jobId, kind])
  const doc = docs.find((d) => d.id === active)
  const visible = docs
    .filter(
      (d) =>
        Boolean(d.trashedAt) === trash &&
        (!filter || d.kind === filter) &&
        (!company || (company === 'original' ? !d.jobId : company === d.jobId)) &&
        (!search.trim() ||
          [d.title, d.versions.at(-1)?.text, jobs.find((j) => j.id === d.jobId)?.company]
            .join(' ')
            .toLowerCase()
            .includes(search.toLowerCase().trim())),
    )
    .sort((a, b) => (b.trashedAt || b.updatedAt).localeCompare(a.trashedAt || a.updatedAt))
  const draft = readDraft()
  const openNew = (template?: (typeof templates)[number]) => {
    if (draft) {
      setStart(draft)
      setActive('new')
      return
    }
    const data = draftOf(
      undefined,
      template?.kind || filter || '이력서',
      company === 'original' ? '' : company,
    )
    setStart({ ...data, text: template?.text || '' })
    setActive('new')
  }
  const importFile = async (dropped?: File[]) => {
    if (busy || trash) return
    setBusy(true)
    setReport([])
    try {
      const batch: Batch | null = await (dropped
        ? window.moa.dropDocuments(dropped)
        : window.moa.doc('import-many'))
      if (!batch) return
      const at = new Date().toISOString()
      const added = batch.files.map((file): Doc => {
        const entry: Doc = {
          id: uid(),
          title: file.title,
          kind: filter || inferKind(file.title),
          updatedAt: at,
          jobId: company === 'original' ? undefined : company || undefined,
          versions: [
            {
              id: uid(),
              createdAt: at,
              file: file.file,
              text: file.text,
              sha256: file.sha256,
              label: '파일 가져오기',
            },
          ],
        }
        if (isLocked(entry, jobs)) entry.locked = true
        return entry
      })
      const warnings = batch.files.flatMap((f) => (f.warning ? [f.title + ' — ' + f.warning] : []))
      setReport([...batch.errors, ...warnings])
      if (!added.length) {
        toast('파일을 가져오지 못했어요. 아래 안내를 확인해 주세요.')
        return
      }
      onChange([...added, ...latest.current])
      setSearch('')
      if (added.length === 1 && !batch.errors.length) setActive(added[0].id)
      toast(
        added.length === 1 && warnings.length
          ? warnings[0]
          : '문서함에 파일 ' + added.length + '개를 복사했어요.',
      )
    } catch (e) {
      setReport([message(e)])
    } finally {
      setBusy(false)
    }
  }
  const close = () => {
    setActive(null)
    setStart(undefined)
  }
  if (active === 'new' || doc)
    return (
      <Editor
        key={active}
        {...props}
        doc={doc}
        start={start}
        back={close}
        select={(id) => {
          setStart(undefined)
          setActive(id)
          setTrash(false)
          setCompany('')
          setFilter('')
          setSearch('')
        }}
      />
    )
  return (
    <div
      className={'mdoc mdoc-library' + (dragging ? ' dragging' : '')}
      aria-busy={busy}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.dataTransfer.dropEffect = trash || busy ? 'none' : 'copy'
          setDragging(!trash && !busy)
        }
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget || !e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (e.dataTransfer.files.length) void importFile(Array.from(e.dataTransfer.files))
      }}
    >
      <div className="page-head">
        <div>
          <h1>문서함</h1>
          <p className="muted">원본을 보관하고 지원할 회사에 맞춰 사본을 다듬으세요.</p>
        </div>
        {!trash && (
          <div className="mdoc-actions">
            <button className="btn" disabled={busy} onClick={() => void importFile()}>
              <Upload size={15} />
              {busy ? '가져오는 중…' : '파일 가져오기'}
            </button>
            <button className="btn primary" onClick={() => openNew()}>
              <Plus size={16} />
              {draft ? '이어서 쓰기' : '새 문서'}
            </button>
          </div>
        )}
      </div>
      <div className="mdoc-tabs" role="group" aria-label="종류별로 보기">
        {['', ...templates.map((t) => t.kind)].map((k) => (
          <button
            key={k}
            className={!trash && filter === k ? 'selected' : ''}
            onClick={() => {
              setTrash(false)
              setFilter(k)
            }}
          >
            {k || '전체'}
          </button>
        ))}
        <button
          className={trash ? 'selected' : ''}
          onClick={() => {
            setTrash(true)
            setFilter('')
            setCompany('')
            setSearch('')
          }}
        >
          <Trash2 size={14} />
          휴지통 {docs.filter((d) => d.trashedAt).length || ''}
        </button>
      </div>
      {!trash && (
        <button type="button" className="mdoc-drop" onClick={() => void importFile()} disabled={busy}>
          <Upload size={17} />
          <span>
            <b>
              {busy
                ? '파일을 복사하고 있어요.'
                : dragging
                  ? '여기에 놓으면 문서함에 복사돼요.'
                  : '파일을 끌어 놓거나 선택하세요.'}
            </b>
            <small>
              {filter ? filter + '로 분류해요. ' : ''}PDF, Word, Markdown, HTML, 이미지 / 파일당 64MB까지,
              최대 20개
            </small>
          </span>
          <span className="mdoc-pick">파일 선택</span>
        </button>
      )}
      {!trash && !!report.length && (
        <div className="mdoc-warning mdoc-report" role="status">
          <button className="icon-btn" aria-label="가져오기 결과 닫기" onClick={() => setReport([])}>
            <X size={14} />
          </button>
          {report.map((m, i) => (
            <p key={i}>{m}</p>
          ))}
        </div>
      )}
      {!trash && !draft && (
        <details className="mdoc-template-picker" open={!docs.some((d) => !d.trashedAt)}>
          <summary>양식으로 새 문서 시작하기</summary>
          <div className="mdoc-templates">
            {templates.slice(0, 4).map((t) => (
              <button key={t.kind} onClick={() => openNew(t)}>
                <span className="mdoc-symbol">
                  <t.icon size={19} />
                </span>
                <span>
                  <strong>{t.kind}</strong>
                  <small>{t.help}</small>
                </span>
                <Plus size={14} />
              </button>
            ))}
          </div>
        </details>
      )}
      {!trash && draft && (
        <button className="mdoc-resume" onClick={() => openNew()}>
          <NotebookPen size={16} />
          <span>
            작성 중인 {draft.kind} &nbsp; {draft.title}
          </span>
          이어서 쓰기
          <ArrowRight size={15} />
        </button>
      )}
      <div className="mdoc-search">
        <label>
          <Search size={16} />
          <input
            aria-label="문서 검색"
            placeholder="제목, 본문, 회사 검색"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select aria-label="회사별로 보기" value={company} onChange={(e) => setCompany(e.target.value)}>
          <option value="">모든 문서</option>
          <option value="original">공고에 연결하지 않은 문서</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {jobName(j)}
            </option>
          ))}
        </select>
      </div>
      <section className="panel mdoc-table">
        <div className="mdoc-row mdoc-label">
          <span>
            {trash ? '휴지통' : '문서'} {visible.length}
          </span>
          <span>연결한 공고</span>
          <span>버전</span>
          <span>{trash ? '삭제일' : '수정일'}</span>
          <span />
        </div>
        {visible.map((d) => {
          const Icon = templates.find((t) => t.kind === d.kind)?.icon || Files
          const job = jobs.find((j) => j.id === d.jobId)
          return (
            <button key={d.id} className="mdoc-row" onClick={() => setActive(d.id)}>
              <span>
                <span className="mdoc-symbol">
                  <Icon size={18} />
                </span>
                <span>
                  <strong>{d.title}</strong>
                  <small>
                    {d.kind}
                    {d.versions.at(-1)?.file ? ' / ' + ext(d.versions.at(-1)?.file).toUpperCase() : ''}
                    {isLocked(d, jobs) ? ' / 제출본' : readDraft(d.id) ? ' / 작성 중' : ''}
                  </small>
                </span>
              </span>
              <span className="doc-company">
                {job && <Mark job={job} small />}
                {job?.company || (d.jobId ? '연결한 공고 없음' : '원본')}
              </span>
              <span>v{d.versions.length}</span>
              <span>{dateOf(d.trashedAt || d.updatedAt)}</span>
              <ChevronRight size={15} />
            </button>
          )
        })}
        {!visible.length && (
          <div className="mdoc-empty">
            <FolderOpen size={26} />
            <strong>
              {trash
                ? '휴지통이 비어 있어요.'
                : search || filter || company
                  ? '조건에 맞는 문서가 없어요.'
                  : '첫 문서를 만들어 보세요.'}
            </strong>
            {!trash && (
              <p>
                {search || filter || company
                  ? '다른 검색어나 필터를 선택해 보세요.'
                  : 'PDF, Word, HTML, Markdown 파일을 가져오거나 위 양식으로 시작할 수 있어요.'}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  )
}

type PageImage = { page: number; pages: number; image: string }
function Original({ file }: { file: string }) {
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<PageImage>()
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(100)
  const scroll = useRef<HTMLDivElement>(null)
  const pdf = ext(file) === 'pdf'
  useEffect(() => {
    let mounted = true
    setResult(undefined)
    setError('')
    window.moa
      .doc(pdf ? 'preview-page' : 'preview-image', { file, page })
      .then((data: PageImage) => {
        if (!mounted) return
        setResult(data)
        scroll.current?.scrollTo(0, 0)
      })
      .catch((e) => {
        if (mounted) setError(message(e))
      })
    return () => {
      mounted = false
    }
  }, [file, page, pdf])
  return (
    <div className="mdoc-original">
      <div className="mdoc-preview-controls">
        {pdf && (
          <>
            <button
              className="icon-btn"
              aria-label="이전 PDF 페이지"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            <span aria-live="polite">
              {page} / {result?.pages || '…'}
            </span>
            <button
              className="icon-btn"
              aria-label="다음 PDF 페이지"
              disabled={!result || page >= result.pages}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={15} />
            </button>
          </>
        )}
        <span className="grow" />
        <button
          className="icon-btn"
          aria-label="원본 축소"
          disabled={zoom <= 50}
          onClick={() => setZoom(zoom - 25)}
        >
          <ZoomOut size={15} />
        </button>
        <button className="mdoc-reset" aria-label="원본 너비 맞추기" onClick={() => setZoom(100)}>
          {zoom}%
        </button>
        <button
          className="icon-btn"
          aria-label="원본 확대"
          disabled={zoom >= 250}
          onClick={() => setZoom(zoom + 25)}
        >
          <ZoomIn size={15} />
        </button>
      </div>
      <div className="mdoc-image" ref={scroll}>
        {error ? (
          <p className="mdoc-warning" role="alert">
            {error}
          </p>
        ) : result?.page === page ? (
          <img
            alt={pdf ? 'PDF 원본 ' + page + '페이지' : '보관한 원본 이미지'}
            style={{ width: zoom + '%' }}
            src={result.image}
          />
        ) : (
          <p className="muted" role="status">
            원본을 불러오고 있어요.
          </p>
        )}
      </div>
    </div>
  )
}

type EditorProps = Props & { doc?: Doc; start?: Draft; back: () => void; select: (id: string) => void }
function Editor({ doc, start, docs, jobs, onChange, toast, back, select }: EditorProps) {
  const current = doc?.versions.at(-1)
  const deleted = Boolean(doc?.trashedAt)
  const locked = !!doc && !!isLocked(doc, jobs)
  const [draft, setDraft] = useState<Draft>(
    () => readDraft(doc?.id) || (doc ? draftOf(doc) : start || draftOf()),
  )
  const [display, setDisplay] = useState<Display>(() =>
    draft.file
      ? preferred(draft.file, draft.text)
      : !doc || readDraft(doc.id)
        ? 'edit'
        : preferred(current?.file, current?.text),
  )
  const editor = useRef<HTMLTextAreaElement>(null)
  const [picked, setPicked] = useState('')
  const [compare, setCompare] = useState(false)
  const [action, setAction] = useState<'copy' | 'lock' | 'trash' | 'discard' | ''>('')
  const [copyFor, setCopyFor] = useState('')
  const [busy, setBusy] = useState(false)
  const [draftFailed, setDraftFailed] = useState(false)
  const latest = useRef(docs)
  latest.current = docs
  const dirty = doc
    ? Boolean(
        draft.file ||
        draft.pendingImport ||
        draft.title !== doc.title ||
        draft.text !== current?.text ||
        draft.jobId !== (doc.jobId || '') ||
        draft.kind !== doc.kind ||
        draft.note,
      )
    : Boolean(draft.title || draft.text || draft.file || draft.pendingImport)
  const index = doc?.versions.findIndex((v) => v.id === picked) ?? -1
  const past = index >= 0 && doc ? doc.versions[index] : undefined
  const chosen = past || current
  const conflict = draft.base !== current?.id
  useEffect(() => {
    // Incoming MCP revisions can refresh a clean editor, but must never replace a local draft.
    if (doc && conflict && !readDraft(doc.id) && !draftFailed) {
      setDraft(draftOf(doc))
      setPicked('')
      setCompare(false)
    }
  }, [current?.id, doc?.id])
  const readonly = !!past || deleted || locked || conflict || busy
  const text = past ? past.text : draft.text
  const selectedFile = past ? past.file : draft.file || draft.pendingImport?.file || current?.file
  const view = display === 'original' && !visual(selectedFile) ? 'preview' : display
  const showEditor = view === 'edit' || view === 'split'
  const showPreview = view === 'preview' || view === 'split'
  const displayFile = selectedFile?.split('/').at(-1)
  const insert = (start: string, end: string, placeholder: string) => {
    const field = editor.current
    if (!field || readonly) return
    const a = field.selectionStart,
      b = field.selectionEnd,
      chosen = text.slice(a, b) || placeholder
    const next = text.slice(0, a) + start + chosen + end + text.slice(b)
    if (next.length > 250000) {
      toast('본문은 25만 자까지 쓸 수 있어요.')
      return
    }
    change({ text: next, file: undefined, sha256: undefined, warning: undefined })
    requestAnimationFrame(() => {
      field.focus()
      field.setSelectionRange(a + start.length, a + start.length + chosen.length)
    })
  }
  const job = jobs.find((j) => j.id === draft.jobId)
  const source = docs.find((d) => d.id === doc?.sourceId)
  const willLock = isLocked(
    { id: '', title: '', kind: draft.kind, jobId: draft.jobId, versions: [], updatedAt: '' },
    jobs,
  )
  const change = (values: Partial<Draft>) => {
    const next = { ...draft, ...values }
    if (
      doc &&
      !next.file &&
      !next.pendingImport &&
      !next.note &&
      next.title === doc.title &&
      next.text === current?.text &&
      next.kind === doc.kind &&
      next.jobId === (doc.jobId || '')
    ) {
      clearDraft(doc.id)
      setDraft(next)
      setDraftFailed(false)
      return
    }
    setDraft(next)
    try {
      localStorage.setItem(origin(doc?.id), JSON.stringify(next))
      setDraftFailed(false)
    } catch {
      setDraftFailed(true)
    }
  }
  const execute = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await fn()
    } catch (error) {
      toast(message(error))
    } finally {
      setBusy(false)
    }
  }
  const replace = (updated: Doc) =>
    onChange([updated, ...latest.current.filter((d) => d.id !== updated.id)])
  const save = () =>
    execute(async () => {
      if (readonly || !dirty) return
      const title = draft.title.trim()
      if (!title) {
        toast('문서 제목을 입력해 주세요.')
        return
      }
      if (!draft.text.trim() && !draft.file && !current?.file) {
        toast('본문을 쓰거나 파일을 가져와 주세요.')
        return
      }
      const at = new Date().toISOString()
      const incoming = draft.pendingImport
      const { file } = draft.file
        ? { file: draft.file }
        : !incoming && current?.file && current.text === draft.text
          ? { file: current.file }
          : await window.moa.doc('snapshot', { title, text: draft.text })
      const live = latest.current.find((d) => d.id === doc?.id)
      if (
        doc &&
        (!live || live.versions.at(-1)?.id !== draft.base || live.trashedAt || isLocked(live, jobs))
      ) {
        toast('문서가 바뀌었어요. 작성한 내용은 임시 저장했어요.')
        return
      }
      const version: Version = {
        id: uid(),
        text: draft.text,
        file,
        sha256: draft.file ? draft.sha256 : file === current?.file ? current?.sha256 : undefined,
        createdAt: at,
        label: draft.note.trim() || (draft.file ? '파일 교체' : doc ? '수정본' : '첫 버전'),
      }
      const updated: Doc = {
        ...doc,
        id: doc?.id || uid(),
        title,
        kind: draft.kind,
        jobId: draft.jobId || undefined,
        versions: [
          ...(doc?.versions || []),
          ...(incoming && incoming.file !== file
            ? [
                {
                  id: uid(),
                  label: '가져온 원본',
                  createdAt: at,
                  file: incoming.file,
                  sha256: incoming.sha256,
                  text: incoming.text,
                },
              ]
            : []),
          version,
        ],
        updatedAt: at,
        locked: !!willLock,
      }
      replace(updated)
      clearDraft(doc?.id)
      setDraft(draftOf(updated))
      if (!doc) select(updated.id)
      toast('새 버전을 저장했어요. (v' + updated.versions.length + ')')
    })
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void save()
      }
      if (e.key === 'Escape') setAction('')
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })
  const importVersion = (dropped?: File[]) =>
    execute(async () => {
      if (readonly) return
      if (dropped && dropped.length !== 1) {
        toast('한 버전에 파일 한 개를 선택해 주세요. 여러 파일은 문서함 목록에 놓으세요.')
        return
      }
      if (
        (draft.file || (draft.text.trim() && draft.text !== current?.text)) &&
        !window.confirm('작성 중인 본문을 선택한 파일의 내용으로 교체할까요? 저장한 이전 버전은 유지돼요.')
      )
        return
      let file: Incoming | null = null
      if (dropped) {
        const batch: Batch = await window.moa.dropDocuments(dropped)
        if (batch.errors.length) throw Error(batch.errors[0])
        file = batch.files[0]
      } else file = await window.moa.doc('import')
      if (file) {
        change({
          file: file.file,
          sha256: file.sha256,
          pendingImport: file,
          text: file.text,
          title: draft.title.trim() || file.title,
          warning: file.warning,
          note: '파일 가져오기',
        })
        setDisplay(preferred(file.file, file.text))
        toast(
          doc ? '새 버전 저장을 누르면 이전 파일과 함께 보관돼요.' : '문서 저장을 누르면 파일을 보관해요.',
        )
      }
    })
  const choose = (id: string) => {
    setAction('')
    setCompare(false)
    setPicked(id)
    const version = id ? doc?.versions.find((v) => v.id === id) : current
    setDisplay(!id && dirty ? 'edit' : preferred(version?.file, version?.text))
  }
  const restore = () => {
    if (!doc || !past || locked || deleted || conflict || dirty) return
    const at = new Date().toISOString()
    const updated = {
      ...doc,
      updatedAt: at,
      versions: [
        ...doc.versions,
        { ...past, id: uid(), createdAt: at, label: 'v' + (index + 1) + ' 복원' },
      ],
    }
    replace(updated)
    clearDraft(doc.id)
    setDraft(draftOf(updated))
    choose('')
    setDisplay(preferred(past.file, past.text))
    toast('이전 내용을 새 버전으로 복원했어요.')
  }
  const confirm = () => {
    if (action === 'discard') {
      clearDraft(doc?.id)
      setAction('')
      if (doc) {
        setDraft(draftOf(doc))
        choose('')
      } else back()
      return
    }
    if (!doc || !current) return
    if (action === 'lock' && !dirty && !locked) {
      replace({ ...doc, locked: true })
      toast('제출본을 잠갔어요.')
    }
    if (action === 'trash') {
      replace({ ...doc, trashedAt: new Date().toISOString() })
      back()
      toast('휴지통으로 이동했어요.')
    }
    if (action === 'copy' && chosen) {
      const company = jobs.find((j) => j.id === copyFor)
      const now = new Date().toISOString()
      const copy: Doc = {
        id: uid(),
        title: company ? company.company + ' / ' + doc.title : doc.title + ' 사본',
        kind: doc.kind,
        updatedAt: now,
        sourceId: doc.id,
        jobId: copyFor || undefined,
        versions: [
          {
            ...chosen,
            id: uid(),
            createdAt: now,
            label: '원본 v' + (past ? index + 1 : doc.versions.length) + '에서 복사',
          },
        ],
      }
      replace(copy)
      select(copy.id)
      toast('사본을 만들었어요.')
    }
    setAction('')
  }
  const download = (format: 'pdf' | 'markdown' | 'original') =>
    execute(async () => {
      if (await window.moa.doc(format, { title: draft.title || draft.kind, text, file: selectedFile }))
        toast('파일을 저장했어요.')
    })
  const confirmText = {
    lock: '제출본을 잠그면 수정할 때 새 사본을 만들어야 해요. 실제 지원서는 전송하지 않아요.',
    trash: '휴지통에서 문서와 모든 버전을 복원할 수 있어요.',
    discard: '아직 버전으로 저장하지 않은 내용을 지울까요?',
    copy: '사본을 연결할 공고를 선택하세요. 원본의 이전 버전은 문서함에 남아요.',
  }
  return (
    <div className="mdoc">
      <div className="mdoc-heading">
        <button className="mdoc-back" onClick={back} disabled={busy}>
          <ArrowLeft size={16} />
          문서함
        </button>
        <span className="mdoc-state">
          {deleted
            ? '휴지통'
            : locked
              ? '제출본'
              : draftFailed
                ? '임시 저장 실패'
                : dirty
                  ? doc || readDraft()
                    ? '임시 저장됨'
                    : '새 문서'
                  : doc
                    ? 'v' + doc.versions.length + ' 저장됨'
                    : ''}
        </span>
        <div className="mdoc-actions">
          {deleted && doc ? (
            <button
              className="btn primary"
              onClick={() => {
                replace({ ...doc, trashedAt: undefined })
                back()
                toast('문서함으로 복원했어요.')
              }}
            >
              <ArchiveRestore size={15} />
              문서 복원
            </button>
          ) : (
            <>
              {doc && (
                <button
                  className="btn"
                  disabled={busy || (dirty && !past && !locked)}
                  onClick={() => setAction('copy')}
                >
                  <Copy size={15} />
                  사본 만들기
                </button>
              )}
              {past && !locked && (
                <button className="btn primary" onClick={restore} disabled={busy || dirty || conflict}>
                  <RotateCcw size={14} />이 버전 복원
                </button>
              )}
              {!past && !locked && (
                <button className="btn primary" disabled={readonly || !dirty} onClick={save}>
                  <Check size={15} />
                  {doc ? '새 버전 저장' : '문서 저장'} <kbd>⌘S</kbd>
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {action && (
        <div className="mdoc-confirm" role="group" aria-label="작업 확인">
          <div>
            <strong>{confirmText[action]}</strong>
            {action === 'copy' && (
              <select
                aria-label="사본을 연결할 공고"
                value={copyFor}
                onChange={(e) => setCopyFor(e.target.value)}
              >
                <option value="">공고 없이 복사</option>
                {jobs
                  .filter((j) => !j.archived && ['관심 기업', '서류 작성'].includes(j.stage))
                  .map((j) => (
                    <option key={j.id} value={j.id}>
                      {jobName(j)}
                    </option>
                  ))}
              </select>
            )}
          </div>
          <button className="btn" onClick={() => setAction('')}>
            취소
          </button>
          <button className="btn primary" onClick={confirm}>
            {{ copy: '복사', trash: '휴지통으로 이동', lock: '잠그기', discard: '작성 취소' }[action]}
          </button>
        </div>
      )}
      {(conflict || (locked && dirty)) && (
        <p className="mdoc-warning">
          편집 중에 보관한 버전이 바뀌었어요. 작성한 글을 Markdown으로 내보낸 후 임시 저장을 취소해 주세요.
        </p>
      )}
      {draft.warning && <p className="mdoc-warning">{draft.warning}</p>}
      {willLock && !locked && (
        <p className="mdoc-warning">이미 지원한 공고예요. 저장하면 제출본으로 잠겨요.</p>
      )}
      <div className="mdoc-layout">
        <section
          className="panel mdoc-paper"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault()
              e.dataTransfer.dropEffect = readonly ? 'none' : 'copy'
            }
          }}
          onDrop={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault()
              if (!readonly) void importVersion(Array.from(e.dataTransfer.files))
            }
          }}
        >
          <div className="mdoc-meta">
            <select
              aria-label="문서 종류"
              disabled={readonly}
              value={draft.kind}
              onChange={(e) => change({ kind: e.target.value })}
            >
              {templates.map((t) => (
                <option key={t.kind}>{t.kind}</option>
              ))}
            </select>
            <select
              aria-label="연결할 공고"
              disabled={readonly}
              value={draft.jobId}
              onChange={(e) => change({ jobId: e.target.value })}
            >
              <option value="">공고 연결 안 함</option>
              {jobs
                .filter((j) => !j.archived || draft.jobId === j.id)
                .map((j) => (
                  <option key={j.id} value={j.id}>
                    {jobName(j)}
                  </option>
                ))}
            </select>
          </div>
          <input
            className="mdoc-title"
            aria-label="문서 제목"
            autoFocus={!doc}
            placeholder="문서 제목"
            value={draft.title}
            readOnly={readonly}
            maxLength={120}
            onChange={(e) => change({ title: e.target.value })}
          />
          {past && (
            <div className="mdoc-old">
              <Clock3 size={14} /> v{index + 1} / {past.label}
              <button onClick={() => setCompare(!compare)}>
                {compare ? '본문 보기' : '최신 버전과 비교'}
              </button>
              <button aria-label="최신 버전으로 돌아가기" onClick={() => choose('')}>
                <X size={14} />
              </button>
            </div>
          )}
          {past && compare ? (
            <Changes before={past.text} after={current?.text || ''} />
          ) : (
            <>
              <div className="mdoc-switch" role="group" aria-label="문서 보기 방식">
                {visual(selectedFile) && (
                  <button aria-pressed={view === 'original'} onClick={() => setDisplay('original')}>
                    <ImageIcon size={14} />
                    원본 보기
                  </button>
                )}
                <button aria-pressed={view === 'preview'} onClick={() => setDisplay('preview')}>
                  <Eye size={14} />
                  미리보기
                </button>
                <button aria-pressed={view === 'edit'} onClick={() => setDisplay('edit')}>
                  <Pencil size={14} />
                  {readonly ? '본문 읽기' : '편집'}
                </button>
                <button aria-pressed={view === 'split'} onClick={() => setDisplay('split')}>
                  <Columns2 size={14} />
                  나란히
                </button>
              </div>
              {view === 'original' && selectedFile && <Original key={selectedFile} file={selectedFile} />}
              {showEditor && visual(selectedFile) && !readonly && (
                <p className="mdoc-explain">
                  본문을 수정하면 새 Markdown 버전으로 저장해요. 원본 파일은 기존 버전에서 볼 수 있어요.
                </p>
              )}
              <div className={'mdoc-workspace ' + view}>
                <div hidden={!showEditor}>
                  {!readonly && (
                    <div className="mdoc-format" aria-label="Markdown 서식">
                      <button
                        aria-label="소제목"
                        title="소제목"
                        onClick={() => insert('## ', '', '소제목')}
                      >
                        <Heading2 size={16} />
                      </button>
                      <button
                        aria-label="굵게"
                        title="굵게"
                        onClick={() => insert('**', '**', '강조할 내용')}
                      >
                        <Bold size={15} />
                      </button>
                      <button aria-label="목록" title="목록" onClick={() => insert('- ', '', '목록 항목')}>
                        <List size={16} />
                      </button>
                      <button
                        aria-label="링크"
                        title="링크"
                        onClick={() => insert('[', '](https://)', '링크 이름')}
                      >
                        <Link2 size={15} />
                      </button>
                      <button aria-label="코드" title="코드" onClick={() => insert('`', '`', '코드')}>
                        <Code2 size={16} />
                      </button>
                    </div>
                  )}
                  <textarea
                    ref={editor}
                    className="mdoc-body"
                    spellCheck={false}
                    maxLength={250000}
                    aria-label="문서 본문"
                    readOnly={readonly}
                    value={text}
                    placeholder={
                      selectedFile
                        ? '본문을 읽을 수 없으면 원본 파일을 확인하세요.'
                        : 'Markdown으로 작성하세요. 위 서식 도구로 소제목과 목록을 넣을 수 있어요.'
                    }
                    onChange={(e) =>
                      change({
                        text: e.target.value,
                        file: undefined,
                        sha256: undefined,
                        warning: undefined,
                      })
                    }
                  />
                </div>
                {showPreview &&
                  (text.trim() ? (
                    <Markdown text={text} className="mdoc-render" />
                  ) : (
                    <p className="mdoc-no-text muted">
                      {selectedFile
                        ? '읽어 온 본문이 없어요. 원본 파일을 열어 확인하세요.'
                        : '편집 화면에서 작성한 글이 여기에 표시돼요.'}
                    </p>
                  ))}
              </div>
            </>
          )}
          <div className="mdoc-bottom">
            <span>{Array.from(text).length.toLocaleString()}자</span>
            <span>공백 제외 {Array.from(text.replace(/\s/g, '')).length.toLocaleString()}자</span>
            {!readonly && (
              <button
                onClick={() => void importVersion()}
                title="파일을 선택하거나 이 문서 위에 끌어 놓으세요."
              >
                <Upload size={14} />
                {doc ? '새 파일로 교체' : '파일에서 가져오기'}
              </button>
            )}
          </div>
          {!readonly && (
            <input
              className="mdoc-note"
              maxLength={80}
              aria-label="버전 메모"
              value={draft.note}
              onChange={(e) => change({ note: e.target.value })}
              placeholder="어떤 부분을 고쳤나요? (선택)"
            />
          )}
        </section>
        <aside className="mdoc-side">
          {job && (
            <div className="panel">
              <h3>
                <BriefcaseBusiness size={15} />
                {job.company}
              </h3>
              <p>{job.role}</p>
              <small>{job.stage}</small>
            </div>
          )}
          <div className="panel">
            <h3>
              <Download size={15} />
              파일
            </h3>
            {selectedFile && (
              <small className="mdoc-filename" title={displayFile}>
                {displayFile}
              </small>
            )}
            {selectedFile && (
              <button disabled={busy} onClick={() => download('original')}>
                <FileDown size={14} />
                원본 파일 저장
              </button>
            )}
            {selectedFile && (
              <button
                onClick={() =>
                  execute(async () => {
                    await window.moa.doc('reveal', { file: selectedFile })
                  })
                }
              >
                <FolderOpen size={14} />
                Finder에서 보기
                <ArrowUpRight size={13} />
              </button>
            )}
            {!readonly && (
              <button onClick={() => void importVersion()}>
                <Paperclip size={14} />
                {doc ? '새 버전 가져오기' : '파일 첨부'}
              </button>
            )}
            <button onClick={() => download('pdf')} disabled={busy || !text.trim()}>
              <FileText size={14} />
              본문을 A4 PDF로 저장
            </button>
            <button onClick={() => download('markdown')} disabled={busy || !text.trim()}>
              <Download size={14} />
              Markdown으로 저장
            </button>
          </div>
          {doc && (
            <div className="panel">
              <h3>
                <History size={15} />
                버전 기록 <small>{doc.versions.length}</small>
              </h3>
              {source && (
                <button onClick={() => select(source.id)} disabled={busy}>
                  원본 보기
                  <ArrowUpRight size={13} />
                </button>
              )}
              <div className="mdoc-versions">
                {[...doc.versions].reverse().map((v, i) => (
                  <button
                    key={v.id}
                    className={chosen?.id === v.id ? 'active' : ''}
                    onClick={() => choose(i === 0 ? '' : v.id)}
                  >
                    <b>v{doc.versions.length - i}</b>
                    <span>
                      {v.label || '수정본'}
                      <small>{dateOf(v.createdAt, true)}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {!deleted && (
            <div className="mdoc-tools">
              {!past && (dirty || !doc) && (
                <button disabled={busy} onClick={() => setAction('discard')}>
                  <RotateCcw size={14} />
                  작성 취소
                </button>
              )}
              {doc && !locked && doc.jobId && (
                <button disabled={dirty || busy || !!past} onClick={() => setAction('lock')}>
                  <LockKeyhole size={14} />
                  제출본 잠그기
                </button>
              )}
              {doc && (
                <button disabled={busy} onClick={() => setAction('trash')}>
                  <Trash2 size={14} />
                  휴지통으로 이동
                </button>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
