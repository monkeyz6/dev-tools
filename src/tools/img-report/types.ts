// 图片接口测试的记录模型。
// 单独成文件是为了让 summary.ts / ImgReportView.tsx 复用这些类型而不反向 import
// ImgApiTestTool.tsx（工具文件要 import 这两个模块的值，反向引用会成环）。

export type ImgApiType = 'openai' | 'grok' | 'gemini' | 'seedream' | 'volcanoArk' | 'minimax' | 'seedreamArk'

export const IMG_API_LABEL: Record<ImgApiType, string> = {
  openai: 'OpenAI', grok: 'Grok', gemini: 'Gemini', seedream: 'Seedream', volcanoArk: 'ZeroFA /ark', minimax: 'MiniMax', seedreamArk: 'Seedream 官方',
}

/** 成图落在哪个字段。历史会丢掉 dataUri，所以解析时就把这一档记在图片上。 */
export type ImgCarrier =
  | 'b64_json'
  | 'b64_prefixed'
  | 'inline'
  | 'inline_prefixed'
  | 'http-url'
  | 'data-url'
  | 'other-url'

/** 生成当时读到的 C2PA 结论。历史不留原图，所以只存这份摘要，旧记录没有该字段。 */
export type ImgC2paStatus = 'pending' | 'incomplete' | 'none' | 'valid' | 'invalid' | 'unreadable' | 'unavailable'
export type ImgC2paTrust = 'trusted' | 'untrusted' | 'unchecked' | 'na'
export type ImgC2paSource = 'openai' | 'azure' | 'google' | 'other' | 'unknown'

export interface ImgC2paResult {
  status: ImgC2paStatus
  trust: ImgC2paTrust
  source: ImgC2paSource
  /** 证书主体对应的名称（OpenAI / Microsoft / Google / 组织名）。标题在渲染时由 source + trust 算出，不直接用它。 */
  sourceLabel: string
  /** 签名证书主体组织（O）。c2pa-rs 把它放在 signature_info.issuer，不是签发 CA。 */
  issuer: string | null
  /** 签名证书主体 CN */
  signerName?: string | null
  /** 签发 CA 的 CN */
  issuerCa?: string | null
  certValidTo?: string | null
  /** 时间戳证书 CN 与是否链到信任列表 */
  tsaName?: string | null
  tsaTrusted?: boolean | null
  /** 资产哈希与签名时是否一致 */
  integrity?: 'match' | 'mismatch' | null
  softwareAgent: string | null
  claimGenerator: string | null
  /** 从动作里的 digitalSourceType 归纳，例如「AI 生成」 */
  actionLabel: string | null
  generatedAt: string | null
  /** 失败或未入列表时的状态码，便于对照原因 */
  codes: string[]
  note: string | null
}

export interface ImgSvgRasterLayerSummary {
  w: number
  h: number
  format: string
  /** 按像素量折算的 Nano 3 输出档 token；读不出尺寸为 null */
  tokens: number | null
}

export interface ImgSvgSummary {
  bytes: number
  root: boolean
  textCount: number
  groupCount: number
  selfContained: boolean
  /** 根元素 width/height 或 viewBox 推导出的矢量画布尺寸。 */
  viewportW?: number
  viewportH?: number
  /** SVG 里 base64 内嵌的栅格层。旧记录没有这些字段。 */
  rasterCount?: number
  rasterLayers?: ImgSvgRasterLayerSummary[]
  /** 已读出尺寸的栅格层按档位求和；只要有一层读不出尺寸就为 null */
  rasterTokens?: number | null
}

export interface ImgRecImage {
  dataUri: string | null
  thumb: string | null
  url: string | null
  w: number
  h: number
  format: string
  /** 响应里自带的格式标签（mime_type / URL 后缀），与文件头字节不一致时才记 */
  formatLabel?: string
  carrier?: ImgCarrier
  c2pa?: ImgC2paResult
  /** 请求了 background=transparent 时才采样：64×64 下 alpha<250 的像素占比 */
  alphaRatio?: number
  /** 请求了 frame_count 时，从 GIF 图像块数出来。读不出为 null。旧记录没有。 */
  gifFrames?: number | null
  /** Nano 3 SVG 的结构摘要。历史不存 SVG 原文，只存这份摘要。 */
  svg?: ImgSvgSummary
}

/** nano 模型在 Interactions 与 generateContent 之间的选择。旧记录没有该字段。 */
export type ImgGeminiEndpoint = 'interactions' | 'generateContent'

/** generateContent 响应里只作说明的用量，以及搜索是否留下证据。 */
export interface ImgGenerateContentMeta {
  imageTokens: number | null
  grounded: boolean
  /** 响应确实按 SSE 帧聚合而来。普通 JSON 没有该字段。 */
  streamed?: boolean
  /** 非成图的 thought 图片/步骤证据。 */
  thoughtSteps?: number
  /** 明确返回过的思考图片数；只有它能放宽 IMAGE token 对账。 */
  thoughtImages?: number
  /** modelVersion / model_version。网关删掉该字段时为 null。 */
  model?: string | null
  /** promptTokensDetails 里所有 IMAGE 输入明细求和；没有 IMAGE 输入明细为 null。旧记录没有该字段。 */
  inputImageTokens?: number | null
  /** 是否看到 usageMetadata；用于区分「纯矢量无 IMAGE 明细」与「usage 整个丢失」。旧记录没有。 */
  usageSeen?: boolean
}

