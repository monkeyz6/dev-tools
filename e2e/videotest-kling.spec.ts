import { test, expect } from '@playwright/test'
import { readHistoryStore, selectOption, inputByLabel } from './helpers'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': '*',
}

const KLING_CASES = [
  '音色 · 创建（voice_url）',
  '音色 · 自定义列表',
  '音色 · 官方列表',
  '主体 · 多图（小猪）',
  '主体 · 多图 · 绑音色',
  '主体 · 视频',
  '主体 · 自定义列表',
  '主体 · 官方列表',
  '文生 · 720p · 16:9 · 5s',
  '首帧 · 720p · 5s',
  '文生 · 1080p · 16:9 · 5s',
  '首中尾帧 · 720p · 5s',
  '文生 · 720p · 16:9 · 21s',
  '文生 · 720p · 9:16 · 3s',
  '文生 · 720p · 16:9 · 默认 10s',
  '全能参考 · 720p · 5s',
  '文生 · 4k · 16:9 · 5s',
  '全能参考 · 多图主体 · 720p · 5s',
  '全能参考 · 绑音色主体',
  '全能参考 · 视频主体',
  '全能参考 · 自定义音色',
  '全能参考 · 官方音色',
  '拒绝 · 8k',
  '拒绝 · 31s',
  '拒绝 · 2s',
  '拒绝 · 音色同传 voice_url 与 video_id',
  '拒绝 · 音色两者都不传',
  '拒绝 · 音色用 4.0 成片 video_id',
  '拒绝 · 音色名 21 字',
  '拒绝 · 主体名 21 字',
  '拒绝 · 主体描述 101 字',
  '拒绝 · 缺 element_image_list',
  '拒绝 · refer_images 4 张',
  '拒绝 · audio=original 加音色',
  '清理 · 删除主体',
  '清理 · 删除音色',
]

const FLASH_UNSUPPORTED = [
  '文生 · 1080p · 16:9 · 5s',
  '文生 · 4k · 16:9 · 5s',
  '首中尾帧 · 720p · 5s',
  '文生 · 720p · 16:9 · 21s',
]

function installVideoMetaStub(page: import('@playwright/test').Page) {
  return page.addInitScript(() => {
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get() { return 1280 } })
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get() { return 720 } })
    Object.defineProperty(HTMLVideoElement.prototype, 'duration', { configurable: true, get() { return 5 } })
    const proto = HTMLMediaElement.prototype
    const desc = Object.getOwnPropertyDescriptor(proto, 'src')
    if (!desc?.set || !desc.get) return
    Object.defineProperty(HTMLVideoElement.prototype, 'src', {
      configurable: true,
      get() { return desc.get!.call(this) },
      set(v: string) {
        desc.set!.call(this, v)
        queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
      },
    })
  })
}

async function fulfillCors(route: { request: () => { method: () => string }; fulfill: (r: object) => Promise<void> }, rest: { status: number; body: string }) {
  if (route.request().method() === 'OPTIONS') {
    await route.fulfill({ status: 204, headers: CORS })
    return
  }
  await route.fulfill({
    status: rest.status,
    contentType: 'application/json',
    headers: CORS,
    body: rest.body,
  })
}

async function setupChannel(page: import('@playwright/test').Page, baseUrl: string) {
  await page.getByRole('button', { name: '渠道管理', exact: true }).click()
  await page.getByPlaceholder('例如：主线-oinone').fill('Kling 渠道')
  await page.getByPlaceholder('https://api.oinone.top').fill(baseUrl)
  await page.getByPlaceholder('sk-xxxxxxxx').fill('sk-test-1234567890')
  await page.getByRole('button', { name: '保存渠道' }).click()
  await page.getByRole('button', { name: '批量测试', exact: true }).click()
}

