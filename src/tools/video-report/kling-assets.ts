import type { VideoCaseDef, VideoCheck, VideoRecord } from './types.ts'
import { videoApiTypeOf } from './types.ts'
import { KLING_EXTERNAL_TASK_PLACEHOLDER, klingBusinessCode, klingBusinessRejected, klingCreateEndpoint } from './kling.ts'
import type { KlingMediaUrls, KlingPlan } from './kling.ts'

/** 主体 / 音色管理接口（v1/general）。创建是异步任务，返回 task_id 后轮询单查。 */
export const KLING_VOICE_CREATE_PATH = '/v1/general/custom-voices'
export const KLING_VOICE_LIST_PATH = '/v1/general/custom-voices?pageNum=1&pageSize=100'
export const KLING_VOICE_PRESETS_PATH = '/v1/general/presets-voices?pageNum=1&pageSize=30'
export const KLING_VOICE_DELETE_PATH = '/v1/general/delete-voices'
export const KLING_ELEMENT_CREATE_PATH = '/v1/general/advanced-custom-elements'
export const KLING_ELEMENT_LIST_PATH = '/v1/general/advanced-custom-elements?pageNum=1&pageSize=100'
export const KLING_ELEMENT_PRESETS_PATH = '/v1/general/advanced-presets-elements?pageNum=1&pageSize=30'
export const KLING_ELEMENT_DELETE_PATH = '/v1/general/delete-advanced-elements'
export const KLING_ASSET_PAGE_SIZE = 100

export function klingVoiceQueryEndpoint(id: string): string {
  return `/v1/general/custom-voices/${encodeURIComponent(id)}`
}

export function klingElementQueryEndpoint(id: string): string {
  return `/v1/general/advanced-custom-elements/${encodeURIComponent(id)}`
}

/** 创建任务的单查路径：task_id 与 external_task_id 走同一个端点。 */
export function klingAssetQueryEndpoint(kind: string, id: string): string {
  return kind === 'kling-voice-create' ? klingVoiceQueryEndpoint(id) : klingElementQueryEndpoint(id)
}

/** 名称占位：发送前换成 vt-vc-<6位> / vt-el-<6位>，不超过官方 20 字上限。 */
export const KLING_NONCE_PLACEHOLDER = '{{nonce}}'

export function klingNewNonce(rand: number = Math.random()): string {
  return rand.toString(36).slice(2, 8)
}

/**
 * 左栏 Kling 专属槽位的默认值。
 * 主体三视图用官方预置「装甲青年」：小猪三视图创建主体会 1201「No available elements were found in the image」。
 */
export const KLING_ASSET_DEFAULT_URLS = {
  elementFront: 'https://p4-kling.klingai.com/bs2/upload-ylab-stunt/kling/element/armerman_1-0130.png?x-kcdn-pid=113274',
  elementSide: 'https://p4-kling.klingai.com/bs2/upload-ylab-stunt/kling/element/armerman_2.png?x-kcdn-pid=113274',
  elementBack: 'https://p4-kling.klingai.com/bs2/upload-ylab-stunt/kling/element/armerman_3.png?x-kcdn-pid=113274',
  personFront: '',
  personOther1: '',
  personOther2: '',
  elementVideo: 'https://p2-kling.klingai.com/kcdn/cdn-kcdn112452/kling-tob-release-note/ch12_6_scene_swap_source.mp4',
  voiceAudio: 'https://p2-kling.klingai.com/kcdn/cdn-kcdn112452/kling-qa-test/out.mp3',
}

/** 曾经写入 videotest-ui 的主体默认图。加载时换掉，手改过的链接不动。 */
export const KLING_ASSET_LEGACY_URLS: Partial<Record<keyof typeof KLING_ASSET_DEFAULT_URLS, readonly string[]>> = {
  elementFront: ['https://p2-kling.klingai.com/kcdn/cdn-kcdn112452/kling-tob-release-note/ch12_6_pink_pig_front_ref.png'],
  elementSide: ['https://p2-kling.klingai.com/kcdn/cdn-kcdn112452/kling-tob-release-note/ch12_6_pink_pig_side_ref.png'],
  elementBack: ['https://p2-kling.klingai.com/kcdn/cdn-kcdn112452/kling-tob-release-note/ch12_6_pink_pig_back_ref.png'],
}

/** 空串是人像槽位的默认值，不当成缺失。只有仍等于旧默认图才替换。 */
export function klingAssetUrlOrDefault(saved: string | undefined, role: keyof typeof KLING_ASSET_DEFAULT_URLS): string {
  const def = KLING_ASSET_DEFAULT_URLS[role]
  if (saved == null) return def
  const trimmed = saved.trim()
  if ((KLING_ASSET_LEGACY_URLS[role] ?? []).includes(trimmed)) return def
  return saved
}

const KLING_ASSET_DESC = 'dev-toolkit 视频接口测试自动创建，可删除'
const KLING_NAME_21 = 'x'.repeat(21)
const KLING_DESC_101 = 'x'.repeat(101)

/**
 * element_id / voice_id / task_id / id 可能是 18 位整数，JSON.parse 会丢精度。
 * 解析前把这些键后面 16 位以上的整数加上引号；发给全能参考和删除接口时一律用字符串。
 */
/** id 型键后面 16 位以上整数先加引号：手改预览 / 解析响应都走这道，保 18 位不丢精度。 */
export function klingQuoteBigIds(text: string): string {
  return text.replace(/("(?:element_voice_id|element_id|voice_id|video_id|task_id|id)"\s*:\s*)(-?\d{16,})/g, '$1"$2"')
}

export function klingParseJson(text: string): any {
  try {
    return JSON.parse(klingQuoteBigIds(text))
  } catch { return null }
}

/** 发送前把 id 型字段的数字值归一成字符串：手改预览可能写成裸数字，接口一律按字符串收。 */
export function klingStringifyIds(body: any): any {
  if (!body || typeof body !== 'object') return body
  const fix = (o: any) => {
    for (const k of ['element_id', 'voice_id', 'video_id', 'element_voice_id']) {
      if (typeof o[k] === 'number' && Number.isFinite(o[k])) o[k] = String(o[k])
    }
  }
  fix(body)
  if (Array.isArray(body.contents)) {
    for (const item of body.contents) if (item && typeof item === 'object') fix(item)
  }
  return body
}

/** 响应里有 16 位以上 id 整数时保留原文：JSON.parse 重排会把精度舍掉。 */
export function klingFormatBody(text: string): string {
  if (!text) return ''
  if (/"(?:element_voice_id|element_id|voice_id|video_id|task_id|id)"\s*:\s*-?\d{16,}/.test(text)) return text
  try { return JSON.stringify(JSON.parse(text), null, 2) } catch { return text }
}

