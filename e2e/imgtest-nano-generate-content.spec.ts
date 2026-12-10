import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': '*' }
const MODEL = 'gemini-nano-banana-2.1'
const TIER_BASE: Record<string, number> = { '1K': 1024, '2K': 2048, '4K': 4096 }
const GC_NAMES = [
  '默认参数 · 仅 contents',
  '2K · 16:9 · imageConfig',
  '2K · 9:16 · imageConfig',
  '4K · 21:9 · imageConfig',
  '参考图 · 单图 JPEG · 1K 1:1 · imageConfig',
  '参考图 · 三图 PNG · 2K 5:4 · imageConfig',
  'thinkingLevel=minimal · 1K 1:1',
  'google_search · 1K 16:9',
]

async function addChannel(page: Page) {
  await page.getByText('图片接口测试').click()
  await page.getByRole('button', { name: '渠道管理', exact: true }).click()
  await page.getByPlaceholder('例如：主线-oinone').fill('Nano-GC渠道')
  await page.getByPlaceholder('https://api.oinone.top').fill('https://mock.example')
  await page.getByPlaceholder('sk-xxxxxxxx').fill('sk-test-1234567890')
  await page.getByRole('button', { name: '保存渠道' }).click()
  await page.getByRole('button', { name: '批量测试', exact: true }).click()
}

async function pickGemini(page: Page) {
  await page.getByRole('button', { name: /OpenAI images/ }).click()
  await page.getByText('Gemini generateContent').click()
}

function sizeFor(tier: string, ratio: string): [number, number] {
  const [rw, rh] = ratio.split(':').map(Number)
  const eq = TIER_BASE[tier] * 0.9
  return [Math.round(eq * Math.sqrt(rw / rh)), Math.round(eq / Math.sqrt(rw / rh))]
}

async function imageBase64(page: Page, w: number, h: number) {
  return page.evaluate(({ w, h }) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#2266cc'
    ctx.fillRect(0, 0, w, h)
    return c.toDataURL('image/png').split(',')[1]
  }, { w, h })
}

