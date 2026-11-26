import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { KLING_CASE_DEFS, KLING_EXTERNAL_TASK_PLACEHOLDER } from './kling.ts'
import type { VideoRecord } from './types.ts'
import {
  KLING_ASSET_DEFAULT_URLS, KLING_ELEMENT_DELETE_PATH, KLING_NONCE_PLACEHOLDER,
  KLING_VOICE_CREATE_PATH, KLING_VOICE_DELETE_PATH,
  klingAssetBill, klingAssetBillTargets, klingAssetBuildChecks, klingAssetBuildPlan, klingAssetElementStatus, klingAssetExternalId, klingAssetListItems,
  klingAssetIdStr, klingAssetPresets, klingAssetQueryEndpoint, klingAssetRefTypeEcho, klingAssetResourceId, klingAssetStatus, klingAssetTagEcho, klingAssetTaskId, klingAssetTaskMsg,
  klingAssetUrlOrDefault,
  klingBoundSession, klingChannelSig, klingDeleteSendItems, klingElementAutoVoiceId, klingFillPreviewSession, klingIsAssetKind, klingIsDeleteKind, klingIsManagementKind, klingNewNonce, klingParseJson, klingAssetWantFromBody, klingStringifyIds,
  klingFormatBody, klingQuoteBigIds, klingSessionApply, klingSessionEmpty, klingSessionFromSnapshot, klingStampAssetBody,
} from './kling-assets.ts'

const urls = {
  firstFrame: 'https://img.example/first.jpg',
  lastFrame: 'https://img.example/last.jpg',
  refImage: 'https://img.example/ref.jpg',
  refVideo: 'https://cdn.example/ref.mp4',
  ...KLING_ASSET_DEFAULT_URLS,
  personFront: 'https://img.example/p-front.jpg',
  personOther1: 'https://img.example/p-1.jpg',
  personOther2: 'https://img.example/p-2.jpg',
}

const SIG = 'https://api.test/kling|sk-***'

const def = (id: string) => {
  const found = KLING_CASE_DEFS.find(item => item.id === id)
  assert.ok(found, `缺少用例 ${id}`)
  return found!
}

function rec(partial: Partial<VideoRecord>): VideoRecord {
  return {
    id: 'r', time: 0, caseName: 'n', caseDesc: '', channelName: 'c', model: 'kling-4.0', prompt: '海浪',
    apiType: 'kling', kind: 'kling-voice-create', caseId: 'kling:voice-create', expect: 'success', testMaterials: false,
    targets: {}, skippedRoles: [],
    status: 200, respHeaders: {}, reqId: '', sentPreview: '', ok: true, error: null, rawSnippet: '',
    taskId: 'task-1', taskStatus: 'succeeded', pollCount: 1, videoUrl: null,
    probe: null, usage: null, durationMs: 1, checks: [], pollLog: [],
    ...partial,
  }
}

function session() {
  const s = klingSessionEmpty('ch-1', 'run-1', SIG)
  s.voiceId = 'voice-9'
  s.voiceTaskId = 'vt-1'
  s.elementIds.plain = { taskId: 'et-1', elementId: '123456789012345678' }
  s.elementIds.voiced = { taskId: 'et-2', elementId: '234' }
  s.elementIds.video = { taskId: 'et-3', elementId: '345' }
  s.autoVoiceId = 'auto-v'
  s.presetVoiceId = 'pv-1'
  s.createdTaskIds.voice.push('vt-1')
  s.createdTaskIds.element.push('et-1', 'et-2', 'et-3')
  s.leaked.elements.push({ taskId: 'et-9', elementId: '999' })
  s.leaked.voices.push('lv-1')
  return s
}

describe('klingParseJson', () => {
  it('16 位以上的资源 id 解析成字符串不丢精度，小整数仍是数字', () => {
    const raw = '{"code":0,"data":{"task_id":123456789012345678,"task_result":{"elements":[{"element_id":234567890123456789,"status":"succeed"}]},"page":3}}'
    const json = klingParseJson(raw)
    assert.equal(json.data.task_id, '123456789012345678')
    assert.equal(json.data.task_result.elements[0].element_id, '234567890123456789')
    assert.equal(json.data.page, 3)
    assert.equal(JSON.parse(raw).data.task_id, 123456789012345680)
    assert.equal(klingParseJson('{"id":42}').id, 42)
    assert.equal(klingParseJson('{"voice_id":"abc"}').voice_id, 'abc')
    assert.equal(klingParseJson('not json'), null)
    // external_task_id 不在白名单里，数字照旧是数字；video_id 是 id 型键，同样不丢精度
    assert.equal(klingParseJson('{"external_task_id":123456789012345678}').external_task_id, 123456789012345680)
    assert.equal(klingParseJson('{"video_id":123456789012345678}').video_id, '123456789012345678')
  })

  it('klingQuoteBigIds 给 id 型大整数加引号：手改预览里的 18 位 id 保精度', () => {
    const raw = '{"element_id": 123456789012345678, "count": 3, "name": "x"}'
    const quoted = klingQuoteBigIds(raw)
    assert.ok(quoted.includes('"element_id": "123456789012345678"'))
    const parsed = JSON.parse(quoted)
    assert.equal(parsed.element_id, '123456789012345678')
    assert.equal(parsed.count, 3)
    // 小整数与字符串不动
    assert.equal(klingQuoteBigIds('{"id":42}'), '{"id":42}')
    assert.equal(klingQuoteBigIds('{"element_id":"e-1"}'), '{"element_id":"e-1"}')
    // video_id 也是 id 型键
    assert.equal(klingQuoteBigIds('{"video_id":123456789012345678}'), '{"video_id":"123456789012345678"}')
  })

  it('klingStringifyIds 把 id 型数字值归一成字符串（顶层与 contents[]），其它键不动', () => {
    const body: any = {
      video_id: 123, element_voice_id: 456, element_name: 'x', count: 7,
      contents: [{ type: 'element', element_id: 789, id: 'element_1' }, { type: 'voice', voice_id: 'v-1' }],
    }
    klingStringifyIds(body)
    assert.equal(body.video_id, '123')
    assert.equal(body.element_voice_id, '456')
    assert.equal(body.contents[0].element_id, '789')
    assert.equal(body.contents[0].id, 'element_1')
    assert.equal(body.contents[1].voice_id, 'v-1')
    assert.equal(body.count, 7)
    // 字符串原样；null / 非对象不动
    assert.equal(klingStringifyIds(null), null)
    assert.equal(klingStringifyIds('x'), 'x')
  })

  it('klingFormatBody 碰到 18 位 id 保原文，普通 JSON 照常美化', () => {
    const big = '{"code":0,"data":{"voice_id":987654321098765432,"task_id":"t-1"}}'
    assert.equal(klingFormatBody(big), big)
    const bigVideo = '{"code":0,"data":{"video_id":123456789012345678}}'
    assert.equal(klingFormatBody(bigVideo), bigVideo)
    // 普通 JSON 走 JSON.stringify 重排
    assert.equal(klingFormatBody('{"a":1,"b":{"c":2}}'), '{\n  "a": 1,\n  "b": {\n    "c": 2\n  }\n}')
    // 非 JSON 原文返回；id 键在引号串里不算
    assert.equal(klingFormatBody('not json'), 'not json')
    assert.equal(klingFormatBody(''), '')
    assert.equal(klingFormatBody('{"id":"123456789012345678"}'), '{\n  "id": "123456789012345678"\n}')
  })
})

