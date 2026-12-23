import { test, expect } from '@playwright/test'
import { inputByLabel, selectOption } from './helpers'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': '*',
}

const HAPPYWAN_CASES = [
  '文生 · 480P · 16:9 · 5s',
  '文生 · 720P · 21:9 · 5s',
  '文生 · 1080P · 1:1 · 5s',
  '智能时长 · 480P · 4:3',
  '首帧 · 720P · 5s',
  '尾帧 · 720P · 5s',
  '首尾帧 · 720P · 5s',
  '多模态参考 · 480P · 5s',
  '参考图 + 音频 · 480P · 4s',
  '视频编辑 · 480P',
  '视频延长 · 720P',
  '输出 mov · 480P · 16:9 · 4s',
  '4K · HDR · 16:9 · 4s',
  '取消任务 · 480P · 2s',
  '拒绝 · 时长 1 秒',
  '拒绝 · 分辨率 8K',
  '拒绝 · 首帧混参考图',
  '拒绝 · 编辑比例 16:9',
  '拒绝 · HDR · 720P',
]

function installVideoMetaStub(page: import('@playwright/test').Page) {
  return page.addInitScript(() => {
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get() { return 854 } })
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get() { return 480 } })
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
  await page.getByPlaceholder('例如：主线-oinone').fill('HappyWan 渠道')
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

