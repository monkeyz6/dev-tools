import type { VideoCheck, VideoExpect, VideoRecord } from './types'

export type VideoSupportLevel = 'ok' | 'partial' | 'fail'

export function videoVerdict(checks: VideoCheck[]): { level: 'ok' | 'fail' | 'warn'; text: string } {
  const real = checks.filter(x => !x.info)
  const fail = real.filter(x => !x.pass).length
  if (!real.length) return { level: 'warn', text: '无校验项' }
  if (!fail) return { level: 'ok', text: `通过 ${real.length}/${real.length}` }
  return { level: 'fail', text: `${real.length - fail}/${real.length} 通过` }
}

export function videoClassify(r: VideoRecord): 'pass' | 'fail' | 'error' {
  return !r.ok ? 'error' : (videoVerdict(r.checks || []).level === 'ok' ? 'pass' : 'fail')
}

/** 待核实单独成档，不并进通过 / 未通过 / 请求失败。 */
export function videoScoreBucket(r: VideoRecord): 'pass' | 'fail' | 'error' | 'unverified' {
  if (r.expect === 'unverified') return 'unverified'
  return videoClassify(r)
}

/** 工作台徽章和通过数：已有结果认记录上的 expect（旧记录缺省 success）；还没跑的按当前模型现算。 */
export function videoWorkbenchExpect(hasResult: boolean, stored: VideoExpect | undefined, live: VideoExpect): VideoExpect {
  if (hasResult) return stored ?? 'success'
  return live
}

const VIDEO_CAPABILITY_ORDER = ['request', 'task', 'cancel', 'prompt', 'taskType', 'videoUrl', 'officialHost', 'probe', 'resolution', 'duration', 'ratio', 'audio', 'echo', 'watermark', 'usage', 'external', 'taskList', 'lastFrame', 'draft', 'reject', 'passthrough', 'material', 'voice', 'element', 'resource', 'bill', 'assetList', 'cleanup'] as const
const VIDEO_CAPABILITY_LABEL: Record<string, string> = {
  request: '接口连通',
  task: '任务成功',
  cancel: '取消任务',
  prompt: '增强提示词',
  taskType: '任务类型',
  videoUrl: '返回视频地址',
  officialHost: '官方成片域名',
  probe: '成片可读',
  resolution: '分辨率档位',
  duration: '时长',
  ratio: '宽高比',
  audio: '音轨',
  echo: '参数回显',
  watermark: '水印地址',
  usage: '用量对账',
  external: '自定义任务 id',
  taskList: '任务列表',
  lastFrame: '返回尾帧',
  draft: '样片复用',
  reject: '拒绝 / 审核',
  passthrough: '错误透传',
  material: '素材登记',
  voice: '音色资源',
  element: '主体资源',
  resource: '资源归属',
  assetList: '资源列表',
  cleanup: '资源清理',
  bill: '账单',
}

function videoCapabilityKey(rawName: string): string | null {
  if (rawName.startsWith('请求成功') || rawName.startsWith('OpenAPI')) return 'request'
  if (rawName === '任务状态' || rawName === '任务 id') return 'task'
  if (rawName === '取消接口') return 'cancel'
  if (rawName === '增强提示词') return 'prompt'
  if (rawName === '任务类型') return 'taskType'
  if (rawName === '视频地址') return 'videoUrl'
  if (rawName === '官方域名') return 'officialHost'
  if (rawName === '成片元数据') return 'probe'
  if (rawName === '分辨率') return 'resolution'
  if (rawName === '时长' || rawName === '回显时长') return 'duration'
  if (rawName === '宽高比') return 'ratio'
  if (rawName === '音轨') return 'audio'
  if (rawName.endsWith('回显')) return 'echo'
  if (rawName === '水印地址') return 'watermark'
  if (rawName === 'usage') return 'usage'
  if (rawName === 'external_id' || rawName === 'external_task_ids') return 'external'
  if (rawName === '任务列表') return 'taskList'
  if (rawName.startsWith('尾帧')) return 'lastFrame'
  if (rawName.startsWith('样片复用')) return 'draft'
  if (rawName === '预期拒绝' || rawName === '预期不支持' || rawName === '错误体') return 'reject'
  // 素材错误透传用例的核心校验：HTTP 严格 400、Error 位置与 Code / Message 透传、未建出素材。
  // 不进矩阵的话「预期拒绝」任意 4xx 就过，能力一览会把透传失败的批次标绿；
  // 「素材未创建」以素材开头，须先于下面的 material 规则命中，否则泄漏素材会错打红「素材登记」
  if (rawName === 'HTTP 状态' || rawName === '错误位置' || rawName === '错误 Code' || rawName === '错误 Message' || rawName === '素材未创建') return 'passthrough'
  if (rawName.startsWith('素材') || rawName.startsWith('素材组')) return 'material'
  if (rawName === 'voice_id' || rawName === 'voice_name' || rawName === 'trial_url') return 'voice'
  if (rawName === 'owned_by') return 'resource'
  if (rawName.startsWith('element_') || rawName === 'reference_type' || rawName === 'tag_list') return 'element'
  if (rawName === '自定义列表' || rawName === '官方列表') return 'assetList'
  if (rawName === '删除主体' || rawName === '删除音色') return 'cleanup'
  if (rawName === 'final_unit_deduction' || rawName === 'final_balance_deduction') return 'bill'
  return null
}

