import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  IMG_MINIMAX_CASES,
  IMG_MINIMAX_EDITS,
  IMG_MINIMAX_ERROR_TYPE_BY_STATUS,
  IMG_MINIMAX_GENERATIONS,
  IMG_MINIMAX_MODEL,
  imgMinimaxAreaPixels,
  imgMinimaxChecks,
  imgMinimaxApplyContextIrTargets,
  imgMinimaxContextIrChecks,
  imgMinimaxContextIrTargets,
  imgMinimaxErrorChecks,
  imgMinimaxHasSplit,
  imgMinimaxPath,
  imgMinimaxQuote,
  imgMinimaxRates,
  imgMinimaxRejectChecks,
  imgMinimaxRejectMatched,
  imgMinimaxRequest,
  imgMinimaxTargets,
  imgMinimaxUrl,
  imgMinimaxStreamChecks,
  imgParseMinimaxContextIr,
  imgParseMinimaxEcho,
  imgParseMinimaxSse,
} from './minimax.ts'
import { imgClassify } from './summary.ts'
import type { ImgMinimaxEcho, ImgRecord } from './types.ts'

const RATES = { text: 2.3, imageIn: 1.5, imageOut: 3.8 }

describe('imgMinimaxUrl', () => {
  it('oinone、ainowork 加一次 /minimax，官方主机不加', () => {
    assert.equal(
      imgMinimaxUrl('https://api.oinone.top', IMG_MINIMAX_GENERATIONS),
      'https://api.oinone.top/minimax/v1/images/generations',
    )
    assert.equal(
      imgMinimaxUrl('https://hk.ainowork.ai/', IMG_MINIMAX_EDITS),
      'https://hk.ainowork.ai/minimax/v1/images/edits',
    )
    assert.equal(
      imgMinimaxUrl('https://api.ainowork.ai', IMG_MINIMAX_GENERATIONS),
      'https://api.ainowork.ai/minimax/v1/images/generations',
    )
    assert.equal(
      imgMinimaxUrl('https://api.minimax.io', IMG_MINIMAX_GENERATIONS),
      'https://api.minimax.io/v1/images/generations',
    )
    assert.equal(
      imgMinimaxUrl('https://api.minimax.cn', IMG_MINIMAX_EDITS),
      'https://api.minimax.cn/v1/images/edits',
    )
  })

  it('路径里已有 /minimax 不再加；minimaxi 和主机名里的 minimax 不算', () => {
    assert.equal(
      imgMinimaxUrl('https://api.oinone.top/minimax', IMG_MINIMAX_GENERATIONS),
      'https://api.oinone.top/minimax/v1/images/generations',
    )
    assert.equal(
      imgMinimaxUrl('https://api.oinone.top/minimaxi', IMG_MINIMAX_GENERATIONS),
      'https://api.oinone.top/minimaxi/minimax/v1/images/generations',
    )
    assert.equal(
      imgMinimaxUrl('https://gateway.example/minimax', IMG_MINIMAX_GENERATIONS),
      'https://gateway.example/minimax/v1/images/generations',
    )
    assert.equal(imgMinimaxPath('https://api.oinone.top', IMG_MINIMAX_GENERATIONS), '/minimax/v1/images/generations')
    assert.equal(imgMinimaxPath('https://api.minimax.io', IMG_MINIMAX_EDITS), '/v1/images/edits')
    assert.equal(imgMinimaxPath('', IMG_MINIMAX_GENERATIONS), '/v1/images/generations')
  })
})

