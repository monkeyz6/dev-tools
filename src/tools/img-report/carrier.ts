// 返回载体：按各家官方契约判断成图落在哪个字段。
// http(s) 优先于同一条里的 b64_json：要 URL 时旁边再带 base64 仍算地址；要 base64 时出现地址算失败。
// 旧历史没有 carrier 的记录不进这套判定（由 ImgApiTestTool 的 imgBuildChecks 沿用 response_format 旧校验）。

import type { ImgApiType, ImgCarrier, ImgCheck } from './types'

export type ImgExpectedCarrier = 'b64_json' | 'inline' | 'http-url'

export interface ImgOpenAiCarrierHit {
  carrier: ImgCarrier
  url: string | null
  b64: string | null
}

export interface ImgGeminiCarrierHit {
  carrier: ImgCarrier
  url: string | null
  inline: string | null
  mime: string | null
}

export interface ImgCarrierSample {
  carrier?: ImgCarrier | null
  url?: string | null
}

const CARRIERS = new Set<ImgCarrier>([
  'b64_json', 'b64_prefixed', 'inline', 'inline_prefixed', 'http-url', 'data-url', 'other-url',
])

/** 去掉 `vendor/` 这类路径前缀后的模型名 */
export function imgModelLeaf(model: string): string {
  return String(model ?? '').trim().split('/').map(part => part.trim()).filter(Boolean).pop() || ''
}

export function imgIsGptImageModel(model: string): boolean {
  return /^(?:gpt-image|chatgpt-image)(?:$|[-.])/i.test(imgModelLeaf(model))
}

export function imgExpectedCarrier(
  apiType: ImgApiType,
  model: string,
  responseFormat?: string | null,
): ImgExpectedCarrier | null {
  if (apiType === 'gemini') return 'inline'
  const rf = typeof responseFormat === 'string' ? responseFormat.trim().toLowerCase() : ''
  if (apiType === 'openai') {
    if (imgIsGptImageModel(model)) return 'b64_json'
    if (rf === 'b64_json') return 'b64_json'
    if (rf === 'url') return 'http-url'
    return null
  }
  if (apiType === 'grok' || apiType === 'seedream' || apiType === 'volcanoArk' || apiType === 'minimax' || apiType === 'seedreamArk') {
    if (rf === 'b64_json') return 'b64_json'
    if (rf === 'url' || rf === '') return 'http-url'
    return null
  }
  return null
}