test('Nano Banana 2.1 可在 Interactions 与 generateContent 之间切换', async ({ page }) => {
  test.setTimeout(180_000)
  const dialogs: string[] = []
  page.on('dialog', d => { dialogs.push(d.message()); void d.accept() })

  await page.goto('/')
  await addChannel(page)
  await pickGemini(page)

  const input = page.getByPlaceholder('gemini-3-pro-image')
  await input.fill(MODEL)
  await input.blur()
  await expect(page.locator('[data-case-name]')).toHaveCount(12)
  await expect(page.getByText('此模型按官方 Interactions 发送：POST /v1beta/interactions')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Interactions', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'generateContent', exact: true })).toBeVisible()

  // 还没跑过：换成通用 Gemini 不该弹确认，开关也应消失
  await input.fill('gemini-3-pro-image')
  await input.blur()
  await expect(page.getByRole('button', { name: 'Interactions', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'generateContent', exact: true })).toHaveCount(0)
  await expect(page.getByText('512 + 1:1（仅 flash）')).toBeVisible()
  expect(dialogs).toEqual([])

  await input.fill(MODEL)
  await input.blur()
  await expect(page.locator('[data-case-name]')).toHaveCount(12)
  await expect(page.getByText('此模型按官方 Interactions 发送：POST /v1beta/interactions')).toBeVisible()
  expect(dialogs).toEqual([])

  await page.getByRole('button', { name: 'generateContent', exact: true }).click()
  await expect(page.locator('[data-case-name]')).toHaveCount(GC_NAMES.length)
  for (const name of GC_NAMES) await expect(page.locator(`[data-case-name="${name}"]`)).toHaveCount(1)
  await expect(page.locator('[data-case-name="2K · 9:16"]')).toHaveCount(0)
  await expect(page.locator('[data-case-name="4K · 21:9"]')).toHaveCount(0)
  await expect(page.locator('[data-case-name="512 · 1:1"]')).toHaveCount(0)
  await expect(page.getByText(`此模型按 generateContent 发送：POST /v1/models/${MODEL}:generateContent`)).toBeVisible()
  await expect(page.locator('[data-case-name="4K · 21:9 · imageConfig"]').getByText(/\$0\.113/)).toBeVisible()
  await expect(page.locator('[data-case-name="参考图 · 三图 PNG · 2K 5:4 · imageConfig"]').getByText(/\$0\.055/)).toBeVisible()
  expect(dialogs).toEqual([])

  const needed = new Map<string, [number, number]>([
    ['1K 1:1', sizeFor('1K', '1:1')],
    ['1K 16:9', sizeFor('1K', '16:9')],
    ['2K 16:9', sizeFor('2K', '16:9')],
    ['2K 9:16', sizeFor('2K', '9:16')],
    ['2K 5:4', sizeFor('2K', '5:4')],
    ['4K 21:9', sizeFor('4K', '21:9')],
    ['thought', [8, 8]],
  ])
  const pngs = new Map<string, string>()
  for (const [key, [w, h]] of needed) pngs.set(key, await imageBase64(page, w, h))

  const seen: { url: string; headers: Record<string, string>; body: any }[] = []
  let grounded = false
  await page.route(`**/v1/models/${MODEL}:generateContent`, async route => {
    const body = route.request().postDataJSON()
    seen.push({ url: route.request().url(), headers: await route.request().allHeaders(), body })
    const ic = body.generationConfig?.imageConfig || {}
    const key = ic.imageSize && ic.aspectRatio ? `${ic.imageSize} ${ic.aspectRatio}` : '1K 1:1'
    const data = pngs.get(key) || pngs.get('1K 1:1')!
    const candidate: any = {
      content: {
        parts: [
          { thought: true, inlineData: { mimeType: 'image/png', data: pngs.get('thought') } },
          { inlineData: { mimeType: 'image/png', data } },
        ],
      },
    }
    if (grounded && Array.isArray(body.tools)) candidate.groundingMetadata = { webSearchQueries: ['san francisco weather'] }
    const res: any = { candidates: [candidate] }
    const tier = ic.imageSize
    if (tier === '4K') res.usageMetadata = { candidatesTokenCount: 9999, candidatesTokensDetails: [{ modality: 'TEXT', tokenCount: 8 }, { modality: 'IMAGE', tokenCount: 2520 }] }
    else if (body.generationConfig) res.usageMetadata = { candidatesTokenCount: 9999, candidatesTokensDetails: [{ modality: 'IMAGE', tokenCount: 1120 }] }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(res) })
  })

  await page.getByRole('button', { name: '▶ 全部运行' }).click()
  await expect(page.getByText('批量测试结束')).toBeVisible({ timeout: 150_000 })

  const row = (name: string) => page.locator(`[data-case-name="${name}"]`)
  await expect(row('默认参数 · 仅 contents').getByText('✓ 通过 3/3')).toBeVisible()
  await expect(row('2K · 16:9 · imageConfig').getByText('✓ 通过 5/5')).toBeVisible()
  await expect(row('2K · 9:16 · imageConfig').getByText(/✓ 通过/)).toBeVisible()
  await expect(row('4K · 21:9 · imageConfig').getByText(/✓ 通过/)).toBeVisible()
  await expect(row('参考图 · 单图 JPEG · 1K 1:1 · imageConfig').getByText(/✓ 通过/)).toBeVisible()
  await expect(row('参考图 · 三图 PNG · 2K 5:4 · imageConfig').getByText(/✓ 通过/)).toBeVisible()
  await expect(row('thinkingLevel=minimal · 1K 1:1').getByText(/✓ 通过/)).toBeVisible()
  await expect(row('google_search · 1K 16:9').getByText('✕ 5/6 通过')).toBeVisible()

  await row('默认参数 · 仅 contents').click()
  await expect(row('默认参数 · 仅 contents').getByText('无 usage')).toBeVisible()
  await expect(row('默认参数 · 仅 contents').locator('span', { hasText: '返回张数' })).toContainText('1')
  await row('4K · 21:9 · imageConfig').click()
  await expect(row('4K · 21:9 · imageConfig').getByText('2520 token')).toBeVisible()
  await expect(row('4K · 21:9 · imageConfig').getByText('模型指纹')).toHaveCount(0)
  await expect(row('google_search · 1K 16:9').getByText('联网搜索', { exact: true })).toBeVisible()
  await expect(row('google_search · 1K 16:9').getByText('未通过').first()).toBeVisible()

  expect(seen).toHaveLength(8)
  expect(seen[0].url).toContain(`/v1/models/${MODEL}:generateContent`)
  expect(seen[0].headers['x-goog-api-key']).toBe('sk-test-1234567890')
  const bodies = seen.map(s => s.body)
  const rawOf = (b: any) => JSON.stringify(b)
  for (const b of bodies) {
    expect(rawOf(b)).not.toContain('responseFormat')
    expect(rawOf(b)).not.toContain('response_format')
    expect(rawOf(b)).not.toContain('previous_interaction_id')
    expect(b.contents[0].role).toBeUndefined()
  }
  const def = bodies.find((b: any) => !b.generationConfig && !b.tools)
  expect(def.contents).toEqual([{ parts: [{ text: '一只在月球上喝咖啡的猫，电影质感' }] }])
  const wide = bodies.find((b: any) => b.generationConfig?.imageConfig?.imageSize === '2K' && b.generationConfig?.imageConfig?.aspectRatio === '16:9' && !b.tools)
  expect(wide.generationConfig.responseModalities).toEqual(['TEXT', 'IMAGE'])
  expect(wide.generationConfig.imageConfig).toEqual({ aspectRatio: '16:9', imageSize: '2K' })
  const think = bodies.find((b: any) => b.generationConfig?.thinkingConfig)
  expect(think.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'minimal' })
  expect(think.generationConfig.responseModalities).toEqual(['TEXT', 'IMAGE'])
  expect(think.generationConfig.imageConfig).toEqual({ aspectRatio: '1:1', imageSize: '1K' })
  const searchBodies = bodies.filter((b: any) => Array.isArray(b.tools))
  expect(searchBodies).toHaveLength(1)
  expect(searchBodies[0].tools).toEqual([{ google_search: {} }])
  expect(searchBodies[0].generationConfig.imageConfig).toEqual({ aspectRatio: '16:9', imageSize: '1K' })
  const single = bodies.find((b: any) => (b.contents?.[0]?.parts || []).filter((p: any) => p.inline_data?.mime_type === 'image/jpeg').length === 1)
  expect(single.contents[0].parts.find((p: any) => p.inline_data).inline_data.data.length).toBeGreaterThan(20)
  const three = bodies.find((b: any) => (b.contents?.[0]?.parts || []).filter((p: any) => p.inline_data).length === 3)
  expect(three.contents[0].parts.filter((p: any) => p.inline_data).every((p: any) => p.inline_data.mime_type === 'image/png')).toBe(true)

  grounded = true
  const searchRow = row('google_search · 1K 16:9')
  const rerun = searchRow.getByRole('button', { name: '▶ 运行此用例' })
  if (!(await rerun.isVisible())) await searchRow.locator('span', { hasText: 'google_search · 1K 16:9' }).click()
  await rerun.click()
  await expect(searchRow.getByText('✓ 通过 6/6')).toBeVisible()
  expect(seen).toHaveLength(9)

  await page.getByRole('button', { name: /^历史记录/ }).click()
  await expect(page.getByText('Gemini · generateContent')).toBeVisible()
  await expect(page.getByText('通过 8/8')).toBeVisible()
  await page.getByRole('button', { name: '↺ 还原到工作台' }).click()
  await expect(page.getByTestId('imgtest-restored-note')).toBeVisible()
  await expect(page.locator('[data-case-name]')).toHaveCount(8)
  await expect(page.getByText(`此模型按 generateContent 发送：POST /v1/models/${MODEL}:generateContent`)).toBeVisible()
  await expect(searchRow.getByText(/✓ 通过/)).toBeVisible()

  await page.getByRole('button', { name: 'Interactions', exact: true }).click()
  await expect(page.locator('[data-case-name]')).toHaveCount(12)
  await expect(page.getByText('此模型按官方 Interactions 发送：POST /v1beta/interactions')).toBeVisible()
  await expect(page.getByTestId('imgtest-restored-note')).toHaveCount(0)
  await expect(page.getByText(/✓ 通过/)).toHaveCount(0)
  expect(dialogs).toHaveLength(2)
  expect(dialogs[0]).toContain('当前批量测试页已有结果')
  expect(dialogs[1]).toContain('切换端点会更换用例列表')
})