describe('klingAssetBuildPlan · 音色与主体创建', () => {
  it('音色创建：POST /v1/general/custom-voices，名字占位 + voice_url + external_task_id', () => {
    const built = klingAssetBuildPlan(def('kling:voice-create'), 'kling-4.0', '海浪', urls, null)
    assert.equal(built.missing, null)
    assert.equal(built.plan.method, 'POST')
    assert.equal(built.plan.endpoint, KLING_VOICE_CREATE_PATH)
    assert.deepEqual(built.plan.body, {
      voice_name: `vt-vc-${KLING_NONCE_PLACEHOLDER}`,
      voice_url: urls.voiceAudio,
      external_task_id: KLING_EXTERNAL_TASK_PLACEHOLDER,
    })
    const noAudio = klingAssetBuildPlan(def('kling:voice-create'), 'kling-4.0', '海浪', { ...urls, voiceAudio: ' ' }, null)
    assert.match(noAudio.missing || '', /音色音频/)
  })

  it('多图主体：image_refer + frontal + refer_images，tag o_102，refer 至少 1 张', () => {
    const built = klingAssetBuildPlan(def('kling:element-image'), 'kling-4.0', '海浪', urls, null)
    assert.equal(built.missing, null)
    const body = built.plan.body as any
    assert.equal(body.reference_type, 'image_refer')
    assert.equal(body.element_image_list.frontal_image, urls.elementFront)
    assert.deepEqual(body.element_image_list.refer_images, [{ image_url: urls.elementSide }, { image_url: urls.elementBack }])
    assert.deepEqual(body.tag_list, [{ tag_id: 'o_102' }])
    assert.equal(body.element_voice_id, undefined)
    assert.equal(body.external_task_id, KLING_EXTERNAL_TASK_PLACEHOLDER)
    assert.equal(built.targets.wantResTag, 'o_102')

    const noRefer = klingAssetBuildPlan(def('kling:element-image'), 'kling-4.0', '海浪', { ...urls, elementSide: '', elementBack: '' }, null)
    assert.match(noRefer.missing || '', /主体侧面/)
    const noFront = klingAssetBuildPlan(def('kling:element-image'), 'kling-4.0', '海浪', { ...urls, elementFront: '' }, null)
    assert.match(noFront.missing || '', /主体正面/)
  })

  it('绑音色主体：人像槽位 + element_voice_id 取本轮音色，缺人像或缺音色不发送', () => {
    const built = klingAssetBuildPlan(def('kling:element-image-voice'), 'kling-4.0', '海浪', urls, session())
    assert.equal(built.missing, null)
    const body = built.plan.body as any
    assert.equal(body.element_voice_id, 'voice-9')
    assert.equal(body.element_image_list.frontal_image, urls.personFront)
    assert.deepEqual(body.element_image_list.refer_images, [{ image_url: urls.personOther1 }, { image_url: urls.personOther2 }])
    assert.deepEqual(body.tag_list, [{ tag_id: 'o_102' }])
    assert.equal(built.targets.wantElementVoiceId, 'voice-9')

    const noVoice = klingAssetBuildPlan(def('kling:element-image-voice'), 'kling-4.0', '海浪', urls, klingSessionEmpty('ch-1', 'run-1', SIG))
    assert.match(noVoice.missing || '', /音色/)
    assert.equal((noVoice.plan.body as any).element_voice_id, '{{voice_id}}')
    const noPerson = klingAssetBuildPlan(def('kling:element-image-voice'), 'kling-4.0', '海浪',
      { ...urls, personFront: '', personOther1: '', personOther2: '' }, session())
    assert.match(noPerson.missing || '', /人像/)
  })

  it('视频主体：video_refer + refer_videos，tag o_102', () => {
    const built = klingAssetBuildPlan(def('kling:element-video'), 'kling-4.0', '海浪', urls, null)
    assert.equal(built.missing, null)
    const body = built.plan.body as any
    assert.equal(body.reference_type, 'video_refer')
    assert.deepEqual(body.element_video_list, { refer_videos: [{ video_url: urls.elementVideo }] })
    assert.equal(body.element_image_list, undefined)
    const noVideo = klingAssetBuildPlan(def('kling:element-video'), 'kling-4.0', '海浪', { ...urls, elementVideo: '' }, null)
    assert.match(noVideo.missing || '', /主体视频/)
  })

  it('单查端点带 encodeURIComponent，列表是 GET 并留 findTaskIds', () => {
    assert.equal(klingAssetQueryEndpoint('kling-voice-create', 'a/b c'), '/v1/general/custom-voices/a%2Fb%20c')
    assert.equal(klingAssetQueryEndpoint('kling-element-create', 't-1'), '/v1/general/advanced-custom-elements/t-1')
    const list = klingAssetBuildPlan(def('kling:voice-list'), 'kling-4.0', '海浪', urls, session())
    assert.equal(list.plan.method, 'GET')
    assert.match(list.plan.endpoint, /custom-voices\?pageNum=1&pageSize=100/)
    assert.equal(list.targets.findTaskIds, 'vt-1')
    const elist = klingAssetBuildPlan(def('kling:element-list'), 'kling-4.0', '海浪', urls, session())
    assert.equal(elist.targets.findTaskIds, 'et-1,et-2,et-3')
    const noSession = klingAssetBuildPlan(def('kling:element-list'), 'kling-4.0', '海浪', urls, null)
    assert.equal(noSession.targets.findTaskIds, undefined)
    assert.match(klingAssetBuildPlan(def('kling:voice-presets'), 'kling-4.0', '海浪', urls, null).plan.endpoint, /presets-voices\?pageNum=1&pageSize=30/)
    assert.match(klingAssetBuildPlan(def('kling:element-presets'), 'kling-4.0', '海浪', urls, null).plan.endpoint, /advanced-presets-elements\?pageNum=1&pageSize=30/)
  })
})