export interface VideoCapabilityRow {
  key: string
  label: string
  passedCases: number
  totalCases: number
  level: VideoSupportLevel
  sample: string | null
}

export interface VideoCaseRow {
  id: string
  index: number
  caseName: string
  /** 拒绝 / 不支持类用例：通过表示「已按预期拒绝」 */
  expect: VideoExpect
  status: 'pass' | 'fail' | 'error' | 'unverified'
  /** 拒绝类用例 status=error 时区分「真出片」与「请求异常」 */
  negativeProduced: boolean
  httpStatus: number
  durationMs: number
  sizeText: string
  passedChecks: number
  totalChecks: number
  issue: string | null
}

export interface VideoReportSummary {
  overall: {
    total: number
    passed: number
    failed: number
    errored: number
    passRate: number | null
    /** 照发但不计入通过、未通过、请求异常的条数 */
    unverified: number
    avgDurationMs: number
    level: VideoSupportLevel
    verdictText: string
    headline: string
  }
  capabilities: VideoCapabilityRow[]
  rows: VideoCaseRow[]
  meta: {
    models: string[]
    channels: string[]
    firstAt: number | null
    lastAt: number | null
  }
}

const uniq = (list: string[]) => Array.from(new Set(list.filter(Boolean)))

function videoCheckSummaryText(c: VideoCheck): string {
  return `${c.name}：请求 ${String(c.target)} → 实际 ${String(c.actual)}`
}

function videoTruncate(s: string, max = 140): string {
  return s.length > max ? s.slice(0, max) + '…' : s
}

/** 拒绝 / 不支持类用例没按预期拒绝时：真出片了才是「未被拒绝」，没出片（素材拉取失败、5xx、超时）是「请求异常」 */
export function videoNegativeProduced(r: Pick<VideoRecord, 'videoUrl'> & { targets?: VideoRecord['targets'] }): boolean {
  return !!r.videoUrl || r.targets?.mgmtProduced === true
}

function videoIssueText(r: VideoRecord, firstFail: VideoCheck | null): string | null {
  const negative = r.expect === 'reject' || r.expect === 'unsupported'
  if (negative && firstFail && !r.ok) return videoTruncate(`${videoNegativeProduced(r) ? '未被拒绝' : '请求异常'}：${String(firstFail.actual)}`)
  if (!r.ok) return videoTruncate(r.error || (firstFail ? videoCheckSummaryText(firstFail) : `HTTP ${r.status || 0}`))
  return firstFail ? videoTruncate(videoCheckSummaryText(firstFail)) : null
}

/** 待核实不进通过率，问题列仍写出这次实际发生了什么。 */
function videoUnverifiedNote(r: VideoRecord, firstFail: VideoCheck | null): string {
  if (!r.ok) return videoTruncate(r.error || (firstFail ? videoCheckSummaryText(firstFail) : `HTTP ${r.status || 0}`))
  if (firstFail) return videoTruncate(videoCheckSummaryText(firstFail))
  if (r.kind === 'context-ir') return '有增强提示词'
  if (r.videoUrl) return '已出片'
  return '已完成'
}

