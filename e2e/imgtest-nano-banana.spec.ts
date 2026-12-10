import { test, expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': '*' }
const MODEL = 'gemini-nano-banana-2.1'
// 512 的 747 只是 mock 的假设：2.1 的 512 计费官方没公布，工具对这档只记 info
const TIER_TOKENS: Record<string, number> = { '512': 747, '1K': 1120, '2K': 1680, '4K': 3780, '8K': 11340 }
const TIER_BASE: Record<string, number> = { '512': 512, '1K': 1024, '2K': 2048, '4K': 4096 }

const CASE_NAMES = [
  '默认参数 · 纯文本', '2K · 16:9 · JPEG', '2K · 9:16', '4K · 21:9',
  '输出 PNG（预期不支持）', '输出 WebP（预期不支持）', '512 · 1:1', '参考图 · 单图 JPEG · 1K 1:1', '参考图 · 三图 PNG · 2K 5:4',
  '多轮编辑 · 1K 1:1', 'thinking_level=minimal · 1K 1:1', 'google_search · 1K 16:9 · JPEG',
]

async function addChannel(page: Page) {
  await page.getByText('图片接口测试').click()
  await page.getByRole('button', { name: '渠道管理', exact: true }).click()
  await page.getByPlaceholder('例如：主线-oinone').fill('Nano渠道')
  await page.getByPlaceholder('https://api.oinone.top').fill('https://mock.example')
  await page.getByPlaceholder('sk-xxxxxxxx').fill('sk-test-1234567890')
  await page.getByRole('button', { name: '保存渠道' }).click()
  await page.getByRole('button', { name: '批量测试', exact: true }).click()
}

async function useNanoCases(page: Page, name = MODEL) {
  await page.getByRole('button', { name: /OpenAI images/ }).click()
  await page.getByText('Gemini generateContent').click()
  const input = page.getByPlaceholder('gemini-3-pro-image')
  await input.fill(name)
  await input.blur()
  await expect(page.locator('[data-case-name]')).toHaveCount(CASE_NAMES.length)
}

async function imageBase64(page: Page, mime: string, w: number, h: number) {
  return page.evaluate(({ mime, w, h }) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#2266cc'
    ctx.fillRect(0, 0, w, h)
    return c.toDataURL(mime).split(',')[1]
  }, { mime, w, h })
}

/** 官方形态的 Interactions mock；各开关用来模拟「与官方不一致」的渠道 */
interface Behavior {
  /** 响应里回显的模型，默认原样回显请求的 */
  model?: string
  /** 图片输出 token：数字 = 固定值，null = 不带 usage，undefined = 按档位 */
  tokens?: number | null
  /** 不返回 google_search_call 步骤 */
  noSearchStep?: boolean
  /** 官方不支持的 png / webp 也照样出图（渠道不一致） */
  acceptUnsupported?: boolean
  /** 返回的字节固定是 png，标签仍写请求的 mime_type */
  lieAboutMime?: boolean
  /** 成功响应里 model_output 的文字（默认 ok），用来模拟检索片段 */
  outputText?: string
  /** 非空时所有请求都返回 400，正文的 error.message 用这段 */
  failWith?: string
}

