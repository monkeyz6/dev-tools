import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import { goto, inputByLabel, fieldOf, readHistoryStore, readKv, channelCard, selectOption, selectByLabel } from './helpers'

test.beforeEach(async ({ page }) => {
  // 仅在标签页首次加载时清空 localStorage；reload 不再清，便于测试历史报告持久化
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__storage_cleared__')) {
      sessionStorage.setItem('__storage_cleared__', '1')
      localStorage.clear()
    }
  })
})

// 默认 API 类型是 Anthropic Messages API，默认模型是 claude-3-5-sonnet-20241022，
// 默认请求体含 "model": "{{model}}" 占位符（见 App.tsx 的 DEFAULT_LLM_BODY）。
// 跑完一批请求后，右侧面板会自动从「实时」切到「报告」，所以断言一律针对报告面板的
// 稳定内容（而非转瞬即逝的实时日志），避免 mock 响应过快导致实时面板还没被断言到就已切走。
const ANTHROPIC_OK_BODY = (model: string, inputTokens: number, outputTokens: number, text = '这是一段测试回复。') => JSON.stringify({
  model, usage: { input_tokens: inputTokens, output_tokens: outputTokens },
  content: [{ type: 'text', text }],
})

// 渠道管理已取代左侧栏直填 baseUrl/apiKey（见「渠道管理」Tab）：新增一个渠道并保存，
// 首个渠道会自动设为当前使用。点「开始批量请求」时会自动把右侧面板切回「实时」，
// 所以这里不需要手动切回去。
async function addChannel(page: import('@playwright/test').Page, opts: { apiKey: string; baseUrl?: string; name?: string }) {
  await page.getByRole('button', { name: /渠道管理/ }).click()
  await inputByLabel(page, '渠道名称').fill(opts.name ?? '测试渠道')
  await inputByLabel(page, 'Base URL').fill(opts.baseUrl ?? 'https://api.anthropic.com')
  await inputByLabel(page, 'apiKey').fill(opts.apiKey)
  await page.getByRole('button', { name: '保存渠道' }).click()
}