// ---------- Nano Banana 3（generateContent）----------
const NANO3 = 'gemini-nano-banana-3'
const NANO3_CASE_COUNT = 19

async function nano3Image(page: Page, mime: string, w: number, h: number, alpha = false) {
  return page.evaluate(({ mime, w, h, alpha }) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')!
    if (alpha && mime === 'image/png') {
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = '#c83228'
      ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.min(w, h) / 3, 0, Math.PI * 2); ctx.fill()
    } else {
      ctx.fillStyle = '#3977c8'
      ctx.fillRect(0, 0, w, h)
    }
    return c.toDataURL(mime).split(',')[1]
  }, { mime, w, h, alpha })
}

function gcDims(tier: string | undefined, ratio: string | undefined): [number, number] {
  const base = tier === '4K' ? 4096 : tier === '2K' ? 2048 : tier === '8K' ? 8192 : 1024
  const [rw, rh] = String(ratio || '1:1').split(':').map(Number)
  const eq = base * 0.92
  return [Math.round(eq * Math.sqrt(rw / rh)), Math.round(eq / Math.sqrt(rw / rh))]
}


async function mockNano3GenerateContent(page: Page) {
  const seen: { url: string; body: any }[] = []
  const err = { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'The requested combination of parameters is invalid.' } }
  const fulfillJson = async (route: any, body: any) => {
    const ic = body.generationConfig?.imageConfig || {}
    const partsIn = body.contents?.[0]?.parts || []
    const imgs = partsIn.filter((p: any) => p.inline_data)
    const hasText = partsIn.some((p: any) => typeof p.text === 'string')
    const task = ic.task || ''
    const mask = imgs.find((p: any) => p.imageMetadata?.referenceType === 'MASK')
    const bad = (ic.background === 'TRANSPARENT' && body.generationConfig?.imageConfig?.imageOutputOptions?.mimeType === 'image/jpeg')
      || (task === 'UPSCALE' && (hasText || ic.aspectRatio))
      || (task === 'UPSCALE' && ic.imageSize === '8K')
      || (mask && mask.inline_data?.mime_type !== 'image/png')
    if (bad) {
      await route.fulfill({ status: 400, contentType: 'application/json', headers: CORS, body: JSON.stringify(err) })
      return
    }
    const parts: any[] = []
    let dims = gcDims(ic.imageSize, ic.aspectRatio)
    let count = 1
    let usageTier = ic.imageSize || '1K'
    if (task === 'UPSCALE') { dims = [2048, 2048]; usageTier = '2K' }
    if (task === 'UPSCALE') {
      parts.push({ inlineData: { mimeType: 'image/jpeg', data: await nano3Image(page, 'image/jpeg', dims[0], dims[1]) } })
    } else if (task === 'SVG_LAYERING') {
      dims = gcDims('2K', ic.aspectRatio)
      const layerPng = await nano3Image(page, 'image/png', 1752, 2336)
      const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dims[0]} ${dims[1]}"><g><text>PARIS</text><image href="data:image/png;base64,${layerPng}"/><image href="data:image/png;base64,${layerPng}"/></g></svg>`).toString('base64')
      parts.push({ inlineData: { mimeType: 'image/svg+xml', data: svg } })
      parts.push({ inlineData: { mimeType: 'image/png', data: await nano3Image(page, 'image/png', dims[0], dims[1]) } })
    } else if (/Decompose this image into 4/.test(String(partsIn.find((p: any) => p.text)?.text || ''))) {
      count = 4
      dims = gcDims('2K', '1:1')
      parts.push({ inlineData: { mimeType: 'image/jpeg', data: await nano3Image(page, 'image/jpeg', dims[0], dims[1]) } })
      for (let i = 0; i < 3; i++) parts.push({ inlineData: { mimeType: 'image/png', data: await nano3Image(page, 'image/png', dims[0], dims[1], true) } })
    } else if (imgs.some((p: any) => p.imageMetadata)) {
      parts.push({ inlineData: { mimeType: 'image/png', data: await nano3Image(page, 'image/png', dims[0], dims[1]) } })
    } else if (/dense instance segmentation/i.test(String(partsIn.find((p: any) => p.text)?.text || ''))) {
      dims = [512, 512]
      parts.push({ inlineData: { mimeType: 'image/png', data: await nano3Image(page, 'image/png', 512, 512) } })
    } else if (ic.background === 'TRANSPARENT' || /Segment and extract/i.test(String(partsIn.find((p: any) => p.text)?.text || ''))) {
      parts.push({ inlineData: { mimeType: 'image/png', data: await nano3Image(page, 'image/png', dims[0], dims[1], true) } })
    } else {
      const opaqueJpeg = String(partsIn.find((p: any) => p.text)?.text || '') && ic.imageSize === '2K' && ic.aspectRatio === '16:9'
      const mime = opaqueJpeg ? 'image/jpeg' : 'image/png'
      parts.push({ inlineData: { mimeType: mime, data: await nano3Image(page, mime, dims[0], dims[1]) } })
    }
    const tokens: Record<string, number> = { '1K': 1120, '2K': 1680, '4K': 3780, '8K': 11340 }
    const imageTokenCount = task === 'SVG_LAYERING' ? 3360 : (tokens[usageTier] || 1120) * count
    const thinkingLevel = String(body.generationConfig?.thinkingConfig?.thinkingLevel || '').toUpperCase()
    const thoughtParts = ['MEDIUM', 'HIGH'].includes(thinkingLevel)
      ? [{ thought: true, inlineData: { mimeType: 'image/png', data: await nano3Image(page, 'image/png', 8, 8) } }]
      : []
    const candidate: any = { content: { parts: [...thoughtParts, ...parts] } }
    if (Array.isArray(body.tools)) candidate.groundingMetadata = { webSearchQueries: ['butterfly'], groundingChunks: [{ web: { uri: 'https://example.com/butterfly' } }] }
    return {
      candidates: [candidate],
      modelVersion: NANO3,
      usageMetadata: {
        ...(imgs.length ? {
          promptTokenCount: 17 + imgs.length * 1120,
          promptTokensDetails: [{ modality: 'TEXT', tokenCount: 17 }, { modality: 'IMAGE', tokenCount: imgs.length * 1120 }],
        } : {}),
        candidatesTokensDetails: [{ modality: 'IMAGE', tokenCount: imageTokenCount }],
      },
    }
  }
  await page.route('**/v1beta/models/**:streamGenerateContent*', async route => {
    const body = route.request().postDataJSON()
    seen.push({ url: route.request().url(), body })
    const res = await fulfillJson(route, body)
    if (res) {
      const frame = JSON.stringify({ candidates: res.candidates, modelVersion: res.modelVersion })
      // 快照式网关会反复回放同一 candidates；客户端必须按 inline data 去重，不能把一张图计成多张。
      const sse = `data: ${frame}\n\ndata: ${frame}\n\ndata: ${JSON.stringify({ usageMetadata: res.usageMetadata })}\n\ndata: [DONE]\n\n`
      await route.fulfill({ status: 200, contentType: 'text/event-stream', headers: CORS, body: sse })
    }
  })
  await page.route('**/v1beta/models/**:generateContent', async route => {
    const body = route.request().postDataJSON()
    seen.push({ url: route.request().url(), body })
    const res = await fulfillJson(route, body)
    if (res) await route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(res) })
  })
  return { seen }
}

