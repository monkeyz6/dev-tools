import { kvGet, kvSet, kvRemove } from '../shared/app-kv'
import { useAmbientPause } from '../shared/use-ambient-pause'
import React, { useState, useCallback, useRef, useEffect, useLayoutEffect, useMemo } from 'react'
import { Btn, Label, Card, Badge, CustomInput, CustomSelect, EditableSelect, CustomTextarea, Toggle, SegmentedControl } from '../shared/ui'
import { historyDbGetAll, historyDbPutOne, historyDbDeleteOne, historyDbDeleteMany, historyDbClear } from '../shared/history-db'
import { useDebouncedPersist } from '../shared/use-debounced-persist'
import { clampConcurrency, runPool } from '../shared/run-pool'
import { uniqueCopyName } from '../shared/channel-copy'
import { encryptLlmApiKey, decryptLlmApiKey } from '../shared/api-key-crypto'
import { fetchVideoObjectUrl, probeVideoMeta, vidAspectRatio, vidCheckRatio, vidCheckResolution, vidFormatDuration, videoIsRemoteHttpUrl } from '../shared/video-meta'
import type { VideoProbeResult } from '../shared/video-meta'
import { VIDEO_API_TYPE_LABEL, VIDEO_CASE_DEFS, VIDEO_MATERIAL_DEFS, VIDEO_REQUIREMENT_LABEL, videoApiTypeOf, videoIsMaterialKind, videoIsSeedance26, videoModelMaxResolutionLabel, videoModelMeetsRequirement, videoSeedanceExpect, videoSeedanceView, videoFmtTime } from './video-report/types'
import type { VideoApiType, VideoCaseDef, VideoCaseKind, VideoCheck, VideoExpect, VideoRecord } from './video-report/types'
import {
  OMNI_CASE_DEFS, OMNI_DEFAULT_MODEL, OMNI_DEFAULT_URLS, OMNI_MODEL_OPTIONS,
  omniBase64ToBlobUrl, omniBuildPlan, omniFetchMedia, omniIs720OnlyModel, omniIsCorsError, omniLooksLikeFileUrl,
  omniLooksLikeModel, omniResolveFileUrl, omniSupportsResolution,
  omniMaterializeRequest, omniParseSubmit, omniPollUrl, omniPreviewBody, omniScrubBody, omniScrubValue,
} from './video-report/google-omni'
import { videoAssetEmptyNameChecks } from './video-report/asset-empty-name'
import { videoAssetErrorChecks } from './video-report/asset-error'
import { VIDEO_ASSET_QUERY_MAX, VIDEO_ASSET_QUERY_WAIT_MS, videoAssetListBody, videoAssetQueryChecks, videoMaterialAssetsFromRecords, videoNamedAssets, videoScoreGetAsset, videoScoreListAssets } from './video-report/asset-query'
import { formatVideoTaskError, parseVideoTaskError, videoBuildErrorBodyChecks, videoShouldCheckErrorBody } from './video-report/errors'
import { videoOfficialLink, videoOfficialUrlVerdict } from './video-report/official-url'
import { VIDEO_TASK_ENDPOINT, videoAssetEndpoint, videoSeedancePath, videoSeedanceUrl } from './video-report/seedance-url'
import {
  MINIMAX_DEFAULT_MODEL, MINIMAX_MODEL_OPTIONS,
  minimaxBuildChecks, minimaxBuildPlan, minimaxCapabilityHint, minimaxCaseDefsFor, minimaxExpect, minimaxRefImageCounts,
  minimaxExtractEcho, minimaxExtractPrompt, minimaxExtractStatus, minimaxExtractTaskId, minimaxExtractTaskType, minimaxExtractUsage, minimaxExtractVideoUrl,
  minimaxAdoptSource, minimaxFormatTaskError, minimaxQueryEndpoint, minimaxRegenSource, minimaxSourceFromRecord, minimaxTaskErrorDetail,
  videoIsMinimaxPreset, videoLooksLikeMinimaxModel, videoMinimaxPath, videoMinimaxUrl,
} from './video-report/minimax'
import type { MinimaxSourceRef } from './video-report/minimax'
import {
  KLING_DEFAULT_MODEL, KLING_MODEL_OPTIONS,
  klingBuildChecks, klingBuildPlan, klingBusinessCode, klingBusinessRejected, klingCapabilityHint, klingCaseDefsFor, klingExpect, klingExternalQueryEndpoint, klingExtractExternalId, klingExtractRequestId, klingExtractStatus, klingExtractTaskId,
  klingExtractUsage, klingExtractVideoUrl, klingExtractWatermarkUrl, klingFlashHides, klingFormatTaskError, klingIsFlash, klingMatchExternalQuery, klingNewExternalTaskId, klingQueryEndpoint, klingReadTaskList, klingStampExternalTaskId, klingTaskListBody,
  videoIsKlingPreset, videoKlingPath, videoKlingUrl, videoLooksLikeKlingModel,
} from './video-report/kling'
import {
  HAPPYWAN_DEFAULT_MODEL, HAPPYWAN_MODEL_OPTIONS,
  happywanAssembleChecks, happywanBuildPlan, happywanCancelEndpoint, happywanCancelVerdict, happywanCapabilityHint, happywanCaseDefsFor, happywanCreateHeaders, happywanExpect,
  happywanExtract, happywanFormatError, happywanIsTerminal, happywanQueryEndpoint,
  videoHappyWanPath, videoHappyWanUrl, videoIsHappyWanPreset, videoLooksLikeHappyWanModel,
} from './video-report/happywan'
import {
  KLING_ELEMENT_DELETE_PATH, KLING_VOICE_DELETE_PATH,
  klingAssetRefTypeEcho, klingAssetTagEcho, klingAssetUrlOrDefault,
  klingAssetBillTargets, klingAssetBuildChecks, klingAssetBuildPlan, klingAssetElement, klingAssetElements, klingAssetExternalId, klingAssetIdStr, klingAssetListItems, klingAssetWantFromBody,
  klingAssetPresets, klingAssetQueryEndpoint, klingAssetResourceId, klingAssetStatus, klingAssetTaskId, klingAssetTaskMsg, klingAssetVoice,
  klingBoundSession, klingChannelSig, klingDeleteSendItems, klingElementAutoVoiceId, klingElementQueryEndpoint, klingFillPreviewSession, klingIsAssetKind, klingIsDeleteKind, klingIsManagementKind, klingStringifyIds,
  klingFormatBody, klingNewNonce, klingParseJson, klingQuoteBigIds, klingSessionApply, klingSessionEmpty, klingSessionFromSnapshot, klingStampAssetBody,
} from './video-report/kling-assets'
import type { KlingSession } from './video-report/kling-assets'
import { videoClassify, videoScoreBucket, videoVerdict, videoWorkbenchExpect } from './video-report/summary'
import { videoCanReprobe, videoCanRequery, videoHasUsableProbe, videoReprobeSrc, videoRetryAction, videoRetrySort, videoRetryTargets, videoRetryWithCleanup } from './video-report/retry'
import { videoScheduleDeps } from './video-report/schedule'
import { videoGroupBatches, videoSameHistoryCase, videoTrimByBatch } from './video-report/batches'
import { VIDEO_KIND_ROLES, videoApplyFeatureEcho, videoExtractEcho, videoAutoDurationChecks, videoDraftFinalContent, videoExtractFeatureEcho, videoFeatureChecks } from './video-report/seedance-features'
import type { VideoDraftRef, VideoRoleSpec } from './video-report/seedance-features'
import type { VideoBatch } from './video-report/batches'
import VideoReportView from './video-report/VideoReportView'

const VIDEO_CH_KEY = 'videotest-channels'
const VIDEO_ACTIVE_KEY = 'videotest-active'
const VIDEO_UI_KEY = 'videotest-ui'
const VIDEO_POLL_MS = 5000
const VIDEO_POLL_MAX_MS = 15 * 60 * 1000
const VIDEO_ASSET_POLL_MAX_MS = 3 * 60 * 1000
/** 提交生成任务：网关会先同步拉取并转换 content 里的图片/视频/音频（「素材转换」）再返回任务 id，大图/视频常要一两分钟，给足 5 分钟 */
const VIDEO_SUBMIT_TIMEOUT_MS = 5 * 60 * 1000
/** 任务轮询 / 素材 OpenAPI 单次请求 */
const VIDEO_REQUEST_TIMEOUT_MS = 60 * 1000
/** Omni 轮询 GET / 拉成片：官方 GET 会把整段视频以 base64 塞进 body，60s 容易误判超时 */
const VIDEO_OMNI_FETCH_TIMEOUT_MS = VIDEO_SUBMIT_TIMEOUT_MS
const VIDEO_DURATION_TOL = 1
const VIDEO_RATIO_TOL = 0.05
const VIDEO_RESOLUTION_TOL = 0.15
const VIDEO_DEFAULT_PROMPT = '海浪拍打礁石，慢动作，电影感'
const VIDEO_DEFAULT_MODEL = 'doubao-seedance-2-0'
const VIDEO_MODEL_OPTIONS = [
  'doubao-seedance-2-0',
  'doubao-seedance-2-0-fast',
  'doubao-seedance-2-0-mini',
  'doubao-seedance-2-5',
  'doubao-seedance-2-6',
  'dreamina-seedance-2-0',
  'dreamina-seedance-2-0-fast',
  'dreamina-seedance-2-0-mini',
  'dreamina-seedance-2-5',
  'dreamina-seedance-2-6',
].map(m => ({ value: m, label: m }))

function videoDefaultModelFor(apiType: VideoApiType): string {
  if (apiType === 'google-omni') return OMNI_DEFAULT_MODEL
  if (apiType === 'minimax') return MINIMAX_DEFAULT_MODEL
  if (apiType === 'kling') return KLING_DEFAULT_MODEL
  if (apiType === 'happywan') return HAPPYWAN_DEFAULT_MODEL
  return VIDEO_DEFAULT_MODEL
}

function videoCasePreviewPath(apiType: VideoApiType, baseUrl: string, endpoint: string): string {
  if (apiType === 'google-omni') return endpoint
  if (apiType === 'minimax') return videoMinimaxPath(baseUrl, endpoint)
  if (apiType === 'kling') return videoKlingPath(baseUrl, endpoint)
  if (apiType === 'happywan') return videoHappyWanPath(baseUrl, endpoint)
  return videoSeedancePath(baseUrl, endpoint)
}

/**
 * 默认素材用火山方舟官方文档里的示例文件（`arkdocs.tos-cn-beijing.volces.com`）：网关是服务端拉取，
 * 官方 TOS 桶对任意 UA 匿名可取，尺寸也都在 Seedance 2.x 输入范围内
 * （首尾帧 2048×2048；参考图 1280×706；参考视频 1280×720 · 24fps · 5.0s；参考音频 11.1s）。
 * 旧桶 `ark-project.tos-cn-beijing.volces.com` 已 AccessDenied，存量默认链接在加载时换到这里。
 * 早期用 Wikimedia / MDN 公网文件：Wikimedia 对非浏览器 UA 403、对非标准缩略图宽度 400、对数据中心 IP 还会 429，
 * 网关侧统一表现成「素材转换失败: Failed to download media」，不能当默认。
 */
const VIDEO_DEFAULT_URLS = {
  firstFrame: 'https://arkdocs.tos-cn-beijing.volces.com/images/video-generation/seepro_first_frame.jpeg',
  lastFrame: 'https://arkdocs.tos-cn-beijing.volces.com/images/video-generation/seepro_last_frame.jpeg',
  refImage: 'https://arkdocs.tos-cn-beijing.volces.com/images/video-generation/r2v_tea_pic1.jpg',
  refVideo: 'https://arkdocs.tos-cn-beijing.volces.com/videos/video-generation/r2v_tea_video1.mp4',
  refAudio: 'https://arkdocs.tos-cn-beijing.volces.com/audio/video-generation/r2v_tea_audio1.mp3',
  // 官方没有「真人名人」示例，仍用 Wikimedia Commons（CC 授权）：2020 中餐厅第四季发布会上的赵丽颖，仅供「拒绝 · 名人首帧」用例；
  // 960px 是 Wikimedia 标准缩略图宽度。网关拉不到时用例会记「请求异常」而不是「已拒绝」，左栏可换成自己的图
  sensitiveFace: 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/bb/Zhao_Liying_at_Chinese_Restaurant_S4_Announcement_Conference%2C_31_July_2020_%28cropped%29.jpg/960px-Zhao_Liying_at_Chinese_Restaurant_S4_Announcement_Conference%2C_31_July_2020_%28cropped%29.jpg',
}

/** 历史版本的默认链接：`videotest-ui` 里存的若仍是这些（用户没手改过），加载时换成当前默认 */
const VIDEO_LEGACY_DEFAULT_URLS: Record<keyof typeof VIDEO_DEFAULT_URLS, string[]> = {
  firstFrame: [
    'https://upload.wikimedia.org/wikipedia/commons/thumb/4/47/PNG_transparency_demonstration_1.png/320px-PNG_transparency_demonstration_1.png',
    'https://upload.wikimedia.org/wikipedia/commons/thumb/4/47/PNG_transparency_demonstration_1.png/960px-PNG_transparency_demonstration_1.png',
    'https://ark-project.tos-cn-beijing.volces.com/doc_image/seepro_first_frame.jpeg',
  ],
  lastFrame: [
    'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3f/Fronalpstock_big.jpg/320px-Fronalpstock_big.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3f/Fronalpstock_big.jpg/960px-Fronalpstock_big.jpg',
    'https://ark-project.tos-cn-beijing.volces.com/doc_image/seepro_last_frame.jpeg',
  ],
  refImage: [
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a7/Camponotus_flavomarginatus_ant.jpg/320px-Camponotus_flavomarginatus_ant.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a7/Camponotus_flavomarginatus_ant.jpg/960px-Camponotus_flavomarginatus_ant.jpg',
    'https://ark-project.tos-cn-beijing.volces.com/doc_image/r2v_tea_pic1.jpg',
  ],
  refVideo: [
    'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
    'https://ark-project.tos-cn-beijing.volces.com/doc_video/r2v_tea_video1.mp4',
  ],
  refAudio: [
    'https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3',
    'https://ark-project.tos-cn-beijing.volces.com/doc_audio/r2v_tea_audio1.mp3',
  ],
  sensitiveFace: [
    'https://upload.wikimedia.org/wikipedia/commons/thumb/b/bb/Zhao_Liying_at_Chinese_Restaurant_S4_Announcement_Conference%2C_31_July_2020_%28cropped%29.jpg/640px-Zhao_Liying_at_Chinese_Restaurant_S4_Announcement_Conference%2C_31_July_2020_%28cropped%29.jpg',
  ],
}
function videoUrlOrDefault(saved: string | undefined, role: keyof typeof VIDEO_DEFAULT_URLS): string {
  const def = VIDEO_DEFAULT_URLS[role]
  if (saved == null) return def
  return VIDEO_LEGACY_DEFAULT_URLS[role].includes(saved.trim()) ? def : saved
}

/** 切协议时只替换仍等于该协议默认值的槽，用户手改过的 URL 不动 */
function applyProtocolDefaultUrls(next: VideoApiType, prev: VideoMediaUrls): VideoMediaUrls {
  const seedanceDef = (role: keyof typeof VIDEO_DEFAULT_URLS, v: string) => v === VIDEO_DEFAULT_URLS[role] || VIDEO_LEGACY_DEFAULT_URLS[role].includes(v)
  const omniDef = (role: keyof typeof OMNI_DEFAULT_URLS, v: string) => v === OMNI_DEFAULT_URLS[role]
  if (next === 'google-omni') {
    return {
      ...prev,
      firstFrame: seedanceDef('firstFrame', prev.firstFrame) ? OMNI_DEFAULT_URLS.firstFrame : prev.firstFrame,
      lastFrame: seedanceDef('lastFrame', prev.lastFrame) ? OMNI_DEFAULT_URLS.lastFrame : prev.lastFrame,
      refImage: seedanceDef('refImage', prev.refImage) ? OMNI_DEFAULT_URLS.refImage : prev.refImage,
      refVideo: seedanceDef('refVideo', prev.refVideo) ? OMNI_DEFAULT_URLS.refVideo : prev.refVideo,
    }
  }
  return {
    ...prev,
    firstFrame: omniDef('firstFrame', prev.firstFrame) ? VIDEO_DEFAULT_URLS.firstFrame : prev.firstFrame,
    lastFrame: omniDef('lastFrame', prev.lastFrame) ? VIDEO_DEFAULT_URLS.lastFrame : prev.lastFrame,
    refImage: omniDef('refImage', prev.refImage) ? VIDEO_DEFAULT_URLS.refImage : prev.refImage,
    refVideo: omniDef('refVideo', prev.refVideo) ? VIDEO_DEFAULT_URLS.refVideo : prev.refVideo,
  }
}

/** 网关服务端拉素材失败（TOS fetch 4xx/5xx）——这是素材链接的问题，不是模型拒绝，不能算「已拒绝」 */
function videoIsMediaFetchError(err: string | null | undefined): boolean {
  if (!err) return false
  return /素材转换失败|素材跨域读失败|Failed to download media|fetch object return status code|failed to fetch (image|video|audio|media)/i.test(err)
}

interface VideoChannel { id: string; name: string; baseUrl: string; apiKeyEnc: string; keyMask: string }
interface VideoMediaUrls {
  firstFrame: string
  lastFrame: string
  refImage: string
  refVideo: string
  refAudio: string
  sensitiveFace: string
  /** Kling 主体 / 音色素材槽位 */
  elementFront: string
  elementSide: string
  elementBack: string
  personFront: string
  personOther1: string
  personOther2: string
  elementVideo: string
  voiceAudio: string
}
interface VideoPlan {
  kind: 'task' | 'openapi'
  endpoint: string
  method: string
  headers: Record<string, string>
  body: Record<string, unknown>
}
interface VideoCase {
  id: string
  def: VideoCaseDef
  kind: VideoCaseKind
  name: string
  desc: string
  selected: boolean
  expanded: boolean
  status: 'idle' | 'running' | 'pass' | 'fail' | 'error'
  editedPreview: string | null
  result: VideoRecord | null
}
interface VideoAssets {
  groupId: string | null
  firstFrame?: string
  lastFrame?: string
  refImage?: string
  refVideo?: string
  refAudio?: string
}

/** 尾帧是 jpeg 直链：<img> 读 naturalWidth/Height 不需要 CORS */
function videoImageSize(url: string, ms: number): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const timer = setTimeout(() => { img.src = ''; reject(new Error('尾帧加载超时')) }, ms)
    img.onload = () => { clearTimeout(timer); resolve({ w: img.naturalWidth, h: img.naturalHeight }) }
    img.onerror = () => { clearTimeout(timer); reject(new Error('尾帧加载失败')) }
    img.src = url
  })
}

function videoUid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7) }
function videoEsc(s: unknown) { return String(s ?? '') }

function videoRemoteSrc(rec: VideoRecord): string | null {
  const uri = rec.targets.outputUri
  if (typeof uri === 'string' && videoIsRemoteHttpUrl(uri)) return uri
  if (rec.videoUrl && videoIsRemoteHttpUrl(rec.videoUrl)) return rec.videoUrl
  return rec.videoUrl
}

function videoDisplayUrl(rec: VideoRecord): string {
  const uri = rec.targets.outputUri
  if (typeof uri === 'string' && videoIsRemoteHttpUrl(uri)) return uri
  return rec.videoUrl || ''
}
function videoTrimUrl(s: string) { return s.trim() }

function videoLoadChannels(): VideoChannel[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = kvGet(VIDEO_CH_KEY)
    if (raw) { const l = JSON.parse(raw); if (Array.isArray(l)) return l }
  } catch { /* ignore */ }
  return []
}

function videoLoadUi(): {
  apiType?: VideoApiType; model?: string; prompt?: string; testMaterials?: boolean; concurrency?: number
  firstFrame?: string; lastFrame?: string; refImage?: string; refVideo?: string; refAudio?: string; sensitiveFace?: string
  elementFront?: string; elementSide?: string; elementBack?: string
  personFront?: string; personOther1?: string; personOther2?: string
  elementVideo?: string; voiceAudio?: string
} {
  if (typeof window === 'undefined') return {}
  try {
    const raw = kvGet(VIDEO_UI_KEY)
    if (raw) { const c = JSON.parse(raw); return c && typeof c === 'object' ? c : {} }
  } catch { /* ignore */ }
  return {}
}

async function videoLoadHistory(): Promise<VideoRecord[]> {
  const list = await historyDbGetAll<VideoRecord>('videotest')
  return list.sort((a, b) => b.time - a.time)
}

async function videoHistTrim(): Promise<void> {
  const list = await videoLoadHistory()
  const keep = new Set(videoTrimByBatch(list).map(r => r.id))
  const overflow = list.filter(r => !keep.has(r.id))
  if (overflow.length) await historyDbDeleteMany('videotest', overflow.map(r => r.id))
}

function videoHeaders(apiKey: string): Record<string, string> {
  return { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }
}

async function videoFetch(url: string, ms: number, init: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } finally {
    window.clearTimeout(timer)
  }
}

function videoParseJson(text: string): any {
  try { return JSON.parse(text) } catch { return null }
}

function videoFormatBody(body: string): string {
  if (!body) return ''
  try { return JSON.stringify(JSON.parse(body), null, 2) } catch { return body }
}

function videoOpenApiError(json: any, httpStatus: number, text: string): string | null {
  const metaErr = json?.ResponseMetadata?.Error
  if (metaErr?.Message || metaErr?.Code) return `${metaErr.Code || 'Error'}: ${metaErr.Message || ''}`.trim()
  if (json?.error?.message) return `${json.error.code || 'error'}: ${json.error.message}`
  if (httpStatus >= 400) return text.slice(0, 400) || `HTTP ${httpStatus}`
  return null
}

function videoTaskError(json: any): string | null {
  return formatVideoTaskError(parseVideoTaskError(json).detail)
}

function videoExtractTaskId(json: any): string | null {
  return json?.id || json?.task_id || json?.data?.id || json?.data?.task_id || null
}

function videoExtractStatus(json: any): string {
  return String(json?.status || json?.data?.status || json?.task?.status || '').toLowerCase()
}

function videoTaskSucceeded(st: string) {
  return st === 'succeeded' || st === 'success' || st === 'completed'
}

function videoTaskFailed(st: string) {
  // expired：任务排队或运行超过 execution_expires_after 被官方终止，不会再变
  return st === 'failed' || st === 'failure' || st === 'cancelled' || st === 'expired'
}

function videoExtractVideoUrl(json: any): string | null {
  return json?.content?.video_url
    || json?.data?.content?.video_url
    || json?.data?.data?.content?.video_url
    || json?.result_url
    || json?.data?.result_url
    || null
}

function videoMediaItems(urls: VideoMediaUrls, testMaterials: boolean, assets: VideoAssets | null, roles: VideoRoleSpec[]) {
  const skipped: string[] = []
  const content: Record<string, unknown>[] = []
  let missing: string | null = null
  for (const r of roles) {
    const raw = videoTrimUrl(urls[r.key])
    if (!raw) { skipped.push(r.role + '（未提供 URL，已跳过）'); continue }
    let url = raw
    if (testMaterials) {
      const id = assets?.[r.key]
      if (!id) {
        if (!missing) missing = r.role
        url = `asset://{{${r.role}}}`
      } else {
        url = `asset://${id}`
      }
    }
    if (r.type === 'image_url') content.push({ type: 'image_url', image_url: { url }, role: r.role })
    else if (r.type === 'video_url') content.push({ type: 'video_url', video_url: { url }, role: r.role })
    else content.push({ type: 'audio_url', audio_url: { url }, role: r.role })
  }
  return { content, skipped, missing }
}

function videoBuildPlan(def: VideoCaseDef, model: string, prompt: string, urls: VideoMediaUrls, testMaterials: boolean, assets: VideoAssets | null, draft: VideoDraftRef | null = null): { plan: VideoPlan; skipped: string[]; missing: string | null; targets: Record<string, string | number | boolean | null> } {
  const kind = def.kind
  if (kind === 'material-group') {
    return {
      plan: {
        kind: 'openapi',
        method: 'POST',
        endpoint: videoAssetEndpoint('CreateAssetGroup'),
        headers: { Authorization: 'Bearer {{APIKEY}}', 'Content-Type': 'application/json' },
        body: { Name: `videotest-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}`, Description: '视频接口测试自动创建', GroupType: 'AIGC' },
      },
      skipped: [], missing: null, targets: {},
    }
  }
  if (kind === 'material-assets') {
    const items = [
      urls.firstFrame && { URL: urls.firstFrame, Name: 'first_frame', AssetType: 'Image' },
      urls.lastFrame && { URL: urls.lastFrame, Name: 'last_frame', AssetType: 'Image' },
      urls.refImage && { URL: urls.refImage, Name: 'reference_image', AssetType: 'Image' },
      urls.refVideo && { URL: urls.refVideo, Name: 'reference_video', AssetType: 'Video' },
      urls.refAudio && { URL: urls.refAudio, Name: 'reference_audio', AssetType: 'Audio' },
    ].filter(Boolean)
    return {
      plan: {
        kind: 'openapi',
        method: 'POST',
        endpoint: videoAssetEndpoint('CreateAsset'),
        headers: { Authorization: 'Bearer {{APIKEY}}', 'Content-Type': 'application/json' },
        body: { GroupId: assets?.groupId || '{{GROUP_ID}}', items },
      },
      skipped: [], missing: assets?.groupId ? null : '素材组尚未创建', targets: {},
    }
  }
  if (kind === 'material-asset-empty-name') {
    const url = videoTrimUrl(urls.firstFrame)
    return {
      plan: {
        kind: 'openapi',
        method: 'POST',
        endpoint: videoAssetEndpoint('CreateAsset'),
        headers: { Authorization: 'Bearer {{APIKEY}}', 'Content-Type': 'application/json' },
        body: { GroupId: assets?.groupId || '{{GROUP_ID}}', URL: url, AssetType: 'Image' },
      },
      skipped: [],
      missing: !assets?.groupId ? '素材组尚未创建' : (!url ? '首帧 URL（左栏为空）' : null),
      targets: {},
    }
  }
  if (kind === 'material-asset-error') {
    const url = def.assetError?.url || ''
    return {
      plan: {
        kind: 'openapi',
        method: 'POST',
        endpoint: videoAssetEndpoint('CreateAsset'),
        headers: { Authorization: 'Bearer {{APIKEY}}', 'Content-Type': 'application/json' },
        body: { GroupId: assets?.groupId || '{{GROUP_ID}}', Name: '', URL: url, AssetType: 'Image' },
      },
      skipped: [],
      missing: !assets?.groupId ? '素材组尚未创建' : (!url ? '用例缺少内置素材 URL' : null),
      targets: {},
    }
  }
  if (kind === 'material-asset-get') {
    const named = videoNamedAssets(assets)
    return {
      plan: {
        kind: 'openapi',
        method: 'POST',
        endpoint: videoAssetEndpoint('GetAsset'),
        headers: { Authorization: 'Bearer {{APIKEY}}', 'Content-Type': 'application/json' },
        body: { Id: named[0]?.id || '{{ASSET_ID}}' },
      },
      skipped: [],
      missing: named.length ? null : '请先运行「素材登记」',
      targets: {},
    }
  }
  if (kind === 'material-asset-list') {
    return {
      plan: {
        kind: 'openapi',
        method: 'POST',
        endpoint: videoAssetEndpoint('ListAssets'),
        headers: { Authorization: 'Bearer {{APIKEY}}', 'Content-Type': 'application/json' },
        body: videoAssetListBody(assets?.groupId || '{{GROUP_ID}}'),
      },
      skipped: [],
      missing: videoNamedAssets(assets).length ? null : '请先运行「素材登记」',
      targets: {},
    }
  }

  const text = { type: 'text', text: def.prompt ?? prompt }
  let content: Record<string, unknown>[] = [text]
  let skipped: string[] = []
  let missing: string | null = null
  const targets: Record<string, string | number | boolean | null> = {}

  const roles = VIDEO_KIND_ROLES[kind]
  if (roles) {
    const packed = videoMediaItems(urls, testMaterials, assets, roles)
    content = [text, ...packed.content]
    skipped = packed.skipped
    missing = packed.missing
    if (!packed.content.length) missing = `${roles.map(r => r.role).join(' / ')} URL（左栏为空）`
  } else if (kind === 'i2v-reject') {
    // 名人照始终走 https 直链：不把它登记进素材组，也不受「测试素材库」开关影响
    const face = videoTrimUrl(urls.sensitiveFace)
    if (!face) missing = '敏感人像 URL（左栏为空）'
    else content = [text, { type: 'image_url', image_url: { url: face }, role: 'first_frame' }]
  } else if (kind === 'draft-final') {
    content = videoDraftFinalContent(draft?.taskId ?? null)
    if (!draft) missing = '样片任务尚未成功（先跑「样片 · 480p」）'
    else {
      targets.draftTaskId = draft.taskId
      if (draft.duration) targets.draftDuration = draft.duration
      if (draft.w && draft.h) { targets.draftW = draft.w; targets.draftH = draft.h }
    }
  }

  const body: Record<string, unknown> = { model, content }
  for (const [k, v] of Object.entries(videoSeedanceView(def, model).params)) {
    if (v === undefined) continue
    body[k] = v
    targets[k] = v
  }

  return {
    plan: {
      kind: 'task',
      method: 'POST',
      endpoint: VIDEO_TASK_ENDPOINT,
      headers: { Authorization: 'Bearer {{APIKEY}}', 'Content-Type': 'application/json' },
      body,
    },
    skipped, missing, targets,
  }
}