/** Interactions 响应里与「是否与官方一致」有关的字段 */
export interface ImgInteractionMeta {
  id: string | null
  status: string | null
  model: string | null
  /** usage.output_tokens_by_modality 里 image 模态的 tokens；缺失为 null */
  imageTokens: number | null
  /** input_tokens_by_modality 里所有 image 输入明细求和；没有 image 输入明细为 null。旧记录没有该字段。 */
  inputImageTokens?: number | null
  /** 是否看到 usage 对象；用于区分「无 IMAGE 明细」与「usage 整个丢失」。旧记录没有。 */
  usageSeen?: boolean
  /** thought 步骤数 + 带 thought 标记的图片块数 */
  thoughtSteps: number
  /** 明确返回过的思考图片数；只有它能放宽 IMAGE token 对账。旧记录没有。 */
  thoughtImages?: number
  searchSteps: number
  /** 多轮编辑：第一轮返回的 interaction id */
  prevId?: string | null
}

/** MiniMax-H3-Image 同步响应里的尺寸回显、输出格式和 usage。旧记录没有。 */
export interface ImgMinimaxUsage {
  inputTokens: number | null
  outputTokens: number | null
  textTokens: number | null
  imageInTokens: number | null
  imageOutTokens: number | null
  /** Context-IR 的 usage.total_tokens。出图响应不写这个字段。 */
  totalTokens?: number | null
}

export interface ImgMinimaxEcho {
  /** 与解析出来的图片对齐。该项没有 size 时为 null。 */
  sizes: (string | null)[]
  outputFormat: string | null
  usage: ImgMinimaxUsage | null
  /** H3-Image-Context-IR 的增强提示词。出图响应不写。空白已去掉。 */
  revisedPrompt?: string | null
  /** 增强自己选的比例。只在响应带了这个字段时有值。 */
  aspectRatio?: string | null
  /** 根上的 request_id。出图响应不写到这里。 */
  requestId?: string | null
}

/** Seedream 官方（/api/v3/images/generations）响应里每张图的回显。顺序与解析出的图片对齐。 */
export interface ImgSeedreamArkEchoItem {
  size: string | null
  outputFormat: string | null
  background: string | null
  zIndex: number | null
  /** bounding_box.absolute；不是 4 个整数的数组时为 null */
  bboxAbsolute: number[] | null
  /** bounding_box.normalized；同上 */
  bboxNormalized: number[] | null
  /** 该项带 text_recognition 字段（5.5 图层拆分） */
  textRecognition: boolean
}

export interface ImgSeedreamArkUsage {
  generatedImages: number | null
  inputImages: number | null
  outputTokens: number | null
  totalTokens: number | null
}

export interface ImgSeedreamArkErrorItem {
  code: string | null
  message: string | null
}

/** Seedream 官方接口的响应回显：JSON 响应与 lite 的 SSE 归一成同一份。旧记录没有。 */
export interface ImgSeedreamArkEcho {
  created: number | null
  model: string | null
  safetyIdentifier: string | null
  /** 与 images 对齐的逐项回显（data[] 里带 error 的项不进这里） */
  items: ImgSeedreamArkEchoItem[]
  /** data[] 里带 error 的项，以及 SSE 的 partial_failed / 顶层 error */
  errors: ImgSeedreamArkErrorItem[]
  usage: ImgSeedreamArkUsage | null
}

/** OpenAI images 响应顶层的参数回显与用量。字段缺失为 null。 */
export interface ImgOpenAiEcho {
  quality: string | null
  size: string | null
  output_format: string | null
  background: string | null
  /** 2.6 的规划档。旧记录没有这个字段。 */
  complexity?: string | null
  usage: { input_tokens: number | null; output_tokens: number | null } | null
}

export interface ImgCheck { name: string; target: string | number; actual: string | number; pass: boolean; info?: boolean }

export interface ImgRecord {
  id: string
  /**
   * 批次标识：一次「全部运行 / 运行选中」是一批，之后的单条补跑归入当前批。
   * 旧记录没有这个字段，历史页按时间 + 渠道 + 模型兜底归组（见 batches.ts）。
   */
  runId?: string
  time: number
  caseName: string
  caseDesc: string
  channelName: string
  apiType: ImgApiType
  model: string
  prompt: string
  targets: Record<string, any>
  useRef: boolean
  refThumbs: (string | null)[]
  price: { usd: number; cny: number; tier: string; note: string; count: number; inputUsd?: number; inputCny?: number; inputCount?: number; outputUsd?: number; outputCny?: number } | null
  status: number
  respHeaders: Record<string, string>
  reqId: string
  sentPreview: string
  ok: boolean
  error: string | null
  rawSnippet: string
  responseBodyComplete?: boolean
  images: ImgRecImage[]
  returnedN: number
  durationMs: number
  /** 这批跑的时候用的并发档；没有就是串行（旧记录都没有） */
  concurrency?: number
  checks: ImgCheck[]
  validationVersion?: number
  /** 用例预期：unsupported = 官方未承诺支持，被 4xx 拒绝也算通过 */
  expect?: 'unsupported'
  interaction?: ImgInteractionMeta
  /** nano 模型这次走的端点。旧记录没有；还原时缺省按 Interactions。 */
  geminiEndpoint?: ImgGeminiEndpoint
  /** candidates 解析读到的用量与搜索证据。Interactions 记录不写。 */
  generateContent?: ImgGenerateContentMeta
  /** OpenAI images 响应的回显与 usage。旧记录没有，回显 / usage 校验整段跳过。 */
  openaiEcho?: ImgOpenAiEcho
  /** MiniMax-H3-Image 的 size / output_format / usage。旧记录没有。 */
  minimaxEcho?: ImgMinimaxEcho
  /** Seedream 官方接口的逐项回显与 usage。旧记录没有，seedreamArk 专项校验整段跳过。 */
  seedreamArkEcho?: ImgSeedreamArkEcho
}

export function imgFmtTime(ts: number) {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
