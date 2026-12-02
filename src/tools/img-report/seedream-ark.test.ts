import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  IMG_SEEDREAM_ARK_CASES,
  IMG_SEEDREAM_ARK_ENDPOINT,
  IMG_SEEDREAM_ARK_SAFETY_ID,
  IMG_SEEDREAM_ARK_SLOW_TIMEOUT_MS,
  IMG_SEEDREAM_ARK_TIMEOUT_MS,
  imgLooksLikeSse,
  imgParseSeedreamArkEcho,
  imgParseSeedreamArkSse,
  imgSeedreamArkChecks,
  imgSeedreamArkErrorChecks,
  imgSeedreamArkRejectChecks,
  imgSeedreamArkRejectMatched,
  imgSeedreamArkRequest,
  imgSeedreamArkTargets,
  imgSeedreamFamily,
} from './seedream-ark.ts'
import { imgClassify } from './summary.ts'
import type { ImgRecord, ImgSeedreamArkEcho } from './types.ts'

const PRO = 'doubao-seedream-5-0-pro-260628'
const LITE = 'doubao-seedream-5-0-lite-260701'

function arkImage(w = 1024, h = 1024, format = 'jpeg', alphaRatio: number | null = null) {
  return { w, h, format, alphaRatio }
}

/** 手搓一份官方 2xx JSON，可控 created / model / size / 回显格式 / usage。 */
function arkJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    created: 1760000000,
    model: PRO,
    data: [{
      url: 'https://example.com/1.jpg',
      size: '1024x1024',
      output_format: 'jpeg',
      revised_prompt: 'a cat',
    }],
    usage: { generated_images: 1, input_images: 0, output_tokens: 4096, total_tokens: 4096 },
    ...overrides,
  }
}

function recordOf(part: Partial<ImgRecord>): ImgRecord {
  return { apiType: 'seedreamArk', status: 200, ok: true, checks: [], ...part } as ImgRecord
}

describe('imgSeedreamFamily', () => {
  it('识别 5.x 各系列，剥 vendor 前缀，大小写不敏感', () => {
    assert.equal(imgSeedreamFamily('doubao-seedream-5-5'), '5.5')
    assert.equal(imgSeedreamFamily('doubao-seedream-5-5-260701'), '5.5')
    assert.equal(imgSeedreamFamily('seedream-5-5-260701'), '5.5')
    assert.equal(imgSeedreamFamily(PRO), 'pro')
    assert.equal(imgSeedreamFamily('doubao-seedream-5-0-pro-260628'), 'pro')
    assert.equal(imgSeedreamFamily('vendor/sub/doubao-seedream-5-0-pro-260628'), 'pro')
    assert.equal(imgSeedreamFamily('vendor/seedream-5-0-flash'), 'flash')
    assert.equal(imgSeedreamFamily('DOUBAO-SEEDREAM-5-0-FLASH-2606'), 'flash')
    assert.equal(imgSeedreamFamily('doubao-seedream-5-0-lite'), 'lite')
    assert.equal(imgSeedreamFamily('doubao-seedream-5-0'), 'lite')
    assert.equal(imgSeedreamFamily('doubao-seedream-5-0-260628'), 'lite')
  })
  it('ep-xxx、4.x、其它模型都认不出（交给选择器）', () => {
    assert.equal(imgSeedreamFamily('ep-20261123-abc'), null)
    assert.equal(imgSeedreamFamily('foo-5-0-pro'), null)
    assert.equal(imgSeedreamFamily('doubao-seedream-5-0-pro-x'), null)
    assert.equal(imgSeedreamFamily('doubao-seedream-4-5-251128'), null)
    assert.equal(imgSeedreamFamily('doubao-seedream-4-0-250828'), null)
    assert.equal(imgSeedreamFamily('gpt-image-2'), null)
    assert.equal(imgSeedreamFamily(''), null)
    assert.equal(imgSeedreamFamily(null as unknown as string), null)
  })
})

