// MiniMax-H3-Image 的请求、尺寸、回显和按 token 估价。纯函数，不依赖 React。
// 官方文档 platform.minimax.io/docs/guides/image-generation（2026-11-10）。
// 只覆盖标准版。极速版和 image-01 不在这里。
// 流式是文生、编辑各一条：只加 stream=true，不写 response_format。
// H3-Image-Context-IR 只加文生、编辑和空提示词三条，用来看渠道是否支持这个接口。

import type { ImgCheck, ImgMinimaxEcho } from './types'
import { imgClassifyOpenAiImage } from './carrier'

export const IMG_MINIMAX_MODEL = 'MiniMax-H3-Image'
export const IMG_MINIMAX_PRICE_SEED = 'minimax-h3-image-v1'
export const IMG_MINIMAX_GENERATIONS = '/v1/images/generations'
export const IMG_MINIMAX_EDITS = '/v1/images/edits'
export const IMG_MINIMAX_CONTEXT_IR = '/v1/h3_image_context_ir'
/** 官方写服务端最多等 600 秒。Context-IR 和流式用这个值，其余出图仍是 120 秒。 */
export const IMG_MINIMAX_CONTEXT_IR_TIMEOUT_MS = 600_000
export const IMG_MINIMAX_STREAM_TIMEOUT_MS = 600_000

/** 价格表三档，单位是美元/百万 token。标准版官方标价。 */
export const IMG_MINIMAX_RATE_TIERS = [
  { tier: 'text_in', usd: 2.3, note: '官方 · 美元/百万 token · 文本输入' },
  { tier: 'image_in', usd: 1.5, note: '官方 · 美元/百万 token · 图片输入' },
  { tier: 'image_out', usd: 3.8, note: '官方 · 美元/百万 token · 图片输出' },
] as const

/**
 * area × 比例的官方输出像素。1K 只公布了 1024×1024 的目标面积，非 1:1 不发明尺寸。
 * 2K / 4K 取输出尺寸表。没写 area 时官方默认 4K，由调用方决定要不要套默认。
 */
const IMG_MINIMAX_PIXELS: Record<string, Record<string, [number, number]>> = {
  '1K': { '1:1': [1024, 1024] },
  '2K': {
    '1:1': [2048, 2048],
    '4:3': [2368, 1760],
    '3:4': [1760, 2368],
    '16:9': [2720, 1536],
    '9:16': [1536, 2720],
    '3:1': [3552, 1184],
    '1:3': [1184, 3552],
  },
  '4K': {
    '1:1': [4096, 4096],
    '4:3': [4736, 3552],
    '3:4': [3552, 4736],
    '16:9': [5472, 3072],
    '9:16': [3072, 5472],
    '3:1': [7104, 2368],
    '1:3': [2368, 7104],
  },
}

export interface ImgMinimaxCaseDef {
  name: string
  desc: string
  params: Record<string, string | number | boolean>
  needRef?: boolean
  prompt?: string
  synthRefs?: { count: number; mime: 'image/png' | 'image/jpeg' | 'image/webp'; size?: number }
  expect?: 'unsupported'
}

const K1 = { aspect_ratio: '1:1', area: '1K', n: 1 }

