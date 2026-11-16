import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { imgClassify, imgExpectedRejected } from './summary.ts'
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
