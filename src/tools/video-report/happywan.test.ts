import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { videoApiTypeOf } from './types.ts'
import type { VideoRecord } from './types.ts'
import {
  HAPPYWAN_CASE_DEFS, HAPPYWAN_CREATE_ENDPOINT, HAPPYWAN_DEFAULT_MODEL,
  happywanAssembleChecks, happywanBuildChecks, happywanBuildPlan, happywanCapabilityHint, happywanCaseDefsFor, happywanExpect,
  happywanCancelEndpoint, happywanCancelVerdict, HAPPYWAN_VIDEO_HOST, happywanExtract, happywanFormatError, happywanIsTerminal, happywanNormalizeStatus, happywanPixelVerdict, happywanQueryEndpoint, happywanTaskIdOk, happywanVideoHostVerdict,
  videoHappyWanFamily, videoHappyWanPath, videoHappyWanUrl, videoIsHappyWanPreset, videoLooksLikeHappyWanModel,
} from './happywan.ts'

const urls = {
  firstFrame: 'https://img.example/first.jpg',
  lastFrame: 'https://img.example/last.jpg',
  refImage: 'https://img.example/ref.jpg',
  refVideo: 'https://img.example/ref.mp4',
  refAudio: 'https://img.example/ref.mp3',
}

const def = (id: string) => {
  const d = happywanCaseDefsFor('happywan').find(x => x.id === id)
  assert.ok(d, `缺少用例 ${id}`)
  return d!
}

describe('videoHappyWanUrl', () => {
  it('oinone 与 ainowork 插一次 /qwen，官方域名和已有前缀不加', () => {
    assert.equal(
      videoHappyWanUrl('https://api.oinone.top', HAPPYWAN_CREATE_ENDPOINT),
      'https://api.oinone.top/qwen/api/v1/services/aigc/video-generation/video-synthesis',
    )
    assert.equal(
      videoHappyWanUrl('https://hk.ainowork.ai', happywanQueryEndpoint('task a/b')),
      'https://hk.ainowork.ai/qwen/api/v1/tasks/task%20a%2Fb',
    )
    assert.equal(
      videoHappyWanUrl('https://api.oinone.top/qwen', HAPPYWAN_CREATE_ENDPOINT),
      'https://api.oinone.top/qwen/api/v1/services/aigc/video-generation/video-synthesis',
    )
    assert.equal(
      videoHappyWanUrl('https://ws.ap-southeast-1.maas.aliyuncs.com', HAPPYWAN_CREATE_ENDPOINT),
      'https://ws.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis',
    )
    assert.equal(
      videoHappyWanUrl('https://ap-southeast-1.maas.qwencloudapi.com/', HAPPYWAN_CREATE_ENDPOINT),
      'https://ap-southeast-1.maas.qwencloudapi.com/api/v1/services/aigc/video-generation/video-synthesis',
    )
    assert.equal(videoHappyWanUrl('https://api.qwen.com', HAPPYWAN_CREATE_ENDPOINT).includes('/qwen/api/'), false)
    assert.equal(videoHappyWanUrl('https://api.oinone.top', HAPPYWAN_CREATE_ENDPOINT).includes('byteplus'), false)
    assert.equal(
      videoHappyWanPath('https://hk.ainowork.ai', HAPPYWAN_CREATE_ENDPOINT),
      '/qwen/api/v1/services/aigc/video-generation/video-synthesis',
    )
  })
})

describe('happywan 模型与用例', () => {
  it('精确 happywan 的 4K+HDR 是预期不支持，Prime 与未归类名字仍是正向', () => {
    const fourK = def('happywan:t2v-4k-hdr')
    assert.equal(happywanExpect(fourK, 'happywan'), 'unsupported')
    assert.equal(happywanExpect(fourK, ' HappyWan '), 'unsupported')
    assert.equal(happywanExpect(fourK, 'happywan-prime'), 'success')
    assert.equal(happywanExpect(fourK, 'HAPPYWAN-PRIME-US'), 'success')
    assert.equal(happywanExpect(fourK, 'happywan-lite'), 'success')
    assert.equal(happywanExpect(def('happywan:reject-hdr-720'), 'happywan-prime'), 'reject')
    assert.equal(videoHappyWanFamily('happywan'), 'standard')
    assert.equal(videoHappyWanFamily('happywan-prime-us'), 'prime')
    assert.equal(videoHappyWanFamily('happywan-lite'), null)
    assert.equal(happywanCapabilityHint('happywan'), '480P / 720P / 1080P')
    assert.equal(videoIsHappyWanPreset(HAPPYWAN_DEFAULT_MODEL), true)
    assert.equal(videoLooksLikeHappyWanModel('vendor/happywan-prime'), true)
    assert.equal(videoApiTypeOf('happywan'), 'happywan')
    assert.equal(videoApiTypeOf(undefined), 'seedance')
    assert.equal(HAPPYWAN_CASE_DEFS.length, 19)
    assert.equal(HAPPYWAN_CASE_DEFS.filter(d => d.expect === 'reject').length, 5)
  })
})