export const IMG_MINIMAX_CASES: ImgMinimaxCaseDef[] = [
  { name: '1K · 1:1', desc: 'aspect_ratio=1:1，area=1K。官方目标面积 1024×1024，精确核对，不写 size。', params: { ...K1 } },
  { name: '2K · 16:9', desc: 'aspect_ratio=16:9，area=2K。官方表 2720×1536。', params: { aspect_ratio: '16:9', area: '2K', n: 1 } },
  { name: '4K · 1:1', desc: 'aspect_ratio=1:1，area=4K。官方表 4096×4096。清单价大约 $0.07，不含限时折扣。', params: { aspect_ratio: '1:1', area: '4K', n: 1 } },
  { name: '精确像素 2720×1536', desc: '只写 size=2720x1536，不写 aspect_ratio 和 area。', params: { size: '2720x1536', n: 1 } },
  { name: 'output_format=png · 1K', desc: '1K · 1:1，output_format=png。文件头须是 png；响应回显不一致算未通过。', params: { ...K1, output_format: 'png' } },
  { name: 'output_format=webp · 1K', desc: '1K · 1:1，output_format=webp。文件头须是 webp。', params: { ...K1, output_format: 'webp' } },
  { name: 'response_format=b64_json · 1K', desc: '1K · 1:1，response_format=b64_json。载体须是原始 base64，不接受 data: 前缀。', params: { ...K1, response_format: 'b64_json' } },
  { name: 'n=2 · 1K', desc: '1K · 1:1，n=2。两张都要 1024×1024。', params: { ...K1, n: 2 } },
  {
    name: '参考图编辑 · 1K',
    desc: 'POST /v1/images/edits。一张画布合成图放进 images[0].image_url，1K · 1:1。',
    params: { ...K1 },
    needRef: true,
    synthRefs: { count: 1, mime: 'image/png' },
    prompt: '把这张图改成水彩画风格，保留主体',
  },
  {
    name: '拒绝 · 尺寸与比例同时写',
    desc: 'size=2720x1536 同时写 aspect_ratio=16:9。预期 HTTP 400，error.type=bad_request_error。错误体须与官方 OaiError 一致。',
    params: { size: '2720x1536', aspect_ratio: '16:9', n: 1 },
    expect: 'unsupported',
  },
  {
    name: '拒绝 · 比例超限',
    desc: 'size=4096x1024，宽高比 4:1，超出官方闭区间 1:3 到 3:1。预期 HTTP 400，error.type=bad_request_error。',
    params: { size: '4096x1024', n: 1 },
    expect: 'unsupported',
  },
  {
    name: '拒绝 · 缺少鉴权',
    desc: '不带 Authorization。预期 HTTP 401，error.type=authorized_error。余额不足 402 依赖账户，不能靠请求稳定打出。',
    params: { aspect_ratio: '1:1', area: '1K', n: 1, noAuth: true },
    expect: 'unsupported',
  },
  {
    name: 'Context-IR · 文生',
    desc: 'POST /v1/h3_image_context_ir。只发 model 和左栏提示词，不写 n、size、aspect_ratio、area。不出图。HTTP 2xx 且 revised_prompt 非空算支持。超时 600 秒。',
    params: { contextIr: 't2i' },
  },
  {
    name: 'Context-IR · 编辑',
    desc: '同一路径，带一张画布合成参考图，按编辑增强。同样只看 revised_prompt，不核对尺寸。超时 600 秒。',
    params: { contextIr: 'edit' },
    needRef: true,
    synthRefs: { count: 1, mime: 'image/png' },
    prompt: '把这张图改成水彩画风格，保留主体',
  },
  {
    name: '拒绝 · Context-IR 空提示词',
    desc: '同一路径，prompt 为空字符串，不带图，不用左栏提示词。预期 HTTP 400，error.type=bad_request_error。错误体须与官方 OaiError 一致。',
    params: { contextIr: 'empty' },
    expect: 'unsupported',
  },
  {
    name: '流式 · 文生',
    desc: 'POST /v1/images/generations，只加 stream=true，不写 response_format。SSE 忽略 keepalive。HTTP 2xx 且至少一条成功事件带 http(s) 地址算支持。尺寸、用量、request_id 只记 info。超时 600 秒。',
    params: { aspect_ratio: '1:1', area: '1K', n: 1, stream: true },
  },
  {
    name: '流式 · 编辑',
    desc: 'POST /v1/images/edits，stream=true。一张画布合成参考图，不写死图片地址，也不写 response_format。成功口径与文生流式相同。超时 600 秒。',
    params: { aspect_ratio: '1:1', area: '1K', n: 1, stream: true },
    needRef: true,
    synthRefs: { count: 1, mime: 'image/png' },
    prompt: '把这张图改成水彩画风格，保留主体',
  },
]

