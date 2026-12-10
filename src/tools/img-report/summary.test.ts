import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { imgBuildReportSummary, imgClassify, imgExpectedRejected } from './summary.ts'
import type { ImgRecord } from './types.ts'

describe('imgExpectedRejected', () => {
  const base = { expect: 'unsupported' as const, ok: false }
  it('预期不支持的用例被 4xx 明确拒绝才算通过', () => {
    assert.equal(imgExpectedRejected({ ...base, status: 400 }), true)
    assert.equal(imgExpectedRejected({ ...base, status: 422 }), true)
  })
  it('鉴权 / 超时 / 限流 / 5xx / 网络错误仍是请求异常', () => {
    for (const status of [401, 403, 408, 429, 500, 503, 0]) assert.equal(imgExpectedRejected({ ...base, status }), false)
  })
  it('2xx（真出图）与没有 expect 的用例走正常校验', () => {
    assert.equal(imgExpectedRejected({ expect: 'unsupported', ok: true, status: 200 }), false)
    assert.equal(imgExpectedRejected({ ok: false, status: 400 }), false)
  })
  it('拒绝已经发生但错误体未通过时，整条记未通过', () => {
    const rec = {
      apiType: 'minimax',
      expect: 'unsupported',
      ok: false,
      status: 400,
      targets: { strictReject: true, expectedHttp: 400 },
      checks: [{ name: '参数', target: 'HTTP 400 拒绝', actual: 'HTTP 400 已拒绝', pass: true }, { name: '错误.type', target: 'bad_request_error', actual: 'invalid_request_error', pass: false }],
    } as Pick<ImgRecord, 'apiType' | 'expect' | 'ok' | 'status' | 'targets' | 'checks'>
    assert.equal(imgClassify(rec as ImgRecord), 'fail')
    assert.equal(imgClassify({ ...rec, checks: rec.checks.map(item => ({ ...item, pass: true })) } as ImgRecord), 'pass')
    assert.equal(imgClassify({ ...rec, status: 402, checks: [] } as ImgRecord), 'error')
    assert.equal(imgClassify({
      ...rec,
      status: 200,
      targets: { ...rec.targets, contextIr: true },
      checks: [{ name: '参数', target: 'HTTP 400 拒绝', actual: 'HTTP 200', pass: false }],
    } as ImgRecord), 'fail')
    assert.equal(imgClassify({ ...rec, status: 200, checks: [] } as ImgRecord), 'error')
    assert.equal(imgClassify({ ...rec, status: 500, checks: [] } as ImgRecord), 'error')
  })
})


describe('Nano 3 能力矩阵归类', () => {
  it('透明/蒙版/分割/upscale/SVG 的实际 check 名进入自己的能力行', () => {
    const rec = {
      id: 'r', time: 1, caseName: 'x', caseDesc: '', channelName: 'c', apiType: 'gemini', model: 'gemini-nano-banana-3', prompt: '', targets: {}, useRef: false, refThumbs: [], price: null,
      status: 200, respHeaders: {}, reqId: '', sentPreview: '{}', ok: true, error: null, rawSnippet: '{}', images: [], returnedN: 1, durationMs: 1,
      checks: [
        { name: '透明像素', target: 'alpha ≥ 1%', actual: '20%', pass: true },
        { name: 'Layer 0 背景', target: 'alpha ≤ 1%', actual: '0%', pass: true },
        { name: '前景层透明', target: '每层 alpha ≥ 1%', actual: '50%', pass: true },
        { name: 'base/mask 标注', target: '1×BASE_IMAGE + 1×PNG MASK', actual: 'ok', pass: true },
        { name: '抠图输出', target: '1 张透明 PNG', actual: 'ok', pass: true },
        { name: '分割输出', target: '1 张同画布图', actual: 'ok', pass: true },
        { name: 'image-only input', target: '只含图片', actual: 'ok', pass: true },
        { name: 'Output resolution', target: '2048×2048', actual: '2048×2048', pass: true },
        { name: 'SVG 结构', target: '<svg> + <text> + <g>', actual: 'ok', pass: true },
        { name: '参考图数量', target: '请求含 14 张且被接受', actual: '14 张', pass: true },
        { name: '参考图输入 token', target: '14×1120=15680', actual: '15680', pass: true },
      ],
    } as ImgRecord
    const keys = imgBuildReportSummary([rec]).capabilities.map(x => x.key)
    for (const key of ['alpha', 'mask', 'dense', 'upscale', 'svg', 'refs']) assert.ok(keys.includes(key), `${key} 缺失`)
  })
})