/** 管理类 kind：音色、主体、删除。`kling-omni-ref` 是正常视频用例，不在其中。 */
export function klingIsManagementKind(kind: string | null | undefined): boolean {
  return kind === 'kling-voice-create' || kind === 'kling-voice-list' || kind === 'kling-voice-presets'
    || kind === 'kling-element-create' || kind === 'kling-element-list' || kind === 'kling-element-presets'
    || kind === 'kling-delete-elements' || kind === 'kling-delete-voices'
}

/** 管理类 + 引用主体的全能参考：请求体都走 klingAssetBuildPlan。 */
export function klingIsAssetKind(kind: string | null | undefined): boolean {
  return klingIsManagementKind(kind) || kind === 'kling-omni-ref'
}

export function klingIsDeleteKind(kind: string | null | undefined): boolean {
  return kind === 'kling-delete-elements' || kind === 'kling-delete-voices'
}

export function klingAssetDone(st: string): boolean {
  return st === 'succeeded' || st === 'success' || st === 'completed'
}

export interface KlingSessionElement {
  /** 创建任务的 task_id；拿不到（还原不出 / 手改预览）时是空串，删除复查会跳过 */
  taskId: string
  elementId: string
}

/** apiKeyEnc 的 FNV-1a 32 位散列：渠道指纹要能区分换过的密文，但快照里不落密文本体。 */
function klingKeyDigest(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** 渠道指纹：同 id 渠道改了 baseUrl / key 也当成换了渠道，旧会话不再认。 */
export function klingChannelSig(ch: { baseUrl?: string; keyMask?: string | null; apiKeyEnc?: string | null }): string {
  return `${String(ch.baseUrl ?? '').trim()}|${String(ch.keyMask ?? '').trim()}|${klingKeyDigest(String(ch.apiKeyEnc ?? '').trim())}`
}

/** 本轮 Kling 会话：创建出的资源 id，只服务同一渠道、同一批。 */
export interface KlingSession {
  channelId: string
  /** 创建会话时的渠道指纹：渠道配置变了会话就不算这条渠道的 */
  channelSig: string
  runId: string
  /** 每并一条记录 +1：同批多条会话快照按它取最新 */
  seq: number
  voiceId: string | null
  voiceTaskId: string | null
  elementIds: { plain: KlingSessionElement | null; voiced: KlingSessionElement | null; video: KlingSessionElement | null }
  /** 视频主体顺带建出的非官方音色，清理时一起删 */
  autoVoiceId: string | null
  presetVoiceId: string | null
  /** 正向创建用例的 task_id（成功即可，不依赖 task_result 拿到资源 id）；自定义列表按它们找回本批任务 */
  createdTaskIds: { voice: string[]; element: string[] }
  /** 拒绝类意外建出的资源，留给末尾清理用例删 */
  leaked: { elements: KlingSessionElement[]; voices: string[] }
}

export function klingSessionEmpty(channelId: string, runId: string, channelSig = ''): KlingSession {
  return {
    channelId, channelSig, runId, seq: 0,
    voiceId: null, voiceTaskId: null,
    elementIds: { plain: null, voiced: null, video: null },
    autoVoiceId: null, presetVoiceId: null,
    createdTaskIds: { voice: [], element: [] },
    leaked: { elements: [], voices: [] },
  }
}

/**
 * 记录 targets.klingSession 里留的会话快照还原成会话：解析 + 结构校验，
 * channelId / runId 一律用调用方给的当前值覆盖，不信用快照里的旧值。
 */
export function klingSessionFromSnapshot(raw: string, channelId: string, runId: string): KlingSession | null {
  let v: any
  try { v = JSON.parse(raw) } catch { return null }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  if (!v.elementIds || typeof v.elementIds !== 'object') return null
  if (!v.leaked || typeof v.leaked !== 'object') return null
  const el = (x: any): KlingSessionElement | null => (x && typeof x === 'object' && typeof x.elementId === 'string' && x.elementId
    ? { taskId: typeof x.taskId === 'string' ? x.taskId : '', elementId: x.elementId }
    : null)
  const strOrNull = (x: any): string | null => (typeof x === 'string' && x ? x : null)
  return {
    channelId, runId,
    channelSig: strOrNull(v.channelSig) ?? '',
    seq: typeof v.seq === 'number' && Number.isFinite(v.seq) ? v.seq : 0,
    voiceId: strOrNull(v.voiceId), voiceTaskId: strOrNull(v.voiceTaskId),
    elementIds: { plain: el(v.elementIds.plain), voiced: el(v.elementIds.voiced), video: el(v.elementIds.video) },
    autoVoiceId: strOrNull(v.autoVoiceId),
    presetVoiceId: strOrNull(v.presetVoiceId),
    createdTaskIds: {
      voice: Array.isArray(v.createdTaskIds?.voice)
        ? v.createdTaskIds.voice.filter((x: any) => typeof x === 'string' && x)
        : (strOrNull(v.voiceTaskId) ? [v.voiceTaskId] : []),
      element: Array.isArray(v.createdTaskIds?.element)
        ? v.createdTaskIds.element.filter((x: any) => typeof x === 'string' && x)
        : [v.elementIds?.plain, v.elementIds?.voiced, v.elementIds?.video].map((e: any) => (typeof e?.taskId === 'string' && e.taskId ? e.taskId : '')).filter(Boolean),
    },
    leaked: {
      elements: Array.isArray(v.leaked.elements) ? v.leaked.elements.map(el).filter((e: KlingSessionElement | null): e is KlingSessionElement => !!e) : [],
      voices: Array.isArray(v.leaked.voices) ? v.leaked.voices.filter((x: any) => typeof x === 'string' && x) : [],
    },
  }
}

/** 会话只服务同一渠道（id + 配置指纹）、同一批；对不上返回 null，调用方按缺失处理。 */
export function klingBoundSession(session: KlingSession | null, channelId: string, runId: string | null, channelSig: string): KlingSession | null {
  if (!session || !runId || session.runId !== runId) return null
  if (!session.channelId || session.channelId !== channelId) return null
  // 旧快照没有指纹 → 一律按没绑定处理
  if (!session.channelSig || session.channelSig !== channelSig) return null
  return session
}

const klingStr = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/**
 * 用例跑完把结果并进会话。资源 id 只在查询到 task_result 时才写进 targets，
 * 所以只认 targets 的值，校验红不红不影响资源已建出的事实。
 * 渠道或批次对不上时另起新会话，不混旧数据。
 */
export function klingSessionApply(session: KlingSession | null, rec: VideoRecord, channelId: string, runId: string | null, channelSig: string): KlingSession | null {
  if (videoApiTypeOf(rec.apiType) !== 'kling' || !channelId || !runId) return session
  const bound = !!session && session.channelId === channelId && session.runId === runId
    && !!session.channelSig && session.channelSig === channelSig
  const next: KlingSession = bound
    ? {
      ...session!, elementIds: { ...session!.elementIds },
      createdTaskIds: {
        voice: [...(session!.createdTaskIds?.voice ?? [])],
        element: [...(session!.createdTaskIds?.element ?? [])],
      },
      leaked: { elements: [...session!.leaked.elements], voices: [...session!.leaked.voices] },
    }
    : klingSessionEmpty(channelId, runId, channelSig)
  next.seq = (bound && session ? session.seq || 0 : 0) + 1
  const t = rec.targets || {}
  const leakVoice = (id: string | null) => {
    if (id && !next.leaked.voices.includes(id)) next.leaked.voices.push(id)
  }
  const leakElement = (e: KlingSessionElement | null) => {
    if (e && !next.leaked.elements.some(x => x.elementId === e.elementId)) next.leaked.elements.push({ taskId: e.taskId, elementId: e.elementId })
  }
  // 槽位与创建任务名单只认终态成功的任务；任务失败/没查到终态但见过资源 id 的，按泄漏登记给清理
  const done = klingAssetDone(rec.taskStatus || '')
  const voiceId = klingStr(t.voiceId)
  if (rec.caseId === 'kling:voice-create' && rec.taskId) {
    if (done && voiceId) {
      // 同一批重跑创建用例会换掉旧资源：被顶掉的 id 进泄漏名单，留给清理用例删
      if (next.voiceId && next.voiceId !== voiceId) leakVoice(next.voiceId)
      next.voiceId = voiceId
      next.voiceTaskId = rec.taskId
    } else if (voiceId) {
      leakVoice(voiceId)
    }
    if (done && !next.createdTaskIds.voice.includes(rec.taskId)) next.createdTaskIds.voice.push(rec.taskId)
  }
  const slot = rec.caseId === 'kling:element-image' ? 'plain'
    : rec.caseId === 'kling:element-image-voice' ? 'voiced'
      : rec.caseId === 'kling:element-video' ? 'video' : null
  const elementId = klingStr(t.elementId)
  if (slot && rec.taskId) {
    if (done && elementId) {
      const old = next.elementIds[slot]
      if (old && old.elementId !== elementId) leakElement(old)
      next.elementIds[slot] = { taskId: rec.taskId, elementId }
    } else if (elementId) {
      leakElement({ taskId: rec.taskId, elementId })
    }
    if (done && !next.createdTaskIds.element.includes(rec.taskId)) next.createdTaskIds.element.push(rec.taskId)
  }
  const preset = klingStr(t.presetVoiceId)
  if (preset) next.presetVoiceId = preset
  const auto = klingStr(t.autoVoiceId)
  if (auto && rec.caseId === 'kling:element-video') {
    if (done) {
      if (next.autoVoiceId && next.autoVoiceId !== auto) leakVoice(next.autoVoiceId)
      next.autoVoiceId = auto
    } else {
      leakVoice(auto)
    }
  }
  const leakedVoice = klingStr(t.leakedVoiceId)
  if (leakedVoice && !next.leaked.voices.includes(leakedVoice)) next.leaked.voices.push(leakedVoice)
  const leakedElement = klingStr(t.leakedElementId)
  if (leakedElement && !next.leaked.elements.some(e => e.elementId === leakedElement)) {
    next.leaked.elements.push({ taskId: klingStr(t.leakedElementTaskId) || '', elementId: leakedElement })
  }
  // 只在 external_task_id 复查里见过的资源：不占槽位不回显，但一样要清理
  const extOnlyVoice = klingStr(t.externalOnlyVoiceId)
  if (extOnlyVoice && !next.leaked.voices.includes(extOnlyVoice)) next.leaked.voices.push(extOnlyVoice)
  const extOnlyEl = klingStr(t.externalOnlyElementId)
  if (extOnlyEl && !next.leaked.elements.some(e => e.elementId === extOnlyEl)) {
    next.leaked.elements.push({ taskId: rec.taskId || '', elementId: extOnlyEl })
  }
  const deleted = klingStr(t.deletedIds)
  if (deleted) {
    const gone = new Set(deleted.split(',').map(s => s.trim()).filter(Boolean))
    if (next.voiceId && gone.has(next.voiceId)) { next.voiceId = null; next.voiceTaskId = null }
    if (next.autoVoiceId && gone.has(next.autoVoiceId)) next.autoVoiceId = null
    next.leaked.voices = next.leaked.voices.filter(id => !gone.has(id))
    for (const k of ['plain', 'voiced', 'video'] as const) {
      const e = next.elementIds[k]
      if (e && gone.has(e.elementId)) next.elementIds[k] = null
    }
    next.leaked.elements = next.leaked.elements.filter(e => !gone.has(e.elementId))
  }
  return next
}

/**
 * 发送前把 {{nonce}}、{{external_task_id}} 占位符替换成本次值（整段 JSON 字符串级替换）。
 * 返回实际发出的资源名与 external_task_id，供回显校验。
 */
export function klingStampAssetBody(body: Record<string, unknown>, stamp: { nonce?: string; externalTaskId?: string }): {
  body: Record<string, unknown>
  externalTaskId: string | null
  name: string | null
} {
  let text = JSON.stringify(body)
  if (stamp.nonce) text = text.split(KLING_NONCE_PLACEHOLDER).join(stamp.nonce)
  if (stamp.externalTaskId) text = text.split(KLING_EXTERNAL_TASK_PLACEHOLDER).join(stamp.externalTaskId)
  let out = body
  try { out = JSON.parse(text) } catch { /* 保底用原 body */ }
  const ext = out.external_task_id
  const name = out.element_name ?? out.voice_name
  return {
    body: out,
    externalTaskId: typeof ext === 'string' && ext.trim() ? ext.trim() : null,
    name: typeof name === 'string' && name.trim() ? name.trim() : null,
  }
}

/**
 * 从最终发出的请求体反推回显期望值（手改预览 / 占位替换后的实际值），供回显校验对得上。
 */
export function klingAssetWantFromBody(body: Record<string, unknown>): Record<string, string> {
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '')
  const out: Record<string, string> = {}
  const name = str(body.element_name) || str(body.voice_name)
  if (name) out.resName = name
  const desc = str(body.element_description)
  if (desc) out.wantResDesc = desc
  const ref = str(body.reference_type)
  if (ref) out.wantResRefType = ref
  const tags = Array.isArray(body.tag_list) ? body.tag_list.map((t: any) => str(t?.tag_id)).filter(Boolean) : []
  if (tags.length) out.wantResTag = tags.join(',')
  const vid = klingAssetIdStr(body.element_voice_id)
  if (vid) out.wantElementVoiceId = vid
  return out
}

