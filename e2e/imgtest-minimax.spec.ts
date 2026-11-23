import { test, expect } from '@playwright/test'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': '*' }

async function addChannel(page: any, name: string, baseUrl: string) {
  await page.getByText('图片接口测试').click()
  await page.getByRole('button', { name: '渠道管理', exact: true }).click()
  await page.getByPlaceholder('例如：主线-oinone').fill(name)
  await page.getByPlaceholder('https://api.oinone.top').fill(baseUrl)
  await page.getByPlaceholder('sk-xxxxxxxx').fill('sk-test-1234567890')
  await page.getByRole('button', { name: '保存渠道' }).click()
  await page.getByRole('button', { name: '批量测试', exact: true }).click()
}

async function openMinimax(page: any) {
  await page.getByRole('button', { name: /OpenAI images/ }).click()
  await page.getByText('MiniMax H3 Image', { exact: true }).click()
  await page.getByPlaceholder('MiniMax-H3-Image').fill('MiniMax-H3-Image')
  await page.getByPlaceholder('MiniMax-H3-Image').blur()
}

test('MiniMax-H3-Image：oinone 加 /minimax，1K 按 usage 通过，尺寸冲突 400 算已拒绝', async ({ page }) => {
  const seen: { url: string; headers: Record<string, string>; body: any }[] = []
  await page.goto('/')
  const pngB64 = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1024
    c.height = 1024
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#22cc66'
    ctx.fillRect(0, 0, 1024, 1024)
    return c.toDataURL('image/png').split(',')[1]
  })
  await page.route('**/v1/images/generations', async route => {
    const headers = await route.request().allHeaders()
    const body = route.request().postDataJSON()
    seen.push({ url: route.request().url(), headers, body })
    const official = (status: number, type: string, message: string) => JSON.stringify({
      type: 'error',
      error: { type, message, http_code: String(status) },
      request_id: '021792308678142a2c883cf675b9804d',
    })
    if (!headers.authorization) {
      await route.fulfill({
        status: 401, contentType: 'application/json', headers: CORS,
        body: official(401, 'authorized_error', "login fail: Please carry the API secret key in the 'Authorization' field of the request header (1004)"),
      })
      return
    }
    if (body?.size === '4096x1024' || (body?.size && body?.aspect_ratio)) {
      await route.fulfill({
        status: 400, contentType: 'application/json', headers: CORS,
        body: official(400, 'bad_request_error', 'invalid params, size 4096x1024: aspect ratio must be within 1:3 and 3:1 (2013)'),
      })
      return
    }
    await route.fulfill({
      status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify({
        data: [{ url: 'https://mock.example/h3.png', size: '1024x1024' }],
        usage: {
          input_tokens: 100,
          output_tokens: 4096,
          input_tokens_details: { text_tokens: 100, image_tokens: 0 },
          output_tokens_details: { image_tokens: 4096 },
        },
      }),
    })
  })
  await page.route('**/h3.png', route => route.fulfill({
    status: 200, contentType: 'image/png', headers: CORS, body: Buffer.from(pngB64, 'base64'),
  }))
  await addChannel(page, 'MiniMax 渠道', 'https://api.oinone.top')
  await openMinimax(page)
  await expect(page.getByText('拒绝 · 尺寸与比例同时写')).toBeVisible()
  await expect(page.getByText('跑完按 usage 计').first()).toBeVisible()

  const row = page.locator('[data-case-name="1K · 1:1"]')
  await row.getByText('1K · 1:1', { exact: true }).click()
  await expect(row.getByText('POST /minimax/v1/images/generations', { exact: true })).toBeVisible()
  await row.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(row.getByText('✓ 通过 6/6')).toBeVisible()
  expect(seen[0].url).toBe('https://api.oinone.top/minimax/v1/images/generations')
  expect(seen[0].headers.authorization).toBe('Bearer sk-test-1234567890')
  expect(seen[0].body).toMatchObject({ model: 'MiniMax-H3-Image', aspect_ratio: '1:1', area: '1K', n: 1 })
  expect(seen[0].body.size).toBeUndefined()
  expect(seen[0].body.stream).toBeUndefined()
  await expect(row.getByText(/\$0\.016/)).toBeVisible()

  const reject = page.locator('[data-case-name="拒绝 · 尺寸与比例同时写"]')
  await reject.getByText('拒绝 · 尺寸与比例同时写', { exact: true }).click()
  await reject.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(reject.getByText('HTTP 400 已拒绝')).toBeVisible()
  await expect(reject.getByRole('cell', { name: 'bad_request_error' }).first()).toBeVisible()
  await expect(reject.getByText('✓ 通过 6/6')).toBeVisible()
  expect(seen[1].url).toBe('https://api.oinone.top/minimax/v1/images/generations')
  expect(seen[1].body).toMatchObject({ size: '2720x1536', aspect_ratio: '16:9' })

  const ratio = page.locator('[data-case-name="拒绝 · 比例超限"]')
  await ratio.getByText('拒绝 · 比例超限', { exact: true }).click()
  await ratio.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(ratio.getByText('✓ 通过 6/6')).toBeVisible()
  expect(seen[2].body).toMatchObject({ size: '4096x1024' })
  expect(seen[2].body.aspect_ratio).toBeUndefined()

  const auth = page.locator('[data-case-name="拒绝 · 缺少鉴权"]')
  await auth.getByText('拒绝 · 缺少鉴权', { exact: true }).click()
  await auth.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(auth.getByRole('cell', { name: 'authorized_error' }).first()).toBeVisible()
  await expect(auth.getByText('✓ 通过 6/6')).toBeVisible()
  expect(seen[3].headers.authorization).toBeFalsy()
})

