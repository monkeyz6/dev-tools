// Gemini Nano Banana 3 的目标推导、SVG 结构摘要、错误体与专项校验。
// 纯函数，不依赖 React / DOM；浏览器侧的 alpha 采样已经写在 ImgRecImage 上。

import type { ImgCheck, ImgRecord, ImgSvgSummary } from './types'
import { imgCarrierCheck } from './carrier'
import { imgParseGenerateContentSse } from './generate-content'

export const IMG_NANO_BANANA_3 = 'gemini-nano-banana-3'
export const IMG_NANO3_API_REVISION = '2026-05-20'
/** 官方图片输出 token：1K=1120、2K=1680、4K=3780、8K=11340。 */
export const IMG_NANO3_TIER_TOKENS: Record<string, number> = { '1K': 1120, '2K': 1680, '4K': 3780, '8K': 11340 }
/** Nano 3 高分辨率输入图片每张 1120 token；refs14 用它判断上游是否真的收到全部参考图。 */
export const IMG_NANO3_INPUT_IMAGE_TOKENS = 1120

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
  const svgFeature = params.nano3Feature === 'svgT2i' || params.nano3Feature === 'svgI2i'
  if (base && params.nano3Feature !== 'upscale' && !svgFeature) {
    t.resolutionTierBaseReq = base
    t.resolutionTierLabelReq = tierLabelFromBase(base)
  }
  if (params.aspectRatio) t.ratioReq = params.aspectRatio
  if (params.outputMime) t.formatReq = String(params.outputMime).split('/')[1]
  if (params.nano3Feature === 'transparent' || params.nano3Feature === 'objectCutout') {
    t.alphaReq = true
    t.formatReq = 'png'
  }
  if (params.nano3Feature === 'opaque' && !params.outputMime) t.formatReq = 'jpeg'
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
    // upscale 正向用例不写输出 MIME；输入是不透明 JPEG，官方默认输出 JPEG。显式 outputMime 优先。
    if (!params.outputMime) t.formatReq = 'jpeg'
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

/** 从实际发送/编辑后的请求体识别显式输出 MIME；调用方只在省略时套 opaque 默认 JPEG。 */
export function imgNano3UpscaleMimeFromBody(body: any, endpoint: 'interactions' | 'generateContent'): string | null {
  let value: unknown = null
  if (endpoint === 'generateContent') {
    const image = body?.generationConfig?.responseFormat?.image || body?.generationConfig?.response_format?.image
    value = body?.generationConfig?.imageConfig?.imageOutputOptions?.mimeType ?? image?.mimeType ?? image?.mime_type
  } else {
    value = body?.response_format?.mime_type ?? body?.responseFormat?.mimeType
  }
  if (typeof value !== 'string' || !value.trim()) return null
  return fmt(value.toUpperCase().replace('IMAGE_', 'image/').toLowerCase())
}

/** v4 迁移历史记录时重建 Nano 3 目标：v3 曾把 SVG preview 套 2K，也曾把 GC upscale 误设为 PNG。 */
export function imgNano3MigrationTargets(rec: ImgRecord): Record<string, any> {
  const t = { ...(rec.targets || {}) }
  if (!t.nano3) return t
  if (t.svgReq) {
    delete t.resolutionTierBaseReq
    delete t.resolutionTierLabelReq
  }
  if (t.nano3Feature === 'upscale' || t.nano3Feature === 'opaque') {
    const explicit = imgNano3UpscaleMimeFromBody(sentBody(rec), t.nano3Endpoint === 'generateContent' ? 'generateContent' : 'interactions')
    // upscale 不套请求里的 4K/8K 栅格档：512×512 正向用例实测固定出 2048×2048、按 2K 计费。
    t.exactW = 2048
    t.exactH = 2048
    t.upscaleTier = '2K'
    delete t.resolutionTierBaseReq
    delete t.resolutionTierLabelReq
    t.formatReq = explicit || 'jpeg'
  }
  return t
}

/**
 * Nano 3 出图后修正估价。layer_decomposition 按实际层数；SVG 的 preview 免费，
 * 内嵌栅格层若能读出尺寸，则按解码后的 raster token 总量折算，而不是默认每层都等于请求档。
 */
