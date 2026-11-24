import type { VideoCaseDef, VideoCheck, VideoExpect, VideoRecord } from './types.ts'
import { vidAspectRatio, vidCheckRatio, vidCheckResolution } from '../../shared/video-meta.ts'

/**
 * 可灵 4.0 / 4.0 Flash 的新官方路径。模型在 URL 末段，不走旧的 /v1/videos/text2video。
 * 网关根另见 videoKlingUrl，这里不要带 /kling。
 */
export const KLING_DEFAULT_MODEL = 'kling-4.0'

export const KLING_MODEL_OPTIONS = ['kling-4.0', 'kling-4.0-flash'].map(m => ({ value: m, label: m }))

const KLING_DURATION_TOL = 1
const KLING_RATIO_TOL = 0.05
const KLING_RESOLUTION_TOL = 0.15

/** 精确 Flash 才标预期不支持。别的字符串按 4.0 正向计分。 */
const KLING_FLASH_UNSUPPORTED = new Set(['kling:t2v-1080p', 'kling:i2v-frames', 'kling:t2v-21s', 'kling:t2v-4k'])

/** 精确 Flash 隐藏整套音色相关用例与视频主体的全能参考（contents 没有 voice 类型）。「清理 · 删除音色」保留：视频主体在 Flash 下也会顺带建音色。 */
const KLING_FLASH_HIDDEN = new Set([
  'kling:voice-create', 'kling:voice-list', 'kling:voice-presets',
  'kling:element-image-voice',
  'kling:omni-element-voice', 'kling:omni-element-video', 'kling:omni-voice', 'kling:omni-preset-voice',
  'kling:reject-voice-both', 'kling:reject-voice-none', 'kling:reject-voice-4.0-video', 'kling:reject-voice-name',
  'kling:reject-omni-original-voice',
])

/** 精确 Flash 隐藏的用例：切换期间单跑也要挡住，不只是列表里看不见。 */
export function klingFlashHides(caseId: string): boolean {
  return KLING_FLASH_HIDDEN.has(caseId)
}

/** 创建时的占位。真正发出前换成每次不同的 id，避免预览每次渲染都变，也避免单用户下撞车。 */
export const KLING_EXTERNAL_TASK_PLACEHOLDER = '{{external_task_id}}'

export function klingQueryEndpoint(taskId: string): string {
  return `/tasks?task_ids=${encodeURIComponent(taskId)}`
}

export function klingExternalQueryEndpoint(externalTaskId: string): string {
  return `/tasks?external_task_ids=${encodeURIComponent(externalTaskId)}`
}

export function klingNewExternalTaskId(now = Date.now(), rand = Math.random()): string {
  return `videotest-${now.toString(36)}-${rand.toString(36).slice(2, 8)}`
}

/** 整段 baseUrl 里出现 oinone 或 ainowork（忽略大小写）才走网关的 /kling 前缀。 */
export function videoNeedsKlingPrefix(baseUrl: string): boolean {
  return /oinone|ainowork/i.test(baseUrl)
}

/** 路径里已有独立的 /kling 段（后面是 / 或结尾）。主机名里的 klingai 不算。 */
function klingRootHasPrefix(root: string): boolean {
  return /\/kling(\/|$)/i.test(root)
}

/**
 * 把官方路径接到渠道根上。
 * 需要前缀且路径里还没有 /kling 段时，在根末尾插入一次；已有则不再加。
 * 官方 api-singapore.klingai.com 不含 oinone、ainowork，不会插入。
 * 不插 /byteplus。endpoint 本身不要带 /kling。
 */
export function videoKlingUrl(baseUrl: string, endpoint: string): string {
  const root = baseUrl.trim().replace(/\/+$/, '')
  const ep = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
  const rooted = videoNeedsKlingPrefix(root) && !klingRootHasPrefix(root) ? `${root}/kling` : root
  return rooted + ep
}

/** 预览用的路径（含 query），不带渠道根。 */
export function videoKlingPath(baseUrl: string, endpoint: string): string {
  const full = videoKlingUrl(baseUrl, endpoint)
  if (/^https?:\/\//i.test(full)) {
    try {
      const u = new URL(full)
      return u.pathname + u.search
    } catch { /* 落到下面的相对路径 */ }
  }
  return full.startsWith('/') ? full : `/${full}`
}

/** 路径末段用原文，只做转义。空模型由调用方换成默认。 */
export function klingCreateEndpoint(kind: 't2v' | 'i2v' | 'omni', model: string): string {
  const seg = encodeURIComponent(model.trim())
  if (kind === 'i2v') return `/image-to-video/${seg}`
  if (kind === 'omni') return `/omni-video/${seg}`
  return `/text-to-video/${seg}`
}

/** 去掉首尾空格、忽略大小写后恰好是 kling-4.0-flash。 */
export function klingIsFlash(model: string): boolean {
  return model.trim().toLowerCase() === 'kling-4.0-flash'
}

export function videoIsKlingPreset(model: string): boolean {
  const id = model.trim().toLowerCase()
  return id === 'kling-4.0' || id === 'kling-4.0-flash'
}

/** 切回其它接口时用来把可灵模型换回该接口的默认。含 kling-4.0 开头的手改名。 */
export function videoLooksLikeKlingModel(model: string): boolean {
  return /^kling-4\.0($|-)/i.test(model.trim())
}