function text(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function urlKind(url: string): ImgCarrier {
  if (/^https?:\/\//i.test(url)) return 'http-url'
  if (/^data:/i.test(url)) return 'data-url'
  return 'other-url'
}

function imageMime(mime: string | null): boolean {
  return !!mime && /^image\//i.test(mime)
}

function stripSvgPreamble(s: string): string {
  let rest = s.trimStart()
  for (let i = 0; i < 4; i++) {
    if (rest.startsWith('<!--')) {
      const end = rest.indexOf('-->')
      if (end < 0) return rest
      rest = rest.slice(end + 3).trimStart()
      continue
    }
    if (/^<!DOCTYPE\s/i.test(rest)) {
      const end = rest.indexOf('>')
      if (end < 0) return rest
      rest = rest.slice(end + 1).trimStart()
      continue
    }
    break
  }
  return rest
}

function sniffSvg(head: string): boolean {
  let s = head
  if (s.charCodeAt(0) === 0xef && s.charCodeAt(1) === 0xbb && s.charCodeAt(2) === 0xbf) s = s.slice(3)
  s = stripSvgPreamble(s.trimStart())
  if (/^<svg[\s>/]/i.test(s)) return true
  if (!/^<\?xml/i.test(s)) return false
  const after = stripSvgPreamble(s.replace(/^<\?xml[^>]*\?>/i, '').trimStart())
  return /^<svg[\s>/]/i.test(after)
}

// 栅格魔数只看这么多个 base64 字符。SVG 的序言可以更长，没认出时再读下面这一段，不扫整张图。
const SNIFF_RASTER_ALPHABET = 240
const SNIFF_SVG_ALPHABET = 8192

function b64AlphabetPrefix(raw: string, limit: number): string {
  const header = /^data:[^,]*,/i.exec(raw)
  const start = header ? header[0].length : 0
  const chars: string[] = []
  const end = Math.min(raw.length, start + limit * 2)
  for (let i = start; i < end && chars.length < limit; i++) {
    const c = raw.charCodeAt(i)
    const ok = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 43 || c === 47
    if (ok) chars.push(raw[i])
  }
  return chars.join('')
}

function decodeB64Prefix(alphabet: string): string | null {
  const n = alphabet.length - (alphabet.length % 4)
  if (n <= 0) return ''
  try { return atob(alphabet.slice(0, n)) } catch { return null }
}

// mime 声明不可信时看 base64 文件头：PNG / JPEG / GIF / WebP / SVG。
export function sniffImageMime(raw: string): string | null {
  const shortAlpha = b64AlphabetPrefix(raw, SNIFF_RASTER_ALPHABET)
  const head = decodeB64Prefix(shortAlpha)
  if (head == null) return null
  if (head.startsWith('\x89PNG')) return 'image/png'
  if (head.startsWith('\xFF\xD8\xFF')) return 'image/jpeg'
  if (head.startsWith('GIF8')) return 'image/gif'
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp'
  if (sniffSvg(head)) return 'image/svg+xml'
  if (shortAlpha.length < SNIFF_RASTER_ALPHABET) return null
  const longHead = decodeB64Prefix(b64AlphabetPrefix(raw, SNIFF_SVG_ALPHABET))
  if (longHead && sniffSvg(longHead)) return 'image/svg+xml'
  return null
}

export function imgClassifyOpenAiImage(item: { url?: unknown; b64_json?: unknown } | null | undefined): ImgOpenAiCarrierHit | null {
  if (!item || typeof item !== 'object') return null
  const url = text(item.url)
  const b64 = text(item.b64_json)
  if (url) return { carrier: urlKind(url), url, b64 }
  if (!b64) return null
  return { carrier: /^data:/i.test(b64) ? 'b64_prefixed' : 'b64_json', url: null, b64 }
}

interface GeminiBlob { data?: unknown; fileUri?: unknown; file_uri?: unknown; mimeType?: unknown; mime_type?: unknown }

export function imgClassifyGeminiPart(part: {
  inlineData?: GeminiBlob
  inline_data?: GeminiBlob
  fileData?: GeminiBlob
  file_data?: GeminiBlob
} | null | undefined): ImgGeminiCarrierHit | null {
  if (!part || typeof part !== 'object') return null
  const inline = part.inlineData || part.inline_data
  const inlineRaw = text(inline?.data)
  const inlineMime = text(inline?.mimeType ?? inline?.mime_type)
  const sniffed = inlineRaw && inlineMime && !imageMime(inlineMime) ? sniffImageMime(inlineRaw) : null
  const inlineImage = !!inlineRaw && (!inlineMime || imageMime(inlineMime) || !!sniffed)
  const file = part.fileData || part.file_data
  const fileUri = text(file?.fileUri ?? file?.file_uri)
  const fileMime = text(file?.mimeType ?? file?.mime_type)
  const fileIsImage = !!fileUri && (
    imageMime(fileMime)
    || /^data:image\//i.test(fileUri)
    || (!fileMime && /^https?:\/\//i.test(fileUri))
  )

  // 有内联图就按 inline 判，同一个 part 里多带的 fileUri 只作附带信息。
  if (inlineRaw && inlineImage) {
    return {
      carrier: /^data:/i.test(inlineRaw) ? 'inline_prefixed' : 'inline',
      url: fileIsImage ? fileUri : null,
      inline: inlineRaw,
      mime: sniffed || inlineMime || fileMime || 'image/png',
    }
  }
  if (!fileUri || !fileIsImage) return null
  return { carrier: urlKind(fileUri), url: fileUri, inline: null, mime: fileMime || 'image/png' }
}

type EffectiveCarrier = ImgCarrier | 'unknown'

function effectiveCarrier(image: ImgCarrierSample): EffectiveCarrier {
  if (image.carrier && CARRIERS.has(image.carrier)) return image.carrier
  const url = text(image.url)
  if (!url) return 'unknown'
  return urlKind(url)
}

function carrierPasses(expected: ImgExpectedCarrier, carrier: EffectiveCarrier, apiType: ImgApiType): boolean {
  if (expected === 'http-url') return carrier === 'http-url'
  if (expected === 'inline') return carrier === 'inline' || carrier === 'inline_prefixed'
  if (carrier === 'b64_json') return true
  // Grok、MiniMax 与 Seedream 官方的 b64_json 都是原始 base64，不接受 data: 前缀。
  if (carrier === 'b64_prefixed') return apiType !== 'grok' && apiType !== 'minimax' && apiType !== 'seedreamArk'
  return false
}

function targetLabel(expected: ImgExpectedCarrier): string {
  if (expected === 'inline') return 'inlineData'
  if (expected === 'http-url') return 'http(s) url'
  return 'b64_json'
}

function actualLabel(carrier: EffectiveCarrier, apiType: ImgApiType): string {
  switch (carrier) {
    case 'b64_json': return 'b64_json'
    case 'unknown': return '未识别'
    case 'b64_prefixed': return 'b64_json（带 data: 前缀）'
    case 'inline': return 'inlineData'
    case 'inline_prefixed': return 'inlineData（带 data: 前缀）'
    case 'http-url': return 'http(s) url'
    case 'data-url': return 'data:image（写在 url 字段）'
    case 'other-url': return '非官方地址'
  }
}

export function imgCarrierCheck(input: {
  apiType: ImgApiType
  model: string
  responseFormat?: string | null
  images: ImgCarrierSample[]
}): ImgCheck | null {
  const expected = imgExpectedCarrier(input.apiType, input.model, input.responseFormat)
  const images = input.images || []
  if (!expected || images.length === 0) return null
  const rows = images.map((image, index) => {
    const carrier = effectiveCarrier(image)
    return {
      index,
      pass: carrierPasses(expected, carrier, input.apiType),
      label: actualLabel(carrier, input.apiType),
    }
  })
  const failed = rows.filter(row => !row.pass)
  const actual = failed.length
    ? (images.length > 1 ? failed.map(row => `图${row.index + 1} ${row.label}`).join('；') : failed[0].label)
    : (rows.every(row => row.label === rows[0].label)
      ? rows[0].label
      : rows.map(row => `图${row.index + 1} ${row.label}`).join('；'))
  return { name: '返回载体', target: targetLabel(expected), actual, pass: failed.length === 0 }
}