export function imgNano3CorrectedPrice(price: NonNullable<ImgRecord['price']>, rec: ImgRecord): NonNullable<ImgRecord['price']> {
  const feature = String(rec.targets?.nano3Feature || '')
  const base = { ...price }
  delete base.outputUsd
  delete base.outputCny
  if (feature === 'layers' && rec.returnedN > 0) return { ...base, count: rec.returnedN }
  if (feature !== 'svgT2i' && feature !== 'svgI2i') return price

  const svg = rec.images.find(im => String(im.format || '').toLowerCase().includes('svg'))?.svg
  if (typeof svg?.rasterCount !== 'number') return price
  const corrected = { ...base, count: svg.rasterCount }
  if (svg.rasterCount === 0) return { ...corrected, outputUsd: 0, outputCny: 0 }
  const tierTokens = IMG_NANO3_TIER_TOKENS[String(price.tier || '').toUpperCase()]
  if (typeof svg.rasterTokens === 'number' && tierTokens) {
    const outputUsd = price.usd * svg.rasterTokens / tierTokens
    const rate = price.usd ? price.cny / price.usd : 0
    return { ...corrected, outputUsd, outputCny: outputUsd * rate }
  }
  return corrected
}

function base64Bytes(base64: string): Uint8Array | null {
  try {
    const bin = atob(base64.replace(/\s/g, ''))
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 255
    return out
  } catch { return null }
}

function decodeDataUriText(dataUri: string): string | null {
  const comma = dataUri.indexOf(',')
  if (comma < 0) return null
  const bytes = base64Bytes(dataUri.slice(comma + 1))
  if (!bytes) return null
  try { return new TextDecoder('utf-8').decode(bytes) } catch { return null }
}

function rasterDimensions(bytes: Uint8Array, format: string): { w: number; h: number } | null {
  if (format === 'png' && bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return { w: view.getUint32(16), h: view.getUint32(20) }
  }
  if ((format === 'jpeg' || format === 'jpg') && bytes.length > 10 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let pos = 2
    while (pos + 9 < bytes.length) {
      if (bytes[pos] !== 0xff) { pos++; continue }
      const marker = bytes[pos + 1]
      const len = (bytes[pos + 2] << 8) | bytes[pos + 3]
      if (len < 2) return null
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        return { h: (bytes[pos + 5] << 8) | bytes[pos + 6], w: (bytes[pos + 7] << 8) | bytes[pos + 8] }
      }
      pos += 2 + len
    }
  }
  if (format === 'webp' && bytes.length >= 30 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) {
    const tag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15])
    if (tag === 'VP8X') {
      const w = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16)
      const h = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16)
      return { w, h }
    }
    if (tag === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return { w: (bytes[26] | (bytes[27] << 8)) & 0x3fff, h: (bytes[28] | (bytes[29] << 8)) & 0x3fff }
    }
    if (tag === 'VP8L' && bytes[20] === 0x2f) {
      const b0 = bytes[21], b1 = bytes[22], b2 = bytes[23], b3 = bytes[24]
      return { w: 1 + b0 + ((b1 & 0x3f) << 8), h: 1 + ((b1 & 0xc0) >> 6) + (b2 << 2) + ((b3 & 0x0f) << 10) }
    }
  }
  return null
}

function nano3TierTokensFromSize(w: number, h: number): number | null {
  if (!(w > 0 && h > 0)) return null
  const eq = Math.sqrt(w * h)
  const bases: [string, number][] = [['1K', 1024], ['2K', 2048], ['4K', 4096], ['8K', 8192]]
  let best = bases[0]
  for (const item of bases) if (Math.abs(Math.log(eq / item[1])) < Math.abs(Math.log(eq / best[1]))) best = item
  return IMG_NANO3_TIER_TOKENS[best[0]] ?? null
}

type SvgXmlTag = {
  rawName: string
  localName: string
  attrs: Record<string, string>
  selfClosing: boolean
}

function xmlLocalName(name: string): string {
  const i = name.indexOf(':')
  return i >= 0 ? name.slice(i + 1) : name
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16) || 0))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(parseInt(num, 10) || 0))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

function scanXmlTagEnd(xml: string, start: number): number {
  let quote: string | null = null
  for (let i = start; i < xml.length; i++) {
    const ch = xml[i]
    if (quote) {
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '>') return i
  }
  return -1
}

function parseXmlAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) attrs[m[1]] = decodeXmlEntities(m[2] ?? m[3] ?? '')
  return attrs
}

