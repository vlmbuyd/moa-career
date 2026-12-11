export interface Job {
  id: string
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
  history?: { at: string; stage: string }[]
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
  versions: Version[]
  trashedAt?: string
  locked?: boolean
  sourceId?: string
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
  theme?: 'dark' | 'light' | 'system'
  scanInterval?: number
  watchCompanies?: boolean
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
  companies?: Record<string, CompanyLinks>
  jobs: Job[]
  docs: Doc[]
  events: Plan[]
  routines: Routine[]
  settings: Settings
  coach: any
  scan?: {
    at: string
    message: string
    found: Job[]
    sources?: {
      company: string
      url: string
      provider: string
      ok: boolean
      total: number
      matched: number
      error?: string
    }[]
    failed?: number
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