/** 视频主体顺带绑出的非官方音色；发送体自己带了 element_voice_id 的算用户指定，不算顺带建出。 */
export function klingElementAutoVoiceId(caseId: string | null | undefined, sentElementVoiceId: string | null | undefined, element: any): string | null {
  if (caseId !== 'kling:element-video' || sentElementVoiceId) return null
  const vi = element?.element_voice_info
  const id = klingAssetIdStr(vi?.voice_id)
  const owned = typeof vi?.owned_by === 'string' ? vi.owned_by.trim() : ''
  return id && owned.toLowerCase() !== 'kling' ? id : null
}

/**
 * 手改预览里的 {{element_id}} / {{voice_id}} 按当前会话再补一遍：
 * 主体槽位按用例取（同计划），音色按用例规则（官方音色用例吃 presetVoiceId）。
 * 补不上的占位按缺失处理，调用方不得发送。
 */
export function klingFillPreviewSession(text: string, caseId: string | null | undefined, session: KlingSession | null): { text: string; missing: string | null } {
  let out = text
  const missing: string[] = []
  if (out.includes('{{element_id}}')) {
    const slot = caseId === 'kling:omni-element' ? session?.elementIds.plain
      : caseId === 'kling:omni-element-voice' ? session?.elementIds.voiced
        : caseId === 'kling:omni-element-video' ? session?.elementIds.video
          : null
    const first = [session?.elementIds.plain, session?.elementIds.voiced, session?.elementIds.video, ...(session?.leaked.elements ?? [])]
      .find(e => e?.elementId)
    const id = (slot ?? (caseId === 'kling:delete-elements' ? first : null))?.elementId || ''
    if (id) out = out.split('{{element_id}}').join(id)
    else missing.push('element_id')
  }
  if (out.includes('{{voice_id}}')) {
    const id = caseId === 'kling:omni-preset-voice' ? (session?.presetVoiceId || '')
      : caseId === 'kling:reject-omni-original-voice' ? (session?.presetVoiceId || session?.voiceId || '')
        : caseId === 'kling:delete-voices' ? (session?.voiceId || session?.autoVoiceId || session?.leaked.voices[0] || '')
          : (session?.voiceId || '')
    if (id) out = out.split('{{voice_id}}').join(id)
    else missing.push('voice_id')
  }
  return { text: out, missing: missing.length ? `${missing.join('/')} 本轮会话里拿不到（先跑对应创建用例，不发送）` : null }
}

