import Select from './Select'
import ResumeShelf from './ResumeShelf'
import ResumeStudio from './ResumeStudio'
import { readResumeFile } from './resume-edits'
import { confirmDialog } from './Dialogs'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArchiveRestore,
  Bold,
  ChevronLeft,
  ChevronDown,
  Code2,
  Columns2,
  Eye,
  FileDown,
  Heading2,
  Image as ImageIcon,
  Link2,
  List,
  Pencil,
  ZoomIn,
  ZoomOut,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  Download,
  FileText,
  Files,
  FolderOpen,
  Folder,
  Folders,
  FolderPlus,
  SlidersHorizontal,
  History,
  Layers3,
  LockKeyhole,
  NotebookPen,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  Sparkles,
  X,
} from 'lucide-react'
import type { Doc, Job, ResumeChat, Settings, Version } from './types'
import Markdown from './Markdown'
import { DocumentText } from './ReadingViews'
import './documents.css'
import { Mark, companyKey } from './Company'
import { workflowGroup } from './workflow'
import { collectionOf, collectionLabels, copyVersion, isLocked, type Collection } from './document-workflow'

type Props = {
  resumes?: boolean
  settings?: Settings
  resumeChats?: Record<string, ResumeChat>
  onResumeChats?: (chats: Record<string, ResumeChat>) => void
  openSettings?: () => void
  docs: Doc[]
  folders: SavedFolder[]
  onFoldersChange: (folders: SavedFolder[]) => void
  jobs: Job[]
  onChange: (docs: Doc[]) => void
  toast: (msg: string) => void
  filter?: string
  focusId?: string
  jobId?: string
  kind?: string
}
type Draft = {
  title: string
  kind: string
  text: string
  jobId: string
  company?: string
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
const preferred = (file?: string, _text?: string): Display => (visual(file) ? 'original' : 'preview')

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
const dateOf = (iso: string, time = false) => {
  const value = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + 'T00:00:00' : iso)
  return Number.isFinite(value.getTime()) ? (time ? longDate : shortDate).format(value) : ''
}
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
const jobName = (j: Job) => [j.company, j.role].filter(Boolean).join(' / ')
const draftOf = (doc?: Doc, kind = '이력서', jobId = ''): Draft => ({
  title: doc?.title || '',
  kind: doc?.kind || kind,
  text: doc?.versions.at(-1)?.text || '',
  jobId: doc?.jobId || jobId,
  company: doc?.company || '',
  note: '',
  base: doc?.versions.at(-1)?.id,
})
const message = (e: unknown) =>
  String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )

export function Changes({ before, after }: { before: string; after: string }) {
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
    const all: [string, string][] = []
    while (i < a.length || j < b.length) {
      if (i < a.length && a[i] === b[j]) {
        all.push(['=', a[i]])
        i++
        j++
      } else if (j === b.length || (i < a.length && lcs[i + 1][j] >= lcs[i][j + 1])) all.push(['-', a[i++]])
      else all.push(['+', b[j++]])
    }
    // Keep two unchanged lines around each change so the edit can be read in place.
    const near = (k: number) => all.slice(Math.max(0, k - 2), k + 3).some(([op]) => op !== '=')
    let skipped = false
    all.forEach(([op, line], k) => {
      if (op !== '=' || (near(k) && line.trim())) {
        if (skipped && result.length) result.push(['…', ''])
        skipped = false
        result.push([op, line])
      } else skipped = true
    })
    return result.some(([op]) => op === '-' || op === '+') ? result : []
  }, [before, after])
  return (
    <div className="mdoc-changes">
      {lines.length === 0 ? (
        <p>본문이 같아요.</p>
      ) : (
        <>
          {lines.slice(0, 500).map(([op, line], i) => (
            <div key={i} data-op={op}>
              <span>{op === '=' ? '' : op}</span>
              <span>{line || ' '}</span>
            </div>
          ))}
          {lines.length > 500 && <p>변경된 부분 중 처음 500줄을 표시했어요.</p>}
        </>
      )}
    </div>
  )
}

type SavedFolder = { id: string; name: string }
type FolderEntry = { key: string; name: string; docs: Doc[]; jobs: Job[]; saved: boolean }
const common = 'common'
const commonName = '공통 자료'
const folderKey = (name?: string) => (name?.trim() ? companyKey(name) : common)
const ownCompany = (doc: Doc, jobs: Map<string, Job>) =>
  jobs.get(doc.jobId || '')?.company || doc.company || ''
const byName = (a: string, b: string) => a.localeCompare(b, 'ko', { numeric: true })
function collectFolders(docs: Doc[], jobs: Job[], saved: SavedFolder[], byJob: Map<string, Job>) {
  const map = new Map<string, FolderEntry>()
  function ensure(name?: string) {
    const key = folderKey(name)
    if (!map.has(key))
      map.set(key, { key, name: name?.trim() || commonName, docs: [], jobs: [], saved: false })
    return map.get(key)!
  }
  ensure().saved = true
  for (const f of saved) if (f.name?.trim()) ensure(f.name).saved = true
  for (const j of jobs) if (j.company.trim()) ensure(j.company).jobs.push(j)
  for (const d of docs) {
    if (!d.trashedAt) ensure(ownCompany(d, byJob)).docs.push(d)
  }
  return map
}
function docDate(doc: Doc, job?: Job) {
  if (doc.trashedAt) return { label: '삭제', at: doc.trashedAt }
  const submitted = job?.history?.find((h) => h.stage === '지원 완료' && !h.beforeChange)
  const applied = job?.appliedAt || submitted?.appliedAt || submitted?.at
  if (isLocked(doc, job ? [job] : [])) {
    if (applied) return { label: '지원', at: applied }
    if (doc.submittedAt) return { label: '잠금', at: doc.submittedAt }
  }
  return { label: '수정', at: doc.updatedAt }
}
function FolderPicker({
  name,
  folders,
  change,
  label,
  disabled,
}: {
  name: string
  folders: FolderEntry[]
  change: (name: string) => void
  label: string
  disabled?: boolean
}) {
  const key = folderKey(name)
  return (
    <Select
      aria-label={label}
      value={key}
      disabled={disabled}
      onChange={(e) =>
        change(e.target.value === common ? '' : folders.find((f) => f.key === e.target.value)?.name || '')
      }
    >
      <option value={common}>{commonName}</option>
      {name && !folders.some((f) => f.key === key) && <option value={key}>{name}</option>}
      {folders
        .filter((f) => f.key !== common)
        .map((f) => (
          <option key={f.key} value={f.key}>
            {f.name}
          </option>
        ))}
    </Select>
  )
}

