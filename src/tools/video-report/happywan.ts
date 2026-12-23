import type { VideoCaseDef, VideoCheck, VideoExpect, VideoRecord } from './types.ts'
import { vidCheckRatio } from '../../shared/video-meta.ts'

/** 官方异步视频合成。网关根另见 videoHappyWanUrl，这里不要带 /qwen。 */
export const HAPPYWAN_CREATE_ENDPOINT = '/api/v1/services/aigc/video-generation/video-synthesis'
export const HAPPYWAN_DEFAULT_MODEL = 'happywan'

export const HAPPYWAN_MODEL_OPTIONS = [
  'happywan',
  'happywan-prime',
  'happywan-prime-us',
].map(m => ({ value: m, label: m }))

/** 官方像素表。1080P 的 1:1 是 1440×1440，不能套 Seedance 的 16:9 面积档。 */
export const HAPPYWAN_PIXELS: Record<string, Record<string, [number, number]>> = {
  '480P': {
    '16:9': [854, 480], '4:3': [752, 560], '1:1': [640, 640],
    '3:4': [560, 752], '9:16': [480, 854], '21:9': [992, 432],
  },
  '720P': {
    '16:9': [1280, 720], '4:3': [1112, 834], '1:1': [960, 960],
    '3:4': [834, 1112], '9:16': [720, 1280], '21:9': [1470, 630],
  },
  '1080P': {
    '16:9': [1920, 1080], '4:3': [1664, 1248], '1:1': [1440, 1440],
    '3:4': [1248, 1664], '9:16': [1080, 1920], '21:9': [2206, 946],
  },
  '4K': {
    '16:9': [3840, 2160], '4:3': [3336, 2502], '1:1': [2880, 2880],
    '3:4': [2502, 3336], '9:16': [2160, 3840], '21:9': [4410, 1890],
  },
}

const HAPPYWAN_SR: Record<string, number> = { '480P': 480, '720P': 720, '1080P': 1080, '4K': 2160 }
const DURATION_TOL = 1
const RATIO_TOL = 0.05
const AUTH_HTTP = new Set([401, 403, 408, 429])

type HappyWanMediaType = 'first_frame' | 'last_frame' | 'reference_image' | 'reference_video' | 'reference_audio'
type HappyWanTaskType = 'auto' | 'reference' | 'edit' | 'extend'

interface HappyWanSpec {
  /** 不写则请求里不带 reference_task_type。视频延长的实测请求就是这样。 */
  taskType?: HappyWanTaskType
  media: HappyWanMediaType[]
  dynamicRange?: 'hdr'
  promptExtend?: boolean
}

const MEDIA_KEY: Record<HappyWanMediaType, 'firstFrame' | 'lastFrame' | 'refImage' | 'refVideo' | 'refAudio'> = {
  first_frame: 'firstFrame',
  last_frame: 'lastFrame',
  reference_image: 'refImage',
  reference_video: 'refVideo',
  reference_audio: 'refAudio',
}

const MEDIA_LABEL: Record<HappyWanMediaType, string> = {
  first_frame: '首帧',
  last_frame: '尾帧',
  reference_image: '参考图',
  reference_video: '参考视频',
  reference_audio: '参考音频',
}

const HAPPYWAN_SPEC: Record<string, HappyWanSpec> = {
  'happywan:t2v-480': { taskType: 'auto', media: [] },
  'happywan:t2v-720': { taskType: 'auto', media: [] },
  'happywan:t2v-1080': { taskType: 'auto', media: [] },
  'happywan:t2v-auto': { taskType: 'auto', media: [] },
  'happywan:i2v-first': { taskType: 'auto', media: ['first_frame'] },
  'happywan:i2v-last': { taskType: 'auto', media: ['last_frame'] },
  'happywan:i2v-frames': { taskType: 'auto', media: ['first_frame', 'last_frame'] },
  'happywan:ref': { taskType: 'reference', media: ['reference_image', 'reference_video', 'reference_audio'] },
  'happywan:ref-image-audio': { taskType: 'reference', media: ['reference_image', 'reference_audio'] },
  'happywan:edit': { taskType: 'edit', media: ['reference_video'] },
  'happywan:extend': { media: ['reference_video'], promptExtend: true },
  'happywan:t2v-mov': { taskType: 'auto', media: [] },
  'happywan:t2v-4k-hdr': { taskType: 'auto', media: [], dynamicRange: 'hdr' },
  'happywan:cancel': { taskType: 'auto', media: [] },
  'happywan:reject-duration': { taskType: 'auto', media: [] },
  'happywan:reject-8k': { taskType: 'auto', media: [] },
  'happywan:reject-mix': { taskType: 'auto', media: ['first_frame', 'reference_image'] },
  'happywan:reject-edit-ratio': { taskType: 'edit', media: ['reference_video'] },
  'happywan:reject-hdr-720': { taskType: 'auto', media: [], dynamicRange: 'hdr' },
}