function klingAssetLayers(json: any): any[] {
  return [json, json?.data, json?.data?.data].filter(layer => layer && typeof layer === 'object')
}

/** 管理接口的任务对象：data 是单对象，网关可能再包一层 data。 */
export function klingAssetTask(json: any): any | null {
  for (const layer of klingAssetLayers(json)) {
    if (!Array.isArray(layer) && layer.task_id != null && String(layer.task_id).trim()) return layer
  }
  return null
}

export function klingAssetTaskId(json: any): string | null {
  const id = klingAssetTask(json)?.task_id
  if (typeof id === 'string' && id.trim()) return id.trim()
  if (typeof id === 'number' && Number.isFinite(id)) return String(id)
  return null
}

/** task_status 的 succeed 归一到 succeeded，让 videoTaskSucceeded 直接可用。 */
export function klingAssetStatus(json: any): string {
  const raw = String(klingAssetTask(json)?.task_status ?? '').trim().toLowerCase()
  return raw === 'succeed' ? 'succeeded' : raw
}

export function klingAssetExternalId(json: any): string | null {
  const id = klingAssetTask(json)?.task_info?.external_task_id
  return typeof id === 'string' && id.trim() ? id.trim() : null
}

export function klingAssetTaskMsg(json: any): string | null {
  const msg = klingAssetTask(json)?.task_status_msg
  return typeof msg === 'string' && msg.trim() && msg.trim().toUpperCase() !== 'SUCCEED' ? msg.trim() : null
}

export function klingAssetIdStr(v: unknown): string | null {
  if (typeof v === 'string' && v.trim()) return v.trim()
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return null
}

export function klingAssetVoices(json: any): any[] {
  const list = klingAssetTask(json)?.task_result?.voices
  return Array.isArray(list) ? list : []
}

export function klingAssetElements(json: any): any[] {
  const list = klingAssetTask(json)?.task_result?.elements
  return Array.isArray(list) ? list : []
}

export function klingAssetVoice(json: any): any | null {
  return klingAssetVoices(json)[0] ?? null
}

export function klingAssetElement(json: any): any | null {
  return klingAssetElements(json)[0] ?? null
}

/** 元素自己的 status（succeed / failed / deleted），同样归一 succeed。 */
export function klingAssetElementStatus(json: any): string {
  const st = String(klingAssetElement(json)?.status ?? '').trim().toLowerCase()
  return st === 'succeed' ? 'succeeded' : st
}

/**
 * 请求写 reference_type。官方查询不回这个字段，类型在 element_type（image_refer / video_refer）。
 * 没有 element_type 时再认 reference_type，给仍按请求字段名回显的网关留一条。
 */
export function klingAssetRefTypeEcho(element: any): string | null {
  const typed = typeof element?.element_type === 'string' ? element.element_type.trim() : ''
  if (typed) return typed
  const ref = typeof element?.reference_type === 'string' ? element.reference_type.trim() : ''
  return ref || null
}

/**
 * 请求写 tag_list[].tag_id，官方查询回在 tag_list[].id（并带 name）。
 * 没有数组返回 null（校验记「未返回」）；有数组但读不出 id 返回空串（校验记未通过）。
 */
export function klingAssetTagEcho(tagList: unknown): string | null {
  if (!Array.isArray(tagList)) return null
  return tagList.map(item => klingAssetIdStr(item?.id) ?? klingAssetIdStr(item?.tag_id)).filter(Boolean).join(',')
}

/** 账单金额：官方是字符串（"0"、"0.05"），数字同样认。空串和认不出的值不算有。 */
export function klingAssetAmount(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value.trim()))) return value.trim()
  return null
}

/**
 * 成功单查的任务对象上的账单。字段在任务上，不在 task_result 的音色 / 主体里。
 * final_unit_deduction 是单价；final_balance_deduction 里是 quota 与 list_price。
 */
export function klingAssetBill(json: any): { unit: string | null; quota: string | null; listPrice: string | null } {
  const task = klingAssetTask(json)
  const balance = task?.final_balance_deduction
  return {
    unit: klingAssetAmount(task?.final_unit_deduction),
    quota: klingAssetAmount(balance?.quota),
    listPrice: klingAssetAmount(balance?.list_price),
  }
}

/**
 * 账单只认这一次可信单查（2xx 且 code=0、task_id 对得上）。
 * 不可信就不写：不能拿更早一次带 task_result 的快照顶上。空 task_result 仍读任务上的字段。
 */
export function klingAssetBillTargets(json: any, trusted: boolean): { billUnit?: string; billQuota?: string; billListPrice?: string } {
  if (!trusted) return {}
  const bill = klingAssetBill(json)
  const out: { billUnit?: string; billQuota?: string; billListPrice?: string } = {}
  if (bill.unit != null) out.billUnit = bill.unit
  if (bill.quota != null) out.billQuota = bill.quota
  if (bill.listPrice != null) out.billListPrice = bill.listPrice
  return out
}