describe('klingAssetBuildPlan · 全能参考与拒绝', () => {
  it('omni-element 引用本轮多图主体的字符串 element_id', () => {
    const built = klingAssetBuildPlan(def('kling:omni-element'), 'kling-4.0', '海浪', urls, session())
    assert.equal(built.missing, null)
    assert.equal(built.plan.endpoint, '/omni-video/kling-4.0')
    const contents = (built.plan.body as any).contents
    assert.deepEqual(contents.map((x: any) => x.type), ['prompt', 'element'])
    assert.equal(contents[0].text, '@element_1 在草地上开心地蹦跳，镜头缓慢跟随。')
    assert.equal(contents[1].element_id, '123456789012345678')
    assert.equal(typeof contents[1].element_id, 'string')
    assert.deepEqual((built.plan.body as any).settings, { resolution: '720p', aspect_ratio: '16:9', duration: 5 })
    assert.deepEqual(built.targets, { resolution: '720p', duration: 5, ratio: '16:9' })

    const missing = klingAssetBuildPlan(def('kling:omni-element'), 'kling-4.0', '海浪', urls, klingSessionEmpty('ch-1', 'run-1', SIG))
    assert.match(missing.missing || '', /多图主体/)
    assert.equal((missing.plan.body as any).contents[1].element_id, '{{element_id}}')
    const voiced = klingAssetBuildPlan(def('kling:omni-element-voice'), 'kling-4.0', '海浪', urls, session())
    assert.equal((voiced.plan.body as any).contents[1].element_id, '234')
    const video = klingAssetBuildPlan(def('kling:omni-element-video'), 'kling-4.0', '海浪', urls, session())
    assert.equal((video.plan.body as any).contents[1].element_id, '345')
  })

  it('omni-voice / omni-preset-voice 引用本轮音色与官方音色', () => {
    const own = klingAssetBuildPlan(def('kling:omni-voice'), 'kling-4.0', '海浪', urls, session())
    assert.deepEqual((own.plan.body as any).contents[1], { type: 'voice', voice_id: 'voice-9', id: 'voice_1' })
    const preset = klingAssetBuildPlan(def('kling:omni-preset-voice'), 'kling-4.0', '海浪', urls, session())
    assert.deepEqual((preset.plan.body as any).contents[1], { type: 'voice', voice_id: 'pv-1', id: 'voice_1' })
    const s = session(); s.presetVoiceId = null
    const missing = klingAssetBuildPlan(def('kling:omni-preset-voice'), 'kling-4.0', '海浪', urls, s)
    assert.match(missing.missing || '', /官方音色/)
  })

  it('audio=original 加音色：feature_video + voice，官方音色优先，缺视频或音色不发送', () => {
    const built = klingAssetBuildPlan(def('kling:reject-omni-original-voice'), 'kling-4.0', '海浪', urls, session())
    assert.equal(built.missing, null)
    const contents = (built.plan.body as any).contents as any[]
    assert.deepEqual(contents.map(x => x.type), ['prompt', 'feature_video', 'voice'])
    assert.equal(contents[1].url, urls.refVideo)
    assert.equal(contents[2].voice_id, 'pv-1')
    assert.match(String(contents[0].text), /@video_1/)
    assert.match(String(contents[0].text), /@voice_1/)
    assert.deepEqual((built.plan.body as any).settings, { resolution: '720p', aspect_ratio: 'adaptive', duration: 5, audio: 'original' })

    const s = session(); s.presetVoiceId = null
    const fallback = klingAssetBuildPlan(def('kling:reject-omni-original-voice'), 'kling-4.0', '海浪', urls, s)
    assert.equal((fallback.plan.body as any).contents[2].voice_id, 'voice-9')
    const noVideo = klingAssetBuildPlan(def('kling:reject-omni-original-voice'), 'kling-4.0', '海浪', { ...urls, refVideo: '' }, session())
    assert.match(noVideo.missing || '', /参考视频/)
    const s2 = session(); s2.presetVoiceId = null; s2.voiceId = null
    const noVoice = klingAssetBuildPlan(def('kling:reject-omni-original-voice'), 'kling-4.0', '海浪', urls, s2)
    assert.match(noVoice.missing || '', /音色/)
  })

  it('拒绝类请求体：空 / 超长名 / 缺 list / 4 张 refer', () => {
    const none = klingAssetBuildPlan(def('kling:reject-voice-none'), 'kling-4.0', '海浪', urls, null)
    assert.deepEqual(Object.keys(none.plan.body as object), ['voice_name'])
    assert.equal(none.missing, null)
    const longName = klingAssetBuildPlan(def('kling:reject-voice-name'), 'kling-4.0', '海浪', urls, null)
    assert.equal((longName.plan.body as any).voice_name.length, 21)
    const elName = klingAssetBuildPlan(def('kling:reject-element-name'), 'kling-4.0', '海浪', urls, null)
    assert.equal((elName.plan.body as any).element_name.length, 21)
    const elDesc = klingAssetBuildPlan(def('kling:reject-element-desc'), 'kling-4.0', '海浪', urls, null)
    assert.equal((elDesc.plan.body as any).element_description.length, 101)
    const noList = klingAssetBuildPlan(def('kling:reject-element-nolist'), 'kling-4.0', '海浪', urls, null)
    assert.equal((noList.plan.body as any).reference_type, 'image_refer')
    assert.equal((noList.plan.body as any).element_image_list, undefined)
    assert.equal(noList.missing, null)
    const four = klingAssetBuildPlan(def('kling:reject-element-4refs'), 'kling-4.0', '海浪', urls, null)
    assert.equal((four.plan.body as any).element_image_list.refer_images.length, 4)
  })

  it('删除用例列出本轮全部 id，没 id 不发送', () => {
    const el = klingAssetBuildPlan(def('kling:delete-elements'), 'kling-4.0', '海浪', urls, session())
    assert.equal(el.missing, null)
    assert.equal(el.plan.endpoint, KLING_ELEMENT_DELETE_PATH)
    const items = JSON.parse(String(el.targets.delItems))
    assert.deepEqual(items.map((i: any) => i.resId), ['123456789012345678', '234', '345', '999'])
    assert.equal(items[0].taskId, 'et-1')
    // 手改预览不收窄：已有 id / 空白 / 占位都发全量；新 id 追加在最后
    assert.deepEqual(klingDeleteSendItems(el.targets, '123456789012345678'), items)
    assert.deepEqual(klingDeleteSendItems(el.targets, null), items)
    assert.deepEqual(klingDeleteSendItems(el.targets, '234'), items)
    assert.deepEqual(klingDeleteSendItems(el.targets, '{{element_id}}'), items)
    assert.deepEqual(klingDeleteSendItems(el.targets, 'custom-id'), [...items, { resId: 'custom-id', taskId: null }])
    const vc = klingAssetBuildPlan(def('kling:delete-voices'), 'kling-4.0', '海浪', urls, session())
    assert.equal(vc.plan.endpoint, KLING_VOICE_DELETE_PATH)
    const vitems = JSON.parse(String(vc.targets.delItems))
    assert.deepEqual(vitems.map((i: any) => i.resId), ['voice-9', 'auto-v', 'lv-1'])
    const empty = klingAssetBuildPlan(def('kling:delete-elements'), 'kling-4.0', '海浪', urls, klingSessionEmpty('ch-1', 'run-1', SIG))
    assert.equal(empty.missing, null)
    assert.equal(empty.targets.delNothing, true)
    assert.equal((empty.plan.body as any).element_id, '{{element_id}}')
    const emptyV = klingAssetBuildPlan(def('kling:delete-voices'), 'kling-4.0', '海浪', urls, null)
    assert.equal(emptyV.missing, null)
    assert.equal(emptyV.targets.delNothing, true)
    assert.equal((emptyV.plan.body as any).voice_id, '{{voice_id}}')
  })
})

describe('klingAssetWantFromBody', () => {
  it('按最终发出的请求体反推回显期望值', () => {
    const want = klingAssetWantFromBody({
      element_name: 'vt-el-x', element_description: '自定义描述', reference_type: 'image_refer',
      tag_list: [{ tag_id: 'o_102' }, { tag_id: 'o_108' }], element_voice_id: 'v-9',
    })
    assert.deepEqual(want, {
      resName: 'vt-el-x', wantResDesc: '自定义描述', wantResRefType: 'image_refer',
      wantResTag: 'o_102,o_108', wantElementVoiceId: 'v-9',
    })
    // 音色创建读 voice_name；手改删掉的字段不残留期望值
    assert.deepEqual(klingAssetWantFromBody({ voice_name: 'vt-vc-x' }), { resName: 'vt-vc-x' })
    assert.deepEqual(klingAssetWantFromBody({ element_name: 'x' }), { resName: 'x' })
  })
})

describe('klingStampAssetBody', () => {
  it('占位符替换成本次值，并读回名字与 external_task_id', () => {
    const built = klingAssetBuildPlan(def('kling:element-image'), 'kling-4.0', '海浪', urls, null)
    const stamped = klingStampAssetBody(built.plan.body, { nonce: klingNewNonce(0.5), externalTaskId: 'vt-ext-1' })
    assert.equal(stamped.name?.startsWith('vt-el-'), true)
    assert.equal((stamped.name || '').length <= 20, true)
    assert.equal(stamped.externalTaskId, 'vt-ext-1')
    assert.equal((stamped.body as any).external_task_id, 'vt-ext-1')
    assert.equal(JSON.stringify(stamped.body).includes('nonce'), false)
    assert.equal(klingStampAssetBody({ voice_name: 'x' }, {}).externalTaskId, null)
  })
})

describe('kling 管理响应解析', () => {
  const created = { code: 0, message: 'SUCCEED', data: { task_id: 'task-1', task_status: 'submitted', task_info: { external_task_id: 'vt-1' } } }
  const queried = {
    code: 0,
    data: {
      task_id: 'task-1', task_status: 'succeed', task_status_msg: 'SUCCEED',
      task_info: { external_task_id: 'vt-1' },
      task_result: {
        elements: [{
          element_id: '123456789012345678', element_name: 'vt-el-abc', element_description: 'd',
          reference_type: 'image_refer', tag_list: [{ tag_id: 'o_108' }], owned_by: 'user', status: 'succeed',
          element_voice_info: { voice_id: 'vv-2', owned_by: 'user' },
        }],
      },
    },
  }

  it('task_id / 状态归一 / external_task_id / task_status_msg', () => {
    assert.equal(klingAssetTaskId(created), 'task-1')
    assert.equal(klingAssetStatus(created), 'submitted')
    assert.equal(klingAssetStatus(queried), 'succeeded')
    assert.equal(klingAssetStatus({ data: { task_id: 't', task_status: 'failed' } }), 'failed')
    assert.equal(klingAssetExternalId(queried), 'vt-1')
    assert.equal(klingAssetTaskMsg(queried), null)
    assert.equal(klingAssetTaskMsg({ data: { task_id: 't', task_status: 'failed', task_status_msg: '参数错误' } }), '参数错误')
    // 网关再包一层 data
    assert.equal(klingAssetTaskId({ data: { data: { task_id: 't2', task_status: 'submitted' } } }), 't2')
    assert.equal(klingAssetStatus({ data: { data: { task_id: 't2', task_status: 'succeed' } } }), 'succeeded')
  })

  it('task_result 读元素 / 音色，列表 data 是数组，官方条目认 owned_by=kling', () => {
    assert.equal(klingAssetResourceId(queried, 'kling-element-create'), '123456789012345678')
    assert.equal(klingAssetElementStatus(queried), 'succeeded')
    const voice = {
      code: 0, data: {
        task_id: 'task-9', task_status: 'succeed',
        task_result: { voices: [{ voice_id: 'v-1', voice_name: 'vt-vc-x', trial_url: 'https://cdn.example/v.mp3', owned_by: 'user' }] },
      },
    }
    assert.equal(klingAssetResourceId(voice, 'kling-voice-create'), 'v-1')
    assert.equal(klingAssetElementStatus(voice), '')
    const list = { code: 0, data: [{ task_id: 'a' }, { task_id: 'b' }] }
    assert.equal(klingAssetListItems(list)?.length, 2)
    assert.equal(klingAssetListItems({ data: { data: [{ task_id: 'a' }] } })?.length, 1)
    assert.equal(klingAssetListItems(queried), null)
    const presets = klingAssetPresets({ code: 0, data: [{ voice_id: 'pv-1', owned_by: 'kling' }, { voice_id: 'pv-2', owned_by: 'user' }] })
    assert.deepEqual(presets, { rows: 2, hasOwned: true, firstId: 'pv-1' })
    // firstId 只认 owned_by=kling 的条目：前面是用户音色时跳过，全用户列表为 null
    const mixed = klingAssetPresets({ code: 0, data: [{ voice_id: 'u-1', owned_by: '123456' }, { voice_id: 'pv-2', owned_by: 'kling' }] })
    assert.deepEqual(mixed, { rows: 2, hasOwned: true, firstId: 'pv-2' })
    const allUser = klingAssetPresets({ code: 0, data: [{ voice_id: 'u-1', owned_by: '123456' }, { voice_id: 'u-2' }] })
    assert.deepEqual(allUser, { rows: 2, hasOwned: false, firstId: null })
    assert.equal(klingAssetPresets({ data: [] }).hasOwned, false)
    assert.equal(klingAssetPresets({ data: [{ element_id: 'e-1', owned_by: 'kling' }] }).hasOwned, true)
    assert.equal(klingAssetPresets({ data: null }).rows, null)
    // 官方列表每项是任务，owned_by / voice_id / element_id 在 task_result 里
    const officialBody = {
      code: 0,
      data: [{
        task_id: '829824269219016728',
        task_status: 'succeed',
        task_result: { voices: [{ voice_id: '829824295735410756', voice_name: '钓系女友', owned_by: 'kling', status: 'succeed' }] },
      }, {
        task_id: '173',
        task_status: 'succeed',
        task_result: { elements: [{ element_id: 173, element_name: '灵小兰', element_type: 'video_refer', owned_by: 'kling', status: 'succeed' }] },
      }],
    }
    assert.deepEqual(klingAssetPresets(officialBody), { rows: 2, hasOwned: true, firstId: '829824295735410756' })
    assert.deepEqual(klingAssetPresets({ code: 0, data: [officialBody.data[1]] }), { rows: 1, hasOwned: true, firstId: '173' })
  })
})

