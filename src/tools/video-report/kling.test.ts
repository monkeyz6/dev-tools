import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { videoBuildReportSummary } from './summary.ts'
import { videoApiTypeOf } from './types.ts'
import type { VideoRecord } from './types.ts'
import {
  KLING_CASE_DEFS, KLING_DEFAULT_MODEL, KLING_EXTERNAL_TASK_PLACEHOLDER,
  klingBuildChecks, klingBuildPlan, klingBusinessCode, klingBusinessRejected, klingCapabilityHint, klingCaseDefsFor, klingCreateEndpoint, klingExpect,
  klingExtractExternalId, klingExtractRequestId, klingExtractStatus, klingExtractTaskId, klingExtractUsage, klingExtractVideoOutputId, klingExtractVideoUrl, klingExtractWatermarkUrl,
  klingFlashHides, klingFormatTaskError, klingIsFlash, klingMatchExternalQuery, klingNewExternalTaskId, klingQueryEndpoint, klingReadTaskList, klingStampExternalTaskId,
  videoIsKlingPreset, videoKlingPath, videoKlingUrl, videoLooksLikeKlingModel,
} from './kling.ts'
import { klingParseJson } from './kling-assets.ts'

const urls = {
  firstFrame: 'https://img.example/first.jpg',
  lastFrame: 'https://img.example/last.jpg',
  refImage: 'https://img.example/ref.jpg',
  refVideo: 'https://cdn.example/ref.mp4',
}

const def = (id: string) => {
  const found = KLING_CASE_DEFS.find(item => item.id === id)
  assert.ok(found, `缺少用例 ${id}`)
  return found!
}

function rec(partial: Partial<VideoRecord>): VideoRecord {
  return {
    id: 'r', time: 0, caseName: 'n', caseDesc: '', channelName: 'c', model: 'kling-4.0', prompt: '海浪',
    apiType: 'kling', kind: 't2v', caseId: 'kling:t2v-720p', expect: 'success', testMaterials: false,
    targets: { resolution: '720p', ratio: '16:9', duration: 5 }, skippedRoles: [],
    status: 200, respHeaders: {}, reqId: '', sentPreview: '', ok: true, error: null, rawSnippet: '',
    taskId: '1', taskStatus: 'succeeded', pollCount: 1, videoUrl: 'https://cdn.example/a.mp4',
    probe: { w: 1280, h: 720, duration: 5.2 }, usage: null, durationMs: 1, checks: [], pollLog: [],
    ...partial,
  }
}

describe('videoKlingUrl', () => {
  it('oinone 和 ainowork 加一次 /kling，官方主机不加', () => {
    const ep = klingCreateEndpoint('t2v', 'kling-4.0')
    assert.equal(videoKlingUrl('https://api.oinone.top', ep), 'https://api.oinone.top/kling/text-to-video/kling-4.0')
    assert.equal(videoKlingUrl('https://hk.ainowork.ai/', ep), 'https://hk.ainowork.ai/kling/text-to-video/kling-4.0')
    assert.equal(videoKlingUrl('https://api.ainowork.ai', ep), 'https://api.ainowork.ai/kling/text-to-video/kling-4.0')
    assert.equal(
      videoKlingUrl('https://api-singapore.klingai.com', ep),
      'https://api-singapore.klingai.com/text-to-video/kling-4.0',
    )
    assert.equal(videoKlingUrl('https://api-singapore.klingai.com', ep).includes('/kling/'), false)
  })

  it('已有 /kling 段不再加，klingai 主机名和 /klingai 路径不算', () => {
    const ep = klingCreateEndpoint('i2v', 'kling-4.0-flash')
    assert.equal(
      videoKlingUrl('https://api.oinone.top/kling', ep),
      'https://api.oinone.top/kling/image-to-video/kling-4.0-flash',
    )
    assert.equal(
      videoKlingUrl('https://api.ainowork.ai/kling/', ep),
      'https://api.ainowork.ai/kling/image-to-video/kling-4.0-flash',
    )
    assert.equal(
      videoKlingUrl('https://gateway.ainowork.com/foo/kling/bar', klingQueryEndpoint('task a/b')),
      'https://gateway.ainowork.com/foo/kling/bar/tasks?task_ids=task%20a%2Fb',
    )
    assert.equal(
      videoKlingUrl('https://api.oinone.top/klingai', klingCreateEndpoint('t2v', 'kling-4.0')),
      'https://api.oinone.top/klingai/kling/text-to-video/kling-4.0',
    )
  })

  it('不插入 /byteplus，预览路径带上实际前缀', () => {
    const ep = klingCreateEndpoint('t2v', 'Kling-4.0')
    const full = videoKlingUrl('https://hk.ainowork.ai', ep)
    assert.equal(full.includes('/byteplus'), false)
    assert.equal(full.endsWith('/text-to-video/Kling-4.0'), true)
    assert.equal(videoKlingPath('https://hk.ainowork.ai', ep), '/kling/text-to-video/Kling-4.0')
    assert.equal(videoKlingPath('https://api-singapore.klingai.com', ep), '/text-to-video/Kling-4.0')
  })
})