async function mockInteractions(page: Page, behavior: Behavior = {}) {
  const seen: { body: any; issuedId: string }[] = []
  let seq = 0
  await page.route('**/v1beta/interactions', async route => {
    const body = route.request().postDataJSON()
    const rf = body.response_format || {}
    const wantMime: string = rf.mime_type || 'image/png'
    // 官方 mime_type 枚举只有 image/jpeg；512 直连官方实测可以出图
    const unsupported = !!rf.mime_type && rf.mime_type !== 'image/jpeg'
    if (behavior.failWith || (unsupported && !behavior.acceptUnsupported)) {
      seen.push({ body, issuedId: '' })
      await route.fulfill({ status: 400, contentType: 'application/json', headers: CORS, body: JSON.stringify({ error: { message: behavior.failWith || 'unsupported parameter' } }) })
      return
    }
    // 等效边长取档位的 0.9：满足档位下限，又不用真画 4K 大图
    const tier: string = TIER_BASE[rf.image_size] ? rf.image_size : '1K'
    const [rw, rh] = String(rf.aspect_ratio || '1:1').split(':').map(Number)
    const eq = TIER_BASE[tier] * 0.9
    const w = Math.round(eq * Math.sqrt(rw / rh))
    const h = Math.round(eq / Math.sqrt(rw / rh))
    const realMime = behavior.lieAboutMime || wantMime === 'image/webp' ? 'image/png' : wantMime
    const data = await imageBase64(page, realMime, w, h)
    const id = `int-${++seq}`
    seen.push({ body, issuedId: id })
    const steps: any[] = [{ type: 'user_input', content: [{ type: 'image', mime_type: 'image/png', data: 'cmVm' }] }]
    if (body.tools && !behavior.noSearchStep) steps.push({ type: 'google_search_call' }, { type: 'google_search_result' })
    steps.push({ type: 'model_output', content: [{ type: 'text', text: behavior.outputText ?? 'ok' }, { type: 'image', mime_type: wantMime, data }] })
    const res: any = { id, status: 'completed', model: behavior.model ?? body.model, steps }
    if (behavior.tokens !== null) {
      res.usage = { output_tokens_by_modality: [{ modality: 'image', tokens: behavior.tokens ?? TIER_TOKENS[tier] }] }
    }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(res) })
  })
  return { seen }
}

async function runOne(page: Page, name: string) {
  const row = page.locator(`[data-case-name="${name}"]`)
  await row.click()
  await row.getByRole('button', { name: '▶ 运行此用例' }).click()
  return row
}

test('Nano Banana 2.1：价格含输入图，换模型名按失焦切换专属用例', async ({ page }) => {
  await page.goto('/')
  await addChannel(page)

  await page.getByRole('button', { name: '价格配置' }).click()
  await expect(page.getByRole('cell', { name: MODEL, exact: true })).toHaveCount(4)
  const nanoRows = page.locator('tr').filter({ has: page.getByRole('cell', { name: MODEL, exact: true }) })
  for (const v of ['0.0336', '0.0504', '0.113', '0.00168']) await expect(nanoRows.locator(`input[value="${v}"]`)).toHaveCount(1)
  await page.getByRole('button', { name: '批量测试', exact: true }).click()

  await page.getByRole('button', { name: /OpenAI images/ }).click()
  await page.getByText('Gemini generateContent').click()
  await expect(page.getByText('512 + 1:1（仅 flash）')).toBeVisible()

  // 逐字输入不弹窗也不重建；带前缀、大小写不同的名字照样走 Interactions
  const dialogs: string[] = []
  page.on('dialog', d => { dialogs.push(d.message()); void d.dismiss() })
  const input = page.getByPlaceholder('gemini-3-pro-image')
  await input.click()
  await input.pressSequentially('google/Gemini-Nano-Banana-2.1', { delay: 5 })
  await expect(page.getByText('512 + 1:1（仅 flash）')).toBeVisible()
  expect(dialogs).toEqual([])
  await input.blur()
  await expect(page.locator('[data-case-name]')).toHaveCount(12)
  await expect(page.getByText('此模型按官方 Interactions 发送：POST /v1beta/interactions')).toBeVisible()
  // nano 只用专属用例：通用 gemini 用例不再出现，参考图只有 2 条，预期不支持 2 条
  await expect(page.getByText('512 + 1:1（仅 flash）')).toHaveCount(0)
  for (const name of CASE_NAMES) await expect(page.locator(`[data-case-name="${name}"]`)).toHaveCount(1)
  await expect(page.locator('[data-case-name]').getByText('参考图', { exact: true })).toHaveCount(2)
  await expect(page.locator('[data-case-name]').getByText('预期不支持', { exact: true })).toHaveCount(2)

  // 估价：三图 = 2K 输出 0.0504 + 3 张输入图 × 0.00168；多轮 = 2 张 1K 输出 0.0672
  await expect(page.locator('[data-case-name="参考图 · 三图 PNG · 2K 5:4"]').getByText(/\$0\.055/)).toBeVisible()
  await expect(page.locator('[data-case-name="多轮编辑 · 1K 1:1"]').getByText(/\$0\.067/)).toBeVisible()

  // 已有结果时跨 nano 边界：失焦才弹窗，取消后模型名恢复、用例不动
  const mock = await mockInteractions(page)
  const first = await runOne(page, '2K · 16:9 · JPEG')
  await expect(first.getByText(/✓ 通过/).first()).toBeVisible()
  expect(mock.seen).toHaveLength(1)
  await input.fill('gemini-3-pro-image-preview')
  await input.blur()
  await expect.poll(() => dialogs.length).toBe(1)
  await expect(input).toHaveValue('google/Gemini-Nano-Banana-2.1')
  await expect(page.locator('[data-case-name]')).toHaveCount(12)
})