export function klingExpect(def: VideoCaseDef, model: string): VideoExpect {
  if (def.expect === 'reject') return 'reject'
  if (klingIsFlash(model) && KLING_FLASH_UNSUPPORTED.has(def.id)) return 'unsupported'
  return 'success'
}

export function klingCapabilityHint(model: string, caseId?: string): string {
  if (!klingIsFlash(model)) return '720p / 1080p / 4k · 3–30s'
  if (caseId === 'kling:t2v-1080p' || caseId === 'kling:t2v-4k') return '仅 720p'
  if (caseId === 'kling:i2v-frames') return '图生只要首帧'
  if (caseId === 'kling:t2v-21s') return '时长 3–20s'
  return '仅 720p · 仅首帧 · 时长 3–20s'
}

export const KLING_CASE_DEFS: VideoCaseDef[] = [
  {
    id: 'kling:voice-create', name: '音色 · 创建（voice_url）', kind: 'kling-voice-create', expect: 'success',
    desc: 'POST /v1/general/custom-voices。voice_name 每次运行 vt-vc-<6位>，voice_url 取左栏音色音频，带 external_task_id。创建后轮询单查直到 succeed，核对 voice_id / voice_name / trial_url / owned_by，再用 external_task_id 复查 task_id 与 voice_id。Flash 隐藏',
    params: {},
  },
  {
    id: 'kling:voice-list', name: '音色 · 自定义列表', kind: 'kling-voice-list', expect: 'success',
    desc: 'GET /v1/general/custom-voices?pageNum=1&pageSize=100。code=0、data 是数组且包含本轮创建的 task_id；本页满了却没找到只记提示，本轮没建过只核结构。Flash 隐藏',
    params: {},
  },
  {
    id: 'kling:voice-presets', name: '音色 · 官方列表', kind: 'kling-voice-presets', expect: 'success',
    desc: 'GET /v1/general/presets-voices?pageNum=1&pageSize=30。code=0、非空、至少一条有 id 且 owned_by=kling。第一个官方 voice_id 留给「全能参考 · 官方音色」。Flash 隐藏',
    params: {},
  },
  {
    id: 'kling:element-image', name: '主体 · 多图（小猪）', kind: 'kling-element-create', expect: 'success',
    desc: 'POST /v1/general/advanced-custom-elements。reference_type=image_refer，frontal_image + refer_images 取左栏主体正面 / 侧面 / 背面（默认小猪三视图，refer 至少 1 张），tag o_108，不绑音色。轮询到 succeed 后核对回显，再用 external_task_id 复查',
    params: {},
  },
  {
    id: 'kling:element-image-voice', name: '主体 · 多图 · 绑音色', kind: 'kling-element-create', expect: 'success',
    desc: '同上但取左栏人像正面 + 人像其他角度（至少 1 张），element_voice_id 绑本轮创建的音色，tag o_102。人像槽位默认空，全空或本轮音色没建出则不发送。Flash 隐藏',
    params: {},
  },
  {
    id: 'kling:element-video', name: '主体 · 视频', kind: 'kling-element-create', expect: 'success',
    desc: 'reference_type=video_refer，refer_videos 取左栏主体视频（默认官方示例，自带人声），tag o_102。element_voice_info 只记提示；有非官方 voice_id 时记进会话留给清理',
    params: {},
  },
  {
    id: 'kling:element-list', name: '主体 · 自定义列表', kind: 'kling-element-list', expect: 'success',
    desc: 'GET /v1/general/advanced-custom-elements?pageNum=1&pageSize=100。code=0、data 是数组且包含本轮创建的主体 task_id；本页满了却没找到只记提示，本轮没建过只核结构',
    params: {},
  },
  {
    id: 'kling:element-presets', name: '主体 · 官方列表', kind: 'kling-element-presets', expect: 'success',
    desc: 'GET /v1/general/advanced-presets-elements?pageNum=1&pageSize=30。code=0、非空、至少一条有 id 且 owned_by=kling',
    params: {},
  },
  {
    id: 'kling:t2v-720p', name: '文生 · 720p · 16:9 · 5s', kind: 't2v', expect: 'success',
    desc: 'POST /text-to-video/{模型}。720p · 16:9 · 5s。这条同时带上 options：每次不同的 external_task_id（创建回 external_id，再用 external_task_ids 查同一系统任务）、watermark_info.enabled=true（要有 watermark_url）。创建后另 POST /tasks 查一页游标列表，不出第二段片。4.0 与 Flash 都正向',
    params: { resolution: '720p', ratio: '16:9', duration: 5 },
  },
  {
    id: 'kling:i2v-first', name: '首帧 · 720p · 5s', kind: 'i2v', expect: 'success',
    desc: 'POST /image-to-video/{模型}。contents 只有 prompt 和 first_frame。图生不写 aspect_ratio。左栏首帧为空则不发送',
    params: { resolution: '720p', duration: 5 },
  },
  {
    id: 'kling:t2v-1080p', name: '文生 · 1080p · 16:9 · 5s', kind: 't2v', expect: 'success',
    desc: 'resolution=1080p。kling-4.0 正向；去掉空格、忽略大小写后恰好是 kling-4.0-flash 时标「预期不支持」（官方只写 720p）',
    params: { resolution: '1080p', ratio: '16:9', duration: 5 },
  },
  {
    id: 'kling:i2v-frames', name: '首中尾帧 · 720p · 5s', kind: 'i2v-frames', expect: 'success',
    desc: 'first_frame + middle_frame + last_frame，顺序是首、中、尾。中间帧用左栏参考图。720p · 5s，不写 aspect_ratio。任一为空则不发送，不退化。精确 Flash 标「预期不支持」',
    params: { resolution: '720p', duration: 5 },
  },
  {
    id: 'kling:t2v-21s', name: '文生 · 720p · 16:9 · 21s', kind: 't2v', expect: 'success',
    desc: 'duration=21，刚过 Flash 的 20 秒。固定 720p，避免和 1080p 的拒绝缠在一起。精确 Flash 标「预期不支持」',
    params: { resolution: '720p', ratio: '16:9', duration: 21 },
  },
  {
    id: 'kling:t2v-9x16', name: '文生 · 720p · 9:16 · 3s', kind: 't2v', expect: 'success',
    desc: '比例 9:16，同时把时长打到下限 3 秒。21:9 和 1:1 是同一个 aspect_ratio 字段，不再各开一条。4.0 与 Flash 都正向',
    params: { resolution: '720p', ratio: '9:16', duration: 3 },
  },
  {
    id: 'kling:t2v-default-duration', name: '文生 · 720p · 16:9 · 默认 10s', kind: 't2v', expect: 'success',
    desc: '不写 settings.duration。成片时长和 usage.output_duration 都按官方默认 10 秒。想跳过就取消勾选，用「运行选中」。4.0 与 Flash 都正向',
    params: { resolution: '720p', ratio: '16:9' },
  },
  {
    id: 'kling:omni', name: '全能参考 · 720p · 5s', kind: 'kling-omni', expect: 'success',
    desc: 'POST /omni-video/{模型}。同一条里带 feature_video、refer_image、base_video（参考视频 URL 用两次）、aspect_ratio=adaptive、audio=original。缺参考图或参考视频则不发送。不核音轨，也不核原声是否保留。4.0 与 Flash 都正向',
    prompt: '参考 @video_1 的运镜，按 @image_1 编辑 @video_2，其余保持连贯。',
    params: { resolution: '720p', duration: 5 },
  },
  {
    id: 'kling:t2v-4k', name: '文生 · 4k · 16:9 · 5s', kind: 't2v', expect: 'success',
    desc: 'resolution=4k。4.0 官方档位含 4k，正向；精确 Flash 官方只有 720p，标「预期不支持」',
    params: { resolution: '4k', ratio: '16:9', duration: 5 },
  },
  {
    id: 'kling:omni-element', name: '全能参考 · 多图主体 · 720p · 5s', kind: 'kling-omni-ref', expect: 'success',
    desc: 'POST /omni-video/{模型}。contents 里 {type:element, element_id} 引用本轮「主体 · 多图（小猪）」（@element_1）。720p · 16:9 · 5s。主体没建出则不发送',
    prompt: '@element_1 在草地上开心地蹦跳，镜头缓慢跟随。',
    params: { resolution: '720p', ratio: '16:9', duration: 5 },
  },
  {
    id: 'kling:omni-element-voice', name: '全能参考 · 绑音色主体', kind: 'kling-omni-ref', expect: 'success',
    desc: '引用本轮绑音色主体的 element_id，提示词带台词。Flash 隐藏',
    prompt: '@element_1 面向镜头微笑着说：“今天天气真好，我们出去走走吧。”',
    params: { resolution: '720p', ratio: '16:9', duration: 5 },
  },
  {
    id: 'kling:omni-element-video', name: '全能参考 · 视频主体', kind: 'kling-omni-ref', expect: 'success',
    desc: '引用本轮视频主体的 element_id。视频主体自带音色，Flash 也隐藏',
    prompt: '@element_1 在客厅里向镜头挥手并微笑。',
    params: { resolution: '720p', ratio: '16:9', duration: 5 },
  },
  {
    id: 'kling:omni-voice', name: '全能参考 · 自定义音色', kind: 'kling-omni-ref', expect: 'success',
    desc: 'contents 里 {type:voice, voice_id} 引用本轮创建的音色（@voice_1）。Flash 隐藏',
    prompt: '一位年轻女性面向镜头说：“欢迎来到可灵四点零的测试。”使用 @voice_1 作为她的声音。',
    params: { resolution: '720p', ratio: '16:9', duration: 5 },
  },
  {
    id: 'kling:omni-preset-voice', name: '全能参考 · 官方音色', kind: 'kling-omni-ref', expect: 'success',
    desc: '引用「音色 · 官方列表」拿到的第一个官方 voice_id。列表没跑或没拿到则不发送。Flash 隐藏',
    prompt: '一位年轻女性面向镜头说：“欢迎来到可灵四点零的测试。”使用 @voice_1 作为她的声音。',
    params: { resolution: '720p', ratio: '16:9', duration: 5 },
  },
  {
    id: 'kling:reject-8k', name: '拒绝 · 8k', kind: 't2v', expect: 'reject',
    desc: 'resolution=8k，时长仍是 5 秒。接口枚举最高 4k。4.0 与 Flash 都应拒绝，不出片',
    params: { resolution: '8k', ratio: '16:9', duration: 5 },
  },
  {
    id: 'kling:reject-31s', name: '拒绝 · 31s', kind: 't2v', expect: 'reject',
    desc: 'duration=31，超过 4.0 的 30 秒上限。固定 720p。4.0 与 Flash 都应拒绝，不出片',
    params: { resolution: '720p', ratio: '16:9', duration: 31 },
  },
  {
    id: 'kling:reject-2s', name: '拒绝 · 2s', kind: 't2v', expect: 'reject',
    desc: 'duration=2，低于 3 秒下限。固定 720p · 16:9。4.0 与 Flash 都应拒绝，不出片',
    params: { resolution: '720p', ratio: '16:9', duration: 2 },
  },
  {
    id: 'kling:reject-voice-both', name: '拒绝 · 音色同传 voice_url 与 video_id', kind: 'kling-voice-create', expect: 'reject',
    desc: 'voice_url 与 video_id 互斥，同传应拒绝（video_id 填占位 1）。意外建出音色会记进清理。Flash 隐藏',
    params: {},
  },
  {
    id: 'kling:reject-voice-none', name: '拒绝 · 音色两者都不传', kind: 'kling-voice-create', expect: 'reject',
    desc: 'voice_url 与 video_id 必须且只能传一个，都不传应拒绝。意外建出音色会记进清理。Flash 隐藏',
    params: {},
  },
  {
    id: 'kling:reject-voice-4.0-video', name: '拒绝 · 音色用 4.0 成片 video_id', kind: 'kling-voice-create', expect: 'reject',
    desc: 'video_id 取本轮「文生 · 720p · 16:9 · 5s」查询结果里 outputs[type=video].id（不是任务 id），4.0 成片不支持建音色，应拒绝。没拿到则不发送。Flash 隐藏',
    params: {},
  },
  {
    id: 'kling:reject-voice-name', name: '拒绝 · 音色名 21 字', kind: 'kling-voice-create', expect: 'reject',
    desc: 'voice_name 上限 20 字，发 21 个 x 加合法 voice_url，应拒绝。意外建出音色会记进清理。Flash 隐藏',
    params: {},
  },
  {
    id: 'kling:reject-element-name', name: '拒绝 · 主体名 21 字', kind: 'kling-element-create', expect: 'reject',
    desc: 'element_name 上限 20 字，发 21 个 x，其余与多图主体相同，应拒绝。意外建出主体会记进清理',
    params: {},
  },
  {
    id: 'kling:reject-element-desc', name: '拒绝 · 主体描述 101 字', kind: 'kling-element-create', expect: 'reject',
    desc: 'element_description 上限 100 字，发 101 个 x，其余与多图主体相同，应拒绝。意外建出主体会记进清理',
    params: {},
  },
  {
    id: 'kling:reject-element-nolist', name: '拒绝 · 缺 element_image_list', kind: 'kling-element-create', expect: 'reject',
    desc: 'reference_type=image_refer 但不传 element_image_list，应拒绝。意外建出主体会记进清理',
    params: {},
  },
  {
    id: 'kling:reject-element-4refs', name: '拒绝 · refer_images 4 张', kind: 'kling-element-create', expect: 'reject',
    desc: 'refer_images 上限 3 张，发 侧/背/侧/背 4 张（复用左栏链接），应拒绝。拒绝原因可能记成图片重复，只判被拒。意外建出主体会记进清理',
    params: {},
  },
  {
    id: 'kling:reject-omni-original-voice', name: '拒绝 · audio=original 加音色', kind: 'kling-omni-ref', expect: 'reject',
    desc: 'POST /omni-video/{模型}。和正向全能参考同一形态：feature_video 取左栏参考视频、aspect_ratio=adaptive、audio=original，只多了一条 voice_id 引用，应拒绝。voice_id 优先官方音色、没有再用本轮音色。两边都拿不到则不发送。Flash 隐藏',
    prompt: '参考 @video_1 的运镜生成新视频，人物用 @voice_1 的声音说：“你好。”',
    params: { resolution: '720p', ratio: 'adaptive', duration: 5 },
  },
  {
    id: 'kling:delete-elements', name: '清理 · 删除主体', kind: 'kling-delete-elements', expect: 'success',
    desc: 'POST /v1/general/delete-advanced-elements，本轮建出的主体（含意外泄漏的）每个 id 一条；code=0 后再按创建 task_id 单查要求 element status=deleted。没有可删 id 时不发请求、记通过',
    params: {},
  },
  {
    id: 'kling:delete-voices', name: '清理 · 删除音色', kind: 'kling-delete-voices', expect: 'success',
    desc: 'POST /v1/general/delete-voices，本轮创建的音色 + 视频主体顺带建出的非官方音色 + 意外泄漏的，每个 id 一条，只看 code=0。Flash 也保留（视频主体仍会顺带建音色）。没有可删 id 时不发请求、记通过',
    params: {},
  },
]