/** 官方 OaiErrorDetail.type。状态码能对上时必须全等，不接受网关自造的 type。 */
export const IMG_MINIMAX_ERROR_TYPE_BY_STATUS: Record<number, string> = {
  400: 'bad_request_error',
  401: 'authorized_error',
  402: 'insufficient_balance_error',
  422: 'unprocessable_entity_error',
  429: 'rate_limit_error',
  500: 'server_error',
}

/** 整段 baseUrl 里出现 oinone 或 ainowork（忽略大小写）才走网关的 /minimax 前缀。与视频测试同一条规则。 */
export function imgNeedsMinimaxPrefix(baseUrl: string): boolean {
  return /oinone|ainowork/i.test(baseUrl)
}

function minimaxRootHasPrefix(root: string): boolean {
  return /\/minimax(\/|$)/i.test(root)
}

/**
 * 把图片路径接到渠道根上。
 * 需要前缀且路径里还没有 /minimax 段时，在根末尾插入一次；已有则不再加。
 * 官方 api.minimax.io / api.minimax.cn 不含 oinone、ainowork，不会插入。
 * endpoint 本身不要带 /minimax。
 */
export function imgMinimaxUrl(baseUrl: string, endpoint: string): string {
  const root = baseUrl.trim().replace(/\/+$/, '')
  const ep = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
  const rooted = imgNeedsMinimaxPrefix(root) && !minimaxRootHasPrefix(root) ? `${root}/minimax` : root
  return rooted + ep
}