describe('happywanBuildPlan', () => {
  it('文生是 input/parameters，不展平，也不带 seed / prompt_extend', () => {
    const built = happywanBuildPlan(def('happywan:t2v-480'), 'happywan', '海浪', urls)
    assert.equal(built.missing, null)
    assert.deepEqual(Object.keys(built.plan.body), ['model', 'input', 'parameters'])
    const input = built.plan.body.input as { prompt: string; media?: unknown }
    assert.equal(input.prompt, '海浪')
    assert.equal(input.media, undefined)
    const parameters = built.plan.body.parameters as Record<string, unknown>
    assert.equal(parameters.reference_task_type, 'auto')
    assert.equal(parameters.resolution, '480P')
    assert.equal(parameters.ratio, '16:9')
    assert.equal(parameters.duration, 5)
    assert.equal(parameters.audio, false)
    assert.equal('seed' in built.plan.body, false)
    assert.equal('prompt_extend' in parameters, false)
    assert.equal(built.plan.headers['X-DashScope-Async'], 'enable')
    assert.equal(JSON.stringify(built.plan.body).includes('resolution":"480P"') || parameters.resolution === '480P', true)
  })

  it('参考、编辑、延长按官方素材组合组 body，缺 URL 不退化', () => {
    const ref = happywanBuildPlan(def('happywan:ref'), 'happywan', '左栏', urls)
    const media = (ref.plan.body.input as { media: { type: string; url: string }[]; prompt: string }).media
    assert.deepEqual(media.map(m => m.type), ['reference_image', 'reference_video', 'reference_audio'])
    assert.equal((ref.plan.body.input as { prompt: string }).prompt.includes('Image 1'), true)
    assert.equal((ref.plan.body.parameters as { reference_task_type: string }).reference_task_type, 'reference')
    const edit = happywanBuildPlan(def('happywan:edit'), 'happywan-prime', '左栏', urls)
    assert.equal((edit.plan.body.parameters as { reference_task_type: string }).reference_task_type, 'edit')
    assert.equal((edit.plan.body.parameters as { ratio: string }).ratio, 'adaptive')
    assert.equal((edit.plan.body.parameters as { duration: number }).duration, -1)
    assert.deepEqual((edit.plan.body.input as { media: { type: string }[] }).media.map(m => m.type), ['reference_video'])
    const extend = happywanBuildPlan(def('happywan:extend'), 'happywan-prime', '左栏', urls)
    const extendParams = extend.plan.body.parameters as Record<string, unknown>
    assert.equal(extendParams.resolution, '720P')
    assert.equal(extendParams.ratio, 'adaptive')
    assert.equal(extendParams.prompt_extend, true)
    assert.equal('reference_task_type' in extendParams, false)
    assert.equal('duration' in extendParams, false)
    assert.equal((extend.plan.body.input as { prompt: string }).prompt.includes('视频 1'), true)
    const fourK = happywanBuildPlan(def('happywan:t2v-4k-hdr'), 'happywan-prime', '夜景', urls)
    const fourKParams = fourK.plan.body.parameters as Record<string, unknown>
    assert.equal(fourKParams.resolution, '4K')
    assert.equal(fourKParams.dynamic_range, 'hdr')
    assert.equal('output_format' in fourKParams, false)
    const empty = happywanBuildPlan(def('happywan:i2v-frames'), 'happywan', '海浪', { ...urls, firstFrame: '  ', lastFrame: '' })
    assert.match(empty.missing || '', /不发送/)
    assert.equal((empty.plan.body.input as { media?: unknown }).media, undefined)
  })

  it('拒绝类把非法值写进官方字段', () => {
    const dur = happywanBuildPlan(def('happywan:reject-duration'), 'happywan', '海浪', urls)
    assert.equal((dur.plan.body.parameters as { duration: number }).duration, 1)
    const mix = happywanBuildPlan(def('happywan:reject-mix'), 'happywan', '海浪', urls)
    assert.deepEqual((mix.plan.body.input as { media: { type: string }[] }).media.map(m => m.type), ['first_frame', 'reference_image'])
    const hdr = happywanBuildPlan(def('happywan:reject-hdr-720'), 'happywan-prime', '海浪', urls)
    const hdrParams = hdr.plan.body.parameters as Record<string, unknown>
    assert.equal(hdrParams.resolution, '720P')
    assert.equal(hdrParams.dynamic_range, 'hdr')
  })
})