describe('kling 会话', () => {
  const recOf = (caseId: string, targets: Record<string, string | number | boolean | null>, taskId = 't-1') =>
    rec({ caseId, taskId, targets })

  it('从记录把创建结果并进会话，删除后从会话里摘掉', () => {
    let s: ReturnType<typeof klingSessionEmpty> | null = null
    s = klingSessionApply(s, recOf('kling:voice-create', { voiceId: 'v-1' }, 'vt-1'), 'ch-1', 'run-1', SIG)!
    assert.equal(s.voiceId, 'v-1')
    assert.equal(s.voiceTaskId, 'vt-1')
    s = klingSessionApply(s, recOf('kling:element-image', { elementId: 'e-1' }, 'et-1'), 'ch-1', 'run-1', SIG)!
    s = klingSessionApply(s, recOf('kling:element-video', { elementId: 'e-3', autoVoiceId: 'av-1' }, 'et-3'), 'ch-1', 'run-1', SIG)!
    s = klingSessionApply(s, recOf('kling:voice-presets', { presetVoiceId: 'pv-1' }), 'ch-1', 'run-1', SIG)!
    s = klingSessionApply(s, recOf('kling:reject-voice-name', { leakedVoiceId: 'lv-9' }), 'ch-1', 'run-1', SIG)!
    s = klingSessionApply(s, recOf('kling:reject-element-name', { leakedElementId: 'le-9', leakedElementTaskId: 'et-9' }), 'ch-1', 'run-1', SIG)!
    assert.deepEqual(s.elementIds.plain, { taskId: 'et-1', elementId: 'e-1' })
    assert.deepEqual(s.elementIds.video, { taskId: 'et-3', elementId: 'e-3' })
    assert.equal(s.autoVoiceId, 'av-1')
    assert.equal(s.presetVoiceId, 'pv-1')
    assert.deepEqual(s.leaked.voices, ['lv-9'])
    assert.deepEqual(s.leaked.elements, [{ taskId: 'et-9', elementId: 'le-9' }])

    s = klingSessionApply(s, recOf('kling:delete-elements', { deletedIds: 'e-1,le-9' }), 'ch-1', 'run-1', SIG)!
    assert.equal(s.elementIds.plain, null)
    assert.deepEqual(s.leaked.elements, [])
    s = klingSessionApply(s, recOf('kling:delete-voices', { deletedIds: 'v-1,av-1,lv-9' }), 'ch-1', 'run-1', SIG)!
    assert.equal(s.voiceId, null)
    assert.equal(s.autoVoiceId, null)
    assert.deepEqual(s.leaked.voices, [])
  })

  it('autoVoiceId 只认视频主体的记录，绑音色主体回显不覆盖', () => {
    let s = klingSessionEmpty('ch-1', 'run-1', SIG)
    s = klingSessionApply(s, recOf('kling:element-video', { elementId: 'e-3', autoVoiceId: 'av-1' }, 'et-3'), 'ch-1', 'run-1', SIG)!
    assert.equal(s.autoVoiceId, 'av-1')
    // 绑音色主体的 element_voice_info 回显的是我们自己建的音色，并发时后落地也不能把视频主体的自动音色顶掉
    s = klingSessionApply(s, recOf('kling:element-image-voice', { elementId: 'e-2', autoVoiceId: 'voice-9' }, 'et-2'), 'ch-1', 'run-1', SIG)!
    assert.equal(s.autoVoiceId, 'av-1')
    assert.deepEqual(s.elementIds.voiced, { taskId: 'et-2', elementId: 'e-2' })
  })

  it('同批重跑创建会把被顶掉的旧资源并进泄漏名单', () => {
    let s = klingSessionEmpty('ch-1', 'run-1', SIG)
    s = klingSessionApply(s, recOf('kling:voice-create', { voiceId: 'v-1' }, 'vt-1'), 'ch-1', 'run-1', SIG)!
    s = klingSessionApply(s, recOf('kling:voice-create', { voiceId: 'v-2' }, 'vt-2'), 'ch-1', 'run-1', SIG)!
    assert.equal(s.voiceId, 'v-2')
    assert.deepEqual(s.leaked.voices, ['v-1'])
    // 同 id 重跑不算泄漏
    s = klingSessionApply(s, recOf('kling:voice-create', { voiceId: 'v-2' }, 'vt-2'), 'ch-1', 'run-1', SIG)!
    assert.deepEqual(s.leaked.voices, ['v-1'])

    s = klingSessionApply(s, recOf('kling:element-image', { elementId: 'e-1' }, 'et-1'), 'ch-1', 'run-1', SIG)!
    s = klingSessionApply(s, recOf('kling:element-image', { elementId: 'e-2' }, 'et-2'), 'ch-1', 'run-1', SIG)!
    assert.deepEqual(s.elementIds.plain, { taskId: 'et-2', elementId: 'e-2' })
    assert.deepEqual(s.leaked.elements, [{ taskId: 'et-1', elementId: 'e-1' }])
    s = klingSessionApply(s, recOf('kling:element-image', { elementId: 'e-2' }, 'et-2'), 'ch-1', 'run-1', SIG)!
    assert.deepEqual(s.leaked.elements, [{ taskId: 'et-1', elementId: 'e-1' }])

    // 视频主体重跑出的新自动音色同样把旧的并进泄漏
    s = klingSessionApply(s, recOf('kling:element-video', { elementId: 'e-3', autoVoiceId: 'av-1' }, 'et-3'), 'ch-1', 'run-1', SIG)!
    s = klingSessionApply(s, recOf('kling:element-video', { elementId: 'e-4', autoVoiceId: 'av-2' }, 'et-4'), 'ch-1', 'run-1', SIG)!
    assert.equal(s.autoVoiceId, 'av-2')
    assert.deepEqual(s.leaked.voices, ['v-1', 'av-1'])
    assert.deepEqual(s.leaked.elements, [{ taskId: 'et-1', elementId: 'e-1' }, { taskId: 'et-3', elementId: 'e-3' }])

    // 删除计划带上被顶掉的旧 id；删除记录把泄漏也摘掉
    const delE = klingAssetBuildPlan(def('kling:delete-elements'), 'kling-4.0', '海浪', urls, s)
    assert.deepEqual((JSON.parse(String(delE.targets.delItems)) as any[]).map(i => i.resId), ['e-2', 'e-4', 'e-1', 'e-3'])
    const delV = klingAssetBuildPlan(def('kling:delete-voices'), 'kling-4.0', '海浪', urls, s)
    assert.deepEqual((JSON.parse(String(delV.targets.delItems)) as any[]).map(i => i.resId), ['v-2', 'av-2', 'v-1', 'av-1'])
    s = klingSessionApply(s, recOf('kling:delete-voices', { deletedIds: 'v-2,av-2,v-1,av-1' }), 'ch-1', 'run-1', SIG)!
    assert.equal(s.voiceId, null)
    assert.equal(s.autoVoiceId, null)
    assert.deepEqual(s.leaked.voices, [])
    s = klingSessionApply(s, recOf('kling:delete-elements', { deletedIds: 'e-2,e-4,e-1,e-3' }), 'ch-1', 'run-1', SIG)!
    assert.deepEqual(s.leaked.elements, [])
    assert.equal(s.elementIds.plain, null)
    assert.equal(s.elementIds.video, null)
  })

  it('正向创建的 task_id 进 createdTaskIds：没拿到资源 id 也记，拒绝与失败不记', () => {
    let s = klingSessionEmpty('ch-1', 'run-1', SIG)
    // 任务成功但没回 task_result：只有 task_id 也要记
    s = klingSessionApply(s, rec({ caseId: 'kling:voice-create', taskId: 'vt-x', taskStatus: 'succeeded' }), 'ch-1', 'run-1', SIG)!
    assert.deepEqual(s.createdTaskIds.voice, ['vt-x'])
    assert.equal(s.voiceId, null)
    // 同 task_id 不重复记
    s = klingSessionApply(s, rec({ caseId: 'kling:voice-create', taskId: 'vt-x', taskStatus: 'succeeded' }), 'ch-1', 'run-1', SIG)!
    assert.deepEqual(s.createdTaskIds.voice, ['vt-x'])
    // 拒绝类建出的资源走泄漏名单，不进 createdTaskIds
    s = klingSessionApply(s, rec({ caseId: 'kling:reject-voice-name', taskId: 'rej-1', taskStatus: 'succeeded', targets: { leakedVoiceId: 'lv-1' } }), 'ch-1', 'run-1', SIG)!
    assert.deepEqual(s.createdTaskIds.voice, ['vt-x'])
    assert.deepEqual(s.leaked.voices, ['lv-1'])
    // 失败的任务不记
    s = klingSessionApply(s, rec({ caseId: 'kling:voice-create', taskId: 'vt-bad', taskStatus: 'failed' }), 'ch-1', 'run-1', SIG)!
    assert.deepEqual(s.createdTaskIds.voice, ['vt-x'])
    // 主体创建同样记；自定义列表按全量 task_id 找回本批任务
    s = klingSessionApply(s, recOf('kling:element-image', { elementId: 'e-1' }, 'et-1'), 'ch-1', 'run-1', SIG)!
    s = klingSessionApply(s, rec({ caseId: 'kling:element-video', taskId: 'et-x', taskStatus: 'succeeded' }), 'ch-1', 'run-1', SIG)!
    assert.deepEqual(s.createdTaskIds.element, ['et-1', 'et-x'])
    assert.equal(klingAssetBuildPlan(def('kling:voice-list'), 'kling-4.0', '海浪', urls, s).targets.findTaskIds, 'vt-x')
    assert.equal(klingAssetBuildPlan(def('kling:element-list'), 'kling-4.0', '海浪', urls, s).targets.findTaskIds, 'et-1,et-x')
  })

  it('会话快照还原成新渠道新批次，垃圾与缺结构返回 null', () => {
    const snap = klingSessionFromSnapshot(JSON.stringify(session()), 'ch-9', 'run-9')!
    assert.equal(snap.channelId, 'ch-9')
    assert.equal(snap.runId, 'run-9')
    assert.equal(snap.voiceId, 'voice-9')
    assert.equal(snap.voiceTaskId, 'vt-1')
    assert.deepEqual(snap.elementIds.plain, { taskId: 'et-1', elementId: '123456789012345678' })
    assert.deepEqual(snap.elementIds.video, { taskId: 'et-3', elementId: '345' })
    assert.equal(snap.autoVoiceId, 'auto-v')
    assert.equal(snap.presetVoiceId, 'pv-1')
    assert.deepEqual(snap.leaked.voices, ['lv-1'])
    assert.deepEqual(snap.leaked.elements, [{ taskId: 'et-9', elementId: '999' }])
    assert.deepEqual(snap.createdTaskIds, { voice: ['vt-1'], element: ['et-1', 'et-2', 'et-3'] })
    // 老快照没有 createdTaskIds 字段：按 voiceTaskId / elementIds 回填
    const legacy = klingSessionFromSnapshot('{"elementIds":{"plain":{"taskId":"et-9","elementId":"e-9"}},"leaked":{"voices":[],"elements":[]},"voiceTaskId":"vt-9"}', 'c', 'r')!
    assert.deepEqual(legacy.createdTaskIds, { voice: ['vt-9'], element: ['et-9'] })
    // 快照里旧 channelId / runId 一律被覆盖
    assert.notEqual(snap.channelId, session().channelId)
    assert.equal(klingSessionFromSnapshot('not-json', 'c', 'r'), null)
    assert.equal(klingSessionFromSnapshot('42', 'c', 'r'), null)
    assert.equal(klingSessionFromSnapshot('null', 'c', 'r'), null)
    assert.equal(klingSessionFromSnapshot('[]', 'c', 'r'), null)
    assert.equal(klingSessionFromSnapshot('{"voiceId":"v-1"}', 'c', 'r'), null)
    // elementIds / leaked 缺结构也不收
    assert.equal(klingSessionFromSnapshot('{"elementIds":{},"leaked":{}}', 'c', 'r')?.elementIds.plain, null)
    const partial = klingSessionFromSnapshot('{"elementIds":{"plain":{}},"leaked":{"voices":[1,"v"],"elements":[{"elementId":9}]}}', 'c', 'r')!
    assert.deepEqual(partial.leaked, { elements: [], voices: ['v'] })
  })

  it('渠道或批次对不上返回 null，apply 会另起会话', () => {
    const s = session()
    assert.equal(klingBoundSession(s, 'ch-1', 'run-1', SIG), s)
    assert.equal(klingBoundSession(s, 'ch-2', 'run-1', SIG), null)
    assert.equal(klingBoundSession(s, 'ch-1', 'run-2', SIG), null)
    assert.equal(klingBoundSession(s, 'ch-1', null, SIG), null)
    assert.equal(klingBoundSession(null, 'ch-1', 'run-1', SIG), null)
    const other = klingSessionApply(s, recOf('kling:voice-create', { voiceId: 'v-2' }, 'vt-2'), 'ch-2', 'run-1', SIG)!
    assert.equal(other.channelId, 'ch-2')
    assert.equal(other.voiceId, 'v-2')
    assert.equal(other.elementIds.plain, null)
  })

  it('同渠道 id 但配置变了（baseUrl/key 指纹不同）不绑定，apply 另起会话', () => {
    const s = session()
    assert.equal(s.channelSig, SIG)
    assert.equal(klingBoundSession(s, 'ch-1', 'run-1', SIG), s)
    assert.equal(klingBoundSession(s, 'ch-1', 'run-1', 'https://other.test/kling|sk-***'), null)
    // 旧快照没有指纹的会话一律按没绑定处理
    const legacy = session()
    legacy.channelSig = ''
    assert.equal(klingBoundSession(legacy, 'ch-1', 'run-1', SIG), null)
    const other = klingSessionApply(s, recOf('kling:voice-create', { voiceId: 'v-2' }, 'vt-2'), 'ch-1', 'run-1', 'https://other.test/kling|sk-***')!
    assert.equal(other.channelSig, 'https://other.test/kling|sk-***')
    assert.equal(other.voiceId, 'v-2')
    assert.equal(other.elementIds.plain, null)
  })

  it('渠道指纹含加密 key 的散列：不落密文本体，重存渠道后指纹变了会话就不认', () => {
    const base = { baseUrl: ' https://api.test/kling ', keyMask: 'sk-***', apiKeyEnc: 'enc-1' }
    const sig1 = klingChannelSig(base)
    assert.ok(sig1.startsWith('https://api.test/kling|sk-***|'))
    assert.equal(sig1.includes('enc-1'), false)
    const sig2 = klingChannelSig({ ...base, apiKeyEnc: 'enc-2' })
    assert.notEqual(sig2, sig1)
    const s = session()
    assert.equal(klingBoundSession(s, 'ch-1', 'run-1', sig2), null)
  })

  it('每并一条记录 seq +1；任务没成功但见过资源的记泄漏不占槽', () => {
    let s: ReturnType<typeof klingSessionEmpty> | null = null
    s = klingSessionApply(s, recOf('kling:voice-create', { voiceId: 'v-1' }, 'vt-1'), 'ch-1', 'run-1', SIG)!
    assert.equal(s.seq, 1)
    s = klingSessionApply(s, recOf('kling:element-image', { elementId: 'e-1' }, 'et-1'), 'ch-1', 'run-1', SIG)!
    assert.equal(s.seq, 2)
    // 任务失败但 task_result 里有过资源 id：不占槽、不进创建名单，进泄漏名单给清理
    s = klingSessionApply(s, rec({ caseId: 'kling:voice-create', taskId: 'vt-bad', taskStatus: 'failed', targets: { voiceId: 'v-bad' } }), 'ch-1', 'run-1', SIG)!
    assert.equal(s.voiceId, 'v-1')
    assert.equal(s.createdTaskIds.voice.includes('vt-bad'), false)
    assert.deepEqual(s.leaked.voices, ['v-bad'])
    s = klingSessionApply(s, rec({ caseId: 'kling:element-image', taskId: 'et-bad', taskStatus: 'failed', targets: { elementId: 'e-bad' } }), 'ch-1', 'run-1', SIG)!
    assert.equal(s.elementIds.plain?.elementId, 'e-1')
    assert.equal(s.createdTaskIds.element.includes('et-bad'), false)
    assert.deepEqual(s.leaked.elements, [{ taskId: 'et-bad', elementId: 'e-bad' }])
    // 没查到终态（异常）的同理
    s = klingSessionApply(s, rec({ caseId: 'kling:element-video', taskId: 'et-x', taskStatus: 'submitted', targets: { elementId: 'e-x', autoVoiceId: 'av-x' } }), 'ch-1', 'run-1', SIG)!
    assert.equal(s.elementIds.video, null)
    assert.equal(s.autoVoiceId, null)
    assert.deepEqual(s.leaked.elements.at(-1), { taskId: 'et-x', elementId: 'e-x' })
    assert.deepEqual(s.leaked.voices, ['v-bad', 'av-x'])
    // 只在 external_task_id 复查里见过的资源：不占槽位不回显，进泄漏名单给清理
    s = klingSessionApply(s, rec({ caseId: 'kling:voice-create', taskId: 'vt-ext', taskStatus: 'succeed', targets: { externalOnlyVoiceId: 'v-ext' } }), 'ch-1', 'run-1', SIG)!
    assert.equal(s.voiceId, 'v-1')
    assert.equal(s.leaked.voices.includes('v-ext'), true)
    s = klingSessionApply(s, rec({ caseId: 'kling:element-image', taskId: 'et-ext', taskStatus: 'succeed', targets: { externalOnlyElementId: 'e-ext' } }), 'ch-1', 'run-1', SIG)!
    assert.equal(s.elementIds.plain?.elementId, 'e-1')
    assert.deepEqual(s.leaked.elements.at(-1), { taskId: 'et-ext', elementId: 'e-ext' })
  })
})

