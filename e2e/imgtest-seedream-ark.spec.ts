import { test, expect } from '@playwright/test'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': '*' }
const PRO = 'doubao-seedream-5-0-pro-260628'
const LITE = 'doubao-seedream-5-0-lite-260701'

async function addChannel(page: any, name: string, baseUrl: string) {
  await page.getByRole('button', { name: '渠道管理', exact: true }).click()
  await page.getByPlaceholder('例如：主线-oinone').fill(name)
  await page.getByPlaceholder('https://api.oinone.top').fill(baseUrl)
  await page.getByPlaceholder('sk-xxxxxxxx').fill('sk-test-1234567890')
  await page.getByRole('button', { name: '保存渠道' }).click()
  await page.getByRole('button', { name: '批量测试', exact: true }).click()
}

async function openSeedreamArk(page: any, model = PRO) {
  await page.getByText('图片接口测试').click()
  await page.getByRole('button', { name: /OpenAI images/ }).click()
  await page.getByText('火山方舟 Seedream（官方协议）', { exact: true }).click()
  await page.getByPlaceholder(PRO).fill(model)
  await page.getByPlaceholder(PRO).blur()
}

/** 官方 2xx JSON：1 张 2048×2048 url 图 + 合法 usage。 */
function arkJson(model = PRO, overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    created: 1760000000,
    model,
    data: [{ url: 'https://mock.example/ark.jpg', size: '2048x2048', output_format: 'jpeg' }],
    usage: { generated_images: 1, input_images: 0, output_tokens: 16384, total_tokens: 16384 },
    ...overrides,
  })
}

/** 进 page 生成一张 2048×2048 的 JPEG / PNG。 */
async function canvasB64(page: any, mime: 'image/jpeg' | 'image/png' = 'image/jpeg') {
  return page.evaluate((m) => {
    const c = document.createElement('canvas')
    c.width = 2048
    c.height = 2048
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#3a7bd5'
    ctx.fillRect(0, 0, 2048, 2048)
    return c.toDataURL(m).split(',')[1]
  }, mime)
}

test('Seedream 官方：oinone 补一次 /byteplus，已结尾不重复，官方根不加', async ({ page }) => {
  const seen: string[] = []
  const jpgB64 = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 2048
    c.height = 2048
    c.getContext('2d')!.fillRect(0, 0, 2048, 2048)
    return c.toDataURL('image/jpeg').split(',')[1]
  })
  await page.goto('/')
  await page.route('**/api/v3/images/generations', async route => {
    seen.push(route.request().url())
    await route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: arkJson() })
  })
  await page.route('**/mock.example/**', route => route.fulfill({
    status: 200, contentType: 'image/jpeg', headers: CORS, body: Buffer.from(jpgB64, 'base64'),
  }))

  await page.getByText('图片接口测试').click()
  await addChannel(page, 'Oinone 渠道', 'https://api.oinone.top')
  await openSeedreamArk(page)
  const row = page.locator('[data-case-name="默认参数"]')
  await row.getByText('默认参数', { exact: true }).click()
  await expect(row.getByText('POST /byteplus/api/v3/images/generations', { exact: true })).toBeVisible()
  await row.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(row.getByText(/✓ 通过/)).toBeVisible()
  expect(seen[0]).toBe('https://api.oinone.top/byteplus/api/v3/images/generations')

  // 已展开的行别再用例名点击（会收起）；换渠道后预览行会按当前渠道根重算
  await addChannel(page, 'Byteplus 渠道', 'https://api.oinone.top/byteplus')
  await page.getByRole('button', { name: 'Oinone 渠道' }).click()
  await page.getByRole('button', { name: 'Byteplus 渠道' }).click()
  await expect(row.getByText('POST /byteplus/api/v3/images/generations', { exact: true })).toBeVisible()
  await expect(row.getByText('/byteplus/byteplus')).toHaveCount(0)

  await addChannel(page, '方舟官方', 'https://ark.cn-beijing.volces.com')
  await page.getByRole('button', { name: 'Byteplus 渠道' }).click()
  await page.getByRole('button', { name: '方舟官方' }).click()
  await expect(row.getByText('POST /api/v3/images/generations', { exact: true })).toBeVisible()
  // 预览行不带 /byteplus（历史结果里的已发请求 URL 是 oinone 渠道打的，不核）
  await expect(row.getByText('POST /byteplus/api/v3/images/generations', { exact: true })).toHaveCount(0)
})

