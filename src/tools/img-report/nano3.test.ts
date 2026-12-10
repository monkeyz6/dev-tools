import { describe, it } from 'node:test'
import { deflateSync } from 'node:zlib'
import assert from 'node:assert/strict'
import {
  IMG_NANO_BANANA_3,
  imgAnalyzeSvgDataUri,
  imgIsNanoBanana3Model,
  imgNano3Checks,
  imgNano3CorrectedPrice,
  imgNano3MigrationTargets,
  imgNano3RejectChecks,
  imgNano3Targets,
} from './nano3.ts'
import type { ImgRecord } from './types.ts'

const png = (w = 2048, h = 2048, extra: Record<string, unknown> = {}) => ({ dataUri: null, thumb: null, url: null, w, h, format: 'png', carrier: 'inline' as const, ...extra })
const svgText = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g><text>PARIS</text><rect width="1" height="1"/></g></svg>'
const svgUri = 'data:image/svg+xml;base64,' + Buffer.from(svgText).toString('base64')
const pngCache = new Map<string, string>()
const pngB64 = (w: number, h: number) => {
  const cacheKey = `${w}x${h}`
  const cached = pngCache.get(cacheKey)
  if (cached) return cached
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff
    for (const byte of buf) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length, 0)
    head.write(type, 4, 'ascii')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
    return Buffer.concat([head, data, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 0
  const raw = Buffer.alloc((w + 1) * h)
  const encoded = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64')
  pngCache.set(cacheKey, encoded)
  return encoded
}
// 画布生成的 256×256 真 JPEG；折算 1K=1120，与 1752×2336 PNG 的 2K=1680 合计 2800。
const jpeg256B64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAEAAQADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCDgLmlgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/2Q=='
// SVG 内嵌一张 1752×2336 PNG plate（2K）与一张 256×256 JPEG plate（1K），用于混合档 token 对账。
const rasterSvgText = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 1200"><g><text>PARIS</text><image href="data:image/png;base64,${pngB64(1752, 2336)}"/><image href="data:image/jpeg;base64,${jpeg256B64}"/></g></svg>`
const rasterSvgUri = 'data:image/svg+xml;base64,' + Buffer.from(rasterSvgText).toString('base64')

function rec(overrides: Partial<ImgRecord>): ImgRecord {
  return {
    id: 'r1', time: 1, caseName: 'x', caseDesc: '', channelName: 'c', apiType: 'gemini', model: IMG_NANO_BANANA_3,
    prompt: '', targets: {}, useRef: false, refThumbs: [], price: null, status: 200, respHeaders: {}, reqId: '', sentPreview: '',
    ok: true, error: null, rawSnippet: '{"modelVersion":"gemini-nano-banana-3"}', images: [], returnedN: 0, durationMs: 1, checks: [],
    ...overrides,
  } as ImgRecord
}
const failed = (checks: { name: string; pass: boolean }[]) => checks.filter(x => !x.pass).map(x => x.name)

describe('nano3 模型与目标推导', () => {
  it('只认去掉前缀后的精确小写 id', () => {
    assert.equal(imgIsNanoBanana3Model('google/gemini-nano-banana-3'), true)
    assert.equal(imgIsNanoBanana3Model('GEMINI-NANO-BANANA-3'), true)
    assert.equal(imgIsNanoBanana3Model('gemini-nano-banana-3-pro'), false)
    assert.equal(imgIsNanoBanana3Model('gemini-nano-banana-2.1'), false)
  })

  it('upscale 512 输入请求 4K 按官方示例核对 2048×2048 与 2K token', () => {
    assert.deepEqual(imgNano3Targets({ nano3Feature: 'upscale', imageSize: '4K' }, 'generateContent'), {
      nano3: true, nano3Endpoint: 'generateContent', nano3Feature: 'upscale',
      exactW: 2048, exactH: 2048, upscaleTier: '2K', formatReq: 'jpeg',
    })
  })

  it('严格拒绝只留拒绝目标，正向专项目标按功能分开', () => {
    assert.deepEqual(imgNano3Targets({ strictReject: true, rejectCheck: '透明 + JPEG' }, 'interactions'), {
      nano3: true, nano3Endpoint: 'interactions', nano3Feature: 'default', strictReject: true, rejectCheck: '透明 + JPEG', expectedHttp: 400,
    })
    assert.equal(imgNano3Targets({ nano3Feature: 'transparent', imageSize: '1K' }, 'interactions').alphaReq, true)
    assert.equal(imgNano3Targets({ nano3Feature: 'layers' }, 'interactions').layerReq, true)
    assert.equal(imgNano3Targets({ nano3Feature: 'svgT2i' }, 'generateContent').svgReq, true)
    assert.equal(imgNano3Targets({ nano3Feature: 'refs14' }, 'interactions').refsReq, 14)
  })
})

describe('SVG 摘要与 Gemini 错误体', () => {
  it('从实际 SVG 字节数结构，外部 http 引用不算自包含', () => {
    const hit = imgAnalyzeSvgDataUri(svgUri)
    assert.equal(hit?.root, true)
    assert.equal(hit?.textCount, 1)
    assert.equal(hit?.groupCount, 1)
    assert.equal(hit?.selfContained, true)
    const external = imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from('<svg><image href="https://x/a.png"/></svg>').toString('base64'))
    assert.equal(external?.selfContained, false)
  })

  it('严格拒绝必须同时满足 HTTP 400 与 Gemini INVALID_ARGUMENT 错误结构', () => {
    const good = imgNano3RejectChecks(400, JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'The requested combination of parameters is invalid.' } }), '透明 + JPEG')
    assert.deepEqual(failed(good), [])
    const wrong = imgNano3RejectChecks(422, JSON.stringify({ error: { code: 422, status: 'FAILED_PRECONDITION' } }), '透明 + JPEG')
    assert.deepEqual(failed(wrong), ['透明 + JPEG', '错误体 code', '错误体 status', '错误体 message'])
    const proxied = imgNano3RejectChecks(400, JSON.stringify({ error: { code: 400, type: 'upstream_error', message: 'Request contains an invalid argument.' } }), 'upscale 文本')
    assert.deepEqual(failed(proxied), [])
    const proxiedOfficial = imgNano3RejectChecks(400, JSON.stringify({ error: { code: 400, type: 'upstream_error', message: 'The requested combination of parameters is invalid.' } }), '透明 + JPEG')
    assert.deepEqual(failed(proxiedOfficial), [])
    const regional = imgNano3RejectChecks(400, JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'User location is not supported for the API use.' } }), '透明 + JPEG')
    assert.ok(failed(regional).includes('错误体 status'))
  })

  it('只统计 <image> 实际引用的栅格层；注释里的 data URI 不算，31 层也完整进总数', () => {
    const commented = `<svg xmlns="http://www.w3.org/2000/svg"><!-- data:image/png;base64,${pngB64(1752, 2336)} --><text>x</text></svg>`
    const hit = imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(commented).toString('base64'))!
    assert.equal(hit.rasterCount, 0)
    const commentedImage = `<svg xmlns="http://www.w3.org/2000/svg"><!-- <image href="data:image/png;base64,${pngB64(1752, 2336)}"/> --><text>x</text></svg>`
    assert.equal(imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(commentedImage).toString('base64'))?.rasterCount, 0)
    const fontImport = `<svg xmlns="http://www.w3.org/2000/svg"><style>@import url('https://fonts.googleapis.com/css2?family=X');</style><text>x</text></svg>`
    assert.equal(imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(fontImport).toString('base64'))?.selfContained, false)
    const relativeImage = `<svg xmlns="http://www.w3.org/2000/svg"><image href="layer.png"/></svg>`
    const relativeHit = imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(relativeImage).toString('base64'))!
    assert.equal(relativeHit.selfContained, false)
    assert.equal(relativeHit.rasterCount, 0)
    const relativeCss = `<svg xmlns="http://www.w3.org/2000/svg"><style>@font-face{src:url(../font.woff2)}</style><text>x</text></svg>`
    assert.equal(imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(relativeCss).toString('base64'))?.selfContained, false)
    const fragmentCss = `<svg xmlns="http://www.w3.org/2000/svg"><style>.a{fill:url(#g)}</style><text>x</text></svg>`
    assert.equal(imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(fragmentCss).toString('base64'))?.selfContained, true)
    const mixedViewport = `<svg xmlns="http://www.w3.org/2000/svg" width="512" viewBox="0 0 1024 1536"><text>x</text></svg>`
    const mixedHit = imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(mixedViewport).toString('base64'))!
    assert.equal(mixedHit.viewportW, 1024)
    assert.equal(mixedHit.viewportH, 1536)
    const widthOnly = `<svg xmlns="http://www.w3.org/2000/svg" width="512"><text>x</text></svg>`
    const widthOnlyHit = imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(widthOnly).toString('base64'))!
    assert.equal(widthOnlyHit.viewportW, undefined)
    assert.equal(widthOnlyHit.viewportH, undefined)
    const strokeBeforeWidth = `<svg xmlns="http://www.w3.org/2000/svg" stroke-width="4" width="900" height="1200"><text>x</text></svg>`
    const strokeHit = imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(strokeBeforeWidth).toString('base64'))!
    assert.equal(strokeHit.viewportW, 900)
    assert.equal(strokeHit.viewportH, 1200)
    const fontWithSpace = `<svg xmlns="http://www.w3.org/2000/svg"><style>@font-face{src:url("fonts/My Font.woff2")}</style><text>x</text></svg>`
    assert.equal(imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(fontWithSpace).toString('base64'))?.selfContained, false)
    const truncatedXml = `<svg xmlns="http://www.w3.org/2000/svg"><g><text>x</text>`
    assert.equal(imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(truncatedXml).toString('base64'))?.root, false)
    const headerOnlyPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0, 0, 0, 4, 0, 0, 0, 4,
    ]).toString('base64')
    const headerOnlySvg = `<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,${headerOnlyPng}"/></svg>`
    const headerOnlyHit = imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(headerOnlySvg).toString('base64'))!
    assert.equal(headerOnlyHit.rasterCount, 1)
    assert.equal(headerOnlyHit.rasterTokens, null)
    const many = `<svg xmlns="http://www.w3.org/2000/svg">${Array.from({ length: 31 }, () => `<image href="data:image/png;base64,${pngB64(1752, 2336)}"/>`).join('')}</svg>`
    const manyHit = imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(many).toString('base64'))!
    assert.equal(manyHit.rasterCount, 31)
    assert.equal(manyHit.rasterLayers?.length, 30)
    assert.equal(manyHit.rasterTokens, 1680 * 31)
  })

  it('代理 upstream_error 只有 invalid argument 语义才算参数拒绝', () => {
    const billing = imgNano3RejectChecks(400, JSON.stringify({ error: { code: 400, type: 'upstream_error', message: 'billing hard limit reached' } }), '参数')
    assert.ok(failed(billing).includes('错误体 status'))
    const location = imgNano3RejectChecks(400, JSON.stringify({ error: { code: 400, type: 'upstream_error', message: 'User location is not supported for the API use.' } }), '参数')
    assert.ok(failed(location).includes('错误体 status'))
  })
})