/** 轻量 XML 扫描器：够用于 SVG 的根元素、精确属性名、真实元素标签与 style 文本；注释 / CDATA / PI 不当元素计数。 */
function scanSvgXml(xml: string): { root: SvgXmlTag | null; tags: SvgXmlTag[]; styleTexts: string[]; wellFormed: boolean } {
  const tags: SvgXmlTag[] = []
  const styleTexts: string[] = []
  const stack: string[] = []
  let root: SvgXmlTag | null = null
  let rootClosed = false
  let malformed = false
  let pos = 0
  const inStyle = () => stack.some(name => xmlLocalName(name) === 'style')
  const appendText = (text: string) => { if (text && inStyle()) styleTexts.push(decodeXmlEntities(text)) }

  while (pos < xml.length) {
    const lt = xml.indexOf('<', pos)
    if (lt < 0) { appendText(xml.slice(pos)); break }
    appendText(xml.slice(pos, lt))
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4)
      if (end < 0) { malformed = true; break }
      pos = end + 3
      continue
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9)
      if (end < 0) { malformed = true; break }
      if (inStyle()) styleTexts.push(xml.slice(lt + 9, end))
      pos = end + 3
      continue
    }
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2)
      if (end < 0) { malformed = true; break }
      pos = end + 2
      continue
    }
    if (xml.startsWith('<!', lt)) {
      // DOCTYPE / 其他声明。内部子集里也可能有 >，按引号和方括号跳过。
      let quote: string | null = null
      let bracket = 0
      let end = -1
      for (let i = lt + 2; i < xml.length; i++) {
        const ch = xml[i]
        if (quote) { if (ch === quote) quote = null; continue }
        if (ch === '"' || ch === "'") { quote = ch; continue }
        if (ch === '[') bracket++
        else if (ch === ']') bracket = Math.max(0, bracket - 1)
        else if (ch === '>' && bracket === 0) { end = i; break }
      }
      if (end < 0) { malformed = true; break }
      pos = end + 1
      continue
    }
    if (xml.startsWith('</', lt)) {
      const end = scanXmlTagEnd(xml, lt + 2)
      if (end < 0) { malformed = true; break }
      const rawName = xml.slice(lt + 2, end).trim().replace(/\s.*$/, '')
      const expected = stack.pop()
      if (!expected || expected !== rawName) { malformed = true; break }
      if (!stack.length && root) rootClosed = true
      pos = end + 1
      continue
    }

    const end = scanXmlTagEnd(xml, lt + 1)
    if (end < 0) { malformed = true; break }
    let inside = xml.slice(lt + 1, end)
    let selfClosing = false
    if (/\/\s*$/.test(inside)) {
      selfClosing = true
      inside = inside.replace(/\/\s*$/, '')
    }
    const nameMatch = /^([^\s/>]+)/.exec(inside)
    if (!nameMatch) { malformed = true; break }
    const rawName = nameMatch[1]
    const tag: SvgXmlTag = {
      rawName,
      localName: xmlLocalName(rawName),
      attrs: parseXmlAttrs(inside.slice(nameMatch[0].length)),
      selfClosing,
    }
    if (!stack.length) {
      if (root && rootClosed) { malformed = true; break }
      if (!root) root = tag
    }
    tags.push(tag)
    if (selfClosing) {
      if (!stack.length && root === tag) rootClosed = true
    } else {
      stack.push(rawName)
    }
    pos = end + 1
  }
  if (stack.length) malformed = true
  return { root, tags, styleTexts, wellFormed: !malformed && !!root && rootClosed }
}

function svgNumericLength(value: string | null | undefined): number {
  if (!value || value.includes('%')) return 0
  const m = /^([0-9]+(?:\.[0-9]+)?)/.exec(value.trim())
  return m ? Number(m[1]) : 0
}

function cssReferenceValues(cssInput: string): string[] {
  const css = cssInput.replace(/\/\*[\s\S]*?\*\//g, '')
  const out: string[] = []
  const urlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\)/gi
  let m: RegExpExecArray | null
  while ((m = urlRe.exec(css))) out.push((m[1] ?? m[2] ?? m[3] ?? '').trim())
  const importRe = /@import\s+(["'])(.*?)\1/gi
  while ((m = importRe.exec(css))) out.push((m[2] || '').trim())
  return out
}

function externalCssReference(value: string): boolean {
  const v = value.trim()
  return !!v && !v.startsWith('#') && !/^data:/i.test(v)
}

function pngComplete(bytes: Uint8Array): boolean {
  if (bytes.length < 8 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let pos = 8
  let idat = false
  while (pos + 8 <= bytes.length) {
    const len = view.getUint32(pos)
    if (len > bytes.length || pos + 12 + len > bytes.length) return false
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7])
    if (type === 'IDAT' && len > 0) idat = true
    if (type === 'IEND') return idat && len === 0
    pos += 12 + len
  }
  return false
}

function jpegComplete(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false
  let sos = false
  for (let i = 2; i + 1 < bytes.length; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xda) { sos = true; break }
  }
  return sos && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9
}