export function videoBuildReportSummary(records: VideoRecord[]): VideoReportSummary {
  const rows: VideoCaseRow[] = records.map((r, i) => {
    const real = (r.checks || []).filter(x => !x.info)
    const firstFail = real.find(x => !x.pass) || null
    const size = r.probe && r.probe.w > 0 ? `${r.probe.w}×${r.probe.h}` : ''
    const unverified = r.expect === 'unverified'
    return {
      id: r.id,
      index: i + 1,
      caseName: r.caseName || '（未命名用例）',
      expect: r.expect ?? 'success',
      status: unverified ? 'unverified' as const : videoClassify(r),
      negativeProduced: videoNegativeProduced(r),
      httpStatus: r.status || 0,
      durationMs: r.durationMs || 0,
      sizeText: size || '—',
      passedChecks: real.filter(x => x.pass).length,
      totalChecks: real.length,
      issue: unverified ? videoUnverifiedNote(r, firstFail) : videoIssueText(r, firstFail),
    }
  })

  const buckets = new Map<string, { passedCases: number; totalCases: number; sample: string | null }>()
  for (const r of records) {
    if (r.expect === 'unverified') continue
    const seen = new Map<string, { pass: boolean; sample: string | null }>()
    for (const c of r.checks || []) {
      if (c.info) continue
      const key = videoCapabilityKey(c.name)
      if (!key) continue
      // 取消用例：任务 id 合格不等于任务成功；请求异常时判断不了接口在不在，不能算不支持
      if (r.kind === 'task-cancel' && ((key === 'task' && c.pass) || (key === 'cancel' && !r.ok))) continue
      const prev = seen.get(key)
      const pass = (prev ? prev.pass : true) && c.pass
      const failText = key === 'request'
        ? videoTruncate(r.error || videoCheckSummaryText(c))
        : videoTruncate(videoCheckSummaryText(c))
      const sample = c.pass ? (prev?.sample ?? null) : (prev?.sample ?? failText)
      seen.set(key, { pass, sample })
    }
    for (const [key, v] of seen) {
      const b = buckets.get(key) || { passedCases: 0, totalCases: 0, sample: null }
      b.totalCases += 1
      if (v.pass) b.passedCases += 1
      else if (!b.sample) b.sample = v.sample
      buckets.set(key, b)
    }
  }

  const orderOf = (key: string) => {
    const i = (VIDEO_CAPABILITY_ORDER as readonly string[]).indexOf(key)
    return i < 0 ? VIDEO_CAPABILITY_ORDER.length : i
  }
  const capabilities: VideoCapabilityRow[] = Array.from(buckets.entries())
    .map(([key, b]) => ({
      key,
      label: VIDEO_CAPABILITY_LABEL[key] || key,
      passedCases: b.passedCases,
      totalCases: b.totalCases,
      level: (b.passedCases === b.totalCases ? 'ok' : b.passedCases === 0 ? 'fail' : 'partial') as VideoSupportLevel,
      sample: b.sample,
    }))
    .sort((a, b) => orderOf(a.key) - orderOf(b.key))

  const scored = rows.filter(x => x.status !== 'unverified')
  const unverified = rows.length - scored.length
  const total = scored.length
  const passed = scored.filter(x => x.status === 'pass').length
  const failed = scored.filter(x => x.status === 'fail').length
  const errored = scored.filter(x => x.status === 'error').length
  const unsupported = capabilities.filter(c => c.level !== 'ok').length
  const note = unverified ? ` · ${unverified} 条待核实` : ''
  const level: VideoSupportLevel = total === 0 && unverified > 0 ? 'partial' : errored > 0 ? 'fail' : failed > 0 ? 'partial' : 'ok'
  const verdictText = total === 0 && unverified > 0 ? '待核实' : level === 'ok' ? '全部通过' : level === 'partial' ? '部分能力不支持' : '存在请求失败'
  const headline = total === 0
    ? (unverified > 0 ? `${unverified} 条待核实，没有计入通过率的用例` : '没有可展示的测试记录')
    : level === 'ok'
      ? `${total} 个用例全部通过，所测参数均被正确支持${note}`
      : errored > 0
        ? `${passed}/${total} 个用例通过 · ${errored} 个请求失败${unsupported ? ` · ${unsupported} 项能力未完整支持` : ''}${note}`
        : `${passed}/${total} 个用例通过 · ${unsupported} 项能力未完整支持${note}`

  const times = records.map(r => r.time).filter(t => typeof t === 'number')
  return {
    overall: {
      total, passed, failed, errored,
      passRate: total ? passed / total : null,
      unverified,
      avgDurationMs: total ? Math.round(records.filter(r => r.expect !== 'unverified').reduce((s, r) => s + (r.durationMs || 0), 0) / total) : 0,
      level, verdictText, headline,
    },
    capabilities,
    rows,
    meta: {
      models: uniq(records.map(r => r.model)),
      channels: uniq(records.map(r => r.channelName)),
      firstAt: times.length ? Math.min(...times) : null,
      lastAt: times.length ? Math.max(...times) : null,
    },
  }
}