export const HAPPYWAN_CASE_DEFS: VideoCaseDef[] = [
  {
    id: 'happywan:t2v-480', name: '文生 · 480P · 16:9 · 5s', kind: 't2v', expect: 'success',
    desc: '只传文本。reference_task_type=auto，resolution=480P，ratio=16:9，duration=5，audio=false',
    params: { resolution: '480P', ratio: '16:9', duration: 5, generate_audio: false },
  },
  {
    id: 'happywan:t2v-720', name: '文生 · 720P · 21:9 · 5s', kind: 't2v', expect: 'success',
    desc: 'audio=true，watermark=true，return_last_frame=true。尾帧地址必须有，图片尺寸与成片一致。水印只记被接受',
    params: { resolution: '720P', ratio: '21:9', duration: 5, generate_audio: true, watermark: true, return_last_frame: true },
  },
  {
    id: 'happywan:t2v-1080', name: '文生 · 1080P · 1:1 · 5s', kind: 't2v', expect: 'success',
    desc: '1080P 方形。官方像素是 1440×1440，不用 Seedance 的 1080p 面积档',
    params: { resolution: '1080P', ratio: '1:1', duration: 5 },
  },
  {
    id: 'happywan:t2v-auto', name: '智能时长 · 480P · 4:3', kind: 't2v', expect: 'success',
    desc: 'duration=-1。usage.output_video_duration 须在 2–45 秒，成片再与回显比 ±1 秒',
    params: { resolution: '480P', ratio: '4:3', duration: -1 },
  },
  {
    id: 'happywan:i2v-first', name: '首帧 · 720P · 5s', kind: 'i2v', expect: 'success',
    desc: '只发 first_frame，reference_task_type=auto，ratio=adaptive。左栏首帧为空则不发送',
    params: { resolution: '720P', ratio: 'adaptive', duration: 5 },
  },
  {
    id: 'happywan:i2v-last', name: '尾帧 · 720P · 5s', kind: 'i2v', expect: 'success',
    desc: '只发 last_frame。官方允许单独尾帧。左栏尾帧为空则不发送',
    params: { resolution: '720P', ratio: 'adaptive', duration: 5 },
  },
  {
    id: 'happywan:i2v-frames', name: '首尾帧 · 720P · 5s', kind: 'i2v-frames', expect: 'success',
    desc: 'first_frame + last_frame，ratio=adaptive。缺任一帧不发送，不退化成文生',
    params: { resolution: '720P', ratio: 'adaptive', duration: 5 },
  },
  {
    id: 'happywan:ref', name: '多模态参考 · 480P · 5s', kind: 'ref-omni', expect: 'success',
    desc: 'reference_image + reference_video + reference_audio，reference_task_type=reference，ratio=adaptive。缺任一不发送',
    prompt: '以 Image 1 的外观为主体，动作跟随 Video 1，声音使用 Audio 1。',
    params: { resolution: '480P', ratio: 'adaptive', duration: 5 },
  },
  {
    id: 'happywan:ref-image-audio', name: '参考图 + 音频 · 480P · 4s', kind: 'ref-image-audio', expect: 'success',
    desc: 'reference_image + reference_audio，无视频。reference_task_type=reference，ratio=16:9。缺任一不发送',
    prompt: '主体使用 Image 1，声音使用 Audio 1。',
    params: { resolution: '480P', ratio: '16:9', duration: 4 },
  },
  {
    id: 'happywan:edit', name: '视频编辑 · 480P', kind: 'ref-video-edit', expect: 'success',
    desc: '只发 reference_video，reference_task_type=edit，ratio=adaptive，duration=-1。成片时长只与 usage.output_video_duration 比 ±1 秒',
    prompt: '编辑视频：把画面里的杯子换成红色陶瓷杯，其余保持不变。',
    params: { resolution: '480P', ratio: 'adaptive', duration: -1 },
  },
  {
    id: 'happywan:extend', name: '视频延长 · 720P', kind: 'ref-video-extend', expect: 'success',
    desc: '对齐 Yaak「010-视频延长」：只发 reference_video，resolution=720P，ratio=adaptive，prompt_extend=true。不写 reference_task_type，也不写 duration。成片时长只与 usage.output_video_duration 比 ±1 秒',
    prompt: '将视频 1 向后延长，延续原镜头运动和画面，只续写接下来的一段。',
    params: { resolution: '720P', ratio: 'adaptive' },
  },
  {
    id: 'happywan:t2v-mov', name: '输出 mov · 480P · 16:9 · 4s', kind: 't2v', expect: 'success',
    desc: 'output_format=mov。回显须为 mov。浏览器读不出元数据时只记 info',
    params: { resolution: '480P', ratio: '16:9', duration: 4, output_format: 'mov' },
  },
  {
    id: 'happywan:t2v-4k-hdr', name: '4K · HDR · 16:9 · 4s', kind: 't2v', expect: 'success',
    desc: 'resolution=4K，dynamic_range=hdr，不发 mov。happywan-prime / happywan-prime-us 正向；精确 happywan 标「预期不支持」',
    params: { resolution: '4K', ratio: '16:9', duration: 4 },
  },
  {
    id: 'happywan:cancel', name: '取消任务 · 480P · 2s', kind: 'task-cancel', expect: 'success',
    desc: '提交文生后立即 POST /api/v1/tasks/{task_id}/cancel，只核对取消接口存在。受理取消，或 400 UnsupportedOperation（任务已不在 PENDING）都算通过。没取消成时任务会照常生成并计费',
    params: { resolution: '480P', ratio: '16:9', duration: 2, generate_audio: false },
  },
  {
    id: 'happywan:reject-duration', name: '拒绝 · 时长 1 秒', kind: 't2v', expect: 'reject',
    desc: 'duration=1。合法值是 -1 或 2–45。应被拒绝且不出片',
    params: { resolution: '480P', ratio: '16:9', duration: 1 },
  },
  {
    id: 'happywan:reject-8k', name: '拒绝 · 分辨率 8K', kind: 't2v', expect: 'reject',
    desc: 'resolution=8K，不在 480P / 720P / 1080P / 4K。应被拒绝且不出片',
    params: { resolution: '8K', ratio: '16:9', duration: 4 },
  },
  {
    id: 'happywan:reject-mix', name: '拒绝 · 首帧混参考图', kind: 'i2v', expect: 'reject',
    desc: '同一请求同时带 first_frame 与 reference_image。官方禁止首尾帧和参考素材混用。缺 URL 不发送',
    params: { resolution: '480P', ratio: '16:9', duration: 4 },
  },
  {
    id: 'happywan:reject-edit-ratio', name: '拒绝 · 编辑比例 16:9', kind: 'ref-video-edit', expect: 'reject',
    desc: 'reference_task_type=edit，但 ratio=16:9。编辑必须 adaptive。缺参考视频不发送',
    prompt: '编辑视频：把画面里的杯子换成红色陶瓷杯，其余保持不变。',
    params: { resolution: '480P', ratio: '16:9', duration: -1 },
  },
  {
    id: 'happywan:reject-hdr-720', name: '拒绝 · HDR · 720P', kind: 't2v', expect: 'reject',
    desc: 'dynamic_range=hdr 且 resolution=720P。hdr 只能配 4K，标准版和 Prime 都应拒绝',
    params: { resolution: '720P', ratio: '16:9', duration: 4 },
  },
]