test('Nano Banana 3 generateContent：v1beta、任务字段、SSE 与结构化拒绝', async ({ page }) => {
  test.setTimeout(240_000)
  const { seen } = await mockNano3GenerateContent(page)
  await page.goto('/')
  await addChannel(page)
  await pickGemini(page)
  const input = page.getByPlaceholder('gemini-3-pro-image')
  await input.fill(NANO3)
  await input.blur()
  await page.getByRole('button', { name: 'generateContent', exact: true }).click()
  await expect(page.locator('[data-case-name]')).toHaveCount(NANO3_CASE_COUNT)
  await expect(page.getByText(`此模型按 generateContent 发送：POST /v1beta/models/${NANO3}:generateContent`)).toBeVisible()
  for (const slow of ['8K · 21:9', '栅格图层拆分 · 3～6 层', '直接 upscale · 4K', 'SVG 文生 · layered', 'SVG 图转矢量 · layered', 'thinkingLevel=HIGH · 1K']) {
    await expect(page.locator(`[data-case-name="${slow}"] input[type="checkbox"]`)).not.toBeChecked()
  }

  await page.getByRole('button', { name: '▶ 运行选中' }).click()
  await expect(page.getByText('批量测试结束')).toBeVisible({ timeout: 180_000 })
  await expect(page.getByText('通过 13 · 未通过 0')).toBeVisible()

  const bodies = seen.map(x => x.body)
  expect(seen.every(x => x.url.includes('/v1beta/models/'))).toBe(true)
  expect(seen.some(x => x.url.includes(':streamGenerateContent?alt=sse'))).toBe(true)
  const transparentJpeg = bodies.find(b => b.generationConfig?.imageConfig?.background === 'TRANSPARENT' && b.generationConfig?.imageConfig?.imageOutputOptions?.mimeType === 'image/jpeg')
  expect(transparentJpeg).toBeTruthy()
  expect(transparentJpeg.generationConfig.responseFormat).toBeUndefined()
  const mask = bodies.find(b => (b.contents?.[0]?.parts || []).some((p: any) => p.imageMetadata?.referenceType === 'MASK' && p.inline_data?.mime_type === 'image/png'))
  expect(mask.contents[0].parts.filter((p: any) => p.inline_data)).toHaveLength(2)
  const refs14 = bodies.find(b => (b.contents?.[0]?.parts || []).filter((p: any) => p.inline_data).length === 14)
  expect(refs14).toBeTruthy()
  const search = bodies.find(b => Array.isArray(b.tools))
  expect(search.tools).toEqual([{ google_search: { searchTypes: { webSearch: {}, imageSearch: {} } } }])
  await expect(page.locator('[data-case-name="拒绝 · transparent + JPEG"]').getByRole('cell', { name: 'INVALID_ARGUMENT' }).first()).toBeVisible()
  await expect(page.locator('[data-case-name="流式 · streamGenerateContent"]').getByRole('cell', { name: '流式输出' })).toBeVisible()
})