/** 精确 Flash 去掉音色相关与视频主体引用的用例（13 条），4.0 共 36 条、Flash 23 条。 */
export function klingCaseDefsFor(model: string): VideoCaseDef[] {
  return klingIsFlash(model) ? KLING_CASE_DEFS.filter(d => !KLING_FLASH_HIDDEN.has(d.id)) : KLING_CASE_DEFS
}

export interface KlingPlan {
  kind: 'task'
  endpoint: string
  method: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

export interface KlingMediaUrls {
  firstFrame: string
  lastFrame: string
  refImage?: string
  refVideo?: string
  /** 主体 / 音色素材槽位（左栏 Kling 专属，缺省视为空） */
  elementFront?: string
  elementSide?: string
  elementBack?: string
  personFront?: string
  personOther1?: string
  personOther2?: string
  elementVideo?: string
  voiceAudio?: string
}

export function klingTaskListBody(): Record<string, unknown> {
  return {
    cursor: '',
    limit: 20,
    filters: [
      { key: 'status', values: ['succeeded'] },
      { key: 'product_type', values: ['video'] },
    ],
  }
}

export interface KlingListRead {
  code: number | null
  rows: number | null
  count: number | null
  cursor: string | null
  hasMore: boolean | null
}

/** 游标列表的 data 是 { result, count, next_cursor, has_more }，不是任务数组。 */
export function klingReadTaskList(json: any): KlingListRead {
  const code = klingBusinessCode(json)
  const layers = [json?.data, json?.data?.data, json].filter(layer => layer && typeof layer === 'object' && !Array.isArray(layer))
  for (const layer of layers) {
    if (!Array.isArray(layer.result)) continue
    const count = Number(layer.count)
    return {
      code,
      rows: layer.result.length,
      count: Number.isFinite(count) ? count : null,
      cursor: typeof layer.next_cursor === 'string' ? layer.next_cursor : null,
      hasMore: typeof layer.has_more === 'boolean' ? layer.has_more : null,
    }
  }
  return { code, rows: null, count: null, cursor: null, hasMore: null }
}

export function klingStampExternalTaskId(body: Record<string, unknown>, id: string): {
  body: Record<string, unknown>
  externalTaskId: string | null
  watermark: boolean
} {
  const options = body.options
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return { body, externalTaskId: null, watermark: false }
  }
  const opt = { ...(options as Record<string, unknown>) }
  let externalTaskId: string | null = null
  if (opt.external_task_id === KLING_EXTERNAL_TASK_PLACEHOLDER) {
    opt.external_task_id = id
    externalTaskId = id
  } else if (typeof opt.external_task_id === 'string' && opt.external_task_id.trim()) {
    externalTaskId = opt.external_task_id.trim()
  }
  const watermarkInfo = opt.watermark_info
  const watermark = !!watermarkInfo && typeof watermarkInfo === 'object' && !Array.isArray(watermarkInfo)
    && (watermarkInfo as { enabled?: unknown }).enabled === true
  return { body: { ...body, options: opt }, externalTaskId, watermark }
}