describe('imgMinimaxRequest', () => {
  it('比例档不写 size，精确像素不写比例和 area', () => {
    const area = imgMinimaxRequest(IMG_MINIMAX_MODEL, '一只猫', { aspect_ratio: '16:9', area: '2K', n: 1 }, 0)
    assert.equal(area.endpoint, IMG_MINIMAX_GENERATIONS)
    assert.equal(area.body.size, undefined)
    assert.equal(area.body.aspect_ratio, '16:9')
    assert.equal(area.body.area, '2K')
    assert.equal('stream' in area.body, false)

    const exact = imgMinimaxRequest(IMG_MINIMAX_MODEL, '一只猫', { size: '2720x1536', n: 1 }, 0)
    assert.equal(exact.body.size, '2720x1536')
    assert.equal(exact.body.aspect_ratio, undefined)
    assert.equal(exact.body.area, undefined)
  })

  it('正向用例除拒绝条外不会同时带两种尺寸写法', () => {
    for (const item of IMG_MINIMAX_CASES) {
      if (item.expect === 'unsupported') continue
      const req = imgMinimaxRequest(IMG_MINIMAX_MODEL, item.prompt || 'p', item.params, item.synthRefs?.count || 0)
      const pixel = typeof req.body.size === 'string' && /^\d+x\d+$/i.test(req.body.size)
      const other = req.body.aspect_ratio != null || req.body.area != null
      assert.equal(pixel && other, false, item.name)
    }
  })

  it('编辑走 /v1/images/edits，参考图放在 images[].image_url', () => {
    const edit = imgMinimaxRequest(IMG_MINIMAX_MODEL, '改成水彩', { aspect_ratio: '1:1', area: '1K', n: 1 }, 1)
    assert.equal(edit.endpoint, IMG_MINIMAX_EDITS)
    assert.deepEqual(edit.body.images, [{ image_url: '__REF_1_URL_OR_DATAURI__' }])
  })

  it('拒绝用例原样带上互斥字段', () => {
    const reject = IMG_MINIMAX_CASES.find(item => item.expect === 'unsupported')
    assert.ok(reject)
    const req = imgMinimaxRequest(IMG_MINIMAX_MODEL, 'p', reject.params, 0)
    assert.equal(req.body.size, '2720x1536')
    assert.equal(req.body.aspect_ratio, '16:9')
    assert.equal(imgMinimaxTargets(req.body).strictReject, true)
    assert.equal(imgMinimaxTargets(req.body).expectedHttp, 400)
    assert.equal(imgMinimaxTargets({ size: '4096x1024' }).strictReject, true)
    assert.equal(imgMinimaxTargets({ size: '2720x1536' }).strictReject, undefined)
  })

  it('Context-IR 文生只有 model 和 prompt，编辑带一张图，空提示词是空串', () => {
    const text = imgMinimaxRequest(IMG_MINIMAX_MODEL, '左栏提示词', { contextIr: 't2i' }, 0)
    assert.equal(text.endpoint, '/v1/h3_image_context_ir')
    assert.equal(text.contextIr, true)
    assert.equal(text.timeoutMs, 600_000)
    assert.deepEqual(text.body, { model: IMG_MINIMAX_MODEL, prompt: '左栏提示词' })

    const edit = imgMinimaxRequest(IMG_MINIMAX_MODEL, '把这张图改成水彩画风格，保留主体', { contextIr: 'edit' }, 1)
    assert.deepEqual(edit.body, {
      model: IMG_MINIMAX_MODEL,
      prompt: '把这张图改成水彩画风格，保留主体',
      images: [{ image_url: '__REF_1_URL_OR_DATAURI__' }],
    })
    assert.equal('n' in edit.body, false)

    const empty = imgMinimaxRequest(IMG_MINIMAX_MODEL, '左栏提示词', { contextIr: 'empty' }, 1)
    assert.equal(empty.body.prompt, '')
    assert.equal('images' in empty.body, false)
    assert.equal(IMG_MINIMAX_CASES.filter(item => String(item.params.contextIr || '')).length, 3)
  })

  it('流式文生和编辑只加 stream，不写 response_format，编辑不写死图片地址', () => {
    const text = imgMinimaxRequest(IMG_MINIMAX_MODEL, '左栏', { aspect_ratio: '1:1', area: '1K', n: 1, stream: true }, 0)
    assert.equal(text.endpoint, IMG_MINIMAX_GENERATIONS)
    assert.equal(text.stream, true)
    assert.equal(text.timeoutMs, 600_000)
    assert.equal(text.body.stream, true)
    assert.equal('response_format' in text.body, false)

    const edit = imgMinimaxRequest(IMG_MINIMAX_MODEL, '把这张图改成水彩画风格，保留主体', { aspect_ratio: '1:1', area: '1K', n: 1, stream: true }, 1)
    assert.equal(edit.endpoint, IMG_MINIMAX_EDITS)
    assert.equal(edit.body.stream, true)
    assert.equal('response_format' in edit.body, false)
    assert.deepEqual(edit.body.images, [{ image_url: '__REF_1_URL_OR_DATAURI__' }])
    assert.equal(IMG_MINIMAX_CASES.filter(item => item.params.stream === true).length, 2)
  })
})