/** 资源 id：voice 看 voice_id，element 看 element_id（klingParseJson 已保字符串精度）。 */
export function klingAssetResourceId(json: any, kind: string): string | null {
  const item = kind === 'kling-voice-create' ? klingAssetVoice(json) : klingAssetElement(json)
  if (!item) return null
  return klingAssetIdStr(item.voice_id) ?? klingAssetIdStr(item.element_id)
}

/** 列表接口的 data 直接是任务/资源数组（网关可能再包一层 data）。 */
export function klingAssetListItems(json: any): any[] | null {
  for (const layer of klingAssetLayers(json)) {
    if (Array.isArray(layer)) return layer
  }
  return null
}

function klingAssetPresetEntry(item: any): { id: string | null; owned: boolean } {
  const id = klingAssetIdStr(item?.voice_id) ?? klingAssetIdStr(item?.element_id)
    ?? klingAssetIdStr(item?.task_result?.voices?.[0]?.voice_id)
    ?? klingAssetIdStr(item?.task_result?.elements?.[0]?.element_id)
  const raw = item?.owned_by ?? item?.task_result?.voices?.[0]?.owned_by ?? item?.task_result?.elements?.[0]?.owned_by
  return { id, owned: typeof raw === 'string' && raw.trim().toLowerCase() === 'kling' }
}

/** 官方列表读数：行数、是否含 owned_by=kling 的条目、第一个资源 id（存会话给全能参考用）。 */
export function klingAssetPresets(json: any): { rows: number | null; hasOwned: boolean; firstId: string | null } {
  const items = klingAssetListItems(json)
  if (!items) return { rows: null, hasOwned: false, firstId: null }
  let hasOwned = false
  let firstId: string | null = null
  for (const item of items) {
    const e = klingAssetPresetEntry(item)
    if (!firstId && e.id && e.owned) firstId = e.id
    if (e.id && e.owned) hasOwned = true
  }
  return { rows: items.length, hasOwned, firstId }
}

function klingPlanShell(method: 'GET' | 'POST', endpoint: string, body: Record<string, unknown>): KlingPlan {
  return {
    kind: 'task',
    method,
    endpoint,
    headers: { Authorization: 'Bearer {{APIKEY}}', 'Content-Type': 'application/json' },
    body,
  }
}

const klingTrim = (value: string | undefined): string => (value || '').trim()
const klingResName = (kind: 'voice' | 'element'): string => (kind === 'voice' ? 'vt-vc-' : 'vt-el-') + KLING_NONCE_PLACEHOLDER

interface KlingImageListRead {
  list: Record<string, unknown>
  absent: string[]
}

/** image_refer 的 element_image_list：frontal 必填，refer_images 只收非空槽位、至少 1 张。 */
function klingImageList(frontal: { url: string; label: string }, refers: { url: string; label: string }[]): KlingImageListRead {
  const absent: string[] = []
  if (!frontal.url) absent.push(frontal.label)
  const refer = refers.filter(r => r.url).map(r => ({ image_url: r.url }))
  if (!refer.length) absent.push(refers.map(r => r.label).join(' / '))
  return {
    list: {
      frontal_image: frontal.url,
      refer_images: refer,
    },
    absent,
  }
}

function klingElementBody(opts: {
  name: string
  desc?: string
  refType: string
  imageList?: Record<string, unknown> | null
  videoUrl?: string
  voiceId?: string | null
  tag: string
  externalId?: boolean
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    element_name: opts.name,
    element_description: opts.desc ?? KLING_ASSET_DESC,
    reference_type: opts.refType,
  }
  if (opts.imageList) body.element_image_list = opts.imageList
  if (opts.videoUrl != null) body.element_video_list = { refer_videos: [{ video_url: opts.videoUrl }] }
  if (opts.voiceId) body.element_voice_id = opts.voiceId
  body.tag_list = [{ tag_id: opts.tag }]
  if (opts.externalId !== false) body.external_task_id = KLING_EXTERNAL_TASK_PLACEHOLDER
  return body
}

function klingOmniSettings(def: VideoCaseDef, extra?: Record<string, unknown>): Record<string, unknown> {
  const settings: Record<string, unknown> = { ...(extra || {}) }
  if (def.params.resolution != null) settings.resolution = def.params.resolution
  if (def.params.ratio != null) settings.aspect_ratio = def.params.ratio
  if (def.params.duration != null) settings.duration = def.params.duration
  return settings
}

const KLING_OMNI_REF_TARGETS = { resolution: '720p', duration: 5, ratio: '16:9' }

export interface KlingAssetDelItem {
  resId: string
  /** 元素删除后按创建 task_id 单查复查 deleted；拿不到则是空串 */
  taskId: string | null
}

/**
 * 主体 / 音色管理与全能参考引用的请求体。
 * 会话 id 拿不到时预览里保留 {{voice_id}} / {{element_id}} 占位并给 missing，调用方不得发送。
 */