describe('kling 用例与期望', () => {
  it('出片用例和三条拒绝分开，路径按文生 / 图生 / 全能参考', () => {
    assert.deepEqual(KLING_CASE_DEFS.map(item => item.id), [
      'kling:voice-create', 'kling:voice-list', 'kling:voice-presets',
      'kling:element-image', 'kling:element-image-voice', 'kling:element-video', 'kling:element-list', 'kling:element-presets',
      'kling:t2v-720p', 'kling:i2v-first', 'kling:t2v-1080p', 'kling:i2v-frames', 'kling:t2v-21s',
      'kling:t2v-9x16', 'kling:t2v-default-duration', 'kling:omni', 'kling:t2v-4k',
      'kling:omni-element', 'kling:omni-element-voice', 'kling:omni-element-video', 'kling:omni-voice', 'kling:omni-preset-voice',
      'kling:reject-8k', 'kling:reject-31s', 'kling:reject-2s',
      'kling:reject-voice-both', 'kling:reject-voice-none', 'kling:reject-voice-4.0-video', 'kling:reject-voice-name',
      'kling:reject-element-name', 'kling:reject-element-desc', 'kling:reject-element-nolist', 'kling:reject-element-4refs',
      'kling:reject-omni-original-voice',
      'kling:delete-elements', 'kling:delete-voices',
    ])
    const t2v = klingBuildPlan(def('kling:t2v-720p'), 'kling-4.0', '海浪', urls)
    assert.equal(t2v.missing, null)
    assert.equal(t2v.plan.endpoint, '/text-to-video/kling-4.0')
    assert.deepEqual(t2v.plan.body, {
      prompt: '海浪',
      settings: { resolution: '720p', aspect_ratio: '16:9', duration: 5 },
      options: {
        external_task_id: KLING_EXTERNAL_TASK_PLACEHOLDER,
        watermark_info: { enabled: true },
      },
    })

    const first = klingBuildPlan(def('kling:i2v-first'), 'kling-4.0', '海浪', urls)
    assert.equal(first.plan.endpoint, '/image-to-video/kling-4.0')
    assert.deepEqual(first.plan.body, {
      contents: [
        { type: 'prompt', text: '海浪' },
        { type: 'first_frame', url: urls.firstFrame, id: 'image_1' },
      ],
      settings: { resolution: '720p', duration: 5 },
    })
    assert.equal(JSON.stringify(first.plan.body).includes('aspect_ratio'), false)
    assert.equal(first.targets.ratio, undefined)

    const frames = klingBuildPlan(def('kling:i2v-frames'), 'kling-4.0', '海浪', urls)
    assert.deepEqual((frames.plan.body.contents as any[]).map(item => item.type), ['prompt', 'first_frame', 'middle_frame', 'last_frame'])
    assert.equal((frames.plan.body.contents as any[])[2].url, urls.refImage)

    const long = klingBuildPlan(def('kling:t2v-21s'), 'kling-4.0', '海浪', urls)
    assert.equal((long.plan.body.settings as { duration: number }).duration, 21)
    assert.equal((long.plan.body.settings as { resolution: string }).resolution, '720p')

    const vertical = klingBuildPlan(def('kling:t2v-9x16'), 'kling-4.0', '海浪', urls)
    assert.equal((vertical.plan.body.settings as { aspect_ratio: string }).aspect_ratio, '9:16')
    assert.equal((vertical.plan.body.settings as { duration: number }).duration, 3)

    const omitted = klingBuildPlan(def('kling:t2v-default-duration'), 'kling-4.0', '海浪', urls)
    assert.equal('duration' in (omitted.plan.body.settings as object), false)
    assert.equal(omitted.targets.duration, 10)

    const omni = klingBuildPlan(def('kling:omni'), 'kling-4.0', '海浪', urls)
    assert.equal(omni.plan.endpoint, '/omni-video/kling-4.0')
    assert.deepEqual((omni.plan.body.contents as any[]).map(item => item.type), ['prompt', 'feature_video', 'base_video', 'refer_image'])
    assert.equal((omni.plan.body.settings as { audio: string }).audio, 'original')
    assert.equal((omni.plan.body.settings as { aspect_ratio: string }).aspect_ratio, 'adaptive')
    assert.equal(omni.targets.ratio, undefined)

    const t4k = klingBuildPlan(def('kling:t2v-4k'), 'kling-4.0', '海浪', urls)
    assert.equal((t4k.plan.body.settings as { resolution: string }).resolution, '4k')
    assert.equal((t4k.plan.body.settings as { duration: number }).duration, 5)
    const reject8k = klingBuildPlan(def('kling:reject-8k'), 'kling-4.0', '海浪', urls)
    assert.equal((reject8k.plan.body.settings as { resolution: string }).resolution, '8k')
    assert.equal((reject8k.plan.body.settings as { duration: number }).duration, 5)
    const reject31 = klingBuildPlan(def('kling:reject-31s'), 'kling-4.0', '海浪', urls)
    assert.equal((reject31.plan.body.settings as { duration: number }).duration, 31)
    assert.equal((reject31.plan.body.settings as { resolution: string }).resolution, '720p')
    const reject2 = klingBuildPlan(def('kling:reject-2s'), 'kling-4.0', '海浪', urls)
    assert.equal((reject2.plan.body.settings as { duration: number }).duration, 2)
  })

  it('缺素材不发送，也不退化', () => {
    const noFirst = klingBuildPlan(def('kling:i2v-first'), 'kling-4.0', '海浪', { firstFrame: '  ', lastFrame: urls.lastFrame })
    assert.match(noFirst.missing || '', /首帧/)
    const onlyFirst = klingBuildPlan(def('kling:i2v-frames'), 'kling-4.0', '海浪', { firstFrame: urls.firstFrame, lastFrame: '', refImage: urls.refImage })
    assert.match(onlyFirst.missing || '', /尾帧/)
    assert.equal((onlyFirst.plan.body.contents as any[]).some(item => item.type === 'last_frame'), false)
    assert.equal((onlyFirst.plan.body.contents as any[]).some(item => item.type === 'middle_frame'), true)
    const noMiddle = klingBuildPlan(def('kling:i2v-frames'), 'kling-4.0', '海浪', { firstFrame: urls.firstFrame, lastFrame: urls.lastFrame, refImage: ' ' })
    assert.match(noMiddle.missing || '', /中间帧/)
    assert.equal((noMiddle.plan.body.contents as any[]).some(item => item.type === 'middle_frame'), false)
    const neither = klingBuildPlan(def('kling:i2v-frames'), 'kling-4.0', '海浪', { firstFrame: '', lastFrame: '', refImage: '' })
    assert.match(neither.missing || '', /首帧/)
    assert.match(neither.missing || '', /尾帧/)
    assert.match(neither.missing || '', /中间帧/)
    const noVideo = klingBuildPlan(def('kling:omni'), 'kling-4.0', '海浪', { ...urls, refVideo: '' })
    assert.match(noVideo.missing || '', /参考视频/)
    assert.equal((noVideo.plan.body.contents as any[]).some(item => item.type === 'base_video'), false)
  })

  it('只有精确 flash 把 1080p、4k、首尾帧、21 秒标成预期不支持', () => {
    for (const id of ['kling:t2v-1080p', 'kling:i2v-frames', 'kling:t2v-21s', 'kling:t2v-4k']) {
      assert.equal(klingExpect(def(id), 'kling-4.0'), 'success')
      assert.equal(klingExpect(def(id), '  Kling-4.0-Flash '), 'unsupported')
      assert.equal(klingExpect(def(id), 'kling-4.0-flash-preview'), 'success')
      assert.equal(klingExpect(def(id), 'vendor/kling-4.0-flash'), 'success')
    }
    assert.equal(klingExpect(def('kling:t2v-720p'), 'Kling-4.0-Flash'), 'success')
    assert.equal(klingExpect(def('kling:i2v-first'), 'kling-4.0-flash'), 'success')
    assert.equal(klingExpect(def('kling:t2v-9x16'), 'kling-4.0-flash'), 'success')
    assert.equal(klingExpect(def('kling:t2v-default-duration'), 'kling-4.0-flash'), 'success')
    assert.equal(klingExpect(def('kling:omni'), 'kling-4.0-flash'), 'success')
    assert.equal(klingExpect(def('kling:reject-8k'), 'kling-4.0-flash'), 'reject')
    assert.equal(klingExpect(def('kling:reject-31s'), 'kling-4.0'), 'reject')
    assert.equal(klingExpect(def('kling:reject-2s'), 'kling-4.0-flash'), 'reject')
    assert.equal(klingIsFlash('kling-4.0'), false)
    assert.equal(klingCapabilityHint('kling-4.0'), '720p / 1080p / 4k · 3–30s')
    assert.equal(klingCapabilityHint('kling-4.0-flash', 'kling:t2v-1080p'), '仅 720p')
    assert.equal(klingCapabilityHint('kling-4.0-flash', 'kling:t2v-4k'), '仅 720p')
    assert.equal(klingCapabilityHint('kling-4.0-flash', 'kling:i2v-frames'), '图生只要首帧')
    assert.equal(klingCapabilityHint('kling-4.0-flash', 'kling:t2v-21s'), '时长 3–20s')
    assert.equal(videoIsKlingPreset(' Kling-4.0 '), true)
    assert.equal(videoIsKlingPreset('kling-4.0-flash-preview'), false)
    assert.equal(videoLooksLikeKlingModel('kling-4.0-preview'), true)
    assert.equal(videoLooksLikeKlingModel('kling-v4'), false)
    assert.equal(KLING_DEFAULT_MODEL, 'kling-4.0')
    assert.equal(videoApiTypeOf('kling'), 'kling')
    assert.equal(videoApiTypeOf(undefined), 'seedance')
  })

  it('精确 Flash 隐藏音色相关与视频主体引用共 13 条，但保留删除音色', () => {
    assert.equal(klingCaseDefsFor('kling-4.0').length, 36)
    assert.equal(klingCaseDefsFor('vendor/kling-4.0-flash').length, 36)
    const flash = klingCaseDefsFor('kling-4.0-flash')
    assert.equal(flash.length, 23)
    const ids = flash.map(d => d.id)
    for (const hidden of [
      'kling:voice-create', 'kling:voice-list', 'kling:voice-presets',
      'kling:element-image-voice',
      'kling:omni-element-voice', 'kling:omni-element-video', 'kling:omni-voice', 'kling:omni-preset-voice',
      'kling:reject-voice-both', 'kling:reject-voice-none', 'kling:reject-voice-4.0-video', 'kling:reject-voice-name',
      'kling:reject-omni-original-voice',
    ]) {
      assert.equal(ids.includes(hidden), false, hidden)
    }
    for (const kept of ['kling:element-image', 'kling:element-video', 'kling:element-list', 'kling:element-presets',
      'kling:omni-element', 'kling:t2v-4k', 'kling:reject-8k', 'kling:reject-element-name',
      'kling:delete-elements', 'kling:delete-voices']) {
      assert.equal(ids.includes(kept), true, kept)
    }
    // 运行态拦单跑用同一套名单
    assert.equal(klingFlashHides('kling:voice-create'), true)
    assert.equal(klingFlashHides('kling:reject-omni-original-voice'), true)
    assert.equal(klingFlashHides('kling:delete-voices'), false)
    assert.equal(klingFlashHides('kling:t2v-720p'), false)
  })
})