test('MiniMax 流式：文生和编辑都只加 stream，编辑参考图不是写死的地址', async ({ page }) => {
  const seen: { url: string; body: any }[] = []
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  await page.goto('/')
  await page.route('https://example.com/**', route => route.fulfill({ status: 200, contentType: 'image/png', body: png }))
  await page.route('**/v1/images/**', async route => {
    const body = route.request().postDataJSON()
    seen.push({ url: route.request().url(), body })
    const kind = route.request().url().includes('/edits') ? 'image_edit' : 'image_generation'
    const sse = [
      ': keepalive',
      '',
      `event: ${kind}.partial_succeeded`,
      `data: ${JSON.stringify({ type: `${kind}.partial_succeeded`, url: 'https://example.com/h3-stream.jpg', size: '1024x1024', output_format: 'jpeg' })}`,
      '',
      `event: ${kind}.completed`,
      `data: ${JSON.stringify({ type: `${kind}.completed`, usage: { input_tokens: 11, total_tokens: 40 }, request_id: 'stream-rid' })}`,
      '',
    ].join('\n')
    await route.fulfill({ status: 200, contentType: 'text/event-stream', headers: CORS, body: sse })
  })
  await addChannel(page, '流式渠道', 'https://api.oinone.top')
  await openMinimax(page)

  const text = page.locator('[data-case-name="流式 · 文生"]')
  await text.getByText('流式 · 文生', { exact: true }).click()
  await expect(text.getByText('POST /minimax/v1/images/generations', { exact: true })).toBeVisible()
  await expect(text.locator('textarea')).toHaveValue(/"stream": true/)
  await expect(text.locator('textarea')).not.toHaveValue(/response_format/)
  await text.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(text.getByText('✓ 通过 1/1')).toBeVisible()
  expect(seen[0].url).toBe('https://api.oinone.top/minimax/v1/images/generations')
  expect(seen[0].body.stream).toBe(true)
  expect(seen[0].body.response_format).toBeUndefined()

  const edit = page.locator('[data-case-name="流式 · 编辑"]')
  await edit.getByText('流式 · 编辑', { exact: true }).click()
  await expect(edit.getByText('POST /minimax/v1/images/edits', { exact: true })).toBeVisible()
  await edit.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(edit.getByText('✓ 通过 1/1')).toBeVisible()
  expect(seen[1].url).toBe('https://api.oinone.top/minimax/v1/images/edits')
  expect(seen[1].body.stream).toBe(true)
  expect(seen[1].body.response_format).toBeUndefined()
  expect(String(seen[1].body.images[0].image_url)).toMatch(/^data:image\/png/)
})

