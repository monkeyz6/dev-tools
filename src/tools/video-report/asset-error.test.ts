import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { videoAssetErrorChecks, type VideoAssetErrorInput } from './asset-error.ts'
import type { VideoCheck } from './types.ts'

const EXPECTED = { code: 'InvalidParameter.WidthTooSmall', messageIncludes: 'between 300px and 6000px' }

function officialErrorBody(over: Record<string, unknown> = {}) {
  return {
    ResponseMetadata: {
      RequestId: '202610270755083823216198268d9d6GOkb8JCs',
      Action: 'CreateAsset',
      Version: '2024-01-01',
      Service: 'ark',
      Region: 'cn-beijing',
      Error: {
        Code: 'InvalidParameter.WidthTooSmall',
        Message: 'Width must be between 300px and 6000px.',
        Data: null,
        ...((over.Error as Record<string, unknown>) || {}),
      },
      ...over,
    },
  }
}

function input(over: Partial<VideoAssetErrorInput> = {}): VideoAssetErrorInput {
  return {
    status: 400,
    requestBody: { GroupId: 'group-1', Name: '', URL: 'https://tos.daerai.com/uploads/1791206938824.png', AssetType: 'Image' },
    createJson: officialErrorBody(),
    expected: EXPECTED,
    ...over,
  }
}

function byName(checks: VideoCheck[], name: string): VideoCheck {
  const found = checks.find(c => c.name === name)
  if (!found) throw new Error(`缺少校验项 ${name}`)
  return found
}

describe('videoAssetErrorChecks', () => {
  it('官方形状全部通过', () => {
    const checks = videoAssetErrorChecks(input())
    assert.ok(checks.every(c => c.pass), JSON.stringify(checks.filter(c => !c.pass)))
    assert.ok(!byName(checks, '请求ID').info)
  })

  it('Code 被改写或丢失时错误 Code 未通过，大小写不同也不过', () => {
    const renamed = videoAssetErrorChecks(input({ createJson: officialErrorBody({ Error: { Code: 'InvalidParameter' } }) }))
    assert.equal(byName(renamed, '错误 Code').pass, false)
    assert.equal(byName(renamed, '错误 Code').actual, 'InvalidParameter')
    const lower = videoAssetErrorChecks(input({ createJson: officialErrorBody({ Error: { Code: 'invalidparameter.widthtoosmall' } }) }))
    assert.equal(byName(lower, '错误 Code').pass, false)
  })

  it('Message 缺关键片段或为空时未通过，带前后缀可以通过', () => {
    const translated = videoAssetErrorChecks(input({ createJson: officialErrorBody({ Error: { Message: '宽度不合法' } }) }))
    assert.equal(byName(translated, '错误 Message').pass, false)
    const empty = videoAssetErrorChecks(input({ createJson: officialErrorBody({ Error: { Message: '' } }) }))
    assert.equal(byName(empty, '错误 Message').pass, false)
    const wrapped = videoAssetErrorChecks(input({ createJson: officialErrorBody({ Error: { Message: 'upstream: Width must be between 300px and 6000px. (req abc)' } }) }))
    assert.equal(byName(wrapped, '错误 Message').pass, true)
  })

  it('HTTP 200 带正确错误体时 HTTP 状态未通过，Code / Message 仍通过', () => {
    const checks = videoAssetErrorChecks(input({ status: 200 }))
    assert.equal(byName(checks, 'HTTP 状态').pass, false)
    assert.equal(byName(checks, '错误 Code').pass, true)
    assert.equal(byName(checks, '错误 Message').pass, true)
  })

  it('OpenAI 风格错误体错误位置未通过，且 Code / Message 也不计', () => {
    const openAiStyle = { error: { code: 'InvalidParameter.WidthTooSmall', message: 'Width must be between 300px and 6000px.' } }
    const checks = videoAssetErrorChecks(input({ createJson: openAiStyle }))
    assert.equal(byName(checks, '错误位置').pass, false)
    assert.equal(byName(checks, '错误位置').actual, '顶层 error（OpenAI 风格，未透传）')
    assert.equal(byName(checks, '错误 Code').pass, false)
    assert.equal(byName(checks, '错误 Message').pass, false)
  })

  it('建出素材（网关吞掉错误）时素材未创建未通过并显示 Id', () => {
    const created = {
      ResponseMetadata: { RequestId: 'req-1', Action: 'CreateAsset', Version: '2024-01-01' },
      Result: { Id: 'asset-leak-1' },
    }
    const checks = videoAssetErrorChecks(input({ status: 200, createJson: created }))
    const row = byName(checks, '素材未创建')
    assert.equal(row.pass, false)
    assert.equal(row.actual, '建出了素材 asset-leak-1')
  })

  it('响应解析失败（非 JSON）时各项合理失败', () => {
    const checks = videoAssetErrorChecks(input({ createJson: null }))
    assert.equal(byName(checks, '错误位置').pass, false)
    assert.equal(byName(checks, '错误位置').actual, '无')
    assert.equal(byName(checks, '错误 Code').pass, false)
    assert.equal(byName(checks, '错误 Message').pass, false)
    assert.equal(byName(checks, '素材未创建').pass, true)
    assert.equal(byName(checks, '请求ID').info, true)
  })

  it('HTTP 500 / 无响应时 HTTP 状态未通过', () => {
    assert.equal(byName(videoAssetErrorChecks(input({ status: 500 })), 'HTTP 状态').pass, false)
    const silent = videoAssetErrorChecks(input({ status: 0, createJson: null }))
    assert.equal(byName(silent, 'HTTP 状态').pass, false)
    assert.equal(byName(silent, 'HTTP 状态').actual, '无响应')
  })

  it('错误体缺 RequestId 时请求ID 记 info 不算未通过', () => {
    const body = officialErrorBody()
    delete (body.ResponseMetadata as { RequestId?: string }).RequestId
    const checks = videoAssetErrorChecks(input({ createJson: body }))
    const row = byName(checks, '请求ID')
    assert.equal(row.pass, true)
    assert.equal(row.info, true)
    assert.equal(row.actual, '无')
  })
})