describe('IMG_SEEDREAM_ARK_CASES', () => {
  it('每个系列的用例数与方案一致', () => {
    assert.equal(IMG_SEEDREAM_ARK_CASES.pro.length, 13)
    assert.equal(IMG_SEEDREAM_ARK_CASES.flash.length, 13)
    assert.equal(IMG_SEEDREAM_ARK_CASES['5.5'].length, 13)
    assert.equal(IMG_SEEDREAM_ARK_CASES.lite.length, 10)
  })

  it('严格拒绝用例与合法基线只差一个变量：每条恰好动了它标的那组字段', () => {
    // 每条 N 用例应只动它标的那个变量（合成参考图不算请求参数）
    const REJECT_FIELDS: Record<string, string[]> = {
      '拒绝 · size=4K': ['size'],
      '拒绝 · size=512x512': ['size'],
      '拒绝 · size=3000x3000': ['size'],
      '拒绝 · size=1K': ['size'],
      '拒绝 · size=1024x1024': ['size'],
      '拒绝 · jpeg + transparent': ['output_format', 'background'],
      '拒绝 · 图层拆分带 2 张参考图': ['layer_decomposition'],
    }
    for (const [family, cases] of Object.entries(IMG_SEEDREAM_ARK_CASES)) {
      for (const c of cases) {
        const strict = typeof c.params.strictReject === 'string'
        if (!strict) continue
        const offending = Object.keys(c.params).filter(k => k !== 'strictReject' && k !== 'lenientParams' && k !== 'noAuth')
        assert.deepEqual(offending.sort(), [...REJECT_FIELDS[c.name]].sort(), `${family} ${c.name}`)
        assert.ok(REJECT_FIELDS[c.name].includes(String(c.params.strictReject)) || c.name === '拒绝 · jpeg + transparent', `${family} ${c.name}`)
      }
    }
    // 缺鉴权用例每个系列都有，且只带 noAuth 标记
    for (const [family, cases] of Object.entries(IMG_SEEDREAM_ARK_CASES)) {
      const auth = cases.filter(c => c.params.noAuth === true)
      assert.equal(auth.length, 1, family)
      assert.equal(auth[0].name, '拒绝 · 缺少鉴权')
    }
  })

  it('5.5 精确上限落在 4.63M–8.30M，超过上限的尺寸只在 5.5 上严格拒绝', () => {
    const high = IMG_SEEDREAM_ARK_CASES['5.5'].find(c => c.name === '精确上限 2880×2880')
    assert.ok(high)
    const req = imgSeedreamArkRequest('doubao-seedream-5-5-260701', 'x', high.params, 0, '5.5')
    assert.equal(req.body.size, '2880x2880')
    assert.equal(req.body.image, undefined)
    // 要数透明像素的两条必须要 b64_json：成片 URL 跨域，浏览器读得到宽高、读不到像素
    for (const name of ['精确 1280×720 · 文生 RGBA', '1.5K · 3 参考图 · transparent']) {
      const c = IMG_SEEDREAM_ARK_CASES['5.5'].find(item => item.name === name)
      assert.ok(c)
      const sent = imgSeedreamArkRequest('doubao-seedream-5-5-260701', 'x', c.params, c.synthRefs?.count ?? 0, '5.5')
      assert.equal(sent.body.response_format, 'b64_json', name)
      assert.equal(sent.body.background, 'transparent', name)
      assert.equal(sent.body.output_format, 'png', name)
    }
    assert.equal(req.timeoutMs, IMG_SEEDREAM_ARK_TIMEOUT_MS)
    const over = IMG_SEEDREAM_ARK_CASES['5.5'].find(c => c.name === '拒绝 · size=3000x3000')
    assert.ok(over)
    assert.equal(over.params.strictReject, 'size')
    const overReq = imgSeedreamArkRequest('doubao-seedream-5-5-260701', 'x', over.params, 0, '5.5')
    assert.equal(overReq.body.size, '3000x3000')
    const t = imgSeedreamArkTargets(overReq.body, '5.5', over.params)
    assert.equal(t.strictReject, true)
    assert.equal(t.rejectCheck, 'size')
    assert.equal(t._of, undefined)
    for (const family of ['pro', 'flash', 'lite'] as const) {
      assert.equal(IMG_SEEDREAM_ARK_CASES[family].some(c => c.name === '精确上限 2880×2880' || c.name === '拒绝 · size=3000x3000'), false, family)
    }
  })
})