export default function Documents(props: Props) {
  const { docs, jobs, onChange, toast, focusId, kind, jobId, folders, onFoldersChange } = props
  const byJob = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs])
  const library = useMemo(
    () => collectFolders(docs, jobs, folders || [], byJob),
    [docs, jobs, folders, byJob],
  )
  const folderList = useMemo(() => [...library.values()].sort((a, b) => byName(a.name, b.name)), [library])
  const compose = props.filter === 'compose' && jobId && kind
  const newKey = props.resumes ? 'new:resume' : compose ? 'new:' + jobId + ':' + kind : undefined
  const [active, setActive] = useState<string | null>(focusId || null)
  const [openVersion, setOpenVersion] = useState<string>()
  const [studio, setStudio] = useState<string | null>(null)
  const [collection, setCollection] = useState<Collection | null>(null)
  const [where, setWhere] = useState<string | null>(null)
  const [role, setRole] = useState(jobId || '')
  const [filter, setFilter] = useState(kind || '')
  const [sort, setSort] = useState('최근순')
  const [options, setOptions] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [trash, setTrash] = useState(false)
  const [search, setSearch] = useState('')
  const [newFolder, setNewFolder] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [start, setStart] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState<string | null>(null)
  const [report, setReport] = useState<string[]>([])
  const latest = useRef(docs)
  latest.current = docs
  useEffect(() => {
    const linked = docs.find((d) => d.id === focusId)
    if (compose && jobId && kind && byJob.has(jobId)) {
      const template = templates.find((t) => t.kind === kind)
      const company = byJob.get(jobId)!.company
      setStart({
        ...draftOf(undefined, kind, jobId),
        company,
        title: company + ' ' + kind,
        text: template?.text || '',
      })
      setActive('new')
    } else setActive(focusId || null)
    setOpenVersion(undefined)
    setWhere(
      jobId ? folderKey(byJob.get(jobId)?.company) : linked ? folderKey(ownCompany(linked, byJob)) : null,
    )
    setCollection(
      props.filter && Object.hasOwn(collectionLabels, props.filter) ? (props.filter as Collection) : null,
    )
    setRole(props.filter === 'folder' ? '' : jobId || '')
    setFilter(kind || '')
    setTrash(!!linked?.trashedAt)
    setSearch('')
    setOptions(!!kind || (!!jobId && props.filter !== 'folder'))
  }, [focusId, jobId, kind, props.filter])
  const doc = docs.find((d) => d.id === active)
  const currentFolder = where ? library.get(where) : undefined
  const query = search.trim().normalize('NFKC').toLowerCase()
  const isDirectory = !trash && !query && !currentFolder && !filter && !collection
  const collectionLabel = collection ? collectionLabels[collection] : ''
  const canAdd = !trash && (!collection || collection === 'originals')
  const counts = useMemo(() => {
    const total = { originals: 0, company: 0, submitted: 0 }
    for (const d of docs) {
      const c = collectionOf(d, jobs)
      if (c) total[c]++
    }
    return total
  }, [docs, jobs])
  const latestResume = docs
    .filter((d) => collectionOf(d, jobs) === 'originals')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
  const scopeName = currentFolder?.name || commonName
  const currentRole = byJob.get(role)
  const directoryFolders = folderList.filter(
    (f) => f.key !== common && (f.saved || f.docs.length || f.jobs.some((j) => !j.archived)),
  )
  const populated = (f: FolderEntry) => f.saved || f.docs.length > 0
  const blankCount = directoryFolders.filter((f) => !populated(f)).length
  const listed = directoryFolders
    .filter((f) => showAll || populated(f))
    .sort((a, b) => {
      const recent = (f: FolderEntry) => f.docs.reduce((v, d) => (d.updatedAt > v ? d.updatedAt : v), '')
      return recent(b).localeCompare(recent(a)) || byName(a.name, b.name)
    })
  const matching = (d: Doc) =>
    [
      d.title,
      d.kind,
      d.versions.at(-1)?.text,
      ownCompany(d, byJob) || commonName,
      byJob.get(d.jobId || '')?.role,
    ]
      .join(' ')
      .normalize('NFKC')
      .toLowerCase()
      .includes(query)
  const visible = isDirectory
    ? []
    : docs
        .filter(
          (d) =>
            !!d.trashedAt === trash &&
            (!collection || query || collectionOf(d, jobs) === collection) &&
            (!filter || d.kind === filter) &&
            (!query
              ? (!where || trash || folderKey(ownCompany(d, byJob)) === where) &&
                (!role || trash || d.jobId === role)
              : matching(d)),
        )
        .sort((a, b) => {
          if (sort === '이름순') return byName(a.title, b.title)
          const at = (d: Doc) => docDate(d, byJob.get(d.jobId || '')).at
          return (sort === '오래된순' ? 1 : -1) * at(a).localeCompare(at(b)) || byName(a.title, b.title)
        })
  const draft = readDraft(newKey)
  const enter = (key: string | null) => {
    setWhere(key)
    setCollection(null)
    setRole('')
    setSort('최근순')
    setSearch('')
    setFilter('')
    setTrash(false)
    setOptions(false)
    setReport([])
    setNewFolder(null)
    setDragging(null)
  }
  const createFolder = (e: React.FormEvent) => {
    e.preventDefault()
    const name = newFolder?.trim().normalize('NFC') || ''
    if (!name || folderKey(name) === 'org:' || folderKey(name) === folderKey(commonName)) {
      setError('공통 자료와 구분할 수 있는 회사 이름을 입력해 주세요.')
      return
    }
    const key = folderKey(name),
      existing = library.get(key)
    if (!existing?.saved) onFoldersChange([...(folders || []), { id: uid(), name: existing?.name || name }])
    enter(key)
    toast(existing && populated(existing) ? '기존 회사 폴더를 열었어요.' : '회사 폴더를 만들었어요.')
  }
  const openNew = (template?: (typeof templates)[number]) => {
    if (draft) {
      setStart(draft)
      setActive('new')
      return
    }
    const data = draftOf(undefined, template?.kind || filter || '이력서', role)
    setStart({
      ...data,
      company: where && where !== common ? currentFolder?.name : '',
      text: template?.text || '',
    })
    setActive('new')
  }
  const importFile = async (dropped?: File[], key: string = where || common, linkedRole = role) => {
    if (busy || !canAdd) return
    setBusy(true)
    setReport([])
    try {
      const batch: Batch | null = await (dropped
        ? window.moa.dropDocuments(dropped)
        : window.moa.doc('import-many'))
      if (!batch) return
      const at = new Date().toISOString()
      const target = library.get(key)
      const linked = byJob.get(linkedRole)
      const appended: Doc[] = []
      const files = batch.files.filter((file) => {
        if (!props.resumes) return true
        const meta = readResumeFile(file.text || '')
        const target = meta.docId && latest.current.find((d) => d.id === meta.docId && !d.trashedAt)
        if (!target || isLocked(target, jobs) || !meta.body) return true
        appended.push({
          ...target,
          updatedAt: at,
          versions: [
            ...target.versions,
            {
              id: uid(),
              createdAt: at,
              file: file.file,
              text: meta.body,
              sha256: file.sha256,
              label: meta.note || 'AI 작업 파일에서 가져옴',
            },
          ],
        })
        return false
      })
      const added = files.map((file): Doc => {
        const meta = props.resumes ? readResumeFile(file.text || '') : undefined
        const entry: Doc = {
          id: uid(),
          title: meta?.title || file.title,
          kind: props.resumes || collection === 'originals' ? '이력서' : filter || inferKind(file.title),
          updatedAt: at,
          jobId: linked && folderKey(linked.company) === key ? linked.id : undefined,
          company: key === common ? meta?.company || undefined : target?.name,
          versions: [
            {
              id: uid(),
              createdAt: at,
              file: file.file,
              text: meta?.body || file.text,
              sha256: file.sha256,
              label: meta?.note || '파일 가져오기',
            },
          ],
        }
        if (isLocked(entry, jobs)) {
          entry.locked = true
          entry.submittedAt = at
        }
        return entry
      })
      const warnings = batch.files.flatMap((f) => (f.warning ? [f.title + ', ' + f.warning] : []))
      setReport([...batch.errors, ...warnings])
      if (!added.length && !appended.length) {
        toast('파일을 가져오지 못했어요. 아래 안내를 확인해 주세요.')
        return
      }
      const replaced = new Set(appended.map((d) => d.id))
      onChange([...added, ...appended, ...latest.current.filter((d) => !replaced.has(d.id))])
      if (appended.length) {
        toast(
          appended.map((d) => d.title).join(', ') +
            '에 새 버전을 추가했어요.' +
            (added.length ? ' 새 이력서 ' + added.length + '개도 보관했어요.' : ''),
        )
        return
      }
      setWhere(collection ? null : key)
      setRole(linkedRole)
      setSearch('')
      if (added.length === 1 && !batch.errors.length) setActive(added[0].id)
      toast(
        added.length === 1 && warnings.length
          ? warnings[0]
          : (target?.name || commonName) + '에 파일 ' + added.length + '개를 보관했어요.',
      )
    } catch (e) {
      setReport([message(e)])
    } finally {
      setBusy(false)
    }
  }
  const dropTarget = (key: string, onCard = false) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      if (onCard) e.stopPropagation()
      e.dataTransfer.dropEffect = !canAdd || busy ? 'none' : 'copy'
      if (canAdd && !busy) setDragging(key)
    },
    onDragLeave: (e: React.DragEvent) => {
      if (
        !e.relatedTarget ||
        !(e.relatedTarget instanceof Node) ||
        !e.currentTarget.contains(e.relatedTarget)
      )
        setDragging(null)
    },
    onDrop: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      e.stopPropagation()
      setDragging(null)
      if (e.dataTransfer.files.length)
        void importFile(Array.from(e.dataTransfer.files), key, onCard ? '' : role)
    },
  })
  const studioDoc = props.resumes && studio ? docs.find((d) => d.id === studio && !d.trashedAt) : undefined
  const openStudio =
    props.resumes && props.onResumeChats
      ? (id: string) => {
          setActive(null)
          setOpenVersion(undefined)
          setStart(undefined)
          setStudio(id)
        }
      : undefined
  if (studioDoc && props.settings && props.onResumeChats) {
    const chats = props.resumeChats || {}
    const save = props.onResumeChats
    return (
      <ResumeStudio
        key={studioDoc.id}
        doc={studioDoc}
        docs={docs}
        jobs={jobs}
        settings={props.settings}
        chat={chats[studioDoc.id]}
        onChat={(chat) => {
          const next = { ...chats }
          if (chat) next[studioDoc.id] = chat
          else delete next[studioDoc.id]
          save(next)
        }}
        onDocs={onChange}
        toast={toast}
        back={() => setStudio(null)}
        openSettings={() => props.openSettings?.()}
        copy={(source) => {
          const job = byJob.get(source.jobId || '')
          const copy = copyVersion(source, source.versions.at(-1)!.id, {
            company: source.company || job?.company,
            draftOriginJobId: source.jobId || source.draftOriginJobId,
          })
          copy.title = (source.company || job?.company || '회사') + ' 이력서 (수정본)'
          onChange([copy, ...latest.current])
          setStudio(copy.id)
          toast('제출본을 그대로 두고 사본을 만들었어요.')
        }}
      />
    )
  }
  if (active === 'new' || doc)
    return (
      <Editor
        studio={openStudio}
        key={active}
        newKey={newKey}
        {...props}
        doc={doc}
        start={start}
        folderList={folderList}
        initialVersionId={openVersion}
        backLabel={
          props.resumes
            ? '이력서'
            : trash
              ? '휴지통'
              : query
                ? '검색 결과'
                : collection
                  ? collectionLabel
                  : doc
                    ? ownCompany(doc, byJob) || commonName
                    : currentFolder?.name || '자료함'
        }
        back={() => {
          if (doc && !trash && !query && !collection) setWhere(folderKey(ownCompany(doc, byJob)))
          setActive(null)
          setOpenVersion(undefined)
          setStart(undefined)
        }}
        select={(id, versionId) => {
          setOpenVersion(versionId)
          setStart(undefined)
          setActive(id)
          const nextDoc = latest.current.find((d) => d.id === id)
          if (collection && (!nextDoc || collectionOf(nextDoc, jobs) !== collection)) setCollection(null)
          setTrash(!!docs.find((d) => d.id === id)?.trashedAt)
          setFilter('')
          setRole('')
          setSearch('')
        }}
      />
    )
  if (props.resumes)
    return (
      <div className="mdoc mdoc-library" {...dropTarget(common)}>
        {report.map((x, i) => (
          <p role="alert" key={i}>
            {x}
          </p>
        ))}
        <ResumeShelf
          docs={docs}
          jobs={jobs}
          busy={busy}
          draft={!!draft}
          create={() => {
            setStart(draft || { ...draftOf(), text: templates[0].text })
            setActive('new')
          }}
          upload={() => void importFile(undefined, common, '')}
          open={(id, v) => {
            setOpenVersion(v)
            setActive(id)
          }}
          chats={props.resumeChats}
          studio={openStudio}
          add={
            openStudio &&
            ((copy) => {
              onChange([copy, ...latest.current])
              openStudio(copy.id)
            })
          }
        />
      </div>
    )
  const commonFolder = library.get(common)!
  const showOptions = options
  const filterCount = Number(!!filter) + Number(sort !== '최근순') + Number(!!role && !query)
  const foundFolders =
    query && !trash
      ? [commonFolder, ...directoryFolders].filter((f) =>
          f.name.normalize('NFKC').toLowerCase().includes(query),
        )
      : []
  return (
    <div className="mdoc mdoc-library" aria-busy={busy} {...dropTarget(where || common)}>
      {(!isDirectory || newFolder !== null) && (
        <nav className="mdoc-crumb" aria-label="문서 위치">
          <button onClick={() => enter(null)}>
            <Folders size={15} />
            자료함
          </button>
          <ChevronRight size={13} />
          <span>
            {trash
              ? '휴지통'
              : query
                ? '전체 검색'
                : newFolder !== null
                  ? '폴더 만들기'
                  : collectionLabel || currentFolder?.name || '모든 자료'}
          </span>
        </nav>
      )}
      <div className="page-head">
        <div>
          <h1>
            {trash ? '휴지통' : query ? '검색 결과' : collectionLabel || currentFolder?.name || '자료함'}
          </h1>
          <p className="muted">
            {trash
              ? '복원하면 이전 폴더에서 다시 볼 수 있어요.'
              : query
                ? '모든 폴더에서 제목, 본문, 회사와 지원 직무를 찾아요.'
                : collection === 'originals'
                  ? '원본을 열면 버전 기록과 회사별 사본을 확인할 수 있어요.'
                  : collection === 'company'
                    ? '회사에 맞춰 수정 중인 이력서, 포트폴리오와 자기소개서예요.'
                    : collection === 'submitted'
                      ? '제출할 때 잠근 버전을 확인하세요.'
                      : currentFolder
                        ? currentFolder.key === common
                          ? '여러 회사에 함께 쓸 이력서 원본과 경험을 보관하세요.'
                          : currentRole
                            ? currentRole.role + ' 공고에 연결한 자료예요.'
                            : '이 회사에 맞춰 준비한 문서와 제출본을 확인하세요.'
                        : '원본 버전을 관리하고 회사마다 다른 지원 서류를 준비하세요.'}
          </p>
        </div>
        {canAdd && (
          <div className="mdoc-actions">
            <button
              className="btn"
              disabled={busy}
              title={scopeName + '에 파일 가져오기'}
              onClick={() => void importFile()}
            >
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
      {(isDirectory || (collection && !query && !trash)) && (
        <nav className="mdoc-collections" aria-label="지원 서류 바로가기">
          {(Object.keys(collectionLabels) as Collection[]).map((c) => {
            const Icon = c === 'originals' ? History : c === 'company' ? Copy : LockKeyhole
            const hint =
              c === 'originals'
                ? latestResume
                  ? latestResume.title + ', v' + latestResume.versions.length
                  : '새 이력서와 버전 기록'
                : c === 'company'
                  ? '회사에 맞춰 작성 중인 문서'
                  : '제출한 버전 보관'
            return (
              <button
                key={c}
                onClick={() => {
                  enter(null)
                  setCollection(c)
                }}
                aria-current={collection === c ? 'page' : undefined}
                aria-label={collectionLabels[c] + ' 보기'}
              >
                <span className="mdoc-collection-top">
                  <Icon size={18} />
                  <b>{collectionLabels[c]}</b>
                  <span>{counts[c]}</span>
                </span>
                <small>{hint}</small>
              </button>
            )
          })}
        </nav>
      )}
      <div className="mdoc-toolbar">
        <label className="mdoc-searchbox">
          <Search size={16} />
          <input
            aria-label="문서 검색"
            placeholder={trash ? '휴지통 검색' : '모든 폴더에서 검색'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button aria-label="검색 지우기" onClick={() => setSearch('')}>
              <X size={14} />
            </button>
          )}
        </label>
        {!isDirectory && (
          <button
            className="btn mdoc-filter-toggle"
            aria-expanded={showOptions}
            onClick={() => setOptions(!showOptions)}
          >
            <SlidersHorizontal size={15} />
            {showOptions ? '필터 닫기' : '필터와 정렬' + (filterCount ? ' (' + filterCount + ')' : '')}
          </button>
        )}
        {!trash && (
          <button
            className="mdoc-trash-link"
            onClick={() => {
              enter(null)
              setTrash(true)
            }}
          >
            <Trash2 size={15} />
            휴지통
            {docs.filter((d) => d.trashedAt).length > 0 && (
              <span>{docs.filter((d) => d.trashedAt).length}</span>
            )}
          </button>
        )}
      </div>
      {!isDirectory && showOptions && (
        <div className="mdoc-filters">
          <label>
            문서 종류
            <Select aria-label="문서 종류" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">모든 종류</option>
              {templates.map((t) => (
                <option key={t.kind}>{t.kind}</option>
              ))}
            </Select>
          </label>
          {!trash && !query && !!currentFolder?.jobs.length && (
            <label>
              지원 직무
              <Select aria-label="지원 직무" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">모든 직무</option>
                {currentFolder.jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.role || '직무 미정'}, {j.stage}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <label>
            정렬
            <Select aria-label="정렬" value={sort} onChange={(e) => setSort(e.target.value)}>
              {['최근순', '오래된순', '이름순'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </Select>
          </label>
        </div>
      )}
      {foundFolders.length > 0 && (
        <div className="mdoc-folder-matches" aria-label="찾은 폴더">
          {foundFolders.map((f) => (
            <button className="btn" key={f.key} onClick={() => enter(f.key)}>
              <Folder size={15} />
              {f.name}
              <ChevronRight size={13} />
            </button>
          ))}
        </div>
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
      {isDirectory ? (
        <>
          <button
            className={'mdoc-common-folder' + (dragging === common ? ' drop-here' : '')}
            aria-label="공통 자료 폴더 열기"
            onClick={() => enter(common)}
            {...dropTarget(common, true)}
          >
            <span className="mdoc-folder-symbol">
              <Folders size={23} />
            </span>
            <span>
              <strong>{commonName}</strong>
              <small>이력서 원본, 포트폴리오, 경험</small>
            </span>
            <b>문서 {commonFolder.docs.length}개</b>
            <ChevronRight size={18} />
          </button>
          <section className="mdoc-folder-section">
            <div className="mdoc-section-head">
              <h2>
                회사 폴더 <span>{listed.length}</span>
              </h2>
              <button
                className="btn"
                onClick={() => {
                  setNewFolder('')
                  setError('')
                }}
              >
                <FolderPlus size={16} />
                회사 폴더 만들기
              </button>
            </div>
            {newFolder !== null && (
              <form
                className="mdoc-folder-form"
                onSubmit={createFolder}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setNewFolder(null)
                }}
              >
                <label>
                  회사 이름
                  <input
                    value={newFolder}
                    autoFocus
                    maxLength={100}
                    placeholder="폴더에 표시할 회사 이름"
                    onChange={(e) => {
                      setNewFolder(e.target.value)
                      setError('')
                    }}
                  />
                </label>
                <button className="btn primary" type="submit" disabled={!newFolder.trim()}>
                  만들기
                </button>
                <button className="btn" type="button" onClick={() => setNewFolder(null)}>
                  취소
                </button>
                {error && <p role="alert">{error}</p>}
              </form>
            )}
            <div className="mdoc-folder-grid">
              {listed.map((f) => {
                const roleNames = [...new Set(f.jobs.map((j) => j.role).filter(Boolean))]
                const locked = f.docs.filter((d) => isLocked(d, jobs)).length
                return (
                  <button
                    key={f.key}
                    className={'mdoc-folder-card' + (dragging === f.key ? ' drop-here' : '')}
                    aria-label={f.name + ' 폴더 열기'}
                    onClick={() => enter(f.key)}
                    {...dropTarget(f.key, true)}
                  >
                    <span className="mdoc-card-top">
                      {f.jobs[0] ? (
                        <Mark small job={f.jobs[0]} />
                      ) : (
                        <span className="mdoc-card-icon">
                          <Folder size={17} />
                        </span>
                      )}
                      <strong>{f.name}</strong>
                      <ChevronRight size={15} />
                    </span>
                    <span className="mdoc-role-line" title={roleNames.join(', ')}>
                      {roleNames.length
                        ? roleNames.slice(0, 2).join(', ') +
                          (roleNames.length > 2 ? ' 외 ' + (roleNames.length - 2) + '개' : '')
                        : '공고 연결 전'}
                    </span>
                    <span className="mdoc-folder-count">
                      <FolderOpen size={14} />
                      문서 {f.docs.length}개
                      {locked > 0 && (
                        <span>
                          <LockKeyhole size={12} />
                          제출본 {locked}개
                        </span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
            {!listed.length && (
              <div className="mdoc-directory-empty">
                <Folder size={22} />
                <p>회사별로 이력서와 제출본을 모아 두세요.</p>
              </div>
            )}
            {blankCount > 0 && (
              <button className="mdoc-show-empty" onClick={() => setShowAll(!showAll)}>
                {showAll ? '자료 없는 지원 회사 접기' : '자료 없는 지원 회사 ' + blankCount + '곳 보기'}
              </button>
            )}
          </section>
        </>
      ) : (
        <>
          <div className="mdoc-section-head">
            <h2>
              {query ? '찾은 문서' : trash ? '삭제한 문서' : collection ? '문서 목록' : '폴더 안의 문서'}{' '}
              <span>{visible.length}</span>
            </h2>
          </div>
          <section className="panel mdoc-table">
            {visible.length > 0 && (
              <div className="mdoc-row mdoc-label" aria-hidden="true">
                <span>문서명과 종류</span>
                <span>{query || trash || collection ? '폴더와 직무' : '지원 직무'}</span>
                <span>버전</span>
                <span>날짜</span>
                <span />
              </div>
            )}
            {visible.map((d) => {
              const Icon = templates.find((t) => t.kind === d.kind)?.icon || Files
              const job = byJob.get(d.jobId || ''),
                name = ownCompany(d, byJob) || commonName,
                date = docDate(d, job),
                locked = isLocked(d, jobs)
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
                        {!locked && collectionOf(d, jobs) === 'originals'
                          ? ', 원본'
                          : !locked && d.sourceId
                            ? ', 사본'
                            : ''}
                        {d.versions.at(-1)?.file ? ', ' + ext(d.versions.at(-1)?.file).toUpperCase() : ''}
                        {locked ? (
                          <em>
                            <LockKeyhole size={11} />
                            제출본
                          </em>
                        ) : readDraft(d.id) ? (
                          ', 작성 중'
                        ) : (
                          ''
                        )}
                      </small>
                    </span>
                  </span>
                  <span className="mdoc-cell-role" title={[name, job?.role].filter(Boolean).join(' / ')}>
                    {query || trash || collection ? (
                      <>
                        <b>{name}</b>
                        <small>{job?.role || '공고 연결 없음'}</small>
                      </>
                    ) : (
                      job?.role || (d.jobId ? '연결된 공고 없음' : '공고 연결 없음')
                    )}
                  </span>
                  <span className="mdoc-version-count" title={'버전 기록 ' + d.versions.length + '개'}>
                    <History size={12} />v{d.versions.length}
                  </span>
                  <span className="mdoc-cell-date">
                    {dateOf(date.at)}
                    <small>{date.label}</small>
                  </span>
                  <ChevronRight size={15} />
                </button>
              )
            })}
            {!visible.length && (
              <div className="mdoc-empty">
                {query ? <Search size={25} /> : trash ? <Trash2 size={25} /> : <FolderOpen size={25} />}
                <strong>
                  {query || filter || role
                    ? '조건에 맞는 문서가 없어요.'
                    : trash
                      ? '휴지통이 비어 있어요.'
                      : '아직 보관한 문서가 없어요.'}
                </strong>
                <p>
                  {query || filter || role
                    ? '검색어를 바꾸거나 필터를 지워 보세요.'
                    : trash
                      ? '삭제한 문서는 여기에서 복원할 수 있어요.'
                      : collection === 'company'
                        ? '지원 관리에서 회사를 열고 원본을 복사해 첫 지원본을 만드세요.'
                        : collection === 'submitted'
                          ? '회사별 지원본을 열어 제출한 버전을 잠그면 여기에 모여요.'
                          : '파일을 선택하거나 이 폴더에 끌어 놓으세요.'}
                </p>
              </div>
            )}
          </section>
          {canAdd && !query && (
            <button
              className={'mdoc-drop' + (dragging === where ? ' drop-here' : '')}
              type="button"
              disabled={busy}
              onClick={() => void importFile()}
            >
              <Upload size={18} />
              <span>
                <b>{scopeName}에 파일 가져오기</b>
                <small>PDF, Word, Markdown, HTML, 이미지 파일을 한 번에 20개까지, 파일당 64MB까지</small>
              </span>
              <span className="mdoc-pick">파일 선택</span>
            </button>
          )}
        </>
      )}
      {!collection && !trash && !query && !draft && (
        <details className="mdoc-template-picker">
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
      {canAdd && !query && draft && (
        <button className="mdoc-resume" onClick={() => openNew()}>
          <NotebookPen size={16} />
          <span>
            작성 중인 {draft.kind}, {draft.title || '제목 없음'}
          </span>
          이어서 쓰기
          <ArrowRight size={15} />
        </button>
      )}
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

type EditorProps = Props & {
  newKey?: string
  doc?: Doc
  start?: Draft
  folderList: FolderEntry[]
  backLabel: string
  back: () => void
  initialVersionId?: string
  select: (id: string, versionId?: string) => void
  studio?: (id: string) => void
}
function Editor({
  newKey,
  doc,
  start,
  docs,
  jobs,
  onChange,
  toast,
  back,
  select,
  folderList,
  backLabel,
  initialVersionId,
  studio,
}: EditorProps) {
  const draftId = doc?.id || newKey
  const current = doc?.versions.at(-1)
  const deleted = Boolean(doc?.trashedAt)
  const locked = !!doc && !!isLocked(doc, jobs)
  const [editableDraft, setDraft] = useState<Draft>(
    () => readDraft(draftId) || (doc ? draftOf(doc) : start || draftOf()),
  )
  const frozen = !!doc && (locked || deleted)
  const draft = frozen ? draftOf(doc) : editableDraft
  const requestedVersion = initialVersionId
    ? doc?.versions.find((v) => v.id === initialVersionId)
    : undefined
  const [display, setDisplay] = useState<Display>(() => {
    if (requestedVersion) return preferred(requestedVersion.file, requestedVersion.text)
    if (frozen) return preferred(current?.file, current?.text)
    if (draft.file) return preferred(draft.file, draft.text)
    return !doc || readDraft(doc.id) ? 'edit' : preferred(current?.file, current?.text)
  })
  const editor = useRef<HTMLTextAreaElement>(null)
  const [picked, setPicked] = useState(requestedVersion?.id || '')
  const [compare, setCompare] = useState(false)
  const [compareSource, setCompareSource] = useState(false)
  const [action, setAction] = useState<'copy' | 'lock' | 'trash' | 'discard' | ''>('')
  const [copyFor, setCopyFor] = useState('')
  const [copyCompany, setCopyCompany] = useState('')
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
        (draft.company || '') !== (doc.company || '') ||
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
      setPicked((id) => (doc.versions.some((v) => v.id === id) ? id : ''))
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
  const sourceVersion = useMemo(() => {
    if (!doc || !source) return undefined
    if (doc.sourceVersionId) return source.versions.find((v) => v.id === doc.sourceVersionId)
    const first = doc.versions[0]
    const old = /^원본 v(\d+)에서 복사$/.exec(first?.label || '')
    const version = old ? source.versions[Number(old[1]) - 1] : undefined
    return version && version.text === first.text && version.file === first.file ? version : undefined
  }, [doc, source])
  const sourceNumber = source && sourceVersion ? source.versions.indexOf(sourceVersion) + 1 : 0
  const currentGroup = folderKey(job?.company || draft.company)
  const [browseGroup, setBrowseGroup] = useState(currentGroup)
  const browsing = folderList.find((f) => f.key === browseGroup)
  const [navigationOpen, setNavigationOpen] = useState(false)
  const navigate = async (action: () => void) => {
    if (
      dirty &&
      draftFailed &&
      !(await confirmDialog('작성 중인 내용의 임시 저장에 실패했어요. 편집을 끝내고 이동할까요?', {
        title: '저장하지 않은 문서',
        confirmLabel: '이동',
        danger: true,
      }))
    )
      return
    action()
  }
  const children = docs.filter((d) => d.sourceId === doc?.id && !!doc && !d.trashedAt)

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
      next.jobId === (doc.jobId || '') &&
      (next.company || '') === (doc.company || '')
    ) {
      clearDraft(doc.id)
      setDraft(next)
      setDraftFailed(false)
      return
    }
    setDraft(next)
    try {
      localStorage.setItem(origin(draftId), JSON.stringify(next))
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
        company: job?.company || draft.company?.trim() || undefined,
        submittedAt: willLock ? doc?.submittedAt || at : undefined,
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
      clearDraft(draftId)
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
        toast('한 버전에 파일 한 개를 선택해 주세요. 여러 파일은 자료함 목록에 놓으세요.')
        return
      }
      if (
        (draft.file || (draft.text.trim() && draft.text !== current?.text)) &&
        !(await confirmDialog('아직 저장하지 않은 본문에 새 파일의 내용을 넣을까요?', {
          title: '파일 버전 추가',
          confirmLabel: '파일 선택',
        }))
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
    setCompareSource(false)
    const version = id ? doc?.versions.find((v) => v.id === id) : current
    setDisplay(!id && dirty ? 'edit' : preferred(version?.file, version?.text))
  }
  const restore = () => {
    if (!doc || !past || past.id === current?.id || locked || deleted || conflict || dirty) return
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
      clearDraft(draftId)
      setAction('')
      if (doc) {
        setDraft(draftOf(doc))
        choose('')
      } else back()
      return
    }
    if (!doc || !current) return
    if (action === 'lock' && !dirty && !locked) {
      replace({ ...doc, locked: true, submittedAt: new Date().toISOString() })
      toast('제출본을 잠갔어요.')
    }
    if (action === 'trash') {
      replace({ ...doc, trashedAt: new Date().toISOString() })
      back()
      toast('휴지통으로 이동했어요.')
    }
    if (action === 'copy' && chosen) {
      const company = jobs.find((j) => j.id === copyFor)
      const live = latest.current.find((d) => d.id === doc.id)
      if (!live || live.trashedAt || !live.versions.some((v) => v.id === chosen.id)) {
        toast('원본 버전을 다시 선택해 주세요.')
        return
      }
      const copy = copyVersion(live, chosen.id, {
        company: company?.company || copyCompany || undefined,
        jobId: copyFor || undefined,
      })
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
    copy: '사본을 보관할 폴더를 선택하세요. 필요하면 공고도 연결할 수 있어요.',
  }
  return (
    <div className="mdoc">
      <div className="mdoc-heading">
        <button className="mdoc-back" onClick={() => void navigate(back)} disabled={busy}>
          <ArrowLeft size={16} />
          {backLabel}
        </button>
        <span className="mdoc-state">
          {deleted
            ? '휴지통'
            : locked
              ? '제출본'
              : draftFailed
                ? '임시 저장 실패'
                : dirty
                  ? doc || readDraft(draftId)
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
                toast('자료함으로 복원했어요.')
              }}
            >
              <ArchiveRestore size={15} />
              문서 복원
            </button>
          ) : (
            <>
              {doc && studio && doc.kind === '이력서' && (
                <button
                  className="btn"
                  disabled={busy || (dirty && !past && !locked)}
                  title="저장된 최신 버전을 AI와 채팅하며 고쳐요"
                  onClick={() => studio(doc.id)}
                >
                  <Sparkles size={15} />
                  AI와 고치기
                </button>
              )}
              {doc && (
                <button
                  className="btn"
                  disabled={busy || (dirty && !past && !locked)}
                  onClick={() => {
                    setCopyCompany(job?.company || doc?.company || '')
                    setCopyFor('')
                    setAction('copy')
                  }}
                >
                  <Copy size={15} />
                  회사별 사본 만들기
                </button>
              )}
              {doc && !locked && (doc.jobId || doc.company) && (
                <button
                  className="btn"
                  disabled={dirty || busy || !!past}
                  onClick={() => setAction('lock')}
                >
                  <LockKeyhole size={15} />
                  제출본 잠그기
                </button>
              )}
              {past && past.id !== current?.id && !locked && (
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
              <div className="mdoc-location-pickers">
                <label>
                  사본 폴더
                  <FolderPicker
                    name={copyCompany}
                    folders={folderList}
                    label="사본을 보관할 폴더"
                    change={(name) => {
                      setCopyCompany(name)
                      setCopyFor('')
                    }}
                  />
                </label>
                <label>
                  지원 직무
                  <Select
                    aria-label="사본을 연결할 공고"
                    value={copyFor}
                    onChange={(e) => {
                      setCopyFor(e.target.value)
                      const j = jobs.find((v) => v.id === e.target.value)
                      if (j) setCopyCompany(j.company)
                    }}
                  >
                    <option value="">공고 없이 복사</option>
                    {jobs
                      .filter(
                        (j) =>
                          !j.archived &&
                          ['관심 공고', '작성 중'].includes(workflowGroup(j.stage) || '') &&
                          (!copyCompany || folderKey(j.company) === folderKey(copyCompany)),
                      )
                      .map((j) => (
                        <option key={j.id} value={j.id}>
                          {jobName(j)}
                        </option>
                      ))}
                  </Select>
                </label>
              </div>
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
      <button
        className="btn mdoc-nav-toggle"
        aria-expanded={navigationOpen}
        onClick={() => setNavigationOpen(!navigationOpen)}
      >
        <Folders size={16} />
        {navigationOpen ? '문서 탐색 닫기' : '폴더와 버전 보기'}
        <ChevronDown size={14} />
      </button>
      <div className={'mdoc-layout mdoc-reader-layout' + (navigationOpen ? ' nav-open' : '')}>
        <nav className="mdoc-reader-nav" aria-label="문서 탐색">
          <section className="mdoc-nav-section">
            <h3>
              <Folders size={16} />
              폴더와 문서
            </h3>
            <FolderPicker
              label="탐색할 폴더"
              name={browsing?.key === common ? '' : browsing?.name || ''}
              folders={folderList}
              change={(name) => setBrowseGroup(folderKey(name))}
            />
            <div className="mdoc-siblings">
              {browsing?.docs.length ? (
                [...browsing.docs]
                  .sort((a, b) => byName(a.title, b.title))
                  .map((sibling) => (
                    <button
                      type="button"
                      key={sibling.id}
                      aria-current={sibling.id === doc?.id ? 'page' : undefined}
                      disabled={busy}
                      onClick={() => {
                        if (sibling.id !== doc?.id) void navigate(() => select(sibling.id))
                      }}
                    >
                      <FileText size={14} />
                      <span>{sibling.title}</span>
                      {isLocked(sibling, jobs) && <LockKeyhole size={12} aria-label="제출본" />}
                    </button>
                  ))
              ) : (
                <small>보관한 문서가 없어요.</small>
              )}
            </div>
          </section>
          {doc && (
            <section className="mdoc-nav-section">
              <h3>
                <History size={16} />
                버전 기록 <small>{doc.versions.length}</small>
              </h3>
              {!locked && !deleted && (
                <button
                  type="button"
                  className="mdoc-version-add"
                  disabled={readonly}
                  onClick={() => void importVersion()}
                >
                  <Plus size={14} />
                  파일 버전 추가
                </button>
              )}
              <div className="mdoc-timeline">
                {[...doc.versions].reverse().map((v, i) => (
                  <button
                    key={v.id}
                    className={chosen?.id === v.id ? 'active' : ''}
                    aria-current={chosen?.id === v.id ? 'true' : undefined}
                    onClick={() => choose(i === 0 ? '' : v.id)}
                  >
                    <span className="mdoc-timeline-dot" aria-hidden />
                    <span>
                      <b>v{doc.versions.length - i}</b>
                      {!i && <em>최신</em>}
                      <small>{v.label || '수정본'}</small>
                      {children.some((c) => c.sourceVersionId === v.id) && (
                        <small className="mdoc-copied">
                          사본 {children.filter((c) => c.sourceVersionId === v.id).length}개의 원본
                        </small>
                      )}
                      <time dateTime={v.createdAt}>{dateOf(v.createdAt, true)}</time>
                    </span>
                  </button>
                ))}
              </div>
              {doc.versions.length > 1 && (
                <button
                  className="mdoc-nav-link"
                  onClick={() => {
                    if (!past || past.id === current?.id) choose(doc.versions.at(-2)!.id)
                    setCompare(true)
                    setCompareSource(false)
                    setNavigationOpen(false)
                  }}
                >
                  <Columns2 size={14} />
                  버전 비교
                </button>
              )}
            </section>
          )}
          {doc && (source || children.length > 0) && (
            <section className="mdoc-nav-section">
              <h3>
                <Copy size={15} />
                원본과 사본
              </h3>
              {source && (
                <button
                  className="mdoc-nav-link"
                  disabled={busy}
                  onClick={() => void navigate(() => select(source.id, sourceVersion?.id))}
                >
                  <ArrowUpRight size={14} />
                  <span>
                    <small>이 사본의 원본{sourceNumber ? ', v' + sourceNumber : ''}</small>
                    {source.title}
                  </span>
                </button>
              )}
              {children.map((child) => (
                <button
                  key={child.id}
                  className="mdoc-nav-link"
                  disabled={busy}
                  onClick={() => void navigate(() => select(child.id))}
                >
                  <Copy size={13} />
                  <span>
                    <small>
                      {[
                        jobs.find((j) => j.id === child.jobId)?.company || child.company || commonName,
                        doc.versions.some((v) => v.id === child.sourceVersionId)
                          ? 'v' +
                            (doc.versions.findIndex((v) => v.id === child.sourceVersionId) + 1) +
                            '에서 복사'
                          : '사본',
                      ].join(', ')}
                    </small>
                    {child.title}
                  </span>
                </button>
              ))}
            </section>
          )}
        </nav>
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
            <label>
              종류
              <Select
                aria-label="문서 종류"
                disabled={readonly}
                value={draft.kind}
                onChange={(e) => change({ kind: e.target.value })}
              >
                {templates.map((t) => (
                  <option key={t.kind}>{t.kind}</option>
                ))}
              </Select>
            </label>
            <label>
              보관 폴더
              <FolderPicker
                label="보관 폴더"
                folders={folderList}
                name={job?.company || draft.company || ''}
                disabled={readonly}
                change={(name) => change({ company: name, jobId: '' })}
              />
            </label>
            <label>
              지원 직무
              <Select
                aria-label="연결할 공고"
                disabled={readonly}
                value={draft.jobId}
                onChange={(e) =>
                  change({
                    jobId: e.target.value,
                    company:
                      jobs.find((j) => j.id === e.target.value)?.company || job?.company || draft.company,
                  })
                }
              >
                <option value="">공고 연결 안 함</option>
                {jobs
                  .filter(
                    (j) =>
                      (!j.archived || draft.jobId === j.id) &&
                      (!(job?.company || draft.company) ||
                        folderKey(j.company) === folderKey(job?.company || draft.company)),
                  )
                  .map((j) => (
                    <option key={j.id} value={j.id}>
                      {jobName(j)}
                    </option>
                  ))}
              </Select>
            </label>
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
              <Clock3 size={14} />
              {compare && past.id !== current?.id && !compareSource
                ? 'v' + (index + 1) + '과 최신 v' + (doc?.versions.length || 0) + ' 비교'
                : 'v' + (index + 1) + (past.label ? ', ' + past.label : '')}
              {past.id !== current?.id && (
                <button
                  onClick={() => {
                    setCompareSource(false)
                    setCompare(!compare)
                  }}
                >
                  {compare ? '본문 보기' : '최신 버전과 비교'}
                </button>
              )}
              <button aria-label="최신 버전으로 돌아가기" onClick={() => choose('')}>
                <X size={14} />
              </button>
            </div>
          )}
          {sourceVersion && (
            <div className="mdoc-source-compare">
              <span>
                <Copy size={14} />
                {source?.title}, 원본 v{sourceNumber}
              </span>
              <button
                className="btn"
                aria-pressed={compareSource}
                onClick={() => {
                  setCompareSource(!compareSource)
                  setCompare(false)
                }}
              >
                <Columns2 size={14} />
                {compareSource ? '비교 닫기' : '원본과 비교'}
              </button>
            </div>
          )}
          {sourceVersion && compareSource ? (
            <section className="mdoc-diff" aria-label="복사 당시 원본과 비교">
              <h3>
                원본 v{sourceNumber} →{' '}
                {dirty && !past ? '작성 중인 본문' : '사본 v' + (past ? index + 1 : doc?.versions.length)}{' '}
                비교
              </h3>
              <p>− 원본에서 뺀 본문　+ 사본에 더한 본문</p>
              {!sourceVersion.text && !text && sourceVersion.file !== selectedFile ? (
                <p>두 파일에서 비교할 텍스트를 찾지 못했어요. 원본 파일을 열어 확인해 주세요.</p>
              ) : (
                <Changes before={sourceVersion.text} after={text} />
              )}
            </section>
          ) : past && compare ? (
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
                  편집과 미리보기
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
                    <DocumentText text={text} className="mdoc-render" />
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
                {doc ? '파일로 버전 추가' : '파일에서 가져오기'}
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
        <aside className="mdoc-side mdoc-reader-tools" aria-label="문서 작업">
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
            <button onClick={() => download('pdf')} disabled={busy || !text.trim()}>
              <FileText size={14} />
              본문을 A4 PDF로 저장
            </button>
            <button onClick={() => download('markdown')} disabled={busy || !text.trim()}>
              <Download size={14} />
              Markdown으로 저장
            </button>
          </div>
          {!deleted && (
            <div className="mdoc-tools">
              {!past && (dirty || !doc) && (
                <button disabled={busy} onClick={() => setAction('discard')}>
                  <RotateCcw size={14} />
                  작성 취소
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
