import type { Doc, Job } from './types'
import { workflowGroup } from './workflow'

export const applicationKinds = ['이력서', '포트폴리오', '자기소개서']
export function isLocked(doc: Doc, jobs: Job[]) {
  if (doc.locked) return true
  if (!applicationKinds.includes(doc.kind)) return false
  const job = jobs.find((j) => j.id === doc.jobId)
  if (!job) return false
  const group = workflowGroup(job.stage)
  return group === '제출 후 진행' || (group === '결과 기록' && (job.stage !== '포기' || !!job.appliedAt))
}
export const isOriginal = (doc: Doc) =>
  !doc.trashedAt &&
  !doc.company?.trim() &&
  !doc.jobId &&
  !doc.sourceId &&
  !doc.locked &&
  applicationKinds.includes(doc.kind)
export const collectionLabels = {
  originals: '이력서 원본',
  company: '회사별 지원본',
  submitted: '제출본',
} as const
export type Collection = keyof typeof collectionLabels
export function collectionOf(doc: Doc, jobs: Job[]): Collection | undefined {
  if (doc.trashedAt) return
  if (isLocked(doc, jobs)) return 'submitted'
  if (!applicationKinds.includes(doc.kind)) return
  if (doc.kind === '이력서' && isOriginal(doc)) return 'originals'
  if (doc.company?.trim() || doc.jobId) return 'company'
}

// A company copy retains the chosen source revision's file and checksum.
export function copyVersion(
  source: Doc,
  versionId: string,
  target: Pick<Doc, 'jobId' | 'company' | 'draftOriginJobId'>,
): Doc {
  const index = source.versions.findIndex((v) => v.id === versionId)
  if (source.trashedAt || index < 0) throw Error('원본 버전을 다시 선택해 주세요.')
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    title: target.company ? target.company + ' / ' + source.title : source.title + ' 사본',
    kind: source.kind,
    ...target,
    updatedAt: now,
    sourceId: source.id,
    sourceVersionId: versionId,
    versions: [
      {
        ...source.versions[index],
        id: crypto.randomUUID(),
        createdAt: now,
        label: '원본 v' + (index + 1) + '에서 복사',
      },
    ],
  }
}