test('Nano Banana 2.1：官方形态下 12 条用例全部按预期通过，参数原样透传', async ({ page }) => {
  test.setTimeout(180_000)
  const mock = await mockInteractions(page)
  await page.goto('/')
  await addChannel(page)
  await useNanoCases(page)

  await page.getByRole('button', { name: '▶ 全部运行' }).click()
  await expect(page.getByText('批量测试结束')).toBeVisible({ timeout: 150_000 })
  for (const name of CASE_NAMES) {
    await expect(page.locator(`[data-case-name="${name}"]`).getByText(/✓ 通过/).first(), name).toBeVisible()
  }
  // 12 条用例，其中多轮编辑发 2 次
  expect(mock.seen).toHaveLength(13)
  const rfOf = (b: any) => b.response_format
  const find = (pred: (b: any) => boolean) => mock.seen.map(s => s.body).filter(pred)

  const def = find(b => typeof b.input === 'string' && !b.response_format && !b.previous_interaction_id && !b.generation_config && !b.tools)
  expect(def).toHaveLength(1)
  expect(def[0].model).toBe(MODEL)

  expect(find(b => rfOf(b)?.image_size === '2K' && rfOf(b)?.aspect_ratio === '16:9' && rfOf(b)?.mime_type === 'image/jpeg')).toHaveLength(1)
  expect(find(b => rfOf(b)?.image_size === '2K' && rfOf(b)?.aspect_ratio === '9:16' && !rfOf(b).mime_type)).toHaveLength(1)
  expect(find(b => rfOf(b)?.image_size === '4K' && rfOf(b)?.aspect_ratio === '21:9' && !rfOf(b).mime_type)).toHaveLength(1)
  // 正向只有 2K 16:9 与 google_search 带 jpeg；png / webp 各一条且被拒；512 是正向用例、用枚举写法
  expect(find(b => rfOf(b)?.mime_type === 'image/jpeg')).toHaveLength(2)
  expect(find(b => rfOf(b)?.mime_type === 'image/png' && rfOf(b)?.image_size === '1K' && rfOf(b)?.aspect_ratio === '1:1')).toHaveLength(1)
  expect(find(b => rfOf(b)?.mime_type === 'image/webp')).toHaveLength(1)
  expect(find(b => rfOf(b)?.image_size === '512')).toHaveLength(1)
  expect(find(b => rfOf(b)?.image_size === '512px')).toHaveLength(0)

  // 参考图：单图 jpeg、三图 png，字节非空；只有这 2 条带参考图
  const single = find(b => Array.isArray(b.input) && b.input.some((p: any) => p.type === 'image' && p.mime_type === 'image/jpeg'))
  expect(single).toHaveLength(1)
  expect(single[0].input.filter((p: any) => p.type === 'image')).toHaveLength(1)
  expect(single[0].input.find((p: any) => p.type === 'image').data.length).toBeGreaterThan(20)
  const three = find(b => Array.isArray(b.input) && b.input.filter((p: any) => p.type === 'image').length === 3)
  expect(three).toHaveLength(1)
  expect(three[0].input.every((p: any) => p.type !== 'image' || p.mime_type === 'image/png')).toBe(true)
  expect(find(b => Array.isArray(b.input) && b.input.some((p: any) => p.type === 'image'))).toHaveLength(2)

  // 多轮：第一轮 store=true，第二轮只带编辑指令和第一轮返回的 id
  const turn1 = mock.seen.find(s => s.body.store === true)!
  const turn2 = mock.seen.find(s => s.body.previous_interaction_id)!
  expect(turn1.body.previous_interaction_id).toBeUndefined()
  expect(typeof turn2.body.input).toBe('string')
  expect(turn2.body.previous_interaction_id).toBe(turn1.issuedId)
  expect(turn2.body.response_format).toEqual(turn1.body.response_format)
  expect(turn1.body.response_format.mime_type).toBeUndefined()

  const thinking = find(b => b.generation_config?.thinking_level === 'minimal')
  expect(thinking).toHaveLength(1)
  expect(thinking[0].response_format.mime_type).toBeUndefined()
  const search = find(b => Array.isArray(b.tools))
  expect(search).toHaveLength(1)
  expect(search[0].tools).toEqual([{ type: 'google_search' }])

  // 通过的用例都带上「响应结构 / 模型回显 / 图片输出 token」三项
  const row = page.locator('[data-case-name="2K · 16:9 · JPEG"]')
  for (const name of ['响应结构', '模型回显', '图片输出 token']) await expect(row.getByText(name, { exact: true })).toBeVisible()
  await expect(page.locator('[data-case-name="google_search · 1K 16:9 · JPEG"]').getByText('联网搜索', { exact: true })).toBeVisible()
  await expect(page.locator('[data-case-name="多轮编辑 · 1K 1:1"]').getByText('多轮编辑', { exact: true })).toBeVisible()
})