describe('klingAssetBuildChecks', () => {
  const voiceEcho = {
    externalTaskId: 'vt-1', externalIdEcho: 'vt-1',
    externalQueryTaskId: 'task-1', externalQueryExternalId: 'vt-1', externalQueryResId: 'v-1',
    klingCode: 0, queryCode: 0, externalQueryCode: 0, queryTaskSeen: true,
    resName: 'vt-vc-ab12cd', voiceId: 'v-1', resNameEcho: 'vt-vc-ab12cd', resTrialUrlEcho: 'https://cdn.example/v.mp3', resOwnedByEcho: 'user',
    billUnit: '0.05', billQuota: '0', billListPrice: '0',
  }

  it('音色创建成功：回显 + 外部复查全过', () => {
    const checks = klingAssetBuildChecks(rec({ targets: { ...voiceEcho } }))
    assert.equal(checks.find(c => c.name === '请求成功')?.pass, true)
    assert.equal(checks.find(c => c.name === 'external_id')?.pass, true)
    assert.equal(checks.find(c => c.name === 'external_task_ids')?.pass, true)
    assert.equal(checks.find(c => c.name === '任务状态')?.pass, true)
    assert.equal(checks.find(c => c.name === 'voice_id')?.pass, true)
    assert.equal(checks.find(c => c.name === 'voice_name')?.pass, true)
    assert.equal(checks.find(c => c.name === 'trial_url')?.pass, true)
    assert.equal(checks.find(c => c.name === 'owned_by')?.pass, true)
    assert.equal(checks.find(c => c.name === 'final_unit_deduction')?.pass, true)
    assert.equal(checks.find(c => c.name === 'final_balance_deduction')?.actual, 'quota 0 · list_price 0')
    const noBill = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, billUnit: null, billQuota: null, billListPrice: null } }))
    assert.equal(noBill.find(c => c.name === 'final_unit_deduction')?.pass, false)
    assert.equal(noBill.find(c => c.name === 'final_balance_deduction')?.pass, false)
    // 任务没成功时不另加账单行
    const taskFailed = klingAssetBuildChecks(rec({ taskStatus: 'failed', targets: { ...voiceEcho } }))
    assert.equal(taskFailed.find(c => c.name === '任务状态')?.pass, false)
    assert.equal(taskFailed.find(c => c.name === 'final_unit_deduction'), undefined)
    const extFail = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, externalQueryTaskId: 'other' } }))
    assert.equal(extFail.find(c => c.name === 'external_task_ids')?.pass, false)
    // 外查返回的资源 id 与 task_id 路径已确认的不一致：检查挂掉（实现上不许顶掉原 id）
    const resConflict = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, externalQueryResId: 'v-other' } }))
    assert.equal(resConflict.find(c => c.name === 'external_task_ids')?.pass, false)
    const ownedKling = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, resOwnedByEcho: 'kling' } }))
    assert.equal(ownedKling.find(c => c.name === 'owned_by')?.pass, false)
  })

  it('创建的业务 code 进校验：提交 / 单查 / external 复查 code 非 0 或未回都记未通过', () => {
    const badSubmit = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, klingCode: 1201 } }))
    const reqOk = badSubmit.find(c => c.name === '请求成功')
    assert.equal(reqOk?.pass, false)
    assert.equal(reqOk?.target, 'HTTP 2xx 且 code=0')
    assert.ok(String(reqOk?.actual).includes('code 1201'))
    // 创建用例没回 code 也不算成功
    const noCode = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, klingCode: null } }))
    assert.equal(noCode.find(c => c.name === '请求成功')?.pass, false)
    const badQuery = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, queryCode: 9 } }))
    const taskSt = badQuery.find(c => c.name === '任务状态')
    assert.equal(taskSt?.pass, false)
    assert.ok(String(taskSt?.actual).includes('code 9'))
    // 单查没回 code（HTTP 失败/响应缺字段）同样不算过
    const noQueryCode = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, queryCode: null } }))
    assert.equal(noQueryCode.find(c => c.name === '任务状态')?.pass, false)
    const badExt = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, externalQueryCode: 7 } }))
    const ext = badExt.find(c => c.name === 'external_task_ids')
    assert.equal(ext?.pass, false)
    assert.ok(String(ext?.actual).includes('code 7'))
    // external 复查没回 code 也不算过
    const noExtCode = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, externalQueryCode: null } }))
    assert.equal(noExtCode.find(c => c.name === 'external_task_ids')?.pass, false)
    const badExtHttp = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, externalQueryHttp: 500 } }))
    const extHttp = badExtHttp.find(c => c.name === 'external_task_ids')
    assert.equal(extHttp?.pass, false)
    assert.ok(String(extHttp?.actual).includes('HTTP 500'))
  })

  it('单查 task_id 与提交不一致：记异常，资源与状态不采信', () => {
    const checks = klingAssetBuildChecks(rec({
      targets: { ...voiceEcho, queryTaskIdMismatch: 'other-task' },
    }))
    const mism = checks.find(c => c.name === '单查任务')
    assert.equal(mism?.pass, false)
    assert.equal(mism?.target, 'task-1')
    assert.ok(String(mism?.actual).includes('other-task'))
    // 状态行也不再信这次查询带回来的 succeeded
    assert.equal(checks.find(c => c.name === '任务状态')?.pass, false)
    const clean = klingAssetBuildChecks(rec({ targets: { ...voiceEcho } }))
    assert.equal(clean.find(c => c.name === '单查任务')?.pass, true)
    assert.equal(clean.find(c => c.name === '任务状态')?.pass, true)
  })

  it('单查没返回这个任务：创建响应的 succeeded 不算数，「单查任务」「任务状态」都不通过', () => {
    const checks = klingAssetBuildChecks(rec({ targets: { ...voiceEcho, queryTaskSeen: null } }))
    const seen = checks.find(c => c.name === '单查任务')
    assert.equal(seen?.pass, false)
    assert.equal(seen?.actual, '按 task_id 单查未返回任务')
    assert.equal(checks.find(c => c.name === '任务状态')?.pass, false)
  })

  it('主体创建成功：回显 + tag + 绑音色 + 视频主体 voice_info 提示', () => {
    const checks = klingAssetBuildChecks(rec({
      kind: 'kling-element-create', caseId: 'kling:element-image-voice',
      targets: {
        externalTaskId: 'vt-1', externalIdEcho: 'vt-1', externalQueryTaskId: 'task-1', externalQueryExternalId: 'vt-1', externalQueryResId: 'e-1',
        klingCode: 0, queryCode: 0, externalQueryCode: 0, queryTaskSeen: true,
        resName: 'vt-el-ab12cd', elementId: 'e-1', resNameEcho: 'vt-el-ab12cd', resDescEcho: 'd', wantResDesc: 'd',
        resRefTypeEcho: 'image_refer', wantResRefType: 'image_refer', resStatusEcho: 'succeeded', resOwnedByEcho: 'user',
        wantResTag: 'o_102', resTagsEcho: 'o_102,o_108',
        wantElementVoiceId: 'v-1', resVoiceIdEcho: 'v-1',
        billUnit: '0', billQuota: '0', billListPrice: '0',
      },
    }))
    assert.equal(checks.filter(c => !c.info).every(c => c.pass), true)
    const typeCheck = checks.find(c => c.name === 'element_type')
    assert.equal(typeCheck?.pass, true)
    assert.equal(typeCheck?.actual, 'image_refer')
    assert.equal(checks.find(c => c.name === 'reference_type'), undefined)
    const videoEl = klingAssetBuildChecks(rec({
      kind: 'kling-element-create', caseId: 'kling:element-video',
      targets: {
        externalTaskId: 'vt-1', externalIdEcho: 'vt-1', externalQueryTaskId: 'task-1', externalQueryExternalId: 'vt-1', externalQueryResId: 'e-3',
        klingCode: 0,
        resName: 'vt-el-x', elementId: 'e-3', resNameEcho: 'vt-el-x', wantResDesc: 'd', resDescEcho: 'd',
        resRefTypeEcho: 'video_refer', wantResRefType: 'video_refer', resStatusEcho: 'succeeded', resOwnedByEcho: 'user',
        wantResTag: 'o_102', resVoiceInfoEcho: 'vv-2 · user',
        billUnit: '0', billQuota: '0', billListPrice: '0',
      },
    }))
    const tagInfo = videoEl.find(c => c.name === 'tag_list')
    assert.equal(tagInfo?.info, true)
    const voiceInfo = videoEl.find(c => c.name === 'element_voice_info')
    assert.equal(voiceInfo?.info, true)
    assert.equal(voiceInfo?.actual, 'vv-2 · user')
  })

  it('tag_list：多个目标标签要全部含在回显里', () => {
    const mk = (echo: string) => klingAssetBuildChecks(rec({
      kind: 'kling-element-create', caseId: 'kling:element-image',
      targets: { wantResTag: 'o_102,o_108', resTagsEcho: echo },
    })).find(c => c.name === 'tag_list')
    assert.equal(mk('o_102,o_108')?.pass, true)
    assert.equal(mk('o_108,o_102,o_999')?.pass, true)
    assert.equal(mk('o_102')?.pass, false)
    // 返回了 tag_list 但读不出 id：空串记未通过，不能当成没返回
    assert.equal(mk('')?.pass, false)
    assert.equal(mk('')?.info, undefined)
    assert.equal(mk('')?.actual, '空')
    const missing = klingAssetBuildChecks(rec({
      kind: 'kling-element-create', caseId: 'kling:element-image',
      targets: { wantResTag: 'o_102,o_108' },
    })).find(c => c.name === 'tag_list')
    assert.equal(missing?.info, true)
    assert.equal(missing?.actual, '未返回 tag_list')
  })

  it('官方主体回显：element_type 与 tag_list[].id，旧字段仍认', () => {
    const official = {
      element_id: 327469432062148,
      element_name: 'yaak-多图主体',
      element_type: 'image_refer',
      owned_by: '942542316484035785',
      status: 'succeed',
      tag_list: [{ id: 'o_102', name: '人物', description: 'None' }],
      element_voice_info: { voice_id: '953334675228465147', owned_by: '942542316484035785' },
    }
    assert.equal(klingAssetRefTypeEcho(official), 'image_refer')
    assert.equal(klingAssetTagEcho(official.tag_list), 'o_102')
    assert.equal(klingAssetIdStr(official.element_id), '327469432062148')
    // element_type 优先于 reference_type；没有类型字段才回落到 reference_type
    assert.equal(klingAssetRefTypeEcho({ element_type: 'video_refer', reference_type: 'image_refer' }), 'video_refer')
    assert.equal(klingAssetRefTypeEcho({ reference_type: 'image_refer' }), 'image_refer')
    assert.equal(klingAssetRefTypeEcho({}), null)
    assert.equal(klingAssetTagEcho([{ tag_id: 'o_102' }]), 'o_102')
    assert.equal(klingAssetTagEcho([{ name: '人物' }]), '')
    assert.equal(klingAssetTagEcho(undefined), null)
  })

  it('账单读任务上的单价和余额扣减，字符串与数字都认', () => {
    const bill = klingAssetBill({
      code: 0,
      data: {
        task_id: '954069293908886416',
        task_status: 'succeed',
        final_unit_deduction: '0.05',
        final_balance_deduction: { quota: '0', list_price: 0 },
        task_result: { voices: [{ voice_id: 'v-1' }] },
      },
    })
    assert.deepEqual(bill, { unit: '0.05', quota: '0', listPrice: '0' })
    assert.deepEqual(klingAssetBill({ data: { task_id: 't', final_unit_deduction: '', final_balance_deduction: {} } }), {
      unit: null, quota: null, listPrice: null,
    })
    assert.deepEqual(klingAssetBill(null), { unit: null, quota: null, listPrice: null })
    // 成功单查可以没有 task_result，账单仍在任务上；不可信的正文不采用
    const bare = {
      data: { task_id: 't', task_status: 'succeed', task_result: {}, final_unit_deduction: '0.05', final_balance_deduction: { quota: '1', list_price: '2' } },
    }
    assert.deepEqual(klingAssetBillTargets(bare, true), { billUnit: '0.05', billQuota: '1', billListPrice: '2' })
    assert.deepEqual(klingAssetBillTargets(bare, false), {})
  })

  it('旧的小猪默认图加载时换成装甲青年，手改过的链接不动', () => {
    const pig = 'https://p2-kling.klingai.com/kcdn/cdn-kcdn112452/kling-tob-release-note/ch12_6_pink_pig_front_ref.png'
    assert.equal(klingAssetUrlOrDefault(undefined, 'elementFront'), KLING_ASSET_DEFAULT_URLS.elementFront)
    assert.match(klingAssetUrlOrDefault(pig, 'elementFront'), /armerman_1-0130\.png/)
    assert.equal(klingAssetUrlOrDefault('https://img.example/mine.png', 'elementFront'), 'https://img.example/mine.png')
    assert.equal(klingAssetUrlOrDefault('', 'personFront'), '')
    assert.equal(klingAssetUrlOrDefault(undefined, 'personFront'), '')
  })

  it('自定义列表：找不到时本页没满记未通过、满了记提示', () => {
    const found = klingAssetBuildChecks(rec({
      kind: 'kling-voice-list', status: 200,
      targets: { klingCode: 0, listRows: 3, findTaskIds: 'vt-1' },
    }))
    assert.equal(found.find(c => c.name === '自定义列表')?.pass, true)
    const missed = klingAssetBuildChecks(rec({
      kind: 'kling-voice-list', status: 200,
      targets: { klingCode: 0, listRows: 3, findTaskIds: 'vt-1', listMissed: 'vt-1' },
    }))
    assert.equal(missed.find(c => c.name === '自定义列表')?.pass, false)
    const pageFull = klingAssetBuildChecks(rec({
      kind: 'kling-voice-list', status: 200,
      targets: { klingCode: 0, listRows: 100, findTaskIds: 'vt-1', listMissed: 'vt-1' },
    }))
    const fullCheck = pageFull.find(c => c.name === '自定义列表')
    assert.equal(fullCheck?.pass, true)
    assert.equal(fullCheck?.info, true)
    // 请求本身没过（HTTP 错或 code≠0）时不用「本页已满」提示分支，直接记未通过
    const fullErr = klingAssetBuildChecks(rec({
      kind: 'kling-voice-list', status: 500,
      targets: { klingCode: 10500, listRows: 100, findTaskIds: 'vt-1', listMissed: 'vt-1' },
    }))
    const fullErrCheck = fullErr.find(c => c.name === '自定义列表')
    assert.equal(fullErrCheck?.pass, false)
    assert.equal(fullErrCheck?.info, undefined)
    const noStructure = klingAssetBuildChecks(rec({ kind: 'kling-voice-list', status: 200, targets: { klingCode: 0 } }))
    assert.equal(noStructure.find(c => c.name === '自定义列表')?.pass, false)
  })

  it('官方列表：非空且含 owned_by=kling 才过，官方为空记未通过', () => {
    const ok = klingAssetBuildChecks(rec({
      kind: 'kling-voice-presets', status: 200,
      targets: { klingCode: 0, listRows: 3, presetHasOwned: true },
    }))
    assert.equal(ok.find(c => c.name === '官方列表')?.pass, true)
    const empty = klingAssetBuildChecks(rec({
      kind: 'kling-voice-presets', status: 200,
      targets: { klingCode: 0, listRows: 0 },
    }))
    assert.equal(empty.find(c => c.name === '官方列表')?.pass, false)
    const noOwned = klingAssetBuildChecks(rec({
      kind: 'kling-element-presets', status: 200,
      targets: { klingCode: 0, listRows: 2, presetHasOwned: false },
    }))
    assert.equal(noOwned.find(c => c.name === '官方列表')?.pass, false)
  })

  it('删除：音色只看 code=0，主体还要求复查 deleted', () => {
    const checks = klingAssetBuildChecks(rec({
      kind: 'kling-delete-elements',
      targets: {
        delItems: JSON.stringify([
          { resId: 'e-1', taskId: 'et-1' },
          { resId: 'e-2', taskId: null },
        ]),
        'del:e-1': JSON.stringify({ http: 200, code: 0, st: 'deleted', qhttp: 200, qcode: 0 }),
        'del:e-2': JSON.stringify({ http: 200, code: 0, st: '' }),
      },
    }))
    assert.equal(checks.length, 2)
    assert.equal(checks.every(c => c.pass), true)
    const notDeleted = klingAssetBuildChecks(rec({
      kind: 'kling-delete-elements',
      targets: {
        delItems: JSON.stringify([{ resId: 'e-1', taskId: 'et-1' }]),
        'del:e-1': JSON.stringify({ http: 200, code: 0, st: 'succeeded', qhttp: 200, qcode: 0 }),
      },
    }))
    assert.equal(notDeleted[0].pass, false)
    // 复查 HTTP 非 2xx（500 / 没跑到）时 deleted 也不算数
    const qErr = klingAssetBuildChecks(rec({
      kind: 'kling-delete-elements',
      targets: {
        delItems: JSON.stringify([{ resId: 'e-1', taskId: 'et-1' }]),
        'del:e-1': JSON.stringify({ http: 200, code: 0, st: 'deleted', qhttp: 500, qcode: 0 }),
      },
    }))
    assert.equal(qErr[0].pass, false)
    assert.ok(String(qErr[0].actual).includes('HTTP 500'))
    // 复查 2xx 但业务 code≠0 时 deleted 也不算数
    const qCodeErr = klingAssetBuildChecks(rec({
      kind: 'kling-delete-elements',
      targets: {
        delItems: JSON.stringify([{ resId: 'e-1', taskId: 'et-1' }]),
        'del:e-1': JSON.stringify({ http: 200, code: 0, st: 'deleted', qhttp: 200, qcode: 1201 }),
      },
    }))
    assert.equal(qCodeErr[0].pass, false)
    const qMiss = klingAssetBuildChecks(rec({
      kind: 'kling-delete-elements',
      targets: {
        delItems: JSON.stringify([{ resId: 'e-1', taskId: 'et-1' }]),
        'del:e-1': JSON.stringify({ http: 200, code: 0, st: 'deleted' }),
      },
    }))
    assert.equal(qMiss[0].pass, false)
    const voices = klingAssetBuildChecks(rec({
      kind: 'kling-delete-voices',
      targets: {
        delItems: JSON.stringify([{ resId: 'v-1', taskId: null }, { resId: 'v-2', taskId: null }]),
        'del:v-1': JSON.stringify({ http: 200, code: 0, st: '' }),
        'del:v-2': JSON.stringify({ http: 200, code: 1201, st: '' }),
      },
    }))
    assert.equal(voices[0].pass, true)
    assert.equal(voices[1].pass, false)
  })

  it('本轮没有可删资源时不发请求也记通过', () => {
    for (const kind of ['kling-delete-elements', 'kling-delete-voices'] as const) {
      const checks = klingAssetBuildChecks(rec({ kind, targets: { delNothing: true } }))
      assert.equal(checks.length, 1)
      assert.equal(checks[0].pass, true)
      assert.equal(checks[0].info, undefined)
      assert.match(String(checks[0].actual), /未发请求/)
    }
  })
})