describe('imgMinimaxTargets', () => {
  it('按官方表取精确像素；没写 area 时 16:9 按默认 4K', () => {
    assert.deepEqual(imgMinimaxAreaPixels('2K', '16:9'), { w: 2720, h: 1536 })
    assert.deepEqual(imgMinimaxAreaPixels('1K', '1:1'), { w: 1024, h: 1024 })
    assert.equal(imgMinimaxAreaPixels('1K', '16:9'), null)
    assert.deepEqual(imgMinimaxTargets({ aspect_ratio: '1:1', area: '4K' }), {
      formatInfo: true, wReq: 4096, hReq: 4096,
    })
    assert.deepEqual(imgMinimaxTargets({ aspect_ratio: '16:9' }), {
      formatInfo: true, wReq: 5472, hReq: 3072,
    })
    assert.equal(imgMinimaxTargets({ area: '2K' }).wReq, undefined)
    assert.deepEqual(imgMinimaxTargets({ size: '2720x1536', output_format: 'png' }), { wReq: 2720, hReq: 1536 })
  })
})

function echo(partial: Partial<ImgMinimaxEcho> = {}): ImgMinimaxEcho {
  return {
    sizes: ['1024x1024'],
    outputFormat: 'jpeg',
    usage: { inputTokens: 100, outputTokens: 4096, textTokens: 100, imageInTokens: 0, imageOutTokens: 4096 },
    ...partial,
  }
}

describe('imgMinimaxChecks', () => {
  it('size 回显必须等于读到的宽高，jpg 视为 jpeg', () => {
    const ok = imgMinimaxChecks({ targets: { _of: 'jpg' }, echo: echo({ outputFormat: 'JPEG' }), images: [{ w: 1024, h: 1024 }] })
    assert.equal(ok.find(item => item.name === '参数回显 · size')?.pass, true)
    assert.equal(ok.find(item => item.name === '参数回显 · output_format')?.pass, true)
    const bad = imgMinimaxChecks({ targets: { _of: 'png' }, echo: echo({ sizes: ['2048x2048'], outputFormat: 'jpeg' }), images: [{ w: 1024, h: 1024 }] })
    assert.equal(bad.find(item => item.name === '参数回显 · size')?.pass, false)
    assert.equal(bad.find(item => item.name === '参数回显 · output_format')?.pass, false)
  })

  it('缺回显只记 info；缺 usage 未通过；有总数没拆分时说明未估价', () => {
    const missing = imgMinimaxChecks({
      targets: {},
      echo: echo({ sizes: [], outputFormat: null, usage: null }),
      images: [{ w: 1024, h: 1024 }],
    })
    assert.equal(missing.find(item => item.name === '参数回显 · size')?.info, true)
    assert.equal(missing.find(item => item.name === '用量字段')?.pass, false)
    const unsplit = imgMinimaxChecks({
      targets: {},
      echo: echo({ usage: { inputTokens: 10, outputTokens: 20, textTokens: null, imageInTokens: null, imageOutTokens: null } }),
      images: [{ w: 1024, h: 1024 }],
    })
    assert.equal(unsplit.find(item => item.name === '用量字段')?.pass, true)
    assert.equal(unsplit.find(item => item.name === '参数回显 · 估价')?.actual, '用量未拆分，未估价')
    assert.equal(imgMinimaxHasSplit(echo()), true)
    assert.equal(imgMinimaxHasSplit(echo({ usage: { inputTokens: 1, outputTokens: 2, textTokens: null, imageInTokens: null, imageOutTokens: null } })), false)
  })
})