function webpComplete(bytes: Uint8Array): boolean {
  if (bytes.length < 12 || bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return view.getUint32(4, true) + 8 <= bytes.length
}

function rasterContainerComplete(bytes: Uint8Array, format: string): boolean {
  if (format === 'png') return pngComplete(bytes)
  if (format === 'jpeg' || format === 'jpg') return jpegComplete(bytes)
  if (format === 'webp') return webpComplete(bytes)
  return false
}

/** SVG 摘要在历史落库前提取；不保存 SVG 原文。只统计 <image> 实际引用的栅格层，明细最多保留 30 条。 */
export function imgAnalyzeSvgDataUri(dataUri: string | null | undefined): ImgSvgSummary | null {
  if (!dataUri) return null
  const text = decodeDataUriText(dataUri)
  if (!text) return null
  const xml = text.trim()
  const parsed = scanSvgXml(xml)
  const root = parsed.root && parsed.root.localName === 'svg' ? parsed.root : null
  let viewportW = 0
  let viewportH = 0
  if (root) {
    const width = svgNumericLength(root.attrs.width)
    const height = svgNumericLength(root.attrs.height)
    if (width > 0 && height > 0) {
      viewportW = width
      viewportH = height
    } else {
      // width/height 必须作为完整一对使用；缺一边时不能和 viewBox 各取一半拼出假画布。
      const parts = (root.attrs.viewBox || '').trim().split(/[\s,]+/).map(Number)
      if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
        viewportW = parts[2]
        viewportH = parts[3]
      }
    }
  }

  const rasterLayers: NonNullable<ImgSvgSummary['rasterLayers']> = []
  let rasterCount = 0
  let rasterTokenTotal = 0
  let allRasterTokens = true
  let externalResource = false
  const imageTags = parsed.tags.filter(tag => tag.localName === 'image')
  const hrefOf = (tag: SvgXmlTag) => {
    for (const [name, value] of Object.entries(tag.attrs)) if (name === 'href' || xmlLocalName(name) === 'href') return value
    return null
  }
  for (const tag of imageTags) {
    const href = hrefOf(tag)
    if (!href) continue
    const data = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(href)
    if (!data) {
      // <image> 只允许 data:png/jpeg/webp 栅格层。http、相对路径、甚至未计入的 data 格式都不能按自包含且已对账处理。
      if (!href.startsWith('#')) externalResource = true
      continue
    }
    rasterCount++
    const format = data[1].toLowerCase() === 'jpg' ? 'jpeg' : data[1].toLowerCase()
    const bytes = base64Bytes(data[2])
    const complete = !!bytes && rasterContainerComplete(bytes, format)
    const dim = bytes && complete ? rasterDimensions(bytes, format) : null
    const tokens = dim ? nano3TierTokensFromSize(dim.w, dim.h) : null
    if (tokens == null) allRasterTokens = false
    else rasterTokenTotal += tokens
    if (rasterLayers.length < 30) {
      rasterLayers.push({ w: dim?.w || 0, h: dim?.h || 0, format, tokens })
    }
  }

  // 自包含要求覆盖所有外部资源，不只是 raster：真实标签上的 href/src 与 style/CSS 引用只允许 #fragment 或 data URI；带空格的相对路径也不能漏。
  for (const tag of parsed.tags) {
    for (const [name, value] of Object.entries(tag.attrs)) {
      const local = xmlLocalName(name)
      if ((local === 'href' || local === 'src') && externalCssReference(value)) externalResource = true
      if ((name === 'style' || value.includes('url(')) && cssReferenceValues(value).some(externalCssReference)) externalResource = true
    }
  }
  for (const css of parsed.styleTexts) if (cssReferenceValues(css).some(externalCssReference)) externalResource = true

  return {
    bytes: new TextEncoder().encode(text).length,
    root: parsed.wellFormed && !!root,
    textCount: parsed.tags.filter(tag => tag.localName === 'text').length,
    groupCount: parsed.tags.filter(tag => tag.localName === 'g').length,
    selfContained: !externalResource,
    viewportW: viewportW || undefined,
    viewportH: viewportH || undefined,
    rasterCount,
    rasterLayers,
    rasterTokens: rasterCount > 0 && allRasterTokens ? rasterTokenTotal : null,
  }
}