export function klingAssetBuildPlan(
  def: VideoCaseDef,
  model: string,
  prompt: string,
  urls: KlingMediaUrls,
  session: KlingSession | null,
): { plan: KlingPlan; skipped: string[]; missing: string | null; targets: Record<string, string | number | boolean | null> } {
  const targets: Record<string, string | number | boolean | null> = {}
  const ok = (plan: KlingPlan, missing: string | null = null) => ({ plan, skipped: [], missing, targets })
  const id = def.id

  if (id === 'kling:voice-create' || id === 'kling:reject-voice-name') {
    const audio = klingTrim(urls.voiceAudio)
    const body: Record<string, unknown> = { voice_name: id === 'kling:reject-voice-name' ? KLING_NAME_21 : klingResName('voice') }
    if (audio) body.voice_url = audio
    body.external_task_id = KLING_EXTERNAL_TASK_PLACEHOLDER
    return ok(klingPlanShell('POST', KLING_VOICE_CREATE_PATH, body), audio ? null : '音色音频 URL（左栏为空，不发送）')
  }
  if (id === 'kling:reject-voice-none') {
    return ok(klingPlanShell('POST', KLING_VOICE_CREATE_PATH, { voice_name: klingResName('voice') }))
  }
  if (id === 'kling:voice-list') {
    const ids = session ? Array.from(new Set([session.voiceTaskId, ...(session.createdTaskIds?.voice ?? [])].filter((x): x is string => !!x))) : []
    if (ids.length) targets.findTaskIds = ids.join(',')
    return ok(klingPlanShell('GET', KLING_VOICE_LIST_PATH, {}))
  }
  if (id === 'kling:voice-presets') {
    return ok(klingPlanShell('GET', KLING_VOICE_PRESETS_PATH, {}))
  }

  if (id === 'kling:element-image' || id === 'kling:reject-element-name' || id === 'kling:reject-element-desc') {
    const read = klingImageList({ url: klingTrim(urls.elementFront), label: '主体正面' }, [
      { url: klingTrim(urls.elementSide), label: '主体侧面' },
      { url: klingTrim(urls.elementBack), label: '主体背面' },
    ])
    const absent = read.absent
    const body = klingElementBody({
      name: id === 'kling:reject-element-name' ? KLING_NAME_21 : klingResName('element'),
      desc: id === 'kling:reject-element-desc' ? KLING_DESC_101 : undefined,
      refType: 'image_refer',
      imageList: read.list,
      tag: 'o_102',
    })
    if (id === 'kling:element-image') {
      targets.wantResTag = 'o_102'
      targets.wantResRefType = 'image_refer'
      targets.wantResDesc = KLING_ASSET_DESC
    }
    return ok(klingPlanShell('POST', KLING_ELEMENT_CREATE_PATH, body),
      absent.length ? `${absent.join(' / ')} URL（左栏为空，不发送）` : null)
  }
  if (id === 'kling:element-image-voice') {
    const read = klingImageList({ url: klingTrim(urls.personFront), label: '人像正面' }, [
      { url: klingTrim(urls.personOther1), label: '人像其他角度 1' },
      { url: klingTrim(urls.personOther2), label: '人像其他角度 2' },
    ])
    const voiceId = session?.voiceId || ''
    const body = klingElementBody({
      name: klingResName('element'),
      refType: 'image_refer',
      imageList: read.list,
      voiceId: voiceId || '{{voice_id}}',
      tag: 'o_102',
    })
    targets.wantResTag = 'o_102'
    targets.wantResRefType = 'image_refer'
    targets.wantResDesc = KLING_ASSET_DESC
    if (voiceId) targets.wantElementVoiceId = voiceId
    const miss: string[] = []
    if (read.absent.length) miss.push(`${read.absent.join(' / ')} URL（左栏为空）`)
    if (!voiceId) miss.push('本轮音色尚未创建（先跑「音色 · 创建（voice_url）」）')
    return ok(klingPlanShell('POST', KLING_ELEMENT_CREATE_PATH, body), miss.length ? `${miss.join('；')}，不发送` : null)
  }
  if (id === 'kling:element-video') {
    const video = klingTrim(urls.elementVideo)
    const body = klingElementBody({
      name: klingResName('element'),
      refType: 'video_refer',
      videoUrl: video || '',
      tag: 'o_102',
    })
    targets.wantResTag = 'o_102'
    targets.wantResRefType = 'video_refer'
    targets.wantResDesc = KLING_ASSET_DESC
    return ok(klingPlanShell('POST', KLING_ELEMENT_CREATE_PATH, body), video ? null : '主体视频 URL（左栏为空，不发送）')
  }
  if (id === 'kling:element-list') {
    const ids = session
      ? Array.from(new Set([
        session.elementIds.plain, session.elementIds.voiced, session.elementIds.video,
      ].map(e => e?.taskId).concat(session.createdTaskIds?.element ?? []).filter((x): x is string => !!x)))
      : []
    if (ids.length) targets.findTaskIds = ids.join(',')
    return ok(klingPlanShell('GET', KLING_ELEMENT_LIST_PATH, {}))
  }
  if (id === 'kling:element-presets') {
    return ok(klingPlanShell('GET', KLING_ELEMENT_PRESETS_PATH, {}))
  }
  if (id === 'kling:reject-element-nolist') {
    const body: Record<string, unknown> = {
      element_name: klingResName('element'),
      element_description: KLING_ASSET_DESC,
      reference_type: 'image_refer',
    }
    return ok(klingPlanShell('POST', KLING_ELEMENT_CREATE_PATH, body))
  }
  if (id === 'kling:reject-element-4refs') {
    const front = klingTrim(urls.elementFront)
    const side = klingTrim(urls.elementSide)
    const back = klingTrim(urls.elementBack)
    const absent = [front ? '' : '主体正面', side ? '' : '主体侧面', back ? '' : '主体背面'].filter(Boolean)
    const body = klingElementBody({
      name: klingResName('element'),
      refType: 'image_refer',
      imageList: {
        frontal_image: front,
        refer_images: [side, back, side, back].filter(Boolean).map(u => ({ image_url: u })),
      },
      tag: 'o_102',
    })
    return ok(klingPlanShell('POST', KLING_ELEMENT_CREATE_PATH, body),
      absent.length ? `${absent.join(' / ')} URL（左栏为空，不发送）` : null)
  }

  if (def.kind === 'kling-omni-ref' && id === 'kling:reject-omni-original-voice') {
    const refVideo = klingTrim(urls.refVideo)
    const voiceId = session?.presetVoiceId || session?.voiceId || ''
    const contents: Record<string, unknown>[] = [{ type: 'prompt', text: def.prompt ?? prompt }]
    if (refVideo) contents.push({ type: 'feature_video', url: refVideo, id: 'video_1' })
    contents.push({ type: 'voice', voice_id: voiceId || '{{voice_id}}', id: 'voice_1' })
    const miss: string[] = []
    if (!refVideo) miss.push('参考视频 URL（左栏为空）')
    if (!voiceId) miss.push('本轮音色与官方音色都没有（先跑「音色 · 官方列表」或「音色 · 创建（voice_url）」）')
    Object.assign(targets, { resolution: '720p', duration: 5 })
    return ok(klingPlanShell('POST', klingCreateEndpoint('omni', model), {
      contents,
      settings: klingOmniSettings(def, { audio: 'original' }),
    }), miss.length ? `${miss.join('；')}，不发送` : null)
  }
  if (def.kind === 'kling-omni-ref') {
    const contents: Record<string, unknown>[] = [{ type: 'prompt', text: def.prompt ?? prompt }]
    let missing: string | null = null
    if (id === 'kling:omni-element' || id === 'kling:omni-element-voice' || id === 'kling:omni-element-video') {
      const slot = id === 'kling:omni-element' ? session?.elementIds.plain
        : id === 'kling:omni-element-voice' ? session?.elementIds.voiced
          : session?.elementIds.video
      const elementId = slot?.elementId || ''
      contents.push({ type: 'element', element_id: elementId || '{{element_id}}', id: 'element_1' })
      if (!elementId) {
        missing = id === 'kling:omni-element' ? '本轮多图主体尚未创建（先跑「主体 · 多图」，不发送）'
          : id === 'kling:omni-element-voice' ? '本轮绑音色主体尚未创建（先跑「主体 · 多图 · 绑音色」，不发送）'
            : '本轮视频主体尚未创建（先跑「主体 · 视频」，不发送）'
      }
    } else {
      const voiceId = id === 'kling:omni-preset-voice' ? (session?.presetVoiceId || '') : (session?.voiceId || '')
      contents.push({ type: 'voice', voice_id: voiceId || '{{voice_id}}', id: 'voice_1' })
      if (!voiceId) {
        missing = id === 'kling:omni-preset-voice'
          ? '官方音色尚未拿到（先跑「音色 · 官方列表」，不发送）'
          : '本轮音色尚未创建（先跑「音色 · 创建（voice_url）」，不发送）'
      }
    }
    Object.assign(targets, KLING_OMNI_REF_TARGETS)
    return ok(klingPlanShell('POST', klingCreateEndpoint('omni', model), {
      contents,
      settings: klingOmniSettings(def),
    }), missing)
  }

  if (id === 'kling:delete-elements') {
    const items: KlingAssetDelItem[] = session
      ? [session.elementIds.plain, session.elementIds.voiced, session.elementIds.video, ...session.leaked.elements]
        .filter(Boolean).map(e => ({ resId: e!.elementId, taskId: e!.taskId || null }))
      : []
    if (items.length) targets.delItems = JSON.stringify(items)
    else targets.delNothing = true
    return ok(klingPlanShell('POST', KLING_ELEMENT_DELETE_PATH, { element_id: items[0]?.resId || '{{element_id}}' }), null)
  }
  if (id === 'kling:delete-voices') {
    const ids = session
      ? Array.from(new Set([session.voiceId, session.autoVoiceId, ...session.leaked.voices].filter(Boolean) as string[]))
      : []
    if (ids.length) targets.delItems = JSON.stringify(ids.map(resId => ({ resId, taskId: null })))
    else targets.delNothing = true
    return ok(klingPlanShell('POST', KLING_VOICE_DELETE_PATH, { voice_id: ids[0] || '{{voice_id}}' }), null)
  }

  return ok(klingPlanShell('POST', '/', {}), '未知 Kling 管理用例')
}