test('Seedream 官方：四个系列的用例数与选择器', async ({ page }) => {
  await page.goto('/')
  await page.getByText('图片接口测试').click()
  await addChannel(page, '计数渠道', 'https://api.oinone.top')
  await openSeedreamArk(page, PRO)
  await expect(page.getByText('5.0 flash')).toHaveCount(0)
  await expect(page.locator('[data-case-name]')).toHaveCount(13)

  const model = page.getByPlaceholder(PRO)
  await model.fill('doubao-seedream-5-5-260701')
  await model.blur()
  await expect(page.locator('[data-case-name]')).toHaveCount(13)

  await model.fill('doubao-seedream-5-0-flash-260612')
  await model.blur()
  await expect(page.locator('[data-case-name]')).toHaveCount(13)

  await model.fill('doubao-seedream-5-0-lite-260701')
  await model.blur()
  await expect(page.locator('[data-case-name]')).toHaveCount(10)

  // ep- 前缀认不出系列：显示选择器，默认按 pro 出用例
  await model.fill('ep-20261123-abc')
  await model.blur()
  await expect(page.getByText('5.0 flash')).toBeVisible()
  await expect(page.getByText('5.0 lite')).toBeVisible()
  const liteBox = await page.getByText('5.0 lite', { exact: true }).boundingBox()
  const modelBox = await model.boundingBox()
  expect(liteBox).not.toBeNull()
  expect(modelBox).not.toBeNull()
  expect(liteBox!.x + liteBox!.width).toBeLessThanOrEqual(modelBox!.x + modelBox!.width + 1)
  await expect(page.getByText('POST /byteplus/api/v3/images/generations · 系列', { exact: false })).toBeVisible()
  await expect(page.locator('[data-case-name]')).toHaveCount(13)
  await page.getByText('5.0 lite', { exact: true }).click()
  await expect(page.locator('[data-case-name]')).toHaveCount(10)
})

test('Seedream 官方：缺 usage 未通过，严格拒绝出图未通过，宽松 2xx 通过', async ({ page }) => {
  await page.goto('/')
  const jpgB64 = await canvasB64(page)
  await page.route('**/api/v3/images/generations', async route => {
    const body = route.request().postDataJSON()
    // 严格拒绝用例：渠道却接受并出了图
    if (body?.size === '4K') {
      await route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: arkJson() })
      return
    }
    // 宽松用例（带 stream=true 的组图）：官方按 JSON 正常回 1 张
    if (body?.stream === true) {
      await route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: arkJson() })
      return
    }
    // 默认参数：回包不带 usage
    const resp = JSON.parse(arkJson())
    delete resp.usage
    await route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(resp) })
  })
  await page.route('**/mock.example/**', route => route.fulfill({
    status: 200, contentType: 'image/jpeg', headers: CORS, body: Buffer.from(jpgB64, 'base64'),
  }))
  await page.getByText('图片接口测试').click()
  await addChannel(page, '判定渠道', 'https://api.oinone.top')
  await openSeedreamArk(page)

  const def = page.locator('[data-case-name="默认参数"]')
  await def.getByText('默认参数', { exact: true }).click()
  await def.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(def.getByText(/✕ \d+\/\d+ 通过/)).toBeVisible()
  await expect(def.getByRole('cell', { name: '缺失' }).first()).toBeVisible()

  const reject = page.locator('[data-case-name="拒绝 · size=4K"]')
  await reject.getByText('拒绝 · size=4K', { exact: true }).click()
  await reject.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(reject.getByText(/✕ \d+\/\d+ 通过/)).toBeVisible()
  await expect(reject.getByText(/已出图/)).toBeVisible()

  const lenient = page.locator('[data-case-name="宽松 · 组图与流式（预期不支持）"]')
  await lenient.getByText('宽松 · 组图与流式（预期不支持）', { exact: true }).click()
  await lenient.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(lenient.getByText(/✓ 通过 \d+\/\d+/)).toBeVisible()
  await expect(lenient.getByText('参数被渠道忽略（官方未承诺报错）')).toBeVisible()
})

