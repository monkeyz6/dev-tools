// Seedream 官方接口（火山方舟 / BytePlus）：POST {root}/api/v3/images/generations，Bearer 鉴权，JSON 请求体。
// 只覆盖 Seedream 5.x：5.5 / 5.0 pro / 5.0 flash / 5.0 lite。纯函数，不依赖 React 与浏览器 API。
// 协议依据官方文档（2026-11-19）：请求字段只有官方那一套，不发 seed 和 n；
// 响应是 created + model + data[]{url|b64_json,size,output_format,background,z_index,bounding_box,error}
// + usage{generated_images,input_images,output_tokens=floor(Σw·h/256),total_tokens} + safety_identifier；
// 错误体 error{code,message}；lite 的流式是 image_generation.partial_succeeded / partial_failed / completed 的 SSE。

import type { ImgCheck, ImgSeedreamArkEcho, ImgSeedreamArkEchoItem, ImgSeedreamArkUsage } from './types'

export type ImgSeedreamFamily = '5.5' | 'pro' | 'flash' | 'lite'

export const IMG_SEEDREAM_ARK_ENDPOINT = '/api/v3/images/generations'
export const IMG_SEEDREAM_ARK_TIMEOUT_MS = 300_000
export const IMG_SEEDREAM_ARK_SLOW_TIMEOUT_MS = 600_000
export const IMG_SEEDREAM_ARK_SAFETY_ID = 'devtoolkit-imgtest-0001'

export const IMG_SEEDREAM_FAMILY_LABEL: Record<ImgSeedreamFamily, string> = {
  '5.5': 'Seedream 5.5',
  pro: 'Seedream 5.0 pro',
  flash: 'Seedream 5.0 flash',
  lite: 'Seedream 5.0 lite',
}

/** 各系列的官方默认 output_format：5.5 是 png，其余是 jpeg。 */
const IMG_SEEDREAM_DEFAULT_FORMAT: Record<ImgSeedreamFamily, string> = {
  '5.5': 'png', pro: 'jpeg', flash: 'jpeg', lite: 'jpeg',
}

/**
 * 去掉 vendor/ 前缀（最后一个 / 之前的整段）、去空白、转小写后匹配。
 * 只有 Seedream 5.x：5.5 / -5-0-pro / -5-0-flash / 5.0(-lite)。ep-xxx、4.x、别名都返回 null，交给系列选择器。
 */
export function imgSeedreamFamily(model: string): ImgSeedreamFamily | null {
  const leaf = String(model ?? '').split('/').filter(s => s.trim()).pop() || ''
  const s = leaf.trim().toLowerCase()
  if (/^(doubao-)?seedream-5-5(-\d+)?$/.test(s)) return '5.5'
  if (/^(doubao-)?seedream-5-0-pro(-\d+)?$/.test(s)) return 'pro'
  if (/^(doubao-)?seedream-5-0-flash(-\d+)?$/.test(s)) return 'flash'
  if (/^(doubao-)?seedream-5-0(-lite)?(-\d+)?$/.test(s)) return 'lite'
  return null
}

export interface ImgSeedreamArkCaseDef {
  name: string
  desc: string
  params: Record<string, unknown>
  needRef?: boolean
  prompt?: string
  synthRefs?: { count: number; mime: 'image/png' | 'image/jpeg' | 'image/webp'; size?: number; alpha?: boolean }
  expect?: 'unsupported'
}

const ARK_REJECT_AUTH: ImgSeedreamArkCaseDef = {
  name: '拒绝 · 缺少鉴权',
  desc: '不带 Authorization。预期恰好 HTTP 401，错误体 error{code,message} 非空。',
  params: { noAuth: true },
}

/** 5.5 / pro / flash 共用的四条参数拒绝：每条只改一个变量，配套错误体检查。 */
const ARK_REJECT_COMMON: ImgSeedreamArkCaseDef[] = [
  ARK_REJECT_AUTH,
  { name: '拒绝 · size=4K', desc: 'size=4K 超出 5.5 / pro / flash 的档位枚举（1K / 1.5K / 2K）。预期 4xx + error{code,message}。', params: { size: '4K', strictReject: 'size' } },
  { name: '拒绝 · size=512x512', desc: 'size=512x512 低于官方像素下限 921600，文档中的非法示例。预期 4xx + error{code,message}。', params: { size: '512x512', strictReject: 'size' } },
  { name: '拒绝 · jpeg + transparent', desc: 'output_format=jpeg 不能配 background=transparent（文档写明请求失败）。预期 4xx + error{code,message}。', params: { output_format: 'jpeg', background: 'transparent', strictReject: 'background' } },
  { name: '拒绝 · 图层拆分带 2 张参考图', desc: 'layer_decomposition=true 时 image 只能一张（文档写明多图会报错）。预期 4xx + error{code,message}。', params: { layer_decomposition: true, strictReject: 'layer_decomposition' }, synthRefs: { count: 2, mime: 'image/png' } },
]

const ARK_LENIENT_SEQ_STREAM = {
  sequential_image_generation: 'auto',
  sequential_image_generation_options: { max_images: 2 },
  stream: true,
} as const
const ARK_LENIENT_SEQ_STREAM_PARAMS = ['sequential_image_generation', 'sequential_image_generation_options', 'stream']

