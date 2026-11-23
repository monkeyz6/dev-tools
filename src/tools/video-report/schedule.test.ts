import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { videoScheduleDeps } from './schedule.ts'
import type { VideoCaseKind } from './types.ts'

function cse(id: string, kind: VideoCaseKind = 't2v', expect = 'success') {
  return { kind, def: { id, expect } }
}

describe('videoScheduleDeps', () => {
  it('素材登记（含不传 Name）等素材组；查询/列表等素材登记', () => {
    const list = [
      cse('material-group', 'material-group'),
      cse('material-assets', 'material-assets'),
      cse('material-asset-empty-name', 'material-asset-empty-name'),
      cse('material-asset-get', 'material-asset-get'),
      cse('material-asset-list', 'material-asset-list'),
    ]
    const deps = videoScheduleDeps(list, { materials: true })
    assert.deepEqual(deps[0], [])
    assert.deepEqual(deps[1], [0])
    assert.deepEqual(deps[2], [0])
    assert.deepEqual(deps[3], [1])
    assert.deepEqual(deps[4], [1])
  })

  it('素材库开：带素材位的用例等素材登记；文生 / 拒绝首帧不等', () => {
    const list = [
      cse('material-group', 'material-group'),
      cse('material-assets', 'material-assets'),
      cse('t2v-required', 't2v'),
      cse('i2v-first', 'i2v'),
      cse('i2v-frames', 'i2v-frames'),
      cse('ref-omni', 'ref-omni'),
      cse('reject-face', 'i2v-reject', 'reject'),
    ]
    const deps = videoScheduleDeps(list, { materials: true })
    assert.deepEqual(deps[2], [])
    assert.deepEqual(deps[3], [1])
    assert.deepEqual(deps[4], [1])
    assert.deepEqual(deps[5], [1])
    assert.deepEqual(deps[6], [])
  })

  it('素材库关：媒体用例不等素材登记（仍会按缺素材自行报错）', () => {
    const list = [cse('i2v-first', 'i2v'), cse('ref-omni', 'ref-omni')]
    assert.deepEqual(videoScheduleDeps(list, { materials: false }), [[], []])
  })

  it('样片转正式等样片；样片不在批内则不等', () => {
    const withDraft = videoScheduleDeps([
      cse('draft-480p', 't2v'),
      cse('t2v-required', 't2v'),
      cse('draft-final', 'draft-final'),
    ], { materials: false })
    assert.deepEqual(withDraft[2], [0])
    assert.deepEqual(withDraft[1], [])
    const solo = videoScheduleDeps([cse('t2v-required'), cse('draft-final', 'draft-final')], { materials: false })
    assert.deepEqual(solo[1], [])
  })

  it('MiniMax 再生成等源任务；源任务不在批内则不等', () => {
    const list = [
      cse('minimax:t2v-768p', 't2v'),
      cse('minimax:t2v-2k', 't2v'),
      cse('minimax:regen-task', 'regen-task'),
      cse('minimax:regen-video', 'regen-video'),
    ]
    const deps = videoScheduleDeps(list, { materials: false })
    assert.deepEqual(deps[2], [0])
    assert.deepEqual(deps[3], [0])
    const missing = videoScheduleDeps([cse('minimax:regen-task', 'regen-task')], { materials: false })
    assert.deepEqual(missing[0], [])
  })

  it('Omni 编辑等所有更早的正向生成；延长再等编辑', () => {
    const list = [
      cse('google-omni:t2v-required', 't2v'),
      cse('google-omni:i2v-first', 'i2v'),
      cse('google-omni:reject-ratio', 't2v', 'reject'),
      cse('google-omni:edit', 't2v'),
      cse('google-omni:extend', 't2v'),
    ]
    const deps = videoScheduleDeps(list, { materials: false })
    // 编辑：等 0、1 两个正向生成，拒绝类与自身不算
    assert.deepEqual(deps[3], [0, 1])
    // 延长：同一组 + 编辑
    assert.deepEqual(deps[4], [0, 1, 3])
  })

  it('Omni 前置不在批内：编辑无依赖、延长只等编辑', () => {
    const deps = videoScheduleDeps([
      cse('google-omni:edit', 't2v'),
      cse('google-omni:extend', 't2v'),
    ], { materials: false })
    assert.deepEqual(deps[0], [])
    assert.deepEqual(deps[1], [0])
  })

  it('依赖只指向更早的下标', () => {
    const list = [
      cse('material-assets', 'material-assets'),
      cse('material-group', 'material-group'),
    ]
    // 素材组排在了登记后面：登记找不到更早的素材组，按缺失放行不死等
    assert.deepEqual(videoScheduleDeps(list, { materials: true })[0], [])
  })
})