test('Nano Banana 2.1：偷换模型、token 对不上、缺 usage、没有搜索步骤都会被抓住', async ({ page }) => {
  const behavior: Behavior = {}
  await mockInteractions(page, behavior)
  await page.goto('/')
  await addChannel(page)
  await useNanoCases(page)

  // 回显成更便宜的模型，且按 1K 的 token 计量：2K 请求对不上
  Object.assign(behavior, { model: 'gemini-3.1-flash-image', tokens: 1120 })
  const row = await runOne(page, '2K · 16:9 · JPEG')
  await expect(row.getByText(/✕/).first()).toBeVisible()
  await expect(row.getByText('gemini-3.1-flash-image').first()).toBeVisible()
  await expect(row.getByText('1680').first()).toBeVisible()

  // 缺 usage
  Object.assign(behavior, { model: undefined, tokens: null })
  await row.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(row.getByText('usage 缺失或没有 image 模态')).toBeVisible()
  await expect(row.getByText(/✕/).first()).toBeVisible()

  // 恢复官方形态后通过
  Object.assign(behavior, { tokens: undefined })
  await row.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(row.getByText(/✓ 通过/).first()).toBeVisible()

  // 4K 按 3.1 Flash Image 的 2520 token 计量：模型指纹指向 3.1
  Object.assign(behavior, { tokens: 2520 })
  const fourK = await runOne(page, '4K · 21:9')
  await expect(fourK.getByText('模型指纹', { exact: true })).toBeVisible()
  await expect(fourK.getByText(/符合 3\.1 Flash Image 的 4K 计费/)).toBeVisible()
  Object.assign(behavior, { tokens: undefined })

  // google_search 没有搜索步骤
  Object.assign(behavior, { noSearchStep: true })
  const search = await runOne(page, 'google_search · 1K 16:9 · JPEG')
  await expect(search.getByText(/✕/).first()).toBeVisible()
  await expect(search.getByText('0 个')).toBeVisible()
})

