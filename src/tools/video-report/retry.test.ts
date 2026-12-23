import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { videoCanReprobe, videoCanRequery, videoReprobeSrc, videoRetryAction, videoRetrySort, videoRetryTargets, videoRetryWithCleanup } from './retry.ts'
import type { VideoRetryCase } from './retry.ts'
import type { VideoCaseKind, VideoRecord } from './types.ts'

function rec(partial: Partial<Pick<VideoRecord, 'taskId' | 'taskStatus' | 'kind' | 'videoUrl'>>): Pick<VideoRecord, 'taskId' | 'taskStatus' | 'kind' | 'videoUrl'> {
  return {
    taskId: null,
    taskStatus: null,
    kind: 't2v',
    videoUrl: null,
    ...partial,
  }
}

function cse(partial: Partial<VideoRetryCase> & Pick<VideoRetryCase, 'kind' | 'status'>): VideoRetryCase {
  return {
    selected: true,
    def: { expect: 'success' },
    result: null,
    ...partial,
  }
}

describe('videoCanRequery', () => {
  it('没有 taskId 或素材类不能查', () => {
    assert.equal(videoCanRequery(rec({})), false)
    assert.equal(videoCanRequery(rec({ taskId: 'g1', kind: 'material-group' })), false)
    assert.equal(videoCanRequery(rec({ taskId: 'a1', kind: 'material-assets' })), false)
    assert.equal(videoCanRequery(rec({ taskId: 'a2', kind: 'material-asset-empty-name' })), false)
  })

  it('取消任务用例不能重试查询，也不重新识别成片', () => {
    assert.equal(videoCanRequery(rec({ taskId: 't1', taskStatus: 'running', kind: 'task-cancel' })), false)
    assert.equal(videoCanReprobe({ kind: 'task-cancel', videoUrl: 'https://cdn.example/v.mp4', probe: null, targets: {}, ok: false, checks: [] }), false)
  })

  it('任务 failed 不能查，succeeded 且已有 video_url 也不能查', () => {
    assert.equal(videoCanRequery(rec({ taskId: 't1', taskStatus: 'failed' })), false)
    assert.equal(videoCanRequery(rec({ taskId: 't1', taskStatus: 'succeeded', videoUrl: 'https://cdn.example/v.mp4' })), false)
    assert.equal(videoCanRequery(rec({ taskId: 'v1_1', taskStatus: 'completed', videoUrl: 'https://cdn.example/v.mp4' })), false)
    assert.equal(videoCanRequery(rec({ taskId: 'v1_1', taskStatus: 'cancelled' })), false)
    assert.equal(videoCanRequery(rec({ taskId: 't1', taskStatus: 'unknown' })), false)
  })

  it('有 taskId 且未终态，或 succeeded 但缺 video_url，可以查', () => {
    assert.equal(videoCanRequery(rec({ taskId: 't1', taskStatus: 'queued' })), true)
    assert.equal(videoCanRequery(rec({ taskId: 't1', taskStatus: 'running' })), true)
    assert.equal(videoCanRequery(rec({ taskId: 't1', taskStatus: 'succeeded' })), true)
  })

  it('Context-IR 已拿到增强提示词不再查', () => {
    assert.equal(videoCanRequery({ taskId: 't1', taskStatus: 'succeeded', kind: 'context-ir', videoUrl: null, targets: { enhancedPrompt: 'expanded' } }), false)
    assert.equal(videoCanRequery({ taskId: 't1', taskStatus: 'succeeded', kind: 'context-ir', videoUrl: null }), true)
  })

  it('Kling 管理类不能重查，omni-ref 是正常视频 kind', () => {
    assert.equal(videoCanRequery(rec({ taskId: 't1', taskStatus: 'queued', kind: 'kling-voice-create' })), false)
    assert.equal(videoCanRequery(rec({ taskId: 't1', taskStatus: 'succeeded', kind: 'kling-element-create' })), false)
    assert.equal(videoCanRequery(rec({ taskId: 't1', taskStatus: 'queued', kind: 'kling-delete-elements' })), false)
    assert.equal(videoCanRequery(rec({ taskId: 't1', taskStatus: 'queued', kind: 'kling-omni-ref' })), true)
    assert.equal(videoRetryAction(rec({ taskId: 't1', taskStatus: 'queued', kind: 'kling-voice-create' })), 'resubmit')
  })
})

describe('videoReprobeSrc', () => {
  it('优先 http outputUri，其次 http / blob videoUrl', () => {
    assert.equal(videoReprobeSrc({ videoUrl: 'blob:http://localhost/1', targets: { outputUri: 'https://cdn.example/v.mp4' } }), 'https://cdn.example/v.mp4')
    assert.equal(videoReprobeSrc({ videoUrl: 'https://cdn.example/v.mp4', targets: {} }), 'https://cdn.example/v.mp4')
    assert.equal(videoReprobeSrc({ videoUrl: 'blob:http://localhost/1', targets: {} }), 'blob:http://localhost/1')
    assert.equal(videoReprobeSrc({ videoUrl: null, targets: {} }), null)
  })
})