describe('happywanExtract', () => {
  it('读 output 与 usage，CANCELED 收成 cancelled，并认 data 包装', () => {
    const echo = happywanExtract({
      data: {
        request_id: 'req-1',
        model: 'happywan-prime',
        output: {
          task_id: 'task-1',
          task_status: 'SUCCEEDED',
          video_url: ' https://cdn.example/a.mp4 ',
          last_frame_url: 'https://cdn.example/last.jpg',
          output_format: 'mp4',
        },
        usage: {
          output_video_duration: 5,
          input_video_duration: 0,
          SR: 720,
          ratio: '21:9',
          dynamic_range: 'SDR',
          fps: 24,
          video_count: 1,
        },
      },
    })
    assert.equal(echo.taskId, 'task-1')
    assert.equal(echo.status, 'succeeded')
    assert.equal(echo.videoUrl, 'https://cdn.example/a.mp4')
    assert.equal(echo.sr, 720)
    assert.equal(echo.dynamicRange, 'sdr')
    assert.equal(echo.requestId, 'req-1')
    assert.equal(happywanNormalizeStatus('CANCELED'), 'cancelled')
    assert.equal(happywanIsTerminal('unknown'), true)
    assert.equal(happywanIsTerminal('pending'), false)
    assert.equal(happywanTaskIdOk('ebf47e56-5861-4e20-a9e7-6045dbc60736'), true)
    assert.equal(happywanTaskIdOk('0385dc79-5ff8-4d82-bcb6-111111111111'), true)
    assert.equal(happywanTaskIdOk('task_2eJffDH77SBkxT0rBYi4ZwurlVMvicm1'), false)
    assert.equal(happywanTaskIdOk('task-hw'), false)
    const badId = happywanBuildChecks(rec({ taskId: 'task_2eJffDH77SBkxT0rBYi4ZwurlVMvicm1' }))
    assert.equal(badId.find(c => c.name === '任务 id')?.pass, false)
    const goodId = happywanBuildChecks(rec({}))
    assert.equal(goodId.find(c => c.name === '任务 id')?.pass, true)
    const failed = happywanExtract({
      output: { task_status: 'FAILED', code: 'InvalidParameter', message: 'duration' },
      request_id: 'req-f',
    })
    assert.equal(failed.status, 'failed')
    assert.equal(happywanFormatError(failed), 'InvalidParameter duration')
  })
})

function rec(partial: Partial<VideoRecord> & { targets?: VideoRecord['targets'] }): VideoRecord {
  return {
    id: '1', time: 1, caseName: '文生 · 480P · 16:9 · 5s', caseDesc: '', channelName: 'c',
    model: 'happywan', prompt: '海浪', apiType: 'happywan', kind: 't2v', caseId: 'happywan:t2v-480', expect: 'success',
    testMaterials: false, skippedRoles: [], status: 200, respHeaders: {}, reqId: 'req-1', sentPreview: '',
    ok: true, error: null, rawSnippet: '', taskId: 'ebf47e56-5861-4e20-a9e7-6045dbc60736', taskStatus: 'succeeded', pollCount: 1,
    videoUrl: `https://${HAPPYWAN_VIDEO_HOST}/1d/a8/a.mp4?Expires=1&Signature=abc`, probe: { w: 854, h: 480, duration: 5 },
    usage: null, durationMs: 1, checks: [], pollLog: [],
    ...partial,
    targets: {
      resolution: '480P', ratio: '16:9', duration: 5, durationRule: 'fixed', outputFormat: 'mp4', dynamicRange: 'sdr',
      audio: false, echoModel: 'happywan', echoFormat: 'mp4', echoDynamicRange: 'sdr', echoSr: 480,
      echoRatio: '16:9', echoDuration: 5, echoFps: 24, echoVideoCount: 1,
      ...partial.targets,
    },
  }
}