test('Nano Banana 2.1：预期不支持的参数，渠道接受并出图判未通过；字节与标签不符写出两边', async ({ page }) => {
  const behavior: Behavior = { acceptUnsupported: true }
  await mockInteractions(page, behavior)
  await page.goto('/')
  await addChannel(page)
  await useNanoCases(page)

  // png / webp：官方都不支持，渠道却出了图 → 一律未通过（不看出的是什么格式）
  const accepted = /HTTP 200 已出图（渠道接受了官方不支持的参数）/
  const rows: Locator[] = []
  for (const name of ['输出 PNG（预期不支持）', '输出 WebP（预期不支持）']) {
    const row = await runOne(page, name)
    await expect(row.getByText(/✕/).first(), name).toBeVisible()
    await expect(row.getByRole('cell', { name: accepted }), name).toBeVisible()
    rows.push(row)
  }

  // 被 4xx 拒绝才算通过
  Object.assign(behavior, { acceptUnsupported: false })
  for (const row of rows) {
    await row.getByRole('button', { name: '▶ 运行此用例' }).click()
    await expect(row.getByText('✓ 通过 1/1')).toBeVisible()
  }

  // JPEG 标签 + png 字节
  Object.assign(behavior, { lieAboutMime: true })
  const jpeg = await runOne(page, '2K · 16:9 · JPEG')
  await expect(jpeg.getByText(/✕/).first()).toBeVisible()
  await expect(jpeg.getByText('png（标签 jpeg）')).toBeVisible()
})

test('Nano Banana 2.1：多轮编辑第一轮失败时记失败并说明原因', async ({ page }) => {
  let calls = 0
  await page.route('**/v1beta/interactions', async route => {
    calls++
    await route.fulfill({ status: 400, contentType: 'application/json', headers: CORS, body: JSON.stringify({ error: { message: 'store not supported' } }) })
  })
  await page.goto('/')
  await addChannel(page)
  await useNanoCases(page)
  const row = await runOne(page, '多轮编辑 · 1K 1:1')
  await expect(row.getByText(/第一轮失败（HTTP 400）：store not supported/)).toBeVisible()
  expect(calls).toBe(1)
})

test('结果区的响应头、响应体、请求体都能一键复制，点按钮不会展开或收起折叠块', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await mockInteractions(page)
  await page.goto('/')
  await addChannel(page)
  await useNanoCases(page)
  const row = await runOne(page, '2K · 16:9 · JPEG')
  await expect(row.getByText(/✓ 通过/).first()).toBeVisible()

  const block = (label: RegExp) => row.locator('details').filter({ has: page.locator('summary', { hasText: label }) })
  const copyFrom = async (label: RegExp) => {
    const d = block(label)
    const wasOpen = await d.evaluate(el => (el as HTMLDetailsElement).open)
    await d.locator('summary').getByRole('button', { name: '复制' }).click()
    await expect(d.locator('summary').getByRole('button', { name: '✓ 已复制' })).toBeVisible()
    expect(await d.evaluate(el => (el as HTMLDetailsElement).open)).toBe(wasOpen)
    return page.evaluate(() => navigator.clipboard.readText())
  }

  expect(JSON.parse(await copyFrom(/^响应体/)).id).toMatch(/^int-/)
  expect(JSON.parse(await copyFrom(/^响应头/))).toEqual(expect.any(Object))
  expect(await copyFrom(/^已发送的请求体/)).toContain('"model": "gemini-nano-banana-2.1"')
})

test('Request ID：成功响应正文里碰巧出现 request id 不当成网关 ID，只有错误正文才兜底', async ({ page }) => {
  // mock 不暴露 x-oneapi-request-id 头，等同网关没配 Access-Control-Expose-Headers
  const behavior: Behavior = { outputText: '检索到的网页片段：… (request id: FROM-SEARCH-SNIPPET) …' }
  await mockInteractions(page, behavior)
  await page.goto('/')
  await addChannel(page)
  await useNanoCases(page)

  const row = await runOne(page, 'google_search · 1K 16:9 · JPEG')
  await expect(row.getByText(/✓ 通过/).first()).toBeVisible()
  await expect(row.getByText('x-oneapi-request-id:')).toHaveCount(0)
  // 片段原文仍在响应体里，只是没被认成网关 ID
  await expect(row.locator('pre[data-response-body="true"]')).toContainText('FROM-SEARCH-SNIPPET')

  Object.assign(behavior, { failWith: 'upstream error: do request failed (request id: GW-ERR-42)' })
  await row.getByRole('button', { name: '▶ 运行此用例' }).click()
  await expect(row.getByText('x-oneapi-request-id:')).toBeVisible()
  await expect(row.getByText('GW-ERR-42', { exact: true })).toBeVisible()
})