function arkLenientSeq(desc: string, extraParams: Record<string, unknown> = {}, extraLenient: string[] = []): ImgSeedreamArkCaseDef {
  return {
    name: '宽松 · 组图与流式（预期不支持）',
    desc,
    params: { ...ARK_LENIENT_SEQ_STREAM, ...extraParams, lenientParams: [...ARK_LENIENT_SEQ_STREAM_PARAMS, ...extraLenient] },
    expect: 'unsupported',
  }
}

const ARK_LENIENT_T2I_RGBA: ImgSeedreamArkCaseDef = {
  name: '宽松 · 文生 RGBA（预期不支持）',
  desc: 'background=transparent + output_format=png 不带参考图：pro / flash 只对图生承诺透明。4xx 或忽略都算通过；2xx 时 alpha 只记 info。',
  params: { background: 'transparent', output_format: 'png', lenientParams: ['background'] },
  expect: 'unsupported',
}

function arkProFlashCases(family: 'pro' | 'flash'): ImgSeedreamArkCaseDef[] {
  const isPro = family === 'pro'
  return [
    {
      name: '默认参数',
      desc: `只发 model + prompt。官方默认 2K、jpeg、url 载体、watermark=true（只记 info）。`,
      params: {},
    },
    {
      name: '1K · png · b64 · 去水印 · safety_identifier',
      desc: 'size=1K，output_format=png，response_format=b64_json（原始 base64，不认 data: 前缀），watermark=false，safety_identifier 顶层原样回显。',
      params: { size: '1K', output_format: 'png', response_format: 'b64_json', watermark: false, safety_identifier: IMG_SEEDREAM_ARK_SAFETY_ID },
    },
    {
      name: '精确下限 1280×720 · jpeg',
      desc: 'size=1280x720：官方像素区间 [921600, 4624220] 的下界。output_format=jpeg。',
      params: { size: '1280x720', output_format: 'jpeg' },
    },
    {
      name: isPro ? '1.5K · 3 参考图 · optimize fast' : '1.5K · 3 参考图',
      desc: isPro
        ? '3 张画布合成 PNG 进 image[]，size=1.5K，optimize_prompt_options.mode=fast（仅 pro）。usage.input_images=3。'
        : '3 张画布合成 PNG 进 image[]，size=1.5K。usage.input_images=3。',
      params: isPro ? { size: '1.5K', optimize_prompt_options: { mode: 'fast' } } : { size: '1.5K' },
      synthRefs: { count: 3, mime: 'image/png' },
    },
    {
      name: '图生 RGBA',
      desc: '1 张含透明像素的画布合成 PNG 参考图，background=transparent + output_format=png，size=1K。官方不承诺输出透明，生成图透明像素占比只记 info。',
      params: { size: '1K', background: 'transparent', output_format: 'png' },
      synthRefs: { count: 1, mime: 'image/png', alpha: true },
      prompt: '把这张图的背景抠掉，只保留主体',
    },
    {
      name: '图层拆分',
      desc: '1 张 1024² PNG，layer_decomposition=true，size=1K，output_format=jpeg。z_index=0 是底图（jpeg、无 bounding_box），其余层 z_index 递增、PNG、带 bounding_box。图层 token 官方没写口径，output/total_tokens 只记 info。超时 600 秒。',
      params: { layer_decomposition: true, size: '1K', output_format: 'jpeg' },
      synthRefs: { count: 1, mime: 'image/png', size: 1024 },
      prompt: '把这张图拆成背景与主体图层',
    },
    ...ARK_REJECT_COMMON,
    arkLenientSeq(
      isPro
        ? 'sequential_image_generation=auto + max_images=2 + stream=true：lite 专属参数发给 pro。4xx 或忽略都算通过；2xx 必须是普通 JSON 且恰好 1 张图，回了 SSE 流算未通过。'
        : 'sequential auto + max_images=2 + stream=true + optimize fast：flash 都不承诺。4xx 或忽略都算通过；2xx 必须是普通 JSON 且恰好 1 张图，回了 SSE 流算未通过。',
      isPro ? {} : { optimize_prompt_options: { mode: 'fast' } },
      isPro ? [] : ['optimize_prompt_options'],
    ),
    ARK_LENIENT_T2I_RGBA,
  ]
}