function klingPlanShell(endpoint: string, body: Record<string, unknown>): KlingPlan {
  return {
    kind: 'task',
    method: 'POST',
    endpoint,
    headers: { Authorization: 'Bearer {{APIKEY}}', 'Content-Type': 'application/json' },
    body,
  }
}

function klingTargets(def: VideoCaseDef): Record<string, string | number | boolean | null> {
  const targets: Record<string, string | number | boolean | null> = {}
  if (def.params.resolution != null) targets.resolution = def.params.resolution
  if (def.id === 'kling:t2v-default-duration') targets.duration = 10
  else if (def.params.duration != null) targets.duration = def.params.duration
  if (def.kind === 't2v' && def.params.ratio != null) targets.ratio = def.params.ratio
  return targets
}

function klingTrim(value: string | undefined): string {
  return (value || '').trim()
}

function klingSettings(def: VideoCaseDef, extra?: Record<string, unknown>): Record<string, unknown> {
  const settings: Record<string, unknown> = { ...(extra || {}) }
  if (def.params.resolution != null) settings.resolution = def.params.resolution
  if (def.kind === 't2v' && def.params.ratio != null) settings.aspect_ratio = def.params.ratio
  if (def.id !== 'kling:t2v-default-duration' && def.params.duration != null) settings.duration = def.params.duration
  return settings
}