// ---------- Nano Banana 3（Interactions）----------
const NANO3 = 'gemini-nano-banana-3'
const NANO3_CASE_COUNT = 19

async function alphaImageBase64(page: Page, w: number, h: number, opaque: boolean) {
  return page.evaluate(({ w, h, opaque }) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')!
    if (opaque) {
      ctx.fillStyle = '#7aa5d8'
      ctx.fillRect(0, 0, w, h)
    } else {
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = '#d43f35'
      ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.min(w, h) / 3, 0, Math.PI * 2); ctx.fill()
    }
    return c.toDataURL('image/png').split(',')[1]
  }, { w, h, opaque })
}

function nano3Size(tier: string | undefined, ratio: string | undefined): [number, number] {
  const base = tier === '4K' ? 4096 : tier === '2K' ? 2048 : tier === '8K' ? 8192 : 1024
  const [rw, rh] = String(ratio || '1:1').split(':').map(Number)
  const eq = base * 0.92
  return [Math.round(eq * Math.sqrt(rw / rh)), Math.round(eq / Math.sqrt(rw / rh))]
}


async function mockNano3Interactions(page: Page) {
  const seen: { body: any; headers: Record<string, string> }[] = []
  const pngOpaque = new Map<string, string>()
  const pngAlpha = new Map<string, string>()
  const jpegCache = new Map<string, string>()
  const jpegFor = async (w: number, h: number) => {
    const key = `${w}x${h}`
    if (!jpegCache.has(key)) jpegCache.set(key, await imageBase64(page, 'image/jpeg', w, h))
    return jpegCache.get(key)!
  }
  const opaquePng = async (w: number, h: number) => {
    const key = `${w}x${h}`
    if (!pngOpaque.has(key)) pngOpaque.set(key, await alphaImageBase64(page, w, h, true))
    return pngOpaque.get(key)!
  }
  const alphaPng = async (w: number, h: number) => {
    const key = `${w}x${h}`
    if (!pngAlpha.has(key)) pngAlpha.set(key, await alphaImageBase64(page, w, h, false))
    return pngAlpha.get(key)!
  }
  const err = { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'The requested combination of parameters is invalid.' } }
  await page.route('**/v1beta/interactions', async route => {
    const req = route.request()
    const body = req.postDataJSON()
    seen.push({ body, headers: await req.allHeaders() })
    const rf = body.response_format || {}
    const input = Array.isArray(body.input) ? body.input : []
    const imgs = input.filter((x: any) => x?.type === 'image')
    const hasText = typeof body.input === 'string' || input.some((x: any) => x?.type === 'text')
    const task = body.generation_config?.image_config?.task || ''
    const mask = imgs.find((x: any) => x?.annotations?.[0]?.reference_type === 'mask')
    const bad = (rf.background === 'transparent' && rf.mime_type === 'image/jpeg')
      || (task === 'upscale' && (hasText || rf.aspect_ratio))
      || (task === 'upscale' && rf.image_size === '8K')
      || (mask && mask.mime_type !== 'image/png')
    if (bad) {
      await route.fulfill({ status: 400, contentType: 'application/json', headers: CORS, body: JSON.stringify(err) })
      return
    }

    const contents: any[] = [{ type: 'text', text: 'ok' }]
    let tier = String(rf.image_size || '1K')
    let dims = nano3Size(tier, rf.aspect_ratio)
    let usageTier = tier in TIER_TOKENS ? tier : '1K'
    let count = 1
    if (task === 'upscale') { dims = [2048, 2048]; usageTier = '2K' }
    if (task === 'upscale') {
      contents.push({ type: 'image', mime_type: 'image/jpeg', data: await jpegFor(dims[0], dims[1]) })
    } else if (task === 'svg_layering') {
      dims = nano3Size('2K', rf.aspect_ratio)
      const layerPng = await opaquePng(1752, 2336)
      const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dims[0]} ${dims[1]}"><g><text x="4" y="20">PARIS</text><image href="data:image/png;base64,${layerPng}"/><image href="data:image/png;base64,${layerPng}"/></g></svg>`).toString('base64')
      contents.push({ type: 'image', mime_type: 'image/svg+xml', data: svg })
      contents.push({ type: 'image', mime_type: 'image/png', data: await opaquePng(dims[0], dims[1]) })
    } else if (body.input !== undefined && typeof body.input !== 'string' && imgs.length === 1 && /Decompose this image into 4/.test(String(input.find((x: any) => x?.type === 'text')?.text || ''))) {
      count = 4
      dims = nano3Size('2K', '1:1')
      contents.push({ type: 'image', mime_type: 'image/jpeg', data: await jpegFor(dims[0], dims[1]) })
      for (let i = 0; i < 3; i++) contents.push({ type: 'image', mime_type: 'image/png', data: await alphaPng(dims[0], dims[1]) })
    } else if (imgs.some((x: any) => x?.annotations)) {
      contents.push({ type: 'image', mime_type: 'image/png', data: await opaquePng(dims[0], dims[1]) })
    } else if (imgs.length === 1 && /dense instance segmentation/i.test(String(input.find((x: any) => x?.type === 'text')?.text || ''))) {
      dims = [512, 512]
      contents.push({ type: 'image', mime_type: 'image/png', data: await opaquePng(512, 512) })
    } else if (rf.background === 'transparent' || (imgs.length === 1 && /Segment and extract/i.test(String(input.find((x: any) => x?.type === 'text')?.text || '')))) {
      contents.push({ type: 'image', mime_type: 'image/png', data: await alphaPng(dims[0], dims[1]) })
    } else {
      const mime = rf.mime_type || 'image/png'
      const data = mime === 'image/jpeg' ? await jpegFor(dims[0], dims[1]) : await opaquePng(dims[0], dims[1])
      contents.push({ type: 'image', mime_type: mime, data })
    }

    const steps: any[] = [{ type: 'model_output', content: contents }]
    if (Array.isArray(body.tools)) steps.unshift({ type: 'google_search_call' }, { type: 'google_search_result' })
    const id = body.previous_interaction_id ? 'int-n3-second' : `int-n3-${seen.length}`
    const res: any = {
      id, status: 'completed', model: body.model, steps,
      usage: {
        ...(imgs.length ? { input_tokens_by_modality: [{ modality: 'image', tokens: imgs.length * 1120 }] } : {}),
        output_tokens_by_modality: [{ modality: 'image', tokens: task === 'svg_layering' ? 3360 : (TIER_TOKENS[usageTier] || 1120) * count }],
      },
    }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(res) })
  })
  return { seen }
}