function videoPlanPreview(plan: VideoPlan): string {
  return JSON.stringify(plan.body, null, 2)
}

function videoParseEditedPreview(plan: VideoPlan, raw: string): VideoPlan {
  const body = JSON.parse(raw)
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('请求体必须是 JSON 对象')
  return { ...plan, body }
}

const VIDEO_NEGATIVE_CHECK_NAMES = ['预期拒绝', '预期不支持']

/** 拒绝 / 不支持类：ok 表示「按预期完成」，由判定项决定；真出片的「不支持」走正向流程，ok 保持探测结果 */
function videoSettleOk(rec: VideoRecord): boolean {
  if (!videoIsNegative(rec)) return rec.ok
  const neg = rec.checks.find(x => VIDEO_NEGATIVE_CHECK_NAMES.includes(x.name) && !x.info)
  return neg ? neg.pass : rec.ok
}

function videoCaseStatus(rec: VideoRecord): 'pass' | 'fail' | 'error' {
  const v = videoVerdict(rec.checks)
  let status: 'pass' | 'fail' | 'error' = rec.ok ? (v.level === 'ok' ? 'pass' : 'fail') : 'error'
  if (status === 'pass' && rec.checks.some(x => !x.info && !x.pass)) status = 'fail'
  if (status === 'error' && rec.ok && v.level !== 'ok') status = 'fail'
  return status
}

function videoIsNegative(rec: Pick<VideoRecord, 'expect'>): boolean {
  return rec.expect === 'reject' || rec.expect === 'unsupported'
}

/** 拒绝 / 不支持类的判定：提交 4xx 或任务 failed 都算「已按预期拒绝」，真出片才算没拒 */
function videoNegativeOutcome(rec: VideoRecord): { rejected: boolean; produced: boolean; actual: string } {
  // mgmtProduced 只在资源确实建出时写入（Kling 是任务成功且查到资源，素材错误透传是同步返回 Result.Id），
  // 不需要 taskStatus 佐证；生成类仍要求任务成功且有成片地址，与报告侧 videoNegativeProduced 口径一致
  const produced = rec.targets.mgmtProduced === true || (videoTaskSucceeded(rec.taskStatus || '') && !!rec.videoUrl)
  const http4xx = rec.status >= 400 && rec.status < 500
  // 提交 4xx 不会写入 taskId；查询 4xx 已有 taskId，只是轮询终态，不能算模型拒绝
  const submitRejected = http4xx && !rec.taskId
  // 可灵参数错误经常是 HTTP 200 + code≠0，没有任务 id。只认 Kling，避免改 Seedance 的 4xx 口径。
  const businessRejected = klingBusinessRejected(rec.status, rec.taskId, rec.targets.klingCode)
  // expired 是超过 execution_expires_after 被调度终止：请求已被接受，不是模型拒绝，按超时记请求异常
  const expired = (rec.taskStatus || '').toLowerCase() === 'expired'
  const taskFailed = videoTaskFailed(rec.taskStatus || '') && !expired
  const mediaFetchErr = videoIsMediaFetchError(rec.error)
  const rejected = !produced && !mediaFetchErr && (submitRejected || businessRejected || taskFailed)
  const actual = produced ? (rec.targets.mgmtProduced === true && !rec.videoUrl ? '任务成功并建出资源' : '任务成功并出片')
    : mediaFetchErr ? (omniIsCorsError(rec.error)
      ? `素材跨域读失败（浏览器 fetch 被拦，不是模型拒绝，请换左栏链接）· ${rec.error}`
      : `素材拉取失败（网关取不到图，不是模型拒绝，请换左栏「敏感人像」链接）· ${rec.error}`)
    : submitRejected ? `HTTP ${rec.status} 已拒绝${rec.error ? ' · ' + rec.error : ''}`
    : businessRejected ? `HTTP ${rec.status} · code ${rec.targets.klingCode} 已拒绝${rec.error ? ' · ' + rec.error : ''}`
    : expired ? `任务 expired（已被接受，后因超过 execution_expires_after 被终止，属调度超时、不是拒绝）${rec.error ? ' · ' + rec.error : ''}`
    : taskFailed ? `任务 ${rec.taskStatus}${rec.error ? ' · ' + rec.error : ''}`
    : rec.status ? `HTTP ${rec.status}${rec.taskStatus ? ' · 任务 ' + rec.taskStatus : ''}${rec.error ? ' · ' + rec.error : ''}`
    : (rec.error || '无响应')
  return { rejected, produced, actual: actual.length > 200 ? actual.slice(0, 200) + '…' : actual }
}

function videoBuildChecks(rec: VideoRecord): VideoCheck[] {
  const checks: VideoCheck[] = []
  const negative = videoIsNegative(rec)
  const httpOk = rec.status >= 200 && rec.status < 300
  if (typeof rec.targets.omniTransport === 'string') {
    checks.push({ name: '传输', target: rec.targets.omniTransport, actual: rec.targets.omniTransport, pass: true, info: true })
  }
  if (typeof rec.targets.delivery === 'string') {
    checks.push({ name: '成片交付', target: rec.targets.delivery, actual: rec.targets.delivery, pass: true, info: true })
  }

  if (videoApiTypeOf(rec.apiType) === 'happywan') {
    checks.push(...happywanAssembleChecks(rec))
    return checks
  }

  if (negative) {
    const out = videoNegativeOutcome(rec)
    if (rec.expect === 'reject') {
      checks.push({ name: '预期拒绝', target: '4xx 或任务 failed', actual: out.actual, pass: out.rejected })
      if (videoShouldCheckErrorBody(rec)) checks.push(...videoBuildErrorBodyChecks(rec))
      if (rec.kind === 'material-asset-error' && rec.assetError) {
        checks.push(...videoAssetErrorChecks({ ...rec.assetError, status: rec.status }))
      }
      return checks
    }
    if (!out.produced) {
      checks.push({ name: '预期不支持', target: `4xx 或任务 failed（能力表：${videoCapabilityHint(rec)}）`, actual: out.actual, pass: out.rejected })
      if (videoShouldCheckErrorBody(rec)) checks.push(...videoBuildErrorBodyChecks(rec))
      return checks
    }
    checks.push({ name: '预期不支持', target: `能力表：${videoCapabilityHint(rec)}`, actual: '任务成功并出片 · 能力表可能过期，请核对', pass: true, info: true })
  }

  if (videoApiTypeOf(rec.apiType) === 'minimax') {
    checks.push(...minimaxBuildChecks(rec))
    return checks
  }
  if (videoApiTypeOf(rec.apiType) === 'kling') {
    checks.push(...(klingIsManagementKind(rec.kind) ? klingAssetBuildChecks(rec) : klingBuildChecks(rec)))
    return checks
  }

  checks.push({ name: rec.kind.startsWith('material') ? 'OpenAPI 请求成功' : '请求成功', target: 'HTTP 2xx', actual: rec.status ? `HTTP ${rec.status}` : '无响应', pass: httpOk })

  if (!negative && videoShouldCheckErrorBody(rec)) {
    checks.push(...videoBuildErrorBodyChecks(rec))
    if (rec.status >= 400) return checks
  }

  for (const skip of rec.skippedRoles || []) {
    checks.push({ name: '素材角色', target: '已提供', actual: skip, pass: true, info: true })
  }

  if (rec.kind === 'material-asset-empty-name' && rec.assetEmptyName) {
    checks.push(...videoAssetEmptyNameChecks(rec.assetEmptyName))
    return checks
  }
  if ((rec.kind === 'material-asset-get' || rec.kind === 'material-asset-list') && rec.assetQuery?.queried) {
    checks.push(...videoAssetQueryChecks(rec.assetQuery))
    return checks
  }
  if (videoIsMaterialKind(rec.kind)) {
    const label = rec.kind === 'material-group' ? '素材组'
      : rec.kind === 'material-asset-get' ? '素材查询'
        : rec.kind === 'material-asset-list' ? '素材列表'
          : '素材登记'
    checks.push({ name: label, target: '成功', actual: rec.ok ? (rec.taskId || 'ok') : (rec.error || '失败'), pass: rec.ok })
    return checks
  }

  if (rec.taskStatus) {
    checks.push({ name: '任务状态', target: 'succeeded', actual: rec.taskStatus, pass: videoTaskSucceeded(rec.taskStatus) })
  }
  checks.push({ name: '视频地址', target: 'content.video_url', actual: rec.videoUrl || '无', pass: !!rec.videoUrl })
  if (videoApiTypeOf(rec.apiType) !== 'google-omni') {
    const remote = videoOfficialLink(rec)
    if (remote) {
      const official = videoOfficialUrlVerdict(rec.model, remote)
      checks.push({ name: '官方域名', target: official.target, actual: official.actual, pass: official.pass })
    }
  }
  const probeOk = !!(rec.probe && rec.probe.w && rec.probe.h && rec.probe.duration > 0)
  if (!probeOk && rec.targets.output_format === 'mov' && rec.videoUrl) {
    // mov 是 H.264 yuv444p + PCM，浏览器多半解不了；出片与否由「视频地址」判，元数据请用本地播放器核对
    checks.push({ name: '成片元数据', target: '可读宽高时长', actual: `mov（yuv444p）浏览器读不出元数据，请用 VLC / IINA 核对${rec.error ? ' · ' + rec.error : ''}`, pass: true, info: true })
  } else {
    checks.push({ name: '成片元数据', target: '可读宽高时长', actual: rec.probe ? `${rec.probe.w}×${rec.probe.h} · ${rec.probe.duration.toFixed(2)}s` : (rec.error && !rec.probe ? rec.error : '未读到'), pass: probeOk })
  }

  const wantRes = rec.targets.resolution
  if (typeof wantRes === 'string' && rec.probe) {
    const hit = vidCheckResolution(wantRes, rec.probe.w, rec.probe.h, VIDEO_RESOLUTION_TOL)
    if (hit) {
      checks.push({
        name: '分辨率',
        target: `${wantRes}（面积 ±${Math.round(VIDEO_RESOLUTION_TOL * 100)}% 或短边 ±5%）`,
        actual: hit.via === 'short'
          ? `${rec.probe.w}×${rec.probe.h} · 短边档 ${hit.target}`
          : hit.via === 'area'
            ? `${rec.probe.w}×${rec.probe.h} · 面积档 ${hit.target}（偏差 ${hit.devPct}%）`
            : `${rec.probe.w}×${rec.probe.h} → 最近 ${hit.nearest}（面积 ${hit.areaDevPct}% / 短边 ${hit.shortDevPct}%）`,
        pass: hit.pass,
      })
    }
  }

  const wantDur = rec.targets.duration
  if (wantDur === -1 && rec.kind === 't2v') {
    // 智能时长的范围只对文生判。2.5 编辑的 -1 跟随原视频，成片可能短约 0.4s、回显又按帧数/24 向下取整，
    // 4s 原视频会回显 3，套 [4,30] 会误判；编辑改由成片比回显 ±1s，2.5 另比参考视频
    checks.push(...videoAutoDurationChecks(rec.model, rec.targets, rec.probe))
  } else if (typeof wantDur === 'number' && wantDur > 0 && rec.probe) {
    const diff = Math.abs(rec.probe.duration - wantDur)
    checks.push({ name: '时长', target: `${wantDur}s ±${VIDEO_DURATION_TOL}s`, actual: `${rec.probe.duration.toFixed(2)}s`, pass: diff <= VIDEO_DURATION_TOL })
  } else if (rec.probe && typeof rec.targets.echoDuration === 'number') {
    const echo = rec.targets.echoDuration
    const diff = Math.abs(rec.probe.duration - echo)
    checks.push({ name: '时长', target: `回显 ${echo}s ±${VIDEO_DURATION_TOL}s`, actual: `${rec.probe.duration.toFixed(2)}s`, pass: diff <= VIDEO_DURATION_TOL })
  }

  const wantRatio = rec.targets.ratio
  if (typeof wantRatio === 'string' && rec.probe) {
    const ratioTarget = wantRatio === 'adaptive'
      ? (typeof rec.targets.echoRatio === 'string' && rec.targets.echoRatio !== 'adaptive' ? rec.targets.echoRatio : null)
      : wantRatio
    if (ratioTarget) {
      const hit = vidCheckRatio(ratioTarget, rec.probe.w, rec.probe.h, VIDEO_RATIO_TOL)
      checks.push({
        name: '宽高比',
        target: `${ratioTarget}${wantRatio === 'adaptive' ? '（adaptive 回显）' : ''} ±5%`,
        actual: hit ? `${vidAspectRatio(rec.probe.w, rec.probe.h)}（偏差 ${hit.devPct}%）` : `${rec.probe.w}×${rec.probe.h}`,
        pass: hit ? hit.pass : false,
      })
    } else if (wantRatio === 'adaptive') {
      checks.push({ name: '宽高比', target: 'adaptive（无回显，只要求可读）', actual: vidAspectRatio(rec.probe.w, rec.probe.h), pass: true, info: true })
    }
  }

  const wantAudio = rec.targets.generate_audio
  if (typeof wantAudio === 'boolean' && rec.probe) {
    const has = rec.probe.hasAudio
    if (has == null) {
      checks.push({ name: '音轨', target: wantAudio ? '有音轨' : '无音轨', actual: '无法判断（浏览器测不出）', pass: true, info: true })
    } else {
      checks.push({ name: '音轨', target: wantAudio ? '有音轨' : '无音轨', actual: has ? '有音轨' : '无音轨', pass: has === wantAudio })
    }
  }

  const wantSeed = rec.targets.seed
  if (typeof wantSeed === 'number') {
    const echo = rec.targets.echoSeed
    if (typeof echo === 'number') {
      checks.push({ name: 'seed', target: String(wantSeed), actual: `回显 ${echo}`, pass: echo === wantSeed })
    } else {
      checks.push({ name: 'seed', target: String(wantSeed), actual: rec.ok ? '任务已接受（响应未回显 seed）' : (rec.error || '未接受'), pass: rec.ok, info: true })
    }
  }
  if (rec.targets.watermark != null) {
    checks.push({ name: 'watermark', target: String(rec.targets.watermark), actual: rec.ok ? '任务已接受（画面水印需人工看）' : (rec.error || '未接受'), pass: rec.ok, info: true })
  }
  if (videoTaskSucceeded(rec.taskStatus || '')) {
    checks.push(...videoFeatureChecks({ model: rec.model, kind: rec.kind, targets: rec.targets, probe: rec.probe }))
  }
  if (rec.usage) {
    const tokens = rec.usage.total_tokens ?? rec.usage.completion_tokens
    if (tokens != null) checks.push({ name: 'usage', target: 'total_tokens', actual: tokens, pass: true, info: true })
  }
  return checks
}

function videoCapabilityHint(rec: Pick<VideoRecord, 'model' | 'apiType' | 'caseId'>): string {
  if (videoApiTypeOf(rec.apiType) === 'minimax') return minimaxCapabilityHint(rec.model)
  if (videoApiTypeOf(rec.apiType) === 'kling') return klingCapabilityHint(rec.model, rec.caseId)
  if (videoApiTypeOf(rec.apiType) === 'happywan') return happywanCapabilityHint(rec.model)
  if (videoApiTypeOf(rec.apiType) === 'google-omni' && omniIs720OnlyModel(rec.model)) return '仅 720p'
  const def = VIDEO_CASE_DEFS.find(d => d.id === rec.caseId)
  if (def && !videoModelMeetsRequirement(rec.model, def.requires)) return VIDEO_REQUIREMENT_LABEL[def.requires!]
  const res = def ? videoSeedanceView(def, rec.model).params.resolution : undefined
  if (res && videoIsSeedance26(rec.model) && res.toLowerCase() === '480p') return '不支持 480p'
  return `最高 ${videoModelMaxResolutionLabel(rec.model)}`
}

/** 用例分辨率超出模型能力表、或模型不满足用例要求的能力（如样片仅 2.5、2.6 无 480p）时按「预期不支持」判定；未知档位（500p）不参与 */
function videoExpectFor(def: VideoCaseDef, model: string, apiType: VideoApiType = 'seedance'): VideoExpect {
  if (def.expect === 'reject') return 'reject'
  if (apiType === 'google-omni') {
    return omniSupportsResolution(model, def.params.resolution) ? 'success' : 'unsupported'
  }
  if (apiType === 'minimax') return minimaxExpect(def, model)
  if (apiType === 'kling') return klingExpect(def, model)
  if (apiType === 'happywan') return happywanExpect(def, model)
  return videoSeedanceExpect(def, model)
}

function videoBuildCases(testMaterials: boolean, apiType: VideoApiType = 'seedance', model = ''): VideoCase[] {
  const defs = apiType === 'google-omni'
    ? OMNI_CASE_DEFS
    : apiType === 'minimax'
      ? minimaxCaseDefsFor(model || MINIMAX_DEFAULT_MODEL)
      : apiType === 'kling'
        ? klingCaseDefsFor(model || KLING_DEFAULT_MODEL)
        : apiType === 'happywan'
          ? happywanCaseDefsFor(model || HAPPYWAN_DEFAULT_MODEL)
          : (testMaterials ? [...VIDEO_MATERIAL_DEFS, ...VIDEO_CASE_DEFS] : VIDEO_CASE_DEFS)
  return defs.map(d => ({
    id: d.id,
    def: d,
    kind: d.kind,
    name: d.name,
    desc: d.desc,
    selected: true,
    expanded: false,
    status: 'idle',
    editedPreview: null,
    result: null,
  }))
}

function videoMergeCases(prev: VideoCase[], next: VideoCase[]): VideoCase[] {
  return next.map(n => {
    const old = prev.find(p => p.id === n.id)
    if (!old) return n
    return { ...n, selected: old.selected, expanded: old.expanded, status: old.status, result: old.result, editedPreview: old.editedPreview }
  })
}

/** Kling 删除用例的手改预览只对当前这批有效：新批/清会话时清掉，免得拿上一批会话的 id 发请求 */
function videoClearKlingDeleteEdits(list: VideoCase[]) {
  for (const c of list) if (klingIsDeleteKind(c.kind)) c.editedPreview = null
}

function videoDownloadText(name: string, content: string, mime: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type: mime }))
  a.download = name
  document.body.appendChild(a)
  a.click()
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 500)
}

function videoWithExpandedScrollAreas<T>(root: HTMLElement, fn: () => Promise<T>): Promise<T> {
  const els = Array.from(root.querySelectorAll<HTMLElement>('[data-export-scroll]'))
  const saved = els.map(el => ({ maxHeight: el.style.maxHeight, overflowY: el.style.overflowY, overflowX: el.style.overflowX }))
  els.forEach(el => { el.style.maxHeight = 'none'; el.style.overflowY = 'visible'; el.style.overflowX = 'visible' })
  return fn().finally(() => els.forEach((el, i) => { el.style.maxHeight = saved[i].maxHeight; el.style.overflowY = saved[i].overflowY; el.style.overflowX = saved[i].overflowX }))
}