async function runNamedCase(page: import('@playwright/test').Page, name: string) {
  const row = page.locator(`[data-case-name="${name}"]`)
  const runBtn = row.getByRole('button', { name: '▶ 运行此用例' })
  if (!await runBtn.isVisible()) await row.getByText(name, { exact: true }).click()
  await runBtn.click()
}

test('切到 Kling：出片用例和三条拒绝、ainowork 前缀、Flash 三条预期不支持、再切回另外三种接口', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.goto('/tools/videotest')
  await expect(page.getByText('本次测试配置')).toBeVisible()
  await expect(page.locator('[data-case-name="文生 · 仅必填"]')).toBeVisible()
  await setupChannel(page, 'https://api.ainowork.ai')

  await selectOption(page, '接口类型', 'Kling 4.0')
  await expect(inputByLabel(page, '模型编码')).toHaveValue('kling-4.0')
  await expect(page.getByRole('switch')).toHaveCount(0)
  await expect(page.getByTestId('videotest-first-frame')).toBeVisible()
  await expect(page.getByTestId('videotest-last-frame')).toBeVisible()
  await expect(page.getByTestId('videotest-ref-image')).toBeVisible()
  await expect(page.getByTestId('videotest-ref-video')).toBeVisible()
  await expect(page.getByTestId('videotest-ref-audio')).toHaveCount(0)
  await expect(page.getByTestId('videotest-sensitive-face')).toHaveCount(0)
  for (const name of KLING_CASES) {
    await expect(page.locator(`[data-case-name="${name}"]`)).toBeVisible()
    await expect(page.locator(`[data-case-name="${name}"] input[type="checkbox"]`)).toBeChecked()
    await expect(page.locator(`[data-case-name="${name}"]`).getByText('预期不支持', { exact: true })).toHaveCount(0)
  }
  await expect(page.locator('[data-case-name="文生 · 仅必填"]')).toHaveCount(0)

  await page.getByText('文生 · 720p · 16:9 · 5s', { exact: true }).click()
  const t2v = page.locator('[data-case-name="文生 · 720p · 16:9 · 5s"]')
  await expect(t2v).toContainText('POST /kling/text-to-video/kling-4.0')
  const preview = t2v.locator('textarea')
  await expect(preview).toContainText('"aspect_ratio": "16:9"')
  await expect(preview).toContainText('"resolution": "720p"')
  await expect(preview).toContainText('"duration": 5')
  await expect(preview).toContainText('{{external_task_id}}')
  await expect(preview).toContainText('"enabled": true')
  await expect(preview).not.toContainText('callback_url')
  await expect(preview).not.toContainText('byteplus')
  await expect(preview).not.toContainText('model_name')

  await page.getByText('首帧 · 720p · 5s', { exact: true }).click()
  const first = page.locator('[data-case-name="首帧 · 720p · 5s"]')
  await expect(first).toContainText('POST /kling/image-to-video/kling-4.0')
  const firstPreview = first.locator('textarea')
  await expect(firstPreview).toContainText('"type": "first_frame"')
  await expect(firstPreview).not.toContainText('aspect_ratio')

  await inputByLabel(page, '首帧').fill('')
  await expect(first).toContainText('不发送')

  await inputByLabel(page, '模型编码').fill('kling-4.0-flash')
  await inputByLabel(page, '模型编码').blur()
  for (const name of FLASH_UNSUPPORTED) {
    await expect(page.locator(`[data-case-name="${name}"]`).getByText('预期不支持', { exact: true })).toBeVisible()
  }
  await expect(page.locator('[data-case-name="文生 · 720p · 16:9 · 5s"]').getByText('预期不支持', { exact: true })).toHaveCount(0)
  await expect(page.locator('[data-case-name="首帧 · 720p · 5s"]').getByText('预期不支持', { exact: true })).toHaveCount(0)
  await expect(page.locator('[data-case-name="文生 · 720p · 9:16 · 3s"]').getByText('预期不支持', { exact: true })).toHaveCount(0)
  await expect(page.locator('[data-case-name="全能参考 · 720p · 5s"]').getByText('预期不支持', { exact: true })).toHaveCount(0)
  await expect(page.locator('[data-case-name="拒绝 · 8k"]').getByText('预期拒绝', { exact: true })).toBeVisible()
  await expect(page.locator('[data-case-name="拒绝 · 2s"]').getByText('预期拒绝', { exact: true })).toBeVisible()
  await page.getByText('文生 · 720p · 16:9 · 默认 10s', { exact: true }).click()
  await expect(page.locator('[data-case-name="文生 · 720p · 16:9 · 默认 10s"] textarea')).not.toContainText('"duration"')
  await page.getByText('全能参考 · 720p · 5s', { exact: true }).click()
  const omni = page.locator('[data-case-name="全能参考 · 720p · 5s"]')
  await expect(omni).toContainText('POST /kling/omni-video/kling-4.0-flash')
  await expect(omni.locator('textarea')).toContainText('"audio": "original"')
  await expect(omni.locator('textarea')).toContainText('"type": "base_video"')
  await page.getByText('文生 · 1080p · 16:9 · 5s', { exact: true }).click()
  await expect(page.locator('[data-case-name="文生 · 1080p · 16:9 · 5s"]')).toContainText('POST /kling/text-to-video/kling-4.0-flash')

  await inputByLabel(page, '模型编码').fill('kling-4.0-flash-preview')
  await inputByLabel(page, '模型编码').blur()
  await expect(page.locator('[data-case-name="文生 · 1080p · 16:9 · 5s"]').getByText('预期不支持', { exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: '渠道管理', exact: true }).click()
  await expect(page.getByText(/\/kling\/text-to-video/)).toBeVisible()
  await page.getByRole('button', { name: '批量测试', exact: true }).click()

  await selectOption(page, '接口类型', 'MiniMax-H3')
  await expect(page.locator('[data-case-name="文生 · 768P · 16:9 · 5s"]')).toBeVisible()
  await expect(page.locator('[data-case-name="文生 · 720p · 16:9 · 5s"]')).toHaveCount(0)
  await selectOption(page, '接口类型', 'Google Omni')
  await expect(page.locator('[data-case-name="Omni · 文生仅必填"]')).toBeVisible()
  await selectOption(page, '接口类型', 'Seedance 火山原生')
  await expect(page.locator('[data-case-name="文生 · 仅必填"]')).toBeVisible()
  await expect(inputByLabel(page, '模型编码')).toHaveValue('doubao-seedance-2-0')
  await expect(page.getByTestId('videotest-sensitive-face')).toBeVisible()
  await expect(page.getByTestId('videotest-ref-image')).toBeVisible()
  expect(errors).toEqual([])
})