/**
 * 文生用顶层 prompt。图生用 contents，并且不写 aspect_ratio。
 * 缺素材时 missing 非空，调用方不得发送，也不能退化成更少的素材。
 */
export function klingBuildPlan(
  def: VideoCaseDef,
  model: string,
  prompt: string,
  urls: KlingMediaUrls,
): { plan: KlingPlan; skipped: string[]; missing: string | null; targets: Record<string, string | number | boolean | null> } {
  const text = def.prompt ?? prompt
  const targets = klingTargets(def)
  if (def.kind === 'kling-omni') {
    const image = klingTrim(urls.refImage)
    const video = klingTrim(urls.refVideo)
    const absent: string[] = []
    if (!video) absent.push('参考视频')
    if (!image) absent.push('参考图')
    const contents: Record<string, unknown>[] = [{ type: 'prompt', text }]
    if (video) {
      contents.push({ type: 'feature_video', url: video, id: 'video_1' })
      contents.push({ type: 'base_video', url: video, id: 'video_2' })
    }
    if (image) contents.push({ type: 'refer_image', url: image, id: 'image_1' })
    return {
      plan: klingPlanShell(klingCreateEndpoint('omni', model), {
        contents,
        settings: klingSettings(def, { aspect_ratio: 'adaptive', audio: 'original' }),
      }),
      skipped: [],
      missing: absent.length ? `${absent.join(' / ')} URL（左栏为空，不发送）` : null,
      targets,
    }
  }
  if (def.kind === 't2v') {
    const body: Record<string, unknown> = {
      prompt: text,
      settings: klingSettings(def),
    }
    if (def.id === 'kling:t2v-720p') {
      body.options = {
        external_task_id: KLING_EXTERNAL_TASK_PLACEHOLDER,
        watermark_info: { enabled: true },
      }
    }
    return {
      plan: klingPlanShell(klingCreateEndpoint('t2v', model), body),
      skipped: [],
      missing: null,
      targets,
    }
  }
  const first = klingTrim(urls.firstFrame)
  const last = klingTrim(urls.lastFrame)
  const middle = klingTrim(urls.refImage)
  const needFrames = def.kind === 'i2v-frames'
  const absent: string[] = []
  if (!first) absent.push('首帧')
  if (needFrames && !middle) absent.push('中间帧')
  if (needFrames && !last) absent.push('尾帧')
  const contents: Record<string, unknown>[] = [{ type: 'prompt', text }]
  if (first) contents.push({ type: 'first_frame', url: first, id: 'image_1' })
  if (needFrames && middle) contents.push({ type: 'middle_frame', url: middle, id: 'image_2' })
  if (needFrames && last) contents.push({ type: 'last_frame', url: last, id: 'image_3' })
  return {
    plan: klingPlanShell(klingCreateEndpoint('i2v', model), {
      contents,
      settings: klingSettings(def),
    }),
    skipped: [],
    missing: absent.length ? `${absent.join(' / ')} URL（左栏为空，不发送）` : null,
    targets,
  }
}