/** Nano 3 严格拒绝：HTTP 与机器可读错误都要对。直连官方是 Gemini INVALID_ARGUMENT；new-api 常把上游错误归一成 upstream_error。 */
export function imgNano3RejectChecks(status: number, raw: string, rejectCheck = '参数组合'): ImgCheck[] {
  let err: any = null
  try { err = JSON.parse(raw || '{}')?.error } catch { /* ignore */ }
  const code = typeof err?.code === 'number' ? err.code : null
  const st = typeof err?.status === 'string' ? err.status : null
  const type = typeof err?.type === 'string' ? err.type : null
  const message = typeof err?.message === 'string' && err.message.trim() ? err.message.trim() : null
  const invalidCombination = !!message && /invalid (?:argument|parameter|value)|(?:combination|parameters?|arguments?|values?)[^.\n]*(?:invalid|unsupported|not supported)/i.test(message)
  const unsupportedParameter = !!message && /(?:unsupported|not supported)[^.\n]*(?:parameter|argument|combination|input|image|mask|upscale|aspect|mime|background|text|resolution|size)|(?:parameter|argument|combination|input|image|mask|upscale|aspect|mime|background|text|resolution|size)[^.\n]*(?:unsupported|not supported)/i.test(message)
  const unrelatedUpstream = !!message && /user location|location is not supported|country|region|billing|quota|rate limit|permission|unauthori[sz]ed|api key|authentication|credit|balance/i.test(message)
  const native = !!st && st.includes('INVALID_ARGUMENT') && (invalidCombination || unsupportedParameter) && !unrelatedUpstream
  const proxied = type === 'upstream_error' && code === 400 && (invalidCombination || unsupportedParameter) && !unrelatedUpstream
  return [
    { name: rejectCheck, target: 'HTTP 400 拒绝', actual: `HTTP ${status || 0}`, pass: status === 400 },
    { name: '错误体 code', target: 'error.code=400', actual: code == null ? '缺失' : String(code), pass: code === 400 },
    { name: '错误体 status', target: 'INVALID_ARGUMENT 或 upstream_error', actual: st || type || '缺失', pass: native || proxied },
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
        const blob = p?.inline_data || p?.inlineData || p?.file_data || p?.fileData
        maskPng = (blob?.mime_type || blob?.mimeType) === 'image/png'
      }
    }
  } else {
    const input = body?.input
    if (!Array.isArray(input)) return { pass: false, actual: 'input 不是 content array' }
    for (const item of input) {
      const annotations = Array.isArray(item?.annotations) ? item.annotations : []
      const annotation = annotations.find((x: any) => x?.type === 'image_metadata' || x?.type === 'imageMetadata' || x?.reference_type || x?.referenceType)
      const role = annotation?.reference_type || annotation?.referenceType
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

function generateContentParts(body: any): any[] | null {
  if (!Array.isArray(body?.contents)) return null
  const parts: any[] = []
  for (const content of body.contents) {
    if (!Array.isArray(content?.parts)) return null
    parts.push(...content.parts)
  }
  return parts
}

function generateContentImagePart(part: any): boolean {
  const inline = part?.inline_data || part?.inlineData
  const file = part?.file_data || part?.fileData
  if (!inline && !file) return false
  const mime = inline?.mime_type || inline?.mimeType || file?.mime_type || file?.mimeType || ''
  return String(mime).toLowerCase().startsWith('image/')
}

function imageOnlyEvidence(rec: ImgRecord): { pass: boolean; actual: string } {
  const body = sentBody(rec)
  if (!body) return { pass: false, actual: '无法解析已发送请求体' }
  if (rec.targets?.nano3Endpoint === 'generateContent') {
    const parts = generateContentParts(body)
    if (!parts) return { pass: false, actual: 'contents.parts 缺失' }
    const images = parts.filter(generateContentImagePart).length
    const text = parts.filter((p: any) => typeof p?.text === 'string' && p.text.trim()).length
    const invalid = parts.filter((p: any) => !generateContentImagePart(p) && !(typeof p?.text === 'string')).length
    return { pass: images >= 1 && images <= 14 && text === 0 && invalid === 0, actual: `${images} 张图片 · ${text} 段文本 · ${invalid} 个非图片载荷` }
  }
  const input = body?.input
  if (!Array.isArray(input)) return { pass: false, actual: 'input 不是 content array' }
  const images = input.filter((x: any) => x?.type === 'image').length
  const text = input.filter((x: any) => x?.type === 'text' && String(x?.text || '').trim()).length
  const invalid = input.filter((x: any) => x?.type !== 'image' && x?.type !== 'text').length
  return { pass: images >= 1 && images <= 14 && text === 0 && invalid === 0, actual: `${images} 张图片 · ${text} 段文本 · ${invalid} 个非图片载荷` }
}

function generateContentModelEcho(rec: ImgRecord): string | null {
  if (rec.generateContent?.model) return rec.generateContent.model
  try {
    const raw = JSON.parse(rec.rawSnippet || '{}')
    const value = raw?.modelVersion ?? raw?.model_version
    if (typeof value === 'string' && value.trim()) return value.trim()
  } catch { /* rawSnippet 也可能是 SSE 文本 */ }
  const sse = imgParseGenerateContentSse(rec.rawSnippet || '')
  for (let i = sse.events.length - 1; i >= 0; i--) {
    const value = sse.events[i]?.modelVersion ?? sse.events[i]?.model_version
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

function refsRequestEvidence(rec: ImgRecord): { pass: boolean; actual: string; count: number } {
  const need = Number(rec.targets?.refsReq || 0)
  const body = sentBody(rec)
  if (!body) return { pass: false, actual: '无法解析已发送请求体', count: 0 }
  let count = 0
  if (rec.targets?.nano3Endpoint === 'generateContent') {
    const parts = generateContentParts(body)
    if (!parts) return { pass: false, actual: 'contents.parts 缺失', count: 0 }
    count = parts.filter(generateContentImagePart).length
  } else {
    const input = body?.input
    if (!Array.isArray(input)) return { pass: false, actual: 'input 不是 content array', count: 0 }
    count = input.filter((x: any) => x?.type === 'image' && String(x?.mime_type || x?.mimeType || '').toLowerCase().startsWith('image/')).length
  }
  return { pass: count === need, actual: `请求含 ${count} 张图片`, count }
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
    c.push({ name: '返回张数 (n)', target: String(expectedCount), actual: rec.returnedN, pass: rec.returnedN === expectedCount })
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
  } else {
    c.push({
      name: '模型回显',
      target: rec.model,
      actual: generateContentModelEcho(rec) || '响应没有 modelVersion',
      pass: (() => {
        const echo = generateContentModelEcho(rec)
        return !!echo && echo.trim().toLowerCase().replace(/^.*\//, '') === rec.model.trim().toLowerCase().replace(/^.*\//, '')
      })(),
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
    if (t.ratioReq && !t.svgReq) {
      const r = ratioCheck(String(t.ratioReq), im.w, im.h)
      c.push({ name: tag + '宽高比', target: t.ratioReq, actual: r.actual, pass: r.pass })
    }
  })
  if (t.formatReq && feature !== 'layers') {
    rec.images.forEach((im, i) => {
      if (fmt(im.format) === 'svg' && t.svgReq) return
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
    c.push({
      name: '图层拆分格式',
      target: 'Layer 0 JPEG/PNG · 前景层 PNG',
      actual: rec.images.map(im => im.format).join(' / '),
      pass: rec.images.length > 0 && ['jpeg', 'png'].includes(fmt(rec.images[0]?.format || '')) && rec.images.slice(1).every(im => fmt(im.format) === 'png'),
    })
    c.push({ name: '图层拆分画布', target: '全部同尺寸', actual: [...sizes].join(' / '), pass: rec.images.length > 0 && sizes.size === 1 && rec.images.every(im => im.w > 0 && im.h > 0) })
    const first = rec.images[0]
    c.push({ name: 'Layer 0 背景', target: 'alpha ≤ 1%', actual: alphaPct(first?.alphaRatio), pass: typeof first?.alphaRatio === 'number' && first.alphaRatio <= 0.01 })
    const foreground = rec.images.slice(1)
    c.push({ name: '前景层透明', target: '每层 alpha ≥ 1%', actual: foreground.map((im, i) => `L${i + 1} ${alphaPct(im.alphaRatio)}`).join('；'), pass: foreground.length > 0 && foreground.every(im => typeof im.alphaRatio === 'number' && im.alphaRatio >= 0.01) })
  }

  if (t.svgReq) {
    const svg = rec.images.find(im => fmt(im.format) === 'svg')
    const paired = rec.images.length === 2 && fmt(rec.images[0]?.format || '') === 'svg' && fmt(rec.images[1]?.format || '') === 'png'
    c.push({
      name: 'SVG 输出配对',
      target: '严格顺序 [SVG, PNG preview]',
      actual: rec.images.map(im => fmt(im.format)).join(' / ') || '无',
      pass: paired,
    })
    const preview = rec.images[1]
    c.push({
      name: 'SVG PNG preview',
      target: '可解码 PNG，尺寸可读',
      actual: preview ? `${fmt(preview.format)} · ${preview.w}×${preview.h}` : '无 preview',
      pass: !!preview && fmt(preview.format) === 'png' && preview.w > 0 && preview.h > 0,
    })
    if (t.ratioReq) {
      const rw = svg?.svg?.viewportW || 0
      const rh = svg?.svg?.viewportH || 0
      const ratio = ratioCheck(String(t.ratioReq), rw, rh)
      const legacySummary = !!svg?.svg && typeof svg.svg.rasterCount !== 'number'
      const legacyUnknown = legacySummary && !(rw && rh)
      c.push({
        name: 'SVG 画布宽高比',
        target: t.ratioReq,
        actual: rw && rh ? `${rw}×${rh} · ${ratio.actual}` : legacyUnknown ? '旧记录未保存 SVG 画布，无法复核' : '未提取 SVG 画布',
        pass: legacyUnknown ? true : ratio.pass,
        ...(legacyUnknown ? { info: true } : {}),
      })
    }
    c.push({
      name: 'SVG 结构',
      target: '<svg> + <text> + <g>',
      actual: svg?.svg ? `root ${svg.svg.root ? '有' : '无'} · text ${svg.svg.textCount} · g ${svg.svg.groupCount}` : '未提取',
      pass: !!svg?.svg?.root && svg.svg.textCount > 0 && svg.svg.groupCount > 0,
    })
    c.push({ name: 'SVG 自包含', target: '栅格层 base64 内嵌，无外部 image/script/foreignObject', actual: svg?.svg ? (svg.svg.selfContained ? '核心资源自包含' : '有外部引用') : '未提取', pass: !!svg?.svg?.selfContained })
  }

  if (t.maskReq) {
    const req = maskRequestEvidence(rec)
    c.push({ name: 'base/mask 标注', target: '1×BASE_IMAGE + 1×PNG MASK', actual: req.actual, pass: req.pass })
    if (typeof t.maskInputSameSize === 'boolean') {
      c.push({ name: 'base/mask 尺寸', target: '两张输入同尺寸', actual: String(t.maskInputSizeText || '未采样'), pass: t.maskInputSameSize === true })
    } else {
      c.push({ name: 'base/mask 尺寸', target: '两张输入同尺寸', actual: `${String(t.maskInputSizeText || '未采样')} · 无法验证`, pass: true, info: true })
    }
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
    c.push({ name: 'image-only input', target: '1～14 张图片，无文本/非图片载荷', actual: input.actual, pass: input.pass })
    const body = sentBody(rec)
    const imageConfig = body?.generationConfig?.imageConfig || body?.generationConfig?.image_config || body?.response_format?.image_config || body?.responseFormat?.imageConfig || {}
    const aspect = imageConfig.aspectRatio ?? imageConfig.aspect_ratio ?? body?.response_format?.aspect_ratio ?? body?.responseFormat?.aspectRatio
    c.push({ name: 'upscale 比例字段', target: '不带 aspect_ratio/aspectRatio', actual: aspect ? String(aspect) : '未带', pass: !aspect })
    const im = rec.images.find(x => fmt(x.format) !== 'svg')
    c.push({ name: 'Output resolution', target: '2048×2048', actual: im ? `${im.w}×${im.h}` : '无图片', pass: im?.w === 2048 && im?.h === 2048 })
  }

  // usage：普通栅格按档位×张数；upscale 的 512→2048 示例按实际 2K；SVG 区分纯矢量与生成栅格层，preview 免费。
  const imageTokens = t.nano3Endpoint === 'interactions' ? rec.interaction?.imageTokens : rec.generateContent?.imageTokens
  if (t.svgReq) {
    const svg = rec.images.find(im => fmt(im.format) === 'svg')
    const rasterCountKnown = typeof svg?.svg?.rasterCount === 'number'
    const rasterCount = svg?.svg?.rasterCount ?? 0
    const rasterTokens = svg?.svg?.rasterTokens ?? null
    const rasterText = rasterCountKnown
      ? rasterCount
        ? `${rasterCount} 层${rasterTokens != null ? ` · 折算 ${rasterTokens}` : ' · 尺寸未读全'}`
        : '纯矢量 / 无生成栅格层'
      : '历史记录未提取内嵌栅格层'
    c.push({
      name: 'SVG 栅格层',
      target: 'base64 内嵌；preview 不计费',
      actual: rasterText,
      pass: true,
      info: true,
    })
    if (!rasterCountKnown) {
      c.push({
        name: '图片输出 token',
        target: '—',
        actual: imageTokens == null ? '无 IMAGE 明细' : `${imageTokens} token（旧记录缺少栅格层摘要，无法对账）`,
        pass: true,
        info: true,
      })
    } else if (!rasterCount) {
      const usageSeen = t.nano3Endpoint === 'interactions' ? rec.interaction?.usageSeen : rec.generateContent?.usageSeen
      c.push({
        name: '图片输出 token',
        target: '0 / 无 IMAGE 明细（纯矢量；preview 免费）',
        actual: usageSeen === false ? 'usage 缺失' : imageTokens == null ? '无 IMAGE 明细' : String(imageTokens),
        pass: usageSeen !== false && (imageTokens == null || imageTokens === 0),
      })
    } else if (rasterCount > 0 && rasterTokens == null) {
      c.push({
        name: '图片输出 token',
        target: '内嵌栅格层尺寸可解码并按层折算',
        actual: imageTokens == null ? '无 IMAGE 明细' : `${imageTokens} token；栅格层尺寸未读全`,
        pass: false,
      })
    } else if (rasterTokens != null) {
      const thoughtImages = t.nano3Endpoint === 'interactions' ? (rec.interaction?.thoughtImages || 0) : (rec.generateContent?.thoughtImages || 0)
      if (imageTokens == null) {
        c.push({ name: '图片输出 token', target: String(rasterTokens), actual: 'usage 缺失或没有 image 模态', pass: false })
      } else if (thoughtImages > 0) {
        const max = rasterTokens + 2 * IMG_NANO3_TIER_TOKENS['2K']
        c.push({ name: '图片输出 token', target: `${rasterTokens}～${max}（含思考图）`, actual: String(imageTokens), pass: imageTokens >= rasterTokens && imageTokens <= max })
      } else {
        c.push({ name: '图片输出 token', target: `${rasterTokens}（generated raster；preview 免费）`, actual: String(imageTokens), pass: imageTokens === rasterTokens })
      }
    } else {
      c.push({
        name: '图片输出 token',
        target: rasterCount ? '> 0（I2SVG 生成栅格层；preview 免费）' : '0 / 无 IMAGE 明细',
        actual: imageTokens == null ? '无 IMAGE 明细' : String(imageTokens),
        pass: rasterCount ? typeof imageTokens === 'number' && imageTokens > 0 : imageTokens == null || imageTokens === 0,
      })
    }
  } else {
    const tier = t.upscaleTier || t.resolutionTierLabelReq
    let per: number | undefined = IMG_NANO3_TIER_TOKENS[String(tier || '').toUpperCase()]
    if (!per) {
      // 默认参数 / dense segmentation 不写档位：按首张成图实际像素量折算最近官方档。usage 不能因此变成纯 info。
      const first = rec.images.find(im => fmt(im.format) !== 'svg' && im.w > 0 && im.h > 0)
      per = first ? nano3TierTokensFromSize(first.w, first.h) ?? undefined : undefined
    }
    if (per && t.layerReq) {
      // 官方与实测一致：每个生成的栅格图层都按自身输出档计费，preview/文本不混入 IMAGE 明细。
      const expected = per * rec.returnedN
      const thoughtImages = t.nano3Endpoint === 'interactions' ? (rec.interaction?.thoughtImages || 0) : (rec.generateContent?.thoughtImages || 0)
      if (imageTokens == null) {
        c.push({ name: '图片输出 token', target: String(expected), actual: 'usage 缺失或没有 image 模态', pass: false })
      } else if (thoughtImages > 0) {
        const max = expected + 2 * per
        c.push({ name: '图片输出 token', target: `${expected}～${max}（含思考图）`, actual: String(imageTokens), pass: imageTokens >= expected && imageTokens <= max })
      } else {
        c.push({ name: '图片输出 token', target: String(expected), actual: String(imageTokens), pass: imageTokens === expected })
      }
    } else if (per) {
      const expected = per * rec.returnedN
      const thoughtImages = t.nano3Endpoint === 'interactions' ? (rec.interaction?.thoughtImages || 0) : (rec.generateContent?.thoughtImages || 0)
      if (imageTokens == null) {
        c.push({ name: '图片输出 token', target: String(expected), actual: 'usage 缺失或没有 image 模态', pass: false })
      } else if (thoughtImages > 0) {
        const max = expected + 2 * per
        c.push({ name: '图片输出 token', target: `${expected}～${max}（含思考图）`, actual: String(imageTokens), pass: imageTokens >= expected && imageTokens <= max })
      } else {
        c.push({ name: '图片输出 token', target: String(expected), actual: String(imageTokens), pass: imageTokens === expected })
      }
    } else {
      c.push({ name: '图片输出 token', target: '应有 IMAGE usage', actual: imageTokens == null ? 'usage 缺失或没有 image 模态' : `${imageTokens} token（尺寸未折算，无法对账）`, pass: imageTokens != null, info: imageTokens != null })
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
  if (t.refsReq) {
    const req = refsRequestEvidence(rec)
    c.push({ name: '参考图数量', target: `请求含 ${t.refsReq} 张且被接受`, actual: `${req.actual} · HTTP ${rec.status}`, pass: req.pass && !!rec.ok })
    const inputTokens = t.nano3Endpoint === 'interactions' ? rec.interaction?.inputImageTokens : rec.generateContent?.inputImageTokens
    const expected = req.count * IMG_NANO3_INPUT_IMAGE_TOKENS
    if (inputTokens === undefined) {
      c.push({ name: '参考图输入 token', target: `${req.count}×${IMG_NANO3_INPUT_IMAGE_TOKENS}`, actual: '历史记录未保存 input IMAGE 明细', pass: true, info: true })
    } else {
      c.push({
        name: '参考图输入 token',
        target: `${req.count}×${IMG_NANO3_INPUT_IMAGE_TOKENS}=${expected}`,
        actual: inputTokens == null ? 'usage 没有 input IMAGE 明细' : String(inputTokens),
        pass: req.pass && inputTokens === expected,
      })
    }
  }
  return c
}
