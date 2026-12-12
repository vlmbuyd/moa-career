import type { Job, State } from '../src/types'
type Decision = 'pending' | 'accepted' | 'rejected'
type ReviewState = Pick<State, 'jobs' | 'scan' | 'dismissed'>
export function decisionOf(job: Pick<Job, 'stage' | 'decision'>): Decision
export function isCommitted(job: Pick<Job, 'stage' | 'decision'>): boolean
export function normalizeDecisions(state: Pick<State, 'jobs'>): { jobs: Job[]; changed: boolean }
export function decideJob(
  state: ReviewState,
  command: { id: string; decision: Decision },
  at?: string,
): { changes: Partial<State>; job: Job; decision: Decision }
export function reviewCandidates(state: ReviewState): { pending: Job[]; rejected: Job[]; archived: Job[] }

export function postingKey(raw: string): string