test('Nano Banana 3 Interactions：专属用例、默认勾选与官方请求/响应形态', async ({ page }) => {
  test.setTimeout(240_000)
  const { seen } = await mockNano3Interactions(page)
  await page.goto('/')
  await addChannel(page)
  await page.getByRole('button', { name: /OpenAI images/ }).click()
  await page.getByText('Gemini generateContent').click()
  const input = page.getByPlaceholder('gemini-3-pro-image')
  await input.fill(NANO3)
  await input.blur()
  await expect(page.locator('[data-case-name]')).toHaveCount(NANO3_CASE_COUNT)
  for (const slow of ['8K · 21:9', '栅格图层拆分 · 3～6 层', '直接 upscale · 4K', 'SVG 文生 · layered', 'SVG 图转矢量 · layered', 'thinking_level=high · 1K']) {
    await expect(page.locator(`[data-case-name="${slow}"] input[type="checkbox"]`)).not.toBeChecked()
  }

  await page.getByRole('button', { name: '▶ 运行选中' }).click()
  await expect(page.getByText('批量测试结束')).toBeVisible({ timeout: 180_000 })
  await expect(page.getByText('通过 13 · 未通过 0')).toBeVisible()

  const bodies = seen.map(x => x.body)
  expect(seen.every(x => x.headers['api-revision'] !== undefined || !(x.body.generation_config || x.body.response_format?.background || x.body.response_format?.image_size === '8K'))).toBe(true)
  const transparent = bodies.find(b => b.response_format?.background === 'transparent' && b.response_format?.mime_type === 'image/jpeg')
  expect(transparent).toBeTruthy()
  const rejectRows = seen.filter(x => x.body.response_format?.background === 'transparent' && x.body.response_format?.mime_type === 'image/jpeg')
  expect(rejectRows).toHaveLength(1)
  const mask = bodies.find(b => Array.isArray(b.input) && b.input.some((x: any) => x.annotations?.[0]?.reference_type === 'mask' && x.mime_type === 'image/png'))
  expect(mask.input.filter((x: any) => x.type === 'image')).toHaveLength(2)
  const refs14 = bodies.find(b => Array.isArray(b.input) && b.input.filter((x: any) => x.type === 'image').length === 14)
  expect(refs14).toBeTruthy()
  const imageSearch = bodies.find(b => b.tools?.[0]?.search_types?.includes('image_search'))
  expect(imageSearch.tools).toEqual([{ type: 'google_search', search_types: ['web_search', 'image_search'] }])
  const second = bodies.find(b => b.previous_interaction_id)
  expect(second.previous_interaction_id).toMatch(/^int-n3-/)
  expect(bodies.every(b => String(b.model).includes(NANO3))).toBe(true)

  await expect(page.locator('[data-case-name="拒绝 · transparent + JPEG"]').getByRole('cell', { name: 'INVALID_ARGUMENT' }).first()).toBeVisible()
  await expect(page.locator('[data-case-name="Web + Image Search"]').getByText('联网搜索')).toBeVisible()
  await expect(page.locator('[data-case-name="多轮编辑 · 1K 1:1"]').getByRole('cell', { name: '多轮编辑' })).toBeVisible()
})