describe('videoCanReprobe', () => {
  const probe = { w: 1080, h: 1080, duration: 5 }
  it('没读到元数据可以再探，素材类或已通过不能', () => {
    assert.equal(videoCanReprobe({ kind: 't2v', videoUrl: 'https://cdn.example/v.mp4', probe: null, targets: {}, ok: true, checks: [] }), true)
    assert.equal(videoCanReprobe({ kind: 't2v', videoUrl: 'blob:http://localhost/1', probe: null, targets: {}, ok: true, checks: [] }), true)
    assert.equal(videoCanReprobe({ kind: 't2v', videoUrl: 'blob:http://localhost/1', probe: null, targets: { outputUri: 'https://cdn.example/v.mp4' }, ok: true, checks: [] }), true)
    assert.equal(videoCanReprobe({ kind: 't2v', videoUrl: 'https://cdn.example/v.mp4', probe, targets: {}, ok: true, checks: [] }), false)
    assert.equal(videoCanReprobe({ kind: 't2v', videoUrl: 'https://cdn.example/v.mp4', probe, targets: {}, ok: true, checks: [{ name: '分辨率', target: '1080p', actual: '最近 720p', pass: true }] }), false)
    assert.equal(videoCanReprobe({ kind: 'material-group', videoUrl: 'https://cdn.example/v.mp4', probe: null, targets: {}, ok: true, checks: [] }), false)
    assert.equal(videoCanReprobe({ kind: 'material-asset-empty-name', videoUrl: 'https://cdn.example/v.mp4', probe: null, targets: {}, ok: true, checks: [] }), false)
    assert.equal(videoCanReprobe({ kind: 'kling-voice-create', videoUrl: 'https://cdn.example/v.mp4', probe: null, targets: {}, ok: true, checks: [] }), false)
    assert.equal(videoCanReprobe({ kind: 'kling-delete-voices', videoUrl: null, probe: null, targets: {}, ok: true, checks: [] }), false)
    assert.equal(videoCanReprobe({ kind: 't2v', videoUrl: null, probe: null, targets: {}, ok: true, checks: [] }), false)
  })

  it('历史未通过（已有元数据但校验红）也可以重新识别', () => {
    assert.equal(videoCanReprobe({
      kind: 't2v', videoUrl: 'https://cdn.example/v.mp4', probe, targets: {}, ok: true,
      checks: [{ name: '分辨率', target: '1080p', actual: '最近 720p', pass: false }],
    }), true)
    assert.equal(videoCanReprobe({
      kind: 't2v', videoUrl: null, probe, targets: {}, ok: true,
      checks: [{ name: '分辨率', target: '1080p', actual: '最近 720p', pass: false }],
    }), true)
    assert.equal(videoCanReprobe({ kind: 't2v', videoUrl: 'https://cdn.example/v.mp4', probe, targets: {}, ok: false, checks: [] }), true)
  })
})

describe('videoRetryAction', () => {
  it('能查走 requery，否则 resubmit', () => {
    assert.equal(videoRetryAction(null), 'resubmit')
    assert.equal(videoRetryAction(rec({ taskId: null })), 'resubmit')
    assert.equal(videoRetryAction(rec({ taskId: 't1', taskStatus: 'failed' })), 'resubmit')
    assert.equal(videoRetryAction(rec({ taskId: 't1', taskStatus: 'queued' })), 'requery')
  })
})

describe('videoRetryTargets', () => {
  it('只收已勾选且 status=error，按素材 → 普通 → 拒绝排序', () => {
    const rejectErr = cse({ kind: 't2v', status: 'error', def: { expect: 'reject' }, result: rec({}) })
    const assetsErr = cse({ kind: 'material-assets', status: 'error' })
    const pass = cse({ kind: 't2v', status: 'pass' })
    const fail = cse({ kind: 't2v', status: 'fail' })
    const idleSel = cse({ kind: 't2v', status: 'idle' })
    const errorUnsel = cse({ kind: 't2v', status: 'error', selected: false })
    const t2vErr = cse({ kind: 't2v', status: 'error', result: rec({ taskId: 't1', taskStatus: 'queued' }) })
    const groupErr = cse({ kind: 'material-group', status: 'error' })

    const got = videoRetryTargets([rejectErr, assetsErr, pass, fail, idleSel, errorUnsel, t2vErr, groupErr])
    assert.deepEqual(got.map(c => c.kind + ':' + c.def.expect), [
      'material-group:success',
      'material-assets:success',
      't2v:success',
      't2v:reject',
    ])
    assert.equal(got[2], t2vErr)
  })

  it('记了 mgmtProduced 的拒绝用例不进重试名单：那是「未被拒绝」判分结果不是请求错误', () => {
    const produced = cse({ kind: 'kling-voice-create', status: 'error', def: { expect: 'reject' }, result: { ...rec({}), targets: { mgmtProduced: true } } })
    const err = cse({ kind: 'kling-voice-create', status: 'error', result: rec({ taskId: 't1' }) })
    const got = videoRetryTargets([produced, err])
    assert.deepEqual(got, [err])
  })
})