test('切到 HappyWan：官方正文、/qwen 前缀、标准版 4K 预期不支持、缺素材不发送', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.goto('/tools/videotest')
  await expect(page.getByText('本次测试配置')).toBeVisible()
  await setupChannel(page, 'https://hk.ainowork.ai')

  await selectOption(page, '接口类型', 'HappyWan')
  await expect(inputByLabel(page, '模型编码')).toHaveValue('happywan')
  await expect(page.getByTestId('videotest-ref-audio')).toBeVisible()
  await expect(page.getByTestId('videotest-sensitive-face')).toHaveCount(0)
  await expect(page.getByText('素材组', { exact: true })).toHaveCount(0)
  for (const name of HAPPYWAN_CASES) {
    await expect(page.locator(`[data-case-name="${name}"]`)).toBeVisible()
    await expect(page.locator(`[data-case-name="${name}"] input[type="checkbox"]`)).toBeChecked()
  }
  await expect(page.locator('[data-case-name="文生 · 仅必填"]')).toHaveCount(0)
  await expect(page.locator('[data-case-name="4K · HDR · 16:9 · 4s"]').getByText('预期不支持', { exact: true })).toBeVisible()
  await expect(page.locator('[data-case-name="拒绝 · HDR · 720P"]').getByText('预期拒绝', { exact: true })).toBeVisible()

  await page.getByText('文生 · 480P · 16:9 · 5s', { exact: true }).click()
  const row = page.locator('[data-case-name="文生 · 480P · 16:9 · 5s"]')
  await expect(row).toContainText('POST /qwen/api/v1/services/aigc/video-generation/video-synthesis')
  const preview = row.locator('textarea')
  await expect(preview).toContainText('"input"')
  await expect(preview).toContainText('"parameters"')
  await expect(preview).toContainText('"resolution": "480P"')
  await expect(preview).toContainText('"audio": false')
  await expect(preview).not.toContainText('prompt_extend')
  await expect(preview).not.toContainText('"seed"')
  await expect(preview).not.toContainText('byteplus')

  await page.getByText('多模态参考 · 480P · 5s', { exact: true }).click()
  const ref = page.locator('[data-case-name="多模态参考 · 480P · 5s"] textarea')
  await expect(ref).toContainText('"type": "reference_image"')
  await expect(ref).toContainText('"type": "reference_video"')
  await expect(ref).toContainText('"type": "reference_audio"')
  await expect(ref).toContainText('"reference_task_type": "reference"')
  await expect(ref).toContainText('Image 1')

  await page.getByText('4K · HDR · 16:9 · 4s', { exact: true }).click()
  await expect(page.locator('[data-case-name="4K · HDR · 16:9 · 4s"] textarea')).toContainText('"dynamic_range": "hdr"')
  await expect(page.locator('[data-case-name="4K · HDR · 16:9 · 4s"] textarea')).not.toContainText('output_format')

  await inputByLabel(page, '模型编码').fill('happywan-prime')
  await inputByLabel(page, '模型编码').blur()
  await expect(page.locator('[data-case-name="4K · HDR · 16:9 · 4s"]').getByText('预期不支持', { exact: true })).toHaveCount(0)
  await expect(page.locator('[data-case-name="4K · HDR · 16:9 · 4s"]')).toContainText('happywan-prime')

  await inputByLabel(page, '首帧').fill('')
  await page.getByText('首帧 · 720P · 5s', { exact: true }).click()
  await expect(page.locator('[data-case-name="首帧 · 720P · 5s"]')).toContainText('不发送')

  await page.getByRole('button', { name: '渠道管理', exact: true }).click()
  await expect(page.getByText(/\/qwen\/api\/v1\/services\/aigc\/video-generation\/video-synthesis/)).toBeVisible()
  await page.getByRole('button', { name: '批量测试', exact: true }).click()

  await selectOption(page, '接口类型', 'Seedance 火山原生')
  await expect(inputByLabel(page, '模型编码')).toHaveValue('doubao-seedance-2-0')
  await expect(page.locator('[data-case-name="文生 · 仅必填"]')).toBeVisible()
  await expect(page.locator('[data-case-name="文生 · 480P · 16:9 · 5s"]')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('HappyWan mock：ainowork 走 /qwen，时长 1 秒已拒绝，8K 出片算未被拒绝', async ({ page }) => {
  test.setTimeout(60_000)
  await installVideoMetaStub(page)
  const posts: { url: string; body: any; asyncHeader: string; auth: string }[] = []
  const queries: string[] = []

  await page.route('https://dashscope-a717.oss-accelerate.aliyuncs.com/**', route => route.fulfill({
    status: 200, contentType: 'video/mp4', headers: CORS, body: 'fakevid',
  }))
  await page.route(url => /video-synthesis|\/api\/v1\/tasks\//.test(String(url)), async route => {
    const u = route.request().url()
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS })
      return
    }
    if (route.request().method() === 'GET') {
      queries.push(u)
      await fulfillCors(route, {
        status: 200,
        body: JSON.stringify({
          request_id: 'req-query',
          model: 'happywan',
          output: {
            task_id: 'ebf47e56-5861-4e20-a9e7-6045dbc60736',
            task_status: 'SUCCEEDED',
            video_url: 'https://dashscope-a717.oss-accelerate.aliyuncs.com/1d/a8/out.mp4?Expires=1&Signature=abc',
            output_format: 'mp4',
          },
          usage: {
            video_count: 1,
            duration: 5,
            input_video_duration: 0,
            output_video_duration: 5,
            fps: 24,
            SR: 480,
            dynamic_range: 'sdr',
            ratio: '16:9',
          },
        }),
      })
      return
    }
    const body = route.request().postDataJSON()
    posts.push({
      url: u,
      body,
      asyncHeader: route.request().headers()['x-dashscope-async'] || '',
      auth: route.request().headers().authorization || '',
    })
    if (body?.parameters?.duration === 1) {
      await fulfillCors(route, {
        status: 400,
        body: JSON.stringify({
          code: 'InvalidParameter',
          message: 'duration must be -1 or between 2 and 45',
          request_id: 'req-duration',
        }),
      })
      return
    }
    await fulfillCors(route, {
      status: 200,
      body: JSON.stringify({
        request_id: 'req-create',
        output: { task_id: 'ebf47e56-5861-4e20-a9e7-6045dbc60736', task_status: 'PENDING' },
      }),
    })
  })

  await page.goto('/tools/videotest')
  await setupChannel(page, 'https://api.ainowork.ai')
  await selectOption(page, '接口类型', 'HappyWan')

  await runNamedCase(page, '文生 · 480P · 16:9 · 5s')
  await expect(page.locator('[data-case-name="文生 · 480P · 16:9 · 5s"]')).toContainText('✓ 通过', { timeout: 20_000 })
  await runNamedCase(page, '拒绝 · 时长 1 秒')
  await expect(page.locator('[data-case-name="拒绝 · 时长 1 秒"]')).toContainText('已拒绝', { timeout: 15_000 })
  await runNamedCase(page, '拒绝 · 分辨率 8K')
  await expect(page.locator('[data-case-name="拒绝 · 分辨率 8K"]')).toContainText('未被拒绝', { timeout: 20_000 })

  expect(posts.length).toBe(3)
  for (const post of posts) {
    expect(post.url).toContain('/qwen/api/v1/services/aigc/video-generation/video-synthesis')
    expect(post.url).not.toContain('byteplus')
    expect(post.asyncHeader).toBe('enable')
    expect(post.auth).toContain('Bearer ')
    expect(post.body.input).toBeTruthy()
    expect(post.body.parameters).toBeTruthy()
    expect(post.body.seed).toBeUndefined()
    expect(post.body.parameters.prompt_extend).toBeUndefined()
  }
  expect(posts[0].body.parameters.resolution).toBe('480P')
  expect(posts[0].body.parameters.audio).toBe(false)
  expect(posts[1].body.parameters.duration).toBe(1)
  expect(posts[2].body.parameters.resolution).toBe('8K')
  expect(queries.some(u => u.includes('/qwen/api/v1/tasks/ebf47e56-5861-4e20-a9e7-6045dbc60736'))).toBeTruthy()
  expect(queries.length).toBe(2)
})