export const IMG_SEEDREAM_ARK_CASES: Record<ImgSeedreamFamily, ImgSeedreamArkCaseDef[]> = {
  pro: arkProFlashCases('pro'),
  flash: arkProFlashCases('flash'),
  '5.5': [
    {
      name: '默认参数',
      desc: '只发 model + prompt。官方默认 2K、png、url 载体、watermark=true（只记 info）、data[].background 必须回显。',
      params: {},
    },
    {
      name: '1K · jpeg · b64 · 去水印 · opaque · safety_identifier',
      desc: 'size=1K，output_format=jpeg，response_format=b64_json，watermark=false，background=opaque 回显 opaque，safety_identifier 顶层原样回显。',
      params: { size: '1K', output_format: 'jpeg', response_format: 'b64_json', watermark: false, background: 'opaque', safety_identifier: IMG_SEEDREAM_ARK_SAFETY_ID },
    },
    {
      name: '精确 1280×720 · 文生 RGBA',
      desc: 'size=1280x720 精确像素，background=transparent + output_format=png，response_format=b64_json。成片 URL 在浏览器里跨域，读不到像素，所以要原始 base64 才能数透明占比 ≥1%。background 回显 transparent。',
      params: { size: '1280x720', background: 'transparent', output_format: 'png', response_format: 'b64_json' },
      prompt: '一个居中的卡通咖啡杯贴纸，主体完整、边缘清晰，背景完全透明（无背景、无地面、无阴影），透明 PNG 抠图素材',
    },
    {
      name: '精确上限 2880×2880',
      desc: 'size=2880x2880：5.5 图片生成精确像素上限 8,294,400，落在官方价格档 4.63M < P ≤ 8.30M（成功出图 ¥0.52，无输入图）。解码像素与 data[].size 必须是 2880x2880，output_tokens = floor(8294400/256) = 32400。超时 300 秒。',
      params: { size: '2880x2880' },
    },
    {
      name: '1.5K · 3 参考图 · transparent',
      desc: '3 张画布合成 PNG 进 image[]，size=1.5K，background=transparent + output_format=png，response_format=b64_json。成片 URL 跨域读不到像素，要原始 base64 才能数 alpha ≥1%。usage.input_images=3。',
      params: { size: '1.5K', background: 'transparent', output_format: 'png', response_format: 'b64_json' },
      synthRefs: { count: 3, mime: 'image/png' },
      prompt: '把三张参考图里的色块与数字融合成一个居中的贴纸图形，背景完全透明（无背景、无阴影），透明 PNG 抠图素材',
    },
    {
      name: '图层拆分 + OCR',
      desc: '1 张 1024² PNG，layer_decomposition=true，layer_decomposition_options={max_images:4,text_recognition:true}，size=1K。底图 z_index=0（默认 png、无 bounding_box），层 z_index 递增、PNG、带 bounding_box；总张数 ≤4；text_recognition 只记 info；图层 token 记 info。超时 600 秒。',
      params: { layer_decomposition: true, layer_decomposition_options: { max_images: 4, text_recognition: true }, size: '1K' },
      synthRefs: { count: 1, mime: 'image/png', size: 1024 },
      prompt: '把这张图拆成背景与主体图层',
    },
    ...ARK_REJECT_COMMON,
    { name: '拒绝 · size=3000x3000', desc: 'size=3000x3000 总像素 9,000,000，超过 5.5 上限 8,294,400（价格档 8.30M）。宽高比 1，仍在 [1/16, 16]。预期 4xx + error{code,message}。', params: { size: '3000x3000', strictReject: 'size' } },
    arkLenientSeq(
      'sequential auto + max_images=2 + stream=true + optimize fast：5.5 都不承诺。4xx 或忽略都算通过；2xx 必须是普通 JSON 且恰好 1 张图，回了 SSE 流算未通过。',
      { optimize_prompt_options: { mode: 'fast' } },
      ['optimize_prompt_options'],
    ),
  ],
  lite: [
    {
      name: '默认参数',
      desc: '只发 model + prompt。官方默认 2K、jpeg、url 载体。lite 不承诺 input_images 与 output_format 回显。',
      params: {},
    },
    {
      name: '3K · png · b64 · 去水印',
      desc: 'size=3K，output_format=png，response_format=b64_json（原始 base64，不认 data: 前缀），watermark=false。',
      params: { size: '3K', output_format: 'png', response_format: 'b64_json', watermark: false },
    },
    {
      name: '精确下限 2560×1440',
      desc: 'size=2560x1440：lite 像素区间 [3686400, 16777216] 的下界。',
      params: { size: '2560x1440' },
    },
    {
      name: '4K · 单参考图',
      desc: '1 张画布合成 JPEG 进 image，size=4K。超时 300 秒。',
      params: { size: '4K' },
      synthRefs: { count: 1, mime: 'image/jpeg' },
    },
    {
      name: '组图 · 2 参考图',
      desc: '2 张画布合成 PNG，sequential_image_generation=auto，max_images=2，size=2K。张数 1~2，generated_images 等于张数，data[] 带 error 的项只记 info 不算图。',
      params: { sequential_image_generation: 'auto', sequential_image_generation_options: { max_images: 2 }, size: '2K' },
      synthRefs: { count: 2, mime: 'image/png' },
    },
    {
      name: '流式 · 组图',
      desc: 'stream=true + sequential auto + max_images=2。SSE：≥1 个 partial_succeeded 带 url / b64_json 且 size=解码像素，completed.usage 按公式核对。超时 600 秒。',
      params: { stream: true, sequential_image_generation: 'auto', sequential_image_generation_options: { max_images: 2 } },
    },
    ARK_REJECT_AUTH,
    { name: '拒绝 · size=1K', desc: 'size=1K 超出 lite 的档位枚举（2K / 3K / 4K）。预期 4xx + error{code,message}。', params: { size: '1K', strictReject: 'size' } },
    { name: '拒绝 · size=1024x1024', desc: 'size=1024x1024 低于 lite 像素下限 3686400。预期 4xx + error{code,message}。', params: { size: '1024x1024', strictReject: 'size' } },
    {
      name: '宽松 · 透明 / optimize / safety（预期不支持）',
      desc: 'background=transparent + optimize fast + safety_identifier：lite 都不承诺。4xx 或忽略都算通过，2xx 记 info。',
      params: { background: 'transparent', optimize_prompt_options: { mode: 'fast' }, safety_identifier: IMG_SEEDREAM_ARK_SAFETY_ID, lenientParams: ['background', 'optimize_prompt_options', 'safety_identifier'] },
      expect: 'unsupported',
    },
  ],
}

