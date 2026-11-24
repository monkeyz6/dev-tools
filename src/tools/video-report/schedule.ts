import type { VideoCaseKind } from './types.ts'
import { VIDEO_KIND_ROLES } from './seedance-features.ts'
import { MINIMAX_SOURCE_CASE_ID } from './minimax.ts'
import { omniNeedsPrevious } from './google-omni.ts'
import { klingIsDeleteKind } from './kling-assets.ts'

/** Kling 管理链路的依赖：值里的每条前置 id 都在批内取最早一条。 */
const KLING_ASSET_DEPS: Record<string, string[]> = {
  'kling:voice-list': ['kling:voice-create'],
  'kling:element-image-voice': ['kling:voice-create'],
  'kling:element-list': ['kling:element-image', 'kling:element-image-voice', 'kling:element-video'],
  'kling:omni-element': ['kling:element-image'],
  'kling:omni-element-voice': ['kling:element-image-voice'],
  'kling:omni-element-video': ['kling:element-video'],
  'kling:omni-voice': ['kling:voice-create'],
  'kling:omni-preset-voice': ['kling:voice-presets'],
  'kling:reject-omni-original-voice': ['kling:voice-create', 'kling:voice-presets'],
  'kling:reject-voice-4.0-video': ['kling:t2v-720p'],
}

/**
 * 并发批量运行的依赖表：deps[i] = 第 i 条要等的前置用例下标（只指向更早的下标）。
 * 前置没在这一批里就不等——该用例自己会按现状报「缺失」，与串行一致。
 * 前置「落定」即放行：成功失败都算，用例内部按缺失/最新成功自行判定。
 */
export function videoScheduleDeps(
  list: readonly { kind: VideoCaseKind; def: { id: string; expect: string } }[],
  opts: { materials: boolean },
): number[][] {
  const deps: number[][] = list.map(() => [])
  const firstEarlier = (i: number, pred: (c: { def: { id: string } }) => boolean): number[] => {
    for (let j = 0; j < i; j++) if (pred(list[j])) return [j]
    return []
  }
  for (let i = 0; i < list.length; i++) {
    const c = list[i]
    const d = deps[i]
    const id = c.def.id
    // 素材组 → 素材登记（含「不传 Name」那条；登记要写本轮的素材组 id）
    if (id === 'material-assets' || id === 'material-asset-empty-name') {
      d.push(...firstEarlier(i, x => x.def.id === 'material-group'))
    }
    // 素材查询 / 素材列表 ← 素材登记（查的是本轮登记出的素材 id）
    if (id === 'material-asset-get' || id === 'material-asset-list') {
      d.push(...firstEarlier(i, x => x.def.id === 'material-assets'))
    }
    // 素材库开着时，所有要把素材打进 content[] 的用例都等素材登记完成
    // （拒绝 · 名人首帧用左栏直链不占素材位，kind 不在 VIDEO_KIND_ROLES 里）
    if (opts.materials && VIDEO_KIND_ROLES[c.kind]) {
      d.push(...firstEarlier(i, x => x.def.id === 'material-assets'))
    }
    // 样片转正式 ← 样片 · 480p（content 只放它的 draft_task.id）
    if (c.kind === 'draft-final') {
      d.push(...firstEarlier(i, x => x.def.id === 'draft-480p'))
    }
    // MiniMax 再生成（任务级 / 成片级）← 本轮源任务
    if (c.kind === 'regen-task' || c.kind === 'regen-video') {
      d.push(...firstEarlier(i, x => x.def.id === MINIMAX_SOURCE_CASE_ID))
    }
    // Omni 编辑等本轮所有更早的正向生成落定后取最近一次成功；延长再等编辑
    if (id === 'google-omni:edit' || id === 'google-omni:extend') {
      for (let j = 0; j < i; j++) {
        if (list[j].def.expect === 'success' && !omniNeedsPrevious(list[j].def)) d.push(j)
      }
      if (id === 'google-omni:extend') d.push(...firstEarlier(i, x => x.def.id === 'google-omni:edit'))
    }
    // Kling 管理链路：音色 / 主体 / 引用的依赖见 KLING_ASSET_DEPS
    const klingWants = KLING_ASSET_DEPS[id]
    if (klingWants) {
      for (const want of klingWants) {
        for (let j = 0; j < i; j++) {
          if (list[j].def.id === want) { d.push(j); break }
        }
      }
    }
    // Kling 两个删除用例等所有更早的用例落定
    if (klingIsDeleteKind(c.kind)) {
      for (let j = 0; j < i; j++) d.push(j)
    }
  }
  return deps
}