describe('happywanBuildChecks', () => {
  it('480P 16:9 按官方像素通过，1080P 方形认 1440 而不认 1920×1080 的比例', () => {
    const checks = happywanBuildChecks(rec({}))
    assert.equal(checks.find(c => c.name === '分辨率')?.pass, true)
    assert.equal(checks.find(c => c.name === '宽高比')?.pass, true)
    assert.equal(checks.find(c => c.name === '模型回显')?.pass, true)
    const yaak = happywanBuildChecks(rec({
      targets: { outputFormat: '', dynamicRange: null, echoFormat: null, echoDynamicRange: null },
    }))
    assert.equal(yaak.find(c => c.name === '动态范围回显')?.info, true)
    assert.equal(yaak.find(c => c.name === '动态范围回显')?.pass, true)
    assert.equal(yaak.find(c => c.name === '格式回显')?.info, true)
    assert.equal(yaak.find(c => c.name === '分辨率')?.pass, true)
    assert.equal(checks.find(c => c.name === '官方域名')?.pass, true)
    assert.equal(checks.find(c => c.name === '官方域名')?.actual, HAPPYWAN_VIDEO_HOST)
    const otherHost = happywanBuildChecks(rec({ videoUrl: 'https://cdn.example/a.mp4', targets: { outputUri: null } }))
    assert.equal(otherHost.find(c => c.name === '官方域名')?.pass, false)
    assert.equal(happywanVideoHostVerdict(`http://${HAPPYWAN_VIDEO_HOST}/a.mp4`).pass, false)
    assert.equal(happywanVideoHostVerdict(`https://${HAPPYWAN_VIDEO_HOST}:8443/a.mp4`).pass, false)
    const square = happywanBuildChecks(rec({
      model: 'happywan-prime',
      probe: { w: 1440, h: 1440, duration: 5 },
      targets: {
        resolution: '1080P', ratio: '1:1', echoModel: 'happywan-prime', echoSr: 1080, echoRatio: '1:1',
      },
    }))
    assert.equal(square.find(c => c.name === '分辨率')?.pass, true)
    assert.equal(square.find(c => c.name === '分辨率回显')?.pass, true)
    const wide = happywanBuildChecks(rec({
      probe: { w: 1920, h: 1080, duration: 5 },
      targets: { resolution: '1080P', ratio: '1:1', echoSr: 1080, echoRatio: '1:1' },
    }))
    assert.equal(wide.find(c => c.name === '宽高比')?.pass, false)
    const pixel = happywanPixelVerdict('1080P', '1:1', 960, 960)
    assert.equal(pixel?.pass, false)
  })

  it('智能时长看 2–45 秒，编辑只比回显，adaptive 用回显比例', () => {
    const auto = happywanBuildChecks(rec({
      probe: { w: 752, h: 560, duration: 7.2 },
      targets: { resolution: '480P', ratio: '4:3', duration: -1, durationRule: 'auto', echoDuration: 7, echoRatio: '4:3', echoSr: 480 },
    }))
    assert.equal(auto.find(c => c.name === '时长回显')?.pass, true)
    assert.equal(auto.find(c => c.name === '时长')?.pass, true)
    const edit = happywanBuildChecks(rec({
      kind: 'ref-video-edit',
      probe: { w: 1259, h: 540, duration: 4.7 },
      targets: { duration: -1, durationRule: 'edit', ratio: 'adaptive', echoDuration: 4.8, echoRatio: '1259:540', echoInputDuration: 5 },
    }))
    assert.equal(edit.find(c => c.name === '时长回显')?.pass, true)
    assert.equal(edit.find(c => c.name === '宽高比')?.pass, true)
    assert.equal(edit.find(c => c.name === '输入时长')?.info, true)
    const short = happywanBuildChecks(rec({
      targets: { durationRule: 'auto', duration: -1, echoDuration: 1, echoRatio: '4:3' },
    }))
    assert.equal(short.find(c => c.name === '时长回显')?.pass, false)
  })

  it('尾帧尺寸须与成片一致，mov 读不出元数据只记 info', () => {
    const frame = happywanBuildChecks(rec({
      probe: { w: 1470, h: 630, duration: 5 },
      targets: {
        resolution: '720P', ratio: '21:9', returnLastFrame: true, watermark: true, audio: true,
        echoSr: 720, echoRatio: '21:9', lastFrameUrl: 'https://cdn.example/last.jpg', lastFrameW: 1470, lastFrameH: 630,
      },
    }))
    assert.equal(frame.find(c => c.name === '尾帧尺寸')?.pass, true)
    const offByOne = happywanBuildChecks(rec({
      probe: { w: 1470, h: 630, duration: 5 },
      targets: {
        resolution: '720P', ratio: '21:9', returnLastFrame: true, echoSr: 720, echoRatio: '21:9',
        lastFrameUrl: 'https://cdn.example/last.jpg', lastFrameW: 1471, lastFrameH: 629,
      },
    }))
    assert.equal(offByOne.find(c => c.name === '尾帧尺寸')?.pass, true)
    const unread = happywanBuildChecks(rec({
      probe: { w: 1470, h: 630, duration: 5 },
      targets: {
        resolution: '720P', ratio: '21:9', returnLastFrame: true, echoSr: 720, echoRatio: '21:9',
        lastFrameUrl: 'https://cdn.example/last.jpg', lastFrameProbe: 'failed',
      },
    }))
    assert.equal(unread.find(c => c.name === '尾帧尺寸')?.info, true)
    assert.equal(unread.find(c => c.name === '尾帧尺寸')?.pass, true)
    assert.equal(frame.find(c => c.name === 'watermark')?.info, true)
    const mov = happywanBuildChecks(rec({
      probe: null,
      targets: { outputFormat: 'mov', echoFormat: 'mov', duration: 4 },
    }))
    assert.equal(mov.find(c => c.name === '格式回显')?.pass, true)
    assert.equal(mov.find(c => c.name === '成片元数据')?.info, true)
    assert.equal(mov.find(c => c.name === '分辨率')?.info, true)
  })
})