/** 只发官方字段：params 里不在白名单的键（noAuth / strictReject / lenientParams 等标记）不进请求体。 */
const IMG_SEEDREAM_ARK_BODY_KEYS = [
  'size', 'output_format', 'background', 'response_format', 'watermark',
  'sequential_image_generation', 'sequential_image_generation_options', 'stream',
  'optimize_prompt_options', 'layer_decomposition', 'layer_decomposition_options',
  'safety_identifier',
] as const

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function normSize(value: string): string {
  return value.trim().toLowerCase().replace(/×/g, 'x').replace(/\s/g, '')
}

function normFormat(value: string): string {
  const token = value.trim().toLowerCase()
  return token === 'jpg' ? 'jpeg' : token
}

/**
 * 组请求体。参考图用 __REF_n_DATAURI__ 占位（imgResolvePlan 负责替换）：1 张是字符串，多张是数组。
 * 永远不发 seed / n。stream 只在 lite 上按 SSE 读响应；其它系列 body 里可以带 stream=true（宽松用例），
 * 但返回的 stream 标记仍是 false，响应按普通 JSON 解析。
 */
export function imgSeedreamArkRequest(
  model: string,
  prompt: string,
  params: Record<string, unknown>,
  refCount: number,
  family: ImgSeedreamFamily | null = null,
): {
  body: Record<string, unknown>
  noAuth: boolean
  stream: boolean
  timeoutMs: number
} {
  const body: Record<string, unknown> = { model, prompt }
  for (const key of IMG_SEEDREAM_ARK_BODY_KEYS) {
    if (params[key] !== undefined) body[key] = params[key]
  }
  if (refCount === 1) body.image = '__REF_1_DATAURI__'
  else if (refCount > 1) body.image = Array.from({ length: refCount }, (_, i) => `__REF_${i + 1}_DATAURI__`)
  const stream = params.stream === true && family === 'lite'
  const slow = params.stream === true || params.layer_decomposition === true
  return {
    body,
    noAuth: params.noAuth === true,
    stream,
    timeoutMs: slow ? IMG_SEEDREAM_ARK_SLOW_TIMEOUT_MS : IMG_SEEDREAM_ARK_TIMEOUT_MS,
  }
}

/**
 * 从将发送的 body + 用例 params 得出校验目标。
 * 严格拒绝（params.strictReject 或 noAuth）只记 strictReject / rejectCheck / expectedHttp，直接返回。
 * _of 取显式 output_format，否则系列默认（5.5 png，其余 jpeg）；图层拆分的格式按张核对，不设全局 _of。
 */
export function imgSeedreamArkTargets(
  body: Record<string, unknown> | null | undefined,
  family: ImgSeedreamFamily,
  params: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  const src = body || {}
  const t: Record<string, unknown> = {}
  if (params?.noAuth === true) {
    t.strictReject = true
    t.expectedHttp = 401
    t.rejectCheck = '鉴权'
    return t
  }
  if (typeof params?.strictReject === 'string' && params.strictReject) {
    t.strictReject = true
    t.rejectCheck = params.strictReject
    return t
  }
  const image = src.image
  t.refCount = typeof image === 'string' ? 1 : Array.isArray(image) ? image.length : 0
  const fmt = text(src.output_format) || IMG_SEEDREAM_DEFAULT_FORMAT[family]
  // 流式（lite）按 SSE 事件里的 size / usage 核，partial 图片没有 output_format 回显，不设格式目标
  const liteStream = src.stream === true && family === 'lite'
  if (src.layer_decomposition === true) {
    t.layerDecomposition = true
    t.layerFormat = fmt
    const opts = asRecord(src.layer_decomposition_options)
    const max = num(opts?.max_images)
    if (max != null) t.layerMax = max
    if (opts?.text_recognition === true) t.layerOcr = true
  } else if (!liteStream) {
    t._of = fmt
  }
  const bg = text(src.background)
  if (bg) t.bgReq = bg
  if (text(src.sequential_image_generation)) {
    t.seqMax = num(asRecord(src.sequential_image_generation_options)?.max_images)
  }
  if (src.stream === true) {
    if (family === 'lite') t.stream = true
    else t.lenientStream = true
  }
  const safety = text(src.safety_identifier)
  if (safety) t.safetyId = safety
  const lenient = Array.isArray(params?.lenientParams)
    ? params.lenientParams.filter((s): s is string => typeof s === 'string')
    : []
  if (lenient.length) {
    t.lenientParams = lenient
    // 宽松用例 4xx 的通过行拿第一个被忽略参数当名字（summary 映射成对应能力）
    t.rejectCheck = lenient[0]
  }
  return t
}