test('Nano Banana 3 generateContent：慢用例可手动跑：图层、upscale、SVG', async ({ page }) => {
  test.setTimeout(180_000)
  const { seen } = await mockNano3GenerateContent(page)
  await page.goto('/')
  await addChannel(page)
  await pickGemini(page)
  const input = page.getByPlaceholder('gemini-3-pro-image')
  await input.fill(NANO3)
  await input.blur()
  await page.getByRole('button', { name: 'generateContent', exact: true }).click()

  for (const name of ['栅格图层拆分 · 3～6 层', '直接 upscale · 4K', 'SVG 文生 · layered']) {
    const row = page.locator(`[data-case-name="${name}"]`)
    await row.click()
    await row.getByRole('button', { name: '▶ 运行此用例' }).click()
    await expect(row.getByText(/✓ 通过/), name).toBeVisible({ timeout: 30_000 })
  }
  const upscale = seen.map(x => x.body).find(b => b.generationConfig?.imageConfig?.task === 'UPSCALE' && !b.generationConfig?.imageConfig?.aspectRatio)
  expect(upscale.contents[0].parts.some((p: any) => p.text)).toBe(false)
  const svg = seen.map(x => x.body).find(b => b.generationConfig?.imageConfig?.task === 'SVG_LAYERING')
  expect(svg.generationConfig.thinkingConfig.thinkingLevel).toBe('MEDIUM')
  await expect(page.locator('[data-case-name="栅格图层拆分 · 3～6 层"]').getByRole('cell', { name: '前景层透明' })).toBeVisible()
  await expect(page.locator('[data-case-name="直接 upscale · 4K"]').getByRole('cell', { name: '精确尺寸' })).toBeVisible()
  await expect(page.locator('[data-case-name="SVG 文生 · layered"]').getByRole('cell', { name: 'SVG 结构' })).toBeVisible()
})