describe('kling 响应解析', () => {
  it('18 位数字任务 id 与成片 id 不丢精度，创建和查询能对上', () => {
    const create = klingParseJson('{"code":0,"data":{"id":893605946402811985,"status":"submitted"}}')
    const query = klingParseJson('{"code":0,"data":[{"id":893605946402811985,"status":"succeeded","outputs":[{"type":"video","id":912345678901234567,"url":"https://x/v.mp4"}]}]}')
    const taskId = klingExtractTaskId(create)
    assert.equal(taskId, '893605946402811985')
    assert.equal(klingExtractVideoUrl(query, taskId), 'https://x/v.mp4')
    assert.equal(klingExtractVideoOutputId(query, taskId), '912345678901234567')
  })

  it('创建认 data.id，查询认 data 数组和 data.result', () => {
    const created = { code: 0, message: 'SUCCEED', request_id: 'req-1', data: { id: '943', status: 'submitted' } }
    assert.equal(klingExtractTaskId(created), '943')
    assert.equal(klingExtractStatus(created), 'submitted')
    assert.equal(klingExtractRequestId(created), 'req-1')
    assert.equal(klingFormatTaskError(created), null)
    assert.equal(klingExtractVideoUrl(created), null)

    const listed = {
      code: 0,
      data: [{
        id: '943',
        status: 'succeeded',
        outputs: [{ type: 'video', url: ' https://cdn.example/a.mp4 ' }, { type: 'image', url: 'https://cdn.example/b.png' }],
        usage: { output_duration: '5', input_duration: '0' },
      }],
    }
    assert.equal(klingExtractVideoUrl(listed, '943'), 'https://cdn.example/a.mp4')
    assert.deepEqual(klingExtractUsage(listed, '943'), { output_duration: 5, input_duration: 0 })

    const wrapped = { data: { result: [{ id: '7', status: 'failed', message: 'duration out of range' }] } }
    assert.equal(klingExtractStatus(wrapped, '7'), 'failed')
    assert.equal(klingFormatTaskError(wrapped, '7'), 'duration out of range')
    assert.equal(klingFormatTaskError({
      data: [{ id: '9', status: 'succeeded', message: 'SUCCEED' }],
    }, '9'), null)

    const nested = { data: { data: [{ id: '8', status: 'processing' }] } }
    assert.equal(klingExtractStatus(nested, '8'), 'processing')
    assert.equal(klingExtractTaskId({ code: 1201, message: 'bad duration', request_id: 'req-2' }), null)
    assert.equal(klingExtractTaskId({
      id: 'gateway', status: 'success', data: { id: '943', status: 'submitted' },
    }), '943')
    assert.equal(klingExtractTaskId({
      id: 'gateway', status: 'success', data: { code: 1201, message: 'duration out of range' },
    }), null)
    assert.equal(klingExtractTaskId({
      id: 'gateway', status: 'success', code: 1201, message: 'duration out of range',
    }), null)
    assert.equal(klingBusinessCode({ code: 0, data: { code: 1201, message: 'duration out of range' } }), 1201)
    assert.equal(klingFormatTaskError({ code: 0, data: { code: 1201, message: 'duration out of range' } }), 'duration out of range')
    assert.equal(klingExtractStatus({ data: [{ id: 'other', status: 'succeeded' }] }, '943'), '')
    assert.equal(klingExtractVideoUrl({ data: [{ id: 'other', status: 'succeeded', outputs: [{ type: 'video', url: 'https://cdn.example/x.mp4' }] }] }, '943'), null)
    assert.equal(klingFormatTaskError({ code: 1201, message: 'bad duration' }), 'bad duration')
    assert.equal(klingFormatTaskError({ data: { code: 1201, message: 'resolution not supported' } }), 'resolution not supported')
    assert.equal(klingBusinessCode({ code: 0, data: { id: '1', status: 'submitted' } }), 0)
    assert.equal(klingBusinessCode({ data: { code: '1201', message: 'resolution not supported' } }), 1201)
    assert.equal(klingBusinessRejected(200, null, 1201), true)
    assert.equal(klingBusinessRejected(200, 'task_kling', 1201), false)
    assert.equal(klingBusinessRejected(400, null, 1201), false)
    assert.equal(klingBusinessRejected(200, null, 0), false)
    assert.equal(klingExtractRequestId({ data: { request_id: 'inner' } }), 'inner')
    assert.equal(klingExtractExternalId({ data: { id: '943', status: 'submitted', external_id: ' vt-1 ' } }), 'vt-1')
    assert.equal(klingExtractWatermarkUrl({
      data: [{ id: '943', status: 'succeeded', outputs: [{ type: 'video', url: 'https://cdn.example/a.mp4', watermark_url: ' https://cdn.example/w.mp4 ' }] }],
    }, '943'), 'https://cdn.example/w.mp4')
    assert.deepEqual(klingMatchExternalQuery({
      data: [{ id: '943', status: 'succeeded', external_id: 'vt-1' }, { id: 'other', external_id: 'vt-2' }],
    }, 'vt-1'), { taskId: '943', externalId: 'vt-1' })
    const stamped = klingStampExternalTaskId({
      prompt: '海浪',
      options: { external_task_id: KLING_EXTERNAL_TASK_PLACEHOLDER, watermark_info: { enabled: true } },
    }, 'vt-fixed')
    assert.equal(stamped.externalTaskId, 'vt-fixed')
    assert.equal((stamped.body.options as { external_task_id: string }).external_task_id, 'vt-fixed')
    assert.equal(klingStampExternalTaskId({ prompt: '海浪' }, 'vt-fixed').externalTaskId, null)
    assert.match(klingNewExternalTaskId(1, 0.5), /^videotest-/)
    const list = klingReadTaskList({
      code: 0,
      data: { result: [{ id: '1', status: 'succeeded' }], count: 1, next_cursor: '', has_more: false },
    })
    assert.deepEqual(list, { code: 0, rows: 1, count: 1, cursor: '', hasMore: false })
    assert.equal(klingReadTaskList({ code: 0, data: { id: '1', status: 'submitted' } }).rows, null)
  })
})