function isImageItem(row: Record<string, unknown>): boolean {
  return typeof row.url === 'string' && !!row.url.trim() || typeof row.b64_json === 'string' && !!row.b64_json.trim()
}

function intList(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== 4) return null
  if (!value.every(v => Number.isInteger(v))) return null
  return value as number[]
}

/** 解析 JSON 响应：data[] 里带 error 的项不算图，只进 errors；items 与解析出的图片按顺序对齐。 */
export function imgParseSeedreamArkEcho(json: unknown): ImgSeedreamArkEcho {
  const root = asRecord(json) || {}
  const data = Array.isArray(root.data) ? root.data : []
  const items: ImgSeedreamArkEchoItem[] = []
  const errors: { code: string | null; message: string | null }[] = []
  for (const raw of data) {
    const row = asRecord(raw)
    if (!row) continue
    if (!isImageItem(row)) {
      const err = asRecord(row.error)
      if (err) errors.push({ code: text(err.code) || null, message: text(err.message) || null })
      continue
    }
    const bbox = asRecord(row.bounding_box)
    items.push({
      size: text(row.size) || null,
      outputFormat: text(row.output_format) || null,
      background: text(row.background) || null,
      zIndex: num(row.z_index),
      bboxAbsolute: intList(bbox?.absolute),
      bboxNormalized: intList(bbox?.normalized),
      textRecognition: row.text_recognition != null,
    })
  }
  const usage = asRecord(root.usage)
  return {
    created: num(root.created),
    model: text(root.model) || null,
    safetyIdentifier: text(root.safety_identifier) || null,
    items,
    errors,
    usage: usage ? {
      generatedImages: num(usage.generated_images),
      inputImages: num(usage.input_images),
      outputTokens: num(usage.output_tokens),
      totalTokens: num(usage.total_tokens),
    } : null,
  }
}

export interface ImgSeedreamArkSseImage {
  url: string | null
  b64: string | null
  size: string | null
  imageIndex: number | null
}

function sseErrorFrom(root: Record<string, unknown>): { code: string | null; message: string | null } | null {
  const err = asRecord(root.error)
  if (err) return { code: text(err.code) || null, message: text(err.message) || null }
  const code = text(root.code)
  const message = text(root.message)
  if (code || message) return { code: code || null, message: message || null }
  return null
}

/**
 * 解析 lite 的 SSE 流。认 image_generation.partial_succeeded（url / b64_json + size + image_index）、
 * partial_failed（记 info）、completed.usage 和顶层 error。[DONE] 不是必需的。
 */
export function imgParseSeedreamArkSse(raw: string): {
  images: ImgSeedreamArkSseImage[]
  echo: ImgSeedreamArkEcho
} {
  const images: ImgSeedreamArkSseImage[] = []
  const errors: { code: string | null; message: string | null }[] = []
  let usage: ImgSeedreamArkUsage | null = null
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) continue
    const payload = trimmed.slice(5).trim()
    if (!payload || payload === '[DONE]') continue
    let json: unknown
    try { json = JSON.parse(payload) } catch { continue }
    const root = asRecord(json)
    if (!root) continue
    const type = text(root.type)
    if (type === 'image_generation.partial_succeeded') {
      const url = text(root.url)
      const b64 = text(root.b64_json)
      if (!url && !b64) continue
      images.push({
        url: url || null,
        b64: b64 || null,
        size: text(root.size) || null,
        imageIndex: num(root.image_index),
      })
      continue
    }
    if (type === 'image_generation.partial_failed') {
      const err = sseErrorFrom(root)
      if (err) errors.push(err)
      continue
    }
    if (type === 'image_generation.completed') {
      const u = asRecord(root.usage)
      if (u) {
        usage = {
          generatedImages: num(u.generated_images),
          inputImages: num(u.input_images),
          outputTokens: num(u.output_tokens),
          totalTokens: num(u.total_tokens),
        }
      }
      continue
    }
    const err = sseErrorFrom(root)
    if (err && !type.endsWith('partial_succeeded')) errors.push(err)
  }
  return {
    images,
    echo: {
      created: null,
      model: null,
      safetyIdentifier: null,
      items: images.map(im => ({
        size: im.size,
        outputFormat: null,
        background: null,
        zIndex: im.imageIndex,
        bboxAbsolute: null,
        bboxNormalized: null,
        textRecognition: false,
      })),
      errors,
      usage,
    },
  }
}

/** 官方错误体只有 error{code,message}：两个都是非空字符串。 */
export function imgSeedreamArkErrorChecks(raw: string): ImgCheck[] {
  let json: unknown = null
  try { json = JSON.parse(raw) } catch { /* 不是 JSON */ }
  const root = asRecord(json)
  const err = asRecord(root?.error)
  return [
    {
      name: '错误体 · error 对象',
      target: 'error{code,message}',
      actual: !root ? '不是 JSON' : err ? 'object' : 'error 缺失或不是对象',
      pass: !!err,
    },
    {
      name: '错误体 · code',
      target: '非空 string',
      actual: err ? (typeof err.code === 'string' && err.code.trim() ? err.code : String(err.code ?? '无')) : '无',
      pass: !!err && typeof err.code === 'string' && err.code.trim().length > 0,
    },
    {
      name: '错误体 · message',
      target: '非空 string',
      actual: err ? (typeof err.message === 'string' && err.message.trim() ? err.message : String(err.message ?? '无')) : '无',
      pass: !!err && typeof err.message === 'string' && err.message.trim().length > 0,
    },
  ]
}