test('Seedream 官方 lite 流式：SSE partial_succeeded + completed.usage 通过', async ({ page }) => {
  const seen: { url: string; body: any }[] = []
  await page.goto('/')
  const pngB64 = await canvasB64(page, 'image/png')
  await page.route('**/api/v3/images/generations', async route => {
    const body = route.request().postDataJSON()
    seen.push({ url: route.request().url(), body })
    const sse = [
      `data: ${JSON.stringify({ type: 'image_generation.partial_succeeded', url: 'https://mock.example/ark-s.png', size: '2048x2048', image_index: 0 })}`,
      '',
      `data: ${JSON.stringify({ type: 'image_generation.completed', usage: { generated_images: 1, output_tokens: 16384, total_tokens: 16384 } })}`,
      '',
      'data: [DONE]',
      '',
    ].join('\n')
    await route.fulfill({ status: 200, contentType: 'text/event-stream', headers: CORS, body: sse })
  })
  await page.route('**/mock.example/**', route => route.fulfill({
    status: 200, contentType: 'image/png', headers: CORS, body: Buffer.from(pngB64, 'base64'),
  }))
  await page.getByText('图片接口测试').click()
  await addChannel(page, '流式渠道', 'https://api.oinone.top')
  await openSeedreamArk(page, LITE)

  const stream = page.locator('[data-case-name="流式 · 组图"]')
  await stream.getByText('流式 · 组图', { exact: true }).click()
  await expect(stream.locator('textarea')).toHaveValue(/"stream": true/)
  await stream.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(stream.getByText(/✓ 通过 \d+\/\d+/)).toBeVisible()
  expect(seen[0].url).toBe('https://api.oinone.top/byteplus/api/v3/images/generations')
  expect(seen[0].body.stream).toBe(true)
  expect(seen[0].body.sequential_image_generation).toBe('auto')
})

test('Seedream 官方：文生 RGBA 要 b64_json，按字节核格式与透明像素', async ({ page }) => {
  const MODEL = 'doubao-seedream-5-5-260701'
  const seen: any[] = []
  await page.goto('/')
  // 1280×720 PNG，右半边透明 → alpha ≈ 50%，通过 ≥1%
  const pngB64 = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1280
    c.height = 720
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, 1280, 720)
    ctx.fillStyle = '#3a7bd5'
    ctx.fillRect(0, 0, 640, 720)
    return c.toDataURL('image/png').split(',')[1]
  })
  await page.route('**/api/v3/images/generations', async route => {
    const body = route.request().postDataJSON()
    seen.push(body)
    await route.fulfill({
      status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify({
        created: 1760000000,
        model: MODEL,
        data: [{ b64_json: pngB64, size: '1280x720', output_format: 'png', background: 'transparent' }],
        usage: { generated_images: 1, input_images: 0, output_tokens: 3600, total_tokens: 3600 },
      }),
    })
  })
  await page.getByText('图片接口测试').click()
  await addChannel(page, '字节渠道', 'https://api.oinone.top')
  await openSeedreamArk(page, MODEL)

  const rgba = page.locator('[data-case-name="精确 1280×720 · 文生 RGBA"]')
  await rgba.getByText('精确 1280×720 · 文生 RGBA', { exact: true }).click()
  await expect(rgba.locator('textarea')).toHaveValue(/"response_format": "b64_json"/)
  await rgba.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(rgba.getByText(/✓ 通过 \d+\/\d+/)).toBeVisible()
  await expect(rgba.getByText('参数回显 · output_format')).toBeVisible()
  await expect(rgba.getByRole('cell', { name: /\d+\.\d+%/ })).toBeVisible()
  await expect(rgba.getByRole('row').filter({ hasText: '返回载体' })).toContainText('b64_json')
  expect(seen[0].response_format).toBe('b64_json')
  expect(seen[0].background).toBe('transparent')
  expect(seen[0].size).toBe('1280x720')
})