describe('kind 分类', () => {
  it('管理类不含 omni-ref，删除单列', () => {
    assert.equal(klingIsManagementKind('kling-voice-create'), true)
    assert.equal(klingIsManagementKind('kling-element-list'), true)
    assert.equal(klingIsManagementKind('kling-delete-voices'), true)
    assert.equal(klingIsManagementKind('kling-omni-ref'), false)
    assert.equal(klingIsManagementKind('t2v'), false)
    assert.equal(klingIsAssetKind('kling-omni-ref'), true)
    assert.equal(klingIsAssetKind('kling-element-create'), true)
    assert.equal(klingIsAssetKind('t2v'), false)
    assert.equal(klingIsDeleteKind('kling-delete-elements'), true)
    assert.equal(klingIsDeleteKind('kling-voice-create'), false)
  })
})

describe('klingElementAutoVoiceId', () => {
  const el = { element_voice_info: { voice_id: 'auto-v', owned_by: '987654' } }

  it('视频主体且发送体没带 element_voice_id 才算顺带建出', () => {
    assert.equal(klingElementAutoVoiceId('kling:element-video', null, el), 'auto-v')
    // 发送体自己指定了音色：这是用户绑的，不算顺带建出
    assert.equal(klingElementAutoVoiceId('kling:element-video', 'v-9', el), null)
    // 官方（owned_by=kling）与别的用例都不算
    assert.equal(klingElementAutoVoiceId('kling:element-video', null, { element_voice_info: { voice_id: 'p-1', owned_by: 'kling' } }), null)
    assert.equal(klingElementAutoVoiceId('kling:element-image', null, el), null)
    assert.equal(klingElementAutoVoiceId('kling:element-video', null, {}), null)
  })
})