describe('imgParseMinimaxEcho', () => {
  it('只给有图的 data 项记 size，并读出拆分 token', () => {
    const parsed = imgParseMinimaxEcho({
      output_format: 'png',
      data: [
        { revised_prompt: '只有提示词' },
        { url: 'https://cdn.example/a.png', size: '2720x1536' },
      ],
      usage: {
        input_tokens: 12,
        output_tokens: 34,
        input_tokens_details: { text_tokens: 12, image_tokens: 0 },
        output_tokens_details: { image_tokens: 34 },
      },
    })
    assert.deepEqual(parsed.sizes, ['2720x1536'])
    assert.equal(parsed.outputFormat, 'png')
    assert.equal(parsed.usage?.textTokens, 12)
    assert.equal(parsed.usage?.imageOutTokens, 34)
  })
})

describe('imgMinimaxQuote', () => {
  it('按三档单价计，别的模型 id 注明未单独定价', () => {
    const parsed = echo()
    const quote = imgMinimaxQuote(parsed, RATES, IMG_MINIMAX_MODEL)
    assert.equal(quote?.usd, Math.round((100 * 2.3 + 4096 * 3.8) / 1e6 * 1e6) / 1e6)
    assert.match(quote?.note || '', /^按响应 usage 计/)
    const other = imgMinimaxQuote(parsed, RATES, 'MiniMax-H3-Image-Highspeed')
    assert.match(other?.note || '', /^未单独定价/)
    assert.equal(imgMinimaxQuote(echo({ usage: { inputTokens: 1, outputTokens: 2, textTokens: null, imageInTokens: null, imageOutTokens: null } }), RATES, IMG_MINIMAX_MODEL), null)
    assert.equal(imgMinimaxQuote(parsed, null, IMG_MINIMAX_MODEL), null)
  })

  it('价格表按模型名和档位取单价', () => {
    assert.deepEqual(imgMinimaxRates([
      { model: IMG_MINIMAX_MODEL, tier: 'text_in', usd: 2.3 },
      { model: IMG_MINIMAX_MODEL, tier: 'image_in', usd: 1.5 },
      { model: 'other', tier: 'image_out', usd: 9 },
    ]), null)
    assert.deepEqual(imgMinimaxRates([
      { model: IMG_MINIMAX_MODEL, tier: 'text_in', usd: 2.3 },
      { model: IMG_MINIMAX_MODEL, tier: 'image_in', usd: 1.5 },
      { model: IMG_MINIMAX_MODEL, tier: 'image_out', usd: 3.8 },
    ]), RATES)
  })
})

const REQUEST_ID = '021792308678142a2c883cf675b9804d'

function officialError(status: number, type: string, message: string) {
  return JSON.stringify({
    type: 'error',
    error: { type, message, http_code: String(status) },
    request_id: REQUEST_ID,
  })
}