/**
 * 严格拒绝是否已发生：写了 expectedHttp（缺鉴权）只认那一个状态码；
 * 其余严格拒绝认 4xx（401/403/408/429 是鉴权/限流/超时，不代表参数被拒）。出图都不算拒绝。
 */
export function imgSeedreamArkRejectMatched(status: number, ok: boolean, targets: Record<string, unknown> | null | undefined): boolean {
  if (ok || !targets?.strictReject) return false
  if (typeof targets.expectedHttp === 'number') return status === targets.expectedHttp
  return status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status)
}

export function imgSeedreamArkRejectChecks(input: {
  status: number
  ok: boolean
  raw: string
  targets: Record<string, unknown>
}): ImgCheck[] {
  const auth = input.targets.expectedHttp === 401
  const matched = imgSeedreamArkRejectMatched(input.status, input.ok, input.targets)
  const checks: ImgCheck[] = [{
    name: text(input.targets.rejectCheck) || '参数',
    target: auth ? 'HTTP 401 拒绝' : 'HTTP 4xx 拒绝（不含 401/403/408/429）',
    actual: input.ok
      ? `HTTP ${input.status} 已出图（渠道接受了官方会拒绝的请求）`
      : matched ? `HTTP ${input.status} 已拒绝` : `HTTP ${input.status}`,
    pass: matched,
  }]
  if (!input.ok && input.status >= 400) checks.push(...imgSeedreamArkErrorChecks(input.raw))
  return checks
}

/** 响应是不是 SSE 流（L1 宽松用例的 2xx 必须是普通 JSON）。 */
export function imgLooksLikeSse(raw: string): boolean {
  const s = (raw || '').trimStart()
  if (s.startsWith('data:') || s.startsWith('event:')) return true
  try { JSON.parse(s); return false } catch { return /(^|\n)\s*data\s*:/.test(s) }
}

export interface ImgSeedreamArkCheckImage {
  w: number
  h: number
  format: string
  alphaRatio?: number | null
}

function usageRows(u: ImgSeedreamArkUsage | null | undefined, images: ImgSeedreamArkCheckImage[], opts: { layer?: boolean; refCount?: number | null; stream?: boolean } = {}): ImgCheck[] {
  const expectOut = Math.floor(images.reduce((s, im) => s + im.w * im.h, 0) / 256)
  const rows: ImgCheck[] = [
    { name: '用量字段 · generated_images', target: String(images.length), actual: u?.generatedImages ?? '缺失', pass: u?.generatedImages === images.length },
    { name: '用量字段 · output_tokens', target: `floor(Σw·h/256) = ${expectOut}`, actual: u?.outputTokens ?? '缺失', pass: u?.outputTokens === expectOut },
    { name: '用量字段 · total_tokens', target: '= output_tokens', actual: u?.totalTokens ?? '缺失', pass: u?.totalTokens != null && u?.totalTokens === u?.outputTokens },
  ]
  if (opts.layer) {
    // 图层拆分官方没写 token 口径，只记 info
    for (const row of rows) {
      if (row.name !== '用量字段 · generated_images') { row.info = true; row.pass = true }
    }
  }
  if (typeof opts.refCount === 'number' && !opts.stream) {
    rows.push({ name: '用量字段 · input_images', target: String(opts.refCount), actual: u?.inputImages ?? '缺失', pass: u?.inputImages === opts.refCount })
  }
  return rows
}

/**
 * seedreamArk 2xx 的专项校验（接在通用像素 / 档位 / 格式 / 载体校验之后）。
 * lenient=true 是「官方未承诺」的宽松用例：被忽略的参数只记 info，不进通过率。
 * echo 为空的旧记录整段跳过。
 */