describe('klingFillPreviewSession', () => {
  const mk = () => {
    const s = klingSessionEmpty('ch-1', 'run-1', SIG)
    s.voiceId = 'v-1'
    s.presetVoiceId = 'pv-1'
    s.elementIds.plain = { taskId: 'et-1', elementId: 'e-1' }
    s.elementIds.video = { taskId: 'et-3', elementId: 'e-3' }
    return s
  }

  it('占位按用例槽位与规则替换；缺资源报缺失', () => {
    const s = mk()
    // 全能参考多图主体吃 plain 槽
    assert.deepEqual(
      klingFillPreviewSession('{"element_id":"{{element_id}}"}', 'kling:omni-element', s),
      { text: '{"element_id":"e-1"}', missing: null },
    )
    // 视频主体槽
    assert.equal(klingFillPreviewSession('{{element_id}}', 'kling:omni-element-video', s).text, 'e-3')
    // 官方音色吃 presetVoiceId，自定义音色用例吃 voiceId
    assert.equal(klingFillPreviewSession('{{voice_id}}', 'kling:omni-preset-voice', s).text, 'pv-1')
    assert.equal(klingFillPreviewSession('{{voice_id}}', 'kling:element-image-voice', s).text, 'v-1')
    // 会话里没有的占位：报缺失不发送
    const empty = klingSessionEmpty('ch-1', 'run-1', SIG)
    const miss = klingFillPreviewSession('{"element_id":"{{element_id}}"}', 'kling:omni-element', empty)
    assert.ok(miss.missing)
    assert.ok(miss.missing!.includes('element_id'))
    // 文本里没有相关占位：原样返回
    assert.deepEqual(klingFillPreviewSession('{"a":1}', 'kling:omni-element', empty), { text: '{"a":1}', missing: null })
  })
})