describe('klingBuildChecks', () => {
  it('全能参考引用也核 16:9 比例', () => {
    const ok = klingBuildChecks(rec({ kind: 'kling-omni-ref', caseId: 'kling:omni-element' }))
    assert.equal(ok.find(c => c.name === '宽高比')?.pass, true)
    const portrait = klingBuildChecks(rec({ kind: 'kling-omni-ref', caseId: 'kling:omni-element', probe: { w: 720, h: 1280, duration: 5.2 } }))
    assert.equal(portrait.find(c => c.name === '宽高比')?.pass, false)
  })

  it('4k 档核对成片像素', () => {
    const ok4k = klingBuildChecks(rec({ targets: { resolution: '4k', duration: 5, ratio: '16:9' }, probe: { w: 3840, h: 2160, duration: 5.2 } }))
    assert.equal(ok4k.find(item => item.name === '分辨率')?.pass, true)
    const low = klingBuildChecks(rec({ targets: { resolution: '4k', duration: 5, ratio: '16:9' }, probe: { w: 1920, h: 1080, duration: 5.2 } }))
    assert.equal(low.find(item => item.name === '分辨率')?.pass, false)
  })

  it('720p 16:9 过档，1080p 像素和超时差都未通过', () => {
    const ok = klingBuildChecks(rec({}))
    assert.equal(ok.find(item => item.name === '分辨率')?.pass, true)
    assert.equal(ok.find(item => item.name === '时长')?.pass, true)
    assert.equal(ok.find(item => item.name === '宽高比')?.pass, true)
    assert.equal(ok.find(item => item.name === 'usage')?.pass, false)
    assert.equal(ok.some(item => item.name === '官方域名'), false)

    const square = klingBuildChecks(rec({
      kind: 'i2v', caseId: 'kling:i2v-first', targets: { resolution: '720p', duration: 5 },
      probe: { w: 720, h: 720, duration: 5 },
    }))
    assert.equal(square.find(item => item.name === '分辨率')?.pass, true)
    assert.equal(square.some(item => item.name === '宽高比'), false)

    const wrong = klingBuildChecks(rec({ probe: { w: 1920, h: 1080, duration: 7 } }))
    assert.equal(wrong.find(item => item.name === '分辨率')?.pass, false)
    assert.equal(wrong.find(item => item.name === '时长')?.pass, false)
  })

  it('usage 与请求时长对上，水印和自定义任务 id 按留下的目标核对', () => {
    const withUsage = klingBuildChecks(rec({ usage: { output_duration: 5 } }))
    assert.equal(withUsage.find(item => item.name === 'usage')?.pass, true)
    const mismatch = klingBuildChecks(rec({ usage: { output_duration: 99 } }))
    assert.equal(mismatch.find(item => item.name === 'usage')?.pass, false)
    const marked = klingBuildChecks(rec({
      usage: { output_duration: 5 },
      targets: {
        resolution: '720p', ratio: '16:9', duration: 5, watermark: true, watermarkUrl: 'https://cdn.example/w.mp4',
        externalTaskId: 'vt-1', externalIdEcho: 'vt-1', externalQueryTaskId: '1', externalQueryExternalId: 'vt-1',
        listHttp: 200, listCode: 0, listRows: 0, listCount: 0, listCursor: '', listHasMore: false,
      },
    }))
    assert.equal(marked.find(item => item.name === '水印地址')?.pass, true)
    assert.equal(marked.find(item => item.name === 'external_id')?.pass, true)
    assert.equal(marked.find(item => item.name === 'external_task_ids')?.pass, true)
    assert.equal(marked.find(item => item.name === '任务列表')?.pass, true)
    const omittedCursor = klingBuildChecks(rec({
      usage: { output_duration: 5 },
      targets: {
        resolution: '720p', ratio: '16:9', duration: 5,
        listHttp: 200, listCode: 0, listRows: 1, listCount: 1, listHasMore: false,
      },
    }))
    assert.equal(omittedCursor.find(item => item.name === '任务列表')?.pass, true)
    const missingNext = klingBuildChecks(rec({
      targets: { listHttp: 200, listCode: 0, listRows: 20, listCount: 20, listHasMore: true },
    }))
    const listFail = missingNext.find(item => item.name === '任务列表')
    assert.equal(listFail?.pass, false)
    assert.match(String(listFail?.actual), /next_cursor/)
    assert.equal(marked.filter(item => !item.info).every(item => item.pass), true)

    const broken = klingBuildChecks(rec({
      usage: { output_duration: 9 },
      targets: {
        resolution: '720p', ratio: '16:9', duration: 5, watermark: true,
        externalTaskId: 'vt-1', externalIdEcho: '',
        listHttp: 200, listCode: 0, listRows: 1, listCount: 1, listHasMore: false,
      },
    }))
    const summary = videoBuildReportSummary([rec({ checks: broken })])
    assert.equal(summary.capabilities.find(item => item.key === 'watermark')?.level, 'fail')
    assert.equal(summary.capabilities.find(item => item.key === 'usage')?.level, 'fail')
    assert.equal(summary.capabilities.find(item => item.key === 'external')?.level, 'fail')
    assert.equal(summary.capabilities.find(item => item.key === 'taskList')?.level, 'ok')
    assert.match(summary.overall.headline, /项能力未完整支持/)

    const business = klingBuildChecks(rec({
      status: 200, taskStatus: null, taskId: null, videoUrl: null, probe: null, ok: false,
      targets: { klingCode: 1201 },
    }))
    assert.equal(business.find(item => item.name === '请求成功')?.pass, false)
    const failed = klingBuildChecks(rec({ status: 400, taskStatus: null, taskId: null, videoUrl: null, probe: null, ok: false }))
    assert.equal(failed.find(item => item.name === '请求成功')?.pass, false)
    assert.equal(failed.some(item => item.name === '成片元数据'), false)
  })
})