describe('imgMinimaxErrorChecks', () => {
  it('官方三种错误体字段和 type 都对上才通过', () => {
    const samples = [
      [400, 'bad_request_error', 'invalid params, size 4096x1024: aspect ratio must be within 1:3 and 3:1 (2013)'],
      [401, 'authorized_error', "login fail: Please carry the API secret key in the 'Authorization' field of the request header (1004)"],
      [402, 'insufficient_balance_error', 'insufficient balance (1008)'],
    ] as const
    for (const [status, type, message] of samples) {
      assert.equal(IMG_MINIMAX_ERROR_TYPE_BY_STATUS[status], type)
      const checks = imgMinimaxErrorChecks(officialError(status, type, message), status)
      assert.equal(checks.every(item => item.pass), true, type)
    }
  })

  it('http_code 写成数字、type 不对、缺 request_id 都未通过', () => {
    const numeric = imgMinimaxErrorChecks(JSON.stringify({
      type: 'error',
      error: { type: 'bad_request_error', message: 'invalid params (2013)', http_code: 400 },
      request_id: REQUEST_ID,
    }), 400)
    assert.equal(numeric.find(item => item.name === '错误.http_code')?.pass, false)
    const wrongType = imgMinimaxErrorChecks(officialError(400, 'invalid_request_error', 'nope (2013)'), 400)
    assert.equal(wrongType.find(item => item.name === '错误.type')?.pass, false)
    const missingId = imgMinimaxErrorChecks(JSON.stringify({
      type: 'error',
      error: { type: 'authorized_error', message: 'login fail (1004)', http_code: '401' },
    }), 401)
    assert.equal(missingId.find(item => item.name === '错误.request_id')?.pass, false)
  })

  it('参数拒绝认 400，缺鉴权只认 401，出图不算拒绝', () => {
    assert.equal(imgMinimaxRejectMatched(400, false, { strictReject: true, expectedHttp: 400 }), true)
    assert.equal(imgMinimaxRejectMatched(402, false, { strictReject: true, expectedHttp: 400 }), false)
    assert.equal(imgMinimaxRejectMatched(422, false, { strictReject: true, expectedHttp: 400 }), false)
    assert.equal(imgMinimaxRejectMatched(404, false, { strictReject: true, expectedHttp: 400 }), false)
    assert.equal(imgMinimaxRejectMatched(401, false, { strictReject: true, expectedHttp: 400 }), false)
    assert.equal(imgMinimaxRejectMatched(401, false, { strictReject: true, expectedHttp: 401 }), true)
    assert.equal(imgMinimaxRejectMatched(200, true, { strictReject: true, expectedHttp: 400 }), false)
    const checks = imgMinimaxRejectChecks({
      status: 400,
      ok: false,
      raw: officialError(400, 'bad_request_error', 'invalid params (2013)'),
      targets: { strictReject: true, expectedHttp: 400, rejectCheck: '参数' },
    })
    assert.equal(checks.every(item => item.pass), true)
    const accepted = imgMinimaxRejectChecks({
      status: 200,
      ok: false,
      raw: '{}',
      targets: { strictReject: true, expectedHttp: 400, rejectCheck: '参数' },
    })
    assert.equal(accepted[0].pass, false)
    assert.equal(accepted[0].actual, 'HTTP 200')
    assert.equal(accepted.some(item => String(item.actual).includes('已出图')), false)
    const rec = {
      apiType: 'minimax',
      expect: 'unsupported',
      ok: false,
      status: 200,
      targets: { strictReject: true, expectedHttp: 400, contextIr: true },
      checks: accepted,
    } as Pick<ImgRecord, 'apiType' | 'expect' | 'ok' | 'status' | 'targets' | 'checks'>
    assert.equal(imgClassify(rec as ImgRecord), 'fail')
  })
})

describe('imgMinimaxStream', () => {
  it('忽略 keepalive，文生和编辑的成功事件都要 http(s) 地址', () => {
    const raw = [
      ': keepalive',
      '',
      'event: image_edit.partial_succeeded',
      'data: {"type":"image_edit.partial_succeeded","url":"https://example.com/edit.jpg","size":"1024x1024","output_format":"jpeg"}',
      'event: image_generation.partial_succeeded',
      'data: {"type":"image_generation.partial_succeeded","url":"data:image/png;base64,aaaa"}',
      'event: image_edit.completed',
      'data: {"type":"image_edit.completed","usage":{"input_tokens":3,"total_tokens":9},"request_id":"rid-1"}',
    ].join('\n')
    const parsed = imgParseMinimaxSse(raw)
    assert.deepEqual(parsed.images.map(item => item.url), ['https://example.com/edit.jpg'])
    assert.equal(parsed.echo.requestId, 'rid-1')
    assert.equal(parsed.echo.usage?.inputTokens, 3)
    const ok = imgMinimaxStreamChecks({ status: 200, ok: true, images: parsed.images, echo: parsed.echo })
    assert.equal(ok.find(item => item.name === '请求成功')?.pass, true)
    const empty = imgMinimaxStreamChecks({ status: 200, ok: true, images: [], echo: parsed.echo })
    assert.equal(empty.find(item => item.name === '请求成功')?.pass, false)
    assert.equal(empty.find(item => item.name === '参数回显 · usage')?.info, true)
  })
})