describe('imgSeedreamArkRequest', () => {
  it('只发官方字段，永远不发 seed / n', () => {
    const { body } = imgSeedreamArkRequest(PRO, '猫', { size: '1K', seed: 42, n: 2, output_format: 'png', strictReject: 'x' }, 0, 'pro')
    assert.equal(body.seed, undefined)
    assert.equal(body.n, undefined)
    assert.equal(body.strictReject, undefined)
    assert.equal(body.size, '1K')
    assert.equal(body.output_format, 'png')
    assert.equal(body.model, PRO)
    assert.equal(body.prompt, '猫')
  })
  it('参考图：1 张是字符串，多张是数组，没有就不发 image', () => {
    assert.equal(imgSeedreamArkRequest(PRO, 'x', {}, 0, 'pro').body.image, undefined)
    assert.equal(imgSeedreamArkRequest(PRO, 'x', {}, 1, 'pro').body.image, '__REF_1_DATAURI__')
    assert.deepEqual(imgSeedreamArkRequest(PRO, 'x', {}, 3, 'pro').body.image, ['__REF_1_DATAURI__', '__REF_2_DATAURI__', '__REF_3_DATAURI__'])
  })
  it('noAuth 标记与超时：缺鉴权 / 流式 / 图层拆分', () => {
    assert.equal(imgSeedreamArkRequest(PRO, 'x', { noAuth: true }, 0, 'pro').noAuth, true)
    assert.equal(imgSeedreamArkRequest(PRO, 'x', {}, 0, 'pro').timeoutMs, IMG_SEEDREAM_ARK_TIMEOUT_MS)
    assert.equal(imgSeedreamArkRequest(LITE, 'x', { stream: true }, 0, 'lite').timeoutMs, IMG_SEEDREAM_ARK_SLOW_TIMEOUT_MS)
    assert.equal(imgSeedreamArkRequest(PRO, 'x', { layer_decomposition: true }, 1, 'pro').timeoutMs, IMG_SEEDREAM_ARK_SLOW_TIMEOUT_MS)
  })
  it('stream 只在 lite 上按 SSE 读，其它系列 body 里照发但标记为 false', () => {
    assert.equal(imgSeedreamArkRequest(LITE, 'x', { stream: true }, 0, 'lite').stream, true)
    assert.equal(imgSeedreamArkRequest(LITE, 'x', { stream: true }, 0, 'lite').body.stream, true)
    assert.equal(imgSeedreamArkRequest(PRO, 'x', { stream: true }, 0, 'pro').stream, false)
    assert.equal(imgSeedreamArkRequest(PRO, 'x', { stream: true }, 0, 'pro').body.stream, true)
  })
})

describe('imgSeedreamArkTargets', () => {
  it('_of 取显式 output_format，否则系列默认；bgReq / refCount 进目标', () => {
    const { body } = imgSeedreamArkRequest('doubao-seedream-5-5-260701', 'x', {}, 0, '5.5')
    assert.equal(imgSeedreamArkTargets(body, '5.5', {})._of, 'png')
    assert.equal(imgSeedreamArkTargets(imgSeedreamArkRequest(PRO, 'x', {}, 0, 'pro').body, 'pro', {})._of, 'jpeg')
    assert.equal(imgSeedreamArkTargets(imgSeedreamArkRequest(PRO, 'x', { output_format: 'png' }, 0, 'pro').body, 'pro', {})._of, 'png')
    const t = imgSeedreamArkTargets(imgSeedreamArkRequest('doubao-seedream-5-5-260701', 'x', { background: 'transparent' }, 2, '5.5').body, '5.5', {})
    assert.equal(t.bgReq, 'transparent')
    assert.equal(t.refCount, 2)
  })
  it('组图 / 宽松流式 / safety / lenientParams 进目标', () => {
    const req = imgSeedreamArkRequest(LITE, 'x', { sequential_image_generation: 'auto', sequential_image_generation_options: { max_images: 2 } }, 0, 'lite')
    assert.equal(imgSeedreamArkTargets(req.body, 'lite', {}).seqMax, 2)
    const proStream = imgSeedreamArkRequest(PRO, 'x', { stream: true, sequential_image_generation: 'auto', sequential_image_generation_options: { max_images: 2 }, lenientParams: ['stream'] }, 0, 'pro')
    const t = imgSeedreamArkTargets(proStream.body, 'pro', { lenientParams: ['stream'] })
    assert.equal(t.lenientStream, true)
    assert.equal(t.stream, undefined)
    assert.deepEqual(t.lenientParams, ['stream'])
    const liteStream = imgSeedreamArkRequest(LITE, 'x', { stream: true }, 0, 'lite')
    assert.equal(imgSeedreamArkTargets(liteStream.body, 'lite', {}).stream, true)
    const safety = imgSeedreamArkRequest(PRO, 'x', { safety_identifier: IMG_SEEDREAM_ARK_SAFETY_ID }, 0, 'pro')
    assert.equal(imgSeedreamArkTargets(safety.body, 'pro', {}).safetyId, IMG_SEEDREAM_ARK_SAFETY_ID)
  })
  it('图层拆分：不设全局 _of，格式进 layerFormat；严格拒绝早退', () => {
    const req = imgSeedreamArkRequest(PRO, 'x', { layer_decomposition: true, layer_decomposition_options: { max_images: 4, text_recognition: true }, size: '1K' }, 1, 'pro')
    const t = imgSeedreamArkTargets(req.body, 'pro', { layer_decomposition: true })
    assert.equal(t.layerDecomposition, true)
    assert.equal(t.layerFormat, 'jpeg')
    assert.equal(t.layerMax, 4)
    assert.equal(t.layerOcr, true)
    assert.equal(t._of, undefined)
    const strict = imgSeedreamArkTargets(imgSeedreamArkRequest(PRO, 'x', { size: '4K', strictReject: 'size' }, 0, 'pro').body, 'pro', { strictReject: 'size' })
    assert.equal(strict.strictReject, true)
    assert.equal(strict.rejectCheck, 'size')
    assert.equal(strict._of, undefined)
    const auth = imgSeedreamArkTargets(imgSeedreamArkRequest(PRO, 'x', { noAuth: true }, 0, 'pro').body, 'pro', { noAuth: true })
    assert.equal(auth.strictReject, true)
    assert.equal(auth.expectedHttp, 401)
  })
})