export function imgSeedreamArkChecks(input: {
  status: number
  ok: boolean
  targets: Record<string, unknown>
  echo: ImgSeedreamArkEcho | null | undefined
  images: ImgSeedreamArkCheckImage[]
  family: ImgSeedreamFamily
  familyFromPicker: boolean
  lenient: boolean
  rawSnippet: string
}): ImgCheck[] {
  const { targets: t, echo, images } = input
  const out: ImgCheck[] = []

  // lite 流式：只要 SSE 的口径——≥1 个带 url/b64 的 partial_succeeded、size=解码像素、completed.usage 公式
  if (t.stream) {
    const items = echo?.items ?? []
    out.push({
      name: '流式输出 · partial_succeeded',
      target: 'HTTP 2xx 且 ≥1 张带 url / b64_json',
      actual: input.ok ? `${images.length} 张` : `HTTP ${input.status}，没有成功事件`,
      pass: input.ok && images.length > 0,
    })
    images.forEach((im, i) => {
      const item = items[i]
      const expect = im.w > 0 && im.h > 0 ? `${im.w}x${im.h}` : ''
      if (!item?.size) {
        out.push({ name: `流式输出 · 图${i + 1} size`, target: expect || 'size', actual: '事件没有 size', pass: false })
        return
      }
      out.push({
        name: `流式输出 · 图${i + 1} size`,
        target: expect || '读到的宽高',
        actual: item.size,
        pass: !!expect && normSize(item.size) === normSize(expect),
      })
    })
    out.push(...usageRows(echo?.usage, images, { stream: true }).map(row => ({ ...row, name: row.name.replace('用量字段 · ', '流式输出 · usage.') })))
    for (const err of echo?.errors ?? []) {
      out.push({ name: '流式输出 · partial_failed', target: 'info', actual: `${err.code ?? '—'}：${err.message ?? '—'}`, pass: true, info: true })
    }
    return out
  }

  const ok2xx = input.ok && input.status >= 200 && input.status < 300
  if (!ok2xx) {
    // 2xx 拿不到图：非 lite 带 stream 的宽松用例要单独说明——官方应回 JSON 而不是流
    if (input.status >= 200 && input.status < 300) {
      if (t.lenientStream) {
        out.push({
          name: 'stream 应被忽略：官方返回 JSON',
          target: 'JSON · 恰好 1 张',
          actual: imgLooksLikeSse(input.rawSnippet) ? 'SSE 流式响应' : '非图片 JSON',
          pass: false,
        })
      } else {
        out.push({ name: '返回张数', target: '≥ 1', actual: `${images.length} 张`, pass: false })
      }
    }
    return out
  }
  if (!echo) return out

  out.push({
    name: '参数回显 · created',
    target: '整数',
    actual: echo.created != null ? String(echo.created) : '响应没有 created',
    pass: Number.isInteger(echo.created),
  })
  const respModel = echo.model || ''
  out.push({
    name: '参数回显 · model',
    target: '非空 string',
    actual: respModel || '响应没有 model',
    pass: respModel.length > 0,
  })
  const respFamily = respModel ? imgSeedreamFamily(respModel) : null
  const familyPass = respFamily === input.family
  out.push({
    name: '模型回显 · 系列',
    target: IMG_SEEDREAM_FAMILY_LABEL[input.family],
    actual: respModel
      ? `${respModel} → ${respFamily ? IMG_SEEDREAM_FAMILY_LABEL[respFamily] : '未识别'}${!familyPass && input.familyFromPicker ? '（模型框未识别，可能选错了系列）' : ''}`
      : '响应没有 model',
    pass: familyPass,
  })
  if (input.lenient) {
    const ignored = Array.isArray(t.lenientParams) ? t.lenientParams : []
    out.push({
      name: '参数被渠道忽略（官方未承诺报错）',
      target: '—',
      actual: ignored.join('，') || '—',
      pass: true,
      info: true,
    })
  }
  if (t.lenientStream) {
    const sse = imgLooksLikeSse(input.rawSnippet)
    out.push({
      name: 'stream 应被忽略：官方返回 JSON',
      target: 'JSON · 恰好 1 张',
      actual: sse ? 'SSE 流式响应' : `JSON · ${images.length} 张`,
      pass: !sse && images.length === 1,
    })
  }

  // 每张图的 size 回显：必须存在且等于解码像素
  const items = echo.items || []
  images.forEach((im, i) => {
    const tag = images.length > 1 ? `图${i + 1} ` : ''
    const item = items[i]
    const expect = im.w > 0 && im.h > 0 ? `${im.w}x${im.h}` : ''
    if (!item?.size) {
      out.push({ name: tag + '参数回显 · size', target: expect || 'data[].size', actual: '响应没有 size', pass: false })
      return
    }
    out.push(expect
      ? { name: tag + '参数回显 · size', target: expect, actual: item.size, pass: normSize(item.size) === normSize(expect) }
      : { name: tag + '参数回显 · size', target: '读到的宽高', actual: `${item.size}（图片尺寸未读到）`, pass: false })
  })

  // lite 不承诺 output_format 回显；图层拆分的格式在图层拆分检查里按张核
  if (input.family !== 'lite' && !t.layerDecomposition) {
    const target = text(t._of)
    images.forEach((im, i) => {
      const tag = images.length > 1 ? `图${i + 1} ` : ''
      const of = text(items[i]?.outputFormat)
      const mismatch = of && im.format && normFormat(of) !== normFormat(im.format) ? `（字节 ${im.format}）` : ''
      out.push({
        name: tag + '参数回显 · output_format',
        target,
        actual: of ? of + mismatch : '响应没有 output_format',
        pass: !!of && normFormat(of) === normFormat(target) && normFormat(im.format) === normFormat(target),
      })
    })
  }

  if (t.layerDecomposition) {
    const layerFmt = text(t.layerFormat)
    // 底图只看 z_index===0 的那一项，不假设它在 data[] 里的位置；必须恰好一个
    const baseIdx = items.findIndex(it => it?.zIndex === 0)
    const baseCount = items.filter(it => it?.zIndex === 0).length
    const base = baseIdx >= 0 ? items[baseIdx] : undefined
    const baseImg = baseIdx >= 0 ? images[baseIdx] : undefined
    const baseHasBox = !!base?.bboxAbsolute || !!base?.bboxNormalized
    const baseOk = baseCount === 1 && !!baseImg && normFormat(baseImg.format) === normFormat(layerFmt) && !baseHasBox
    out.push({
      name: '图层拆分 · 底图',
      target: `z_index=0 · ${layerFmt} · 无 bounding_box`,
      actual: baseCount !== 1
        ? `z_index=0 的项有 ${baseCount} 个`
        : `z_index=0 · ${baseImg?.format || '?'}${baseHasBox ? ' · 带 bounding_box' : ''}`,
      pass: baseOk,
    })
    // 其余项的 z_index 集合必须恰好是 1..n（唯一、顺序不限），且各自对齐的图片是 PNG、带合法 bounding_box
    const layerCount = items.filter((_, i) => i !== baseIdx).length
    const seen = new Set<number>()
    items.forEach((it, i) => {
      if (i === baseIdx) return
      const im = images[i]
      const z = it?.zIndex
      const zOk = Number.isInteger(z) && (z as number) >= 1 && (z as number) <= layerCount && !seen.has(z as number)
      if (typeof z === 'number') seen.add(z)
      const absOk = !!it?.bboxAbsolute
      const normOk = !!it?.bboxNormalized && it.bboxNormalized.every(v => v >= 0 && v <= 1000)
      out.push({
        name: `图层拆分 · 层${z ?? '?'}`,
        target: `z_index ∈ 1..${layerCount} 唯一 · png · bounding_box(absolute + normalized∈[0,1000])`,
        actual: `z_index=${z ?? '缺失'} · ${im?.format || '?'} · ${absOk && normOk ? 'bounding_box 齐全' : 'bounding_box 缺失/非法'}`,
        pass: zOk && normFormat(im?.format || '') === 'png' && absOk && normOk,
      })
    })
    if (typeof t.layerMax === 'number') {
      out.push({
        name: '图层拆分 · max_images',
        target: `≤ ${t.layerMax}`,
        actual: `${images.length} 张`,
        pass: images.length <= (t.layerMax as number),
      })
    }
    if (t.layerOcr) {
      const anyOcr = items.some(it => it?.textRecognition)
      out.push({
        name: '图层拆分 · text_recognition',
        target: 'info',
        actual: anyOcr ? '响应带 text_recognition' : '响应没有 text_recognition',
        pass: true,
        info: true,
      })
    }
  }

  // 5.5 承诺 data[].background 回显；请求了 transparent / opaque 时值必须全等
  if (input.family === '5.5') {
    const reqBg = text(t.bgReq)
    const bgs = items.map(it => text(it?.background))
    const allPresent = bgs.length > 0 && bgs.every(b => !!b)
    const valueOk = !reqBg || reqBg === 'auto' || bgs.every(b => b === reqBg)
    out.push({
      name: '参数回显 · background',
      target: reqBg || '存在',
      actual: allPresent ? bgs.join('，') : '响应没有 background',
      pass: input.lenient || (allPresent && valueOk),
      info: input.lenient,
    })
  }

  if (text(t.bgReq) === 'transparent') {
    images.forEach((im, i) => {
      const tag = images.length > 1 ? `图${i + 1} ` : ''
      const pct = typeof im.alphaRatio === 'number' ? `${(im.alphaRatio * 100).toFixed(1)}%` : '未采样'
      if (input.lenient) {
        out.push({ name: tag + '透明背景', target: 'info', actual: `alpha ${pct}`, pass: true, info: true })
      } else if (input.family === 'pro' || input.family === 'flash') {
        // pro / flash 官方不承诺输出透明，alpha 只记 info
        out.push({ name: tag + '透明背景', target: 'info', actual: typeof im.alphaRatio === 'number' ? `alpha ${pct}` : '未能读取像素', pass: true, info: true })
      } else {
        out.push({ name: tag + '透明背景', target: 'alpha ≥ 1%', actual: typeof im.alphaRatio === 'number' ? pct : '未能读取像素', pass: typeof im.alphaRatio === 'number' && im.alphaRatio >= 0.01 })
      }
    })
  }

  out.push(...usageRows(echo.usage, images, {
    layer: !!t.layerDecomposition,
    refCount: input.family === 'lite' ? null : num(t.refCount),
  }))

  const sid = text(t.safetyId)
  if (sid) {
    const echoed = text(echo.safetyIdentifier)
    out.push({
      name: '参数回显 · safety_identifier',
      target: sid,
      actual: echoed || '响应没有 safety_identifier',
      pass: input.lenient || echoed === sid,
      info: input.lenient,
    })
  }

  out.push({
    name: '参数回显 · watermark',
    target: 'info',
    actual: `watermark ${t._wm === false ? 'false' : t._wm === true ? 'true' : '未发送（默认 true）'} · 响应不回显`,
    pass: true,
    info: true,
  })

  if (typeof t.seqMax === 'number') {
    const max = t.seqMax as number
    out.push({
      name: '组图 · 张数',
      target: `1 ~ ${max}`,
      actual: `${images.length} 张`,
      pass: input.lenient || (images.length >= 1 && images.length <= max),
      info: input.lenient,
    })
  }
  for (const err of echo.errors || []) {
    out.push({ name: '组图 · 失败项', target: 'info', actual: `${err.code ?? '—'}：${err.message ?? '—'}`, pass: true, info: true })
  }

  return out
}
