export type AIProviderId = 'codex' | 'claude' | 'anthropic' | 'xai' | 'openai' | 'gemini'
export interface StageChoice {
  label: string
  stage: string
}
export interface ScanDay {
  day: string
  runs: number
  added: number
  checked: number
  failed: number
  missing: number
  lastAt: string
  postings: { id: string; company: string; role: string; at: string }[]
}
export interface Job {
  id: string
  decision?: 'pending' | 'accepted' | 'rejected'
  decisionAt?: string
  company: string
  role: string
  stage: string
  notes: string
  notesFormat?: 'markdown'
  url: string
  deadline: string
  time?: string
  priority?: string
  status?: string
  source?: string
  appliedAt?: string
  closedAt?: string
  step?: string
  resultStage?: string
  resultName?: string
  resultNote?: string
  history?: {
    beforeChange?: boolean
    at: string
    stage: string
    appliedAt?: string
    closedAt?: string
    step?: string
    resultStage?: string
    resultName?: string
    resultNote?: string
  }[]
  checked?: string
  notion?: string
  archived?: boolean
}
export interface Version {
  id: string
  text: string
  file?: string
  createdAt: string
  sha256?: string
  label?: string
}
export interface Doc {
  id: string
  title: string
  kind: string
  jobId?: string
  company?: string
  submittedAt?: string
  versions: Version[]
  trashedAt?: string
  locked?: boolean
  draftOriginJobId?: string
  sourceVersionId?: string
  sourceId?: string
  updatedAt: string
}
export interface ResumeEdit {
  id: string
  find: string
  replace: string
  reason: string
  all?: boolean
  status?: 'applied' | 'skipped' | 'stale'
}
export interface ResumeChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  at: string
  edits?: ResumeEdit[]
  model?: string
  error?: boolean
}
export interface ResumeChat {
  baseVersionId: string
  draft: string
  messages: ResumeChatMessage[]
  provider?: AIProviderId
  jobId?: string
  updatedAt: string
}
export interface Plan {
  id: string
  title: string
  date: string
  time: string
  jobId?: string
  done: boolean
  daruId?: string
  dirty?: boolean
}
export interface Routine {
  id: string
  title: string
  time: string
  days: number[]
  done: string[]
}
export interface Settings {
  aiProvider?: AIProviderId
  aiModels?: Partial<Record<AIProviderId, string>>
  // Outcomes and steps the user typed, offered again on other postings.
  customResults?: StageChoice[]
  customSteps?: StageChoice[]
  scanReport?: boolean
  theme?: 'dark' | 'light' | 'system'
  scanInterval?: number
  watchCompanies?: boolean
  researchAuto?: boolean
  notify: boolean
  login: boolean
  auto: boolean
  scanTime: string
  updates: boolean
  include: string
  exclude: string
  prefer: string
  feeds: string
  daru: boolean
  goal: string
}
export interface CompanyLinks {
  name?: string
  website?: string
  careers?: string
  logo?: string
}
export interface State {
  mcpChanges?: {
    requestId: string
    action: string
    status: 'applied' | 'blocked'
    source: string
    at: string
    entityId?: string
    message?: string
    hash: string
  }[]
  profile?: { strengths: string; preferences: string; avoid: string; lessons: string; updatedAt?: string }
  resumeChats?: Record<string, ResumeChat>
  preparations?: Record<
    string,
    { question: string; kind: string; answer: string; sources: string[]; updatedAt: string }
  >
  interviews?: import('./InterviewRecords').InterviewRecord[]
  documentFolders?: { id: string; name: string }[]
  companies?: Record<string, CompanyLinks>
  jobs: Job[]
  docs: Doc[]
  events: Plan[]
  routines: Routine[]
  settings: Settings
  coach: any
  scan?: {
    unread?: string[]
    reportedAt?: string
    log?: ScanDay[]
    retired?: Job[]
    fullAt?: string
    lastRun?: {
      mode: 'all' | 'retry'
      at: string
      attempted: number
      succeeded: number
      failed: number
      missing?: number
      added: number
    }
    at: string
    message: string
    found: Job[]
    sources?: {
      at?: string
      company: string
      url: string
      provider: string
      ok: boolean
      total: number
      matched: number
      error?: string
      warning?: string
      missing?: boolean
    }[]
    failed?: number
    missing?: number
    checked?: number
  }
  dismissed: string[]
}
type Action = (action: string, payload?: any) => Promise<any>
declare global {
  interface Window {
    moa: {
      dropDocuments: (files: File[]) => Promise<any>
      doc: Action
      coach: Action
      daru: Action
      call: Action
      subscribe: (f: (data: any) => void) => () => void
    }
  }
}