export function happywanCaseDefsFor(_model?: string): VideoCaseDef[] {
  return HAPPYWAN_CASE_DEFS
}

/**
 * 官方示例和实测成功响应里的 task_id 都是 UUID 第 4 版：
 * 8-4-4-4-12 位十六进制，第三段以 4 开头，第四段以 8/9/a/b 开头。
 * 网关改写成 `task_` 前缀不算官方格式。
 */
export const HAPPYWAN_TASK_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** 成片必须落在这个主机。只比 hostname，路径和签名忽略。 */
export const HAPPYWAN_VIDEO_HOST = 'dashscope-a717.oss-accelerate.aliyuncs.com'

export function happywanVideoHostVerdict(videoUrl: string): { pass: boolean; actual: string } {
  let u: URL
  try {
    u = new URL(videoUrl)
  } catch {
    return { pass: false, actual: '无法解析' }
  }
  const host = u.hostname.toLowerCase()
  if (u.protocol !== 'https:') return { pass: false, actual: host ? `非 https · ${host}` : '非 https' }
  if (!host) return { pass: false, actual: '无法解析' }
  if (u.port && u.port !== '443') return { pass: false, actual: `带端口 · ${host}:${u.port}` }
  return { pass: host === HAPPYWAN_VIDEO_HOST, actual: host }
}

export function happywanTaskIdOk(id: string | null | undefined): boolean {
  return !!id && HAPPYWAN_TASK_ID_RE.test(id.trim())
}

export function happywanQueryEndpoint(taskId: string): string {
  return `/api/v1/tasks/${encodeURIComponent(taskId)}`
}

/** 官方取消接口：POST，只带 Authorization，没有请求体。只能取消 PENDING 的任务。 */
export function happywanCancelEndpoint(taskId: string): string {
  return `${happywanQueryEndpoint(taskId)}/cancel`
}

/** 整段 baseUrl 里出现 oinone 或 ainowork（忽略大小写）才走网关的 /qwen 前缀。 */
export function videoNeedsHappyWanPrefix(baseUrl: string): boolean {
  return /oinone|ainowork/i.test(baseUrl)
}

/** 路径里已有独立的 /qwen 段（后面是 / 或结尾）。主机名里的 qwen 不算。 */
function happywanRootHasPrefix(root: string): boolean {
  return /\/qwen(\/|$)/i.test(root)
}

/**
 * 把官方路径接到渠道根上。
 * 需要前缀且路径里还没有 /qwen 段时，在根末尾插入一次；已有则不再加。
 * 官方 *.maas.aliyuncs.com / *.maas.qwencloudapi.com 不含 oinone、ainowork，不会插入。
 * 不插 /byteplus。endpoint 本身不要带 /qwen。
 */
export function videoHappyWanUrl(baseUrl: string, endpoint: string): string {
  const root = baseUrl.trim().replace(/\/+$/, '')
  const ep = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
  const rooted = videoNeedsHappyWanPrefix(root) && !happywanRootHasPrefix(root) ? `${root}/qwen` : root
  return rooted + ep
}

export function videoHappyWanPath(baseUrl: string, endpoint: string): string {
  const full = videoHappyWanUrl(baseUrl, endpoint)
  if (/^https?:\/\//i.test(full)) {
    try {
      const u = new URL(full)
      return u.pathname + u.search
    } catch { /* 落到下面的相对路径 */ }
  }
  return full.startsWith('/') ? full : `/${full}`
}

export function videoHappyWanId(model: string): string {
  return model.trim().toLowerCase()
}

/** 精确 happywan 是标准版。两个 Prime 是优速版。其它名字（含 happywan-lite）不归类。 */
export function videoHappyWanFamily(model: string): 'standard' | 'prime' | null {
  const id = videoHappyWanId(model)
  if (id === 'happywan') return 'standard'
  if (id === 'happywan-prime' || id === 'happywan-prime-us') return 'prime'
  return null
}

export function videoIsHappyWanPreset(model: string): boolean {
  const id = model.trim()
  return HAPPYWAN_MODEL_OPTIONS.some(o => o.value === id)
}

export function videoLooksLikeHappyWanModel(model: string): boolean {
  return /happywan/i.test(model.trim())
}

export function happywanExpect(def: VideoCaseDef, model: string): VideoExpect {
  if (def.expect === 'reject') return 'reject'
  if (def.id === 'happywan:t2v-4k-hdr' && videoHappyWanFamily(model) === 'standard') return 'unsupported'
  return 'success'
}

export function happywanCapabilityHint(model: string): string {
  return videoHappyWanFamily(model) === 'standard' ? '480P / 720P / 1080P' : '480P / 720P / 1080P / 4K'
}

export function happywanCreateHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'X-DashScope-Async': 'enable',
  }
}