function klingDeleteItems(targets: Record<string, string | number | boolean | null>): KlingAssetDelItem[] {
  try {
    const list = JSON.parse(String(targets.delItems || '[]'))
    return Array.isArray(list) ? list.filter(i => i && typeof i.resId === 'string') : []
  } catch { return [] }
}

/**
 * 删除用例实际要发的 id 列表：会话名单全量发；手改成的新 id（非占位、名单里没有）追加在最后，
 * 占位或空白的编辑按没改处理。
 */
export function klingDeleteSendItems(targets: Record<string, string | number | boolean | null>, editedResId: string | null): KlingAssetDelItem[] {
  const items = klingDeleteItems(targets)
  if (!editedResId || editedResId.startsWith('{{') || items.some(i => i.resId === editedResId)) return items
  return [...items, { resId: editedResId, taskId: null }]
}

function klingDeleteDetail(raw: unknown): { http: number; code: number | null; st: string; qhttp: number; qcode: number | null } | null {
  if (typeof raw !== 'string' || !raw) return null
  try {
    const d = JSON.parse(raw)
    if (!d || typeof d !== 'object') return null
    return {
      http: typeof d.http === 'number' ? d.http : 0,
      code: typeof d.code === 'number' ? d.code : null,
      st: typeof d.st === 'string' ? d.st : '',
      qhttp: typeof d.qhttp === 'number' ? d.qhttp : 0,
      qcode: typeof d.qcode === 'number' ? d.qcode : null,
    }
  } catch { return null }
}

/**
 * 管理类记录的校验项（创建 / 列表 / 官方列表 / 删除；omni-ref 走 klingBuildChecks）。
 * 一切读数都落在 rec.targets 里，历史记录重算校验能复现。
 */