describe('videoRetrySort', () => {
  it('与批量运行同一套 rank', () => {
    const list = videoRetrySort([
      cse({ kind: 't2v', status: 'idle', def: { expect: 'reject' } }),
      cse({ kind: 't2v', status: 'idle' }),
      cse({ kind: 'material-group', status: 'idle' }),
      cse({ kind: 'material-assets', status: 'idle' }),
      cse({ kind: 'material-asset-empty-name', status: 'idle' }),
    ])
    assert.deepEqual(list.map(c => c.kind), ['material-group', 'material-assets', 'material-asset-empty-name', 't2v', 't2v'])
    assert.equal(list[4].def.expect, 'reject')
  })

  it('Kling 管理删除排在拒绝之后（主体 rank 4、音色 rank 5）', () => {
    const list = videoRetrySort([
      cse({ kind: 'kling-delete-voices', status: 'idle' }),
      cse({ kind: 'kling-delete-elements', status: 'idle' }),
      cse({ kind: 'kling-voice-create', status: 'idle', def: { expect: 'reject' } }),
      cse({ kind: 'kling-element-create', status: 'idle' }),
      cse({ kind: 't2v', status: 'idle', def: { expect: 'reject' } }),
      cse({ kind: 't2v', status: 'idle' }),
    ])
    assert.deepEqual(list.map(c => c.kind), [
      'kling-element-create', 't2v', 'kling-voice-create', 't2v', 'kling-delete-elements', 'kling-delete-voices',
    ])
    // 两个拒绝保持原列表顺序：voice 在前 t2v 在后
    assert.equal(list[2].def.expect, 'reject')
    assert.equal(list[3].def.expect, 'reject')
  })
})

describe('videoRetryWithCleanup', () => {
  const k = (id: string, kind: VideoCaseKind) => ({ id, kind, def: { expect: 'success' } })

  it('重试名单里有管理创建用例时，把清理用例挂在最后（不管勾选与状态）', () => {
    const create = k('kling:voice-create', 'kling-voice-create')
    const delEl = k('kling:delete-elements', 'kling-delete-elements')
    const delVo = k('kling:delete-voices', 'kling-delete-voices')
    const got = videoRetryWithCleanup([create], [create, delEl, delVo])
    assert.deepEqual(got.map(c => c.id), ['kling:voice-create', 'kling:delete-elements', 'kling:delete-voices'])
    // 主体创建也触发
    const got2 = videoRetryWithCleanup([k('kling:element-image', 'kling-element-create')], [delEl, delVo])
    assert.deepEqual(got2.map(c => c.id), ['kling:element-image', 'kling:delete-elements', 'kling:delete-voices'])
  })

  it('不带管理创建、清理已在名单里、或表里没有清理用例时原样返回', () => {
    const t2v = k('kling:t2v-720p', 't2v')
    assert.deepEqual(videoRetryWithCleanup([t2v], [t2v, k('kling:delete-voices', 'kling-delete-voices')]), [t2v])
    // 清理已在重试名单里不重复加
    const create = k('kling:voice-create', 'kling-voice-create')
    const delVo = k('kling:delete-voices', 'kling-delete-voices')
    assert.deepEqual(
      videoRetryWithCleanup([create, delVo], [create, delVo]).map(c => c.id),
      ['kling:voice-create', 'kling:delete-voices'],
    )
    // 列表里没有清理用例（Flash 下被隐藏）也不硬塞
    assert.deepEqual(videoRetryWithCleanup([create], [create]), [create])
    // 列表类不算创建，不触发
    const vlist = k('kling:voice-list', 'kling-voice-list')
    assert.deepEqual(videoRetryWithCleanup([vlist], [vlist, delVo]), [vlist])
  })

  it('名单里已有「删除音色」时，补上的「删除主体」仍排在它前面', () => {
    const create = k('kling:voice-create', 'kling-voice-create')
    const delEl = k('kling:delete-elements', 'kling-delete-elements')
    const delVo = k('kling:delete-voices', 'kling-delete-voices')
    assert.deepEqual(
      videoRetryWithCleanup([create, delVo], [create, delVo, delEl]).map(c => c.id),
      ['kling:voice-create', 'kling:delete-elements', 'kling:delete-voices'],
    )
  })
})
