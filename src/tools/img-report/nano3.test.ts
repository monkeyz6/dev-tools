import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  IMG_NANO_BANANA_3,
  imgAnalyzeSvgDataUri,
  imgIsNanoBanana3Model,
  imgNano3Checks,
  imgNano3RejectChecks,
  imgNano3Targets,
} from './nano3.ts'
import type { ImgRecord } from './types.ts'

const png = (w = 2048, h = 2048, extra: Record<string, unknown> = {}) => ({ dataUri: null, thumb: null, url: null, w, h, format: 'png', carrier: 'inline' as const, ...extra })
const svgText = '<svg xmlns="http://www.w3.org/2000/svg"><g><text>PARIS</text><rect width="1" height="1"/></g></svg>'
const svgUri = 'data:image/svg+xml;base64,' + Buffer.from(svgText).toString('base64')

function rec(overrides: Partial<ImgRecord>): ImgRecord {
  return {
    id: 'r1', time: 1, caseName: 'x', caseDesc: '', channelName: 'c', apiType: 'gemini', model: IMG_NANO_BANANA_3,
    prompt: '', targets: {}, useRef: false, refThumbs: [], price: null, status: 200, respHeaders: {}, reqId: '', sentPreview: '',
    ok: true, error: null, rawSnippet: '{}', images: [], returnedN: 0, durationMs: 1, checks: [],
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
      exactW: 2048, exactH: 2048, upscaleTier: '2K', formatReq: 'png',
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
    const good = imgNano3RejectChecks(400, JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'bad combination' } }), '透明 + JPEG')
    assert.deepEqual(failed(good), [])
    const wrong = imgNano3RejectChecks(422, JSON.stringify({ error: { code: 422, status: 'FAILED_PRECONDITION' } }), '透明 + JPEG')
    assert.deepEqual(failed(wrong), ['透明 + JPEG', '错误体 code', '错误体 status', '错误体 message'])
  })
})

describe('nano3 正向专项校验', () => {
  it('SVG 用例要求一份结构合格的 SVG 加一份 PNG preview', () => {
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'svgT2i', svgReq: true, resolutionTierBaseReq: 2048, resolutionTierLabelReq: '2K', ratioReq: '3:4' }
    const r = rec({ targets, returnedN: 2, images: [
      { dataUri: null, thumb: null, url: null, w: 0, h: 0, format: 'svg', carrier: 'inline', svg: imgAnalyzeSvgDataUri(svgUri)! },
      png(1856, 2474),
    ], generateContent: { imageTokens: 1680, grounded: false } })
    assert.deepEqual(failed(imgNano3Checks(r)), [])
    const onlySvg = rec({ ...r, returnedN: 1, images: [r.images[0]] })
    assert.ok(failed(imgNano3Checks(onlySvg)).includes('SVG 输出配对'))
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
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'upscale', exactW: 2048, exactH: 2048, upscaleTier: '2K', formatReq: 'png' }
    const sentPreview = JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: 'image/jpeg', data: 'xx' } }] }] })
    const r = rec({ targets, sentPreview, returnedN: 1, images: [png(2048, 2048)], generateContent: { imageTokens: 1680, grounded: false } })
    assert.deepEqual(failed(imgNano3Checks(r)), [])
    const small = rec({ ...r, images: [png(1024, 1024)] })
    assert.ok(failed(imgNano3Checks(small)).includes('精确尺寸'))
    const wrongTokens = rec({ ...r, generateContent: { imageTokens: 3780, grounded: false } })
    assert.ok(failed(imgNano3Checks(wrongTokens)).includes('图片输出 token'))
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
    const badReq = rec({ ...r, sentPreview: sentPreview.replace('MASK', 'BASE_IMAGE') })
    assert.ok(failed(imgNano3Checks(badReq)).includes('base/mask 标注'))
  })

  it('thought 图片计入 usage 时按 2.1 同一口径放宽，超过上限仍失败', () => {
    const targets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'default', resolutionTierBaseReq: 2048, resolutionTierLabelReq: '2K' }
    const base = { targets, returnedN: 1, images: [png(2048, 2048)] }
    const ok = rec({ ...base, generateContent: { imageTokens: 3360, grounded: false, thoughtSteps: 1 } })
    assert.deepEqual(failed(imgNano3Checks(ok)), [])
    const high = rec({ ...base, generateContent: { imageTokens: 5041, grounded: false, thoughtSteps: 1 } })
    assert.ok(failed(imgNano3Checks(high)).includes('图片输出 token'))
    const strict = rec({ ...base, generateContent: { imageTokens: 3360, grounded: false } })
    assert.ok(failed(imgNano3Checks(strict)).includes('图片输出 token'))
  })

  it('图层拆分 token 只记 info；流式必须是真 SSE 聚合', () => {
    const layer = rec({
      targets: { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'layers', layerReq: true, resolutionTierBaseReq: 2048, resolutionTierLabelReq: '2K' },
      returnedN: 3,
      images: [png(2048, 2048, { alphaRatio: 0 }), png(2048, 2048, { alphaRatio: 0.4 }), png(2048, 2048, { alphaRatio: 0.4 })],
      generateContent: { imageTokens: 1680, grounded: false },
    })
    const token = imgNano3Checks(layer).find(x => x.name === '图片输出 token')
    assert.equal(token?.pass, true)
    assert.equal(token?.info, true)

    const streamTargets = { nano3: true, nano3Endpoint: 'generateContent' as const, nano3Feature: 'stream', stream: true }
    const jsonStream = rec({ targets: streamTargets, returnedN: 1, images: [png()], generateContent: { imageTokens: null, grounded: false } })
    assert.ok(failed(imgNano3Checks(jsonStream)).includes('流式输出'))
    const sseStream = rec({ ...jsonStream, generateContent: { imageTokens: null, grounded: false, streamed: true } })
    assert.ok(!failed(imgNano3Checks(sseStream)).includes('流式输出'))
  })
})