function klingLayers(json: any): any[] {
  return [json, json?.data, json?.data?.data].filter(layer => layer && typeof layer === 'object')
}

/** 查询的 data 数组、data.result 数组，或创建响应里带 id 的单个对象。多一层 data 也剥一次。 */
export function klingTaskList(json: any): any[] {
  for (const layer of klingLayers(json)) {
    if (Array.isArray(layer)) return layer
    if (Array.isArray(layer.result)) return layer.result
  }
  const objects = klingLayers(json).filter(layer => !Array.isArray(layer))
  const official = new Set(['submitted', 'processing', 'succeeded', 'failed'])
  const candidates = objects.filter(layer => layer.id != null && String(layer.id).trim() && typeof layer.status === 'string' && layer.status.trim())
  for (let i = candidates.length - 1; i >= 0; i--) {
    const status = String(candidates[i].status).trim().toLowerCase()
    if (official.has(status)) return [candidates[i]]
    // success / completed 只有本层和内层都没有非 0 业务码时才算任务，避免信封 id 盖住 code≠0。
    const code = klingBusinessCode(candidates[i])
    if ((status === 'success' || status === 'completed') && (code == null || code === 0)) {
      return [candidates[i]]
    }
  }
  return []
}

export function klingFindTask(json: any, taskId?: string | null): any | null {
  const list = klingTaskList(json)
  if (!list.length) return null
  if (taskId) return list.find(task => String(task?.id ?? '') === taskId) ?? null
  return list[0]
}

export function klingExtractTaskId(json: any): string | null {
  const id = klingFindTask(json)?.id
  if (typeof id === 'string' && id.trim()) return id.trim()
  if (typeof id === 'number' && Number.isFinite(id)) return String(id)
  return null
}

export function klingExtractStatus(json: any, taskId?: string | null): string {
  const status = klingFindTask(json, taskId)?.status
  return typeof status === 'string' ? status.trim().toLowerCase() : ''
}

export function klingExtractVideoUrl(json: any, taskId?: string | null): string | null {
  const outputs = klingFindTask(json, taskId)?.outputs
  if (!Array.isArray(outputs)) return null
  const video = outputs.find(item => item && item.type === 'video' && typeof item.url === 'string' && item.url.trim())
  return video ? String(video.url).trim() : null
}

export function klingExtractExternalId(json: any, taskId?: string | null): string | null {
  const id = klingFindTask(json, taskId)?.external_id
  return typeof id === 'string' && id.trim() ? id.trim() : null
}

export function klingMatchExternalQuery(json: any, externalTaskId: string): { taskId: string | null; externalId: string | null } {
  const task = klingTaskList(json).find(item => String(item?.external_id ?? '').trim() === externalTaskId) ?? null
  if (!task) return { taskId: null, externalId: null }
  const id = task.id
  const taskId = typeof id === 'string' && id.trim() ? id.trim()
    : (typeof id === 'number' && Number.isFinite(id) ? String(id) : null)
  const externalId = typeof task.external_id === 'string' && task.external_id.trim() ? task.external_id.trim() : null
  return { taskId, externalId }
}

/** outputs[type=video] 的资源 id（不是任务 id）。给「音色用 4.0 成片 video_id」用例取数。 */
export function klingExtractVideoOutputId(json: any, taskId?: string | null): string | null {
  const outputs = klingFindTask(json, taskId)?.outputs
  if (!Array.isArray(outputs)) return null
  const video = outputs.find(item => item && item.type === 'video' && item.id != null && String(item.id).trim())
  return video ? String(video.id).trim() : null
}