describe('imgParseSeedreamArkEcho', () => {
  it('逐项回显与图片对齐；data[] 带 error 的项不算图只进 errors', () => {
    const echo = imgParseSeedreamArkEcho({
      created: 1760000000,
      model: LITE,
      safety_identifier: IMG_SEEDREAM_ARK_SAFETY_ID,
      data: [
        { url: 'https://example.com/1.png', size: '2048x2048' },
        { error: { code: 'SensitiveContent', message: 'nope' } },
        { b64_json: 'QUJD', size: '1024x1024' },
      ],
      usage: { generated_images: 2, input_images: 1, output_tokens: 2048, total_tokens: 2048 },
    })
    assert.equal(echo.items.length, 2)
    assert.equal(echo.items[0].size, '2048x2048')
    assert.equal(echo.items[1].size, '1024x1024')
    assert.deepEqual(echo.errors, [{ code: 'SensitiveContent', message: 'nope' }])
    assert.equal(echo.safetyIdentifier, IMG_SEEDREAM_ARK_SAFETY_ID)
    assert.equal(echo.usage?.generatedImages, 2)
    assert.equal(echo.usage?.inputImages, 1)
  })
})

describe('imgParseSeedreamArkSse', () => {
  it('partial_succeeded 收 url / b64，partial_failed 与顶层 error 记 errors，completed.usage 按公式核', () => {
    const raw = [
      ': keepalive',
      '',
      'data: {"type":"image_generation.partial_succeeded","url":"https://example.com/a.png","size":"1024x1024","image_index":0}',
      'data: {"type":"image_generation.partial_failed","error":{"code":"SensitiveContent","message":"blocked"}}',
      'data: {"type":"image_generation.completed","usage":{"generated_images":1,"output_tokens":4096,"total_tokens":4096}}',
      'data: [DONE]',
    ].join('\n')
    const sse = imgParseSeedreamArkSse(raw)
    assert.equal(sse.images.length, 1)
    assert.equal(sse.images[0].url, 'https://example.com/a.png')
    assert.equal(sse.images[0].size, '1024x1024')
    assert.equal(sse.echo.items.length, 1)
    assert.deepEqual(sse.echo.errors, [{ code: 'SensitiveContent', message: 'blocked' }])
    assert.equal(sse.echo.usage?.outputTokens, 4096)
  })
})

