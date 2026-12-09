// Gemini Nano Banana 3 的目标推导、SVG 结构摘要、错误体与专项校验。
// 纯函数，不依赖 React / DOM；浏览器侧的 alpha 采样已经写在 ImgRecImage 上。

import type { ImgCheck, ImgRecord, ImgSvgSummary } from './types'
import { imgCarrierCheck } from './carrier'

export const IMG_NANO_BANANA_3 = 'gemini-nano-banana-3'
export const IMG_NANO3_API_REVISION = '2026-05-20'
/** 官方图片输出 token：1K=1120、2K=1680、4K=3780、8K=11340。 */
export const IMG_NANO3_TIER_TOKENS: Record<string, number> = { '1K': 1120, '2K': 1680, '4K': 3780, '8K': 11340 }

export type ImgNano3Feature =
  | 'default' | 'opaque' | 'transparent' | 'objectCutout' | 'instanceSeg' | 'maskEdit'
  | 'refs14' | 'imageSearch' | 'multiTurn' | 'stream' | 'layers' | 'upscale'
  | 'svgT2i' | 'svgI2i' | 'thinkingHigh' | 'reject'

export function imgIsNanoBanana3Model(model: string | null | undefined): boolean {
  return String(model || '').trim().toLowerCase().replace(/^.*\//, '') === IMG_NANO_BANANA_3
}

function tierBase(value: unknown): number | null {
  const s = String(value || '').trim().toUpperCase()
  return ({ '1K': 1024, '2K': 2048, '4K': 4096, '8K': 8192 } as Record<string, number>)[s] || null
}

function tierLabelFromBase(base: number): string {
  return base === 1024 ? '1K' : base === 2048 ? '2K' : base === 4096 ? '4K' : base === 8192 ? '8K' : `${base}`
}

/** 从用例参数推导 Nano 3 校验目标。strictReject 用例只保留拒绝目标，避免正向项误报。 */
export function imgNano3Targets(params: Record<string, any>, endpoint: 'interactions' | 'generateContent'): Record<string, any> {
  const t: Record<string, any> = {
    nano3: true,
    nano3Endpoint: endpoint,
    nano3Feature: params.nano3Feature || 'default',
  }
  if (params.strictReject) {
    t.strictReject = true
    t.rejectCheck = params.rejectCheck || '参数组合'
    t.expectedHttp = 400
    return t
  }
  const base = tierBase(params.imageSize)
  if (base && params.nano3Feature !== 'upscale') {
    t.resolutionTierBaseReq = base
    t.resolutionTierLabelReq = tierLabelFromBase(base)
  }
  if (params.aspectRatio) t.ratioReq = params.aspectRatio
  if (params.outputMime) t.formatReq = String(params.outputMime).split('/')[1]
  if (params.nano3Feature === 'transparent' || params.nano3Feature === 'objectCutout') {
    t.alphaReq = true
    t.formatReq = 'png'
  }
  if (params.nano3Feature === 'opaque') t.formatReq = 'jpeg'
  if (params.nano3Feature === 'instanceSeg') {
    t.exactW = 512
    t.exactH = 512
  }
  if (params.nano3Feature === 'maskEdit') t.maskReq = true
  if (params.nano3Feature === 'upscale') {
    // 官方规则：512×512 请求 4K 实际输出 2048×2048，并按 2K 输出档计费。
    t.exactW = 2048
    t.exactH = 2048
    t.upscaleTier = '2K'
    t.formatReq = 'png'
  }
  if (params.nano3Feature === 'layers') {
    t.formatReq = 'png'
    t.layerReq = true
  }
  if (params.nano3Feature === 'svgT2i' || params.nano3Feature === 'svgI2i') t.svgReq = true
  if (params.nano3Feature === 'refs14') t.refsReq = 14
  if (params.nano3Feature === 'imageSearch') t.searchReq = true
  if (params.nano3Feature === 'multiTurn') t.multiTurn = true
  if (params.nano3Feature === 'stream') t.stream = true
  return t
}

function decodeDataUriText(dataUri: string): string | null {
  const comma = dataUri.indexOf(',')
  if (comma < 0) return null
  try { return atob(dataUri.slice(comma + 1).replace(/\s/g, '')) } catch { return null }
}

/** SVG 摘要在历史落库前提取；不保存 SVG 原文。 */
export function imgAnalyzeSvgDataUri(dataUri: string | null | undefined): ImgSvgSummary | null {
  if (!dataUri) return null
  const text = decodeDataUriText(dataUri)
  if (!text) return null
  const trimmed = text.trim()
  return {
    bytes: text.length,
    root: /^<svg[\s>]/i.test(trimmed.replace(/^<\?xml[^>]*\?>/i, '').trim()),
    textCount: (trimmed.match(/<text[\s>]/gi) || []).length,
    groupCount: (trimmed.match(/<g[\s>]/gi) || []).length,
    selfContained: !/<(image|script|foreignObject)\b[^>]*(href|xlink:href)\s*=\s*["']https?:/i.test(trimmed),
  }
}

/** Nano 3 严格拒绝：不仅要是 400，错误体还要像 Gemini 的 INVALID_ARGUMENT。 */
export function imgNano3RejectChecks(status: number, raw: string, rejectCheck = '参数组合'): ImgCheck[] {
  let err: any = null
  try { err = JSON.parse(raw || '{}')?.error } catch { /* ignore */ }
  const code = typeof err?.code === 'number' ? err.code : null
  const st = typeof err?.status === 'string' ? err.status : null
  const message = typeof err?.message === 'string' && err.message.trim() ? err.message.trim() : null
  return [
    { name: rejectCheck, target: 'HTTP 400 拒绝', actual: `HTTP ${status || 0}`, pass: status === 400 },
    { name: '错误体 code', target: 'error.code=400', actual: code == null ? '缺失' : String(code), pass: code === 400 },
    { name: '错误体 status', target: 'INVALID_ARGUMENT', actual: st || '缺失', pass: !!st && st.includes('INVALID_ARGUMENT') },
    { name: '错误体 message', target: '非空', actual: message || '缺失', pass: !!message },
  ]
}

function tierCheck(base: number, w: number, h: number) {
  const eq = w > 0 && h > 0 ? Math.sqrt(w * h) : 0
  return { eq, pass: eq >= base * 0.88 }
}

function ratioCheck(req: string, w: number, h: number) {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(req)
  if (!m || !w || !h) return { pass: false, actual: '未能读取图片尺寸' }
  const target = parseFloat(m[1]) / parseFloat(m[2])
  const actual = w / h
  const dev = Math.abs(actual - target) / target
  return { pass: dev <= 0.05, actual: `${actual.toFixed(3)} (偏差${(dev * 100).toFixed(1)}%)` }
}

function fmt(format: string): string {
  const s = String(format || '').toLowerCase().replace(/^image\//, '').replace(/\+xml$/, '')
  return s === 'jpg' ? 'jpeg' : s
}

function alphaPct(v: number | undefined): string {
  return typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : '未采样'
}

function sentBody(rec: ImgRecord): any | null {
  try {
    const parsed = JSON.parse(rec.sentPreview || '')
    return parsed && typeof parsed === 'object' && parsed.第二轮 ? parsed.第二轮 : parsed
  } catch { return null }
}

function maskRequestEvidence(rec: ImgRecord): { pass: boolean; actual: string } {
  const body = sentBody(rec)
  if (!body) return { pass: false, actual: '无法解析已发送请求体' }
  let base = 0
  let mask = 0
  let maskPng = false
  if (rec.targets?.nano3Endpoint === 'generateContent') {
    const parts = body?.contents?.[0]?.parts
    if (!Array.isArray(parts)) return { pass: false, actual: 'contents.parts 缺失' }
    for (const p of parts) {
      const role = p?.imageMetadata?.referenceType
      if (role === 'BASE_IMAGE') base++
      if (role === 'MASK') {
        mask++
        maskPng = p?.inline_data?.mime_type === 'image/png' || p?.inlineData?.mimeType === 'image/png'
      }
    }
  } else {
    const input = body?.input
    if (!Array.isArray(input)) return { pass: false, actual: 'input 不是 content array' }
    for (const item of input) {
      const role = item?.annotations?.[0]?.reference_type
      if (role === 'base_image') base++
      if (role === 'mask') {
        mask++
        maskPng = item?.mime_type === 'image/png'
      }
    }
  }
  return {
    pass: base === 1 && mask === 1 && maskPng,
    actual: `BASE_IMAGE ${base} · MASK ${mask} · mask ${maskPng ? 'PNG' : '非 PNG'}`,
  }
}

function imageOnlyEvidence(rec: ImgRecord): { pass: boolean; actual: string } {
  const body = sentBody(rec)
  if (!body) return { pass: false, actual: '无法解析已发送请求体' }
  if (rec.targets?.nano3Endpoint === 'generateContent') {
    const parts = body?.contents?.[0]?.parts
    if (!Array.isArray(parts)) return { pass: false, actual: 'contents.parts 缺失' }
    const images = parts.filter((p: any) => p?.inline_data || p?.inlineData).length
    const text = parts.filter((p: any) => typeof p?.text === 'string' && p.text.trim()).length
    return { pass: images > 0 && text === 0, actual: `${images} 张图片 · ${text} 段文本` }
  }
  const input = body?.input
  if (!Array.isArray(input)) return { pass: false, actual: 'input 不是 content array' }
  const images = input.filter((x: any) => x?.type === 'image').length
  const text = input.filter((x: any) => x?.type === 'text' && String(x?.text || '').trim()).length
  return { pass: images > 0 && text === 0, actual: `${images} 张图片 · ${text} 段文本` }
}

/** Nano 3 正向专项校验。通用协议的逐图规则会误伤 SVG+PNG / 多图层，所以在这里统一判定。 */
export function imgNano3Checks(rec: ImgRecord): ImgCheck[] {
  const t = rec.targets || {}
  const feature = String(t.nano3Feature || 'default')
  const c: ImgCheck[] = [{ name: rec.useRef ? '请求成功（参考图透传）' : '请求成功', target: 'HTTP 2xx', actual: 'HTTP ' + (rec.status || 0), pass: !!rec.ok }]
  if (!rec.ok) return c

  const expectedCount = feature === 'layers' ? null : feature === 'svgT2i' || feature === 'svgI2i' ? 2 : 1
  if (feature === 'layers') {
    c.push({ name: '图层拆分张数', target: '3～6 张', actual: String(rec.returnedN), pass: rec.returnedN >= 3 && rec.returnedN <= 6 })
  } else {
    c.push({ name: '返回张数 (n)', target: expectedCount, actual: rec.returnedN, pass: rec.returnedN === expectedCount })
  }

  const carrier = imgCarrierCheck({ apiType: rec.apiType, model: rec.model, images: rec.images })
  if (carrier) c.push(carrier)

  if (t.nano3Endpoint === 'interactions') {
    const meta = rec.interaction
    c.push({
      name: '响应结构',
      target: 'id 非空 · status=completed',
      actual: meta ? `id ${meta.id ? '有' : '无'} · status=${meta.status ?? '缺失'}` : '响应不是 Interactions 结构',
      pass: !!meta?.id && meta.status === 'completed',
    })
    c.push({
      name: '模型回显',
      target: rec.model,
      actual: meta?.model || '响应没有 model',
      pass: !!meta?.model && meta.model.trim().toLowerCase().replace(/^.*\//, '') === rec.model.trim().toLowerCase().replace(/^.*\//, ''),
    })
  }

  // 尺寸 / 比例 / 格式。SVG 源文件不参与栅格尺寸核对，PNG preview 与图层参与。
  const raster = rec.images.filter(im => fmt(im.format) !== 'svg')
  raster.forEach((im, i) => {
    const tag = rec.images.length > 1 ? `图${rec.images.indexOf(im) + 1} ` : ''
    if (t.exactW && t.exactH) {
      c.push({ name: tag + '精确尺寸', target: `${t.exactW}×${t.exactH}`, actual: `${im.w}×${im.h}`, pass: im.w === t.exactW && im.h === t.exactH })
    } else if (t.resolutionTierBaseReq) {
      const r = tierCheck(t.resolutionTierBaseReq, im.w, im.h)
      c.push({ name: tag + '分辨率档位', target: `${t.resolutionTierLabelReq} 档`, actual: im.w > 0 && im.h > 0 ? `${im.w}×${im.h}（等效 ${Math.round(r.eq)}px）` : '未能读取图片尺寸', pass: r.pass })
    }
    if (t.ratioReq) {
      const r = ratioCheck(String(t.ratioReq), im.w, im.h)
      c.push({ name: tag + '宽高比', target: t.ratioReq, actual: r.actual, pass: r.pass })
    }
  })
  if (t.formatReq && feature !== 'layers') {
    rec.images.forEach((im, i) => {
      if (fmt(im.format) === 'svg') return
      const tag = rec.images.length > 1 ? `图${i + 1} ` : ''
      c.push({ name: tag + '输出格式', target: t.formatReq, actual: im.format, pass: fmt(im.format) === fmt(String(t.formatReq)) })
    })
  }

  if (t.alphaReq) {
    rec.images.forEach((im, i) => {
      const tag = rec.images.length > 1 ? `图${i + 1} ` : ''
      c.push({ name: tag + '透明像素', target: 'alpha ≥ 1%', actual: alphaPct(im.alphaRatio), pass: typeof im.alphaRatio === 'number' && im.alphaRatio >= 0.01 })
    })
  }

  if (t.layerReq) {
    const sizes = new Set(rec.images.map(im => `${im.w}x${im.h}`))
    c.push({ name: '图层拆分格式', target: '全部 PNG', actual: rec.images.map(im => im.format).join(' / '), pass: rec.images.length > 0 && rec.images.every(im => fmt(im.format) === 'png') })
    c.push({ name: '图层拆分画布', target: '全部同尺寸', actual: [...sizes].join(' / '), pass: rec.images.length > 0 && sizes.size === 1 && rec.images.every(im => im.w > 0 && im.h > 0) })
    const first = rec.images[0]
    c.push({ name: 'Layer 0 背景', target: 'alpha ≤ 1%', actual: alphaPct(first?.alphaRatio), pass: typeof first?.alphaRatio === 'number' && first.alphaRatio <= 0.01 })
    const foreground = rec.images.slice(1)
    c.push({ name: '前景层透明', target: '每层 alpha ≥ 1%', actual: foreground.map((im, i) => `L${i + 1} ${alphaPct(im.alphaRatio)}`).join('；'), pass: foreground.length > 0 && foreground.every(im => typeof im.alphaRatio === 'number' && im.alphaRatio >= 0.01) })
  }

  if (t.svgReq) {
    const svg = rec.images.find(im => fmt(im.format) === 'svg')
    const png = rec.images.find(im => fmt(im.format) === 'png')
    c.push({ name: 'SVG 输出配对', target: '1 份 SVG + 1 份 PNG preview', actual: `SVG ${svg ? '有' : '无'} · PNG ${png ? '有' : '无'}`, pass: !!svg && !!png && rec.images.length === 2 })
    c.push({
      name: 'SVG 结构',
      target: '<svg> + <text> + <g>',
      actual: svg?.svg ? `root ${svg.svg.root ? '有' : '无'} · text ${svg.svg.textCount} · g ${svg.svg.groupCount}` : '未提取',
      pass: !!svg?.svg?.root && svg.svg.textCount > 0 && svg.svg.groupCount > 0,
    })
    c.push({ name: 'SVG 自包含', target: '不引用外部 http(s) 资源', actual: svg?.svg ? (svg.svg.selfContained ? '自包含' : '有外部引用') : '未提取', pass: !!svg?.svg?.selfContained })
  }

  if (t.maskReq) {
    const req = maskRequestEvidence(rec)
    c.push({ name: 'base/mask 标注', target: '1×BASE_IMAGE + 1×PNG MASK', actual: req.actual, pass: req.pass })
    const same = t.maskInputSameSize === true
    c.push({ name: 'base/mask 尺寸', target: '两张输入同尺寸', actual: String(t.maskInputSizeText || '未采样'), pass: same })
  }
  if (feature === 'objectCutout') {
    const im = rec.images[0]
    c.push({ name: '抠图输出', target: '1 张透明 PNG', actual: `${rec.returnedN} 张 · ${im?.format || '无'} · alpha ${alphaPct(im?.alphaRatio)}`, pass: rec.returnedN === 1 && fmt(im?.format || '') === 'png' && typeof im?.alphaRatio === 'number' && im.alphaRatio >= 0.01 })
  }
  if (feature === 'instanceSeg') {
    const im = rec.images[0]
    c.push({ name: '分割输出', target: '1 张 512×512 同画布图', actual: im ? `${rec.returnedN} 张 · ${im.w}×${im.h}` : `${rec.returnedN} 张`, pass: rec.returnedN === 1 && im?.w === 512 && im?.h === 512 })
  }
  if (feature === 'upscale') {
    const input = imageOnlyEvidence(rec)
    c.push({ name: 'image-only input', target: '只含图片，无文本', actual: input.actual, pass: input.pass })
    const im = rec.images.find(x => fmt(x.format) !== 'svg')
    c.push({ name: 'Output resolution', target: '2048×2048', actual: im ? `${im.w}×${im.h}` : '无图片', pass: im?.w === 2048 && im?.h === 2048 })
  }

  // usage：普通栅格按档位×张数；upscale 的 512→2048 示例按实际 2K；SVG 只要求有图片 token。
  const imageTokens = t.nano3Endpoint === 'interactions' ? rec.interaction?.imageTokens : rec.generateContent?.imageTokens
  if (t.svgReq) {
    c.push({ name: '图片输出 token', target: '> 0（SVG 混合计费）', actual: imageTokens == null ? '无 usage' : String(imageTokens), pass: typeof imageTokens === 'number' && imageTokens > 0 })
  } else {
    const tier = t.upscaleTier || t.resolutionTierLabelReq
    const per = IMG_NANO3_TIER_TOKENS[String(tier || '').toUpperCase()]
    if (per && t.layerReq) {
      // 官方只公布单张图片档位 token；3～6 个图层是否逐张计费没有明确口径，不能硬判。
      c.push({ name: '图片输出 token', target: '—', actual: imageTokens == null ? '无 usage' : `${imageTokens} token（多图层计费口径未公布）`, pass: true, info: true })
    } else if (per) {
      const expected = per * rec.returnedN
      const thoughtSteps = t.nano3Endpoint === 'interactions' ? (rec.interaction?.thoughtSteps || 0) : (rec.generateContent?.thoughtSteps || 0)
      if (imageTokens == null) {
        c.push({ name: '图片输出 token', target: String(expected), actual: 'usage 缺失或没有 image 模态', pass: false })
      } else if (thoughtSteps > 0) {
        const max = expected + 2 * per
        c.push({ name: '图片输出 token', target: `${expected}～${max}（含思考图）`, actual: String(imageTokens), pass: imageTokens >= expected && imageTokens <= max })
      } else {
        c.push({ name: '图片输出 token', target: String(expected), actual: String(imageTokens), pass: imageTokens === expected })
      }
    } else {
      c.push({ name: '图片输出 token', target: '—', actual: imageTokens == null ? '无 usage' : `${imageTokens} token`, pass: true, info: true })
    }
  }

  if (t.searchReq) {
    const actual = t.nano3Endpoint === 'interactions' ? `${rec.interaction?.searchSteps || 0} 个 google_search_call 步骤` : (rec.generateContent?.grounded ? '有 groundingMetadata 证据' : '无 groundingMetadata 证据')
    const pass = t.nano3Endpoint === 'interactions' ? (rec.interaction?.searchSteps || 0) > 0 : !!rec.generateContent?.grounded
    c.push({ name: '联网搜索', target: 'Web + Image Search 证据', actual, pass })
  }
  if (t.multiTurn) {
    c.push({ name: '多轮编辑', target: '第一轮返回 id，第二轮出图', actual: `第一轮 id ${rec.interaction?.prevId ? '有' : '无'} · 第二轮出图 ${rec.returnedN} 张`, pass: !!rec.interaction?.prevId && rec.returnedN > 0 })
  }
  if (t.stream) {
    const streamed = rec.generateContent?.streamed === true
    c.push({ name: '流式输出', target: 'SSE 事件可聚合成图', actual: `${streamed ? 'SSE' : '非 SSE/普通 JSON'} · ${rec.returnedN} 张`, pass: streamed && rec.returnedN > 0 })
  }
  if (t.refsReq) c.push({ name: '参考图数量', target: `${t.refsReq} 张参考图被接受`, actual: 'HTTP 2xx 且出图', pass: true })
  return c
}