export function klingExtractWatermarkUrl(json: any, taskId?: string | null): string | null {
  const outputs = klingFindTask(json, taskId)?.outputs
  if (!Array.isArray(outputs)) return null
  const video = outputs.find(item => item && item.type === 'video' && typeof item.watermark_url === 'string' && item.watermark_url.trim())
  return video ? String(video.watermark_url).trim() : null
}

/** 只收能解析成数字的 output_duration / input_duration。没有就返回 null，调用方记 info 或不记。 */
export function klingExtractUsage(json: any, taskId?: string | null): Record<string, number> | null {
  const usage = klingFindTask(json, taskId)?.usage
  if (!usage || typeof usage !== 'object') return null
  const out: Record<string, number> = {}
  const output = Number(usage.output_duration)
  if (Number.isFinite(output)) out.output_duration = output
  const input = Number(usage.input_duration)
  if (Number.isFinite(input)) out.input_duration = input
  return Object.keys(out).length ? out : null
}

export function klingExtractRequestId(json: any): string | null {
  const id = json?.request_id ?? json?.data?.request_id
  return typeof id === 'string' && id.trim() ? id.trim() : null
}

function klingErrorText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text || text.toUpperCase() === 'SUCCEED') return null
  return text
}

function klingObjectLayers(json: any): any[] {
  return [json, json?.data, json?.data?.data].filter(layer => layer && typeof layer === 'object' && !Array.isArray(layer))
}

function klingReadCode(layer: any): number | null {
  const code = layer?.code
  if (typeof code === 'number' && Number.isFinite(code)) return code
  if (typeof code === 'string' && code.trim() && Number.isFinite(Number(code))) return Number(code)
  return null
}

/** 业务 code。内层非 0 优先于外层信封的 0。都没有就返回 null。 */
export function klingBusinessCode(json: any): number | null {
  let zero = false
  for (const layer of klingObjectLayers(json)) {
    const code = klingReadCode(layer)
    if (code == null) continue
    if (code !== 0) return code
    zero = true
  }
  return zero ? 0 : null
}

/**
 * 可灵参数错误经常是 HTTP 200 加 code≠0，并且没有任务 id。
 * 这只给 Kling 的预期不支持用，调用方仍要排除已有 taskId 的查询。
 */
export function klingBusinessRejected(status: number, taskId: string | null, code: unknown): boolean {
  return !taskId && status >= 200 && status < 300 && typeof code === 'number' && code !== 0
}

/** 创建失败的 code/message。网关可能再包一层 data，成功信封 code=0 的 SUCCEED 不当成错误。 */
function klingBusinessError(json: any): string | null {
  for (const layer of klingObjectLayers(json)) {
    if (klingReadCode(layer) == null || klingReadCode(layer) === 0) continue
    const text = klingErrorText(layer.message)
    if (text) return text
  }
  return null
}

/** 任务失败看该条 message。创建失败看 code≠0 的 message，成功时的 SUCCEED 不当成错误。 */
export function klingFormatTaskError(json: any, taskId?: string | null): string | null {
  const taskMessage = klingErrorText(klingFindTask(json, taskId)?.message)
  if (taskMessage) return taskMessage
  return klingBusinessError(json)
}

function klingSucceeded(status: string | null | undefined): boolean {
  const st = (status || '').toLowerCase()
  return st === 'succeeded' || st === 'success' || st === 'completed'
}

function klingListChecks(rec: VideoRecord): VideoCheck[] {
  if (typeof rec.targets.listHttp !== 'number') return []
  const http = rec.targets.listHttp
  const code = rec.targets.listCode
  const rows = rec.targets.listRows
  const count = rec.targets.listCount
  const hasMore = rec.targets.listHasMore
  const cursor = typeof rec.targets.listCursor === 'string' ? rec.targets.listCursor : null
  const httpOk = http >= 200 && http < 300
  const rowsOk = typeof rows === 'number'
  const countOk = typeof count === 'number' && count === rows
  const hasMoreOk = typeof hasMore === 'boolean'
  // 没有下一页时官方示例仍可能带空游标，网关也常直接省略 next_cursor。只有 has_more 为 true 才要求非空。
  const cursorOk = hasMore !== true || (!!cursor && cursor.trim() !== '')
  const gaps: string[] = []
  if (!httpOk) gaps.push(`HTTP ${http}`)
  if (code !== 0) gaps.push(`code ${code ?? '无'}`)
  if (!rowsOk) gaps.push('无 result')
  else if (!countOk) gaps.push(`count ${count ?? '无'} ≠ ${rows}`)
  if (!hasMoreOk) gaps.push('has_more 不是布尔')
  else if (!cursorOk) gaps.push('还有下一页但 next_cursor 为空')
  return [{
    name: '任务列表',
    target: 'POST /tasks 的 result、count、has_more；还有下一页时 next_cursor 非空',
    actual: gaps.length ? `HTTP ${http} · ${gaps.join(' · ')}` : `HTTP ${http} · ${rows} 条`,
    pass: httpOk && code === 0 && rowsOk && countOk && hasMoreOk && cursorOk,
  }]
}

/**
 * 正向：HTTP 2xx、succeeded、有 video url、成片过分辨率档、时长与请求 ±1s。
 * 比例判文生与全能参考引用。写了时长（含默认 10 秒）时 usage.output_duration 必须对上。
 * 任务没成功就停在地址，不再堆成片项。
 */