export interface HappyWanPlan {
  kind: 'task'
  endpoint: string
  method: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

export interface HappyWanMediaUrls {
  firstFrame: string
  lastFrame: string
  refImage: string
  refVideo: string
  refAudio: string
}

function happywanSpec(def: VideoCaseDef): HappyWanSpec {
  return HAPPYWAN_SPEC[def.id] ?? { taskType: 'auto', media: [] }
}

/**
 * 官方正文只有 model / input / parameters。不展平，也不带万相 3.0 的 prompt_extend / seed。
 * 带素材的用例缺任一 URL 时 missing 非空，调用方不得发送，也不能只剩文本当文生。
 */
export function happywanBuildPlan(
  def: VideoCaseDef,
  model: string,
  prompt: string,
  urls: HappyWanMediaUrls,
): { plan: HappyWanPlan; skipped: string[]; missing: string | null; targets: Record<string, string | number | boolean | null> } {
  const spec = happywanSpec(def)
  const media: Record<string, unknown>[] = []
  const absent = spec.media.filter(type => !urls[MEDIA_KEY[type]].trim())
  const missing = absent.length ? `${absent.map(type => MEDIA_LABEL[type]).join(' / ')} URL（左栏为空，不发送）` : null
  for (const type of spec.media) {
    const url = urls[MEDIA_KEY[type]].trim()
    if (url) media.push({ type, url })
  }
  const input: Record<string, unknown> = { prompt: def.prompt ?? prompt }
  if (media.length) input.media = media
  const parameters: Record<string, unknown> = {}
  if (spec.taskType) parameters.reference_task_type = spec.taskType
  if (def.params.resolution != null) parameters.resolution = def.params.resolution
  if (def.params.ratio != null) parameters.ratio = def.params.ratio
  if (def.params.duration != null) parameters.duration = def.params.duration
  if (typeof def.params.generate_audio === 'boolean') parameters.audio = def.params.generate_audio
  if (spec.dynamicRange) parameters.dynamic_range = spec.dynamicRange
  if (spec.promptExtend) parameters.prompt_extend = true
  if (def.params.output_format) parameters.output_format = def.params.output_format
  if (typeof def.params.watermark === 'boolean') parameters.watermark = def.params.watermark
  if (typeof def.params.return_last_frame === 'boolean') parameters.return_last_frame = def.params.return_last_frame
  const durationRule = spec.taskType === 'edit' ? 'edit' : def.params.duration === -1 ? 'auto' : def.params.duration != null ? 'fixed' : 'echo'
  const targets: Record<string, string | number | boolean | null> = {
    durationRule,
    outputFormat: def.params.output_format || '',
  }
  if (spec.taskType) targets.referenceTaskType = spec.taskType
  if (spec.dynamicRange) targets.dynamicRange = spec.dynamicRange
  if (spec.promptExtend) targets.promptExtend = true
  if (def.params.resolution != null) targets.resolution = def.params.resolution
  if (def.params.ratio != null) targets.ratio = def.params.ratio
  if (def.params.duration != null) targets.duration = def.params.duration
  if (typeof def.params.generate_audio === 'boolean') targets.audio = def.params.generate_audio
  if (typeof def.params.watermark === 'boolean') targets.watermark = def.params.watermark
  if (typeof def.params.return_last_frame === 'boolean') targets.returnLastFrame = def.params.return_last_frame
  return {
    plan: {
      kind: 'task',
      method: 'POST',
      endpoint: HAPPYWAN_CREATE_ENDPOINT,
      headers: {
        Authorization: 'Bearer {{APIKEY}}',
        'Content-Type': 'application/json',
        'X-DashScope-Async': 'enable',
      },
      body: { model, input, parameters },
    },
    skipped: [],
    missing,
    targets,
  }
}

export interface HappyWanEcho {
  taskId: string | null
  status: string
  videoUrl: string | null
  lastFrameUrl: string | null
  requestId: string | null
  model: string | null
  outputFormat: string | null
  code: string | null
  message: string | null
  outputDuration: number | null
  inputDuration: number | null
  sr: number | null
  ratio: string | null
  dynamicRange: string | null
  fps: number | null
  videoCount: number | null
}

function happywanLayers(json: any): Record<string, unknown>[] {
  return [json, json?.data, json?.data?.data].filter(
    (layer): layer is Record<string, unknown> => !!layer && typeof layer === 'object' && !Array.isArray(layer),
  )
}

function happywanText(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const trimmed = v.trim()
  return trimmed || null
}

function happywanNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
  return null
}

/** SUCCEEDED / FAILED / CANCELED / UNKNOWN / PENDING / RUNNING 收成现有小写。CANCELED 写成 cancelled。 */
export function happywanNormalizeStatus(raw: string | null | undefined): string {
  const s = String(raw || '').trim().toLowerCase()
  if (s === 'succeeded' || s === 'success') return 'succeeded'
  if (s === 'failed' || s === 'failure') return 'failed'
  if (s === 'canceled' || s === 'cancelled') return 'cancelled'
  if (s === 'unknown') return 'unknown'
  if (s === 'pending' || s === 'running') return s
  return s
}

export function happywanIsTerminal(status: string | null | undefined): boolean {
  const s = happywanNormalizeStatus(status)
  return s === 'succeeded' || s === 'failed' || s === 'cancelled' || s === 'unknown'
}