describe('happywanAssembleChecks', () => {
  it('4xx 有 code/message 算已拒绝，缺错误体未通过，出片算未被拒绝', () => {
    const rejected = happywanAssembleChecks(rec({
      expect: 'reject', ok: false, status: 400, taskId: null, taskStatus: '', videoUrl: null, probe: null,
      errorDetail: { code: 'InvalidParameter', message: 'duration must be -1 or 2 to 45' },
    }))
    assert.equal(rejected.find(c => c.name === '预期拒绝')?.pass, true)
    assert.equal(rejected.find(c => c.name === '错误体')?.pass, true)
    const bare = happywanAssembleChecks(rec({
      expect: 'reject', ok: false, status: 400, taskId: null, taskStatus: '', videoUrl: null, probe: null,
      errorDetail: null,
    }))
    assert.equal(bare.find(c => c.name === '预期拒绝')?.pass, true)
    assert.equal(bare.find(c => c.name === '错误体')?.pass, false)
    const auth = happywanAssembleChecks(rec({
      expect: 'reject', ok: false, status: 401, taskId: null, taskStatus: '', videoUrl: null, probe: null,
      errorDetail: { code: 'InvalidApiKey', message: 'no' },
    }))
    assert.equal(auth.find(c => c.name === '预期拒绝')?.pass, false)
    assert.equal(auth.some(c => c.name === '错误体'), false)
    const produced = happywanAssembleChecks(rec({
      expect: 'reject', taskStatus: 'succeeded', videoUrl: 'https://cdn.example/a.mp4',
    }))
    assert.equal(produced.find(c => c.name === '预期拒绝')?.pass, false)
    assert.match(String(produced.find(c => c.name === '预期拒绝')?.actual), /出片/)
    const failed = happywanAssembleChecks(rec({
      expect: 'reject', ok: false, status: 200, taskStatus: 'failed', videoUrl: null, probe: null,
      errorDetail: { code: 'InvalidParameter', message: '8K' },
    }))
    assert.equal(failed.find(c => c.name === '预期拒绝')?.pass, true)
    const fetched = happywanAssembleChecks(rec({
      expect: 'reject', ok: false, status: 400, taskId: null, taskStatus: '', videoUrl: null, probe: null,
      error: 'failed to fetch video: upstream 403',
      errorDetail: { code: 'InvalidParameter', message: 'failed to fetch video: upstream 403' },
    }))
    assert.equal(fetched.find(c => c.name === '预期拒绝')?.pass, false)
    const canceled = happywanAssembleChecks(rec({
      expect: 'reject', ok: false, status: 200, taskStatus: 'cancelled', videoUrl: null, probe: null,
      errorDetail: { code: 'Canceled', message: 'canceled' },
    }))
    assert.equal(canceled.find(c => c.name === '预期拒绝')?.pass, false)
  })

  it('标准版 4K 被拒算通过，真出片改走正向并记 info', () => {
    const denied = happywanAssembleChecks(rec({
      expect: 'unsupported', model: 'happywan', ok: false, status: 400, taskId: null, taskStatus: '', videoUrl: null, probe: null,
      errorDetail: { code: 'InvalidParameter', message: '4K is not supported' },
    }))
    assert.equal(denied.find(c => c.name === '预期不支持')?.pass, true)
    assert.equal(denied.some(c => c.name === '视频地址'), false)
    const leaked = happywanAssembleChecks(rec({
      expect: 'unsupported', model: 'happywan', taskStatus: 'succeeded', videoUrl: 'https://cdn.example/a.mp4',
      probe: { w: 3840, h: 2160, duration: 4 },
      targets: {
        resolution: '4K', ratio: '16:9', duration: 4, durationRule: 'fixed', outputFormat: 'mp4', dynamicRange: 'hdr',
        echoModel: 'happywan', echoFormat: 'mp4', echoDynamicRange: 'hdr', echoSr: 2160, echoRatio: '16:9', echoDuration: 4,
      },
    }))
    assert.equal(leaked.find(c => c.name === '预期不支持')?.info, true)
    assert.equal(leaked.find(c => c.name === '动态范围回显')?.pass, true)
    assert.equal(leaked.find(c => c.name === '分辨率')?.pass, true)
  })
})

