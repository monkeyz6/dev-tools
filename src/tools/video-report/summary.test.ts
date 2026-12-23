import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { videoBuildReportSummary } from './summary.ts'
import type { VideoCheck, VideoRecord } from './types.ts'

function rec(checks: VideoCheck[], over: Partial<VideoRecord> = {}): VideoRecord {
  return {
    id: 'r1', time: 1, caseName: '素材登记 · 宽度过小', caseDesc: '', channelName: 'ch', model: 'm', prompt: '',
    kind: 'material-asset-error', expect: 'reject', testMaterials: true, targets: {}, skippedRoles: [],
    status: 400, respHeaders: {}, reqId: '', sentPreview: '', ok: true, error: null, rawSnippet: '',
    taskId: null, taskStatus: null, pollCount: 0, videoUrl: null, probe: null, usage: null,
    durationMs: 1, checks, pollLog: [],
    ...over,
  }
}

function pass(name: string): VideoCheck {
  return { name, target: 't', actual: 'a', pass: true }
}

function fail(name: string): VideoCheck {
  return { name, target: 't', actual: 'a', pass: false }
}

const PASSTHROUGH_NAMES = ['HTTP 状态', '错误位置', '错误 Code', '错误 Message', '素材未创建']

function capRow(records: VideoRecord[], key: string) {
  return videoBuildReportSummary(records).capabilities.find(c => c.key === key)
}

describe('videoBuildReportSummary 能力矩阵归类', () => {
  it('错误透传五项全进 passthrough，不污染素材登记', () => {
    const records = [rec([pass('预期拒绝'), ...PASSTHROUGH_NAMES.map(pass)])]
    const summary = videoBuildReportSummary(records)
    const pt = capRow(records, 'passthrough')
    assert.ok(pt, '应有 passthrough 行')
    assert.equal(pt.passedCases, 1)
    assert.equal(pt.totalCases, 1)
    assert.equal(pt.level, 'ok')
    assert.equal(summary.capabilities.some(c => c.key === 'material'), false)
    assert.equal(capRow(records, 'reject')?.level, 'ok')
  })

  it('泄漏素材（素材未创建失败）打红 passthrough 而不是素材登记', () => {
    const checks = [fail('预期拒绝'), pass('HTTP 状态'), pass('错误位置'), pass('错误 Code'), pass('错误 Message'), fail('素材未创建')]
    const records = [rec(checks, { ok: false, targets: { mgmtProduced: true } })]
    const summary = videoBuildReportSummary(records)
    const pt = capRow(records, 'passthrough')
    assert.ok(pt)
    // 同一用例内同一能力任一项没过就算这个用例没支持住：单条记录即 0/1
    assert.equal(pt.level, 'fail')
    assert.equal(summary.capabilities.some(c => c.key === 'material'), false)
  })

  it('Code 不透传时 passthrough 不为 ok，矩阵不会全绿', () => {
    const checks = [pass('预期拒绝'), pass('HTTP 状态'), pass('错误位置'), fail('错误 Code'), pass('错误 Message'), pass('素材未创建')]
    const pt = capRow([rec(checks)], 'passthrough')
    assert.ok(pt)
    assert.notEqual(pt.level, 'ok')
  })

  it('HappyWan 缺错误体时拒绝能力不算通过', () => {
    const row = capRow([rec([pass('预期拒绝'), fail('错误体')], { kind: 't2v', apiType: 'happywan' })], 'reject')
    assert.ok(row)
    assert.equal(row.level, 'fail')
    assert.equal(row.passedCases, 0)
  })

  it('取消接口单独成一行能力', () => {
    const records = [rec([pass('请求成功'), pass('任务 id'), fail('取消接口')], { kind: 'task-cancel', apiType: 'happywan', expect: 'success' })]
    const row = capRow(records, 'cancel')
    assert.equal(row?.label, '取消任务')
    assert.equal(row?.level, 'fail')
    assert.equal(capRow(records, 'task'), undefined)
    const badId = [rec([pass('请求成功'), fail('任务 id'), pass('取消接口')], { kind: 'task-cancel', apiType: 'happywan', expect: 'success' })]
    assert.equal(capRow(badId, 'task')?.level, 'fail')
    const errored = [rec([pass('请求成功'), fail('取消接口')], { kind: 'task-cancel', apiType: 'happywan', expect: 'success', ok: false })]
    assert.equal(capRow(errored, 'cancel'), undefined)
  })

  it('素材登记的素材前缀校验仍归 material', () => {
    const records = [rec([pass('素材登记'), pass('素材 Action')], { kind: 'material-assets', expect: 'success' })]
    const summary = videoBuildReportSummary(records)
    assert.equal(capRow(records, 'material')?.level, 'ok')
    assert.equal(summary.capabilities.some(c => c.key === 'passthrough'), false)
  })
})