export function happywanExtract(json: any): HappyWanEcho {
  const empty: HappyWanEcho = {
    taskId: null, status: '', videoUrl: null, lastFrameUrl: null, requestId: null, model: null,
    outputFormat: null, code: null, message: null, outputDuration: null, inputDuration: null,
    sr: null, ratio: null, dynamicRange: null, fps: null, videoCount: null,
  }
  let layer: Record<string, unknown> | null = null
  let output: Record<string, unknown> | null = null
  for (const item of happywanLayers(json)) {
    if (!layer) layer = item
    const candidate = item.output
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      layer = item
      output = candidate as Record<string, unknown>
      break
    }
  }
  if (!layer) return empty
  const usage = layer.usage && typeof layer.usage === 'object' && !Array.isArray(layer.usage)
    ? layer.usage as Record<string, unknown>
    : null
  const code = happywanText(output?.code) || happywanText(layer.code)
  const message = happywanText(output?.message) || happywanText(layer.message)
  return {
    taskId: output?.task_id != null && String(output.task_id).trim() ? String(output.task_id).trim() : null,
    status: happywanNormalizeStatus(happywanText(output?.task_status)),
    videoUrl: happywanText(output?.video_url),
    lastFrameUrl: happywanText(output?.last_frame_url),
    requestId: happywanText(layer.request_id),
    model: happywanText(layer.model),
    outputFormat: happywanText(output?.output_format),
    code,
    message,
    outputDuration: happywanNumber(usage?.output_video_duration),
    inputDuration: happywanNumber(usage?.input_video_duration),
    sr: happywanNumber(usage?.SR),
    ratio: happywanText(usage?.ratio),
    dynamicRange: happywanText(usage?.dynamic_range)?.toLowerCase() ?? null,
    fps: happywanNumber(usage?.fps),
    videoCount: happywanNumber(usage?.video_count),
  }
}

/**
 * 只判取消接口在不在，不判任务有没有真的被取消：任务常常一提交就离开 PENDING，
 * 官方此时回 400 UnsupportedOperation，同样说明接口存在。
 * missing：没有接口或响应不符合官方形状；inconclusive：鉴权 / 限流 / 5xx / 没响应，判断不了。
 */
export function happywanCancelVerdict(status: number, bodyText: string): { level: 'supported' | 'missing' | 'inconclusive'; actual: string } {
  let json: any = null
  try { json = JSON.parse(bodyText) } catch { /* 网关首页兜底是 HTML */ }
  const layers = happywanLayers(json)
  const echo = happywanExtract(json)
  const requestId = layers.map(layer => happywanText(layer.request_id)).find(Boolean) ?? null
  // 网关包装的成功码（success / 200）不是错误码
  const code = [echo.code, ...layers.map(layer => happywanText(layer.code))]
    .find(c => c && !/^(success|ok|0|200)$/i.test(c)) ?? null
  const detail = [code, echo.message].filter(Boolean).join(' ') || (json ? '' : bodyText.trim() ? '响应不是 JSON' : '响应体为空')
  const http = status ? `HTTP ${status}` : '无响应'
  const withDetail = (text: string) => {
    const full = detail ? `${text} · ${detail}` : text
    return full.length > 200 ? full.slice(0, 200) + '…' : full
  }
  if (!status || status >= 500 || AUTH_HTTP.has(status)) return { level: 'inconclusive', actual: withDetail(`${http} 无法判断`) }
  if (status >= 200 && status < 300) {
    if (requestId && !code) return { level: 'supported', actual: `${http} 已受理取消` }
    return { level: 'missing', actual: withDetail(`${http} 不是官方取消响应${requestId ? '' : '（没有 request_id）'}`) }
  }
  if (status === 400 && code === 'UnsupportedOperation') {
    return { level: 'supported', actual: withDetail(`${http} 接口存在，任务已不在 PENDING`) }
  }
  if (status === 404 || status === 405) return { level: 'missing', actual: withDetail(`${http} 没有取消接口`) }
  return { level: 'missing', actual: withDetail(`${http} 不是官方取消响应`) }
}

export function happywanFormatError(echo: Pick<HappyWanEcho, 'code' | 'message'>): string | null {
  const text = [echo.code, echo.message].filter(Boolean).join(' ')
  return text || null
}

export function happywanSrFor(resolution: string | null | undefined): number | null {
  if (!resolution) return null
  return HAPPYWAN_SR[resolution] ?? null
}

/** 短边 ±5% 或面积 ±15%，对照官方像素表。对不上表时返回 null。 */
export function happywanPixelVerdict(resolution: string, ratio: string, w: number, h: number): { pass: boolean; target: string; actual: string } | null {
  const pair = HAPPYWAN_PIXELS[resolution]?.[ratio]
  if (!pair || !w || !h) return null
  const [tw, th] = pair
  const shortOk = Math.abs(Math.min(w, h) - Math.min(tw, th)) / Math.min(tw, th) <= 0.05
  const areaOk = Math.abs(w * h - tw * th) / (tw * th) <= 0.15
  return {
    pass: shortOk || areaOk,
    target: `${tw}×${th}（短边 ±5% 或面积 ±15%）`,
    actual: `${w}×${h}`,
  }
}

function happywanBodyOk(rec: VideoRecord): boolean {
  const code = rec.errorDetail?.code?.trim() || ''
  const message = rec.errorDetail?.message?.trim() || ''
  return !!code && !!message
}

function happywanMediaFetch(rec: VideoRecord): boolean {
  const blob = `${rec.error || ''} ${rec.errorDetail?.message || ''}`
  return /素材转换失败|素材跨域读失败|Failed to download media|fetch object return status code|failed to fetch (image|video|audio|media)/i.test(blob)
}

/**
 * 拒绝形态：提交 4xx（不含 401/403/408/429，且还没有任务 id）或 HTTP 2xx 的任务 failed。
 * 5xx、超时、取消、UNKNOWN、查询 4xx、素材拉取失败都不是拒绝。
 */