test('Kling mock：api.ainowork.ai 走 /kling，Flash 的 1080p 记已拒绝且不做 Seedance 错误体', async ({ page }) => {
  test.setTimeout(60_000)
  await installVideoMetaStub(page)
  const posts: { url: string; body: any; auth: string }[] = []
  const queries: string[] = []
  const blocked: string[] = []
  let externalId = ''

  await page.route('https://cdn.example/**', route => route.fulfill({
    status: 200, contentType: 'video/mp4', headers: CORS, body: 'fakevid',
  }))
  await page.route(url => /text-to-video|image-to-video|omni-video|\/tasks|\/api\/v3\/contents\/generations\/tasks|\/byteplus\//.test(String(url)), async route => {
    const u = route.request().url()
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS })
      return
    }
    if (u.includes('/api/v3/contents/generations/tasks') || u.includes('/byteplus/')) {
      blocked.push(u)
      await route.fulfill({ status: 599, body: 'seedance-should-not-run' })
      return
    }
    if (route.request().method() === 'GET') {
      queries.push(u)
      await fulfillCors(route, {
        status: 200,
        body: JSON.stringify({
          code: 0,
          request_id: 'req-kling',
          data: [{
            id: 'task_kling',
            status: 'succeeded',
            external_id: externalId,
            outputs: [{ type: 'video', url: 'https://cdn.example/out.mp4', watermark_url: 'https://cdn.example/wm.mp4', duration: '5.1' }],
            usage: { output_duration: '5' },
          }],
        }),
      })
      return
    }
    const body = route.request().postDataJSON()
    posts.push({ url: u, body, auth: route.request().headers().authorization || '' })
    if (/\/tasks$/.test(new URL(u).pathname)) {
      await fulfillCors(route, {
        status: 200,
        body: JSON.stringify({
          code: 0,
          request_id: 'req-list',
          data: { result: [], count: 0, next_cursor: '', has_more: false },
        }),
      })
      return
    }
    if (body?.options?.external_task_id) externalId = String(body.options.external_task_id)
    if (body?.settings?.resolution === '8k' || body?.settings?.duration === 31 || body?.settings?.duration === 2) {
      await fulfillCors(route, {
        status: 200,
        body: JSON.stringify({ code: 1201, message: 'invalid parameter', request_id: 'req-illegal' }),
      })
      return
    }
    if (String(u).includes('kling-4.0-flash') && body?.settings?.duration === 21) {
      await fulfillCors(route, {
        status: 200,
        body: JSON.stringify({ code: 1201, message: 'duration out of range', request_id: 'req-code' }),
      })
      return
    }
    if (String(u).includes('kling-4.0-flash') && (body?.settings?.resolution === '1080p' || body?.settings?.resolution === '4k')) {
      await fulfillCors(route, {
        status: 400,
        body: JSON.stringify({ code: 1201, message: 'resolution not supported', request_id: 'req-reject' }),
      })
      return
    }
    await fulfillCors(route, {
      status: 200,
      body: JSON.stringify({
        code: 0, message: 'SUCCEED', request_id: 'req-create',
        data: { id: 'task_kling', status: 'submitted', external_id: body?.options?.external_task_id || '' },
      }),
    })
  })

  await page.goto('/tools/videotest')
  await setupChannel(page, 'https://api.ainowork.ai')
  await selectOption(page, '接口类型', 'Kling 4.0')
  await inputByLabel(page, '首帧').fill('https://img.example/first.jpg')

  await runNamedCase(page, '文生 · 720p · 16:9 · 5s')
  const t2v = page.locator('[data-case-name="文生 · 720p · 16:9 · 5s"]')
  await expect(t2v.getByText(/✓ 通过/)).toBeVisible({ timeout: 25_000 })
  expect(posts[0].url).toBe('https://api.ainowork.ai/kling/text-to-video/kling-4.0')
  expect(posts[0].auth).toBe('Bearer sk-test-1234567890')
  expect(posts[0].body.prompt).toBe('海浪拍打礁石，慢动作，电影感')
  expect(posts[0].body.settings).toEqual({ duration: 5, resolution: '720p', aspect_ratio: '16:9' })
  expect(posts[0].body.options.callback_url).toBeUndefined()
  expect(posts[0].body.options.watermark_info).toEqual({ enabled: true })
  expect(posts[0].body.options.external_task_id).toMatch(/^videotest-/)
  expect(posts.some(item => item.url === 'https://api.ainowork.ai/kling/tasks' && item.body?.limit === 20)).toBeTruthy()
  expect(queries.some(u => u.startsWith('https://api.ainowork.ai/kling/tasks?external_task_ids='))).toBeTruthy()
  expect(queries.some(u => u === 'https://api.ainowork.ai/kling/tasks?task_ids=task_kling')).toBeTruthy()
  await expect(t2v.getByText('水印地址', { exact: true })).toBeVisible()
  await expect(t2v.getByText('external_id', { exact: true })).toBeVisible()
  await expect(t2v.getByText('任务列表', { exact: true })).toBeVisible()
  await expect(t2v.getByText('分辨率', { exact: true })).toBeVisible()
  await expect(t2v.getByText('官方域名')).toHaveCount(0)
  await expect(t2v.getByText('错误结构')).toHaveCount(0)
  await expect(t2v.getByText('req-create')).toBeVisible()
  expect(blocked).toEqual([])

  await runNamedCase(page, '首帧 · 720p · 5s')
  const first = page.locator('[data-case-name="首帧 · 720p · 5s"]')
  await expect(first.getByText(/✓ 通过/)).toBeVisible({ timeout: 25_000 })
  const i2v = posts.find(item => item.url.includes('/image-to-video/'))
  expect(i2v?.url).toBe('https://api.ainowork.ai/kling/image-to-video/kling-4.0')
  expect(i2v?.body).toEqual({
    contents: [
      { type: 'prompt', text: '海浪拍打礁石，慢动作，电影感' },
      { type: 'first_frame', url: 'https://img.example/first.jpg', id: 'image_1' },
    ],
    settings: { duration: 5, resolution: '720p' },
  })

  await inputByLabel(page, '模型编码').fill('kling-4.0-flash')
  await inputByLabel(page, '模型编码').blur()
  await runNamedCase(page, '文生 · 1080p · 16:9 · 5s')
  const hd = page.locator('[data-case-name="文生 · 1080p · 16:9 · 5s"]')
  await expect(hd.getByText('✓ 已拒绝')).toBeVisible({ timeout: 20_000 })
  await expect(hd.getByText('错误结构')).toHaveCount(0)
  expect(posts.some(item => item.url === 'https://api.ainowork.ai/kling/text-to-video/kling-4.0-flash' && item.body?.settings?.resolution === '1080p')).toBeTruthy()

  // Flash 的 4k 预期不支持：网关 400 → ✓ 已拒绝，不做错误体核查
  await runNamedCase(page, '文生 · 4k · 16:9 · 5s')
  const uhd = page.locator('[data-case-name="文生 · 4k · 16:9 · 5s"]')
  await expect(uhd.getByText('✓ 已拒绝')).toBeVisible({ timeout: 20_000 })
  await expect(uhd.getByText('错误结构')).toHaveCount(0)
  expect(posts.some(item => item.url === 'https://api.ainowork.ai/kling/text-to-video/kling-4.0-flash' && item.body?.settings?.resolution === '4k')).toBeTruthy()

  await runNamedCase(page, '文生 · 720p · 16:9 · 21s')
  const long = page.locator('[data-case-name="文生 · 720p · 16:9 · 21s"]')
  await expect(long.getByText('✓ 已拒绝')).toBeVisible({ timeout: 20_000 })
  await expect(long.getByText('code 1201')).toBeVisible()
  await expect(long.getByText('错误结构')).toHaveCount(0)

  await inputByLabel(page, '模型编码').fill('kling-4.0')
  await inputByLabel(page, '模型编码').blur()
  await runNamedCase(page, '拒绝 · 8k')
  await expect(page.locator('[data-case-name="拒绝 · 8k"]').getByText('✓ 已拒绝')).toBeVisible({ timeout: 20_000 })
  expect(posts.some(item => item.body?.settings?.resolution === '8k' && item.body?.settings?.duration === 5)).toBeTruthy()
  await runNamedCase(page, '拒绝 · 2s')
  await expect(page.locator('[data-case-name="拒绝 · 2s"]').getByText('✓ 已拒绝')).toBeVisible({ timeout: 20_000 })
  expect(posts.some(item => item.body?.settings?.duration === 2 && item.body?.settings?.resolution === '720p')).toBeTruthy()

  const hist = await readHistoryStore(page, 'videotest')
  expect(hist.length).toBeGreaterThan(0)
  expect(hist.every((row: { apiType?: string }) => row.apiType === 'kling')).toBeTruthy()
  expect(hist.some((row: { videoUrl?: string }) => row.videoUrl === 'https://cdn.example/out.mp4')).toBeTruthy()
  expect(blocked).toEqual([])
})