test('MiniMax-H3-Image：api.minimax.io 不加 /minimax', async ({ page }) => {
  await page.goto('/')
  await addChannel(page, '官方 MiniMax', 'https://api.minimax.io')
  await openMinimax(page)
  const row = page.locator('[data-case-name="参考图编辑 · 1K"]')
  await row.getByText('参考图编辑 · 1K', { exact: true }).click()
  await expect(row.getByText('POST /v1/images/edits', { exact: true })).toBeVisible()
  await expect(row.getByText('/minimax/')).toHaveCount(0)
  const ir = page.locator('[data-case-name="Context-IR · 文生"]')
  await ir.getByText('Context-IR · 文生', { exact: true }).click()
  await expect(ir.getByText('POST /v1/h3_image_context_ir', { exact: true })).toBeVisible()
  await expect(ir.getByText('/minimax/')).toHaveCount(0)
})

test('MiniMax Context-IR：文生看增强提示词，编辑带参考图，空提示词 400', async ({ page }) => {
  const seen: { url: string; body: any }[] = []
  await page.goto('/')
  await page.route('**/h3_image_context_ir', async route => {
    const body = route.request().postDataJSON()
    seen.push({ url: route.request().url(), body })
    const official = JSON.stringify({
      type: 'error',
      error: { type: 'bad_request_error', message: 'prompt is empty (2013)', http_code: '400' },
      request_id: '021792308678142a2c883cf675b9804d',
    })
    if (body?.prompt === '') {
      await route.fulfill({ status: 400, contentType: 'application/json', headers: CORS, body: official })
      return
    }
    await route.fulfill({
      status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify({
        created: 1794023743,
        revised_prompt: 'A ginger tabby cat lounges on a wooden windowsill.',
        aspect_ratio: '3:2',
        usage: { total_tokens: 3489, input_tokens: 3489 },
        request_id: '021792308678142a2c883cf675b9804d',
      }),
    })
  })
  await addChannel(page, 'Context-IR 渠道', 'https://api.oinone.top')
  await openMinimax(page)

  const text = page.locator('[data-case-name="Context-IR · 文生"]')
  await text.getByText('Context-IR · 文生', { exact: true }).click()
  await expect(text.getByText('POST /minimax/v1/h3_image_context_ir', { exact: true })).toBeVisible()
  await expect(text.locator('textarea')).toHaveValue(/"prompt": "一只在月球上喝咖啡的猫，电影质感"/)
  await expect(text.locator('textarea')).not.toHaveValue(/"n"/)
  await text.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(text.getByText('✓ 通过 1/1')).toBeVisible()
  await expect(text.getByText('A ginger tabby cat lounges on a wooden windowsill.', { exact: true })).toBeVisible()
  expect(seen[0].url).toBe('https://api.oinone.top/minimax/v1/h3_image_context_ir')
  expect(seen[0].body).toEqual({ model: 'MiniMax-H3-Image', prompt: '一只在月球上喝咖啡的猫，电影质感' })

  const edit = page.locator('[data-case-name="Context-IR · 编辑"]')
  await edit.getByText('Context-IR · 编辑', { exact: true }).click()
  await edit.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(edit.getByText('✓ 通过 1/1')).toBeVisible()
  expect(seen[1].body.prompt).toBe('把这张图改成水彩画风格，保留主体')
  expect(seen[1].body.images).toHaveLength(1)
  expect(String(seen[1].body.images[0].image_url)).toMatch(/^data:image\/png/)

  const empty = page.locator('[data-case-name="拒绝 · Context-IR 空提示词"]')
  await empty.getByText('拒绝 · Context-IR 空提示词', { exact: true }).click()
  await expect(empty.locator('textarea')).toHaveValue(/"prompt": ""/)
  await empty.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(empty.getByRole('cell', { name: 'bad_request_error' }).first()).toBeVisible()
  await expect(empty.getByText('✓ 通过 6/6')).toBeVisible()
  expect(seen[2].body.prompt).toBe('')
  expect(seen[2].body.images).toBeUndefined()
})