export function klingAssetBuildChecks(rec: VideoRecord): VideoCheck[] {
  const checks: VideoCheck[] = []
  const t = rec.targets || {}
  const str = klingStr

  if (klingIsDeleteKind(rec.kind)) {
    const isVoice = rec.kind === 'kling-delete-voices'
    const items = klingDeleteItems(t)
    if (!items.length) {
      // 本轮没建出资源不算失败：没发请求，记一条通过的校验
      checks.push({ name: isVoice ? '删除音色' : '删除主体', target: '本轮建出的资源', actual: '本轮没有需要删除的资源，未发请求', pass: true })
      return checks
    }
    for (const item of items) {
      const d = klingDeleteDetail(t[`del:${item.resId}`])
      // 主体的 deleted 复查要 2xx + code=0 且确实查到了该元素（单查按 element_id 匹配）
      const recheckOk = !d || (d.qhttp >= 200 && d.qhttp < 300 && d.qcode === 0)
      const pass = !!d && d.code === 0 && (isVoice || !item.taskId || (d.st === 'deleted' && recheckOk))
      checks.push({
        name: isVoice ? '删除音色' : '删除主体',
        target: `code=0${!isVoice && item.taskId ? ' · 复查 deleted' : ''} · ${item.resId}`,
        actual: d
          ? `HTTP ${d.http} · code ${d.code == null ? '无' : d.code}${!isVoice && item.taskId ? ` · 复查 ${d.st || '未查'}${d.qhttp && (d.qhttp < 200 || d.qhttp >= 300) ? `（HTTP ${d.qhttp}）` : ''}${d.qcode != null && d.qcode !== 0 ? `（code ${d.qcode}）` : ''}` : ''}`
          : '未执行',
        pass,
      })
    }
    return checks
  }

  const httpOk = rec.status >= 200 && rec.status < 300
  const businessFail = klingBusinessRejected(rec.status, rec.taskId, t.klingCode)
  const isCreate = rec.kind === 'kling-voice-create' || rec.kind === 'kling-element-create'
  checks.push({
    name: '请求成功',
    target: isCreate || businessFail ? 'HTTP 2xx 且 code=0' : 'HTTP 2xx',
    actual: `HTTP ${rec.status || '无'}${isCreate || businessFail ? ` · code ${t.klingCode ?? '无'}` : ''}`,
    pass: isCreate ? httpOk && t.klingCode === 0 : httpOk && !businessFail,
  })

  if (rec.kind === 'kling-voice-list' || rec.kind === 'kling-element-list') {
    const rows = typeof t.listRows === 'number' ? t.listRows : null
    const want = (str(t.findTaskIds) || '').split(',').filter(Boolean)
    const missed = (str(t.listMissed) || '').split(',').filter(Boolean)
    const base = httpOk && t.klingCode === 0 && rows != null
    if (httpOk && t.klingCode === 0 && want.length && missed.length && rows != null && rows >= KLING_ASSET_PAGE_SIZE) {
      checks.push({
        name: '自定义列表', target: `含本轮 task_id ${want.join('/')}`,
        actual: `${rows} 条 · 未找到 ${missed.join('/')}（本页已满，可能还有更多页）`,
        pass: true, info: true,
      })
    } else {
      checks.push({
        name: '自定义列表',
        target: want.length ? `data 数组 · 含本轮 task_id ${want.join('/')}` : 'data 为数组',
        actual: `HTTP ${rec.status} · ${rows == null ? '无 data 数组' : `${rows} 条`}${missed.length ? ` · 未找到 ${missed.join('/')}` : ''}`,
        pass: base && missed.length === 0,
      })
    }
    return checks
  }

  if (rec.kind === 'kling-voice-presets' || rec.kind === 'kling-element-presets') {
    const rows = typeof t.listRows === 'number' ? t.listRows : null
    const hasOwned = t.presetHasOwned === true
    checks.push({
      name: '官方列表',
      target: 'code=0 · 非空且含 owned_by=kling',
      actual: `HTTP ${rec.status} · ${rows == null ? '无 data 数组' : `${rows} 条`}${rows != null && !hasOwned ? ' · 无官方条目' : ''}`,
      pass: httpOk && t.klingCode === 0 && rows != null && rows > 0 && hasOwned,
    })
    return checks
  }

  const sentExternal = str(t.externalTaskId)
  if (sentExternal) {
    const echo = str(t.externalIdEcho) || ''
    checks.push({ name: 'external_id', target: sentExternal, actual: echo || '无', pass: echo === sentExternal })
    const qTaskId = str(t.externalQueryTaskId) || ''
    const qExternal = str(t.externalQueryExternalId) || ''
    const qResId = str(t.externalQueryResId) || ''
    const qCode = typeof t.externalQueryCode === 'number' ? t.externalQueryCode : null
    const qHttp = typeof t.externalQueryHttp === 'number' ? t.externalQueryHttp : null
    const resId = str(t.voiceId) || str(t.elementId) || ''
    checks.push({
      name: 'external_task_ids',
      target: rec.taskId || '系统任务 id',
      actual: qTaskId ? `${qTaskId} · ${qResId || qExternal || '无回显'}${qCode != null && qCode !== 0 ? ` · code ${qCode}` : ''}${qHttp != null && (qHttp < 200 || qHttp >= 300) ? ` · HTTP ${qHttp}` : ''}` : '无',
      pass: !!rec.taskId && qTaskId === rec.taskId && qExternal === sentExternal && (!resId || qResId === resId) && qCode === 0 && (qHttp == null || (qHttp >= 200 && qHttp < 300)),
    })
  }

  const mism = str(t.queryTaskIdMismatch)
  if (mism) {
    checks.push({ name: '单查任务', target: rec.taskId || '提交 task_id', actual: `返回 ${mism}，与提交不一致`, pass: false })
  } else if (isCreate) {
    // 创建响应自称成功不算数：必须真按 task_id 单查回来过这个任务
    checks.push({ name: '单查任务', target: rec.taskId ? `按 task_id 单查 ${rec.taskId}` : '按 task_id 单查', actual: t.queryTaskSeen === true ? '已返回任务' : '按 task_id 单查未返回任务', pass: t.queryTaskSeen === true })
  }
  const succeeded = klingAssetDone(rec.taskStatus || '')
  const queryCode = typeof t.queryCode === 'number' ? t.queryCode : null
  checks.push({
    name: '任务状态',
    target: 'succeeded',
    actual: `${rec.taskStatus || '无'}${queryCode != null && queryCode !== 0 ? ` · code ${queryCode}` : ''}`,
    pass: succeeded && queryCode === 0 && !mism && (!isCreate || t.queryTaskSeen === true),
  })

  // 账单只在成功单查的任务上。任务没成功时不另记一条「无账单」，状态行已经说明原因
  if (isCreate && succeeded && queryCode === 0 && !mism && t.queryTaskSeen === true) {
    const unit = str(t.billUnit) || ''
    const quota = str(t.billQuota) || ''
    const listPrice = str(t.billListPrice) || ''
    checks.push({ name: 'final_unit_deduction', target: '数字', actual: unit || '无', pass: !!unit })
    const parts = [quota ? `quota ${quota}` : '', listPrice ? `list_price ${listPrice}` : ''].filter(Boolean)
    checks.push({
      name: 'final_balance_deduction',
      target: 'quota 与 list_price',
      actual: parts.length ? parts.join(' · ') : '无',
      pass: !!quota && !!listPrice,
    })
  }

  if (rec.kind === 'kling-voice-create') {
    checks.push({ name: 'voice_id', target: '非空', actual: str(t.voiceId) || '无', pass: !!str(t.voiceId) })
    const wantName = str(t.resName) || ''
    checks.push({ name: 'voice_name', target: wantName || '发送值', actual: str(t.resNameEcho) || '无', pass: !!wantName && str(t.resNameEcho) === wantName })
    checks.push({ name: 'trial_url', target: 'http(s)', actual: str(t.resTrialUrlEcho) || '无', pass: /^https?:\/\//i.test(str(t.resTrialUrlEcho) || '') })
    const owned = str(t.resOwnedByEcho) || ''
    checks.push({ name: 'owned_by', target: '非 kling', actual: owned || '无', pass: !!owned && owned.toLowerCase() !== 'kling' })
    return checks
  }

  if (rec.kind === 'kling-element-create') {
    checks.push({ name: 'element_id', target: '非空', actual: str(t.elementId) || '无', pass: !!str(t.elementId) })
    const wantName = str(t.resName) || ''
    checks.push({ name: 'element_name', target: wantName || '发送值', actual: str(t.resNameEcho) || '无', pass: !!wantName && str(t.resNameEcho) === wantName })
    const wantDesc = str(t.wantResDesc) || ''
    checks.push({ name: 'element_description', target: wantDesc || '发送值', actual: str(t.resDescEcho) || '无', pass: !wantDesc || str(t.resDescEcho) === wantDesc })
    const wantRefType = str(t.wantResRefType) || ''
    checks.push({ name: 'element_type', target: wantRefType || '发送值', actual: str(t.resRefTypeEcho) || '无', pass: !wantRefType || str(t.resRefTypeEcho) === wantRefType })
    checks.push({ name: 'element_status', target: 'succeeded', actual: str(t.resStatusEcho) || '无', pass: str(t.resStatusEcho) === 'succeeded' })
    const owned = str(t.resOwnedByEcho) || ''
    checks.push({ name: 'owned_by', target: '非 kling', actual: owned || '无', pass: !!owned && owned.toLowerCase() !== 'kling' })
    const wantTag = str(t.wantResTag) || ''
    // 空串是「返回了 tag_list 但没有 id」：不能当成没返回，否则官方的 {id} 被读丢时会记成提示通过
    const tagsEcho = typeof t.resTagsEcho === 'string' ? t.resTagsEcho : null
    if (wantTag) {
      if (tagsEcho == null) {
        checks.push({ name: 'tag_list', target: `含 ${wantTag}`, actual: '未返回 tag_list', pass: true, info: true })
      } else {
        const have = new Set(tagsEcho.split(',').map(s => s.trim()).filter(Boolean))
        const wantList = wantTag.split(',').map(s => s.trim()).filter(Boolean)
        checks.push({ name: 'tag_list', target: `含 ${wantTag}`, actual: tagsEcho || '空', pass: wantList.every(x => have.has(x)) })
      }
    }
    const wantVoice = str(t.wantElementVoiceId)
    if (wantVoice) {
      checks.push({ name: 'element_voice_id', target: wantVoice, actual: str(t.resVoiceIdEcho) || '无', pass: str(t.resVoiceIdEcho) === wantVoice })
    }
    if (rec.caseId === 'kling:element-video') {
      checks.push({ name: 'element_voice_info', target: '仅提示', actual: str(t.resVoiceInfoEcho) || '无', pass: true, info: true })
    }
  }
  return checks
}