describe('nano3 正向专项校验', () => {
  it('SVG 预览不套栅格 2K 档位；generated raster 按层对账，纯矢量接受无 IMAGE 明细', () => {
    const rasterSummary = imgAnalyzeSvgDataUri(rasterSvgUri)!
    assert.equal(rasterSummary.rasterCount, 2)
    assert.equal(rasterSummary.rasterTokens, 2800)
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'svgT2i', svgReq: true, ratioReq: '3:4' }
    const r = rec({ targets, returnedN: 2, images: [
      { dataUri: null, thumb: null, url: null, w: 0, h: 0, format: 'svg', carrier: 'inline', svg: rasterSummary },
      png(900, 1200),
    ], generateContent: { imageTokens: 2800, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.deepEqual(failed(imgNano3Checks(r)), [])
    const onlySvg = rec({ ...r, returnedN: 1, images: [r.images[0]] })
    assert.ok(failed(imgNano3Checks(onlySvg)).includes('SVG 输出配对'))

    const pureTargets = { ...targets, nano3Feature: 'svgI2i', ratioReq: '1:1' }
    const pure = rec({ targets: pureTargets, returnedN: 2, images: [
      { dataUri: null, thumb: null, url: null, w: 0, h: 0, format: 'svg', carrier: 'inline', svg: imgAnalyzeSvgDataUri(svgUri)! },
      png(1000, 1000),
    ], generateContent: { imageTokens: null, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.deepEqual(failed(imgNano3Checks(pure)), [])
    const pureCharged = rec({ ...pure, generateContent: { imageTokens: 1120, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.ok(failed(imgNano3Checks(pureCharged)).includes('图片输出 token'))
  })

  it('截断或尺寸不可读的 preview 不算合格；内嵌截断 PNG 不能完成 token 对账', () => {
    const rasterSummary = imgAnalyzeSvgDataUri(rasterSvgUri)!
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'svgT2i', svgReq: true, ratioReq: '3:4' }
    const badPreview = rec({ targets, returnedN: 2, images: [
      { dataUri: null, thumb: null, url: null, w: 0, h: 0, format: 'svg', carrier: 'inline', svg: rasterSummary },
      png(0, 0),
    ], generateContent: { imageTokens: 2800, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.ok(failed(imgNano3Checks(badPreview)).includes('SVG PNG preview'))

    const truncatedPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0, 0, 0, 4, 0, 0, 0, 4,
    ]).toString('base64')
    const truncatedSvgText = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 1200"><g><text>PARIS</text><image href="data:image/png;base64,${truncatedPng}"/></g></svg>`
    const truncatedSummary = imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(truncatedSvgText).toString('base64'))!
    const badRaster = rec({ targets, returnedN: 2, images: [
      { dataUri: null, thumb: null, url: null, w: 0, h: 0, format: 'svg', carrier: 'inline', svg: truncatedSummary },
      png(900, 1200),
    ], generateContent: { imageTokens: 1680, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.ok(failed(imgNano3Checks(badRaster)).includes('图片输出 token'))
  })

  it('SVG 宽高比只认 SVG 自己的 viewport/viewBox，缺失时不拿 preview 顶替', () => {
    const noViewportText = '<svg xmlns="http://www.w3.org/2000/svg"><g><text>PARIS</text></g></svg>'
    const noViewport = imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(noViewportText).toString('base64'))!
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'svgT2i', svgReq: true, ratioReq: '3:4' }
    const r = rec({ targets, returnedN: 2, images: [
      { dataUri: null, thumb: null, url: null, w: 0, h: 0, format: 'svg', carrier: 'inline', svg: noViewport },
      png(900, 1200),
    ], generateContent: { imageTokens: null, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.ok(failed(imgNano3Checks(r)).includes('SVG 画布宽高比'))

    // v3 历史只存 root/text/group/selfContained，原始 SVG 没落库，无法用新 viewport 规则翻旧结论。
    const legacySvg = { bytes: 10, root: true, textCount: 1, groupCount: 1, selfContained: true }
    const legacy = rec({ ...r, images: [
      { dataUri: null, thumb: null, url: null, w: 0, h: 0, format: 'svg', carrier: 'inline', svg: legacySvg },
      png(900, 1200),
    ] })
    const ratioHit = imgNano3Checks(legacy).find(x => x.name === 'SVG 画布宽高比')
    assert.equal(ratioHit?.pass, true)
    assert.equal(ratioHit?.info, true)
  })

  it('I2SVG 内嵌栅格层也按折算 token 精确对账', () => {
    const rasterSummary = imgAnalyzeSvgDataUri(rasterSvgUri)!
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'svgI2i', svgReq: true, ratioReq: '3:4' }
    const base = rec({ targets, returnedN: 2, images: [
      { dataUri: null, thumb: null, url: null, w: 0, h: 0, format: 'svg', carrier: 'inline', svg: rasterSummary },
      png(900, 1200),
    ], generateContent: { imageTokens: 2800, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.deepEqual(failed(imgNano3Checks(base)), [])
    const under = rec({ ...base, generateContent: { imageTokens: 1, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.ok(failed(imgNano3Checks(under)).includes('图片输出 token'))
  })

  it('历史 SSE rawSnippet 里仍能迁移读取 modelVersion', () => {
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'default', resolutionTierBaseReq: 2048, resolutionTierLabelReq: '2K' }
    const sse = `data: {"candidates":[],"modelVersion":"${IMG_NANO_BANANA_3}"}\n\ndata: {"usageMetadata":{}}\n\n`
    const r = rec({ targets, rawSnippet: sse, returnedN: 1, images: [png(2048, 2048)], generateContent: { imageTokens: 1680, grounded: false, model: null } })
    assert.ok(!failed(imgNano3Checks(r)).includes('模型回显'))
  })

  it('图层拆分要求 3～6 张、同尺寸、Layer 0 不透明、前景透明', () => {
    const targets = { nano3: true, nano3Endpoint: 'interactions' as const, nano3Feature: 'layers', layerReq: true }
    const base = png(1024, 1024, { alphaRatio: 0 })
    const fg1 = png(1024, 1024, { alphaRatio: 0.7 })
    const fg2 = png(1024, 1024, { alphaRatio: 0.4 })
    const r = rec({ targets, returnedN: 3, images: [base, fg1, fg2], interaction: { id: 'i', status: 'completed', model: IMG_NANO_BANANA_3, imageTokens: null, thoughtSteps: 0, searchSteps: 0 } })
    const names = failed(imgNano3Checks(r))
    assert.deepEqual(names.filter(n => !n.includes('token')), [])
    const bad = rec({ ...r, images: [png(1024, 1024, { alphaRatio: 0.5 }), fg1, fg2] })
    assert.ok(failed(imgNano3Checks(bad)).includes('Layer 0 背景'))
  })

  it('upscale 正向核对 2048×2048 与 2K 档 1680 token', () => {
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'upscale', exactW: 2048, exactH: 2048, upscaleTier: '2K', formatReq: 'jpeg' }
    const sentPreview = JSON.stringify({ contents: [{ parts: [{ fileData: { mimeType: 'image/jpeg', fileUri: 'gs://b/in.jpg' } }] }] })
    const r = rec({ targets, sentPreview, returnedN: 1, images: [{ ...png(2048, 2048), format: 'jpeg' }], generateContent: { imageTokens: 1680, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.deepEqual(failed(imgNano3Checks(r)), [])
    const small = rec({ ...r, images: [png(1024, 1024)] })
    assert.ok(failed(imgNano3Checks(small)).includes('精确尺寸'))
    const wrongTokens = rec({ ...r, generateContent: { imageTokens: 3780, grounded: false } })
    assert.ok(failed(imgNano3Checks(wrongTokens)).includes('图片输出 token'))
    const pdf = rec({ ...r, sentPreview: JSON.stringify({ contents: [{ parts: [{ fileData: { mimeType: 'application/pdf', fileUri: 'gs://b/in.pdf' } }] }] }) })
    assert.ok(failed(imgNano3Checks(pdf)).includes('image-only input'))
    const secondContentText = rec({ ...r, sentPreview: JSON.stringify({ contents: [
      { parts: [{ fileData: { mimeType: 'image/jpeg', fileUri: 'gs://b/in.jpg' } }] },
      { parts: [{ text: 'make it sharper' }] },
    ] }) })
    assert.ok(failed(imgNano3Checks(secondContentText)).includes('image-only input'))
  })

  it('maskEdit 输出按请求 2K 档，而不是按 512 输入画布；请求标注与同画布输入有专项校验', () => {
    const targets = imgNano3Targets({ nano3Feature: 'maskEdit', imageSize: '2K' }, 'generateContent') as any
    assert.equal(targets.exactW, undefined)
    assert.equal(targets.resolutionTierBaseReq, 2048)
    assert.equal(targets.maskReq, true)
    const sentPreview = JSON.stringify({ contents: [{ parts: [
      { inline_data: { mime_type: 'image/png', data: 'base' }, imageMetadata: { referenceType: 'BASE_IMAGE' } },
      { inline_data: { mime_type: 'image/png', data: 'mask' }, imageMetadata: { referenceType: 'MASK' } },
      { text: 'edit' },
    ] }] })
    const r = rec({
      targets: { ...targets, maskInputSameSize: true, maskInputSizeText: '512×512 / 512×512' },
      sentPreview,
      returnedN: 1,
      images: [png(1880, 1880)],
      generateContent: { imageTokens: 1680, grounded: false },
    })
    assert.deepEqual(failed(imgNano3Checks(r)), [])
    const inputSized = rec({ ...r, images: [png(512, 512)] })
    assert.ok(failed(imgNano3Checks(inputSized)).includes('分辨率档位'))
    const badReq = rec({ ...r, sentPreview: sentPreview.replace('MASK', 'BASE_IMAGE') })
    assert.ok(failed(imgNano3Checks(badReq)).includes('base/mask 标注'))
    const fileDataReq = JSON.stringify({ contents: [{ parts: [
      { fileData: { mimeType: 'image/png', fileUri: 'gs://b/base.png' }, imageMetadata: { referenceType: 'BASE_IMAGE' } },
      { fileData: { mimeType: 'image/png', fileUri: 'gs://b/mask.png' }, imageMetadata: { referenceType: 'MASK' } },
      { text: 'edit' },
    ] }] })
    assert.ok(!failed(imgNano3Checks(rec({ ...r, sentPreview: fileDataReq }))).includes('base/mask 标注'))
  })

  it('默认参数没有请求档位时按成图尺寸折算 usage，缺失不能当 info 放过', () => {
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'default' }
    const base = { targets, returnedN: 1, images: [png(2048, 2048)] }
    const ok = rec({ ...base, generateContent: { imageTokens: 1680, grounded: false, model: IMG_NANO_BANANA_3, usageSeen: true } })
    assert.deepEqual(failed(imgNano3Checks(ok)), [])
    const missing = rec({ ...base, generateContent: { imageTokens: null, grounded: false, model: IMG_NANO_BANANA_3, usageSeen: false } })
    assert.ok(failed(imgNano3Checks(missing)).includes('图片输出 token'))
  })

  it('纯矢量 SVG 可以无 IMAGE 明细，但 usage 整个丢失仍失败', () => {
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'svgI2i', svgReq: true, ratioReq: '1:1' }
    const images = [
      { dataUri: null, thumb: null, url: null, w: 0, h: 0, format: 'svg', carrier: 'inline' as const, svg: imgAnalyzeSvgDataUri(svgUri)! },
      png(1000, 1000),
    ]
    const base = { targets, returnedN: 2, images }
    const ok = rec({ ...base, generateContent: { imageTokens: null, grounded: false, model: IMG_NANO_BANANA_3, usageSeen: true } })
    assert.deepEqual(failed(imgNano3Checks(ok)), [])
    const missing = rec({ ...base, generateContent: { imageTokens: null, grounded: false, model: IMG_NANO_BANANA_3, usageSeen: false } })
    assert.ok(failed(imgNano3Checks(missing)).includes('图片输出 token'))
  })

  it('thought 图片计入 usage 时按 2.1 同一口径放宽，超过上限仍失败', () => {
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'default', resolutionTierBaseReq: 2048, resolutionTierLabelReq: '2K' }
    const base = { targets, returnedN: 1, images: [png(2048, 2048)] }
    const ok = rec({ ...base, generateContent: { imageTokens: 3360, grounded: false, thoughtImages: 1 } })
    assert.deepEqual(failed(imgNano3Checks(ok)), [])
    const high = rec({ ...base, generateContent: { imageTokens: 5041, grounded: false, thoughtImages: 1 } })
    assert.ok(failed(imgNano3Checks(high)).includes('图片输出 token'))
    const strict = rec({ ...base, generateContent: { imageTokens: 3360, grounded: false } })
    assert.ok(failed(imgNano3Checks(strict)).includes('图片输出 token'))
    const textThoughtOnly = rec({ ...base, generateContent: { imageTokens: 3360, grounded: false, thoughtSteps: 1 } })
    assert.ok(failed(imgNano3Checks(textThoughtOnly)).includes('图片输出 token'))
  })

  it('图层拆分按返回层数对账；流式必须是真 SSE 聚合', () => {
    const layerTargets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'layers', layerReq: true, resolutionTierBaseReq: 2048, resolutionTierLabelReq: '2K' }
    const realShape = [
      { ...png(2048, 2048, { alphaRatio: 0 }), format: 'jpeg' },
      png(2048, 2048, { alphaRatio: 0.753 }),
      png(2048, 2048, { alphaRatio: 1 }),
      png(2048, 2048, { alphaRatio: 1 }),
    ]
    const layer = rec({
      targets: layerTargets,
      returnedN: 4,
      images: realShape,
      generateContent: { imageTokens: 6720, grounded: false, model: IMG_NANO_BANANA_3 },
    })
    assert.deepEqual(failed(imgNano3Checks(layer)), [])
    const underBilled = rec({ ...layer, generateContent: { imageTokens: 1680, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.ok(failed(imgNano3Checks(underBilled)).includes('图片输出 token'))

    const streamTargets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'stream', stream: true }
    const jsonStream = rec({ targets: streamTargets, returnedN: 1, images: [png()], generateContent: { imageTokens: null, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.ok(failed(imgNano3Checks(jsonStream)).includes('流式输出'))
    const sseStream = rec({ ...jsonStream, generateContent: { imageTokens: null, grounded: false, streamed: true, model: IMG_NANO_BANANA_3 } })
    assert.ok(!failed(imgNano3Checks(sseStream)).includes('流式输出'))
  })
  it('14 参考图请求只统计 image/* inline/file part', () => {
    const parts: Array<Record<string, unknown>> = Array.from({ length: 13 }, (_, i) => ({ inline_data: { mime_type: i % 2 ? 'image/jpeg' : 'image/png', data: 'x' } }))
    parts.push({ inline_data: { mime_type: 'application/pdf', data: 'x' } })
    parts.push({ text: 'x' })
    const base = {
      targets: { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'refs14', refsReq: 14 },
      returnedN: 1,
      images: [png()],
      generateContent: { imageTokens: 1120, inputImageTokens: 14 * 1120, grounded: false, model: IMG_NANO_BANANA_3 },
    }
    const bad = rec({ ...base, sentPreview: JSON.stringify({ contents: [{ parts }] }) })
    assert.ok(failed(imgNano3Checks(bad)).includes('参考图数量'))
    parts[13] = { inline_data: { mime_type: 'image/webp', data: 'x' } }
    const good = rec({ ...base, sentPreview: JSON.stringify({ contents: [{ parts }] }) })
    assert.ok(!failed(imgNano3Checks(good)).includes('参考图数量'))
    const splitContents = rec({ ...base, sentPreview: JSON.stringify({ contents: [{ parts: parts.slice(0, 7) }, { parts: parts.slice(7) }] }) })
    assert.ok(!failed(imgNano3Checks(splitContents)).includes('参考图数量'))
    assert.ok(!failed(imgNano3Checks(good)).includes('参考图输入 token'))
    const dropped = rec({ ...good, generateContent: { ...good.generateContent!, inputImageTokens: 13 * 1120 } })
    assert.ok(failed(imgNano3Checks(dropped)).includes('参考图输入 token'))
    const missing = rec({ ...good, generateContent: { ...good.generateContent!, inputImageTokens: null } })
    assert.ok(failed(imgNano3Checks(missing)).includes('参考图输入 token'))
    const legacy = rec({ ...good, generateContent: { imageTokens: 1120, grounded: false, model: IMG_NANO_BANANA_3 } })
    assert.ok(!failed(imgNano3Checks(legacy)).includes('参考图输入 token'))

    const interactionInput = Array.from({ length: 14 }, () => ({ type: 'image', mime_type: 'image/png', data: 'x' }))
    interactionInput[13] = { type: 'image', mime_type: 'application/pdf', data: 'x' }
    const interactionBase = {
      targets: { nano3: true, nano3Endpoint: 'interactions' as const, nano3Feature: 'refs14', refsReq: 14 },
      returnedN: 1,
      images: [png()],
      sentPreview: JSON.stringify({ input: [{ type: 'text', text: 'x' }, ...interactionInput] }),
      interaction: { id: 'i1', status: 'completed', model: IMG_NANO_BANANA_3, imageTokens: 1120, inputImageTokens: 14 * 1120, usageSeen: true, thoughtSteps: 0, searchSteps: 0 },
    }
    const badInteraction = rec(interactionBase)
    assert.ok(failed(imgNano3Checks(badInteraction)).includes('参考图数量'))
    interactionInput[13] = { type: 'image', mime_type: 'image/webp', data: 'x' }
    const goodInteraction = rec({ ...interactionBase, sentPreview: JSON.stringify({ input: [{ type: 'text', text: 'x' }, ...interactionInput] }) })
    assert.ok(!failed(imgNano3Checks(goodInteraction)).includes('参考图数量'))
  })

  it('v4 迁移重建 SVG/upscale 目标，并保留历史请求里的显式输出 MIME', () => {
    const svgRec = rec({ targets: { nano3: true, svgReq: true, resolutionTierBaseReq: 2048, resolutionTierLabelReq: '2K' } })
    assert.equal((imgNano3MigrationTargets(svgRec) as any).resolutionTierBaseReq, undefined)
    const upscaleBase = { nano3: true, nano3Endpoint: 'generateContent', nano3Feature: 'upscale', formatReq: 'png', resolutionTierBaseReq: 4096, resolutionTierLabelReq: '4K' }
    const defaultMime = rec({ targets: upscaleBase, sentPreview: JSON.stringify({ contents: [{ parts: [] }] }) })
    const defaultTargets = imgNano3MigrationTargets(defaultMime) as any
    assert.equal(defaultTargets.formatReq, 'jpeg')
    assert.equal(defaultTargets.exactW, 2048)
    assert.equal(defaultTargets.exactH, 2048)
    assert.equal(defaultTargets.upscaleTier, '2K')
    assert.equal(defaultTargets.resolutionTierBaseReq, undefined)
    assert.equal(defaultTargets.resolutionTierLabelReq, undefined)
    const explicitBody = { generationConfig: { imageConfig: { imageOutputOptions: { mimeType: 'image/png' } } } }
    const explicitPng = rec({ targets: upscaleBase, sentPreview: JSON.stringify(explicitBody) })
    assert.equal((imgNano3MigrationTargets(explicitPng) as any).formatReq, 'png')
  })

  it('显式 PNG/WebP 不被 opaque 默认 JPEG 覆盖', () => {
    assert.equal((imgNano3Targets({ nano3Feature: 'opaque', imageSize: '2K', outputMime: 'image/webp' }, 'generateContent') as any).formatReq, 'webp')
    const opaqueRec = rec({
      targets: { nano3: true, nano3Endpoint: 'generateContent', nano3Feature: 'opaque', formatReq: 'jpeg' },
      sentPreview: JSON.stringify({ generationConfig: { responseFormat: { image: { mimeType: 'IMAGE_PNG' } } } }),
    })
    assert.equal((imgNano3MigrationTargets(opaqueRec) as any).formatReq, 'png')
  })


  it('出图后按实际层数与 SVG raster token 修正估价，纯矢量是 0 而不是 1', () => {
    const mixedSvgText = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 1200"><g><text>PARIS</text><image href="data:image/png;base64,${pngB64(1024, 1024)}"/><image href="data:image/png;base64,${pngB64(1752, 2336)}"/></g></svg>`
    const mixedSummary = imgAnalyzeSvgDataUri('data:image/svg+xml;base64,' + Buffer.from(mixedSvgText).toString('base64'))!
    assert.equal(mixedSummary.rasterTokens, 2800)
    const price = { usd: 0.0504, cny: 0.3528, tier: '2K', note: '', count: 0 }
    const svgRec = rec({
      targets: { nano3: true, nano3Feature: 'svgT2i' },
      images: [{ dataUri: null, thumb: null, url: null, w: 0, h: 0, format: 'svg', carrier: 'inline', svg: mixedSummary }],
    })
    const corrected = imgNano3CorrectedPrice(price, svgRec)
    assert.equal(corrected.count, 2)
    assert.ok(Math.abs((corrected.outputUsd || 0) - 0.084) < 1e-9)
    assert.ok(Math.abs((corrected.outputCny || 0) - 0.588) < 1e-9)

    const pureRec = rec({
      targets: { nano3: true, nano3Feature: 'svgT2i' },
      images: [{ dataUri: null, thumb: null, url: null, w: 0, h: 0, format: 'svg', carrier: 'inline', svg: imgAnalyzeSvgDataUri(svgUri)! }],
    })
    const pure = imgNano3CorrectedPrice(price, pureRec)
    assert.equal(pure.count, 0)
    assert.equal(pure.outputUsd, 0)

    const layerRec = rec({ targets: { nano3: true, nano3Feature: 'layers' }, returnedN: 4 })
    assert.equal(imgNano3CorrectedPrice({ ...price, count: 0 }, layerRec).count, 4)
  })

})