describe('imgSeedreamArkRejectChecks / imgSeedreamArkRejectMatched', () => {
  const errorJson = JSON.stringify({ error: { code: 'InvalidParameter', message: 'size 4K 不在枚举内' } })

  it('严格拒绝只认 4xx（不含 401/403/408/429），缺鉴权只认 401', () => {
    const t = { strictReject: true, rejectCheck: 'size' }
    assert.equal(imgSeedreamArkRejectMatched(400, false, t), true)
    assert.equal(imgSeedreamArkRejectMatched(422, false, t), true)
    assert.equal(imgSeedreamArkRejectMatched(401, false, t), false)
    assert.equal(imgSeedreamArkRejectMatched(403, false, t), false)
    assert.equal(imgSeedreamArkRejectMatched(408, false, t), false)
    assert.equal(imgSeedreamArkRejectMatched(429, false, t), false)
    assert.equal(imgSeedreamArkRejectMatched(200, false, t), false)
    assert.equal(imgSeedreamArkRejectMatched(500, false, t), false)
    assert.equal(imgSeedreamArkRejectMatched(200, true, t), false)
    assert.equal(imgSeedreamArkRejectMatched(401, false, { strictReject: true, expectedHttp: 401, rejectCheck: '鉴权' }), true)
    assert.equal(imgSeedreamArkRejectMatched(403, false, { strictReject: true, expectedHttp: 401, rejectCheck: '鉴权' }), false)
  })

  it('被拒通过要带官方错误体；接受出图记未通过', () => {
    const ok = imgSeedreamArkRejectChecks({ status: 400, ok: false, raw: errorJson, targets: { strictReject: true, rejectCheck: 'size' } })
    assert.equal(ok.every(row => row.pass), true)
    const noBody = imgSeedreamArkRejectChecks({ status: 400, ok: false, raw: '<html>bad</html>', targets: { strictReject: true, rejectCheck: 'size' } })
    assert.equal(noBody.some(row => !row.pass), true)
    const accepted = imgSeedreamArkRejectChecks({ status: 200, ok: true, raw: '', targets: { strictReject: true, rejectCheck: 'size' } })
    assert.equal(accepted[0].pass, false)
    assert.ok(String(accepted[0].actual).includes('已出图'))
    const err = imgSeedreamArkErrorChecks(JSON.stringify({ error: { code: '', message: 'x' } }))
    assert.equal(err.find(row => row.name === '错误体 · code')?.pass, false)
    assert.equal(err.find(row => row.name === '错误体 · message')?.pass, true)
  })

  it('imgClassify：拒绝命中且错误体齐全是通过，错误体不齐是未通过', () => {
    const pass = imgSeedreamArkRejectChecks({ status: 400, ok: false, raw: errorJson, targets: { strictReject: true, rejectCheck: 'size' } })
    assert.equal(imgClassify(recordOf({ status: 400, ok: false, targets: { strictReject: true, rejectCheck: 'size' }, checks: pass })), 'pass')
    const fail = imgSeedreamArkRejectChecks({ status: 400, ok: false, raw: 'no json', targets: { strictReject: true, rejectCheck: 'size' } })
    assert.equal(imgClassify(recordOf({ status: 400, ok: false, targets: { strictReject: true, rejectCheck: 'size' }, checks: fail })), 'fail')
    // 401 缺鉴权
    const auth = imgSeedreamArkRejectChecks({ status: 401, ok: false, raw: errorJson, targets: { strictReject: true, expectedHttp: 401, rejectCheck: '鉴权' } })
    assert.equal(imgClassify(recordOf({ status: 401, ok: false, targets: { strictReject: true, expectedHttp: 401, rejectCheck: '鉴权' }, checks: auth })), 'pass')
  })
})