test('Nano Banana 3 Interactions：慢用例可手动跑：图层、upscale、SVG', async ({ page }) => {
  test.setTimeout(180_000)
  const { seen } = await mockNano3Interactions(page)
  await page.goto('/')
  await addChannel(page)
  await page.getByRole('button', { name: /OpenAI images/ }).click()
  await page.getByText('Gemini generateContent').click()
  const input = page.getByPlaceholder('gemini-3-pro-image')
  await input.fill(NANO3)
  await input.blur()

  for (const name of ['栅格图层拆分 · 3～6 层', '直接 upscale · 4K', 'SVG 文生 · layered']) {
    const row = await runOne(page, name)
    await expect(row.getByText(/✓ 通过/), name).toBeVisible({ timeout: 30_000 })
  }
  const layerBody = seen.map(x => x.body).find(b => Array.isArray(b.input) && /Decompose this image into 4/.test(String(b.input.find((x: any) => x?.type === 'text')?.text || '')))
  expect(layerBody.response_format.background).toBe('auto')
  const upscale = seen.map(x => x.body).find(b => b.generation_config?.image_config?.task === 'upscale' && !b.response_format?.aspect_ratio)
  expect(upscale.input.some((x: any) => x.type === 'text')).toBe(false)
  const svg = seen.map(x => x.body).find(b => b.generation_config?.image_config?.task === 'svg_layering')
  expect(svg.generation_config.thinking_level).toBe('medium')
  await expect(page.locator('[data-case-name="栅格图层拆分 · 3～6 层"]').getByRole('cell', { name: '前景层透明' })).toBeVisible()
  await expect(page.locator('[data-case-name="直接 upscale · 4K"]').getByRole('cell', { name: '精确尺寸' })).toBeVisible()
  await expect(page.locator('[data-case-name="SVG 文生 · layered"]').getByRole('cell', { name: 'SVG 结构' })).toBeVisible()
})