export function happywanRejectionShaped(rec: VideoRecord): boolean {
  if (happywanMediaFetch(rec)) return false
  const st = happywanNormalizeStatus(rec.taskStatus)
  if (st === 'cancelled' || st === 'unknown') return false
  if (rec.status === 0 || rec.status >= 500 || AUTH_HTTP.has(rec.status)) return false
  if (st === 'failed' && rec.status >= 200 && rec.status < 300) return true
  const submit4xx = rec.status >= 400 && rec.status < 500 && !rec.taskId
  return submit4xx
}

function happywanRemoteUrl(rec: VideoRecord): string {
  const uri = typeof rec.targets.outputUri === 'string' ? rec.targets.outputUri.trim() : ''
  if (/^https?:\/\//i.test(uri)) return uri
  return rec.videoUrl && /^https?:\/\//i.test(rec.videoUrl) ? rec.videoUrl : ''
}

export function happywanProduced(rec: VideoRecord): boolean {
  if (happywanNormalizeStatus(rec.taskStatus) !== 'succeeded') return false
  return !!happywanRemoteUrl(rec) || !!rec.videoUrl
}

function happywanNegativeActual(rec: VideoRecord, shaped: boolean, produced: boolean): string {
  if (produced) return '任务成功并出片'
  if (happywanMediaFetch(rec)) return `素材拉取失败（不是模型拒绝）· ${rec.error || rec.errorDetail?.message || ''}`
  if (shaped && happywanBodyOk(rec)) return `已拒绝 · ${[rec.errorDetail?.code, rec.errorDetail?.message].filter(Boolean).join(' ')}`
  if (shaped) return `有拒绝状态，但 code / message 为空${rec.error ? ' · ' + rec.error : ''}`
  const st = rec.taskStatus ? ` · 任务 ${rec.taskStatus}` : ''
  const http = rec.status ? `HTTP ${rec.status}` : '无响应'
  const text = `${http}${st}${rec.error ? ' · ' + rec.error : ''}`
  return text.length > 200 ? text.slice(0, 200) + '…' : text
}

function pushNegative(checks: VideoCheck[], rec: VideoRecord, name: '预期拒绝' | '预期不支持', target: string) {
  const produced = happywanProduced(rec)
  const shaped = !produced && happywanRejectionShaped(rec)
  checks.push({
    name,
    target,
    actual: happywanNegativeActual(rec, shaped, produced),
    pass: shaped,
  })
  if (shaped) {
    const code = rec.errorDetail?.code?.trim() || ''
    const message = rec.errorDetail?.message?.trim() || ''
    checks.push({
      name: '错误体',
      target: 'code 与 message 非空',
      actual: code || message ? `${code || '无 code'} ${message || '无 message'}`.trim() : '无 code / message',
      pass: happywanBodyOk(rec),
    })
  }
}

function pushTaskId(checks: VideoCheck[], rec: VideoRecord) {
  if (!rec.taskId) return
  checks.push({
    name: '任务 id',
    target: 'UUID',
    actual: rec.taskId,
    pass: happywanTaskIdOk(rec.taskId),
  })
}

function happywanMovUnreadable(rec: VideoRecord): boolean {
  return rec.targets.outputFormat === 'mov' && !(rec.probe && rec.probe.w && rec.probe.h && rec.probe.duration > 0)
}

/** 正向校验。任务没成功时只留下请求和状态，不再堆回显失败。 */
export function happywanBuildChecks(rec: VideoRecord): VideoCheck[] {
  const checks: VideoCheck[] = []
  const httpOk = rec.status >= 200 && rec.status < 300
  checks.push({
    name: '请求成功',
    target: 'HTTP 2xx',
    actual: rec.status ? `HTTP ${rec.status}` : '无响应',
    pass: httpOk,
  })
  const succeeded = happywanNormalizeStatus(rec.taskStatus) === 'succeeded'
  if (rec.taskStatus) {
    checks.push({ name: '任务状态', target: 'succeeded', actual: rec.taskStatus, pass: succeeded })
  }
  const remote = happywanRemoteUrl(rec)
  checks.push({ name: '视频地址', target: 'output.video_url', actual: remote || rec.videoUrl || '无', pass: /^https?:\/\//i.test(remote) })
  if (remote) {
    const host = happywanVideoHostVerdict(remote)
    checks.push({ name: '官方域名', target: HAPPYWAN_VIDEO_HOST, actual: host.actual, pass: host.pass })
  }
  pushTaskId(checks, rec)
  if (!succeeded) return checks

  const echoModel = typeof rec.targets.echoModel === 'string' ? rec.targets.echoModel : ''
  checks.push({ name: '模型回显', target: rec.model, actual: echoModel || '无回显', pass: echoModel === rec.model })

  const wantFormat = typeof rec.targets.outputFormat === 'string' ? rec.targets.outputFormat : ''
  const echoFormat = typeof rec.targets.echoFormat === 'string' ? rec.targets.echoFormat : ''
  if (wantFormat) {
    checks.push({ name: '格式回显', target: wantFormat, actual: echoFormat || '无回显', pass: echoFormat === wantFormat })
  } else if (echoFormat) {
    checks.push({ name: '格式回显', target: 'mp4', actual: echoFormat, pass: echoFormat === 'mp4' })
  } else {
    checks.push({ name: '格式回显', target: 'mp4', actual: '响应没有 output_format', pass: true, info: true })
  }

  const wantRange = typeof rec.targets.dynamicRange === 'string' ? rec.targets.dynamicRange : ''
  const echoRange = typeof rec.targets.echoDynamicRange === 'string' ? rec.targets.echoDynamicRange : ''
  if (wantRange) {
    checks.push({ name: '动态范围回显', target: wantRange, actual: echoRange || '无回显', pass: echoRange === wantRange })
  } else if (echoRange) {
    checks.push({ name: '动态范围回显', target: 'sdr', actual: echoRange, pass: echoRange === 'sdr', info: echoRange === 'sdr' })
  } else {
    checks.push({ name: '动态范围回显', target: '未要求', actual: '响应没有 dynamic_range', pass: true, info: true })
  }

  const wantRes = typeof rec.targets.resolution === 'string' ? rec.targets.resolution : ''
  const wantSr = happywanSrFor(wantRes)
  const echoSr = typeof rec.targets.echoSr === 'number' ? rec.targets.echoSr : null
  if (wantSr != null) {
    checks.push({ name: '分辨率回显', target: `SR ${wantSr}`, actual: echoSr == null ? '无回显' : String(echoSr), pass: echoSr === wantSr })
  }

  const rule = rec.targets.durationRule
  const wantDur = typeof rec.targets.duration === 'number' ? rec.targets.duration : null
  const echoDur = typeof rec.targets.echoDuration === 'number' ? rec.targets.echoDuration : null
  if (rule === 'auto') {
    checks.push({
      name: '时长回显',
      target: '2–45s',
      actual: echoDur == null ? '无回显' : `${echoDur}s`,
      pass: echoDur != null && echoDur >= 2 && echoDur <= 45,
    })
  } else if (rule === 'edit') {
    checks.push({
      name: '时长回显',
      target: '有输出时长',
      actual: echoDur == null ? '无回显' : `${echoDur}s`,
      pass: echoDur != null && echoDur > 0,
    })
    const inputDur = typeof rec.targets.echoInputDuration === 'number' ? rec.targets.echoInputDuration : null
    checks.push({
      name: '输入时长',
      target: 'usage.input_video_duration',
      actual: inputDur == null ? '无回显' : `${inputDur}s`,
      pass: true,
      info: true,
    })
  } else if (rule === 'fixed' && wantDur != null && wantDur > 0) {
    checks.push({
      name: '时长回显',
      target: `${wantDur}s ±${DURATION_TOL}s`,
      actual: echoDur == null ? '无回显' : `${echoDur}s`,
      pass: echoDur != null && Math.abs(echoDur - wantDur) <= DURATION_TOL,
    })
  } else if (rule === 'echo') {
    checks.push({
      name: '时长回显',
      target: 'usage.output_video_duration',
      actual: echoDur == null ? '无回显' : `${echoDur}s`,
      pass: echoDur != null && echoDur > 0,
    })
    const inputDur = typeof rec.targets.echoInputDuration === 'number' ? rec.targets.echoInputDuration : null
    checks.push({
      name: '输入时长',
      target: 'usage.input_video_duration',
      actual: inputDur == null ? '无回显' : `${inputDur}s`,
      pass: true,
      info: true,
    })
  }
  if (echoDur != null) {
    if (happywanMovUnreadable(rec)) {
      checks.push({ name: '时长', target: `回显 ${echoDur}s ±${DURATION_TOL}s`, actual: 'mov 浏览器读不出元数据', pass: true, info: true })
    } else if (rec.probe && rec.probe.duration > 0) {
      const diff = Math.abs(rec.probe.duration - echoDur)
      checks.push({
        name: '时长',
        target: `回显 ${echoDur}s ±${DURATION_TOL}s`,
        actual: `${rec.probe.duration.toFixed(2)}s`,
        pass: diff <= DURATION_TOL,
      })
    } else {
      checks.push({ name: '时长', target: `回显 ${echoDur}s ±${DURATION_TOL}s`, actual: '未读到成片', pass: false })
    }
  }

  const wantRatio = typeof rec.targets.ratio === 'string' ? rec.targets.ratio : ''
  const echoRatio = typeof rec.targets.echoRatio === 'string' ? rec.targets.echoRatio : ''
  if (wantRatio && wantRatio !== 'adaptive') {
    checks.push({ name: '比例回显', target: wantRatio, actual: echoRatio || '无回显', pass: echoRatio === wantRatio })
  } else if (wantRatio === 'adaptive') {
    checks.push({ name: '比例回显', target: '回显比例', actual: echoRatio || '无回显', pass: !!echoRatio })
  }
  const probeRatio = wantRatio === 'adaptive' ? echoRatio : (echoRatio || wantRatio)
  if (probeRatio && probeRatio !== 'adaptive') {
    if (happywanMovUnreadable(rec)) {
      checks.push({ name: '宽高比', target: `${probeRatio} ±5%`, actual: 'mov 浏览器读不出元数据', pass: true, info: true })
    } else if (!rec.probe || !rec.probe.w || !rec.probe.h) {
      checks.push({ name: '宽高比', target: `${probeRatio} ±5%`, actual: '未读到成片', pass: false })
    } else {
      const hit = vidCheckRatio(probeRatio, rec.probe.w, rec.probe.h, RATIO_TOL)
      checks.push({
        name: '宽高比',
        target: `${probeRatio} ±5%`,
        actual: hit ? `${rec.probe.w}×${rec.probe.h}（偏差 ${hit.devPct}%）` : `${rec.probe.w}×${rec.probe.h}`,
        pass: !!hit?.pass,
      })
    }
  } else if (wantRatio === 'adaptive' && (!echoRatio || echoRatio === 'adaptive')) {
    checks.push({ name: '宽高比', target: 'adaptive 回显', actual: echoRatio || '无回显', pass: true, info: true })
  }

  if (wantRes && wantRatio && wantRatio !== 'adaptive') {
    if (happywanMovUnreadable(rec)) {
      checks.push({ name: '分辨率', target: '官方像素表', actual: 'mov 浏览器读不出元数据', pass: true, info: true })
    } else if (!rec.probe || !rec.probe.w || !rec.probe.h) {
      checks.push({ name: '分辨率', target: '官方像素表', actual: '未读到成片', pass: false })
    } else {
      const pixel = happywanPixelVerdict(wantRes, wantRatio, rec.probe.w, rec.probe.h)
      if (pixel) checks.push({ name: '分辨率', target: pixel.target, actual: pixel.actual, pass: pixel.pass })
    }
  }

  if (rec.targets.returnLastFrame === true) {
    const frame = typeof rec.targets.lastFrameUrl === 'string' ? rec.targets.lastFrameUrl : ''
    checks.push({ name: '尾帧地址', target: 'output.last_frame_url', actual: frame || '无', pass: /^https?:\/\//i.test(frame) })
    const fw = rec.targets.lastFrameW
    const fh = rec.targets.lastFrameH
    if (/^https?:\/\//i.test(frame) && rec.probe && typeof fw === 'number' && typeof fh === 'number') {
      const same = Math.abs(fw - rec.probe.w) <= 2 && Math.abs(fh - rec.probe.h) <= 2
      checks.push({
        name: '尾帧尺寸',
        target: `与成片一致 ${rec.probe.w}×${rec.probe.h}`,
        actual: `${fw}×${fh}`,
        pass: same,
      })
    } else if (/^https?:\/\//i.test(frame) && rec.targets.lastFrameProbe === 'failed') {
      checks.push({ name: '尾帧尺寸', target: '与成片一致', actual: '尾帧图片读取失败（可能已过期）', pass: true, info: true })
    }
  }
  if (typeof rec.targets.watermark === 'boolean') {
    checks.push({ name: 'watermark', target: String(rec.targets.watermark), actual: '任务已接受（画面水印需人工看）', pass: true, info: true })
  }
  if (typeof rec.targets.audio === 'boolean') {
    const has = rec.probe?.hasAudio
    if (has == null) {
      checks.push({ name: '音轨', target: rec.targets.audio ? '有音轨' : '无音轨', actual: '无法判断（浏览器测不出）', pass: true, info: true })
    } else {
      checks.push({ name: '音轨', target: rec.targets.audio ? '有音轨' : '无音轨', actual: has ? '有音轨' : '无音轨', pass: has === rec.targets.audio })
    }
  }
  if (typeof rec.targets.echoFps === 'number') {
    checks.push({ name: '帧率', target: '24', actual: String(rec.targets.echoFps), pass: true, info: true })
  } else {
    checks.push({ name: '帧率', target: '24', actual: '无回显', pass: true, info: true })
  }
  if (typeof rec.targets.echoVideoCount === 'number') {
    checks.push({ name: '视频条数', target: '1', actual: String(rec.targets.echoVideoCount), pass: true, info: true })
  }
  if (happywanMovUnreadable(rec)) {
    checks.push({ name: '成片元数据', target: '可读宽高时长', actual: 'mov 浏览器读不出元数据', pass: true, info: true })
  } else {
    const probeOk = !!(rec.probe && rec.probe.w && rec.probe.h && rec.probe.duration > 0)
    checks.push({
      name: '成片元数据',
      target: '可读宽高时长',
      actual: rec.probe ? `${rec.probe.w}×${rec.probe.h} · ${rec.probe.duration.toFixed(2)}s` : '未读到',
      pass: probeOk,
    })
  }
  return checks
}

/** 取消用例：只看创建、任务 id 和取消接口，不查成片。 */
function happywanCancelChecks(rec: VideoRecord): VideoCheck[] {
  const createStatus = typeof rec.targets.createStatus === 'number' ? rec.targets.createStatus : rec.status
  const checks: VideoCheck[] = [{
    name: '请求成功',
    target: '创建任务 HTTP 2xx',
    actual: createStatus ? `HTTP ${createStatus}` : '无响应',
    pass: createStatus >= 200 && createStatus < 300,
  }]
  pushTaskId(checks, rec)
  checks.push({
    name: '取消接口',
    target: '2xx 带 request_id，或 400 UnsupportedOperation',
    actual: typeof rec.targets.cancelActual === 'string' ? rec.targets.cancelActual : '没有任务 id，未发送取消',
    pass: rec.targets.cancelLevel === 'supported',
  })
  if (typeof rec.targets.cancelAfter === 'string') {
    checks.push({ name: '取消后状态', target: 'cancelled（不影响结论）', actual: rec.targets.cancelAfter, pass: true, info: true })
  }
  return checks
}

/** 拒绝 / 预期不支持走自己的错误体口径。标准版 4K 真出片时改走正向，并加一条 info。 */
export function happywanAssembleChecks(rec: VideoRecord): VideoCheck[] {
  if (rec.kind === 'task-cancel') return happywanCancelChecks(rec)
  if (rec.expect === 'reject') {
    const checks: VideoCheck[] = []
    pushNegative(checks, rec, '预期拒绝', '4xx（非 401/403/408/429）或任务 failed')
    pushTaskId(checks, rec)
    return checks
  }
  if (rec.expect === 'unsupported') {
    if (happywanProduced(rec)) {
      return [
        {
          name: '预期不支持',
          target: `能力表：${happywanCapabilityHint(rec.model)}`,
          actual: '任务成功并出片 · 能力表可能过期，请核对',
          pass: true,
          info: true,
        },
        ...happywanBuildChecks(rec),
      ]
    }
    const checks: VideoCheck[] = []
    pushNegative(checks, rec, '预期不支持', `4xx 或任务 failed（能力表：${happywanCapabilityHint(rec.model)}）`)
    pushTaskId(checks, rec)
    return checks
  }
  return happywanBuildChecks(rec)
}