describe('imgMinimaxContextIr', () => {
  it('revised_prompt 非空才通过，空白当没有；比例和用量只记 info', () => {
    const parsed = imgParseMinimaxContextIr({
      revised_prompt: '  a longer prompt  ',
      aspect_ratio: '3:2',
      usage: { total_tokens: 3489, input_tokens: 3489 },
      request_id: REQUEST_ID,
    })
    assert.equal(parsed.revisedPrompt, 'a longer prompt')
    assert.equal(parsed.aspectRatio, '3:2')
    assert.equal(parsed.usage?.inputTokens, 3489)
    assert.equal(parsed.usage?.totalTokens, 3489)
    const ok = imgMinimaxContextIrChecks({ status: 200, ok: true, echo: parsed })
    assert.equal(ok.filter(item => !item.info).every(item => item.pass), true)
    assert.equal(ok.filter(item => item.info).length, 3)

    const blank = imgParseMinimaxContextIr({ revised_prompt: '   ' })
    assert.equal(blank.revisedPrompt, null)
    const fail = imgMinimaxContextIrChecks({ status: 200, ok: true, echo: blank })
    assert.equal(fail.find(item => item.name === '请求成功')?.pass, false)
    assert.equal(fail.find(item => item.name === '参数回显 · aspect_ratio')?.actual, '响应没有 aspect_ratio')
    assert.equal(fail.find(item => item.name === '参数回显 · usage')?.info, true)
  })

  it('只有空提示词用例在 prompt 仍为空白时才预期 400', () => {
    assert.equal(imgMinimaxContextIrTargets({ prompt: '' }, true).strictReject, true)
    assert.equal(imgMinimaxContextIrTargets({ prompt: '  ' }, true).expectedHttp, 400)
    assert.equal(imgMinimaxContextIrTargets({ prompt: '猫' }, true).strictReject, undefined)
    assert.equal(imgMinimaxContextIrTargets({ prompt: 123 }, true).strictReject, undefined)
    assert.equal(imgMinimaxContextIrTargets({ prompt: { text: '猫' } }, true).strictReject, undefined)
    assert.equal(imgMinimaxContextIrTargets({}, true).strictReject, undefined)
    assert.equal(imgMinimaxContextIrTargets({ prompt: '' }, false).strictReject, undefined)
    assert.equal(imgMinimaxRequest(IMG_MINIMAX_MODEL, '', { contextIr: 't2i' }, 0).contextIrEmpty, false)
    assert.equal(imgMinimaxRequest(IMG_MINIMAX_MODEL, '左栏', { contextIr: 'empty' }, 0).contextIrEmpty, true)
  })

  it('文生预览写上超限尺寸时，不继承出图接口的预期拒绝', () => {
    const t = imgMinimaxTargets({ prompt: '猫', size: '4096x1024' })
    imgMinimaxApplyContextIrTargets(t, { prompt: '猫', size: '4096x1024' }, false)
    assert.equal(t.contextIr, true)
    assert.equal(t.strictReject, undefined)
    assert.equal(t.wReq, undefined)

    const empty = imgMinimaxTargets({ prompt: '', size: '4096x1024' })
    imgMinimaxApplyContextIrTargets(empty, { prompt: '' }, true)
    assert.equal(empty.strictReject, true)
    assert.equal(empty.expectedHttp, 400)
  })
})