export function klingBuildChecks(rec: VideoRecord): VideoCheck[] {
  const checks: VideoCheck[] = []
  const httpOk = rec.status >= 200 && rec.status < 300
  const businessFail = klingBusinessRejected(rec.status, rec.taskId, rec.targets.klingCode)
  checks.push({
    name: '请求成功',
    target: businessFail ? 'HTTP 2xx 且 code=0' : 'HTTP 2xx',
    actual: businessFail ? `HTTP ${rec.status} · code ${rec.targets.klingCode}` : (rec.status ? `HTTP ${rec.status}` : '无响应'),
    pass: httpOk && !businessFail,
  })
  const sentExternal = typeof rec.targets.externalTaskId === 'string' ? rec.targets.externalTaskId : ''
  if (sentExternal) {
    const echo = typeof rec.targets.externalIdEcho === 'string' ? rec.targets.externalIdEcho : ''
    checks.push({ name: 'external_id', target: sentExternal, actual: echo || '无', pass: echo === sentExternal })
    const queriedId = typeof rec.targets.externalQueryTaskId === 'string' ? rec.targets.externalQueryTaskId : ''
    const queriedExternal = typeof rec.targets.externalQueryExternalId === 'string' ? rec.targets.externalQueryExternalId : ''
    checks.push({
      name: 'external_task_ids',
      target: rec.taskId || '系统任务 id',
      actual: queriedId ? `${queriedId} · ${queriedExternal || '无 external_id'}` : '无',
      pass: !!rec.taskId && queriedId === rec.taskId && queriedExternal === sentExternal,
    })
  }
  checks.push(...klingListChecks(rec))
  const succeeded = klingSucceeded(rec.taskStatus)
  if (rec.taskStatus) {
    checks.push({ name: '任务状态', target: 'succeeded', actual: rec.taskStatus, pass: succeeded })
  }
  checks.push({
    name: '视频地址',
    target: 'outputs[].url',
    actual: rec.videoUrl || '无',
    pass: !!rec.videoUrl,
  })
  if (!succeeded) return checks
  if (rec.targets.watermark === true) {
    const watermarkUrl = typeof rec.targets.watermarkUrl === 'string' ? rec.targets.watermarkUrl : ''
    checks.push({
      name: '水印地址',
      target: 'outputs[].watermark_url',
      actual: watermarkUrl || '无',
      pass: /^https?:\/\//i.test(watermarkUrl),
    })
  }

  const probeOk = !!(rec.probe && rec.probe.w && rec.probe.h && rec.probe.duration > 0)
  checks.push({
    name: '成片元数据',
    target: '可读宽高时长',
    actual: probeOk ? `${rec.probe!.w}×${rec.probe!.h} · ${rec.probe!.duration.toFixed(2)}s` : '未读到',
    pass: probeOk,
  })
  const wantRes = rec.targets.resolution
  if (typeof wantRes === 'string' && rec.probe && rec.probe.w && rec.probe.h) {
    const hit = vidCheckResolution(wantRes, rec.probe.w, rec.probe.h, KLING_RESOLUTION_TOL)
    if (hit) {
      checks.push({
        name: '分辨率',
        target: `${wantRes}（面积 ±${Math.round(KLING_RESOLUTION_TOL * 100)}% 或短边 ±5%）`,
        actual: hit.via === 'short'
          ? `${rec.probe.w}×${rec.probe.h} · 短边档 ${hit.target}`
          : hit.via === 'area'
            ? `${rec.probe.w}×${rec.probe.h} · 面积档 ${hit.target}（偏差 ${hit.devPct}%）`
            : `${rec.probe.w}×${rec.probe.h} → 最近 ${hit.nearest}（面积 ${hit.areaDevPct}% / 短边 ${hit.shortDevPct}%）`,
        pass: hit.pass,
      })
    }
  }
  const wantDur = rec.targets.duration
  if (typeof wantDur === 'number' && wantDur > 0 && rec.probe && rec.probe.duration > 0) {
    const diff = Math.abs(rec.probe.duration - wantDur)
    checks.push({
      name: '时长',
      target: `${wantDur}s ±${KLING_DURATION_TOL}s`,
      actual: `${rec.probe.duration.toFixed(2)}s`,
      pass: diff <= KLING_DURATION_TOL,
    })
  }
  const wantRatio = rec.targets.ratio
  if ((rec.kind === 't2v' || rec.kind === 'kling-omni-ref') && typeof wantRatio === 'string' && wantRatio !== 'adaptive' && rec.probe && rec.probe.w && rec.probe.h) {
    const hit = vidCheckRatio(wantRatio, rec.probe.w, rec.probe.h, KLING_RATIO_TOL)
    checks.push({
      name: '宽高比',
      target: `${wantRatio} ±5%`,
      actual: hit ? `${vidAspectRatio(rec.probe.w, rec.probe.h)}（偏差 ${hit.devPct}%）` : `${rec.probe.w}×${rec.probe.h}`,
      pass: !!hit?.pass,
    })
  }
  if (typeof wantDur === 'number' && wantDur > 0) {
    const actual = rec.usage?.output_duration
    checks.push({
      name: 'usage',
      target: String(wantDur),
      actual: actual == null ? '无 output_duration' : actual,
      pass: actual === wantDur,
    })
  }
  return checks
}