test('取消任务：受理或已不在 PENDING 都通过，404 未通过，503 请求异常', async ({ page }) => {
  test.setTimeout(60_000)
  const taskId = 'ebf47e56-5861-4e20-a9e7-6045dbc60736'
  const name = '取消任务 · 480P · 2s'
  const calls: { method: string; path: string; body: string | null; auth: string }[] = []
  let cancel = { status: 200, body: '{"request_id":"req-cancel"}' }

  await page.route(url => /video-synthesis|\/api\/v1\/tasks\//.test(String(url)), async route => {
    const req = route.request()
    if (req.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: CORS }); return }
    const path = new URL(req.url()).pathname
    calls.push({ method: req.method(), path, body: req.postData(), auth: req.headers().authorization || '' })
    if (path.endsWith('/cancel')) { await fulfillCors(route, cancel); return }
    await fulfillCors(route, {
      status: 200,
      body: JSON.stringify({ request_id: 'req', output: { task_id: taskId, task_status: req.method() === 'GET' ? 'CANCELED' : 'PENDING' } }),
    })
  })

  await page.goto('/tools/videotest')
  await setupChannel(page, 'https://api.ainowork.ai')
  await selectOption(page, '接口类型', 'HappyWan')
  const row = page.locator(`[data-case-name="${name}"]`)

  await runNamedCase(page, name)
  await expect(row).toContainText('✓ 通过', { timeout: 15_000 })
  await expect(row).toContainText('/qwen/api/v1/tasks/{task_id}/cancel')
  // 创建后紧跟取消，之前没有查询
  expect(calls.map(c => c.method)).toEqual(['POST', 'POST', 'GET'])
  expect(calls[1].path).toBe(`/qwen/api/v1/tasks/${taskId}/cancel`)
  expect(calls[1].body).toBeNull()
  expect(calls[1].auth).toContain('Bearer ')

  calls.length = 0
  cancel = {
    status: 400,
    body: JSON.stringify({ request_id: 'r', code: 'UnsupportedOperation', message: 'Failed to cancel the task, please confirm if the task is in PENDING status.' }),
  }
  await runNamedCase(page, name)
  await expect(row).toContainText('任务已不在 PENDING ·', { timeout: 15_000 })
  await expect(row).toContainText('✓ 通过')
  expect(calls.length).toBe(2)

  cancel = { status: 404, body: '{"error":{"message":"Invalid URL"}}' }
  await runNamedCase(page, name)
  await expect(row).toContainText('没有取消接口', { timeout: 15_000 })
  await expect(row).not.toContainText('✓ 通过')

  cancel = { status: 503, body: '{"message":"busy"}' }
  await runNamedCase(page, name)
  await expect(row).toContainText('HTTP 503 无法判断', { timeout: 15_000 })
  await expect(row).not.toContainText('✓ 通过')
  await expect(row.getByRole('button', { name: '↻ 重试查询' })).toHaveCount(0)
})