describe('取消任务', () => {
  const unsupported = JSON.stringify({
    request_id: 'r1', code: 'UnsupportedOperation',
    message: 'Failed to cancel the task, please confirm if the task is in PENDING status.',
  })

  it('取消地址跟随 /qwen 前缀规则，创建请求用最低档', () => {
    assert.equal(videoHappyWanUrl('https://hk.ainowork.ai', happywanCancelEndpoint('t1')), 'https://hk.ainowork.ai/qwen/api/v1/tasks/t1/cancel')
    assert.equal(videoHappyWanUrl('https://ws.cn-beijing.maas.aliyuncs.com', happywanCancelEndpoint('t1')), 'https://ws.cn-beijing.maas.aliyuncs.com/api/v1/tasks/t1/cancel')
    const { plan, missing } = happywanBuildPlan(def('happywan:cancel'), 'happywan', '海浪', urls)
    assert.equal(missing, null)
    assert.deepEqual(plan.body.parameters, { reference_task_type: 'auto', resolution: '480P', ratio: '16:9', duration: 2, audio: false })
  })

  it('受理取消，或 400 UnsupportedOperation，都说明接口存在', () => {
    assert.equal(happywanCancelVerdict(200, '{"request_id":"r1"}').level, 'supported')
    assert.equal(happywanCancelVerdict(200, '{"code":"success","data":{"request_id":"r1"}}').level, 'supported')
    assert.equal(happywanCancelVerdict(400, unsupported).level, 'supported')
  })

  it('404 / 405、首页兜底、空体和改写过的错误码都算没有官方接口', () => {
    for (const status of [404, 405]) assert.match(happywanCancelVerdict(status, '').actual, /没有取消接口/)
    const bad: [number, string][] = [
      [404, unsupported], [200, '<!doctype html><html></html>'], [200, ''], [200, '{}'],
      [200, '{"request_id":"r1","code":"InvalidParameter"}'],
      [400, '{"error":{"message":"bad"}}'], [400, '{"code":"InvalidParameter","message":"x"}'], [422, unsupported],
    ]
    for (const [status, body] of bad) assert.equal(happywanCancelVerdict(status, body).level, 'missing', `${status} ${body}`)
  })

  it('鉴权、限流、5xx 和没响应无法判断', () => {
    for (const status of [0, 401, 403, 408, 429, 500, 503]) {
      assert.equal(happywanCancelVerdict(status, unsupported).level, 'inconclusive', String(status))
    }
  })

  it('只核对创建、任务 id 和取消接口，取消后状态只作 info', () => {
    const checks = happywanAssembleChecks(rec({
      kind: 'task-cancel', status: 400, taskStatus: 'running', videoUrl: null, probe: null,
      targets: { createStatus: 200, cancelLevel: 'supported', cancelActual: 'HTTP 400 接口存在', cancelAfter: 'running' },
    }))
    assert.deepEqual(checks.map(c => c.name), ['请求成功', '任务 id', '取消接口', '取消后状态'])
    assert.ok(checks.every(c => c.pass))
    assert.equal(checks[3].info, true)
    const noTask = happywanAssembleChecks(rec({ kind: 'task-cancel', status: 500, taskId: null }))
    assert.deepEqual(noTask.map(c => [c.name, c.pass]), [['请求成功', false], ['取消接口', false]])
  })
})
