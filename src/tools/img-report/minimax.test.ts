import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  IMG_MINIMAX_CASES,
  IMG_MINIMAX_EDITS,
  IMG_MINIMAX_GENERATIONS,
  IMG_MINIMAX_MODEL,
  imgMinimaxAreaPixels,
  imgMinimaxChecks,
  imgMinimaxHasSplit,
  imgMinimaxPath,
  imgMinimaxQuote,
  imgMinimaxRates,
  imgMinimaxRequest,
  imgMinimaxTargets,
  imgMinimaxUrl,
  imgParseMinimaxEcho,
} from './minimax.ts'
import type { ImgMinimaxEcho } from './types.ts'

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
    assert.equal(imgMinimaxTargets(req.body).rejectCheck, '精确尺寸')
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