describe('imgSeedreamArkChecks', () => {
  const echoOf = (json: unknown): ImgSeedreamArkEcho => imgParseSeedreamArkEcho(json)

  it('2xx JSON：created / model / 系列 / size / output_format / usage / 水印 info', () => {
    const checks = imgSeedreamArkChecks({
      status: 200, ok: true,
      targets: { _of: 'jpeg', seedreamFamily: 'pro', refCount: 0 },
      echo: echoOf(arkJson()),
      images: [arkImage()],
      family: 'pro', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    const byName = (n: string) => checks.find(row => row.name === n)
    assert.equal(byName('参数回显 · created')?.pass, true)
    assert.equal(byName('参数回显 · model')?.pass, true)
    assert.equal(byName('模型回显 · 系列')?.pass, true)
    assert.equal(byName('参数回显 · size')?.pass, true)
    assert.equal(byName('参数回显 · output_format')?.pass, true)
    assert.equal(byName('用量字段 · generated_images')?.pass, true)
    assert.equal(byName('用量字段 · output_tokens')?.pass, true)
    assert.equal(byName('用量字段 · total_tokens')?.pass, true)
    assert.equal(byName('用量字段 · input_images')?.pass, true)
    assert.equal(byName('参数回显 · watermark')?.info, true)
  })

  it('缺 usage 记未通过；系列不符（选择器模型）追加提示', () => {
    const noUsage = imgSeedreamArkChecks({
      status: 200, ok: true, targets: { _of: 'jpeg', seedreamFamily: 'pro', refCount: 0 },
      echo: echoOf({ ...arkJson(), usage: undefined }),
      images: [arkImage()], family: 'pro', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    assert.equal(noUsage.find(row => row.name === '用量字段 · output_tokens')?.pass, false)
    const wrongFamily = imgSeedreamArkChecks({
      status: 200, ok: true, targets: { _of: 'jpeg', seedreamFamily: 'pro', refCount: 0 },
      echo: echoOf(arkJson({ model: 'ep-20261123-abc' })),
      images: [arkImage()], family: 'pro', familyFromPicker: true, lenient: false, rawSnippet: '',
    })
    const fam = wrongFamily.find(row => row.name === '模型回显 · 系列')
    assert.equal(fam?.pass, false)
    assert.ok(String(fam?.actual).includes('模型框未识别，可能选错了系列'))
  })

  it('5.5：background 回显必须存在且等值；transparent 要 alpha ≥ 1%', () => {
    const json55 = { ...arkJson({ model: 'doubao-seedream-5-5-260701', data: [{ url: 'https://x/1.png', size: '1024x1024', output_format: 'png', background: 'transparent' }] }) }
    const checks = imgSeedreamArkChecks({
      status: 200, ok: true,
      targets: { _of: 'png', bgReq: 'transparent', seedreamFamily: '5.5', refCount: 0 },
      echo: echoOf(json55),
      images: [arkImage(1024, 1024, 'png', 0.4)],
      family: '5.5', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    assert.equal(checks.find(row => row.name === '参数回显 · background')?.pass, true)
    assert.equal(checks.find(row => row.name === '透明背景')?.pass, true)
    const noAlpha = imgSeedreamArkChecks({
      status: 200, ok: true,
      targets: { _of: 'png', bgReq: 'transparent', seedreamFamily: '5.5', refCount: 0 },
      echo: echoOf(json55),
      images: [arkImage(1024, 1024, 'png', 0)],
      family: '5.5', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    assert.equal(noAlpha.find(row => row.name === '透明背景')?.pass, false)
  })

  it('pro / flash：transparent 的 alpha 只记 info，不参与通过失败', () => {
    const json = arkJson({ data: [{ url: 'https://x/1.png', size: '1024x1024', output_format: 'png' }] })
    const checks = imgSeedreamArkChecks({
      status: 200, ok: true,
      targets: { _of: 'png', bgReq: 'transparent', seedreamFamily: 'pro', refCount: 1 },
      echo: echoOf(json),
      images: [arkImage(1024, 1024, 'png', 0)],
      family: 'pro', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    const row = checks.find(item => item.name === '透明背景')
    assert.equal(row?.info, true)
    assert.equal(row?.pass, true)
    assert.equal(row?.actual, 'alpha 0.0%')

    const unsampled = imgSeedreamArkChecks({
      status: 200, ok: true,
      targets: { _of: 'png', bgReq: 'transparent', seedreamFamily: 'flash', refCount: 1 },
      echo: echoOf(json),
      images: [arkImage(1024, 1024, 'png')],
      family: 'flash', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    const un = unsampled.find(item => item.name === '透明背景')
    assert.equal(un?.info, true)
    assert.equal(un?.pass, true)
    assert.equal(un?.actual, '未能读取像素')
  })

  it('图层拆分：底图 + 层 + max_images + text_recognition；token 只记 info', () => {
    const json = {
      ...arkJson(),
      data: [
        { url: 'https://x/base.jpg', size: '1024x1024', output_format: 'jpeg', z_index: 0, text_recognition: { lines: [] } },
        { b64_json: 'AAAA', size: '512x512', output_format: 'png', z_index: 1, bounding_box: { absolute: [0, 0, 512, 512], normalized: [0, 0, 500, 500] } },
      ],
      usage: { generated_images: 2, input_images: 1, output_tokens: 9999, total_tokens: 9999 },
    }
    const checks = imgSeedreamArkChecks({
      status: 200, ok: true,
      targets: { layerDecomposition: true, layerFormat: 'jpeg', layerMax: 4, layerOcr: true, seedreamFamily: 'pro', refCount: 1 },
      echo: echoOf(json),
      images: [arkImage(1024, 1024, 'jpeg'), arkImage(512, 512, 'png')],
      family: 'pro', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    const byName = (n: string) => checks.find(row => row.name === n)
    assert.equal(byName('图层拆分 · 底图')?.pass, true)
    assert.equal(byName('图层拆分 · 层1')?.pass, true)
    assert.equal(byName('图层拆分 · max_images')?.pass, true)
    assert.equal(byName('图层拆分 · text_recognition')?.info, true)
    assert.equal(byName('用量字段 · output_tokens')?.info, true)
    assert.equal(byName('用量字段 · total_tokens')?.info, true)
    assert.equal(byName('用量字段 · generated_images')?.pass, true)

    const badZ = echoOf({ ...json, data: [json.data[0], { ...(json.data[1] as object), z_index: 7 }] })
    const fail = imgSeedreamArkChecks({
      status: 200, ok: true,
      targets: { layerDecomposition: true, layerFormat: 'jpeg', seedreamFamily: 'pro', refCount: 1 },
      echo: badZ,
      images: [arkImage(1024, 1024, 'jpeg'), arkImage(512, 512, 'png')],
      family: 'pro', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    assert.equal(fail.find(row => row.name === '图层拆分 · 层7')?.pass, false)
  })

  it('图层拆分：层排在底图前面也通过；z 集合不是 1..n 或重复都未通过', () => {
    const layerItem = { b64_json: 'AAAA', size: '512x512', output_format: 'png', z_index: 1, bounding_box: { absolute: [0, 0, 512, 512], normalized: [0, 0, 500, 500] } }
    const baseItem = { url: 'https://x/base.jpg', size: '1024x1024', output_format: 'jpeg', z_index: 0 }
    const usage = { generated_images: 2, input_images: 1, output_tokens: 9999, total_tokens: 9999 }
    const targets = { layerDecomposition: true, layerFormat: 'jpeg', seedreamFamily: 'pro', refCount: 1 }
    // 层在底图之前：按 z_index 认位置
    const shuffled = imgSeedreamArkChecks({
      status: 200, ok: true, targets,
      echo: echoOf({ created: 1, model: PRO, data: [layerItem, baseItem], usage }),
      images: [arkImage(512, 512, 'png'), arkImage(1024, 1024, 'jpeg')],
      family: 'pro', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    assert.equal(shuffled.find(row => row.name === '图层拆分 · 底图')?.pass, true)
    assert.equal(shuffled.find(row => row.name === '图层拆分 · 层1')?.pass, true)

    // z 集合 {0,2,5}：缺 1、超界
    const badSet = imgSeedreamArkChecks({
      status: 200, ok: true, targets,
      echo: echoOf({ created: 1, model: PRO, data: [baseItem, { ...layerItem, z_index: 2 }, { ...layerItem, z_index: 5 }], usage }),
      images: [arkImage(1024, 1024, 'jpeg'), arkImage(512, 512, 'png'), arkImage(512, 512, 'png')],
      family: 'pro', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    assert.equal(badSet.find(row => row.name === '图层拆分 · 层2')?.pass, true)
    assert.equal(badSet.find(row => row.name === '图层拆分 · 层5')?.pass, false)

    // z 重复：两个 1
    const dup = imgSeedreamArkChecks({
      status: 200, ok: true, targets,
      echo: echoOf({ created: 1, model: PRO, data: [baseItem, layerItem, layerItem], usage }),
      images: [arkImage(1024, 1024, 'jpeg'), arkImage(512, 512, 'png'), arkImage(512, 512, 'png')],
      family: 'pro', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    const dupRows = dup.filter(row => row.name === '图层拆分 · 层1')
    assert.equal(dupRows.length, 2)
    assert.equal(dupRows.filter(row => row.pass).length, 1)
  })

  it('组图：张数 1~max，失败项记 info', () => {
    const json = {
      ...arkJson({ model: LITE }),
      data: [
        { url: 'https://x/1.jpg', size: '2048x2048' },
        { error: { code: 'SensitiveContent', message: 'blocked' } },
      ],
      usage: { generated_images: 1, output_tokens: 16384, total_tokens: 16384 },
    }
    const checks = imgSeedreamArkChecks({
      status: 200, ok: true,
      targets: { _of: 'jpeg', seqMax: 2, seedreamFamily: 'lite', refCount: 2 },
      echo: echoOf(json),
      images: [arkImage(2048, 2048, 'jpeg')],
      family: 'lite', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    assert.equal(checks.find(row => row.name === '组图 · 张数')?.pass, true)
    assert.equal(checks.find(row => row.name === '组图 · 失败项')?.info, true)
    // lite 不查 input_images
    assert.equal(checks.some(row => row.name === '用量字段 · input_images'), false)
  })

  it('非流式 2xx 没有图：记「返回张数」未通过', () => {
    const checks = imgSeedreamArkChecks({
      status: 200, ok: false,
      targets: { _of: 'jpeg', seedreamFamily: 'pro' },
      echo: echoOf({ created: 1, model: PRO, data: [], usage: { generated_images: 0, output_tokens: 0, total_tokens: 0 } }),
      images: [],
      family: 'pro', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    const row = checks.find(item => item.name === '返回张数')
    assert.equal(row?.pass, false)
    assert.equal(row?.target, '≥ 1')
  })

  it('宽松用例的目标带 rejectCheck（首个被忽略参数），4xx 通过行有名字', () => {
    const params = { sequential_image_generation: 'auto', sequential_image_generation_options: { max_images: 2 }, stream: true, lenientParams: ['sequential_image_generation', 'sequential_image_generation_options', 'stream'] }
    const { body } = imgSeedreamArkRequest(PRO, 'x', params, 0, 'pro')
    const t = imgSeedreamArkTargets(body, 'pro', params)
    assert.equal(t.rejectCheck, 'sequential_image_generation')
    assert.equal(t.lenientStream, true)
    // lite 宽松用例按第一个 lenient 参数取
    const lite = imgSeedreamArkTargets(imgSeedreamArkRequest(LITE, 'x', { background: 'transparent', lenientParams: ['background', 'optimize_prompt_options'] }, 0, 'lite').body, 'lite', { lenientParams: ['background', 'optimize_prompt_options'] })
    assert.equal(lite.rejectCheck, 'background')
  })

  it('宽松用例 2xx：忽略参数记 info，stream 宽松只认恰好 1 张的 JSON', () => {
    const checks = imgSeedreamArkChecks({
      status: 200, ok: true,
      targets: { _of: 'jpeg', lenientStream: true, seqMax: 2, lenientParams: ['stream'], seedreamFamily: 'pro', refCount: 0 },
      echo: echoOf(arkJson()),
      images: [arkImage()],
      family: 'pro', familyFromPicker: false, lenient: true, rawSnippet: '{}',
    })
    const ignored = checks.find(row => row.name === '参数被渠道忽略（官方未承诺报错）')
    assert.equal(ignored?.info, true)
    assert.equal(ignored?.pass, true)
    assert.equal(checks.find(row => row.name === 'stream 应被忽略：官方返回 JSON')?.pass, true)
    assert.equal(checks.find(row => row.name === '组图 · 张数')?.info, true)
    // 2xx 拿到的是 SSE：记未通过
    const sseChecks = imgSeedreamArkChecks({
      status: 200, ok: false,
      targets: { lenientStream: true, lenientParams: ['stream'], seedreamFamily: 'pro' },
      echo: null, images: [],
      family: 'pro', familyFromPicker: false, lenient: true,
      rawSnippet: 'data: {"type":"image_generation.partial_succeeded","url":"https://x/a.jpg"}\ndata: [DONE]',
    })
    assert.equal(sseChecks.find(row => row.name === 'stream 应被忽略：官方返回 JSON')?.pass, false)
    assert.equal(imgClassify(recordOf({ ok: false, status: 200, targets: { lenientStream: true }, checks: [{ name: 'stream 应被忽略：官方返回 JSON', target: 'JSON', actual: 'SSE', pass: false }] })), 'fail')
  })

  it('lite 流式：partial_succeeded / size / completed.usage', () => {
    const raw = [
      'data: {"type":"image_generation.partial_succeeded","url":"https://x/a.png","size":"1024x1024","image_index":0}',
      'data: {"type":"image_generation.completed","usage":{"generated_images":1,"output_tokens":4096,"total_tokens":4096}}',
    ].join('\n')
    const sse = imgParseSeedreamArkSse(raw)
    const checks = imgSeedreamArkChecks({
      status: 200, ok: true,
      targets: { stream: true, seqMax: 2, seedreamFamily: 'lite' },
      echo: sse.echo,
      images: [arkImage(1024, 1024, 'png')],
      family: 'lite', familyFromPicker: false, lenient: false, rawSnippet: raw,
    })
    const byName = (n: string) => checks.find(row => row.name === n)
    assert.equal(byName('流式输出 · partial_succeeded')?.pass, true)
    assert.equal(byName('流式输出 · 图1 size')?.pass, true)
    assert.equal(byName('流式输出 · usage.output_tokens')?.pass, true)
    assert.equal(byName('流式输出 · usage.total_tokens')?.pass, true)
    const empty = imgSeedreamArkChecks({
      status: 200, ok: false, targets: { stream: true }, echo: sse.echo, images: [],
      family: 'lite', familyFromPicker: false, lenient: false, rawSnippet: '',
    })
    assert.equal(empty.find(row => row.name === '流式输出 · partial_succeeded')?.pass, false)
  })

  it('imgLooksLikeSse：data:/event: 开头或含 data: 行的非 JSON 算流', () => {
    assert.equal(imgLooksLikeSse('data: {"a":1}\ndata: [DONE]'), true)
    assert.equal(imgLooksLikeSse('  event: ping\ndata: {}'), true)
    assert.equal(imgLooksLikeSse('{"data":[{"url":"x"}]}'), false)
    assert.equal(imgLooksLikeSse('xx\ndata: y'), true)
    assert.equal(imgLooksLikeSse(''), false)
  })
})