test.describe('LLM 批量测试', () => {
  test('mock 200：报告统计成功数、一致性校验与输出 Token 均值', async ({ page }) => {
    await page.route('**/v1/messages', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY('claude-3-5-sonnet-20241022', 10, 5) }))

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('3')
    const run = page.getByRole('button', { name: /开始批量请求/ })
    await expect(run).toBeEnabled()
    await run.click()

    const main = page.locator('main')
    await expect(main).toContainText('总请求 3')
    await expect(main).toContainText('成功 3')
    await expect(main).toContainText('恒定，均为 10') // 输入 Token 一致性校验
    await expect(main).toContainText('均值 5.0') // 输出 Token 波动图的统计行
    await expect(main).not.toContainText('≠') // 返回模型与请求模型一致，无验真告警
    await expect(page.getByRole('cell', { name: '#1' })).toBeVisible()
    await expect(page.getByRole('cell', { name: '#3' })).toBeVisible()
  })

  test('mock 500：报告展示失败计数与 HTTP 状态码', async ({ page }) => {
    await page.route('**/v1/messages', route =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'boom' } }) }))

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('2')
    await page.getByRole('button', { name: /开始批量请求/ }).click()

    const main = page.locator('main')
    await expect(main).toContainText('失败 2')
    await expect(main).toContainText('HTTP 500')
    await expect(main).toContainText('boom')
    await expect(main).toContainText('无可用的成功请求输入 Token 数据')
  })

  test('多模型批量：全局并发下报告按模型分别汇总', async ({ page }) => {
    await page.route('**/v1/messages', async route => {
      const body = route.request().postDataJSON() as { model: string }
      await route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY(body.model, 20, 8) })
    })

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '模型列表').locator('textarea').fill('claude-3-5-sonnet-20241022\nclaude-3-haiku-20240307')
    await fieldOf(page, '每模型次数 N').locator('input').fill('2')
    await fieldOf(page, '全局并发数 C').locator('input').fill('2')
    await page.getByRole('button', { name: /开始批量请求/ }).click()

    const main = page.locator('main')
    await expect(main).toContainText('总请求 4')
    await expect(main).toContainText('成功 4')
    await expect(main).toContainText('claude-3-5-sonnet-20241022')
    await expect(main).toContainText('claude-3-haiku-20240307')
  })

  test('{{model}} 占位符按请求任务正确替换为对应模型名', async ({ page }) => {
    const seenModels: string[] = []
    await page.route('**/v1/messages', async route => {
      const body = route.request().postDataJSON() as { model: string }
      seenModels.push(body.model)
      await route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY(body.model, 5, 3) })
    })

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '模型列表').locator('textarea').fill('model-a\nmodel-b')
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await fieldOf(page, '全局并发数 C').locator('input').fill('2')
    await page.getByRole('button', { name: /开始批量请求/ }).click()

    await expect(page.locator('main')).toContainText('总请求 2')
    expect(seenModels.sort()).toEqual(['model-a', 'model-b'])
  })

  test('输入 Token 不一致时，报告的一致性校验区标红提示', async ({ page }) => {
    let call = 0
    await page.route('**/v1/messages', async route => {
      call++
      const body = route.request().postDataJSON() as { model: string }
      await route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY(body.model, call === 1 ? 100 : 120, 5) })
    })

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('2')
    await fieldOf(page, '全局并发数 C').locator('input').fill('1') // 串行保证 call 顺序稳定
    await page.getByRole('button', { name: /开始批量请求/ }).click()

    const main = page.locator('main')
    await expect(main).toContainText('输入 Token 一致性校验')
    await expect(main).toContainText('不一致')
    // 输入 Token 不一致时才展示对应分布图（一致就没必要画图）
    await expect(main).toContainText('输入 Token 分布（不一致）')
  })

  test('模型名过长时单行省略号截断，且可通过 title 悬浮查看完整内容', async ({ page }) => {
    const longModel = 'deepseek-v4-flash-super-long-model-name-for-truncation-test'
    await page.route('**/v1/messages', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY(longModel, 12, 6) }))

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '模型列表').locator('textarea').fill(longModel)
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()

    await expect(page.locator('main')).toContainText('总请求 1')
    // 单行截断的模型名单元格用 title 属性承载完整文本
    const truncated = page.locator(`[title="${longModel}"]`).first()
    await expect(truncated).toBeVisible()
    await expect(truncated).toHaveCSS('white-space', 'nowrap')
    await expect(truncated).toHaveCSS('text-overflow', 'ellipsis')
  })

  test('返回模型与请求模型不一致时，报告明细标记 ≠（验真）', async ({ page }) => {
    await page.route('**/v1/messages', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY('some-other-model', 10, 5) }))

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()

    const main = page.locator('main')
    await expect(main).toContainText('总请求 1')
    await expect(main).toContainText('some-other-model')
    await expect(main).toContainText('≠')
  })

  test('实时进度：请求进行中可见「停止」按钮与总进度', async ({ page }) => {
    await page.route('**/v1/messages', async route => {
      await new Promise(r => setTimeout(r, 400))
      await route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY('claude-3-5-sonnet-20241022', 10, 5) })
    })

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('2')
    await fieldOf(page, '全局并发数 C').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()

    // 请求仍在进行中（串行 + 每请求 400ms 延迟）：可见「停止」按钮与总进度
    await expect(page.getByRole('button', { name: /停止/ })).toBeVisible()
    await expect(page.locator('main')).toContainText('总进度')

    // 跑完后自动切到报告面板
    await expect(page.locator('main')).toContainText('总请求 2', { timeout: 10000 })
  })

  test('历史报告：跑完自动入库，reload 后仍在', async ({ page }) => {
    await page.route('**/v1/messages', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY('claude-3-5-sonnet-20241022', 7, 3) }))

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('总请求')

    const stored = await readHistoryStore(page, 'llmbatch')
    expect(stored).toHaveLength(1)

    await page.reload()
    await page.getByRole('link', { name: /LLM 批量测试/ }).first().click()
    await page.getByRole('button', { name: /历史/ }).click()
    await expect(page.locator('main')).toContainText('已存 1 / 20 条历史报告')
  })

  test('报告支持导出 CSV', async ({ page }) => {
    await page.route('**/v1/messages', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY('claude-3-5-sonnet-20241022', 9, 4) }))

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('总请求')

    await page.getByRole('button', { name: /^导出/ }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '导出 CSV' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(/^report_\d{8}_\d{6}\.csv$/)
  })

  // 回归用例：html2canvas 1.x 无法解析 color-mix()/color() 等现代 CSS 颜色函数（Tailwind v4
  // 主题大量使用），导出图片/HTML/PDF 曾经全部静默失败且完全没有测试覆盖到；已换成兼容新
  // CSS 颜色函数的 html2canvas-pro，这里锁定三种格式都能正常触发下载、不再弹失败提示。
  test('报告支持导出图片 / HTML / PDF（html2canvas-pro）', async ({ page }) => {
    const dialogs: string[] = []
    page.on('dialog', async d => { dialogs.push(d.message()); await d.dismiss() })

    await page.route('**/v1/messages', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY('claude-3-5-sonnet-20241022', 9, 4) }))

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('总请求')

    for (const [label, ext] of [['导出图片', 'png'], ['导出 HTML', 'html'], ['导出 PDF', 'pdf']] as const) {
      await page.getByRole('button', { name: /^导出/ }).click()
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: label }).click(),
      ])
      expect(download.suggestedFilename().endsWith('.' + ext)).toBe(true)
    }
    expect(dialogs).toEqual([]) // 三种格式都没有触发失败提示的 alert
  })

  // 回归：导出 HTML 会内嵌应用样式，其中 body{overflow:hidden;height:100%} 若不被覆盖，
  // 多模型长报告离线打开后整页锁死、滚不到汇总/明细。覆盖样式必须排在 appCss 之后。
  test('导出 HTML：多模型离线打开可滚动', async ({ page }) => {
    await page.route('**/v1/messages', async route => {
      const body = route.request().postDataJSON() as { model: string }
      await route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY(body.model, 20, 8) })
    })

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '模型列表').locator('textarea').fill('claude-3-5-sonnet-20241022\nclaude-3-haiku-20240307')
    await fieldOf(page, '每模型次数 N').locator('input').fill('2')
    await fieldOf(page, '全局并发数 C').locator('input').fill('2')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('总请求 4')
    await expect(page.getByRole('status', { name: '正在载入图表' })).toHaveCount(0)

    await page.getByRole('button', { name: /^导出/ }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '导出 HTML' }).click(),
    ])
    const html = readFileSync(await download.path(), 'utf-8')
    expect(html).toContain('LLM 批量测试报告')
    expect(html).toContain('claude-3-5-sonnet-20241022')
    expect(html).toContain('claude-3-haiku-20240307')
    expect(html).toMatch(/html,body\{[^}]*overflow:auto/)

    await page.setContent(html)
    const before = await page.evaluate(() => ({
      bodyOverflow: getComputedStyle(document.body).overflow,
      docScrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
    }))
    expect(before.bodyOverflow).toBe('auto')
    expect(before.docScrollH).toBeGreaterThan(before.innerH)
    // setContent 后 Playwright 的 mouse.wheel 不会带动离线页，用 scrollBy 验证覆盖样式确实解开了
    // 应用里 body{overflow:hidden} 的锁死（hidden 时这里会停在 0）。
    await page.evaluate(() => window.scrollTo(0, 0))
    expect(await page.evaluate(() => {
      window.scrollBy(0, 400)
      return window.scrollY
    })).toBeGreaterThan(0)
  })

  // 回归：exportReportAsHtml 签名加了 report 之后菜单漏传，导出百分百 alert；
  // 离线页靠 data-llm-view + 内嵌 __LLM_EXPORT__ 弹层，克隆后 React onClick 已经没了。
  test('导出 HTML：无失败弹窗，离线打开可查看响应', async ({ page }) => {
    const dialogs: string[] = []
    page.on('dialog', async d => { dialogs.push(d.message()); await d.dismiss() })

    await page.route('**/v1/messages', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY('claude-3-5-sonnet-20241022', 9, 4) }))

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('总请求 1')
    await expect(page.getByRole('status', { name: '正在载入图表' })).toHaveCount(0)

    await page.getByRole('button', { name: /^导出/ }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '导出 HTML' }).click(),
    ])
    expect(dialogs).toEqual([])
    const html = readFileSync(await download.path(), 'utf-8')
    expect(html).toContain('window.__LLM_EXPORT__')
    expect(html).toContain('data-llm-view="response"')
    expect(html).toContain('data-llm-view="request"')

    await page.setContent(html)
    await page.getByRole('button', { name: '响应' }).first().click()
    const overlay = page.locator('#llm-html-overlay')
    await expect(overlay).toBeVisible()
    await expect(overlay).toContainText('响应正文')
    await expect(overlay).toContainText('这是一段测试回复')
  })

  test('对比所选：导出 HTML，离线打开可按侧查看响应', async ({ page }) => {
    test.setTimeout(60_000)
    const dialogs: string[] = []
    page.on('dialog', async d => { dialogs.push(d.message()); await d.dismiss() })

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')

    await page.route('**/v1/messages', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY('claude-3-5-sonnet-20241022', 9, 4, '回复-甲') }))
    await inputByLabel(page, '测试标题（可选）').fill('对照甲')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('总请求 1')
    await expect(page.getByRole('status', { name: '正在载入图表' })).toHaveCount(0)

    await page.unroute('**/v1/messages')
    await page.route('**/v1/messages', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY('claude-3-5-sonnet-20241022', 9, 8, '回复-乙') }))
    await inputByLabel(page, '测试标题（可选）').fill('对照乙')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('总请求 1')
    await expect(page.getByRole('status', { name: '正在载入图表' })).toHaveCount(0)

    await page.getByRole('button', { name: /历史 \(2\)/ }).click()
    await expect(page.locator('main')).toContainText('已存 2 / 20 条历史报告')
    await page.getByRole('checkbox').nth(0).check()
    await page.getByRole('checkbox').nth(1).check()
    await page.getByRole('button', { name: '对比所选 →' }).click()

    await expect(page.locator('main')).toContainText('历史报告对比')
    await expect(page.locator('main')).toContainText('成功率')
    await expect(page.getByRole('button', { name: '导出 HTML' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^导出 ▾$/ })).toHaveCount(0)
    await expect(page.getByRole('status', { name: '正在载入图表' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '导出 HTML' })).toBeEnabled()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '导出 HTML' }).click(),
    ])
    expect(dialogs).toEqual([])
    expect(download.suggestedFilename()).toMatch(/^对比_对照乙_vs_对照甲_\d{8}_\d{6}\.html$/)

    const html = readFileSync(await download.path(), 'utf-8')
    expect(html).toContain('历史报告对比')
    expect(html).toContain('LLM 批量测试对照')
    expect(html).toContain('对照乙')
    expect(html).toContain('对照甲')
    expect(html).toContain('data-llm-export-side="a"')
    expect(html).toContain('data-llm-export-side="b"')
    expect(html).toMatch(/\[data-llm-export-side\]\{[^}]*overflow-x:auto/)
    expect(html).toMatch(/html,body\{[^}]*overflow:auto/)
    expect(html).not.toContain('导出 ▾')
    expect(html).not.toContain('返回历史列表')

    await page.setContent(html)
    const overlay = page.locator('#llm-html-overlay')
    const sideA = page.locator('[data-llm-export-side="a"]')
    const sideB = page.locator('[data-llm-export-side="b"]')
    const clickSideBtn = async (side: typeof sideA, name: string) => {
      const btn = side.getByRole('button', { name }).first()
      await btn.scrollIntoViewIfNeeded()
      await btn.click()
    }

    await clickSideBtn(sideA, '响应')
    await expect(overlay).toBeVisible()
    await expect(overlay).toContainText('回复-乙')
    await expect(overlay).not.toContainText('回复-甲')
    await overlay.locator('#llm-html-close').click()
    await expect(overlay).toBeHidden()

    await clickSideBtn(sideB, '响应')
    await expect(overlay).toBeVisible()
    await expect(overlay).toContainText('回复-甲')
    await expect(overlay).not.toContainText('回复-乙')
    await overlay.locator('#llm-html-close').click()

    await clickSideBtn(sideA, '请求体 / cURL')
    await expect(overlay).toBeVisible()
    await expect(overlay).toContainText('请求体 JSON')
    await expect(overlay).toContainText('YOUR_API_KEY')
  })

  test('超长提示词标题：下拉保持一行，不把预览按钮挤走', async ({ page }) => {
    const longTitle = '超长提示词标题用于回归截断'.repeat(8)
    await goto(page, /LLM 批量测试/)
    await page.getByRole('button', { name: /^提示词/ }).click()
    await page.locator('label').filter({ hasText: /^标题$/ }).locator('..').locator('input').fill(longTitle)

    const field = fieldOf(page, '提示词（请求体来源）')
    const trigger = field.getByRole('button').first()
    const preview = field.locator('button[title="查看完整请求体"]')
    await expect(preview).toBeVisible()

    const tBox = await trigger.boundingBox()
    const pBox = await preview.boundingBox()
    const fBox = await field.boundingBox()
    expect(tBox && pBox && fBox).toBeTruthy()
    expect(tBox!.width).toBeLessThan(fBox!.width)
    expect(Math.abs(tBox!.y - pBox!.y)).toBeLessThan(12)

    const overflow = await trigger.evaluate(el => {
      const label = el.querySelector('span')
      return { scroll: label?.scrollWidth ?? 0, client: label?.clientWidth ?? 0 }
    })
    expect(overflow.scroll).toBeGreaterThan(overflow.client)
  })

  test('渠道 API Key 加密后持久化：reload 后仍在，落盘不含明文', async ({ page }) => {
    await goto(page, /LLM 批量测试/)
    await addChannel(page, { name: '测试渠道', apiKey: 'sk-test-secret-abc123' })
    await expect(page.locator('div.pr-16', { hasText: '测试渠道' })).toBeVisible()
    await expect(page.getByText('✓ 当前使用')).toBeVisible()

    await expect.poll(() => readKv(page, 'llmbatch-channels')).toBeTruthy()
    const stored = await readKv(page, 'llmbatch-channels')
    expect(stored).not.toContain('sk-test-secret-abc123') // 落盘的是密文，不是明文

    await page.reload()
    await page.getByRole('link', { name: /LLM 批量测试/ }).first().click()
    await page.getByRole('button', { name: /渠道管理/ }).click()
    // reload 后渠道列表与「当前使用」状态仍从 IndexedDB kv 正确恢复
    await expect(page.locator('div.pr-16', { hasText: '测试渠道' })).toBeVisible()
    await expect(page.getByText('✓ 当前使用')).toBeVisible()
    await expect(page.getByRole('button', { name: /开始批量请求/ })).toBeEnabled()
  })

  test('删除渠道后本地加密存储一并清除', async ({ page }) => {
    await goto(page, /LLM 批量测试/)
    await addChannel(page, { name: '待删除渠道', apiKey: 'sk-test-to-clear' })
    await expect.poll(() => readKv(page, 'llmbatch-channels')).toContain('待删除渠道')

    page.once('dialog', d => d.accept())
    await page.getByRole('button', { name: '删除', exact: true }).click()

    await expect(page.getByText('还没有渠道，请在下方添加。')).toBeVisible()
    await expect.poll(async () => (await readKv(page, 'llmbatch-channels')) ?? '').not.toContain('待删除渠道')
    await expect(page.getByRole('button', { name: /开始批量请求/ })).toBeDisabled()
  })

  test('渠道管理：复制渠道不切换当前使用', async ({ page }) => {
    await goto(page, /LLM 批量测试/)
    await addChannel(page, { name: '测试渠道', apiKey: 'sk-test-copy' })
    await channelCard(page, '测试渠道').getByRole('button', { name: '复制' }).click()
    await expect(channelCard(page, '测试渠道_copy')).toBeVisible()
    await expect(channelCard(page, '测试渠道').getByText('✓ 当前使用')).toBeVisible()
    await expect(channelCard(page, '测试渠道_copy').getByText('✓ 当前使用')).toHaveCount(0)
    await expect.poll(async () => {
      const raw = await readKv(page, 'llmbatch-channels')
      return raw ? JSON.parse(raw).map((c: { name: string }) => c.name) : []
    }).toEqual(['测试渠道', '测试渠道_copy'])
  })

  test('报告支持查看请求体与复制 cURL', async ({ page }) => {
    await page.route('**/v1/messages', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: ANTHROPIC_OK_BODY('claude-3-5-sonnet-20241022', 8, 4) }))

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test-curl' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('总请求 1')

    await page.getByRole('button', { name: '请求体 / cURL' }).click()
    const main = page.locator('main')
    await expect(main).toContainText('"model": "claude-3-5-sonnet-20241022"')
    await expect(main).toContainText('curl -X POST')
    await expect(main).toContainText('https://api.anthropic.com/v1/messages')
    await expect(main).toContainText('x-api-key: sk-test-curl')
    await expect(main).toContainText('cURL 命令含明文 API Key')

    await page.getByRole('button', { name: '✕' }).click()
    await expect(page.getByText('cURL 命令含明文 API Key')).not.toBeVisible()
  })

  // 通过 localStorage 直接种一条 OpenAI Chat 协议的流式提示词，绕开提示词编辑弹窗操作，
  // 专注验证 doLlmRequest 里 stream_options 注入与 SSE usage 提取的行为。
  // baseUrl 已归入渠道，不再通过 llmbatch-config 预置，而是各用例里用 addChannel 显式创建，
  // 避免与「旧配置自动迁移为默认渠道」的逻辑产生冲突。
  function seedOpenaiChatStreamPrompt(page: import('@playwright/test').Page, bodyObj: Record<string, unknown>) {
    return page.addInitScript(([cfg, prompt]) => {
      localStorage.setItem('llmbatch-config', cfg as string)
      localStorage.setItem('llmbatch-prompts', prompt as string)
    }, [
      JSON.stringify({ apiType: 'openai_chat' }),
      JSON.stringify([{ id: 'p1', title: 'stream-test', body: JSON.stringify(bodyObj), createdAt: 1, updatedAt: 1 }]),
    ])
  }

  test('流式（OpenAI Chat）：请求体未带 stream_options 时自动注入 include_usage 并正确识别 token', async ({ page }) => {
    await seedOpenaiChatStreamPrompt(page, { model: '{{model}}', stream: true, messages: [{ role: 'user', content: 'hi' }] })

    const sse = [
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', model: 'gpt-4o-mini', choices: [{ delta: { content: 'Hi' } }] })}`,
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', choices: [{ delta: { content: ' there' } }] })}`,
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', choices: [], usage: { prompt_tokens: 15, completion_tokens: 7, total_tokens: 22 } })}`,
      'data: [DONE]',
    ].join('\n\n') + '\n\n'

    let seenBody: any = null
    await page.route('**/v1/chat/completions', async route => {
      seenBody = route.request().postDataJSON()
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse })
    })

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test', baseUrl: 'https://api.example.com' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('总请求 1')

    expect(seenBody.stream_options).toEqual({ include_usage: true })

    const stored = await readHistoryStore(page, 'llmbatch')
    const result = stored[0].results[0]
    expect(result.status).toBe('ok')
    expect(result.inputTokens).toBe(15)
    expect(result.outputTokens).toBe(7)
    expect(result.tokenNote ?? null).toBeNull()
  })

  test('流式（OpenAI Chat）：请求体已自带 stream_options 时仍会合并注入 include_usage（回归用例）', async ({ page }) => {
    // 请求体自带 stream_options.include_usage: false —— 修复前的旧逻辑遇到这种情况会整体跳过注入，
    // 导致网关不下发 usage、token 无法识别。
    await seedOpenaiChatStreamPrompt(page, {
      model: '{{model}}', stream: true, stream_options: { include_usage: false },
      messages: [{ role: 'user', content: 'hi' }],
    })

    const sse = [
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', model: 'gpt-4o-mini', choices: [{ delta: { content: 'Hi' } }] })}`,
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', choices: [], usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } })}`,
      'data: [DONE]',
    ].join('\n\n') + '\n\n'

    let seenBody: any = null
    await page.route('**/v1/chat/completions', async route => {
      seenBody = route.request().postDataJSON()
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse })
    })

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test', baseUrl: 'https://api.example.com' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('总请求 1')

    // include_usage 被强制合并为 true，且未破坏 stream_options 里其它已存在的子字段结构
    expect(seenBody.stream_options.include_usage).toBe(true)

    const stored = await readHistoryStore(page, 'llmbatch')
    const result = stored[0].results[0]
    expect(result.inputTokens).toBe(12)
    expect(result.outputTokens).toBe(4)
  })

  test('流式（OpenAI Chat）：网关未返回 usage 时明细表格给出非阻断提示而非静默空白', async ({ page }) => {
    await seedOpenaiChatStreamPrompt(page, { model: '{{model}}', stream: true, messages: [{ role: 'user', content: 'hi' }] })

    // 只有内容增量，没有任何带 usage 字段的 chunk
    const sse = [
      `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', model: 'gpt-4o-mini', choices: [{ delta: { content: 'Hi there' } }] })}`,
      'data: [DONE]',
    ].join('\n\n') + '\n\n'

    await page.route('**/v1/chat/completions', route =>
      route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse }))

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-test', baseUrl: 'https://api.example.com' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('总请求 1')

    const main = page.locator('main')
    await expect(main).toContainText('成功 1') // 请求本身仍算成功，不因缺 usage 而判失败
    await expect(main).toContainText('⚠ 流式响应未包含 usage 数据')

    const stored = await readHistoryStore(page, 'llmbatch')
    const result = stored[0].results[0]
    expect(result.status).toBe('ok')
    expect(result.inputTokens).toBeNull()
    expect(result.outputTokens).toBeNull()
    expect(result.tokenNote).toContain('流式响应未包含 usage 数据')
  })

  test('Gemini generateContent：转换示例提示词、x-goog-api-key，思考 token 不计入输出', async ({ page }) => {
    let seen: { url: string; headers: Record<string, string>; body: any } | null = null
    await page.route(/\/v1beta\/models\/.*:generateContent/, async route => {
      seen = { url: route.request().url(), headers: route.request().headers(), body: route.request().postDataJSON() }
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({
          modelVersion: 'models/gemini-2.5-flash',
          candidates: [{ content: { parts: [{ text: 'Hi' }] } }],
          usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 6, thoughtsTokenCount: 4 },
        }),
      })
    })

    await goto(page, /LLM 批量测试/)
    await selectOption(page, 'API 类型', 'Gemini generateContent')
    await expect(page.getByText('以 /v1 结尾会拼成 /v1/v1beta/')).toBeVisible()
    await addChannel(page, { apiKey: 'sk-gemini', baseUrl: 'https://generativelanguage.googleapis.com', name: 'Gemini 渠道' })
    await fieldOf(page, '模型列表（每行一个，或逗号分隔）').locator('textarea').fill('gemini-2.5-flash')
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')

    await page.getByTitle('查看完整请求体').click()
    const preview = page.locator('.floating-material').filter({ hasText: '请求体预览' })
    await expect(preview).toContainText('Say hello.')
    await expect(preview).toContainText('maxOutputTokens')
    await expect(preview).toContainText('/v1beta/models/gemini-2.5-flash:generateContent')
    await expect(preview).not.toContainText('"model"')
    await page.getByRole('button', { name: '✕' }).click()

    await page.getByRole('button', { name: /开始批量请求/ }).click()
    const main = page.locator('main')
    await expect(main).toContainText('成功 1')
    await expect(main).toContainText('均为 11')
    await expect(main).toContainText('均值 6.0')
    await expect(main).toContainText('另有思考 token 4，未计入输出')
    await expect(main).not.toContainText('≠')

    expect(seen).toBeTruthy()
    expect(seen!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent')
    expect(seen!.headers['x-goog-api-key']).toBe('sk-gemini')
    expect(seen!.headers['authorization']).toBeUndefined()
    expect(seen!.body.model).toBeUndefined()
    expect(seen!.body.stream).toBeUndefined()
    expect(seen!.body.contents[0].parts[0].text).toBe('Say hello.')
    expect(seen!.body.generationConfig.maxOutputTokens).toBe(100)

    await page.getByRole('button', { name: '请求体 / cURL' }).click()
    const curl = page.locator('.floating-material').filter({ hasText: 'cURL 命令' })
    await expect(curl).toContainText('x-goog-api-key: sk-gemini')
    await expect(curl).toContainText('/v1beta/models/gemini-2.5-flash:generateContent')
    await expect(curl).not.toContainText('"model"')
  })

  test('Gemini 流式：stream 只改 URL，正文不带 stream，SSE 用量以后一帧为准', async ({ page }) => {
    await page.addInitScript(([cfg, prompt]) => {
      localStorage.setItem('llmbatch-config', cfg as string)
      localStorage.setItem('llmbatch-prompts', prompt as string)
    }, [
      JSON.stringify({ apiType: 'gemini', models: 'gemini-2.5-flash' }),
      JSON.stringify([{
        id: 'p-gem', title: 'gem-stream', createdAt: 1, updatedAt: 1,
        body: JSON.stringify({ stream: true, contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }),
      }]),
    ])

    const sse = [
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'secret', thought: true }, { text: 'He' }] } }] })}`,
      `data: ${JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'llo' }] } }],
        modelVersion: 'gemini-2.5-flash',
        usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, thoughtsTokenCount: 3 },
      })}`,
    ].join('\n\n') + '\n\n'

    let seen: { url: string; body: any } | null = null
    await page.route(/\/v1beta\/models\/.*:streamGenerateContent/, async route => {
      seen = { url: route.request().url(), body: route.request().postDataJSON() }
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse })
    })

    await goto(page, /LLM 批量测试/)
    await addChannel(page, { apiKey: 'sk-gemini', baseUrl: 'https://generativelanguage.googleapis.com', name: 'Gemini 渠道' })
    await fieldOf(page, '每模型次数 N').locator('input').fill('1')
    await page.getByRole('button', { name: /开始批量请求/ }).click()
    await expect(page.locator('main')).toContainText('成功 1')
    await expect(page.locator('main')).toContainText('另有思考 token 3，未计入输出')
    await expect(page.locator('main')).not.toContainText('≠')

    expect(seen).toBeTruthy()
    expect(seen!.url).toContain('/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse')
    expect(seen!.body.stream).toBeUndefined()
    expect(seen!.body.contents[0].parts[0].text).toBe('hi')

    const stored = await readHistoryStore(page, 'llmbatch')
    const result = stored[0].results[0]
    expect(result.inputTokens).toBe(4)
    expect(result.outputTokens).toBe(2)
    expect(result.responseBody).toBe('Hello')
    expect(result.modelMismatch).toBe(false)
  })

  test('Responses 提示词用字符串 content 时切到 Anthropic 不崩溃', async ({ page }) => {
    // input 条目写成 { role, content: '字符串' } 是 Responses 官方允许的简写，早期转换假定 content 是数组，
    // 在渲染期抛 TypeError，整个工具落到「载入失败」错误边界
    await goto(page, /LLM 批量测试/)
    await page.evaluate(async () => {
      const { kvSet } = await import('/src/shared/app-kv.ts')
      kvSet('llmbatch-prompts', JSON.stringify([{ id: 'p1', title: '字符串 content', body: JSON.stringify({
        model: '{{model}}', input: [{ role: 'developer', content: 'be brief' }, { role: 'user', content: 'hi' }], max_output_tokens: 50,
      }) }]))
    })
    await page.waitForTimeout(500)
    await page.reload()
    await selectOption(page, 'API 类型', 'OpenAI Responses API')
    await selectOption(page, 'API 类型', 'Anthropic Messages API')
    await expect(page.getByText('载入失败')).toHaveCount(0)
    await expect(selectByLabel(page, 'API 类型')).toHaveText(/Anthropic Messages API/)
  })
})