/** 预览用的路径，不带渠道根。 */
export function imgMinimaxPath(baseUrl: string, endpoint: string): string {
  const full = imgMinimaxUrl(baseUrl, endpoint)
  if (/^https?:\/\//i.test(full)) {
    try {
      const u = new URL(full)
      return u.pathname + u.search
    } catch { /* 落到下面的相对路径 */ }
  }
  return full.startsWith('/') ? full : `/${full}`
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function pixelSize(size: string): { w: number; h: number } | null {
  const m = /^(\d+)x(\d+)$/i.exec(size)
  if (!m) return null
  return { w: Number(m[1]), h: Number(m[2]) }
}

/** 官方闭区间：宽高比 1:3 到 3:1，面积 655360 到 20000000。用整数比较，避免浮点。 */
export function imgMinimaxSizeRejected(w: number, h: number): boolean {
  if (!(w > 0 && h > 0)) return false
  const ratioOk = h <= 3 * w && w <= 3 * h
  const area = w * h
  const areaOk = area >= 655360 && area <= 20000000
  return !ratioOk || !areaOk
}

/** 比例档的官方像素。aspect 为 auto 或空时返回 null（由提示词增强决定）。area 空则按官方默认 4K。 */
export function imgMinimaxAreaPixels(area: string, aspect: string): { w: number; h: number } | null {
  const ratio = aspect.trim()
  if (!ratio || ratio.toLowerCase() === 'auto') return null
  const tier = (area.trim() || '4K').toUpperCase()
  const hit = IMG_MINIMAX_PIXELS[tier]?.[ratio]
  return hit ? { w: hit[0], h: hit[1] } : null
}

export function imgMinimaxRequest(model: string, prompt: string, params: Record<string, unknown>, refCount: number): {
  endpoint: string
  body: Record<string, unknown>
  /** 不随请求发送。H3-Image-Context-IR 不出图，超时单独放宽。 */
  contextIr?: boolean
  /** 不随请求发送。只有「空提示词」这条才把空 prompt 当成预期 400。 */
  contextIrEmpty?: boolean
  /** 不随请求发送。stream=true 时按 SSE 读图，超时 600 秒。 */
  stream?: boolean
  timeoutMs?: number
} {
  const mode = text(params.contextIr)
  if (mode === 't2i' || mode === 'edit' || mode === 'empty') {
    const body: Record<string, unknown> = {
      model,
      prompt: mode === 'empty' ? '' : prompt,
    }
    if (mode === 'edit') {
      const count = refCount > 0 ? refCount : 1
      body.images = Array.from({ length: count }, (_, i) => ({ image_url: `__REF_${i + 1}_URL_OR_DATAURI__` }))
    }
    return {
      endpoint: IMG_MINIMAX_CONTEXT_IR,
      body,
      contextIr: true,
      contextIrEmpty: mode === 'empty',
      timeoutMs: IMG_MINIMAX_CONTEXT_IR_TIMEOUT_MS,
    }
  }
  const n = Number(params.n)
  const body: Record<string, unknown> = {
    model,
    prompt,
    n: Number.isInteger(n) && n > 0 ? n : 1,
  }
  const size = text(params.size)
  if (size) body.size = size
  const aspect = text(params.aspect_ratio)
  if (aspect) body.aspect_ratio = aspect
  const area = text(params.area)
  if (area) body.area = area
  const output = text(params.output_format)
  if (output) body.output_format = output
  const response = text(params.response_format)
  if (response) body.response_format = response
  const edit = refCount > 0
  if (edit) {
    body.images = Array.from({ length: refCount }, (_, i) => ({ image_url: `__REF_${i + 1}_URL_OR_DATAURI__` }))
  }
  const stream = params.stream === true
  if (stream) body.stream = true
  return {
    endpoint: edit ? IMG_MINIMAX_EDITS : IMG_MINIMAX_GENERATIONS,
    body,
    ...(stream ? { stream: true, timeoutMs: IMG_MINIMAX_STREAM_TIMEOUT_MS } : {}),
  }
}

function fieldSet(body: Record<string, unknown>, key: string): boolean {
  const value = body[key]
  return value != null && String(value).trim() !== ''
}

/** 从将要发送的 body 得出校验目标。尺寸和比例（或 area）同时出现时记严格拒绝。 */
export function imgMinimaxTargets(body: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const src = body || {}
  const t: Record<string, unknown> = {}
  if (src.stream === true) t.stream = true
  if (!text(src.output_format)) t.formatInfo = true
  const size = text(src.size)
  const pixels = pixelSize(size)
  const aspectSet = fieldSet(src, 'aspect_ratio')
  const areaSet = fieldSet(src, 'area')
  if (pixels && (aspectSet || areaSet || imgMinimaxSizeRejected(pixels.w, pixels.h))) {
    t.strictReject = true
    t.expectedHttp = 400
    t.rejectCheck = '参数'
    return t
  }
  if (pixels) {
    t.wReq = pixels.w
    t.hReq = pixels.h
    return t
  }
  if (!size || size.toLowerCase() === 'auto') {
    const fromArea = imgMinimaxAreaPixels(text(src.area), text(src.aspect_ratio))
    if (fromArea) {
      t.wReq = fromArea.w
      t.hReq = fromArea.h
    }
  }
  return t
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function imgParseMinimaxEcho(json: unknown): ImgMinimaxEcho {
  const root = json && typeof json === 'object' ? json as Record<string, unknown> : {}
  const data = Array.isArray(root.data) ? root.data : []
  const sizes: (string | null)[] = []
  for (const item of data) {
    if (!item || typeof item !== 'object') continue
    const row = item as { url?: unknown; b64_json?: unknown; size?: unknown }
    if (!imgClassifyOpenAiImage(row)) continue
    const size = text(row.size)
    sizes.push(size || null)
  }
  const usage = root.usage && typeof root.usage === 'object' ? root.usage as Record<string, unknown> : null
  const inputDetails = usage?.input_tokens_details && typeof usage.input_tokens_details === 'object'
    ? usage.input_tokens_details as Record<string, unknown> : null
  const outputDetails = usage?.output_tokens_details && typeof usage.output_tokens_details === 'object'
    ? usage.output_tokens_details as Record<string, unknown> : null
  return {
    sizes,
    outputFormat: text(root.output_format) || null,
    usage: usage ? {
      inputTokens: num(usage.input_tokens),
      outputTokens: num(usage.output_tokens),
      textTokens: num(inputDetails?.text_tokens),
      imageInTokens: num(inputDetails?.image_tokens),
      imageOutTokens: num(outputDetails?.image_tokens),
    } : null,
  }
}

/** Context-IR 成功体。revised_prompt 去掉首尾空白，空串当成没有。 */
export function imgParseMinimaxContextIr(json: unknown): ImgMinimaxEcho {
  const root = asRecord(json) || {}
  const usage = asRecord(root.usage)
  const revised = typeof root.revised_prompt === 'string' ? root.revised_prompt.trim() : ''
  const aspect = typeof root.aspect_ratio === 'string' ? root.aspect_ratio.trim() : ''
  const requestId = typeof root.request_id === 'string' ? root.request_id.trim() : ''
  return {
    sizes: [],
    outputFormat: null,
    revisedPrompt: revised || null,
    aspectRatio: aspect || null,
    requestId: requestId || null,
    usage: usage ? {
      inputTokens: num(usage.input_tokens),
      outputTokens: num(usage.output_tokens),
      textTokens: null,
      imageInTokens: null,
      imageOutTokens: null,
      totalTokens: num(usage.total_tokens),
    } : null,
  }
}

/**
 * 文生和编辑即使发出空 prompt，也不当成预期拒绝。
 * 只有空提示词那条，并且请求体里的 prompt 仍是空白，才记 HTTP 400。
 */
export function imgMinimaxContextIrTargets(body: Record<string, unknown> | null | undefined, emptyCase: boolean): Record<string, unknown> {
  const t: Record<string, unknown> = { contextIr: true }
  const prompt = (body || {}).prompt
  if (emptyCase && typeof prompt === 'string' && prompt.trim() === '') {
    t.strictReject = true
    t.expectedHttp = 400
    t.rejectCheck = '参数'
  }
  return t
}

/** 文生/编辑不继承出图接口的尺寸拒绝。空提示词用例自己的 400 保留。 */
export function imgMinimaxApplyContextIrTargets(t: Record<string, unknown>, body: Record<string, unknown> | null | undefined, emptyCase: boolean): void {
  const ir = imgMinimaxContextIrTargets(body, emptyCase)
  if (!ir.strictReject) {
    delete t.strictReject
    delete t.expectedHttp
    delete t.rejectCheck
  }
  Object.assign(t, ir)
  delete t.formatInfo
  delete t.wReq
  delete t.hReq
}

/** 只把「请求成功」计入通过率。比例、用量、request_id 缺失只记 info。 */
export function imgMinimaxContextIrChecks(input: {
  status: number
  ok: boolean
  echo: ImgMinimaxEcho | null | undefined
}): ImgCheck[] {
  const prompt = input.echo?.revisedPrompt || ''
  const httpOk = input.ok && input.status >= 200 && input.status < 300
  const checks: ImgCheck[] = [{
    name: '请求成功',
    target: 'HTTP 2xx 且 revised_prompt 非空',
    actual: httpOk
      ? (prompt ? `HTTP ${input.status}，revised_prompt ${prompt.length} 字符` : `HTTP ${input.status}，revised_prompt 为空`)
      : `HTTP ${input.status}`,
    pass: httpOk && prompt.length > 0,
  }]
  const aspect = input.echo?.aspectRatio || ''
  checks.push({
    name: '参数回显 · aspect_ratio',
    target: '响应里的比例',
    actual: aspect || '响应没有 aspect_ratio',
    pass: true,
    info: true,
  })
  const usage = input.echo?.usage
  const hasUsage = !!usage && (usage.inputTokens != null || usage.totalTokens != null)
  checks.push({
    name: '参数回显 · usage',
    target: 'usage.input_tokens',
    actual: hasUsage ? `in ${usage?.inputTokens ?? '—'} / total ${usage?.totalTokens ?? '—'}` : '响应没有 usage',
    pass: true,
    info: true,
  })
  const requestId = input.echo?.requestId || ''
  checks.push({
    name: '参数回显 · request_id',
    target: '根上 request_id',
    actual: requestId || '响应没有 request_id',
    pass: true,
    info: true,
  })
  return checks
}

export interface ImgMinimaxSseImage {
  url: string
  size: string | null
  outputFormat: string | null
}

function minimaxUsageFrom(usage: Record<string, unknown> | null): ImgMinimaxEcho['usage'] {
  if (!usage) return null
  const inputDetails = asRecord(usage.input_tokens_details)
  const outputDetails = asRecord(usage.output_tokens_details)
  return {
    inputTokens: num(usage.input_tokens),
    outputTokens: num(usage.output_tokens),
    textTokens: num(inputDetails?.text_tokens),
    imageInTokens: num(inputDetails?.image_tokens),
    imageOutTokens: num(outputDetails?.image_tokens),
    totalTokens: num(usage.total_tokens),
  }
}

/** 读 SSE。以冒号开头的 keepalive 丢掉。文生和编辑的成功事件都认 partial_succeeded。 */
export function imgParseMinimaxSse(raw: string): { images: ImgMinimaxSseImage[]; echo: ImgMinimaxEcho } {
  const images: ImgMinimaxSseImage[] = []
  let requestId: string | null = null
  let usage: ImgMinimaxEcho['usage'] = null
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) continue
    const payload = trimmed.slice(5).trim()
    if (!payload || payload === '[DONE]') continue
    let json: unknown
    try { json = JSON.parse(payload) } catch { continue }
    const root = asRecord(json)
    if (!root) continue
    if (typeof root.request_id === 'string' && root.request_id.trim()) requestId = root.request_id.trim()
    const parsedUsage = minimaxUsageFrom(asRecord(root.usage))
    if (parsedUsage) usage = parsedUsage
    const type = typeof root.type === 'string' ? root.type : ''
    if (!type.endsWith('partial_succeeded')) continue
    const url = typeof root.url === 'string' ? root.url.trim() : ''
    if (!/^https?:\/\//i.test(url)) continue
    images.push({
      url,
      size: typeof root.size === 'string' && root.size.trim() ? root.size.trim() : null,
      outputFormat: typeof root.output_format === 'string' && root.output_format.trim() ? root.output_format.trim() : null,
    })
  }
  return {
    images,
    echo: {
      sizes: images.map(item => item.size),
      outputFormat: images.find(item => item.outputFormat)?.outputFormat || null,
      usage,
      requestId,
    },
  }
}

/** 流式只把「有没有 http(s) 图」计入通过率。尺寸、用量、request_id 缺失只记 info。 */
export function imgMinimaxStreamChecks(input: {
  status: number
  ok: boolean
  images: { url?: string | null }[]
  echo: ImgMinimaxEcho | null | undefined
}): ImgCheck[] {
  const count = input.images.filter(item => /^https?:\/\//i.test(item.url || '')).length
  const httpOk = input.ok && input.status >= 200 && input.status < 300
  const checks: ImgCheck[] = [{
    name: '请求成功',
    target: 'HTTP 2xx 且至少一张 http(s) 图',
    actual: httpOk
      ? (count ? `HTTP ${input.status}，${count} 张` : `HTTP ${input.status}，没有图片地址`)
      : `HTTP ${input.status}`,
    pass: httpOk && count > 0,
  }]
  const sizes = (input.echo?.sizes || []).filter((item): item is string => !!item)
  checks.push({
    name: '参数回显 · size',
    target: '事件里的尺寸',
    actual: sizes.length ? sizes.join('，') : '响应没有 size',
    pass: true,
    info: true,
  })
  const usage = input.echo?.usage
  const hasUsage = !!usage && (usage.inputTokens != null || usage.outputTokens != null || usage.totalTokens != null)
  checks.push({
    name: '参数回显 · usage',
    target: 'usage',
    actual: hasUsage ? `in ${usage?.inputTokens ?? '—'} / out ${usage?.outputTokens ?? '—'} / total ${usage?.totalTokens ?? '—'}` : '响应没有 usage',
    pass: true,
    info: true,
  })
  const requestId = input.echo?.requestId || ''
  checks.push({
    name: '参数回显 · request_id',
    target: '根上 request_id',
    actual: requestId || '响应没有 request_id',
    pass: true,
    info: true,
  })
  return checks
}

function normSize(value: string): string {
  return value.trim().toLowerCase().replace(/×/g, 'x').replace(/\s/g, '')
}

function normFormat(value: string): string {
  const token = value.trim().toLowerCase()
  return token === 'jpg' ? 'jpeg' : token
}

export function imgMinimaxHasSplit(echo: ImgMinimaxEcho | null | undefined): boolean {
  const u = echo?.usage
  return !!u && u.textTokens != null && u.imageInTokens != null && u.imageOutTokens != null
}

export function imgMinimaxChecks(input: {
  targets: Record<string, unknown>
  echo: ImgMinimaxEcho | null | undefined
  images: { w: number; h: number }[]
}): ImgCheck[] {
  const { targets: t, echo, images } = input
  const out: ImgCheck[] = []
  const sizes = echo?.sizes ?? []
  const anySize = sizes.some(size => !!size)
  if (!anySize) {
    out.push({ name: '参数回显 · size', target: 'data[].size', actual: '响应没有 size', pass: true, info: true })
  } else {
    const list = images.length ? images : [{ w: 0, h: 0 }]
    list.forEach((im, i) => {
      const tag = list.length > 1 ? `图${i + 1} ` : ''
      const got = sizes[i] || ''
      const expect = im.w > 0 && im.h > 0 ? `${im.w}x${im.h}` : ''
      if (!got) {
        out.push({ name: tag + '参数回显 · size', target: expect || 'data[].size', actual: '响应没有 size', pass: true, info: true })
        return
      }
      out.push(expect
        ? { name: tag + '参数回显 · size', target: expect, actual: got, pass: normSize(got) === normSize(expect) }
        : { name: tag + '参数回显 · size', target: '读到的宽高', actual: `${got}（图片尺寸未读到）`, pass: false })
    })
  }
  const requested = text(t._of)
  const echoed = echo?.outputFormat || ''
  out.push(requested && echoed
    ? { name: '参数回显 · output_format', target: requested, actual: echoed, pass: normFormat(echoed) === normFormat(requested) }
    : { name: '参数回显 · output_format', target: requested || '—', actual: echoed || '响应没有 output_format', pass: true, info: true })
  const u = echo?.usage
  const usageOk = !!u && u.inputTokens != null && u.outputTokens != null
  out.push({
    name: '用量字段',
    target: 'usage.input_tokens / output_tokens',
    actual: u ? `in ${u.inputTokens ?? '缺失'} / out ${u.outputTokens ?? '缺失'}` : '无 usage',
    pass: usageOk,
  })
  if (usageOk && !imgMinimaxHasSplit(echo)) {
    out.push({ name: '参数回显 · 估价', target: 'usage 拆分', actual: '用量未拆分，未估价', pass: true, info: true })
  }
  if (t.minimaxNoRate) {
    out.push({ name: '参数回显 · 估价', target: '价格表单价', actual: '价格表没有 MiniMax 单价，未估价', pass: true, info: true })
  }
  return out
}

export interface ImgMinimaxRates { text: number; imageIn: number; imageOut: number }

export function imgMinimaxRates(prices: { model: string; tier: string; usd: number }[]): ImgMinimaxRates | null {
  const rows = prices.filter(row => row.model === IMG_MINIMAX_MODEL)
  const pick = (tier: string) => rows.find(row => row.tier === tier)
  const text = pick('text_in')
  const imageIn = pick('image_in')
  const imageOut = pick('image_out')
  if (!text || !imageIn || !imageOut) return null
  const rates = { text: +text.usd, imageIn: +imageIn.usd, imageOut: +imageOut.usd }
  if (![rates.text, rates.imageIn, rates.imageOut].every(n => Number.isFinite(n))) return null
  return rates
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

/**
 * 官方同步错误体 OaiError。
 * 顶层 type 必须是 error；error.http_code 必须是字符串且等于 HTTP 状态码；
 * 状态码落在官方表里时 error.type 必须全等。
 */
export function imgMinimaxErrorChecks(raw: string, status: number): ImgCheck[] {
  let json: unknown = null
  try { json = JSON.parse(raw) } catch { /* 不是 JSON */ }
  const root = asRecord(json)
  const err = asRecord(root?.error)
  const topType = root && typeof root.type === 'string' ? root.type : ''
  const structureOk = topType === 'error' && !!err
  const checks: ImgCheck[] = [{
    name: '错误结构',
    target: 'type=error 且 error 为对象',
    actual: !root ? '不是 JSON' : topType !== 'error' ? `type=${topType || '缺失'}` : err ? 'object' : 'error 不是对象',
    pass: structureOk,
  }]
  const expectedType = IMG_MINIMAX_ERROR_TYPE_BY_STATUS[status] || ''
  const gotType = err && typeof err.type === 'string' ? err.type : ''
  checks.push({
    name: '错误.type',
    target: expectedType || '非空 string',
    actual: gotType || (err && 'type' in err ? String(err.type) : '无'),
    pass: expectedType ? gotType === expectedType : gotType.length > 0,
  })
  const message = err && typeof err.message === 'string' ? err.message : ''
  checks.push({
    name: '错误.message',
    target: '非空 string',
    actual: message || '无',
    pass: message.length > 0,
  })
  const httpCode = err ? err.http_code : undefined
  const httpOk = typeof httpCode === 'string' && httpCode === String(status)
  checks.push({
    name: '错误.http_code',
    target: `字符串 ${status}`,
    actual: httpCode == null ? '无' : `${typeof httpCode} ${String(httpCode)}`,
    pass: httpOk,
  })
  const requestId = root && typeof root.request_id === 'string' ? root.request_id.trim() : ''
  checks.push({
    name: '错误.request_id',
    target: '非空 string',
    actual: requestId || '无',
    pass: requestId.length > 0,
  })
  return checks
}

/** 只认用例写下的那一个状态码。尺寸类是 400，缺鉴权是 401。出图都不算拒绝。 */
export function imgMinimaxRejectMatched(status: number, ok: boolean, targets: Record<string, unknown> | null | undefined): boolean {
  if (ok || !targets?.strictReject) return false
  return typeof targets.expectedHttp === 'number' && status === targets.expectedHttp
}

export function imgMinimaxRejectChecks(input: {
  status: number
  ok: boolean
  raw: string
  targets: Record<string, unknown>
}): ImgCheck[] {
  const auth = input.targets.expectedHttp === 401
  const matched = imgMinimaxRejectMatched(input.status, input.ok, input.targets)
  const checks: ImgCheck[] = [{
    name: text(input.targets.rejectCheck) || '参数',
    target: auth ? 'HTTP 401 拒绝' : 'HTTP 400 拒绝',
    actual: input.ok
      ? `HTTP ${input.status} 已出图（渠道接受了官方会拒绝的请求）`
      : matched ? `HTTP ${input.status} 已拒绝` : `HTTP ${input.status}`,
    pass: matched,
  }]
  if (!input.ok && input.status >= 400) checks.push(...imgMinimaxErrorChecks(input.raw, input.status))
  return checks
}

export function imgMinimaxIsListedModel(model: string): boolean {
  return model.trim().toLowerCase() === IMG_MINIMAX_MODEL.toLowerCase()
}

/** 用拆分后的 token 和价格表单价估价。拆分或单价缺失时返回 null。 */
export function imgMinimaxQuote(
  echo: ImgMinimaxEcho | null | undefined,
  rates: ImgMinimaxRates | null,
  model: string,
): { usd: number; note: string } | null {
  const u = echo?.usage
  if (!rates || !u || u.textTokens == null || u.imageInTokens == null || u.imageOutTokens == null) return null
  const usd = Math.round((u.textTokens * rates.text + u.imageInTokens * rates.imageIn + u.imageOutTokens * rates.imageOut) / 1e6 * 1e6) / 1e6
  const note = [
    imgMinimaxIsListedModel(model) ? '按响应 usage 计' : '未单独定价，按 MiniMax-H3-Image 单价估算',
    `文本 ${u.textTokens} × $${rates.text}/百万`,
    `输入图 ${u.imageInTokens} × $${rates.imageIn}/百万`,
    `输出图 ${u.imageOutTokens} × $${rates.imageOut}/百万`,
  ].join(' · ')
  return { usd, note }
}