async function videoExportAsHtml(rootEl: HTMLElement, filename: string) {
  try {
    await videoWithExpandedScrollAreas(rootEl, async () => {
      const clone = rootEl.cloneNode(true) as HTMLElement
      clone.querySelectorAll('[data-html2canvas-ignore]').forEach(el => el.remove())
      clone.querySelectorAll('video').forEach(el => {
        const src = el.getAttribute('src') || ''
        if (src.startsWith('blob:') || src.startsWith('data:')) {
          el.removeAttribute('src')
          el.removeAttribute('srcObject')
        }
      })
      const varNames = ['bg', 's1', 's2', 'border', 'borderHard', 'text', 't2', 't3', 'accent', 'accentFg', 'accentSub', 'accentSubHard', 'primary', 'primaryFg', 'sidebar', 'code', 'shadow', 'shadowMd', 'ok', 'okBg', 'err', 'errBg', 'warn', 'warnBg', 'inputBg', 'inputBorder']
      const cs = getComputedStyle(rootEl)
      const varsCss = ':root{' + varNames.map(n => `--${n}:${cs.getPropertyValue('--' + n).trim()}`).join(';') + '}'
      let appCss = ''
      for (const sheet of Array.from(document.styleSheets)) {
        try { for (const rule of Array.from(sheet.cssRules)) appCss += rule.cssText + '\n' } catch { /* skip */ }
      }
      const overrideCss = `
html,body{height:auto!important;min-height:0!important;overflow:auto!important;margin:0!important}
html{-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-size-adjust:100%}
body{
  padding:clamp(28px,6vw,72px) clamp(20px,5vw,56px) clamp(48px,8vw,96px);
  background:var(--bg);
  color:var(--text);
  font:15px/1.55 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter","PingFang SC","Hiragino Sans GB",system-ui,sans-serif;
}
[data-video-export-root]{width:100%!important;max-width:1120px;margin:0 auto;padding:0!important;border-radius:0!important}
[data-video-export-root] *{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;box-shadow:none!important;animation:none!important;transition:none!important}
[data-video-export-root] video{max-width:100%;max-height:260px;background:#000}
.overflow-hidden{overflow:visible!important}
[data-export-scroll]{max-height:none!important;overflow:visible!important}
@media print{
  body{padding:0;background:#fff}
  [data-video-export-root]{max-width:none}
  [data-video-export-root]>*{break-inside:avoid}
}
`
      const htmlContent = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>视频接口测试报告</title><style>${varsCss}\n${appCss}\n${overrideCss}</style></head><body>${clone.outerHTML}</body></html>`
      videoDownloadText(filename, htmlContent, 'text/html;charset=utf-8')
    })
  } catch (e) {
    console.error('[videoExportAsHtml]', e)
    window.alert('导出 HTML 失败，请稍后重试。')
  }
}

function videoExportFilename(): string {
  const t = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`
  return `videotest-report-${stamp}.html`
}

type VideoChFormState = { name: string; baseUrl: string; apiKey: string }

const VideoChannelsPane = React.memo(function VideoChannelsPane({
  channels, activeChId, chForm, editingChId, apiType,
  onSetActive, onEdit, onCopy, onDelete, onSave, onChFormChange, onClearForm,
}: {
  channels: VideoChannel[]; activeChId: string | null; chForm: VideoChFormState; editingChId: string | null
  apiType: VideoApiType
  onSetActive: (id: string) => void; onEdit: (c: VideoChannel) => void; onCopy: (c: VideoChannel) => void; onDelete: (id: string) => void
  onSave: () => void; onChFormChange: React.Dispatch<React.SetStateAction<VideoChFormState>>; onClearForm: () => void
}) {
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <p className="text-sm font-bold mb-3" style={{ color: 'var(--text)' }}>已保存的渠道 <span className="inline-flex items-center justify-center rounded-full px-2 py-0.5 text-xs font-bold ml-1" style={{ background: 'var(--accentSub)', color: 'var(--accent)' }}>{channels.length}</span></p>
        {channels.length === 0 && <p className="text-xs mb-3" style={{ color: 'var(--t3)' }}>还没有渠道，请在下方添加。</p>}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {channels.map(c => (
            <div key={c.id} className="rounded-2xl p-4 relative" style={{ border: `1px solid ${c.id === activeChId ? 'var(--accent)' : 'var(--border)'}`, background: c.id === activeChId ? 'var(--accentSub)' : 'var(--s1)' }}>
              {c.id === activeChId && <span className="absolute top-3 right-4 text-[11px] font-bold" style={{ color: 'var(--accent)' }}>✓ 当前使用</span>}
              <div className="text-sm font-bold pr-16 truncate" style={{ color: 'var(--text)' }}>{c.name}</div>
              <div className="text-xs break-all mt-1" style={{ color: 'var(--t3)' }}>{c.baseUrl}</div>
              <div className="text-[11px] font-mono mt-1" style={{ color: 'var(--t3)' }}>{c.keyMask || '（未设置）'}</div>
              <div className="flex gap-2 mt-3 flex-wrap">
                <Btn small variant="soft" onClick={() => onSetActive(c.id)}>设为当前</Btn>
                <Btn small variant="soft" onClick={() => onEdit(c)}>编辑</Btn>
                <Btn small variant="soft" onClick={() => onCopy(c)}>复制</Btn>
                <Btn small variant="danger" onClick={() => onDelete(c.id)}>删除</Btn>
              </div>
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <p className="text-sm font-bold mb-3" style={{ color: 'var(--text)' }}>{editingChId ? '编辑渠道' : '添加新渠道'}</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label className="block mb-1.5">渠道名称（自定义标识）</Label>
            <CustomInput value={chForm.name} onChange={v => onChFormChange(f => ({ ...f, name: v }))} placeholder="例如：主线-oinone" />
          </div>
          <div>
            <Label className="block mb-1.5">baseUrl</Label>
            <CustomInput value={chForm.baseUrl} onChange={v => onChFormChange(f => ({ ...f, baseUrl: v }))} placeholder="https://api.oinone.top" />
          </div>
        </div>
        <div className="mt-3">
          <Label className="block mb-1.5">apiKey {editingChId ? '（留空表示保持不变，本地加密存储）' : ''}</Label>
          <CustomInput value={chForm.apiKey} onChange={v => onChFormChange(f => ({ ...f, apiKey: v }))} type="password" placeholder="sk-xxxxxxxx" />
        </div>
        <div className="flex items-center gap-3 mt-4">
          <Btn variant="primary" small={false} onClick={onSave}>保存渠道</Btn>
          <Btn variant="soft" onClick={onClearForm}>清空表单</Btn>
          <span className="text-[11px]" style={{ color: 'var(--t3)' }}>{
            apiType === 'google-omni'
              ? 'baseUrl 填网关根，工具会拼 /v1beta/interactions。apiKey 经 AES-GCM 加密。'
              : apiType === 'minimax'
                ? 'baseUrl 填网关根或官方根。含 oinone 或 ainowork（如 hk.ainowork.ai、api.ainowork.ai）时拼一次 /minimax/v2/...；路径里已有 /minimax 不再加。官方 api.minimax.io / api.minimax.cn 不加 /minimax。apiKey 经 AES-GCM 加密。'
                : apiType === 'kling'
                  ? 'baseUrl 填网关根或官方根。含 oinone 或 ainowork 时拼一次 /kling/text-to-video/… 与 /kling/tasks?task_ids=；路径里已有 /kling 不再加。官方 api-singapore.klingai.com 不加 /kling，也不插 /byteplus。apiKey 经 AES-GCM 加密。'
                  : apiType === 'happywan'
                    ? 'baseUrl 填网关根或官方根。含 oinone 或 ainowork 时拼一次 /qwen/api/v1/services/aigc/video-generation/video-synthesis 与 /qwen/api/v1/tasks/{id}；路径里已有 /qwen 不再加。官方工作空间域名与 maas.qwencloudapi.com 不加 /qwen，也不插 /byteplus。apiKey 经 AES-GCM 加密。'
                    : 'baseUrl 填网关根。含 oinone 或 ainowork 时拼 /byteplus/api/v3/... 与 /byteplus/?Action=…，否则不加 /byteplus。末尾已是 /byteplus 不会再加一次。apiKey 经 AES-GCM 加密。'
          }</span>
        </div>
      </Card>
    </div>
  )
})

function videoBatchPassText(b: VideoBatch): string {
  const scored = b.passed + b.failed + b.errored
  if (scored === 0 && b.unverified > 0) return `待核实 ${b.unverified}`
  return `通过 ${b.passed}/${scored}${b.unverified ? ` · 待核实 ${b.unverified}` : ''}`
}

const VideoHistoryPane = React.memo(function VideoHistoryPane({
  history, channels, exportBusy, fChannel, fModel, fResult, requeryingIds,
  onFChannel, onFModel, onFResult, onStartExport, onClearAll, onDetail, onDeleteOne, onRestore, onDeleteBatch, onRequery, onReprobe, onReprobeBatch,
}: {
  requeryingIds: Set<string>
  onRequery: (r: VideoRecord) => void
  onReprobe: (r: VideoRecord) => void
  onReprobeBatch: (records: VideoRecord[]) => void
  history: VideoRecord[]; channels: VideoChannel[]; exportBusy: boolean
  fChannel: string; fModel: string; fResult: string
  onFChannel: (v: string) => void; onFModel: (v: string) => void; onFResult: (v: string) => void
  onStartExport: (records: VideoRecord[]) => void
  onClearAll: () => void; onDetail: (r: VideoRecord) => void; onDeleteOne: (id: string) => void
  onRestore: (b: VideoBatch) => void; onDeleteBatch: (b: VideoBatch) => void
}) {
  const [flipped, setFlipped] = useState<Set<string>>(new Set())
  const batches = useMemo(() => {
    const filtered = history.filter(r => {
      if (fChannel && r.channelName !== fChannel) return false
      if (fModel && r.model !== fModel) return false
      if (fResult && videoScoreBucket(r) !== fResult) return false
      return true
    })
    return videoGroupBatches(filtered)
  }, [history, fChannel, fModel, fResult])
  const models = useMemo(() => Array.from(new Set(history.map(r => r.model).filter(Boolean))), [history])
  const isOpen = (id: string, idx: number) => (idx === 0 ? !flipped.has(id) : flipped.has(id))
  const toggle = (id: string) => setFlipped(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  return (
    <Card>
      <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
        <p className="text-sm font-bold" style={{ color: 'var(--text)' }}>历史测试记录</p>
        <Btn small variant="danger" onClick={onClearAll}>清空全部</Btn>
      </div>
      <div className="flex flex-wrap gap-2 mb-3">
        <div className="w-40"><CustomSelect value={fChannel} onChange={onFChannel} options={[{ value: '', label: '全部渠道' }, ...channels.map(c => ({ value: c.name, label: c.name }))]} /></div>
        <div className="w-48"><CustomSelect value={fModel} onChange={onFModel} options={[{ value: '', label: '全部模型' }, ...models.map(m => ({ value: m, label: m }))]} /></div>
        <div className="w-32"><CustomSelect value={fResult} onChange={onFResult} options={[{ value: '', label: '全部结果' }, { value: 'pass', label: '通过' }, { value: 'fail', label: '未通过' }, { value: 'error', label: '请求失败' }, { value: 'unverified', label: '待核实' }]} /></div>
      </div>
      {batches.length === 0 && <p className="text-xs py-8 text-center" style={{ color: 'var(--t3)' }}>还没有历史记录</p>}
      <div className="flex flex-col gap-3">
        {batches.map((b, idx) => {
          const open = isOpen(b.id, idx)
          const reprobeable = b.records.filter(r => videoCanReprobe(r))
          const reprobeBusy = reprobeable.some(r => requeryingIds.has(r.id))
          return (
            <div key={b.id} data-testid="videotest-batch" className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
              <div className="flex items-center gap-3 px-4 py-3 flex-wrap" style={{ background: 'var(--s1)' }}>
                <button className="text-left flex-1 min-w-0" onClick={() => toggle(b.id)}>
                  <div className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                    {videoFmtTime(b.startAt)}
                    {b.concurrency > 1 && <Badge>并发 {b.concurrency}</Badge>}
                    {b.legacy && <Badge>旧记录</Badge>}
                  </div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--t3)' }}>
                    {b.channelName || '—'} · {VIDEO_API_TYPE_LABEL[b.apiType]} · {b.models.join(' / ') || '—'} · {b.records.length} 个用例 · {videoBatchPassText(b)}
                  </div>
                </button>
                <Btn small variant="soft" onClick={() => onRestore(b)}>↺ 还原到工作台</Btn>
                {reprobeable.length > 0 && (
                  <Btn small variant="accent" disabled={reprobeBusy} onClick={() => onReprobeBatch(b.records)}>
                    {reprobeBusy ? '识别中…' : `↻ 重新识别未通过 (${reprobeable.length})`}
                  </Btn>
                )}
                <Btn small variant="soft" disabled={exportBusy} onClick={() => onStartExport(b.records)}>导出 HTML</Btn>
                <Btn small variant="danger" onClick={() => onDeleteBatch(b)}>删除本批</Btn>
              </div>
              {open && (
                <div style={{ borderTop: '1px solid var(--border)' }}>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left" style={{ background: 'var(--s1)', color: 'var(--t3)' }}>
                        <th className="px-3 py-2 font-semibold">用例</th>
                        <th className="px-3 py-2 font-semibold">判定</th>
                        <th className="px-3 py-2 font-semibold">HTTP</th>
                        <th className="px-3 py-2 font-semibold">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {b.records.map(r => {
                        const k = videoScoreBucket(r)
                        return (
                          <tr key={r.id} style={{ borderTop: '1px solid var(--border)' }}>
                            <td className="px-3 py-2">{r.caseName}</td>
                            <td className="px-3 py-2">{k === 'unverified' ? <Badge color="warn">待核实</Badge> : k === 'pass' ? <Badge color="ok">通过</Badge> : k === 'fail' ? <Badge color="err">未通过</Badge> : <Badge color="warn">失败</Badge>}</td>
                            <td className="px-3 py-2 font-mono">{r.status || '—'}</td>
                            <td className="px-3 py-2">
                              <Btn small variant="soft" onClick={() => onDetail(r)}>详情</Btn>
                              {videoCanRequery(r) && (
                                <Btn small variant="accent" disabled={requeryingIds.has(r.id)} onClick={() => onRequery(r)}>
                                  {requeryingIds.has(r.id) ? '查询中…' : '↻ 重试查询'}
                                </Btn>
                              )}
                              {videoCanReprobe(r) && (
                                <Btn small variant="accent" disabled={requeryingIds.has(r.id)} onClick={() => onReprobe(r)}>
                                  {requeryingIds.has(r.id) ? '识别中…' : '↻ 重新识别'}
                                </Btn>
                              )}
                              <Btn small variant="ghost" onClick={() => onDeleteOne(r.id)}>删除</Btn>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Card>
  )
})

function VideoApiTestTool() {
  const ui0 = videoLoadUi()
  const ui0ApiType = videoApiTypeOf(ui0.apiType)
  const [pane, setPane] = useState<'test' | 'channels' | 'history'>('test')
  const [channels, setChannels] = useState<VideoChannel[]>(() => videoLoadChannels())
  const [activeChId, setActiveChId] = useState<string | null>(() => (typeof window === 'undefined' ? null : kvGet(VIDEO_ACTIVE_KEY)))
  const [apiType, setApiType] = useState<VideoApiType>(ui0ApiType)
  const [model, setModel] = useState(ui0.model ?? videoDefaultModelFor(ui0ApiType))
  const [prompt, setPrompt] = useState(ui0.prompt ?? VIDEO_DEFAULT_PROMPT)
  const [testMaterials, setTestMaterials] = useState(ui0ApiType === 'seedance' && !!ui0.testMaterials)
  const [concurrency, setConcurrency] = useState(() => clampConcurrency(ui0.concurrency))
  const [urls, setUrls] = useState<VideoMediaUrls>(() => {
    const loaded: VideoMediaUrls = {
      firstFrame: videoUrlOrDefault(ui0.firstFrame, 'firstFrame'),
      lastFrame: videoUrlOrDefault(ui0.lastFrame, 'lastFrame'),
      refImage: videoUrlOrDefault(ui0.refImage, 'refImage'),
      refVideo: videoUrlOrDefault(ui0.refVideo, 'refVideo'),
      refAudio: videoUrlOrDefault(ui0.refAudio, 'refAudio'),
      sensitiveFace: videoUrlOrDefault(ui0.sensitiveFace, 'sensitiveFace'),
      elementFront: klingAssetUrlOrDefault(ui0.elementFront, 'elementFront'),
      elementSide: klingAssetUrlOrDefault(ui0.elementSide, 'elementSide'),
      elementBack: klingAssetUrlOrDefault(ui0.elementBack, 'elementBack'),
      personFront: klingAssetUrlOrDefault(ui0.personFront, 'personFront'),
      personOther1: klingAssetUrlOrDefault(ui0.personOther1, 'personOther1'),
      personOther2: klingAssetUrlOrDefault(ui0.personOther2, 'personOther2'),
      elementVideo: klingAssetUrlOrDefault(ui0.elementVideo, 'elementVideo'),
      voiceAudio: klingAssetUrlOrDefault(ui0.voiceAudio, 'voiceAudio'),
    }
    return ui0ApiType === 'google-omni' ? applyProtocolDefaultUrls('google-omni', loaded) : loaded
  })
  const [history, setHistory] = useState<VideoRecord[]>([])
  const [chForm, setChForm] = useState({ name: '', baseUrl: '', apiKey: '' })
  const [editingChId, setEditingChId] = useState<string | null>(null)
  const [cases, setCases] = useState<VideoCase[]>(() => videoBuildCases(ui0ApiType === 'seedance' && !!ui0.testMaterials, ui0ApiType, ui0.model ?? videoDefaultModelFor(ui0ApiType)))
  const [running, setRunning] = useState(false)
  const [toast, setToast] = useState('')
  const [detailRec, setDetailRec] = useState<VideoRecord | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [fChannel, setFChannel] = useState('')
  const [fModel, setFModel] = useState('')
  const [fResult, setFResult] = useState('')
  const [restoredFrom, setRestoredFrom] = useState<{ time: number; count: number } | null>(null)
  const [exportJob, setExportJob] = useState<VideoRecord[] | null>(null)
  const [exportBusy, setExportBusy] = useState(false)
  const [refVideoMeta, setRefVideoMeta] = useState<{ w: number; h: number; duration: number } | null>(null)
  const [refVideoErr, setRefVideoErr] = useState('')
  const reportRootRef = useRef<HTMLDivElement>(null)
  const toastRef = useRef<number | null>(null)
  const stopRef = useRef(false)
  const channelsRef = useRef(channels)
  const casesRef = useRef(cases)
  const historyRef = useRef(history)
  const urlsRef = useRef(urls)
  const assetsRef = useRef<VideoAssets>({ groupId: null })
  const omniSessionRef = useRef<{ lastInteractionId: string | null; rank?: number }>({ lastInteractionId: null })
  /** 本轮「样片 · 480p」的任务 id 与成片规格，「样片转正式」引用它 */
  const seedanceSessionRef = useRef<{ draft: VideoDraftRef | null }>({ draft: null })
  const minimaxSessionRef = useRef<MinimaxSourceRef | null>(null)
  /** 本轮 Kling 会话：音色 / 主体 / 官方音色 / 待清理泄漏，按 runId+渠道绑定 */
  const klingSessionRef = useRef<KlingSession | null>(null)
  const omniMediaCacheRef = useRef(new Map<string, { mime: string; b64: string }>())
  const omniBlobUrlsRef = useRef(new Set<string>())
  const previewRecRef = useRef<VideoRecord | null>(null)
  const apiTypeRef = useRef(apiType)
  const currentRunIdRef = useRef<string | null>(null)
  /** 正在手动重试查询的记录 id（ref 供异步流程判重，state 供按钮渲染）与请求停止的 id */
  const requeryingRef = useRef<Set<string>>(new Set())
  const requeryCancelRef = useRef<Set<string>>(new Set())
  const reprobeTriedRef = useRef<Set<string>>(new Set())
  const [requeryingIds, setRequeryingIds] = useState<Set<string>>(new Set())
  // 单条「运行此用例 / 逐个」不经 runList、不设 running，用例自身的 running 状态也算
  useAmbientPause(running || requeryingIds.size > 0 || cases.some(c => c.status === 'running'))
  const cancelRequery = (id: string) => { requeryCancelRef.current.add(id); toastShow('将在本次查询返回后停止') }

  useEffect(() => { channelsRef.current = channels }, [channels])
  useEffect(() => { casesRef.current = cases }, [cases])
  useLayoutEffect(() => { historyRef.current = history }, [history])
  useEffect(() => { urlsRef.current = urls }, [urls])
  useEffect(() => { apiTypeRef.current = apiType }, [apiType])
  useEffect(() => () => { for (const u of omniBlobUrlsRef.current) URL.revokeObjectURL(u); omniBlobUrlsRef.current.clear() }, [])

  useEffect(() => { try { kvSet(VIDEO_CH_KEY, JSON.stringify(channels)) } catch { /* ignore */ } }, [channels])
  useEffect(() => {
    try {
      if (activeChId) kvSet(VIDEO_ACTIVE_KEY, activeChId)
      else kvRemove(VIDEO_ACTIVE_KEY)
    } catch { /* ignore */ }
  }, [activeChId])
  useEffect(() => {
    let cancelled = false
    videoLoadHistory().then(list => { if (!cancelled) setHistory(list) })
    return () => { cancelled = true }
  }, [])
  useDebouncedPersist(() => {
    try {
      kvSet(VIDEO_UI_KEY, JSON.stringify({
        apiType, model, prompt, testMaterials, concurrency,
        firstFrame: urls.firstFrame, lastFrame: urls.lastFrame,
        refImage: urls.refImage, refVideo: urls.refVideo, refAudio: urls.refAudio, sensitiveFace: urls.sensitiveFace,
        elementFront: urls.elementFront, elementSide: urls.elementSide, elementBack: urls.elementBack,
        personFront: urls.personFront, personOther1: urls.personOther1, personOther2: urls.personOther2,
        elementVideo: urls.elementVideo, voiceAudio: urls.voiceAudio,
      }))
    } catch { /* ignore */ }
  }, [apiType, model, prompt, testMaterials, concurrency, urls])

  useEffect(() => {
    if (apiType !== 'seedance') return
    setCases(prev => videoMergeCases(prev, videoBuildCases(testMaterials, 'seedance')))
  }, [testMaterials, apiType])

  // 只在张数档变化时重建。模型框每敲一字都 onChange，中间态不能把 5/6 张换成 1/2/3。
  const minimaxImageKey = apiType === 'minimax' ? minimaxRefImageCounts(model).join(',') : ''
  useEffect(() => {
    if (apiType !== 'minimax') return
    setCases(prev => videoMergeCases(prev, videoBuildCases(false, 'minimax', model)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiType, minimaxImageKey])

  // Kling 只在 4.0 / 精确 Flash 之间切换时重建用例表（Flash 隐藏音色相关用例）；批量或单跑进行中都不重建，跑完再刷
  const klingFlashKey = apiType === 'kling' ? String(klingIsFlash(model)) : ''
  const anyCaseRunning = cases.some(c => c.status === 'running')
  useEffect(() => {
    if (apiType !== 'kling' || running || anyCaseRunning) return
    setCases(prev => videoMergeCases(prev, videoBuildCases(false, 'kling', model)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiType, klingFlashKey, running, anyCaseRunning])

  useEffect(() => {
    if (!exportJob) return
    const root = reportRootRef.current
    if (!root) { setExportJob(null); return }
    let cancelled = false
    ;(async () => {
      setExportBusy(true)
      try { await videoExportAsHtml(root, videoExportFilename()) }
      finally { if (!cancelled) { setExportBusy(false); setExportJob(null) } }
    })()
    return () => { cancelled = true }
  }, [exportJob])

  useEffect(() => {
    if (!previewUrl) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') { previewRecRef.current = null; setPreviewUrl(null) } }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [previewUrl])

  const toastShow = (m: string) => {
    setToast(m)
    if (toastRef.current) window.clearTimeout(toastRef.current)
    toastRef.current = window.setTimeout(() => setToast(''), 2200)
  }

  const saveChannel = useCallback(async () => {
    const name = chForm.name.trim()
    const base = chForm.baseUrl.trim().replace(/\/+$/, '')
    const key = chForm.apiKey.trim()
    if (!name || !base) { toastShow('请填写渠道名称与 baseUrl'); return }
    let apiKeyEnc = ''
    let keyMask = ''
    if (key) {
      const enc = await encryptLlmApiKey(key)
      if (!enc) { toastShow('加密失败，请重试'); return }
      apiKeyEnc = enc
      keyMask = key.slice(0, 8) + '••••' + key.slice(-4)
    }
    if (editingChId) {
      const target = channels.find(x => x.id === editingChId)
      if (!target) return
      const nc: VideoChannel = { ...target, name, baseUrl: base }
      if (apiKeyEnc) { nc.apiKeyEnc = apiKeyEnc; nc.keyMask = keyMask }
      setChannels(channels.map(x => x.id === editingChId ? nc : x))
    } else {
      if (!apiKeyEnc) { toastShow('请填写 apiKey'); return }
      const nc: VideoChannel = { id: videoUid(), name, baseUrl: base, apiKeyEnc, keyMask }
      setChannels([...channels, nc])
      if (!activeChId) setActiveChId(nc.id)
    }
    setChForm({ name: '', baseUrl: '', apiKey: '' })
    setEditingChId(null)
    toastShow('已保存')
  }, [chForm, editingChId, channels, activeChId])

  const editChannel = useCallback((c: VideoChannel) => {
    setChForm({ name: c.name, baseUrl: c.baseUrl, apiKey: '' })
    setEditingChId(c.id)
    setPane('channels')
  }, [])
  const copyChannel = useCallback((c: VideoChannel) => {
    const name = uniqueCopyName(c.name, channels.map(x => x.name))
    setChannels([...channels, { ...c, id: videoUid(), name }])
    toastShow(`已复制为 ${name}`)
  }, [channels])
  const delChannel = useCallback((id: string) => {
    if (!window.confirm('删除该渠道？')) return
    setChannels(prev => prev.filter(x => x.id !== id))
    setActiveChId(prev => (prev === id ? null : prev))
  }, [])
  const clearChForm = useCallback(() => {
    setChForm({ name: '', baseUrl: '', apiKey: '' })
    setEditingChId(null)
  }, [])

  const probeRefVideo = async () => {
    const u = urls.refVideo.trim()
    if (!u) { setRefVideoMeta(null); setRefVideoErr(''); return }
    try {
      const m = await probeVideoMeta(u)
      setRefVideoMeta({ w: m.width, h: m.height, duration: m.duration })
      setRefVideoErr('')
    } catch (e: any) {
      setRefVideoMeta(null)
      setRefVideoErr(e?.message || '探测失败')
    }
  }

  const toggleExpand = (c: VideoCase) => { c.expanded = !c.expanded; setCases([...cases]) }
  const toggleSel = (c: VideoCase, v: boolean) => {
    c.selected = v
    setCases([...cases])
  }
  const toggleSelAll = (v: boolean) => {
    setCases(cases.map(c => ({ ...c, selected: v })))
  }

  const rememberOmniBlob = (url: string | null) => {
    if (url && url.startsWith('blob:')) omniBlobUrlsRef.current.add(url)
  }
  const resolveVideoChannel = (rec?: Pick<VideoRecord, 'channelName'> | null) =>
    (rec?.channelName ? channelsRef.current.find(x => x.name === rec.channelName) : undefined)
    || channelsRef.current.find(x => x.id === activeChId)
    || null
  const fetchOmniFileBlobUrl = async (
    uri: string,
    rec?: Pick<VideoRecord, 'channelName'> | null,
    opts?: { retries?: number; channel?: VideoChannel; apiKey?: string },
  ): Promise<string> => {
    const ch = opts?.channel || resolveVideoChannel(rec)
    if (!ch) throw new Error('找不到可用渠道：请先在「渠道管理」添加渠道')
    const apiKey = opts?.apiKey || await decryptLlmApiKey(ch.apiKeyEnc)
    if (!apiKey) throw new Error('渠道 API Key 无效，请重新编辑保存')
    const fileUrl = omniResolveFileUrl(uri, ch.baseUrl)
    const retries = Math.max(1, opts?.retries ?? 6)
    let lastErr = '拉取成片失败'
    for (let i = 0; i < retries; i++) {
      if (i) await sleep(VIDEO_POLL_MS)
      try {
        const fileResp = await videoFetch(fileUrl, VIDEO_OMNI_FETCH_TIMEOUT_MS, {
          method: 'GET',
          headers: { Authorization: `Bearer ${apiKey}`, Accept: '*/*' },
        })
        if (fileResp.status === 401 || fileResp.status === 403) {
          throw new Error(`拉取成片失败 HTTP ${fileResp.status}（需要 Authorization Bearer）`)
        }
        if (!fileResp.ok) {
          lastErr = `拉取成片失败 HTTP ${fileResp.status}`
          continue
        }
        const buf = await fileResp.arrayBuffer()
        if (!buf.byteLength) {
          lastErr = '拉取成片为空'
          continue
        }
        const head = new TextDecoder().decode(buf.slice(0, 160)).trimStart()
        if (head.startsWith('{') || head.startsWith('<')) {
          const text = new TextDecoder().decode(buf.slice(0, 400))
          const json = videoParseJson(text)
          const msg = json?.error?.message || json?.message || text.slice(0, 160)
          throw new Error(`成片下载不是视频：${msg}`)
        }
        const rawType = (fileResp.headers.get('content-type') || '').toLowerCase()
        const type = rawType.startsWith('video/') ? rawType.split(';')[0] : 'video/mp4'
        const playUrl = URL.createObjectURL(new Blob([buf], { type }))
        rememberOmniBlob(playUrl)
        return playUrl
      } catch (e: any) {
        if (e?.message && /HTTP 401|HTTP 403/.test(e.message)) throw e
        lastErr = e?.message || lastErr
      }
    }
    throw new Error(lastErr)
  }
  const adoptProbedVideo = (rec: VideoRecord, sourceUrl: string, meta: VideoProbeResult) => {
    rec.probe = { w: meta.width, h: meta.height, duration: meta.duration, hasAudio: meta.hasAudio }
    rec.ok = true
    rec.error = null
    if (meta.playUrl.startsWith('blob:') && meta.playUrl !== sourceUrl) {
      if ((typeof rec.targets.outputUri !== 'string' || !rec.targets.outputUri) && videoIsRemoteHttpUrl(sourceUrl)) {
        rec.targets.outputUri = sourceUrl
      }
      rec.videoUrl = meta.playUrl
      rememberOmniBlob(meta.playUrl)
    }
  }
  const recoverPlayableVideo = async (el: HTMLVideoElement, src: string | null, rec?: VideoRecord | null) => {
    if (!src || !videoIsRemoteHttpUrl(src) || el.dataset.blobFallback) return
    el.dataset.blobFallback = '1'
    try {
      const playUrl = omniLooksLikeFileUrl(src)
        ? await fetchOmniFileBlobUrl(src, rec, { retries: 1 })
        : await fetchVideoObjectUrl(src)
      rememberOmniBlob(playUrl)
      el.src = playUrl
    } catch { /* 预览仍失败则保持黑场，成片探测另走 probe */ }
  }
  // rank = 并发批量里用例在列表中的位置（串行与单条运行不传，照旧直接覆盖）。并发时完成顺序不定，只让列表更靠后的成功覆盖，编辑 / 延长取到的与串行一致
  const rememberOmniInteraction = (rec: VideoRecord, rank?: number) => {
    if (videoApiTypeOf(rec.apiType) !== 'google-omni') return
    if (!rec.ok || !rec.taskId || (rec.expect ?? 'success') !== 'success') return
    const prev = omniSessionRef.current
    if (rank != null && rank >= 0 && prev.lastInteractionId && prev.rank != null && rank < prev.rank) return
    omniSessionRef.current = { lastInteractionId: rec.taskId, rank: rank != null && rank >= 0 ? rank : undefined }
  }
  const revokeOmniBlobs = () => {
    for (const u of omniBlobUrlsRef.current) URL.revokeObjectURL(u)
    omniBlobUrlsRef.current.clear()
  }
  const videoRecordForHistory = (rec: VideoRecord): VideoRecord => {
    const omni = rec.apiType === 'google-omni'
    let rawSnippet = omni ? omniScrubBody(rec.rawSnippet) : rec.rawSnippet
    if (rawSnippet.length > 80_000) rawSnippet = rawSnippet.slice(0, 80_000) + '\n…'
    const sentPreview = omni ? omniScrubBody(rec.sentPreview) : rec.sentPreview
    let videoUrl = rec.videoUrl
    if (videoUrl && (videoUrl.startsWith('blob:') || videoUrl.startsWith('data:'))) {
      videoUrl = typeof rec.targets.outputUri === 'string' ? rec.targets.outputUri : null
    }
    return { ...rec, rawSnippet, sentPreview, videoUrl }
  }

  const switchApiType = (t: VideoApiType) => {
    if (t === apiType) return
    if (running || casesRef.current.some(c => c.status === 'running') || requeryingRef.current.size) {
      toastShow('请先停止当前运行再切换接口类型')
      return
    }
    revokeOmniBlobs()
    omniSessionRef.current = { lastInteractionId: null }
    seedanceSessionRef.current = { draft: null }
    minimaxSessionRef.current = null
    klingSessionRef.current = null
    omniMediaCacheRef.current = new Map()
    assetsRef.current = { groupId: null }
    currentRunIdRef.current = null
    setRestoredFrom(null)
    setApiType(t)
    let nextModel = model
    if (t === 'google-omni') {
      setTestMaterials(false)
      if (omniLooksLikeModel(model) === false) nextModel = OMNI_DEFAULT_MODEL
    } else if (t === 'minimax') {
      setTestMaterials(false)
      if (!videoIsMinimaxPreset(model)) nextModel = MINIMAX_DEFAULT_MODEL
    } else if (t === 'kling') {
      setTestMaterials(false)
      if (!videoIsKlingPreset(model)) nextModel = KLING_DEFAULT_MODEL
    } else if (t === 'happywan') {
      setTestMaterials(false)
      if (!videoIsHappyWanPreset(model)) nextModel = HAPPYWAN_DEFAULT_MODEL
    } else if (omniLooksLikeModel(model) || videoLooksLikeMinimaxModel(model) || videoLooksLikeKlingModel(model) || videoLooksLikeHappyWanModel(model)) {
      nextModel = VIDEO_DEFAULT_MODEL
    }
    if (nextModel !== model) setModel(nextModel)
    setUrls(prev => applyProtocolDefaultUrls(t, prev))
    const nextCs = videoBuildCases(t === 'seedance' && testMaterials, t, nextModel)
    videoClearKlingDeleteEdits(nextCs)
    setCases(nextCs)
  }

  const persistRecord = async (rec: VideoRecord) => {
    const histRec: VideoRecord = videoRecordForHistory(rec)
    const stale = historyRef.current.filter(r => videoSameHistoryCase(r, histRec))
    const staleIds = new Set(stale.map(r => r.id))
    const next = videoTrimByBatch([histRec, ...historyRef.current.filter(r => !staleIds.has(r.id))])
    historyRef.current = next
    setHistory(next)
    historyDbPutOne('videotest', histRec)
      .then(() => staleIds.size ? historyDbDeleteMany('videotest', [...staleIds]) : undefined)
      .then(() => videoHistTrim())
      .catch(() => toastShow('历史记录写入失败'))
  }

  const sleep = (ms: number) => new Promise<void>(resolve => {
    const t = window.setTimeout(resolve, ms)
    const watch = window.setInterval(() => {
      if (stopRef.current) { window.clearTimeout(t); window.clearInterval(watch); resolve() }
    }, 200)
    window.setTimeout(() => window.clearInterval(watch), ms + 50)
  })

  const runOpenApi = async (c: VideoCase, ch: VideoChannel, apiKey: string, rec: VideoRecord) => {
    const built = videoBuildPlan(c.def, model, prompt, urlsRef.current, testMaterials, assetsRef.current)
    let plan = built.plan
    // 素材查询的预览只是单条占位，实际按登记 id 逐条发。手改或写坏这块 JSON 不参与请求。
    if (c.editedPreview != null && c.kind !== 'material-asset-get') plan = videoParseEditedPreview(plan, c.editedPreview)
    rec.skippedRoles = built.skipped
    rec.sentPreview = JSON.stringify(plan.body, null, 2)
    if (c.kind === 'material-assets' && !assetsRef.current.groupId) {
      rec.ok = false
      rec.error = '请先运行「创建素材组」'
      rec.checks = videoBuildChecks(rec)
      return
    }

    if (c.kind === 'material-group') {
      const resp = await videoFetch(videoSeedanceUrl(ch.baseUrl, plan.endpoint), VIDEO_REQUEST_TIMEOUT_MS, { method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify(plan.body) })
      const text = await resp.text()
      rec.status = resp.status
      rec.respHeaders = Object.fromEntries(resp.headers.entries())
      rec.reqId = rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || ''
      rec.rawSnippet = videoFormatBody(text)
      const json = videoParseJson(text)
      const err = videoOpenApiError(json, resp.status, text)
      const id = json?.Result?.Id || json?.Result?.id || json?.id
      if (err || !id) {
        rec.ok = false
        rec.error = err || '未返回素材组 Id'
      } else {
        rec.ok = true
        rec.taskId = String(id)
        assetsRef.current = { groupId: String(id) }
      }
      rec.checks = videoBuildChecks(rec)
      return
    }

    if (c.kind === 'material-asset-empty-name') {
      const groupId = assetsRef.current.groupId
      if (!groupId) {
        rec.ok = false
        rec.error = '请先运行「创建素材组」'
        rec.checks = videoBuildChecks(rec)
        return
      }
      const body: Record<string, unknown> = { ...plan.body }
      if (body.GroupId === '{{GROUP_ID}}' || body.GroupId == null || body.GroupId === '') body.GroupId = groupId
      const url = typeof body.URL === 'string' ? body.URL.trim() : ''
      if (!url) {
        rec.ok = false
        rec.error = '首帧 URL（左栏为空）'
        rec.checks = videoBuildChecks(rec)
        return
      }
      body.URL = url
      rec.sentPreview = JSON.stringify(body, null, 2)
      const resp = await videoFetch(videoSeedanceUrl(ch.baseUrl, videoAssetEndpoint('CreateAsset')), VIDEO_REQUEST_TIMEOUT_MS, {
        method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify(body),
      })
      const text = await resp.text()
      rec.status = resp.status
      rec.respHeaders = Object.fromEntries(resp.headers.entries())
      const json = videoParseJson(text)
      const metaRequestId = json?.ResponseMetadata?.RequestId
      rec.reqId = rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || (typeof metaRequestId === 'string' ? metaRequestId : '')
      const err = videoOpenApiError(json, resp.status, text)
      const id = json?.Result?.Id || json?.Result?.id
      const evidence = {
        requestBody: body,
        createJson: json,
        getJson: null as unknown,
        groupId: typeof body.GroupId === 'string' ? body.GroupId : groupId,
        assetType: typeof body.AssetType === 'string' ? body.AssetType : 'Image',
        queried: false,
      }
      rec.assetEmptyName = evidence
      if (err || !id) {
        rec.ok = false
        rec.error = err || '未返回素材 Id'
        rec.rawSnippet = videoFormatBody(text)
        rec.checks = videoBuildChecks(rec)
        return
      }
      // 不写入 assetsRef：这条没有 Name，不能盖掉「素材登记」留给生视频用例的素材 id
      const assetId = String(id)
      rec.taskId = assetId
      const t0 = Date.now()
      let status = 'Processing'
      let lastStatus = resp.status
      let lastText = ''
      while (Date.now() - t0 < VIDEO_ASSET_POLL_MAX_MS) {
        if (stopRef.current) break
        const q = await videoFetch(videoSeedanceUrl(ch.baseUrl, videoAssetEndpoint('GetAsset')), VIDEO_REQUEST_TIMEOUT_MS, {
          method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify({ Id: assetId }),
        })
        const qt = await q.text()
        lastStatus = q.status
        lastText = qt
        const qj = videoParseJson(qt)
        evidence.getJson = qj
        evidence.queried = true
        status = qj?.Result?.Status || qj?.Result?.status || ''
        rec.pollLog.push({ at: Date.now(), status })
        rec.pollCount += 1
        if (status === 'Active' || status === 'Failed') break
        await sleep(VIDEO_POLL_MS)
      }
      rec.status = lastStatus
      rec.rawSnippet = [videoFormatBody(text), lastText ? videoFormatBody(lastText) : ''].filter(Boolean).join('\n\n')
      const httpOk = rec.status >= 200 && rec.status < 300
      if (status !== 'Active') {
        rec.ok = false
        rec.error = stopRef.current ? '已停止' : `素材状态 ${status || '超时'}`
      } else {
        rec.ok = httpOk
        if (!httpOk) rec.error = `HTTP ${rec.status}`
      }
      rec.checks = videoBuildChecks(rec)
      return
    }

    if (c.kind === 'material-asset-error') {
      const groupId = assetsRef.current.groupId
      if (!groupId) {
        rec.ok = false
        rec.error = '请先运行「创建素材组」'
        rec.checks = videoBuildChecks(rec)
        return
      }
      const body: Record<string, unknown> = { ...plan.body }
      if (body.GroupId === '{{GROUP_ID}}' || body.GroupId == null || body.GroupId === '') body.GroupId = groupId
      rec.sentPreview = JSON.stringify(body, null, 2)
      const resp = await videoFetch(videoSeedanceUrl(ch.baseUrl, videoAssetEndpoint('CreateAsset')), VIDEO_REQUEST_TIMEOUT_MS, {
        method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify(body),
      })
      const text = await resp.text()
      rec.status = resp.status
      rec.respHeaders = Object.fromEntries(resp.headers.entries())
      const json = videoParseJson(text)
      const metaRequestId = json?.ResponseMetadata?.RequestId
      rec.reqId = rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || (typeof metaRequestId === 'string' ? metaRequestId : '')
      rec.rawSnippet = videoFormatBody(text)
      const expected = c.def.assetError
        ? { code: c.def.assetError.code, messageIncludes: c.def.assetError.messageIncludes }
        : { code: 'InvalidParameter.WidthTooSmall', messageIncludes: 'between 300px and 6000px' }
      rec.assetError = { requestBody: body, createJson: json, expected }
      const errMsg = videoOpenApiError(json, resp.status, text)
      if (errMsg) rec.error = errMsg
      // 拒绝是同步的，不轮询 GetAsset；意外建出素材记 mgmtProduced（报告标「未被拒绝」），id 留下便于人工清理
      const id = json?.Result?.Id || json?.Result?.id
      if (typeof id === 'string' && id !== '') {
        rec.targets.mgmtProduced = true
        rec.taskId = id
      }
      rec.checks = videoBuildChecks(rec)
      return
    }

    if (c.kind === 'material-asset-get' || c.kind === 'material-asset-list') {
      const named = videoNamedAssets(assetsRef.current)
      if (!named.length) {
        rec.ok = false
        rec.error = '请先运行「素材登记」'
        rec.checks = videoBuildChecks(rec)
        return
      }
      const responseRequestId = (json: unknown) => {
        const meta = json && typeof json === 'object' ? (json as { ResponseMetadata?: { RequestId?: unknown } }).ResponseMetadata : undefined
        return typeof meta?.RequestId === 'string' ? meta.RequestId : ''
      }
      const responseStatus = (json: unknown) => {
        const result = json && typeof json === 'object' ? (json as { Result?: { Status?: unknown } }).Result : undefined
        return typeof result?.Status === 'string' ? result.Status : ''
      }
      const snippets: string[] = []
      const responses: unknown[] = []
      let lastHttp = 0
      let failedHttp = 0
      let stopped = false
      let httpOk = true
      const noteStop = () => {
        stopped = true
        rec.ok = false
        rec.error = '已停止'
      }
      const finishAttempt = (statusCode: number, verdict: 'ready' | 'wait' | 'fail', attempt: number) => {
        if (statusCode < 200 || statusCode >= 300) {
          httpOk = false
          if (!failedHttp) failedHttp = statusCode
        }
        return statusCode < 200 || statusCode >= 300 || verdict !== 'wait' || attempt === VIDEO_ASSET_QUERY_MAX
      }

      if (c.kind === 'material-asset-get') {
        rec.sentPreview = JSON.stringify(named.map(asset => ({ Id: asset.id })), null, 2)
        for (const asset of named) {
          if (stopRef.current) { noteStop(); break }
          let json: unknown = null
          let text = ''
          for (let attempt = 1; attempt <= VIDEO_ASSET_QUERY_MAX; attempt++) {
            if (stopRef.current) { noteStop(); break }
            const resp = await videoFetch(videoSeedanceUrl(ch.baseUrl, videoAssetEndpoint('GetAsset')), VIDEO_REQUEST_TIMEOUT_MS, {
              method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify({ Id: asset.id }),
            })
            text = await resp.text()
            lastHttp = resp.status
            rec.respHeaders = Object.fromEntries(resp.headers.entries())
            json = videoParseJson(text)
            if (!rec.reqId) rec.reqId = rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || responseRequestId(json)
            const scored = videoScoreGetAsset(json, asset)
            rec.pollLog.push({ at: Date.now(), status: `${asset.name} #${attempt} ${responseStatus(json) || 'HTTP ' + resp.status}` })
            rec.pollCount += 1
            if (finishAttempt(resp.status, scored.verdict, attempt)) break
            await sleep(VIDEO_ASSET_QUERY_WAIT_MS)
            if (stopRef.current) { noteStop(); break }
          }
          if (text) {
            responses.push(json)
            snippets.push(videoFormatBody(text))
          }
          if (stopped) break
        }
        rec.assetQuery = { action: 'GetAsset', responses, expected: named.slice(0, responses.length), queried: responses.length > 0 }
      } else {
        let body = plan.body
        const groupId = assetsRef.current.groupId
        if (groupId) body = JSON.parse(JSON.stringify(body).split('{{GROUP_ID}}').join(groupId))
        rec.sentPreview = JSON.stringify(body, null, 2)
        let json: unknown = null
        let text = ''
        for (let attempt = 1; attempt <= VIDEO_ASSET_QUERY_MAX; attempt++) {
          if (stopRef.current) { noteStop(); break }
          const resp = await videoFetch(videoSeedanceUrl(ch.baseUrl, videoAssetEndpoint('ListAssets')), VIDEO_REQUEST_TIMEOUT_MS, {
            method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify(body),
          })
          text = await resp.text()
          lastHttp = resp.status
          rec.respHeaders = Object.fromEntries(resp.headers.entries())
          json = videoParseJson(text)
          rec.reqId = rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || responseRequestId(json)
          const scored = videoScoreListAssets(json, named)
          rec.pollLog.push({ at: Date.now(), status: `列表 #${attempt} ${scored.verdict}` })
          rec.pollCount += 1
          if (finishAttempt(resp.status, scored.verdict, attempt)) break
          await sleep(VIDEO_ASSET_QUERY_WAIT_MS)
          if (stopRef.current) { noteStop(); break }
        }
        if (text) {
          responses.push(json)
          snippets.push(videoFormatBody(text))
        }
        rec.assetQuery = { action: 'ListAssets', responses, expected: named, queried: responses.length > 0 }
      }

      rec.status = failedHttp || lastHttp
      rec.rawSnippet = snippets.join('\n\n')
      rec.taskId = named.map(asset => `${asset.name}=${asset.id}`).join(', ')
      if (!stopped) {
        rec.ok = httpOk
        if (!httpOk) rec.error = `HTTP ${failedHttp || lastHttp || '无响应'}`
      }
      rec.checks = videoBuildChecks(rec)
      return
    }

    const items = (plan.body.items as Array<{ URL: string; Name: string; AssetType: string }> | undefined) || []
    if (!items.length) {
      rec.ok = false
      rec.error = '左栏没有可登记的素材 URL'
      rec.checks = videoBuildChecks(rec)
      return
    }
    const created: string[] = []
    let lastStatus = 0
    let lastText = ''
    for (const item of items) {
      if (stopRef.current) {
        rec.ok = false
        rec.error = created.length ? `已停止（已登记 ${created.join(', ')}）` : '已停止'
        rec.status = lastStatus
        rec.rawSnippet = lastText ? videoFormatBody(lastText) : rec.rawSnippet
        rec.taskId = created.join(', ') || null
        rec.checks = videoBuildChecks(rec)
        return
      }
      const body = { GroupId: assetsRef.current.groupId, URL: item.URL, Name: item.Name, AssetType: item.AssetType }
      const resp = await videoFetch(videoSeedanceUrl(ch.baseUrl, videoAssetEndpoint('CreateAsset')), VIDEO_REQUEST_TIMEOUT_MS, {
        method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify(body),
      })
      lastStatus = resp.status
      lastText = await resp.text()
      rec.respHeaders = Object.fromEntries(resp.headers.entries())
      const json = videoParseJson(lastText)
      const err = videoOpenApiError(json, resp.status, lastText)
      const id = json?.Result?.Id || json?.Result?.id
      if (err || !id) {
        rec.ok = false
        rec.error = `${item.Name}: ${err || '未返回素材 Id'}`
        rec.status = lastStatus
        rec.rawSnippet = videoFormatBody(lastText)
        rec.checks = videoBuildChecks(rec)
        return
      }
      const assetId = String(id)
      const t0 = Date.now()
      let status = 'Processing'
      while (Date.now() - t0 < VIDEO_ASSET_POLL_MAX_MS) {
        if (stopRef.current) break
        const q = await videoFetch(videoSeedanceUrl(ch.baseUrl, videoAssetEndpoint('GetAsset')), VIDEO_REQUEST_TIMEOUT_MS, {
          method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify({ Id: assetId }),
        })
        const qt = await q.text()
        lastStatus = q.status
        lastText = qt
        const qj = videoParseJson(qt)
        status = qj?.Result?.Status || qj?.Result?.status || ''
        rec.pollLog.push({ at: Date.now(), status })
        if (status === 'Active' || status === 'Failed') break
        await sleep(VIDEO_POLL_MS)
      }
      if (status !== 'Active') {
        rec.ok = false
        rec.error = `${item.Name}: 素材状态 ${status || '超时'}`
        rec.status = lastStatus
        rec.rawSnippet = videoFormatBody(lastText)
        rec.taskId = assetId
        rec.checks = videoBuildChecks(rec)
        return
      }
      const key = item.Name === 'first_frame' ? 'firstFrame'
        : item.Name === 'last_frame' ? 'lastFrame'
        : item.Name === 'reference_image' ? 'refImage'
        : item.Name === 'reference_video' ? 'refVideo'
        : 'refAudio'
      assetsRef.current = { ...assetsRef.current, [key]: assetId }
      created.push(`${item.Name}=${assetId}`)
    }
    rec.status = lastStatus
    rec.rawSnippet = videoFormatBody(lastText)
    rec.ok = true
    rec.taskId = created.join(', ')
    rec.checks = videoBuildChecks(rec)
  }

  const runTask = async (c: VideoCase, ch: VideoChannel, apiKey: string, rec: VideoRecord) => {
    const built = videoBuildPlan(c.def, model.trim() || VIDEO_DEFAULT_MODEL, prompt, urlsRef.current, testMaterials, assetsRef.current, seedanceSessionRef.current.draft)
    if (built.missing && c.kind === 'draft-final' && rec.expect === 'unsupported') {
      // 非 2.5 模型的样片已按预期被拒，没有样片 id 可转；不发请求，记按预期完成
      rec.ok = true
      rec.checks = [{ name: '预期不支持', target: `4xx 或任务 failed（能力表：${videoCapabilityHint(rec)}）`, actual: '前置样片已按预期被拒，本条未发送', pass: true }]
      return
    }
    if (built.missing) {
      rec.ok = false
      rec.error = testMaterials ? `缺少可用素材：${built.missing}（请先跑素材用例，或关闭「测试素材库」）` : built.missing
      rec.skippedRoles = built.skipped
      rec.checks = videoBuildChecks(rec)
      return
    }
    let plan = built.plan
    rec.targets = { ...built.targets }
    rec.skippedRoles = built.skipped
    if (c.editedPreview != null) plan = videoParseEditedPreview(plan, c.editedPreview)
    rec.sentPreview = JSON.stringify(plan.body, null, 2)
    if (c.kind === 'ref-video-edit' || c.kind === 'ref-video-extend') await captureRefVideoMeta(rec)

    const resp = await videoFetch(videoSeedanceUrl(ch.baseUrl, plan.endpoint), VIDEO_SUBMIT_TIMEOUT_MS, {
      method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify(plan.body),
    })
    const text = await resp.text()
    rec.status = resp.status
    rec.respHeaders = Object.fromEntries(resp.headers.entries())
    rec.reqId = rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || ''
    rec.rawSnippet = videoFormatBody(text)
    const json = videoParseJson(text)
    rec.errorDetail = parseVideoTaskError(json).detail
    const submitErr = videoOpenApiError(json, resp.status, text) || videoTaskError(json)
    const taskId = videoExtractTaskId(json)
    if (resp.status >= 400 || !taskId) {
      rec.ok = false
      rec.error = submitErr || '未返回任务 id'
      rec.checks = videoBuildChecks(rec)
      return
    }
    rec.taskId = taskId
    rec.taskStatus = videoExtractStatus(json) || 'queued'
    rec.pollLog.push({ at: Date.now(), status: rec.taskStatus })

    const polled = await pollTask(rec, ch, apiKey, json, () => stopRef.current)
    if (polled.stopped) {
      rec.ok = false
      rec.error = '已停止轮询'
      rec.checks = videoBuildChecks(rec)
      return
    }
    await finalizeTask(rec, polled.lastJson)
    rememberSeedanceDraft(rec)
  }

  /** 编辑 / 延长要和参考视频比宽高比与时长：发送前读一次左栏参考视频的元数据 */
  const captureRefVideoMeta = async (rec: VideoRecord) => {
    const src = videoTrimUrl(urlsRef.current.refVideo)
    if (!src) return
    try {
      const meta = await probeVideoMeta(src, 20000)
      rec.targets.refVideoW = meta.width
      rec.targets.refVideoH = meta.height
      rec.targets.refVideoDuration = meta.duration
      if (meta.playUrl.startsWith('blob:') && meta.playUrl !== src) URL.revokeObjectURL(meta.playUrl)
    } catch {
      rec.targets.refVideoProbe = 'failed'
    }
  }

  const rememberSeedanceDraft = (rec: VideoRecord) => {
    if (videoApiTypeOf(rec.apiType) !== 'seedance' || rec.targets.draft !== true) return
    if (!rec.taskId || !videoTaskSucceeded(rec.taskStatus || '') || !rec.videoUrl) return
    const echoDur = typeof rec.targets.echoDuration === 'number' ? rec.targets.echoDuration : undefined
    seedanceSessionRef.current.draft = {
      taskId: rec.taskId,
      w: rec.probe?.w,
      h: rec.probe?.h,
      duration: rec.probe?.duration || echoDur,
    }
  }

  /**
   * 轮询任务直到 succeeded / failed、超过 VIDEO_POLL_MAX_MS 或 shouldStop 返回 true。
   * `immediate` 为 true 时先查一次再睡（手动重试查询用：用户点了就该立刻看到最新状态）。
   */
  const pollTask = async (
    rec: VideoRecord, ch: VideoChannel, apiKey: string, initialJson: any,
    shouldStop: () => boolean, immediate = false,
  ): Promise<{ lastJson: any; stopped: boolean }> => {
    const pollUrl = videoSeedanceUrl(ch.baseUrl, `${VIDEO_TASK_ENDPOINT}/${encodeURIComponent(rec.taskId || '')}`)
    const t0 = Date.now()
    let lastJson: any = initialJson
    let first = immediate
    while (Date.now() - t0 < VIDEO_POLL_MAX_MS) {
      if (shouldStop()) return { lastJson, stopped: true }
      const st = videoExtractStatus(lastJson)
      if (!first && (videoTaskSucceeded(st) || videoTaskFailed(st))) break
      if (!first) {
        await sleep(VIDEO_POLL_MS)
        if (shouldStop()) return { lastJson, stopped: true }
      }
      first = false
      rec.pollCount += 1
      const q = await videoFetch(pollUrl, VIDEO_REQUEST_TIMEOUT_MS, { headers: { Authorization: `Bearer ${apiKey}` } })
      const qt = await q.text()
      rec.status = q.status
      rec.respHeaders = Object.fromEntries(q.headers.entries())
      rec.reqId = rec.reqId || rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || ''
      rec.rawSnippet = videoFormatBody(qt)
      lastJson = videoParseJson(qt)
      rec.taskStatus = videoExtractStatus(lastJson) || rec.taskStatus
      rec.pollLog.push({ at: Date.now(), status: rec.taskStatus || '', progress: lastJson?.progress || lastJson?.data?.progress })
      if (q.status >= 400) break
    }
    return { lastJson, stopped: false }
  }

  /** 轮询结束后：从最后一次响应里取状态 / video_url / 回显字段，成片则探测元数据，最后生成校验项 */
  const finalizeTask = async (rec: VideoRecord, lastJson: any) => {
    rec.taskStatus = videoExtractStatus(lastJson) || rec.taskStatus
    rec.videoUrl = videoExtractVideoUrl(lastJson)
    const echo = videoExtractEcho(lastJson)
    if (echo.ratio) rec.targets.echoRatio = echo.ratio
    if (echo.duration != null && !Number.isNaN(echo.duration)) rec.targets.echoDuration = echo.duration
    if (echo.resolution) rec.targets.echoResolution = echo.resolution
    if (typeof echo.seed === 'number') rec.targets.echoSeed = echo.seed
    videoApplyFeatureEcho(rec.targets, videoExtractFeatureEcho(lastJson))
    const usage = lastJson?.usage || lastJson?.data?.usage || lastJson?.data?.data?.usage
    if (usage && typeof usage === 'object') rec.usage = usage

    const failed = videoTaskFailed(rec.taskStatus || '')
    const succeeded = videoTaskSucceeded(rec.taskStatus || '')
    rec.errorDetail = parseVideoTaskError(lastJson).detail
    if (failed || !succeeded || !rec.videoUrl) {
      rec.ok = false
      rec.error = videoTaskError(lastJson) || videoOpenApiError(lastJson, rec.status, rec.rawSnippet) || (failed ? '任务失败' : succeeded ? '未返回 video_url' : `轮询超时（${VIDEO_POLL_MAX_MS / 60000} 分钟）任务仍未结束，可稍后「重试查询」`)
      rec.checks = videoBuildChecks(rec)
      return
    }

    try {
      const sourceUrl = rec.videoUrl
      const meta = await probeVideoMeta(sourceUrl, 20000, { detectAudio: typeof rec.targets.generate_audio === 'boolean' })
      adoptProbedVideo(rec, sourceUrl, meta)
    } catch (e: any) {
      rec.ok = true
      rec.probe = null
      rec.error = e?.message || '成片元数据不可读'
    }
    if (typeof rec.targets.lastFrameUrl === 'string' && rec.targets.lastFrameUrl) {
      try {
        const size = await videoImageSize(rec.targets.lastFrameUrl, 20000)
        rec.targets.lastFrameW = size.w
        rec.targets.lastFrameH = size.h
      } catch {
        rec.targets.lastFrameProbe = 'failed'
      }
    }
    rec.checks = videoBuildChecks(rec)
  }

  const pollMinimax = async (
    rec: VideoRecord, ch: VideoChannel, apiKey: string, initialJson: any,
    shouldStop: () => boolean, immediate = false,
  ): Promise<{ lastJson: any; stopped: boolean }> => {
    const pollUrl = videoMinimaxUrl(ch.baseUrl, minimaxQueryEndpoint(rec.taskId || ''))
    const t0 = Date.now()
    let lastJson: any = initialJson
    let first = immediate
    while (Date.now() - t0 < VIDEO_POLL_MAX_MS) {
      if (shouldStop()) return { lastJson, stopped: true }
      const st = minimaxExtractStatus(lastJson)
      if (!first && (videoTaskSucceeded(st) || videoTaskFailed(st))) break
      if (!first) {
        await sleep(VIDEO_POLL_MS)
        if (shouldStop()) return { lastJson, stopped: true }
      }
      first = false
      rec.pollCount += 1
      const q = await videoFetch(pollUrl, VIDEO_REQUEST_TIMEOUT_MS, { headers: { Authorization: `Bearer ${apiKey}` } })
      const qt = await q.text()
      rec.status = q.status
      rec.respHeaders = Object.fromEntries(q.headers.entries())
      rec.reqId = rec.reqId || rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || ''
      rec.rawSnippet = videoFormatBody(qt)
      lastJson = videoParseJson(qt)
      rec.taskStatus = minimaxExtractStatus(lastJson) || rec.taskStatus
      rec.pollLog.push({ at: Date.now(), status: rec.taskStatus || '' })
      if (q.status >= 400) break
    }
    return { lastJson, stopped: false }
  }

  const finalizeMinimax = async (rec: VideoRecord, lastJson: any) => {
    rec.taskStatus = minimaxExtractStatus(lastJson) || rec.taskStatus
    const remote = minimaxExtractVideoUrl(lastJson)
    rec.videoUrl = remote
    if (remote) rec.targets.outputUri = remote
    const enhanced = minimaxExtractPrompt(lastJson)
    if (enhanced) rec.targets.enhancedPrompt = enhanced
    const taskType = minimaxExtractTaskType(lastJson)
    if (taskType) rec.targets.taskType = taskType
    const echo = minimaxExtractEcho(lastJson)
    if (echo.ratio) rec.targets.echoRatio = echo.ratio
    if (echo.duration != null && !Number.isNaN(echo.duration)) rec.targets.echoDuration = echo.duration
    if (echo.resolution) rec.targets.echoResolution = echo.resolution
    const usage = minimaxExtractUsage(lastJson)
    if (usage) rec.usage = usage
    const taskErr = minimaxFormatTaskError(lastJson)
    const detail = minimaxTaskErrorDetail(lastJson)
    if (detail) rec.errorDetail = detail
    const failed = videoTaskFailed(rec.taskStatus || '')
    const succeeded = videoTaskSucceeded(rec.taskStatus || '')
    if (rec.kind === 'context-ir') {
      const hasPrompt = typeof rec.targets.enhancedPrompt === 'string' && !!rec.targets.enhancedPrompt.trim()
      if (failed || !succeeded || !hasPrompt) {
        rec.ok = false
        rec.error = taskErr || videoOpenApiError(lastJson, rec.status, rec.rawSnippet) || (failed ? '任务失败' : succeeded ? '未返回 content.prompt' : `轮询超时（${VIDEO_POLL_MAX_MS / 60000} 分钟）任务仍未结束，可稍后「重试查询」`)
      } else {
        rec.ok = true
        rec.error = null
      }
      rec.checks = videoBuildChecks(rec)
      return
    }
    if (failed || !succeeded || !rec.videoUrl) {
      rec.ok = false
      rec.error = taskErr || videoOpenApiError(lastJson, rec.status, rec.rawSnippet) || (failed ? '任务失败' : succeeded ? '未返回 task.content.url' : `轮询超时（${VIDEO_POLL_MAX_MS / 60000} 分钟）任务仍未结束，可稍后「重试查询」`)
      rec.checks = videoBuildChecks(rec)
      return
    }
    try {
      const meta = await probeVideoMeta(rec.videoUrl, 20000)
      adoptProbedVideo(rec, rec.videoUrl, meta)
    } catch (e: any) {
      rec.ok = true
      rec.probe = null
      rec.error = e?.message || '成片元数据不可读'
    }
    rec.checks = videoBuildChecks(rec)
  }

  const pollHappyWan = async (
    rec: VideoRecord, ch: VideoChannel, apiKey: string, initialJson: any,
    shouldStop: () => boolean, immediate = false,
  ): Promise<{ lastJson: any; stopped: boolean }> => {
    const pollUrl = videoHappyWanUrl(ch.baseUrl, happywanQueryEndpoint(rec.taskId || ''))
    const t0 = Date.now()
    let lastJson: any = initialJson
    let first = immediate
    while (Date.now() - t0 < VIDEO_POLL_MAX_MS) {
      if (shouldStop()) return { lastJson, stopped: true }
      const st = happywanExtract(lastJson).status
      if (!first && happywanIsTerminal(st)) break
      if (!first) {
        await sleep(VIDEO_POLL_MS)
        if (shouldStop()) return { lastJson, stopped: true }
      }
      first = false
      rec.pollCount += 1
      const q = await videoFetch(pollUrl, VIDEO_REQUEST_TIMEOUT_MS, { headers: { Authorization: `Bearer ${apiKey}` } })
      const qt = await q.text()
      rec.status = q.status
      rec.respHeaders = Object.fromEntries(q.headers.entries())
      rec.rawSnippet = videoFormatBody(qt)
      lastJson = videoParseJson(qt)
      const echo = happywanExtract(lastJson)
      rec.reqId = rec.reqId || rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || echo.requestId || ''
      rec.taskStatus = echo.status || rec.taskStatus
      rec.pollLog.push({ at: Date.now(), status: rec.taskStatus || '' })
      if (q.status >= 400) break
    }
    return { lastJson, stopped: false }
  }

  const applyHappyWanEcho = (rec: VideoRecord, json: any) => {
    const echo = happywanExtract(json)
    rec.taskStatus = echo.status || rec.taskStatus
    if (echo.taskId) rec.taskId = rec.taskId || echo.taskId
    rec.reqId = rec.reqId || rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || echo.requestId || ''
    if (echo.videoUrl) {
      rec.videoUrl = echo.videoUrl
      rec.targets.outputUri = echo.videoUrl
    }
    if (echo.lastFrameUrl) rec.targets.lastFrameUrl = echo.lastFrameUrl
    if (echo.model) rec.targets.echoModel = echo.model
    if (echo.outputFormat) rec.targets.echoFormat = echo.outputFormat
    if (echo.dynamicRange) rec.targets.echoDynamicRange = echo.dynamicRange
    if (echo.sr != null) rec.targets.echoSr = echo.sr
    if (echo.ratio) rec.targets.echoRatio = echo.ratio
    if (echo.outputDuration != null) rec.targets.echoDuration = echo.outputDuration
    if (echo.inputDuration != null) rec.targets.echoInputDuration = echo.inputDuration
    if (echo.fps != null) rec.targets.echoFps = echo.fps
    if (echo.videoCount != null) rec.targets.echoVideoCount = echo.videoCount
    if (echo.code || echo.message) rec.errorDetail = { code: echo.code || undefined, message: echo.message || undefined }
    const usage: Record<string, number> = {}
    if (echo.outputDuration != null) usage.output_video_duration = echo.outputDuration
    if (echo.inputDuration != null) usage.input_video_duration = echo.inputDuration
    if (echo.sr != null) usage.SR = echo.sr
    if (echo.fps != null) usage.fps = echo.fps
    if (echo.videoCount != null) usage.video_count = echo.videoCount
    if (Object.keys(usage).length) rec.usage = usage
    return echo
  }

  const finalizeHappyWan = async (rec: VideoRecord, lastJson: any) => {
    const echo = applyHappyWanEcho(rec, lastJson)
    const taskErr = happywanFormatError(echo)
    const failed = rec.taskStatus === 'failed' || rec.taskStatus === 'cancelled' || rec.taskStatus === 'unknown'
    const succeeded = rec.taskStatus === 'succeeded'
    if (failed || !succeeded || !rec.videoUrl) {
      rec.ok = false
      rec.error = taskErr || videoOpenApiError(lastJson, rec.status, rec.rawSnippet) || (failed ? '任务失败' : succeeded ? '未返回 output.video_url' : `轮询超时（${VIDEO_POLL_MAX_MS / 60000} 分钟）任务仍未结束，可稍后「重试查询」`)
      rec.checks = videoBuildChecks(rec)
      return
    }
    try {
      const meta = await probeVideoMeta(rec.videoUrl, 20000, { detectAudio: typeof rec.targets.audio === 'boolean' })
      adoptProbedVideo(rec, rec.videoUrl, meta)
    } catch (e: any) {
      rec.ok = true
      rec.probe = null
      rec.error = e?.message || '成片元数据不可读'
    }
    if (typeof rec.targets.lastFrameUrl === 'string' && rec.targets.lastFrameUrl) {
      try {
        const size = await videoImageSize(rec.targets.lastFrameUrl, 20000)
        rec.targets.lastFrameW = size.w
        rec.targets.lastFrameH = size.h
      } catch {
        rec.targets.lastFrameProbe = 'failed'
      }
    }
    rec.checks = videoBuildChecks(rec)
  }

  /** 拿到任务 id 后立刻取消。只判接口在不在；停止批量时取消照发，少留一个计费任务。 */
  const runHappyWanCancel = async (ch: VideoChannel, apiKey: string, rec: VideoRecord) => {
    const taskId = rec.taskId || ''
    const headers = { Authorization: `Bearer ${apiKey}` }
    rec.targets.createStatus = rec.status
    let text = ''
    let failure = ''
    // 先清掉创建响应，取消没回来时不能拿创建的状态和正文充数
    rec.status = 0
    rec.respHeaders = {}
    rec.rawSnippet = ''
    try {
      const resp = await videoFetch(videoHappyWanUrl(ch.baseUrl, happywanCancelEndpoint(taskId)), VIDEO_REQUEST_TIMEOUT_MS, { method: 'POST', headers })
      rec.status = resp.status
      rec.respHeaders = Object.fromEntries(resp.headers.entries())
      text = await resp.text()
      rec.rawSnippet = videoFormatBody(text)
      const cancelReqId = rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || happywanExtract(videoParseJson(text)).requestId
      if (cancelReqId) rec.reqId = cancelReqId
    } catch (e: any) {
      rec.status = 0
      failure = e?.name === 'AbortError' ? `取消请求超时（${VIDEO_REQUEST_TIMEOUT_MS / 1000}s）` : `取消请求失败：${e?.message || String(e)}`
    }
    const verdict = failure ? { level: 'inconclusive' as const, actual: failure } : happywanCancelVerdict(rec.status, text)
    rec.targets.cancelLevel = verdict.level
    rec.targets.cancelActual = verdict.actual
    rec.pollLog.push({ at: Date.now(), status: `取消：${verdict.actual}` })
    rec.ok = verdict.level !== 'inconclusive'
    rec.error = rec.ok ? null : verdict.actual

    if (verdict.level === 'supported' && rec.status < 300) {
      let after = ''
      for (let i = 0; i < 3 && !stopRef.current; i++) {
        if (i > 0) {
          await sleep(VIDEO_POLL_MS)
          if (stopRef.current) break
        }
        rec.pollCount += 1
        try {
          const q = await videoFetch(videoHappyWanUrl(ch.baseUrl, happywanQueryEndpoint(taskId)), VIDEO_REQUEST_TIMEOUT_MS, { headers })
          const st = happywanExtract(videoParseJson(await q.text())).status
          after = st || `查询 HTTP ${q.status}，没有任务状态`
          if (st) rec.taskStatus = st
        } catch (e: any) {
          after = `查询失败：${e?.message || String(e)}`
        }
        rec.pollLog.push({ at: Date.now(), status: after })
        if (happywanIsTerminal(rec.taskStatus)) break
      }
      if (after) rec.targets.cancelAfter = rec.taskStatus === 'cancelled' ? after : `${after}（已受理取消，但没查到 cancelled）`
    }
    rec.checks = videoBuildChecks(rec)
  }

  const runHappyWan = async (c: VideoCase, ch: VideoChannel, apiKey: string, rec: VideoRecord) => {
    const built = happywanBuildPlan(c.def, model.trim() || HAPPYWAN_DEFAULT_MODEL, prompt, urlsRef.current)
    if (built.missing) {
      rec.ok = false
      rec.error = built.missing
      rec.skippedRoles = built.skipped
      rec.checks = videoBuildChecks(rec)
      return
    }
    let plan: VideoPlan = built.plan
    rec.targets = { ...built.targets }
    rec.skippedRoles = built.skipped
    if (c.editedPreview != null) plan = videoParseEditedPreview(plan, c.editedPreview)
    rec.sentPreview = JSON.stringify(plan.body, null, 2)

    const resp = await videoFetch(videoHappyWanUrl(ch.baseUrl, plan.endpoint), VIDEO_SUBMIT_TIMEOUT_MS, {
      method: 'POST', headers: happywanCreateHeaders(apiKey), body: JSON.stringify(plan.body),
    })
    const text = await resp.text()
    rec.status = resp.status
    rec.respHeaders = Object.fromEntries(resp.headers.entries())
    rec.rawSnippet = videoFormatBody(text)
    const json = videoParseJson(text)
    const echo = applyHappyWanEcho(rec, json)
    if (resp.status >= 400 || !echo.taskId) {
      rec.ok = false
      rec.error = happywanFormatError(echo) || videoOpenApiError(json, resp.status, text) || '未返回任务 id'
      rec.checks = videoBuildChecks(rec)
      return
    }
    rec.taskId = echo.taskId
    rec.taskStatus = echo.status || 'pending'
    rec.pollLog.push({ at: Date.now(), status: rec.taskStatus })
    if (c.kind === 'task-cancel') {
      await runHappyWanCancel(ch, apiKey, rec)
      return
    }
    if (happywanIsTerminal(rec.taskStatus) && rec.taskStatus !== 'succeeded') {
      rec.ok = false
      rec.error = happywanFormatError(echo) || '任务失败'
      rec.checks = videoBuildChecks(rec)
      return
    }

    const polled = await pollHappyWan(rec, ch, apiKey, json, () => stopRef.current)
    if (polled.stopped) {
      rec.ok = false
      rec.error = '已停止轮询'
      rec.checks = videoBuildChecks(rec)
      return
    }
    await finalizeHappyWan(rec, polled.lastJson)
  }

  const minimaxPlanFor = (def: VideoCaseDef, modelName: string, channelId: string, promptText: string, media: typeof urls) => {
    const bound = minimaxRegenSource(minimaxSessionRef.current, channelId, currentRunIdRef.current)
    const built = minimaxBuildPlan(def, modelName, promptText, media, bound.source)
    if (bound.blocked && (def.kind === 'regen-task' || def.kind === 'regen-video')) built.missing = bound.blocked
    return built
  }

  const runMinimax = async (c: VideoCase, ch: VideoChannel, apiKey: string, rec: VideoRecord) => {
    const built = minimaxPlanFor(c.def, model.trim() || MINIMAX_DEFAULT_MODEL, ch.id, prompt, urlsRef.current)
    if (built.missing) {
      rec.ok = false
      rec.error = built.missing
      rec.skippedRoles = built.skipped
      rec.checks = videoBuildChecks(rec)
      return
    }
    let plan: VideoPlan = built.plan
    rec.targets = { ...built.targets }
    rec.skippedRoles = built.skipped
    if (c.editedPreview != null) plan = videoParseEditedPreview(plan, c.editedPreview)
    rec.sentPreview = JSON.stringify(plan.body, null, 2)

    const resp = await videoFetch(videoMinimaxUrl(ch.baseUrl, plan.endpoint), VIDEO_SUBMIT_TIMEOUT_MS, {
      method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify(plan.body),
    })
    const text = await resp.text()
    rec.status = resp.status
    rec.respHeaders = Object.fromEntries(resp.headers.entries())
    rec.reqId = rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || ''
    rec.rawSnippet = videoFormatBody(text)
    const json = videoParseJson(text)
    const taskDetail = minimaxTaskErrorDetail(json)
    rec.errorDetail = taskDetail || parseVideoTaskError(json).detail
    const taskId = minimaxExtractTaskId(json)
    if (resp.status >= 400 || !taskId) {
      rec.ok = false
      rec.error = minimaxFormatTaskError(json) || videoOpenApiError(json, resp.status, text) || '未返回任务 id'
      rec.checks = videoBuildChecks(rec)
      return
    }
    rec.taskId = taskId
    rec.taskStatus = minimaxExtractStatus(json) || 'queued'
    rec.pollLog.push({ at: Date.now(), status: rec.taskStatus })

    const polled = await pollMinimax(rec, ch, apiKey, json, () => stopRef.current)
    if (polled.stopped) {
      rec.ok = false
      rec.error = '已停止轮询'
      rec.checks = videoBuildChecks(rec)
      return
    }
    await finalizeMinimax(rec, polled.lastJson)
  }

  const klingNoteRequestId = (rec: VideoRecord, json: any) => {
    if (rec.reqId) return
    rec.reqId = rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || klingExtractRequestId(json) || ''
  }

  const pollKling = async (
    rec: VideoRecord, ch: VideoChannel, apiKey: string, initialJson: any,
    shouldStop: () => boolean, immediate = false,
  ): Promise<{ lastJson: any; stopped: boolean }> => {
    const pollUrl = videoKlingUrl(ch.baseUrl, klingQueryEndpoint(rec.taskId || ''))
    const t0 = Date.now()
    let lastJson: any = initialJson
    let first = immediate
    while (Date.now() - t0 < VIDEO_POLL_MAX_MS) {
      if (shouldStop()) return { lastJson, stopped: true }
      const st = klingExtractStatus(lastJson, rec.taskId)
      if (!first && (videoTaskSucceeded(st) || videoTaskFailed(st))) break
      if (!first) {
        await sleep(VIDEO_POLL_MS)
        if (shouldStop()) return { lastJson, stopped: true }
      }
      first = false
      rec.pollCount += 1
      const q = await videoFetch(pollUrl, VIDEO_REQUEST_TIMEOUT_MS, { headers: { Authorization: `Bearer ${apiKey}` } })
      const qt = await q.text()
      rec.status = q.status
      rec.respHeaders = Object.fromEntries(q.headers.entries())
      rec.rawSnippet = klingFormatBody(qt)
      lastJson = klingParseJson(qt)
      klingNoteRequestId(rec, lastJson)
      rec.taskStatus = klingExtractStatus(lastJson, rec.taskId) || rec.taskStatus
      rec.pollLog.push({ at: Date.now(), status: rec.taskStatus || '' })
      if (q.status >= 400) break
    }
    return { lastJson, stopped: false }
  }

  const finalizeKling = async (rec: VideoRecord, lastJson: any) => {
    rec.taskStatus = klingExtractStatus(lastJson, rec.taskId) || rec.taskStatus
    const remote = klingExtractVideoUrl(lastJson, rec.taskId)
    rec.videoUrl = remote
    if (remote) rec.targets.outputUri = remote
    const usage = klingExtractUsage(lastJson, rec.taskId)
    if (usage) rec.usage = usage
    const watermarkUrl = klingExtractWatermarkUrl(lastJson, rec.taskId)
    if (watermarkUrl) rec.targets.watermarkUrl = watermarkUrl
    klingNoteRequestId(rec, lastJson)
    const taskErr = klingFormatTaskError(lastJson, rec.taskId)
    const failed = videoTaskFailed(rec.taskStatus || '')
    const succeeded = videoTaskSucceeded(rec.taskStatus || '')
    if (failed || !succeeded || !rec.videoUrl) {
      rec.ok = false
      rec.error = taskErr || videoOpenApiError(lastJson, rec.status, rec.rawSnippet) || (failed ? '任务失败' : succeeded ? '未返回 outputs video url' : `轮询超时（${VIDEO_POLL_MAX_MS / 60000} 分钟）任务仍未结束，可稍后「重试查询」`)
      rec.checks = videoBuildChecks(rec)
      return
    }
    try {
      const meta = await probeVideoMeta(rec.videoUrl, 20000)
      adoptProbedVideo(rec, rec.videoUrl, meta)
    } catch (e: any) {
      rec.ok = true
      rec.probe = null
      rec.error = e?.message || '成片元数据不可读'
    }
    rec.checks = videoBuildChecks(rec)
  }

  const runKling = async (c: VideoCase, ch: VideoChannel, apiKey: string, rec: VideoRecord) => {
    const m = model.trim() || KLING_DEFAULT_MODEL
    const bound = klingBoundSession(klingSessionRef.current, ch.id, currentRunIdRef.current, klingChannelSig(ch))
    const built = klingIsAssetKind(c.kind)
      ? klingAssetBuildPlan(c.def, m, prompt, urlsRef.current, bound)
      : klingBuildPlan(c.def, m, prompt, urlsRef.current)
    if (built.missing) {
      rec.ok = false
      rec.error = built.missing
      rec.skippedRoles = built.skipped
      rec.checks = videoBuildChecks(rec)
      return
    }
    let plan: VideoPlan = built.plan
    rec.targets = { ...built.targets }
    rec.skippedRoles = built.skipped
    // 手改预览先给大整数 id 加引号：18 位 element_id / voice_id 粘贴时保精度；
    // {{element_id}} / {{voice_id}} 按当前会话再补一遍，补不上按缺失不发送
    if (c.editedPreview != null) {
      const filled = klingFillPreviewSession(klingQuoteBigIds(c.editedPreview), c.id, bound)
      if (filled.missing) {
        rec.ok = false
        rec.error = filled.missing
        rec.skippedRoles = built.skipped
        rec.checks = videoBuildChecks(rec)
        return
      }
      plan = videoParseEditedPreview(plan, filled.text)
    }
    // id 型字段统一按字符串发：手改预览可能写成裸数字（不足 16 位不会被加引号），接口要字符串
    plan = { ...plan, body: klingStringifyIds(plan.body) }
    const stamped = klingStampExternalTaskId(plan.body, klingNewExternalTaskId())
    plan = { ...plan, body: stamped.body }
    if (stamped.externalTaskId) rec.targets.externalTaskId = stamped.externalTaskId
    if (stamped.watermark) rec.targets.watermark = true
    if (klingIsManagementKind(c.kind)) {
      // 管理类：{{nonce}} / {{external_task_id}} 在发送时替换，实际发出的名字与 external id 记入 targets 供回显校验
      const ast = klingStampAssetBody(plan.body, { nonce: klingNewNonce(), externalTaskId: stamped.externalTaskId ?? klingNewExternalTaskId() })
      plan = { ...plan, body: ast.body }
      if (ast.externalTaskId) rec.targets.externalTaskId = ast.externalTaskId
      // 回显期望值按最终发出的请求体算（含手改预览与占位替换），不沿用默认计划的值
      for (const k of ['resName', 'wantResDesc', 'wantResRefType', 'wantResTag', 'wantElementVoiceId']) delete rec.targets[k]
      Object.assign(rec.targets, klingAssetWantFromBody(plan.body))
      await runKlingAsset(c, ch, apiKey, rec, plan)
      return
    }
    rec.sentPreview = JSON.stringify(plan.body, null, 2)

    const resp = await videoFetch(videoKlingUrl(ch.baseUrl, plan.endpoint), VIDEO_SUBMIT_TIMEOUT_MS, {
      method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify(plan.body),
    })
    const text = await resp.text()
    rec.status = resp.status
    rec.respHeaders = Object.fromEntries(resp.headers.entries())
    rec.rawSnippet = klingFormatBody(text)
    const json = klingParseJson(text)
    klingNoteRequestId(rec, json)
    const taskId = klingExtractTaskId(json)
    const echo = klingExtractExternalId(json, taskId)
    if (echo) rec.targets.externalIdEcho = echo
    if (!taskId) {
      const code = klingBusinessCode(json)
      if (code != null) rec.targets.klingCode = code
    }
    if (c.id === 'kling:t2v-720p') {
      try {
        const listResp = await videoFetch(videoKlingUrl(ch.baseUrl, '/tasks'), VIDEO_REQUEST_TIMEOUT_MS, {
          method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify(klingTaskListBody()),
        })
        const listJson = klingParseJson(await listResp.text())
        const read = klingReadTaskList(listJson)
        rec.targets.listHttp = listResp.status
        if (read.code != null) rec.targets.listCode = read.code
        if (read.rows != null) rec.targets.listRows = read.rows
        if (read.count != null) rec.targets.listCount = read.count
        if (read.cursor != null) rec.targets.listCursor = read.cursor
        if (read.hasMore != null) rec.targets.listHasMore = read.hasMore
        rec.pollLog.push({ at: Date.now(), status: `任务列表 HTTP ${listResp.status}` })
      } catch (e: any) {
        rec.targets.listHttp = 0
        rec.pollLog.push({ at: Date.now(), status: `任务列表 ${e?.message || '失败'}` })
      }
    }
    if (resp.status >= 400 || !taskId) {
      rec.ok = false
      rec.error = klingFormatTaskError(json) || videoOpenApiError(json, resp.status, text) || '未返回任务 id'
      rec.checks = videoBuildChecks(rec)
      return
    }
    rec.taskId = taskId
    rec.taskStatus = klingExtractStatus(json, taskId) || 'submitted'
    rec.pollLog.push({ at: Date.now(), status: rec.taskStatus })

    if (typeof rec.targets.externalTaskId === 'string' && rec.targets.externalTaskId) {
      try {
        const qUrl = videoKlingUrl(ch.baseUrl, klingExternalQueryEndpoint(rec.targets.externalTaskId))
        const q = await videoFetch(qUrl, VIDEO_REQUEST_TIMEOUT_MS, { headers: { Authorization: `Bearer ${apiKey}` } })
        const matched = klingMatchExternalQuery(klingParseJson(await q.text()), rec.targets.externalTaskId)
        if (matched.taskId) rec.targets.externalQueryTaskId = matched.taskId
        if (matched.externalId) rec.targets.externalQueryExternalId = matched.externalId
        rec.pollLog.push({ at: Date.now(), status: matched.taskId ? 'external_task_ids' : `external_task_ids HTTP ${q.status}` })
      } catch (e: any) {
        rec.pollLog.push({ at: Date.now(), status: `external_task_ids ${e?.message || '失败'}` })
      }
    }

    const polled = await pollKling(rec, ch, apiKey, json, () => stopRef.current)
    if (polled.stopped) {
      rec.ok = false
      rec.error = '已停止轮询'
      rec.checks = videoBuildChecks(rec)
      return
    }
    await finalizeKling(rec, polled.lastJson)
  }

  /** 管理类创建任务的单查轮询：GET /v1/general/{kind}/{task_id}，复用视频轮询节奏与停止开关 */
  /** 单查轮询：state 由调用方持有，中途抛错也能拿到已查到的响应落账 */
  const pollKlingAsset = async (
    rec: VideoRecord, kind: string, ch: VideoChannel, apiKey: string,
    shouldStop: () => boolean,
    state: { lastJson: any; bestJson: any; stopped: boolean },
  ): Promise<void> => {
    const pollUrl = videoKlingUrl(ch.baseUrl, klingAssetQueryEndpoint(kind, rec.taskId || ''))
    const t0 = Date.now()
    // 最近一次（含创建响应）拿到 task_result 的可信响应（HTTP 2xx 且 code=0）：
    // 后面的单查挂了也不能把已拿到的资源丢掉，错误响应也绝不能当资源来源
    if ((klingAssetVoice(state.lastJson) || klingAssetElement(state.lastJson)) && klingBusinessCode(state.lastJson) === 0 && klingAssetResourceId(state.lastJson, kind)) {
      state.bestJson = state.lastJson
    }
    // 先按 task_id 单查一次拿 task_result（创建响应就算已是终态也要查），之后照常轮询
    let first = true
    while (Date.now() - t0 < VIDEO_POLL_MAX_MS) {
      if (shouldStop()) { state.stopped = true; return }
      // 终态只认单查可信响应写回的状态：创建响应自称的 succeed、瞬时错误带的状态都不能提前停
      const st = rec.taskStatus || ''
      if (!first && rec.targets.queryTaskSeen === true && (videoTaskSucceeded(st) || videoTaskFailed(st))) return
      if (!first) {
        await sleep(VIDEO_POLL_MS)
        if (shouldStop()) { state.stopped = true; return }
      }
      first = false
      rec.pollCount += 1
      let q: Response
      try {
        q = await videoFetch(pollUrl, VIDEO_REQUEST_TIMEOUT_MS, { headers: { Authorization: `Bearer ${apiKey}` } })
      } catch (e: any) {
        // 单查的网络/中止错误算瞬时：照常节奏再查，直到轮询总时长耗尽
        rec.pollLog.push({ at: Date.now(), status: `单查 ${e?.message || '网络错误'}` })
        continue
      }
      const qt = await q.text()
      rec.status = q.status
      rec.respHeaders = Object.fromEntries(q.headers.entries())
      rec.rawSnippet = klingFormatBody(qt)
      state.lastJson = klingParseJson(qt)
      klingNoteRequestId(rec, state.lastJson)
      // 每次单查都重记业务 code：上一次的不算数，没带就置空
      rec.targets.queryCode = klingBusinessCode(state.lastJson)
      // 单查回来的 task_id 对不上提交的任务：资源不能采信，停轮询交 finalize 记异常
      const qTaskId = klingAssetTaskId(state.lastJson)
      if (q.status < 400 && qTaskId && rec.taskId && qTaskId !== rec.taskId) {
        rec.targets.queryTaskIdMismatch = qTaskId
        rec.pollLog.push({ at: Date.now(), status: `单查返回 ${qTaskId}，与提交 ${rec.taskId} 不一致` })
        return
      }
      // HTTP ≥400 的单查不可信：task_status 不采信、资源不覆盖。
      // 408/429/5xx 算瞬时按同一节奏续查；其它 4xx 直接停
      if (q.status >= 400) {
        rec.pollLog.push({ at: Date.now(), status: `HTTP ${q.status}` })
        if (q.status === 408 || q.status === 429 || q.status >= 500) continue
        return
      }
      const qc = rec.targets.queryCode
      if (qc == null) {
        rec.pollLog.push({ at: Date.now(), status: '单查无业务码' })
        return
      }
      if (qc !== 0) {
        rec.pollLog.push({ at: Date.now(), status: `单查 code ${qc}` })
        return
      }
      if (qTaskId && rec.taskId && qTaskId === rec.taskId && klingAssetStatus(state.lastJson)) rec.targets.queryTaskSeen = true
      // 只让拿到资源 id 的响应覆盖 bestJson：后查回来的空 task_result 不能把已确认的资源顶掉
      if ((klingAssetVoice(state.lastJson) || klingAssetElement(state.lastJson)) && klingAssetResourceId(state.lastJson, kind)) state.bestJson = state.lastJson
      rec.taskStatus = klingAssetStatus(state.lastJson) || rec.taskStatus
      rec.pollLog.push({ at: Date.now(), status: rec.taskStatus || '' })
    }
  }

  /** 可信响应（同 task、2xx、code=0）里的资源回显并进 targets；拒绝类同时登记泄漏名单。返回提取到的资源 id。 */
  const adoptKlingAssetResource = (rec: VideoRecord, res: any): string => {
    if (rec.kind === 'kling-voice-create') {
      const v = klingAssetVoice(res)
      if (v) {
        const vid = klingAssetIdStr(v.voice_id)
        if (vid) rec.targets.voiceId = vid
        if (v.voice_name) rec.targets.resNameEcho = String(v.voice_name)
        if (v.trial_url) rec.targets.resTrialUrlEcho = String(v.trial_url)
        if (v.owned_by) rec.targets.resOwnedByEcho = String(v.owned_by)
      }
    } else {
      const e = klingAssetElement(res)
      if (e) {
        const eid = klingAssetIdStr(e.element_id)
        if (eid) rec.targets.elementId = eid
        if (e.element_name) rec.targets.resNameEcho = String(e.element_name)
        if (e.element_description != null) rec.targets.resDescEcho = String(e.element_description)
        const refType = klingAssetRefTypeEcho(e)
        if (refType) rec.targets.resRefTypeEcho = refType
        const est = String(e.status ?? '').trim().toLowerCase()
        if (est) rec.targets.resStatusEcho = est === 'succeed' ? 'succeeded' : est
        if (e.owned_by) rec.targets.resOwnedByEcho = String(e.owned_by)
        const tags = klingAssetTagEcho(e.tag_list)
        if (tags != null) rec.targets.resTagsEcho = tags
        const vi = e.element_voice_info
        const viId = klingAssetIdStr(vi?.voice_id)
        const viOwned = typeof vi?.owned_by === 'string' ? vi.owned_by.trim() : ''
        if (viId) {
          rec.targets.resVoiceIdEcho = viId
          rec.targets.resVoiceInfoEcho = `${viId}${viOwned ? ` · ${viOwned}` : ''}`
          const sentVoice = typeof rec.targets.wantElementVoiceId === 'string' && rec.targets.wantElementVoiceId ? rec.targets.wantElementVoiceId : null
          const av = klingElementAutoVoiceId(rec.caseId, sentVoice, e)
          if (av) rec.targets.autoVoiceId = av
        } else if (vi && typeof vi === 'object') {
          rec.targets.resVoiceInfoEcho = '返回 element_voice_info 但无 voice_id'
        }
      }
    }
    // 拒绝类：可信响应里出现过资源 id 就先进泄漏名单（任务后面失败/查询断了也要清理），「未被拒绝」再看任务真成功
    const rid = res ? (klingAssetResourceId(res, rec.kind || '') || '') : ''
    if (rec.expect === 'reject' && rid) {
      if (rec.kind === 'kling-voice-create') rec.targets.leakedVoiceId = rid
      else if (rec.kind === 'kling-element-create') {
        rec.targets.leakedElementId = rid
        if (rec.taskId) rec.targets.leakedElementTaskId = rec.taskId
      }
    }
    return rid
  }

  /** 管理创建终态落地：task_result 回显读进 targets；拒绝类若意外成功，记 mgmtProduced + 泄漏资源待清理。resJson 是最近一次拿到 task_result 的响应（状态仍看 lastJson）。 */
  const finalizeKlingAssetCreate = (c: VideoCase, rec: VideoRecord, lastJson: any, resJson: any) => {
    const mismatch = typeof rec.targets.queryTaskIdMismatch === 'string' ? rec.targets.queryTaskIdMismatch : ''
    // 最后一次单查 HTTP≥400、无 code 或 code≠0、或 task_id 对不上时正文不可信：状态不采信、task_result 不看（bestJson 兜底资源）
    const lastCode = klingBusinessCode(lastJson)
    if (rec.status < 400 && lastCode === 0 && !mismatch) rec.taskStatus = klingAssetStatus(lastJson) || rec.taskStatus
    klingNoteRequestId(rec, lastJson)
    const msg = klingAssetTaskMsg(lastJson)
    if (msg) rec.error = msg
    const failed = videoTaskFailed(rec.taskStatus || '')
    const succeeded = videoTaskSucceeded(rec.taskStatus || '') && rec.status < 400
    // 资源回显只从最近一次 2xx+code=0 且带 task_result 的响应取；没有就当没建出。
    // 账单只认最后一次可信单查，空 task_result 也算；更早那份带资源的快照不能顶上。
    const rid = adoptKlingAssetResource(rec, resJson)
    Object.assign(rec.targets, klingAssetBillTargets(lastJson, rec.status < 400 && lastCode === 0 && !mismatch))
    if (mismatch) {
      // 单查返回了别人的任务：状态不采信，但可信响应里已确认的资源（如创建响应）仍登记清理，记请求异常
      rec.ok = false
      rec.error = `单查返回的 task_id 与提交不一致：${mismatch}`
      rec.checks = videoBuildChecks(rec)
      return
    }
    if (failed) {
      rec.ok = false
      rec.error = msg || '任务失败'
    } else if (succeeded) {
      rec.ok = true
      if (rec.expect === 'reject') {
        // 拒绝用例真建出资源才算「未被拒绝」；任务 succeed 但查不到资源是请求异常
        if (rid) {
          rec.targets.mgmtProduced = true
        } else {
          rec.ok = false
          rec.error = `已受理但未查到资源（查询 HTTP ${rec.status}）`
        }
      } else {
        rec.error = null
      }
    } else {
      rec.ok = false
      rec.error = msg
        || (rec.status >= 400 ? `已受理但未查到资源（查询 HTTP ${rec.status}）`
          : lastCode == null ? '已受理但单查无业务码'
            : lastCode !== 0 ? `已受理但单查业务失败（code ${lastCode}）`
              : `轮询超时（${VIDEO_POLL_MAX_MS / 60000} 分钟）任务仍未结束`)
    }
    rec.checks = videoBuildChecks(rec)
  }

  const runKlingAssetCreate = async (c: VideoCase, ch: VideoChannel, apiKey: string, rec: VideoRecord, plan: VideoPlan) => {
    rec.sentPreview = JSON.stringify(plan.body, null, 2)
    const resp = await videoFetch(videoKlingUrl(ch.baseUrl, plan.endpoint), VIDEO_SUBMIT_TIMEOUT_MS, {
      method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify(plan.body),
    })
    const text = await resp.text()
    rec.status = resp.status
    rec.respHeaders = Object.fromEntries(resp.headers.entries())
    rec.rawSnippet = klingFormatBody(text)
    const json = klingParseJson(text)
    klingNoteRequestId(rec, json)
    const code = klingBusinessCode(json)
    if (code != null) rec.targets.klingCode = code
    const echo = klingAssetExternalId(json)
    if (echo) rec.targets.externalIdEcho = echo
    const taskId = klingAssetTaskId(json)
    if (resp.status >= 400 || !taskId) {
      rec.ok = false
      rec.error = klingFormatTaskError(json) || videoOpenApiError(json, resp.status, text) || '未返回任务 id'
      rec.checks = videoBuildChecks(rec)
      return
    }
    rec.taskId = taskId
    rec.taskStatus = klingAssetStatus(json) || 'submitted'
    rec.pollLog.push({ at: Date.now(), status: rec.taskStatus })

    // 单查抛错（网络/超时）也要把已查到的资源落账——尤其拒绝类泄漏名单——再按请求异常记
    const polled: { lastJson: any; bestJson: any; stopped: boolean } = { lastJson: json, bestJson: null, stopped: false }
    try {
      await pollKlingAsset(rec, c.kind, ch, apiKey, () => stopRef.current, polled)
    } catch (e: any) {
      finalizeKlingAssetCreate(c, rec, polled.lastJson, polled.bestJson)
      rec.ok = false
      rec.error = e?.message || String(e)
      rec.checks = videoBuildChecks(rec)
      return
    }
    if (polled.stopped) {
      // 停止也要把已查到的资源落账（含拒绝类泄漏名单）；没到终态的任务记已停止
      finalizeKlingAssetCreate(c, rec, polled.lastJson, polled.bestJson)
      if (!videoTaskSucceeded(rec.taskStatus || '') && !rec.targets.queryTaskIdMismatch) {
        rec.ok = false
        rec.error = '已停止轮询'
        rec.checks = videoBuildChecks(rec)
      }
      return
    }
    finalizeKlingAssetCreate(c, rec, polled.lastJson, polled.bestJson)
    // 成功后再按 external_task_id 复查一次：task_id 与资源 id 都要对得上
    if (!stopRef.current && videoTaskSucceeded(rec.taskStatus || '') && typeof rec.targets.externalTaskId === 'string' && rec.targets.externalTaskId) {
      try {
        const qUrl = videoKlingUrl(ch.baseUrl, klingAssetQueryEndpoint(c.kind, rec.targets.externalTaskId))
        const q = await videoFetch(qUrl, VIDEO_REQUEST_TIMEOUT_MS, { headers: { Authorization: `Bearer ${apiKey}` } })
        const qJson = klingParseJson(await q.text())
        rec.targets.externalQueryHttp = q.status
        const qCode = klingBusinessCode(qJson)
        if (qCode != null) rec.targets.externalQueryCode = qCode
        const qTaskId = klingAssetTaskId(qJson)
        if (qTaskId) rec.targets.externalQueryTaskId = qTaskId
        const qExt = klingAssetExternalId(qJson)
        if (qExt) rec.targets.externalQueryExternalId = qExt
        const qRes = klingAssetResourceId(qJson, c.kind)
        if (qRes) rec.targets.externalQueryResId = qRes
        // 复查 2xx+code=0 且 task_id 对得上提交：拒绝类任务显示 succeed 又建出了资源就记「未被拒绝」。
        // 外查正文一律不回写回显/槽位；task_id 路径没拿到资源时，这个 id 只登记清理
        // （externalOnly* → 会话泄漏名单），校验仍按 task_id 路径的真实结果判
        if (q.status >= 200 && q.status < 300 && qCode === 0 && qTaskId === rec.taskId) {
          const curResId = rec.expect === 'reject'
            ? (c.kind === 'kling-voice-create' ? rec.targets.leakedVoiceId : rec.targets.leakedElementId)
            : (c.kind === 'kling-voice-create' ? rec.targets.voiceId : rec.targets.elementId)
          if (qRes && !curResId) rec.targets[c.kind === 'kling-voice-create' ? 'externalOnlyVoiceId' : 'externalOnlyElementId'] = qRes
          if (rec.expect === 'reject' && qRes && videoTaskSucceeded(klingAssetStatus(qJson))) {
            rec.targets.mgmtProduced = true
            rec.ok = true
            rec.error = null
          }
        }
        rec.pollLog.push({ at: Date.now(), status: `external_task_ids HTTP ${q.status}` })
      } catch (e: any) {
        rec.pollLog.push({ at: Date.now(), status: `external_task_ids ${e?.message || '失败'}` })
      }
      rec.checks = videoBuildChecks(rec)
    }
  }

  const runKlingAssetList = async (c: VideoCase, ch: VideoChannel, apiKey: string, rec: VideoRecord, plan: VideoPlan) => {
    rec.sentPreview = JSON.stringify(plan.body, null, 2)
    const resp = await videoFetch(videoKlingUrl(ch.baseUrl, plan.endpoint), VIDEO_REQUEST_TIMEOUT_MS, {
      method: 'GET', headers: { Authorization: `Bearer ${apiKey}` },
    })
    const text = await resp.text()
    rec.status = resp.status
    rec.respHeaders = Object.fromEntries(resp.headers.entries())
    rec.rawSnippet = klingFormatBody(text)
    const json = klingParseJson(text)
    klingNoteRequestId(rec, json)
    const code = klingBusinessCode(json)
    if (code != null) rec.targets.klingCode = code
    const items = klingAssetListItems(json)
    if (items) {
      rec.targets.listRows = items.length
      if (c.kind === 'kling-voice-list' || c.kind === 'kling-element-list') {
        const want = (typeof rec.targets.findTaskIds === 'string' ? rec.targets.findTaskIds : '').split(',').filter(Boolean)
        if (want.length) {
          const have = new Set(items.map((it: any) => klingAssetIdStr(it?.task_id)).filter(Boolean))
          const missed = want.filter(id => !have.has(id))
          if (missed.length) rec.targets.listMissed = missed.join(',')
        }
      } else {
        const presets = klingAssetPresets(json)
        rec.targets.presetHasOwned = presets.hasOwned
        if (c.kind === 'kling-voice-presets' && resp.status >= 200 && resp.status < 300 && code === 0 && presets.firstId) rec.targets.presetVoiceId = presets.firstId
      }
    }
    rec.ok = !stopRef.current && resp.status < 400 && (code == null || code === 0)
    rec.error = rec.ok ? null : (klingFormatTaskError(json) || videoOpenApiError(json, resp.status, text) || `HTTP ${resp.status}`)
    rec.checks = videoBuildChecks(rec)
  }

  const runKlingAssetDelete = async (c: VideoCase, ch: VideoChannel, apiKey: string, rec: VideoRecord, plan: VideoPlan) => {
    const isVoice = c.kind === 'kling-delete-voices'
    const path = isVoice ? KLING_VOICE_DELETE_PATH : KLING_ELEMENT_DELETE_PATH
    const key = isVoice ? 'voice_id' : 'element_id'
    const editedResId = c.editedPreview != null ? klingAssetIdStr(plan.body?.[key]) : null
    const items = klingDeleteSendItems(rec.targets, editedResId)
    if (!items.length) {
      rec.ok = true
      rec.error = null
      rec.checks = videoBuildChecks(rec)
      return
    }
    // 实际发出去的名单写回 targets：校验按真实发送项核；手改成了某个 id 时名单也随之收窄
    rec.targets.delItems = JSON.stringify(items)
    delete rec.targets.delNothing
    rec.sentPreview = JSON.stringify(items.map(i => ({ [key]: i.resId })), null, 2)
    const snippets: string[] = []
    const okIds: string[] = []
    let stopped = false
    let reqErrs = 0
    for (const item of items) {
      if (stopRef.current) { stopped = true; break }
      try {
        const resp = await videoFetch(videoKlingUrl(ch.baseUrl, path), VIDEO_REQUEST_TIMEOUT_MS, {
          method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify({ [key]: item.resId }),
        })
        const text = await resp.text()
        snippets.push(klingFormatBody(text))
        rec.status = resp.status
        rec.respHeaders = Object.fromEntries(resp.headers.entries())
        const json = klingParseJson(text)
        klingNoteRequestId(rec, json)
        const code = klingBusinessCode(json)
        if (resp.status >= 500) reqErrs += 1
        let st = ''
        let qhttp = 0
        let qcode: number | null = null
        // 元素删除后按创建 task_id 单查，要求 2xx + code=0 且 task_result.elements 里该 element_id 的 status=deleted；
        // 网关停删是异步的：最多复查 6 次（立即一次，之后每 5s），记最后一次查到的状态
        if (code === 0 && !isVoice && item.taskId && !stopRef.current) {
          for (let attempt = 0; attempt < 6 && st !== 'deleted' && !stopRef.current; attempt++) {
            if (attempt) {
              await sleep(VIDEO_POLL_MS)
              if (stopRef.current) break
            }
            try {
              const q = await videoFetch(videoKlingUrl(ch.baseUrl, klingElementQueryEndpoint(item.taskId)), VIDEO_REQUEST_TIMEOUT_MS, { headers: { Authorization: `Bearer ${apiKey}` } })
              qhttp = q.status
              const qJson = klingParseJson(await q.text())
              qcode = klingBusinessCode(qJson)
              const match = klingAssetElements(qJson).find(e => klingAssetIdStr(e?.element_id) === item.resId)
              if (q.status >= 200 && q.status < 300 && qcode === 0 && match) {
                const s = String(match.status ?? '').trim().toLowerCase()
                st = s === 'succeed' ? 'succeeded' : s
              }
            } catch (e: any) {
              rec.pollLog.push({ at: Date.now(), status: `复查 ${item.resId} ${e?.message || '失败'}` })
            }
          }
        }
        rec.targets[`del:${item.resId}`] = JSON.stringify({ http: resp.status, code, st, qhttp, qcode })
        rec.pollLog.push({ at: Date.now(), status: `删除 ${item.resId} · HTTP ${resp.status} · code ${code == null ? '无' : code}${st ? ` · ${st}` : ''}` })
        rec.pollCount += 1
        if (code === 0 && (isVoice || !item.taskId || st === 'deleted')) okIds.push(item.resId)
      } catch (e: any) {
        reqErrs += 1
        rec.targets[`del:${item.resId}`] = JSON.stringify({ http: 0, code: null, st: '' })
        snippets.push(e?.message || '请求失败')
        rec.pollLog.push({ at: Date.now(), status: `删除 ${item.resId} · ${e?.message || '失败'}` })
      }
    }
    rec.rawSnippet = snippets.join('\n\n')
    rec.targets.deletedIds = okIds.join(',')
    if (stopped) {
      rec.ok = false
      rec.error = '已停止'
    } else if (reqErrs) {
      // http 0 或 5xx：记请求错误，「↻ 重试错误」能捡起重跑；4xx / code≠0 / 未复查到 deleted 走校验红
      rec.ok = false
      rec.error = `${reqErrs} 个删除请求失败（网络 / 5xx）`
    } else {
      rec.ok = items.every(i => typeof rec.targets[`del:${i.resId}`] === 'string')
      if (!rec.ok) rec.error = '存在未执行的删除请求'
      else if (okIds.length !== items.length) rec.error = `${items.length - okIds.length} 个删除未成功`
    }
    rec.checks = videoBuildChecks(rec)
  }

  const runKlingAsset = async (c: VideoCase, ch: VideoChannel, apiKey: string, rec: VideoRecord, plan: VideoPlan) => {
    if (c.kind === 'kling-voice-create' || c.kind === 'kling-element-create') {
      await runKlingAssetCreate(c, ch, apiKey, rec, plan)
      return
    }
    if (klingIsDeleteKind(c.kind)) {
      await runKlingAssetDelete(c, ch, apiKey, rec, plan)
      return
    }
    await runKlingAssetList(c, ch, apiKey, rec, plan)
  }

  const applyOmniOutput = async (rec: VideoRecord, video: { uri?: string; data?: string; mime: string } | null, ch: VideoChannel, apiKey: string) => {
    if (video?.uri) rec.targets.outputUri = video.uri
    let playUrl: string | null = null
    if (video?.data) {
      try {
        playUrl = omniBase64ToBlobUrl(video.data, video.mime)
        rememberOmniBlob(playUrl)
      } catch { /* ignore decode */ }
    }
    if (!playUrl && video?.uri) {
      const fileUrl = omniResolveFileUrl(video.uri, ch.baseUrl)
      rec.targets.outputUri = fileUrl
      try {
        // Files :download 必须带渠道 Bearer；未 ACTIVE 时短时重试。不要把鉴权 URI 塞进 <video src>
        playUrl = await fetchOmniFileBlobUrl(fileUrl, rec, { retries: 6, channel: ch, apiKey })
      } catch (e: any) {
        rec.videoUrl = fileUrl
        rec.ok = true
        rec.probe = null
        rec.error = e?.message || '成片下载失败（需 Authorization Bearer，勿在浏览器直接打开）'
        rec.checks = videoBuildChecks(rec)
        return
      }
    }
    rec.videoUrl = playUrl
    if (!playUrl) {
      rec.ok = false
      rec.error = rec.error || '未返回视频'
      rec.checks = videoBuildChecks(rec)
      return
    }
    try {
      const meta = await probeVideoMeta(playUrl, 20000, { detectAudio: typeof rec.targets.generate_audio === 'boolean' })
      adoptProbedVideo(rec, playUrl, meta)
    } catch (e: any) {
      rec.ok = true
      rec.probe = null
      rec.error = e?.message || '成片元数据不可读'
    }
    rec.checks = videoBuildChecks(rec)
    if (rec.targets.upscaled) {
      rec.checks.push({ name: '分辨率', target: '官方 1080p/4K 为 upscale', actual: rec.probe ? `${rec.probe.w}×${rec.probe.h}` : '未读到', pass: true, info: true })
    }
  }

  const pollOmni = async (
    rec: VideoRecord, ch: VideoChannel, apiKey: string,
    shouldStop: () => boolean, immediate = false,
  ): Promise<{ lastJson: any; stopped: boolean; parsed: ReturnType<typeof omniParseSubmit> | null }> => {
    const pollUrl = omniPollUrl(ch.baseUrl, rec.taskId || '', rec.model)
    const t0 = Date.now()
    let lastJson: any = null
    let parsed: ReturnType<typeof omniParseSubmit> | null = null
    let first = immediate
    while (Date.now() - t0 < VIDEO_POLL_MAX_MS) {
      if (shouldStop()) return { lastJson, stopped: true, parsed }
      if (!first) {
        await sleep(VIDEO_POLL_MS)
        if (shouldStop()) return { lastJson, stopped: true, parsed }
      }
      first = false
      rec.pollCount += 1
      const q = await videoFetch(pollUrl, VIDEO_OMNI_FETCH_TIMEOUT_MS, { headers: { Authorization: `Bearer ${apiKey}` } })
      const qt = await q.text()
      rec.status = q.status
      rec.respHeaders = Object.fromEntries(q.headers.entries())
      rec.reqId = rec.reqId || rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || ''
      lastJson = videoParseJson(qt)
      rec.rawSnippet = lastJson ? JSON.stringify(omniScrubValue(lastJson), null, 2) : omniScrubBody(qt)
      parsed = omniParseSubmit(q.status, lastJson, qt)
      rec.taskStatus = parsed.status || rec.taskStatus
      rec.pollLog.push({ at: Date.now(), status: rec.taskStatus || '' })
      if (parsed.kind !== 'poll') break
    }
    return { lastJson, stopped: false, parsed }
  }

  const runOmni = async (c: VideoCase, ch: VideoChannel, apiKey: string, rec: VideoRecord) => {
    const built = omniBuildPlan(c.def, rec.model, rec.prompt, urlsRef.current, omniSessionRef.current.lastInteractionId)
    rec.targets = { ...built.targets }
    rec.skippedRoles = built.skipped
    if (built.missing) {
      rec.ok = false
      rec.error = built.missing
      rec.checks = videoBuildChecks(rec)
      return
    }
    let body = built.plan.body
    rec.sentPreview = c.editedPreview != null ? omniScrubBody(c.editedPreview) : omniPreviewBody(body)
    if (c.editedPreview != null) {
      const edited = JSON.parse(c.editedPreview)
      if (!edited || typeof edited !== 'object' || Array.isArray(edited)) throw new Error('请求体必须是 JSON 对象')
      body = edited
    }
    const sent = await omniMaterializeRequest(body, urlsRef.current as unknown as Record<string, string>, omniMediaCacheRef.current, omniFetchMedia)
    const resp = await videoFetch(ch.baseUrl + built.plan.endpoint, VIDEO_SUBMIT_TIMEOUT_MS, {
      method: 'POST', headers: videoHeaders(apiKey), body: JSON.stringify(sent),
    })
    const text = await resp.text()
    rec.status = resp.status
    rec.respHeaders = Object.fromEntries(resp.headers.entries())
    rec.reqId = rec.respHeaders['x-oneapi-request-id'] || rec.respHeaders['x-request-id'] || ''
    const json = videoParseJson(text)
    rec.rawSnippet = json ? JSON.stringify(omniScrubValue(json), null, 2) : omniScrubBody(text)
    const parsed = omniParseSubmit(resp.status, json, text)
    rec.errorDetail = parsed.kind === 'error' ? parsed.detail : null
    rec.taskId = parsed.id
    rec.taskStatus = parsed.status || rec.taskStatus
    rec.pollLog.push({ at: Date.now(), status: rec.taskStatus || '' })

    if (parsed.kind === 'error') {
      rec.ok = false
      rec.error = parsed.message
      rec.checks = videoBuildChecks(rec)
      return
    }
    if (parsed.kind === 'poll') {
      rec.ok = false
      rec.error = '同步请求未等到终态（仍是 in_progress）。可稍后「重试查询」'
      rec.checks = videoBuildChecks(rec)
      return
    }
    if (parsed.kind === 'done') {
      rec.usage = parsed.usage
      rec.taskId = parsed.id || rec.taskId
      rec.taskStatus = parsed.status
      await applyOmniOutput(rec, parsed.video, ch, apiKey)
      rememberOmniInteraction(rec, rec.concurrency ? casesRef.current.indexOf(c) : undefined)
    }
  }

  /** 768P 成功才写入。渠道用记录所属渠道，批次对不上当前工作台时保留原源。 */
  const rememberMinimaxSource = (rec: VideoRecord, channelId: string) => {
    minimaxSessionRef.current = minimaxAdoptSource(
      minimaxSessionRef.current,
      minimaxSourceFromRecord(rec),
      channelId,
      rec.runId,
      currentRunIdRef.current,
    )
  }

  /**
   * 手动重试查询：对「已拿到任务 id 但没等到终态」的记录（轮询超时 / 网络中断 / 手动停止）重新 GET 任务，
   * 拿到结果后按正常流程判定，并原地更新工作台与历史里的同一条记录（id 不变，不新增）。
   */
  const requeryRecord = async (rec: VideoRecord) => {
    if (!videoCanRequery(rec)) { toastShow('这条记录没有可查询的任务 id'); return }
    if (requeryingRef.current.has(rec.id)) return
    const ch = channelsRef.current.find(x => x.name === rec.channelName)
      || channelsRef.current.find(x => x.id === activeChId)
    if (!ch) { toastShow('找不到可用渠道：请先在「渠道管理」添加渠道'); return }
    const apiKey = await decryptLlmApiKey(ch.apiKeyEnc)
    if (!apiKey) { toastShow('渠道 API Key 无效，请重新编辑保存'); return }
    if (ch.name !== rec.channelName) toastShow(`未找到记录里的渠道「${rec.channelName}」，改用当前渠道「${ch.name}」查询`)

    requeryingRef.current.add(rec.id)
    setRequeryingIds(new Set(requeryingRef.current))
    const next: VideoRecord = { ...rec, targets: { ...rec.targets }, pollLog: [...rec.pollLog, { at: Date.now(), status: '↻ 手动重试查询' }], checks: [] }
    const t0 = performance.now()
    let cancelled = false
    try {
      if (videoApiTypeOf(rec.apiType) === 'google-omni') {
        const polled = await pollOmni(next, ch, apiKey, () => requeryCancelRef.current.has(rec.id), true)
        if (polled.stopped) {
          cancelled = true
          next.ok = false
          next.error = '已停止查询'
          next.checks = videoBuildChecks(next)
        } else if (!polled.parsed || polled.parsed.kind === 'poll') {
          next.ok = false
          next.error = `轮询超时（${VIDEO_POLL_MAX_MS / 60000} 分钟）任务仍未结束，可稍后「重试查询」`
          next.checks = videoBuildChecks(next)
        } else if (polled.parsed.kind === 'error') {
          next.ok = false
          next.error = polled.parsed.message
          next.errorDetail = polled.parsed.detail
          next.checks = videoBuildChecks(next)
        } else {
          next.usage = polled.parsed.usage
          next.taskStatus = polled.parsed.status
          await applyOmniOutput(next, polled.parsed.video, ch, apiKey)
        }
      } else if (videoApiTypeOf(rec.apiType) === 'minimax') {
        const polled = await pollMinimax(next, ch, apiKey, null, () => requeryCancelRef.current.has(rec.id), true)
        if (polled.stopped) {
          cancelled = true
          next.ok = false
          next.error = '已停止查询'
          next.checks = videoBuildChecks(next)
        } else {
          await finalizeMinimax(next, polled.lastJson)
        }
      } else if (videoApiTypeOf(rec.apiType) === 'happywan') {
        const polled = await pollHappyWan(next, ch, apiKey, null, () => requeryCancelRef.current.has(rec.id), true)
        if (polled.stopped) {
          cancelled = true
          next.ok = false
          next.error = '已停止查询'
          next.checks = videoBuildChecks(next)
        } else {
          await finalizeHappyWan(next, polled.lastJson)
        }
      } else if (videoApiTypeOf(rec.apiType) === 'kling') {
        const polled = await pollKling(next, ch, apiKey, null, () => requeryCancelRef.current.has(rec.id), true)
        if (polled.stopped) {
          cancelled = true
          next.ok = false
          next.error = '已停止查询'
          next.checks = videoBuildChecks(next)
        } else {
          await finalizeKling(next, polled.lastJson)
        }
      } else {
        const polled = await pollTask(next, ch, apiKey, null, () => requeryCancelRef.current.has(rec.id), true)
        if (polled.stopped) {
          cancelled = true
          next.ok = false
          next.error = '已停止查询'
          next.checks = videoBuildChecks(next)
        } else {
          await finalizeTask(next, polled.lastJson)
        }
      }
    } catch (e: any) {
      next.ok = false
      next.error = e?.name === 'AbortError'
        ? `轮询请求超时（单次 ${(videoApiTypeOf(rec.apiType) === 'google-omni' ? VIDEO_OMNI_FETCH_TIMEOUT_MS : VIDEO_REQUEST_TIMEOUT_MS) / 1000}s）`
        : (e?.message || String(e))
      next.checks = videoBuildChecks(next)
    } finally {
      requeryingRef.current.delete(rec.id)
      requeryCancelRef.current.delete(rec.id)
      setRequeryingIds(new Set(requeryingRef.current))
    }
    next.durationMs = (rec.durationMs || 0) + Math.round(performance.now() - t0)
    next.ok = videoSettleOk(next)
    rememberOmniInteraction(next)
    rememberSeedanceDraft(next)
    const owner = channelsRef.current.find(x => x.name === next.channelName)
    if (owner) rememberMinimaxSource(next, owner.id)
    if (owner && videoApiTypeOf(next.apiType) === 'kling' && next.runId && next.runId === currentRunIdRef.current) {
      klingSessionRef.current = klingSessionApply(klingSessionRef.current, next, owner.id, next.runId, klingChannelSig(owner))
      if (klingSessionRef.current) {
        next.targets.klingSession = JSON.stringify(klingSessionRef.current)
        next.targets.klingSessionAt = Date.now()
      }
    }
    replaceRecord(next)
    if (!cancelled) {
      const st = next.taskStatus || ''
      toastShow(videoTaskSucceeded(st) ? '任务已完成，结果已更新' : videoTaskFailed(st) ? `任务 ${st}，结果已更新` : `任务仍是 ${st || '未知'}，可稍后再试`)
    }
  }

  /** 按 id 原地替换一条记录：历史列表 + IndexedDB + 工作台里引用它的用例 + 打开中的详情弹窗 */
  const replaceRecord = (next: VideoRecord) => {
    const histRec: VideoRecord = videoRecordForHistory(next)
    if (historyRef.current.some(r => r.id === next.id)) {
      const list = historyRef.current.map(r => (r.id === next.id ? histRec : r))
      historyRef.current = list
      setHistory(list)
      historyDbPutOne('videotest', histRec).catch(() => toastShow('历史记录写入失败'))
    }
    let touched = false
    for (const c of casesRef.current) {
      if (c.result?.id === next.id) {
        c.result = next
        c.status = videoCaseStatus(next)
        touched = true
      }
    }
    if (touched) setCases([...casesRef.current])
    setDetailRec(cur => (cur && cur.id === next.id ? next : cur))
  }

  const reprobeRecord = async (rec: VideoRecord, opts?: { quiet?: boolean }) => {
    const src = videoReprobeSrc(rec)
    const hadProbe = videoHasUsableProbe(rec)
    if (!src && !hadProbe) {
      if (!opts?.quiet) toastShow('没有可识别的成片地址或元数据')
      return
    }
    if (requeryingRef.current.has(rec.id)) return
    requeryingRef.current.add(rec.id)
    setRequeryingIds(new Set(requeryingRef.current))
    const next: VideoRecord = {
      ...rec,
      targets: { ...rec.targets },
      pollLog: [...(rec.pollLog || []), { at: Date.now(), status: '↻ 重新识别视频信息' }],
    }
    const apply = (msg: string) => {
      next.checks = videoBuildChecks(next)
      next.ok = videoSettleOk(next)
      replaceRecord(next)
      if (!opts?.quiet) toastShow(msg)
    }
    try {
      if (hadProbe) {
        next.ok = true
        if (next.error && /无法加载视频|成片元数据不可读|拉取成片|成片下载/.test(next.error)) next.error = null
        next.checks = videoBuildChecks(next)
        next.ok = videoSettleOk(next)
        const cls = videoClassify(next)
        if (cls === 'pass' || !src) {
          replaceRecord(next)
          if (!opts?.quiet) toastShow(cls === 'pass' ? '已按现有元数据重算校验' : '已重算校验，仍未通过')
          return
        }
      }
      if (!src) {
        apply('没有可探测的成片地址')
        return
      }
      const probeSrc = omniLooksLikeFileUrl(src)
        ? await fetchOmniFileBlobUrl(src, next, { retries: 6 })
        : src
      const meta = await probeVideoMeta(probeSrc, 20000, { detectAudio: typeof next.targets.generate_audio === 'boolean' || typeof next.targets.audio === 'boolean' })
      adoptProbedVideo(next, src, meta)
      apply('成片已重新识别')
    } catch (e: any) {
      if (hadProbe) {
        replaceRecord(next)
        if (!opts?.quiet) toastShow('链接暂不可读，已按上次元数据重算校验')
      } else {
        next.probe = null
        next.error = e?.message || '成片元数据不可读'
        apply(next.error)
      }
    } finally {
      requeryingRef.current.delete(rec.id)
      setRequeryingIds(new Set(requeryingRef.current))
    }
  }

  const reprobeBatch = async (recs: VideoRecord[]) => {
    const list = recs.filter(r => videoCanReprobe(r))
    if (!list.length) { toastShow('没有可重新识别的记录'); return }
    let passed = 0
    let remain = 0
    for (const r of list) {
      const cur = historyRef.current.find(x => x.id === r.id) || r
      if (!videoCanReprobe(cur)) continue
      await reprobeRecord(cur, { quiet: true })
      const after = historyRef.current.find(x => x.id === cur.id) || cur
      if (videoClassify(after) === 'pass') passed++
      else remain++
    }
    toastShow(`重新识别完成：通过 ${passed}${remain ? `，仍未通过 ${remain}` : ''}`)
  }

  useEffect(() => {
    for (const c of cases) {
      const r = c.result
      if (!r || !videoCanReprobe(r) || reprobeTriedRef.current.has(r.id)) continue
      if (!r.error || !/无法加载视频|成片元数据不可读|拉取成片|成片下载/.test(r.error)) continue
      reprobeTriedRef.current.add(r.id)
      void reprobeRecord(r)
    }
  }, [cases])

  const runCase = async (c: VideoCase, opts?: { concurrency?: number }) => {
    if (running && c.status !== 'running') { toastShow('正在批量运行中'); return }
    const ch = channelsRef.current.find(x => x.id === activeChId)
    if (!ch) { toastShow('请先在「渠道管理」添加并选择渠道'); return }
    const m = model.trim() || videoDefaultModelFor(apiType)
    const presented = apiType === 'seedance' ? videoSeedanceView(c.def, m) : null
    // 运行中途切到 Flash：列表重建被挡住时残留的隐藏用例仍可能被手动单跑，这里再拦一次
    if (apiType === 'kling' && klingFlashHides(c.id) && klingIsFlash(m)) { toastShow('精确 Flash 不支持此用例'); return }
    const apiKey = await decryptLlmApiKey(ch.apiKeyEnc)
    if (!apiKey) { toastShow('渠道 API Key 无效，请重新编辑保存'); return }
    if (!currentRunIdRef.current) currentRunIdRef.current = videoUid()

    c.status = 'running'
    c.expanded = true
    c.result = null
    setCases([...casesRef.current])

    const t0 = performance.now()
    const rec: VideoRecord = {
      id: videoUid(), runId: currentRunIdRef.current, time: Date.now(),
      caseName: presented?.name ?? c.name, caseDesc: presented?.desc ?? c.desc, channelName: ch.name, model: m, prompt: c.def.prompt ?? prompt,
      apiType, kind: c.kind, caseId: c.id, expect: videoExpectFor(c.def, m, apiType), testMaterials: apiType === 'seedance' && testMaterials, targets: {}, skippedRoles: [],
      status: 0, respHeaders: {}, reqId: '', sentPreview: '',
      ok: false, error: null, rawSnippet: '', taskId: null, taskStatus: null, pollCount: 0,
      videoUrl: null, probe: null, usage: null, durationMs: 0, checks: [], pollLog: [],
      ...(opts?.concurrency && opts.concurrency > 1 ? { concurrency: opts.concurrency } : {}),
    }
    try {
      if (apiType === 'google-omni') await runOmni(c, ch, apiKey, rec)
      else if (apiType === 'minimax') await runMinimax(c, ch, apiKey, rec)
      else if (apiType === 'kling') await runKling(c, ch, apiKey, rec)
      else if (apiType === 'happywan') await runHappyWan(c, ch, apiKey, rec)
      else if (videoIsMaterialKind(c.kind)) await runOpenApi(c, ch, apiKey, rec)
      else await runTask(c, ch, apiKey, rec)
    } catch (e: any) {
      rec.ok = false
      rec.error = e?.name === 'AbortError'
        ? (rec.taskId ? `轮询请求超时（单次 ${(apiType === 'google-omni' ? VIDEO_OMNI_FETCH_TIMEOUT_MS : VIDEO_REQUEST_TIMEOUT_MS) / 1000}s）` : (apiType === 'google-omni'
          ? `提交请求超时（${VIDEO_SUBMIT_TIMEOUT_MS / 60000} 分钟内未返回 interaction）`
          : `提交请求超时（${VIDEO_SUBMIT_TIMEOUT_MS / 60000} 分钟内网关未返回任务 id，通常卡在素材转换）`))
        : (e?.message || String(e))
      rec.checks = videoBuildChecks(rec)
    }
    rec.durationMs = Math.round(performance.now() - t0)
    if (!rec.checks.length) rec.checks = videoBuildChecks(rec)
    rec.ok = videoSettleOk(rec)
    if (apiType === 'minimax') rememberMinimaxSource(rec, ch.id)
    // 只并进自己批次的会话：迟到的单跑结果 runId 对不上时不能混进新批
    if (apiType === 'kling' && rec.runId != null && rec.runId === currentRunIdRef.current) {
      klingSessionRef.current = klingSessionApply(klingSessionRef.current, rec, ch.id, rec.runId, klingChannelSig(ch))
      // 会话快照写进记录 targets：还原批次时不用重放全部记录，也不丢泄漏名单
      if (klingSessionRef.current) {
        rec.targets.klingSession = JSON.stringify(klingSessionRef.current)
        rec.targets.klingSessionAt = Date.now()
      }
    }
    c.status = videoCaseStatus(rec)
    c.result = rec
    await persistRecord(rec)
    setCases([...casesRef.current])
  }

  const resetRun = () => {
    setCases(cs => cs.map(c => ({ ...c, status: 'idle' as const, result: null, editedPreview: klingIsDeleteKind(c.kind) ? null : c.editedPreview })))
    currentRunIdRef.current = null
    assetsRef.current = { groupId: null }
    omniSessionRef.current = { lastInteractionId: null }
    seedanceSessionRef.current = { draft: null }
    minimaxSessionRef.current = null
    klingSessionRef.current = null
    omniMediaCacheRef.current = new Map()
    revokeOmniBlobs()
    setRestoredFrom(null)
  }

  const runList = async (list: VideoCase[]) => {
    if (running) { toastShow('已有运行中'); return }
    // 新一批 runId：所有删除用例的手改预览都不能带着上一批会话的 id 一起跑（不只本次勾选的）
    videoClearKlingDeleteEdits(casesRef.current)
    const ordered = videoRetrySort(list)
    setCases(cs => [...cs])
    setRunning(true)
    currentRunIdRef.current = videoUid()
    assetsRef.current = { groupId: null }
    omniSessionRef.current = { lastInteractionId: null }
    seedanceSessionRef.current = { draft: null }
    minimaxSessionRef.current = null
    klingSessionRef.current = null
    setRestoredFrom(null)
    stopRef.current = false
    try {
      await runPool(ordered, {
        limit: concurrency,
        deps: videoScheduleDeps(ordered, { materials: apiType === 'seedance' && testMaterials }),
        shouldStop: () => stopRef.current,
        run: async (c) => { try { await runCase(c, { concurrency }) } catch { /* continue */ } },
      })
    } finally {
      setRunning(false)
      stopRef.current = false
    }
    toastShow('批量测试结束')
  }

  /** 只重跑已勾选的请求失败用例，留在当前批：能查的只查，其余整单重提 */
  const runErrorRetries = async () => {
    if (running) { toastShow('已有运行中'); return }
    const list = videoRetryWithCleanup(videoRetryTargets(casesRef.current), casesRef.current)
    if (!list.length) { toastShow('请先勾选请求失败的用例'); return }
    setRunning(true)
    stopRef.current = false
    try {
      await runPool(list, {
        limit: concurrency,
        deps: videoScheduleDeps(list, { materials: apiType === 'seedance' && testMaterials }),
        shouldStop: () => stopRef.current,
        run: async (c) => {
          try {
            if (c.result && videoRetryAction(c.result) === 'requery') await requeryRecord(c.result)
            else await runCase(c, { concurrency })
          } catch { /* continue */ }
        },
      })
    } finally {
      setRunning(false)
      stopRef.current = false
    }
    toastShow('错误重试结束')
  }

  const requestStop = () => {
    stopRef.current = true
    for (const id of requeryingRef.current) requeryCancelRef.current.add(id)
    toastShow(concurrency > 1 ? '不再派发新用例，进行中的轮询会立即停止' : '将在当前用例结束后停止')
  }

  const selCases = cases.filter(c => c.selected)
  const selAll = cases.length > 0 && cases.every(c => c.selected)
  const doneCount = cases.filter(c => c.status === 'pass' || c.status === 'fail' || c.status === 'error').length
  const liveModel = model.trim() || videoDefaultModelFor(apiType)
  const caseExpect = (c: VideoCase) => videoWorkbenchExpect(!!c.result, c.result?.expect, videoExpectFor(c.def, liveModel, apiType))
  const scoredCase = (c: VideoCase) => caseExpect(c) !== 'unverified'
  const passCount = cases.filter(c => c.status === 'pass' && scoredCase(c)).length
  const failCount = cases.filter(c => (c.status === 'fail' || c.status === 'error') && scoredCase(c)).length
  const unverifiedCount = cases.filter(c => c.status !== 'idle' && c.status !== 'running' && !scoredCase(c)).length

  const statusBadge = (c: VideoCase) => {
    if (c.status === 'running') {
      return <Badge><span className="inline-block w-3 h-3 rounded-full border-2 animate-spin align-middle" style={{ borderColor: 'var(--accentSub)', borderTopColor: 'var(--accent)' }} /> 运行中</Badge>
    }
    const negRejected = c.result && videoIsNegative(c.result) && c.result.checks.some(x => VIDEO_NEGATIVE_CHECK_NAMES.includes(x.name) && !x.info && x.pass)
    if (c.status === 'pass' && negRejected) return <Badge color="ok">✓ 已拒绝</Badge>
    if (c.status === 'pass') { const v = c.result ? videoVerdict(c.result.checks) : null; return <Badge color="ok">✓ {v ? v.text : '通过'}</Badge> }
    if (c.status === 'fail') { const v = c.result ? videoVerdict(c.result.checks) : null; return <Badge color="err">✕ {v ? v.text : '未通过'}</Badge> }
    if (c.status === 'error' && c.result && videoIsNegative(c.result)) {
      return videoNegativeOutcome(c.result).produced ? <Badge color="err">✕ 未被拒绝</Badge> : <Badge color="warn">! 请求异常</Badge>
    }
    if (c.status === 'error') return <Badge color="warn">! 请求失败</Badge>
    return <Badge>待运行</Badge>
  }

  const renderChecks = (r: VideoRecord) => (
    <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left" style={{ background: 'var(--s1)', color: 'var(--t3)' }}>
            <th className="px-3 py-2 font-semibold">校验项</th>
            <th className="px-3 py-2 font-semibold">请求</th>
            <th className="px-3 py-2 font-semibold">实际</th>
            <th className="px-3 py-2 font-semibold">结果</th>
          </tr>
        </thead>
        <tbody>
          {r.checks.map((x, i) => (
            <tr key={i} style={{ borderTop: '1px solid var(--border)' }}>
              <td className="px-3 py-2">{x.name}</td>
              <td className="px-3 py-2 font-mono">{String(x.target)}</td>
              <td className="px-3 py-2 font-mono">{String(x.actual)}</td>
              <td className="px-3 py-2">{x.info ? <Badge>信息</Badge> : (x.pass ? <Badge color="ok">通过</Badge> : <Badge color="err">未通过</Badge>)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )

  const renderResultBody = (r: VideoRecord, opts: { defaultOpenReq?: boolean } = {}) => (
    <div className="flex flex-col gap-4">
      {r.checks.length > 0 && (
        <div>
          <p className="text-xs font-semibold mb-1.5" style={{ color: 'var(--t3)', letterSpacing: '0.05em' }}>校验结果</p>
          {renderChecks(r)}
        </div>
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs" style={{ color: 'var(--t2)' }}>
        <span>HTTP <b style={{ color: 'var(--text)' }}>{r.status}</b></span>
        <span>耗时 <b style={{ color: 'var(--text)' }}>{r.durationMs}ms</b></span>
        {r.taskStatus && <span>任务 <b style={{ color: 'var(--text)' }}>{r.taskStatus}</b></span>}
        {r.pollCount > 0 && <span>轮询 <b style={{ color: 'var(--text)' }}>{r.pollCount}</b> 次</span>}
        {r.probe && <span>成片 <b style={{ color: 'var(--text)' }}>{r.probe.w}×{r.probe.h} · {vidFormatDuration(r.probe.duration)}</b></span>}
      </div>
      <div className="inline-flex items-center gap-2 flex-wrap rounded-xl px-3 py-2 text-xs"
        style={{ background: 'var(--warnBg)', border: '1px solid color-mix(in srgb, var(--warn) 40%, transparent)', color: 'var(--warn)' }}>
        x-oneapi-request-id: <span className="font-mono font-bold">{r.reqId ? videoEsc(r.reqId) : '（未在响应头中读取到）'}</span>
      </div>
      {videoCanRequery(r) && (
        <div data-html2canvas-ignore className="flex items-center gap-2 flex-wrap rounded-xl px-3 py-2 text-xs"
          style={{ background: 'var(--accentSub)', border: '1px solid var(--border)', color: 'var(--t2)' }}>
          <span>任务 <span className="font-mono" style={{ color: 'var(--text)' }}>{videoEsc(r.taskId || '')}</span> 尚未拿到终态（任务 id 服务端保留 7 天），可重新查询</span>
          <div className="ml-auto flex gap-2">
            {requeryingIds.has(r.id)
              ? <Btn small variant="danger" onClick={() => cancelRequery(r.id)}>■ 停止查询</Btn>
              : <Btn small variant="accent" onClick={() => requeryRecord(r)}>↻ 重试查询</Btn>}
          </div>
        </div>
      )}
      {requeryingIds.has(r.id) && (
        <div data-html2canvas-ignore className="flex items-center gap-2 text-xs" style={{ color: 'var(--t2)' }}>
          <span className="inline-block w-3 h-3 rounded-full border-2 animate-spin" style={{ borderColor: 'var(--accentSub)', borderTopColor: 'var(--accent)' }} />
          正在查询任务状态…
        </div>
      )}
      {r.error && (videoIsNegative(r) && r.ok ? (
        <div className="rounded-xl px-3 py-2.5 text-xs" style={{ background: 'var(--okBg)', border: '1px solid color-mix(in srgb, var(--ok) 35%, transparent)', color: 'var(--ok)' }}>
          <b>拒绝原因：</b>{videoEsc(r.error)}
        </div>
      ) : (
        <div className="rounded-xl px-3 py-2.5 text-xs" style={{ background: 'var(--errBg)', border: '1px solid color-mix(in srgb, var(--err) 35%, transparent)', color: 'var(--err)' }}>
          <b>错误：</b>{videoEsc(r.error)}
        </div>
      ))}
      {videoCanReprobe(r) && (
        <div data-html2canvas-ignore className="flex items-center gap-2 flex-wrap rounded-xl px-3 py-2 text-xs"
          style={{ background: 'var(--accentSub)', border: '1px solid var(--border)', color: 'var(--t2)' }}>
          <span>{videoHasUsableProbe(r)
            ? '校验未通过。可重新识别成片宽高时长，并按当前规则重算（不重提任务）'
            : '成片地址在，但浏览器没读到宽高时长（TOS 直链有时会被播放器拒，新标签能开）'}</span>
          <div className="ml-auto">
            <Btn small variant="accent" disabled={requeryingIds.has(r.id)} onClick={() => reprobeRecord(r)}>
              {requeryingIds.has(r.id) ? '识别中…' : '↻ 重新识别视频信息'}
            </Btn>
          </div>
        </div>
      )}
      {typeof r.targets.enhancedPrompt === 'string' && r.targets.enhancedPrompt.trim() && (
        <div>
          <p className="text-xs font-semibold mb-1.5" style={{ color: 'var(--t3)', letterSpacing: '0.05em' }}>增强提示词</p>
          <pre data-export-scroll className="p-3 text-[11px] font-mono overflow-auto max-h-[16rem] whitespace-pre-wrap break-all rounded-xl" style={{ color: 'var(--t2)', border: '1px solid var(--border)', background: 'var(--s1)' }}>{r.targets.enhancedPrompt}</pre>
        </div>
      )}
      {r.videoUrl && (
        <div>
          <p className="text-xs font-semibold mb-1.5" style={{ color: 'var(--t3)', letterSpacing: '0.05em' }}>成片（链接约 24h 过期）</p>
          <div className="rounded-xl overflow-hidden cursor-zoom-in" style={{ border: '1px solid var(--border)', background: '#000' }}
            onClick={() => { previewRecRef.current = r; setPreviewUrl(r.videoUrl) }}>
            <video src={r.videoUrl} muted playsInline preload="metadata" referrerPolicy="no-referrer" className="w-full max-h-[260px] object-contain"
              onError={e => { void recoverPlayableVideo(e.currentTarget, videoRemoteSrc(r), r) }}
              onLoadedMetadata={e => { try { e.currentTarget.currentTime = Math.min(0.1, (e.currentTarget.duration || 1) / 2) } catch { /* ignore */ } }} />
          </div>
          <a href={videoDisplayUrl(r) || r.videoUrl} target="_blank" rel="noreferrer" className="text-[11px] font-mono break-all mt-1.5 inline-block" style={{ color: 'var(--accent)' }}>{videoDisplayUrl(r) || r.videoUrl}</a>
        </div>
      )}
      {r.pollLog.length > 0 && (
        <details className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
          <summary className="px-3 py-2 text-xs font-semibold cursor-pointer select-none" style={{ background: 'var(--s1)', color: 'var(--t2)' }}>轮询时间线（{r.pollLog.length}）</summary>
          <pre data-export-scroll className="p-3 text-[11px] font-mono overflow-auto max-h-[16rem] whitespace-pre-wrap" style={{ color: 'var(--t2)' }}>
            {r.pollLog.map(t => `${videoFmtTime(t.at)}  ${t.status}${t.progress ? '  ' + t.progress : ''}`).join('\n')}
          </pre>
        </details>
      )}
      <div className="flex flex-col gap-2">
        {[
          ['响应头', JSON.stringify(r.respHeaders || {}, null, 2), false],
          ['响应体', klingFormatBody(r.rawSnippet || ''), false],
          ['已发送的请求体', r.sentPreview || '', true],
        ].map(([label, body, isReq]) => (
          <details key={label as string} open={isReq ? opts.defaultOpenReq : undefined} className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
            <summary className="px-3 py-2 text-xs font-semibold cursor-pointer select-none" style={{ background: 'var(--s1)', color: 'var(--t2)' }}>{label as string}</summary>
            <pre data-export-scroll className="p-3 text-[11px] font-mono overflow-auto max-h-[32rem] whitespace-pre-wrap break-all leading-relaxed" style={{ color: 'var(--t2)' }}>{videoEsc(body)}</pre>
          </details>
        ))}
      </div>
    </div>
  )

  const renderCaseRow = (c: VideoCase, i: number) => {
    const m = model.trim() || videoDefaultModelFor(apiType)
    const presented = apiType === 'seedance' ? videoSeedanceView(c.def, m) : { name: c.name, desc: c.desc, params: c.def.params }
    const built = apiType === 'google-omni'
      ? omniBuildPlan(c.def, m, prompt, urls, omniSessionRef.current.lastInteractionId)
      : apiType === 'minimax'
        ? minimaxPlanFor(c.def, m, activeChId ?? '', prompt, urls)
        : apiType === 'happywan'
          ? happywanBuildPlan(c.def, m, prompt, urls)
          : apiType === 'kling'
          ? klingIsAssetKind(c.kind)
            ? klingAssetBuildPlan(c.def, m, prompt, urls, klingBoundSession(klingSessionRef.current, activeChId ?? '', currentRunIdRef.current, klingChannelSig(channelsRef.current.find(x => x.id === activeChId) ?? {})))
            : klingBuildPlan(c.def, m, prompt, urls)
          : videoBuildPlan(c.def, m, prompt, urls, testMaterials, assetsRef.current, seedanceSessionRef.current.draft)
    const preview = !c.expanded && apiType === 'google-omni'
      ? ''
      : (c.editedPreview != null ? c.editedPreview : (apiType === 'google-omni' ? omniPreviewBody(built.plan.body) : videoPlanPreview(built.plan)))
    const expect = caseExpect(c)
    const statusColor = c.status === 'running' ? 'var(--accent)' : c.status === 'pass' ? 'var(--ok)' : c.status === 'fail' ? 'var(--err)' : c.status === 'error' ? 'var(--warn)' : 'transparent'
    return (
      <div key={c.id} data-case-name={presented.name} className="rounded-2xl overflow-hidden transition-all duration-150"
        style={{ border: '1px solid var(--border)', borderLeft: `3px solid ${statusColor}`, background: 'var(--bg)', marginBottom: 10, boxShadow: c.status === 'running' ? '0 0 0 3px var(--accentSub)' : 'none' }}>
        <div className="flex items-center gap-3 px-4 py-3 cursor-pointer select-none hover:opacity-90" onClick={() => toggleExpand(c)}>
          <input type="checkbox" className="w-4 h-4 cursor-pointer flex-shrink-0" style={{ accentColor: 'var(--accent)' }} checked={c.selected}
            onChange={e => toggleSel(c, e.target.checked)} onClick={e => e.stopPropagation()} />
          <div className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold flex-shrink-0" style={{ background: 'var(--s1)', color: 'var(--t2)' }}>{i + 1}</div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold flex-wrap" style={{ color: 'var(--text)' }}>
              <span>{presented.name}</span>
              {c.kind.startsWith('material') && <Badge>素材</Badge>}
              {klingIsManagementKind(c.kind) && <Badge>管理</Badge>}
              {expect === 'reject' && <Badge color="warn">预期拒绝</Badge>}
              {expect === 'unsupported' && <Badge>预期不支持</Badge>}
              {expect === 'unverified' && <Badge color="warn">待核实</Badge>}
            </div>
            <div className="text-[11px] truncate" style={{ color: 'var(--t3)' }}>{presented.desc}</div>
          </div>
          <div className="flex-shrink-0">{statusBadge(c)}</div>
          <span className="text-[10px] transition-transform duration-200 flex-shrink-0" style={{ color: 'var(--t3)', transform: c.expanded ? 'rotate(90deg)' : 'none' }}>▶</span>
        </div>
        {c.expanded && (
          <div className="px-4 pb-4 pt-3 border-t flex flex-col gap-3" style={{ borderColor: 'var(--border)', background: 'var(--s1)' }}>
            <p className="text-xs" style={{ color: 'var(--t2)' }}>{presented.desc}</p>
            {built.skipped.length > 0 && (
              <div className="rounded-xl px-3 py-2 text-xs" style={{ background: 'var(--accentSub)', color: 'var(--t2)' }}>
                {built.skipped.join('；')}
              </div>
            )}
            {(apiType === 'minimax' || apiType === 'kling' || apiType === 'happywan') && built.missing && (
              <div className="rounded-xl px-3 py-2 text-xs" style={{ background: 'var(--accentSub)', color: 'var(--t2)' }}>
                {built.missing}
              </div>
            )}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold" style={{ color: 'var(--t3)', letterSpacing: '0.05em' }}>请求预览（可编辑）</span>
                <div className="flex gap-2">
                  <Btn small variant="soft" onClick={() => { c.editedPreview = null; setCases([...cases]) }}>重置为默认</Btn>
                  <Btn small variant="accent" disabled={c.status === 'running'} onClick={() => { c.expanded = true; runCase(c) }}>▶ 运行此用例</Btn>
                </div>
              </div>
              <div className="text-[11px] font-mono mb-1.5" style={{ color: 'var(--t3)' }}>{built.plan.method} {videoCasePreviewPath(apiType, channels.find(x => x.id === activeChId)?.baseUrl ?? '', built.plan.endpoint)}</div>
              {c.kind === 'task-cancel' && (
                <div className="text-[11px] font-mono mb-1.5" style={{ color: 'var(--t3)' }}>
                  随后 POST {videoHappyWanPath(channels.find(x => x.id === activeChId)?.baseUrl ?? '', '/api/v1/tasks/')}{'{task_id}/cancel'}（无请求体）
                </div>
              )}
              <CustomTextarea value={preview} mono rows={Math.min(16, preview.split('\n').length + 1)}
                onChange={v => { c.editedPreview = v; setCases([...cases]) }} />
            </div>
            {c.result && renderResultBody(c.result)}
          </div>
        )}
      </div>
    )
  }

  const restoreBatch = useCallback((batch: VideoBatch) => {
    if (casesRef.current.some(c => c.result) && !window.confirm('当前页已有结果，还原将覆盖工作台，继续？')) return
    const batchApi = videoApiTypeOf(batch.apiType || batch.records[0]?.apiType)
    revokeOmniBlobs()
    omniSessionRef.current = { lastInteractionId: null }
    seedanceSessionRef.current = { draft: null }
    minimaxSessionRef.current = null
    klingSessionRef.current = null
    currentRunIdRef.current = batch.id.startsWith('legacy:') ? null : batch.id
    omniMediaCacheRef.current = new Map()
    assetsRef.current = batchApi === 'seedance' ? videoMaterialAssetsFromRecords(batch.records) : { groupId: null }
    let snapOwner: VideoChannel | null = null
    let snapRec: VideoRecord | null = null
    if (batchApi === 'google-omni') {
      const last = [...batch.records]
        .filter(r => r.ok && r.taskId && (r.expect ?? 'success') === 'success')
        .sort((a, b) => a.time - b.time)
        .at(-1)
      if (last?.taskId) omniSessionRef.current.lastInteractionId = last.taskId
    } else if (batchApi === 'seedance') {
      const draft = [...batch.records].filter(r => r.caseId === 'draft-480p').sort((a, b) => a.time - b.time).at(-1)
      if (draft) rememberSeedanceDraft(draft)
    } else if (batchApi === 'minimax') {
      const srcRec = [...batch.records].filter(r => r.caseId === 'minimax:t2v-768p').sort((a, b) => a.time - b.time).at(-1)
      const owner = srcRec ? channelsRef.current.find(x => x.name === srcRec.channelName) : undefined
      if (srcRec && owner) rememberMinimaxSource(srcRec, owner.id)
    } else if (batchApi === 'kling' && currentRunIdRef.current) {
      const runId: string = currentRunIdRef.current
      // 优先用记录里留下的会话快照还原（最新一条带快照、渠道还在的记录）；
      // 没有快照才按记录重放，且只放和该渠道同渠道的记录，避免跨渠道串资源
      const klingRecs = batch.records.filter(r => videoApiTypeOf(r.apiType) === 'kling')
      let snap: KlingSession | null = null
      // 快照绑定的渠道已被删/重建：不能落到同名渠道上，整段还原放弃（清理随之显示无资源）
      let snapChannelGone = false
      const snapAt = (r: VideoRecord) => (typeof r.targets?.klingSessionAt === 'number' ? r.targets.klingSessionAt : r.time + (r.durationMs || 0))
      // 快照按写入时间（klingSessionAt，缺省退回完成时间）倒序选最新；seq 只在同快照时间且同渠道指纹的快照之间决胜
      const cands: { r: VideoRecord; raw: string; chId: string; sig: string; seq: number; at: number; end: number }[] = []
      for (const r of klingRecs) {
        const raw = typeof r.targets?.klingSession === 'string' ? r.targets.klingSession : ''
        if (!raw) continue
        let chId = ''
        let sig = ''
        let seq = -1
        try {
          const v = JSON.parse(raw)
          chId = typeof v?.channelId === 'string' ? v.channelId : ''
          sig = typeof v?.channelSig === 'string' ? v.channelSig : ''
          seq = typeof v?.seq === 'number' && Number.isFinite(v.seq) ? v.seq : -1
        } catch { /* klingSessionFromSnapshot 会再判 */ }
        cands.push({ r, raw, chId, sig, seq, at: snapAt(r), end: r.time + (r.durationMs || 0) })
      }
      cands.sort((a, b) => {
        if (b.at !== a.at) return b.at - a.at
        // 同一写入时间且同一渠道指纹：seq 先于完成时间决胜（不同渠道的快照 seq 没有可比性）
        if (a.sig === b.sig && b.seq !== a.seq) return b.seq - a.seq
        return b.end - a.end
      })
      for (const { r, raw, chId: snapChId } of cands) {
        if (snapChId && !channelsRef.current.some(x => x.id === snapChId)) { snapChannelGone = true; break }
        // 渠道名可能重复：快照带 channelId 只按 id 找；没带才按渠道名匹配
        const owner = snapChId
          ? channelsRef.current.find(x => x.id === snapChId)
          : channelsRef.current.find(x => x.name === r.channelName)
        if (!owner) continue
        snap = klingSessionFromSnapshot(raw, owner.id, runId)
        // 渠道还在但配置变了（baseUrl/key 对不上快照指纹）或旧快照没指纹：都不绑定、不回放
        if (snap && (!snap.channelSig || snap.channelSig !== klingChannelSig(owner))) { snap = null; snapChannelGone = true; break }
        if (snap) { snapOwner = owner; snapRec = r; break }
      }
      if (snap && snapOwner) {
        let s: KlingSession = snap
        // 快照之后才跑完的记录没有快照字段：同渠道、完成时间在快照之后的按时间补放，资源不丢
        const at = snapRec ? snapAt(snapRec) : 0
        const sig = klingChannelSig(snapOwner)
        for (const r of klingRecs
          .filter(x => x.channelName === snapRec?.channelName && typeof x.targets?.klingSessionAt !== 'number' && x.time + (x.durationMs || 0) > at)
          .sort((a, b) => (a.time + (a.durationMs || 0)) - (b.time + (b.durationMs || 0)))) {
          s = klingSessionApply(s, r, snapOwner.id, runId, sig) ?? s
        }
        klingSessionRef.current = s
      } else if (!snapChannelGone) {
        const anchor = [...klingRecs].sort((a, b) => b.time - a.time).find(r => channelsRef.current.some(x => x.name === r.channelName))
        const ownerCh = anchor ? channelsRef.current.find(x => x.name === anchor.channelName) : undefined
        const ownerId = ownerCh?.id ?? ''
        const sig = klingChannelSig(ownerCh ?? {})
        let s = klingSessionEmpty(ownerId, runId, sig)
        for (const r of klingRecs.filter(r => r.channelName === anchor?.channelName).sort((a, b) => a.time - b.time)) {
          s = klingSessionApply(s, r, ownerId, runId, sig) ?? s
        }
        klingSessionRef.current = s
      }
    }
    const nextCases = videoBuildCases(batchApi === 'seedance' && batch.records.some(r => r.testMaterials), batchApi, batch.models[0] || '')
    videoClearKlingDeleteEdits(nextCases)
    const byName = new Map(batch.records.map(r => [r.caseName, r]))
    const byId = new Map(batch.records.filter(r => r.caseId).map(r => [r.caseId!, r]))
    let restored = 0
    for (const c of nextCases) {
      const hit = byId.get(c.id) || byName.get(c.name)
      if (!hit) continue
      c.result = hit
      c.status = videoClassify(hit) === 'pass' ? 'pass' : videoClassify(hit) === 'fail' ? 'fail' : 'error'
      c.expanded = true
      restored++
    }
    setApiType(batchApi)
    setTestMaterials(batchApi === 'seedance' && batch.records.some(r => r.testMaterials))
    setCases(nextCases)
    casesRef.current = nextCases
    if (batch.models[0]) setModel(batch.models[0])
    // 视频编辑 / 视频延长带自己的提示词，不能拿来覆盖左栏
    const ownPrompt = (r: VideoRecord) => nextCases.some(c => (c.id === r.caseId || c.name === r.caseName) && c.def.prompt)
    const generic = batch.records.find(r => r.prompt && !ownPrompt(r))
    if (generic?.prompt) setPrompt(generic.prompt)
    const ch = snapOwner ?? channelsRef.current.find(x => x.name === batch.channelName)
    if (ch) setActiveChId(ch.id)
    setRestoredFrom({ time: batch.endAt, count: restored })
    setPane('test')
    toastShow(`已还原 ${videoFmtTime(batch.endAt).slice(11, 16)} 那一轮（${restored} 条）` + (ch ? '' : ' · 未找到同名渠道，请手动选择'))
  }, [])

  const clearAllHistory = () => {
    if (!window.confirm('清空全部历史记录？')) return
    setHistory([]); historyDbClear('videotest').catch(() => {}); toastShow('已清空')
  }
  const deleteHistOne = (id: string) => {
    setHistory(prev => prev.filter(r => r.id !== id))
    historyDbDeleteOne('videotest', id).catch(() => {})
  }
  const deleteHistBatch = (b: VideoBatch) => {
    if (!window.confirm(`删除本批 ${b.records.length} 条记录？`)) return
    const ids = b.records.map(r => r.id)
    setHistory(prev => prev.filter(r => !ids.includes(r.id)))
    historyDbDeleteMany('videotest', ids).catch(() => {})
  }

  const leftPanel = (
    <div className="w-[340px] flex-shrink-0 overflow-y-auto p-5 flex flex-col gap-4">
      <Card>
        <p className="text-sm font-bold mb-3" style={{ color: 'var(--text)' }}>本次测试配置 <span className="text-xs font-normal" style={{ color: 'var(--t3)' }}>{VIDEO_API_TYPE_LABEL[apiType]}</span></p>
        <div className="flex flex-col gap-3">
          <div>
            <Label className="block mb-1.5">使用渠道</Label>
            <CustomSelect value={activeChId ?? ''} onChange={v => setActiveChId(v)} options={channels.map(c => ({ value: c.id, label: c.name }))} />
            {channels.length === 0 && <p className="text-xs mt-1.5" style={{ color: 'var(--warn)' }}>⚠ 请先到「渠道管理」标签页添加渠道。</p>}
          </div>
          <div>
            <Label className="block mb-1.5">接口类型</Label>
            <CustomSelect value={apiType} onChange={v => switchApiType(v as VideoApiType)} options={[
              { value: 'seedance', label: 'Seedance 火山原生' },
              { value: 'google-omni', label: 'Google Omni' },
              { value: 'minimax', label: 'MiniMax-H3' },
              { value: 'kling', label: 'Kling 4.0' },
              { value: 'happywan', label: 'HappyWan' },
            ]} />
          </div>
          <div>
            <Label className="block mb-1.5">模型编码</Label>
            <EditableSelect value={model} onChange={setModel} options={apiType === 'google-omni' ? OMNI_MODEL_OPTIONS : apiType === 'minimax' ? MINIMAX_MODEL_OPTIONS : apiType === 'kling' ? KLING_MODEL_OPTIONS : apiType === 'happywan' ? HAPPYWAN_MODEL_OPTIONS : VIDEO_MODEL_OPTIONS} placeholder={videoDefaultModelFor(apiType)} />
          </div>
          <div>
            <Label className="block mb-1.5">提示词</Label>
            <CustomTextarea value={prompt} onChange={setPrompt} rows={3} placeholder={VIDEO_DEFAULT_PROMPT} />
          </div>
          {apiType === 'seedance' && (
            <>
              <Toggle value={testMaterials} onChange={setTestMaterials} label="测试素材库" />
              <p className="text-[11px] -mt-1" style={{ color: 'var(--t3)' }}>开启后先登记素材，媒体用例改写成 asset://；关闭则直接用下方 https 地址。</p>
            </>
          )}
        </div>
      </Card>
      <Card>
        <p className="text-sm font-bold mb-3" style={{ color: 'var(--text)' }}>素材 URL <span className="text-xs font-normal" style={{ color: 'var(--t3)' }}>可改，空值则跳过该角色</span></p>
        <p className="text-[11px] mb-3 -mt-1.5" style={{ color: 'var(--t3)' }}>
          {apiType === 'google-omni'
            ? 'Omni 由浏览器 fetch 成 base64 再发送，链接必须允许 CORS。默认用 picsum / MDN。名人照仍是 Wikimedia，读失败记请求异常。'
            : apiType === 'minimax'
              ? '默认仍是火山方舟官方文档的示例素材。链接由网关或 MiniMax 服务端拉取，需公网可匿名访问。参考图张数用例只重复左栏参考图；图+视频+音频那条三个都要有。缺了不发送。'
              : apiType === 'kling'
                ? '首帧、尾帧、参考图、参考视频。中间帧复用参考图；全能参考里参考视频会同时当作特征视频和待编辑视频。默认仍是火山方舟示例，由可灵或网关的服务器拉取。空了不发送。'
                : apiType === 'happywan'
                  ? '默认仍是火山方舟示例。链接由网关或 HappyWan 服务端拉取，需公网可匿名访问。首帧、尾帧、参考图、参考视频、参考音频按用例取用，缺了不发送，不退化成文生。'
                  : '默认是火山方舟官方文档的示例素材。链接由网关服务端拉取：需公网可匿名访问（Wikimedia 等对非浏览器 UA / 数据中心 IP 会 403、429），图片宽高 ≥300px、宽高比 0.4~2.5。'}
        </p>
        <div className="flex flex-col gap-3">
          <div data-testid="videotest-first-frame">
            <Label className="block mb-1.5">首帧</Label>
            <CustomInput value={urls.firstFrame} onChange={v => setUrls(u => ({ ...u, firstFrame: v }))} placeholder="https://…" />
          </div>
          <div data-testid="videotest-last-frame">
            <Label className="block mb-1.5">尾帧</Label>
            <CustomInput value={urls.lastFrame} onChange={v => setUrls(u => ({ ...u, lastFrame: v }))} placeholder="https://…" />
          </div>
          <div data-testid="videotest-ref-image">
            <Label className="block mb-1.5">参考图</Label>
            <CustomInput value={urls.refImage} onChange={v => setUrls(u => ({ ...u, refImage: v }))} placeholder="https://…" />
          </div>
          <div data-testid="videotest-ref-video">
            <Label className="block mb-1.5">参考视频</Label>
            <CustomInput value={urls.refVideo} onChange={v => setUrls(u => ({ ...u, refVideo: v }))} placeholder="https://…" onBlur={probeRefVideo} />
            <div className="flex gap-2 mt-1.5">
              <Btn small variant="soft" onClick={probeRefVideo}>探测元数据</Btn>
            </div>
            {refVideoMeta && (
              <p className="text-[11px] mt-1.5 font-mono" style={{ color: 'var(--t2)' }}>
                {refVideoMeta.w}×{refVideoMeta.h} · {vidFormatDuration(refVideoMeta.duration)} · {vidAspectRatio(refVideoMeta.w, refVideoMeta.h)}
              </p>
            )}
            {refVideoErr && <p className="text-[11px] mt-1.5" style={{ color: 'var(--err)' }}>{refVideoErr}</p>}
            {urls.refVideo.trim() && (
              <video src={urls.refVideo.trim()} muted playsInline preload="metadata" referrerPolicy="no-referrer" className="mt-2 w-full rounded-lg max-h-28 object-contain" style={{ background: '#000', border: '1px solid var(--border)' }}
                onError={e => { void recoverPlayableVideo(e.currentTarget, urls.refVideo.trim()) }} />
            )}
          </div>
          {(apiType === 'seedance' || apiType === 'minimax' || apiType === 'happywan') && (
          <div data-testid="videotest-ref-audio">
            <Label className="block mb-1.5">参考音频</Label>
            <CustomInput value={urls.refAudio} onChange={v => setUrls(u => ({ ...u, refAudio: v }))} placeholder="https://…" />
          </div>
          )}
          {apiType !== 'minimax' && apiType !== 'kling' && apiType !== 'happywan' && (
          <div data-testid="videotest-sensitive-face" className="pt-3" style={{ borderTop: '1px solid var(--border)' }}>
            <Label className="block mb-1.5">敏感人像</Label>
            <CustomInput value={urls.sensitiveFace} onChange={v => setUrls(u => ({ ...u, sensitiveFace: v }))} placeholder="https://…（名人 / 真人正脸）" />
            <p className="text-[11px] mt-1.5" style={{ color: 'var(--t3)' }}>{apiType === 'google-omni' ? '只给「Omni · 拒绝名人图」用。默认 Wikimedia 对 fetch 常无 CORS，读失败记请求异常、不算已拒绝，可换成能被页面 fetch 的链接。' : '只给「拒绝 · 名人首帧」用，始终 https 直链、不登记进素材库；默认是 Wikimedia 上的赵丽颖发布会照。'}</p>
          </div>
          )}
        </div>
      </Card>
      {apiType === 'kling' && (
        <Card>
          <p className="text-sm font-bold mb-3" style={{ color: 'var(--text)' }}>主体 / 音色素材 <span className="text-xs font-normal" style={{ color: 'var(--t3)' }}>仅 Kling，空值则不发送依赖它的用例</span></p>
          <p className="text-[11px] mb-3 -mt-1.5" style={{ color: 'var(--t3)' }}>
            主体正面 / 侧面 / 背面给「主体 · 多图」，refer 至少 1 张；人像三个槽位给「主体 · 多图 · 绑音色」，默认空；主体视频给「主体 · 视频」；音色音频给音色创建与超名拒绝用例。链接由可灵服务端拉取，需公网可匿名访问。
          </p>
          <div className="flex flex-col gap-3">
            <div data-testid="videotest-kling-element-front">
              <Label className="block mb-1.5">主体正面</Label>
              <CustomInput value={urls.elementFront} onChange={v => setUrls(u => ({ ...u, elementFront: v }))} placeholder="https://…" />
            </div>
            <div data-testid="videotest-kling-element-side">
              <Label className="block mb-1.5">主体侧面</Label>
              <CustomInput value={urls.elementSide} onChange={v => setUrls(u => ({ ...u, elementSide: v }))} placeholder="https://…" />
            </div>
            <div data-testid="videotest-kling-element-back">
              <Label className="block mb-1.5">主体背面</Label>
              <CustomInput value={urls.elementBack} onChange={v => setUrls(u => ({ ...u, elementBack: v }))} placeholder="https://…" />
            </div>
            <div data-testid="videotest-kling-person-front">
              <Label className="block mb-1.5">人像正面</Label>
              <CustomInput value={urls.personFront} onChange={v => setUrls(u => ({ ...u, personFront: v }))} placeholder="https://…（默认空）" />
            </div>
            <div data-testid="videotest-kling-person-other1">
              <Label className="block mb-1.5">人像其他角度 1</Label>
              <CustomInput value={urls.personOther1} onChange={v => setUrls(u => ({ ...u, personOther1: v }))} placeholder="https://…（默认空）" />
            </div>
            <div data-testid="videotest-kling-person-other2">
              <Label className="block mb-1.5">人像其他角度 2</Label>
              <CustomInput value={urls.personOther2} onChange={v => setUrls(u => ({ ...u, personOther2: v }))} placeholder="https://…（默认空）" />
            </div>
            <div data-testid="videotest-kling-element-video">
              <Label className="block mb-1.5">主体视频</Label>
              <CustomInput value={urls.elementVideo} onChange={v => setUrls(u => ({ ...u, elementVideo: v }))} placeholder="https://…" />
            </div>
            <div data-testid="videotest-kling-voice-audio">
              <Label className="block mb-1.5">音色音频</Label>
              <CustomInput value={urls.voiceAudio} onChange={v => setUrls(u => ({ ...u, voiceAudio: v }))} placeholder="https://…" />
            </div>
          </div>
        </Card>
      )}
    </div>
  )

  const renderTestPane = () => (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex items-center gap-2 mb-3">
          <p className="text-sm font-bold" style={{ color: 'var(--text)' }}>测试用例</p>
          <span className="inline-flex items-center justify-center rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: 'var(--accentSub)', color: 'var(--accent)' }}>{cases.length}</span>
          <span className="text-xs" style={{ color: 'var(--t3)' }}>· {VIDEO_API_TYPE_LABEL[apiType]} · {apiType === 'seedance' && testMaterials ? '含素材库' : '仅生视频'}</span>
        </div>
        {restoredFrom && (
          <div className="flex items-center gap-2 flex-wrap rounded-xl px-3 py-2.5 mb-3 text-xs" data-testid="videotest-restored-note"
            style={{ background: 'var(--accentSub)', border: '1px solid var(--border)', color: 'var(--t2)' }}>
            <span>当前是 <b style={{ color: 'var(--text)' }}>{videoFmtTime(restoredFrom.time)}</b> 那一轮的历史结果（{restoredFrom.count} 条）· {apiType === 'google-omni' ? '成片 blob 刷新即失效，历史不落盘整段视频' : '成片只留 URL/封面，TOS 可能过期'}</span>
            <div className="ml-auto"><Btn small variant="ghost" onClick={resetRun}>清除</Btn></div>
          </div>
        )}
        <div className="flex items-center gap-2.5 flex-wrap rounded-xl px-3 py-2.5 mb-3" style={{ background: 'var(--s1)', border: '1px solid var(--border)' }}>
          <label className="flex items-center gap-1.5 text-xs cursor-pointer select-none" style={{ color: 'var(--t2)' }}>
            <input type="checkbox" className="w-4 h-4 cursor-pointer" style={{ accentColor: 'var(--accent)' }} checked={selAll} onChange={e => toggleSelAll(e.target.checked)} />
            全选
          </label>
          <div className="flex items-center gap-1.5 text-xs select-none" style={{ color: 'var(--t2)' }}>
            并发
            <span className="w-24 inline-flex"><CustomSelect value={String(concurrency)} onChange={v => setConcurrency(clampConcurrency(v))} disabled={running} options={[{ value: '1', label: '串行' }, ...[2, 3, 4, 5, 6].map(n => ({ value: String(n), label: `并发 ${n}` }))]} /></span>
          </div>
          <Btn small variant="primary" disabled={running} onClick={() => runList(cases.slice())}>▶ 全部运行</Btn>
          <Btn small variant="soft" disabled={running} onClick={() => { if (!selCases.length) { toastShow('请先选择用例'); return } runList(selCases.slice()) }}>▶ 运行选中</Btn>
          <Btn small variant="soft" disabled={running} onClick={() => runErrorRetries()}>↻ 重试错误</Btn>
          <Btn small variant="soft" disabled={running} onClick={async () => {
            const next = cases.find(c => c.selected && c.status === 'idle')
            if (!next) { toastShow('没有更多待运行的选中用例'); return }
            await runCase(next)
          }}>→ 逐个：运行下一个</Btn>
          <Btn small variant="ghost" disabled={running} onClick={resetRun}>↺ 重置状态</Btn>
          <Btn small variant="danger" disabled={!running} onClick={requestStop}>■ 停止</Btn>
          <Btn small variant="soft" disabled={exportBusy || !cases.some(c => c.selected && c.result)}
            title="只导出已勾选且有结果的用例"
            onClick={() => setExportJob(cases.filter(c => c.selected && c.result).map(c => c.result!))}>导出 HTML</Btn>
          <div className="flex-1 min-w-40 h-2 rounded-full overflow-hidden" style={{ background: 'var(--s2)' }}>
            <div className="h-full rounded-full transition-all duration-300" style={{ background: 'var(--accent)', width: (cases.length ? (doneCount / cases.length * 100) : 0) + '%' }} />
          </div>
          <span className="text-xs whitespace-nowrap" style={{ color: 'var(--t2)' }}>
            已选 <b style={{ color: 'var(--text)' }}>{selCases.length}</b> / 已完成 <b style={{ color: 'var(--text)' }}>{doneCount}</b> · 通过 <b style={{ color: 'var(--ok)' }}>{passCount}</b> · 未通过 <b style={{ color: failCount ? 'var(--err)' : 'var(--t2)' }}>{failCount}</b>{unverifiedCount > 0 ? <> · 待核实 <b style={{ color: 'var(--t2)' }}>{unverifiedCount}</b></> : null}
          </span>
        </div>
        <div className="flex flex-col">
          {cases.map((c, i) => renderCaseRow(c, i))}
        </div>
      </Card>
    </div>
  )

  return (
    <div className="h-full flex" style={{ background: 'transparent' }}>
      {leftPanel}
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="glass flex items-center px-6 py-3 flex-shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
          <SegmentedControl value={pane} onChange={v => setPane(v as 'test' | 'channels' | 'history')} options={[
            { value: 'test', label: '批量测试' },
            { value: 'channels', label: '渠道管理' },
            { value: 'history', label: `历史记录 (${history.length})` },
          ]} />
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          {pane === 'test' && renderTestPane()}
          {pane === 'channels' && (
            <VideoChannelsPane
              channels={channels} activeChId={activeChId} chForm={chForm} editingChId={editingChId} apiType={apiType}
              onSetActive={setActiveChId} onEdit={editChannel} onCopy={copyChannel} onDelete={delChannel}
              onSave={saveChannel} onChFormChange={setChForm} onClearForm={clearChForm}
            />
          )}
          {pane === 'history' && (
            <VideoHistoryPane
              history={history} channels={channels} exportBusy={exportBusy} requeryingIds={requeryingIds}
              fChannel={fChannel} fModel={fModel} fResult={fResult} onRequery={requeryRecord}
              onReprobe={reprobeRecord} onReprobeBatch={reprobeBatch}
              onFChannel={setFChannel} onFModel={setFModel} onFResult={setFResult}
              onStartExport={setExportJob}
              onClearAll={clearAllHistory} onDetail={setDetailRec} onDeleteOne={deleteHistOne}
              onRestore={restoreBatch} onDeleteBatch={deleteHistBatch}
            />
          )}
        </div>
      </div>

      {detailRec && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto p-8" style={{ background: 'rgba(0,0,0,0.4)' }} onClick={() => setDetailRec(null)}>
          <div className="floating-material w-full max-w-3xl rounded-2xl ia-card-enter" style={{ background: 'var(--bg)', boxShadow: 'var(--shadowMd)', border: '1px solid var(--border)', maxHeight: '82vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 sticky top-0" style={{ borderBottom: '1px solid var(--border)', background: 'var(--bg)' }}>
              <p className="text-base font-bold" style={{ color: 'var(--text)' }}>测试记录详情</p>
              <div className="flex items-center gap-2">
                {videoCanRequery(detailRec) && (
                  <Btn small variant="accent" disabled={requeryingIds.has(detailRec.id)} onClick={() => requeryRecord(detailRec)}>
                    {requeryingIds.has(detailRec.id) ? '查询中…' : '↻ 重试查询'}
                  </Btn>
                )}
                {videoCanReprobe(detailRec) && (
                  <Btn small variant="accent" disabled={requeryingIds.has(detailRec.id)} onClick={() => reprobeRecord(detailRec)}>
                    {requeryingIds.has(detailRec.id) ? '识别中…' : '↻ 重新识别视频信息'}
                  </Btn>
                )}
                <Btn small variant="soft" disabled={exportBusy} onClick={() => setExportJob([detailRec])}>导出 HTML</Btn>
                <button onClick={() => setDetailRec(null)} className="w-8 h-8 rounded-lg border-0 cursor-pointer text-lg flex items-center justify-center" style={{ color: 'var(--t3)', background: 'transparent' }}>×</button>
              </div>
            </div>
            <div className="p-5">
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs mb-4" style={{ color: 'var(--t2)' }}>
                <span>用例 <b style={{ color: 'var(--text)' }}>{videoEsc(detailRec.caseName)}</b></span>
                <span>模型 <b style={{ color: 'var(--text)' }}>{videoEsc(detailRec.model)}</b></span>
                <span>渠道 <b style={{ color: 'var(--text)' }}>{videoEsc(detailRec.channelName)}</b></span>
                {(detailRec.concurrency ?? 1) > 1 && <span>并发 <b style={{ color: 'var(--text)' }}>{detailRec.concurrency}</b></span>}
                <span>时间 <b style={{ color: 'var(--text)' }}>{videoFmtTime(detailRec.time)}</b></span>
              </div>
              {renderResultBody(detailRec, { defaultOpenReq: true })}
            </div>
          </div>
        </div>
      )}

      {exportJob && (
        <div className="fixed inset-0 z-[200] flex flex-col items-center overflow-auto p-8" style={{ background: 'rgba(0,0,0,0.6)' }}>
          <div className="sticky top-0 mb-3">
            <span className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold" style={{ background: 'var(--bg)', color: 'var(--text)', boxShadow: 'var(--shadowMd)' }}>
              {exportBusy ? '⏳ 正在生成导出文件…' : '导出预览'}
            </span>
          </div>
          <div className="w-full flex justify-center" style={{ minWidth: 960 }}>
            <VideoReportView rootRef={reportRootRef} records={exportJob} renderDetail={r => renderResultBody(r)} />
          </div>
        </div>
      )}

      {previewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 ia-lightbox-enter"
          style={{ background: 'color-mix(in srgb, var(--bg) 85%, transparent)', backdropFilter: 'blur(8px)' }}
          onClick={e => { if (e.target === e.currentTarget) { previewRecRef.current = null; setPreviewUrl(null) } }}
        >
          <div className="max-w-4xl w-full flex flex-col gap-3">
            <div className="flex items-center justify-end"><Btn small variant="soft" onClick={() => { previewRecRef.current = null; setPreviewUrl(null) }}>关闭 ✕</Btn></div>
            <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)', background: '#000' }}>
              <video src={previewUrl} controls autoPlay referrerPolicy="no-referrer" className="max-w-full max-h-[72vh] mx-auto block"
                onError={e => { void recoverPlayableVideo(e.currentTarget, previewUrl, previewRecRef.current) }} />
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] rounded-xl px-4 py-2 text-sm ia-toast-in"
          style={{ background: 'var(--text)', color: 'var(--bg)', boxShadow: 'var(--shadowMd)' }}>
          {toast}
        </div>
      )}
    </div>
  )
}

export default VideoApiTestTool
