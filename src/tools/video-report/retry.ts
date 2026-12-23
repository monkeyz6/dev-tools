import { videoIsMaterialKind, type VideoCaseKind, type VideoRecord } from './types.ts'
import { klingIsDeleteKind, klingIsManagementKind } from './kling-assets.ts'

export type VideoRetryAction = 'requery' | 'resubmit'

export type VideoRetryCase = {
  selected: boolean
  status: 'idle' | 'running' | 'pass' | 'fail' | 'error'
  kind: VideoCaseKind
  def: { expect: string }
  result?: (Pick<VideoRecord, 'taskId' | 'taskStatus' | 'kind' | 'videoUrl'> & { targets?: VideoRecord['targets'] }) | null
}

function videoTaskSucceeded(st: string) {
  return st === 'succeeded' || st === 'success' || st === 'completed'
}

function videoTaskFailed(st: string) {
  return st === 'failed' || st === 'failure' || st === 'cancelled' || st === 'expired' || st === 'unknown'
}

/**
 * 能否手动重试查询：拿到了任务 id、不是素材类记录，且任务还没到终态
 * （succeeded 但没拿到 video_url 也算——可能是响应被截断，再查一次）。
 */
export function videoCanRequery(rec: Pick<VideoRecord, 'taskId' | 'taskStatus' | 'kind' | 'videoUrl'> & { targets?: VideoRecord['targets'] }): boolean {
  if (!rec.taskId || videoIsMaterialKind(rec.kind) || klingIsManagementKind(rec.kind) || rec.kind === 'task-cancel') return false
  const st = rec.taskStatus || ''
  if (videoTaskFailed(st)) return false
  if (rec.kind === 'context-ir' && videoTaskSucceeded(st)) {
    const prompt = typeof rec.targets?.enhancedPrompt === 'string' ? rec.targets.enhancedPrompt.trim() : ''
    if (prompt) return false
  }
  if (videoTaskSucceeded(st) && rec.videoUrl) return false
  return true
}

export function videoReprobeSrc(rec: Pick<VideoRecord, 'videoUrl' | 'targets'>): string | null {
  const uri = typeof rec.targets?.outputUri === 'string' ? rec.targets.outputUri : ''
  if (/^https?:\/\//i.test(uri)) return uri
  if (rec.videoUrl && /^https?:\/\//i.test(rec.videoUrl)) return rec.videoUrl
  if (rec.videoUrl && (rec.videoUrl.startsWith('blob:') || rec.videoUrl.startsWith('data:'))) return rec.videoUrl
  return null
}

export function videoHasUsableProbe(rec: Pick<VideoRecord, 'probe'>): boolean {
  return !!(rec.probe && rec.probe.w && rec.probe.h && rec.probe.duration > 0)
}

/**
 * 能否重新识别成片：有地址或已有元数据，且还没读到宽高、或校验未通过。
 * 只重探 / 重算校验，不重提任务。已通过的不再打扰。
 */
export function videoCanReprobe(rec: Pick<VideoRecord, 'videoUrl' | 'probe' | 'kind' | 'targets' | 'ok' | 'checks'>): boolean {
  if (videoIsMaterialKind(rec.kind) || klingIsManagementKind(rec.kind) || rec.kind === 'task-cancel') return false
  const src = videoReprobeSrc(rec)
  const probed = videoHasUsableProbe(rec)
  if (!src && !probed) return false
  if (!probed) return true
  if (rec.ok === false) return true
  return (rec.checks || []).some(c => !c.info && !c.pass)
}

export function videoRetryAction(rec: Pick<VideoRecord, 'taskId' | 'taskStatus' | 'kind' | 'videoUrl'> | null | undefined): VideoRetryAction {
  return rec && videoCanRequery(rec) ? 'requery' : 'resubmit'
}

export function videoRetrySortRank(c: { kind: VideoCaseKind; def: { expect: string } }): number {
  if (c.kind === 'material-group') return 0
  if (videoIsMaterialKind(c.kind)) return 1
  // 清理主体排清理音色前：主体可能带出自动建的音色（autoVoiceId），主体先删清账更干净
  if (c.kind === 'kling-delete-elements') return 4
  if (c.kind === 'kling-delete-voices') return 5
  if (c.def.expect === 'reject') return 3
  return 2
}

export function videoRetrySort<T extends { kind: VideoCaseKind; def: { expect: string } }>(list: T[]): T[] {
  return [...list].sort((a, b) => videoRetrySortRank(a) - videoRetrySortRank(b))
}

/** 已勾选且请求失败的用例，按与批量运行相同的顺序（素材组 → 素材登记 → 普通 → 拒绝类） */
export function videoRetryTargets<T extends VideoRetryCase>(cases: T[]): T[] {
  // mgmtProduced 是「未被拒绝」的判分结果不是请求错误：重跑只会再建一个资源
  return videoRetrySort(cases.filter(c => c.selected && c.status === 'error' && c.result?.targets?.mgmtProduced !== true))
}

/** 重试名单里带了管理创建用例时，把两条清理用例也挂上：重跑会新建资源，旧资源留给清理收尾。 */
export function videoRetryWithCleanup<T extends { id: string; kind: VideoCaseKind; def: { expect: string } }>(list: T[], allCases: T[]): T[] {
  if (!list.some(c => c.kind === 'kling-voice-create' || c.kind === 'kling-element-create')) return list
  const ids = new Set(list.map(c => c.id))
  const cleanup = allCases.filter(c => klingIsDeleteKind(c.kind) && !ids.has(c.id))
  // 过一遍统一排序：清理用例落在末尾，且「删除主体」在「删除音色」之前
  return cleanup.length ? videoRetrySort([...list, ...cleanup]) : list
}
