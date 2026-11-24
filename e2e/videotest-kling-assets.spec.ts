import { test, expect } from '@playwright/test'
import { selectOption, inputByLabel } from './helpers'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': '*',
}

const BIG_ELEMENT_ID = '123456789012345678'
const VOICE_ID = 'voice_42'
const VOICE_TASK_ID = 'vtask-1'
const ELEMENT_TASK_ID = 'etask-1'
const EV_TASK_ID = 'evtask-1'
const EV_ELEMENT_ID = '2233445566778899'
const LEAK_TASK_ID = 'leak-task'
const LEAK_ELEMENT_ID = 'leak-el-1'
const LEAK_VOICE_TASK_ID = 'leak-voice-task'
const LEAK_VOICE_ID = 'leak-voice-1'
const NOCODE_TASK_ID = 'nocode-task'
const REJ4_TASK_ID = 'rej-4-task'
const DESC_TASK_ID = 'desc-task'
const CODE_TASK_ID = 'code-task'
const PRESET_VOICE_ID = 'preset-voice-1'
const AUTO_VOICE_ID = 'auto-voice-1'
const VIDEO_OUTPUT_ID = '912345678901234567'
const ELEMENT_VIDEO_URL = 'https://p2-kling.klingai.com/kcdn/cdn-kcdn112452/kling-tob-release-note/ch12_6_scene_swap_source.mp4'
const PIG_FRONT = 'https://p2-kling.klingai.com/kcdn/cdn-kcdn112452/kling-tob-release-note/ch12_6_pink_pig_front_ref.png'
const PIG_SIDE = 'https://p2-kling.klingai.com/kcdn/cdn-kcdn112452/kling-tob-release-note/ch12_6_pink_pig_side_ref.png'
const PIG_BACK = 'https://p2-kling.klingai.com/kcdn/cdn-kcdn112452/kling-tob-release-note/ch12_6_pink_pig_back_ref.png'
const VOICE_AUDIO = 'https://p2-kling.klingai.com/kcdn/cdn-kcdn112452/kling-qa-test/out.mp3'

// Flash 下整批隐藏（✱）的管理用例
const FLASH_HIDDEN = [
  '音色 · 创建（voice_url）',
  '音色 · 自定义列表',
  '音色 · 官方列表',
  '主体 · 多图 · 绑音色',
  '全能参考 · 绑音色主体',
  '全能参考 · 视频主体',
  '全能参考 · 自定义音色',
  '全能参考 · 官方音色',
  '拒绝 · 音色同传 voice_url 与 video_id',
  '拒绝 · 音色两者都不传',
  '拒绝 · 音色用 4.0 成片 video_id',
  '拒绝 · 音色名 21 字',
  '拒绝 · audio=original 加音色',
]

const KLING_SLOTS = [
  'videotest-kling-element-front',
  'videotest-kling-element-side',
  'videotest-kling-element-back',
  'videotest-kling-person-front',
  'videotest-kling-person-other1',
  'videotest-kling-person-other2',
  'videotest-kling-element-video',
  'videotest-kling-voice-audio',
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

test('Kling 主体/音色管理链路：创建 → 引用 → 删除串行通过，18 位 element_id 按字符串透传', async ({ page }) => {
  test.setTimeout(180_000)
  await installVideoMetaStub(page)
  const posts: { url: string; body: any; auth: string }[] = []
  const gets: string[] = []
  const deleted: { url: string; body: any }[] = []
  let voiceExtId = ''
  let voiceName = ''
  let elementExtId = ''
  let elementName = ''
  let evExtId = ''
  let evName = ''
  let leakExtId = ''
  let leakVoiceExtId = ''
  let videoExtId = ''
  const deletedElements = new Set<string>()
  const deleteRechecks = new Map<string, number>()
  const transientOnce = new Set<string>()
  let elTaskPollGets = 0
  let descGets = 0
  let voiceListMissing = false

  await page.route('https://cdn.example/**', route => route.fulfill({
    status: 200, contentType: 'video/mp4', headers: CORS, body: 'fakevid',
  }))
  await page.route(url => /v1\/general|text-to-video|image-to-video|omni-video|\/tasks/.test(String(url)), async route => {
    const u = route.request().url()
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS })
      return
    }
    const pathname = new URL(u).pathname
    if (route.request().method() === 'GET') {
      gets.push(u)
      const voiceMatch = pathname.match(/\/custom-voices\/([^/?]+)$/)
      const elementMatch = pathname.match(/\/advanced-custom-elements\/([^/?]+)$/)
      if (voiceMatch) {
        // element_id / voice_id 用裸整数写进 JSON，验证 18 位不丢精度；task_id / external_task_id 保留字符串
        const qid = decodeURIComponent(voiceMatch[1])
        // 音色名超 20 字的拒绝用例：受理了，但单查回 200 + code≠0（带 failed）→ 不可信，记请求异常
        if (qid === CODE_TASK_ID) {
          await fulfillCors(route, {
            status: 200,
            body: `{"code":1201,"message":"voice_name too long","request_id":"req-code","data":{"task_id":"${CODE_TASK_ID}","task_status":"failed"}}`,
          })
          return
        }
        // 「拒绝 · 同传 voice_url 与 video_id」：单查回 200 但没带业务 code（body 里有 failed 状态）→ 不可信
        if (qid === NOCODE_TASK_ID) {
          await fulfillCors(route, {
            status: 200,
            body: `{"message":"SUCCEED","request_id":"req-nc","data":{"task_id":"${NOCODE_TASK_ID}","task_status":"failed"}}`,
          })
          return
        }
        const isLeakVoice = qid === LEAK_VOICE_TASK_ID || qid === leakVoiceExtId
        const isMainVoice = qid === VOICE_TASK_ID || qid === voiceExtId
        if (!isLeakVoice && !isMainVoice) {
          await fulfillCors(route, { status: 404, body: JSON.stringify({ code: 404, message: 'not found', request_id: 'req-v404' }) })
          return
        }
        const vTaskId = isLeakVoice ? LEAK_VOICE_TASK_ID : VOICE_TASK_ID
        const vId = isLeakVoice ? LEAK_VOICE_ID : VOICE_ID
        const vName = isLeakVoice ? 'leak-voice' : voiceName
        const vExt = isLeakVoice ? leakVoiceExtId : voiceExtId
        await fulfillCors(route, {
          status: 200,
          body: `{"code":0,"message":"SUCCEED","request_id":"req-vq","data":{"task_id":"${vTaskId}","task_status":"succeed","task_info":{"external_task_id":"${vExt}"},"task_result":{"voices":[{"voice_id":"${vId}","voice_name":"${vName}","trial_url":"https://cdn.example/voice.mp3","owned_by":"user"}]}}}`,
        })
        return
      }
      if (elementMatch) {
        const qid = decodeURIComponent(elementMatch[1])
        // refer_images 4 张的拒绝用例：任务被受理但终态 failed，不建出主体
        if (qid === REJ4_TASK_ID) {
          await fulfillCors(route, {
            status: 200,
            body: `{"code":0,"message":"SUCCEED","request_id":"req-e4","data":{"task_id":"${REJ4_TASK_ID}","task_status":"failed","task_status_msg":"too many refer images"}}`,
          })
          return
        }
        // 描述超长的拒绝用例：创建响应自称 succeed，单查首次 500 是瞬时错误会重试；
        // 之后回真实 400 停轮询 → 请求异常而非「未被拒绝」。
        // 两个错误体里都故意塞 task_status=failed：HTTP≥400 的响应不允许改写任务状态，否则会被误记「已拒绝」
        if (qid === DESC_TASK_ID) {
          descGets++
          const st5 = descGets === 1
          await fulfillCors(route, {
            status: st5 ? 500 : 400,
            body: JSON.stringify({ code: st5 ? 10500 : 10400, message: 'server error', request_id: 'req-desc', data: { task_id: DESC_TASK_ID, task_status: 'failed' } }),
          })
          return
        }
        if (qid === ELEMENT_TASK_ID && !deletedElements.has(BIG_ELEMENT_ID)) elTaskPollGets++
        // 多图主体的创建响应自称 succeed 但不带 task_result；第一次单查 500 是瞬时错误，要按节奏续查
        if (qid === ELEMENT_TASK_ID && !transientOnce.has(qid)) {
          transientOnce.add(qid)
          await fulfillCors(route, {
            status: 500,
            body: JSON.stringify({ code: 10500, message: 'server error', request_id: 'req-tr500' }),
          })
          return
        }
        // 按 task_id / external_task_id 区分多图主体、视频主体与拒绝用例泄漏出的主体；删除后复查回 deleted
        const isLeak = qid === LEAK_TASK_ID || qid === leakExtId
        const isVideoEl = qid === EV_TASK_ID || qid === evExtId
        const isMain = qid === ELEMENT_TASK_ID || qid === elementExtId
        if (!isLeak && !isVideoEl && !isMain) {
          await fulfillCors(route, { status: 404, body: JSON.stringify({ code: 404, message: 'not found', request_id: 'req-e404' }) })
          return
        }
        const elIdStr = isLeak ? LEAK_ELEMENT_ID : isVideoEl ? EV_ELEMENT_ID : BIG_ELEMENT_ID
        // 停删是异步的：已删主体的第一次复查还报 succeed，第二次才报 deleted
        let st = 'succeed'
        if (deletedElements.has(elIdStr)) {
          const n = (deleteRechecks.get(elIdStr) ?? 0) + 1
          deleteRechecks.set(elIdStr, n)
          st = n >= 2 ? 'deleted' : 'succeed'
        }
        const elId = isLeak ? `"${elIdStr}"` : elIdStr
        const elName = isLeak ? 'x'.repeat(21) : isVideoEl ? evName : elementName
        const elTaskId = isLeak ? LEAK_TASK_ID : isVideoEl ? EV_TASK_ID : ELEMENT_TASK_ID
        const elExtId = isLeak ? leakExtId : isVideoEl ? evExtId : elementExtId
        const voiceInfo = isVideoEl ? `,"element_voice_info":{"voice_id":"${AUTO_VOICE_ID}","voice_name":"自动音色","trial_url":"https://cdn.example/auto.mp3","owned_by":"987654"}` : ''
        await fulfillCors(route, {
          status: 200,
          body: `{"code":0,"message":"SUCCEED","request_id":"req-eq","data":{"task_id":"${elTaskId}","task_status":"succeed","task_info":{"external_task_id":"${elExtId}"},"task_result":{"elements":[{"element_id":${elId},"element_name":"${elName}","element_description":"dev-toolkit 视频接口测试自动创建，可删除","reference_type":"${isVideoEl ? 'video_refer' : 'image_refer'}","tag_list":[{"tag_id":"${isVideoEl ? 'o_102' : 'o_108'}"}],"owned_by":"user","status":"${st}","element_image_list":{"frontal_image":"${PIG_FRONT}","refer_images":[{"image_url":"${PIG_SIDE}"},{"image_url":"${PIG_BACK}"}]}${voiceInfo}}]}}}`,
        })
        return
      }
      if (pathname.includes('/presets-voices')) {
        // 第一条是用户音色：官方 id 得跳过它拿 owned_by=kling 的
        await fulfillCors(route, {
          status: 200,
          body: JSON.stringify({ code: 0, message: 'SUCCEED', data: [{ voice_id: 'u-9', voice_name: '用户音色', owned_by: '123456' }, { voice_id: PRESET_VOICE_ID, voice_name: '官方音色', owned_by: 'kling' }] }),
        })
        return
      }
      if (pathname.includes('/advanced-presets-elements')) {
        await fulfillCors(route, {
          status: 200,
          body: JSON.stringify({ code: 0, message: 'SUCCEED', data: [{ element_id: 'preset-el-1', element_name: '官方主体', owned_by: 'kling' }] }),
        })
        return
      }
      if (pathname.includes('/custom-voices') || pathname.includes('/advanced-custom-elements')) {
        const isVoiceList = pathname.includes('/custom-voices')
        if (isVoiceList && voiceListMissing) {
          await fulfillCors(route, {
            status: 200,
            body: JSON.stringify({ code: 0, message: 'SUCCEED', data: [{ task_id: 'other-task', task_status: 'succeed' }] }),
          })
          return
        }
        const wantTask = isVoiceList ? VOICE_TASK_ID : ELEMENT_TASK_ID
        await fulfillCors(route, {
          status: 200,
          body: JSON.stringify({ code: 0, message: 'SUCCEED', data: [{ task_id: wantTask, task_status: 'succeed' }] }),
        })
        return
      }
      // 视频任务单查：直接返回已完成；成片 id 用 18 位裸整数，验证不丢精度
      await fulfillCors(route, {
        status: 200,
        body: `{"code":0,"request_id":"req-kling","data":[{"id":"omni-task","status":"succeeded","external_id":"${videoExtId}","outputs":[{"type":"video","id":${VIDEO_OUTPUT_ID},"url":"https://cdn.example/out.mp4","watermark_url":"https://cdn.example/wm.mp4","duration":"5.1"}],"usage":{"output_duration":"5"}}]}`,
      })
      return
    }
    const body = route.request().postDataJSON()
    posts.push({ url: u, body, auth: route.request().headers().authorization || '' })
    if (pathname.endsWith('/custom-voices')) {
      // 「拒绝 · 音色两者都不传」：200 + code≠0，无 task_id
      if (!body?.voice_url && !body?.video_id) {
        await fulfillCors(route, {
          status: 200,
          body: JSON.stringify({ code: 1201, message: 'voice_url or video_id required', request_id: 'r-vnone' }),
        })
        return
      }
      // 「拒绝 · 同传」body 里 video_id 填占位 '1'：受理了，但单查响应不带业务 code
      const isNoCode = String(body?.video_id || '') === '1'
      // 带 video_id 的是拒绝用例：网关仍受理，查询返回泄漏出的另一个 voice_id
      const isLeakVoice = !!body?.video_id && !isNoCode
      // 音色名超 20 字的拒绝用例：受理但走 code-task，不覆盖主音色的 extId/名字捕获
      const isLongName = !isLeakVoice && !isNoCode && String(body?.voice_name || '').length > 20
      if (isLeakVoice) leakVoiceExtId = String(body?.external_task_id || '')
      else if (!isLongName && !isNoCode) {
        voiceExtId = String(body?.external_task_id || '')
        voiceName = String(body?.voice_name || '')
      }
      // 创建即返回终态：正常音色响应里直接带 task_result（仍要按 task_id 单查一次），泄漏的靠单查拿 id
      await fulfillCors(route, {
        status: 200,
        body: JSON.stringify({
          code: 0, message: 'SUCCEED', request_id: 'req-vc',
          data: isNoCode
            ? { task_id: NOCODE_TASK_ID, task_status: 'submitted', task_info: { external_task_id: String(body?.external_task_id || '') } }
            : isLeakVoice
              ? { task_id: LEAK_VOICE_TASK_ID, task_status: 'succeed', task_info: { external_task_id: String(body?.external_task_id || '') } }
              : isLongName
                ? { task_id: CODE_TASK_ID, task_status: 'submitted', task_info: { external_task_id: String(body?.external_task_id || '') } }
                : {
                task_id: VOICE_TASK_ID, task_status: 'succeed', task_info: { external_task_id: String(body?.external_task_id || '') },
                task_result: { voices: [{ voice_id: VOICE_ID, voice_name: String(body?.voice_name || ''), trial_url: 'https://cdn.example/voice.mp3', owned_by: 'user' }] },
              },
        }),
      })
      return
    }
    if (pathname.endsWith('/advanced-custom-elements')) {
      // 缺 element_image_list 的拒绝用例：HTTP 400 直接拒
      if (body?.reference_type === 'image_refer' && !body?.element_image_list) {
        await fulfillCors(route, { status: 400, body: JSON.stringify({ code: 1201, message: 'element_image_list required', request_id: 'r-nolist' }) })
        return
      }
      // refer_images 超 3 张的拒绝用例：受理了，任务查询时 failed，不建出主体
      const tooMany = Array.isArray(body?.element_image_list?.refer_images) && body.element_image_list.refer_images.length > 3
      // 名字超 20 字的是拒绝用例（模拟网关仍受理）；video_refer 是视频主体，查询时带回 element_voice_info
      const isLeak = String(body?.element_name || '').length > 20
      // 描述超 100 字：受理且自称 succeed，但单查返回 HTTP 500
      const isDesc = String(body?.element_description || '').length > 100
      const isVideoEl = body?.reference_type === 'video_refer'
      // 多图主体：受理即自称 succeed（无 task_result，靠单查拿资源），验证瞬时单查失败后不误判终态
      const isMainEl = !tooMany && !isLeak && !isDesc && !isVideoEl
      if (isLeak) leakExtId = String(body?.external_task_id || '')
      else if (isVideoEl) {
        evExtId = String(body?.external_task_id || '')
        evName = String(body?.element_name || '')
      } else if (!tooMany && !isDesc) {
        elementExtId = String(body?.external_task_id || '')
        elementName = String(body?.element_name || '')
      }
      await fulfillCors(route, {
        status: 200,
        body: JSON.stringify({
          code: 0, message: 'SUCCEED', request_id: 'req-ec',
          data: { task_id: tooMany ? REJ4_TASK_ID : isLeak ? LEAK_TASK_ID : isDesc ? DESC_TASK_ID : isVideoEl ? EV_TASK_ID : ELEMENT_TASK_ID, task_status: isDesc || isMainEl ? 'succeed' : 'submitted', task_info: { external_task_id: isLeak ? leakExtId : isVideoEl ? evExtId : elementExtId } },
        }),
      })
      return
    }
    if (pathname.endsWith('/delete-voices') || pathname.endsWith('/delete-advanced-elements')) {
      deleted.push({ url: u, body })
      if (pathname.endsWith('/delete-advanced-elements')) deletedElements.add(String(body?.element_id))
      await fulfillCors(route, { status: 200, body: JSON.stringify({ code: 0, message: 'SUCCEED', request_id: 'req-del' }) })
      return
    }
    if (pathname.endsWith('/tasks')) {
      await fulfillCors(route, {
        status: 200,
        body: JSON.stringify({ code: 0, request_id: 'req-list', data: { result: [], count: 0, next_cursor: '', has_more: false } }),
      })
      return
    }
    // audio=original 加音色的拒绝用例：200 + code≠0，无任务 id
    if (body?.settings?.audio === 'original') {
      await fulfillCors(route, {
        status: 200,
        body: JSON.stringify({ code: 1201, message: 'audio original conflicts with voice', request_id: 'r-omni' }),
      })
      return
    }
    // 视频创建（文生 / 全能参考）
    videoExtId = String(body?.options?.external_task_id || '')
    await fulfillCors(route, {
      status: 200,
      body: JSON.stringify({
        code: 0, message: 'SUCCEED', request_id: 'req-create',
        data: { id: 'omni-task', status: 'submitted', external_id: videoExtId },
      }),
    })
  })

  await page.goto('/tools/videotest')
  await setupChannel(page, 'https://api.ainowork.ai')
  await selectOption(page, '接口类型', 'Kling 4.0')

  for (const slot of KLING_SLOTS) {
    await expect(page.getByTestId(slot)).toBeVisible()
  }

  // 音色 · 创建（voice_url）：POST → 轮询单查 → external_task_id 复查
  await runNamedCase(page, '音色 · 创建（voice_url）')
  await expect(page.locator('[data-case-name="音色 · 创建（voice_url）"]').getByText(/✓ 通过/)).toBeVisible({ timeout: 30_000 })
  const voicePost = posts.find(item => new URL(item.url).pathname === '/kling/v1/general/custom-voices')
  expect(voicePost?.auth).toBe('Bearer sk-test-1234567890')
  expect(voicePost?.body.voice_name).toMatch(/^vt-vc-[0-9a-z]{1,8}$/)
  expect(voicePost?.body.voice_url).toBe(VOICE_AUDIO)
  expect(voicePost?.body.external_task_id).toMatch(/^videotest-/)
  expect(gets.some(u => u === `https://api.ainowork.ai/kling/v1/general/custom-voices/${VOICE_TASK_ID}`)).toBeTruthy()
  expect(gets.some(u => u === `https://api.ainowork.ai/kling/v1/general/custom-voices/${voiceExtId}`)).toBeTruthy()

  // 音色 · 自定义列表：找回创建 task_id 才算过；列表里没有则记未通过
  await runNamedCase(page, '音色 · 自定义列表')
  const voiceList = page.locator('[data-case-name="音色 · 自定义列表"]')
  await expect(voiceList.getByText(/✓ 通过/)).toBeVisible({ timeout: 15_000 })
  expect(gets.some(u => u === 'https://api.ainowork.ai/kling/v1/general/custom-voices?pageNum=1&pageSize=100')).toBeTruthy()
  voiceListMissing = true
  await runNamedCase(page, '音色 · 自定义列表')
  await expect(voiceList.getByText(/✕ .*通过/)).toBeVisible({ timeout: 15_000 })
  await expect(voiceList.getByText(`未找到 ${VOICE_TASK_ID}`)).toBeVisible()
  voiceListMissing = false

  // 音色 · 官方列表：第一条是用户音色也要取到 owned_by=kling 的 id
  await runNamedCase(page, '音色 · 官方列表')
  await expect(page.locator('[data-case-name="音色 · 官方列表"]').getByText(/✓ 通过/)).toBeVisible({ timeout: 15_000 })
  expect(gets.some(u => u === 'https://api.ainowork.ai/kling/v1/general/presets-voices?pageNum=1&pageSize=30')).toBeTruthy()

  // 拒绝 · 音色两者都不传：200 + code≠0 且没有 task_id → ✓ 已拒绝
  await runNamedCase(page, '拒绝 · 音色两者都不传')
  await expect(page.locator('[data-case-name="拒绝 · 音色两者都不传"]').getByText('✓ 已拒绝')).toBeVisible({ timeout: 15_000 })

  // 拒绝 · 音色名 21 字：受理了，单查却回 200 + code≠0（带 failed）→ 业务失败的查询不可信，记请求异常而非「已拒绝」
  await runNamedCase(page, '拒绝 · 音色名 21 字')
  const codeRow = page.locator('[data-case-name="拒绝 · 音色名 21 字"]')
  await expect(codeRow.getByText(/已受理但单查业务失败/).first()).toBeVisible({ timeout: 30_000 })
  await expect(codeRow.getByText('✓ 已拒绝')).toHaveCount(0)
  await expect(codeRow.getByText('✕ 未被拒绝')).toHaveCount(0)

  // 拒绝 · 音色同传 voice_url 与 video_id：受理了，单查 200 但没带业务 code（body 里写着 failed）→ 不可信，记请求异常
  await runNamedCase(page, '拒绝 · 音色同传 voice_url 与 video_id')
  const noCodeRow = page.locator('[data-case-name="拒绝 · 音色同传 voice_url 与 video_id"]')
  await expect(noCodeRow.getByText(/已受理但单查无业务码/).first()).toBeVisible({ timeout: 30_000 })
  await expect(noCodeRow.getByText('✓ 已拒绝')).toHaveCount(0)
  await expect(noCodeRow.getByText('✕ 未被拒绝')).toHaveCount(0)

  // 主体 · 多图（小猪）
  await runNamedCase(page, '主体 · 多图（小猪）')
  await expect(page.locator('[data-case-name="主体 · 多图（小猪）"]').getByText(/✓ 通过/)).toBeVisible({ timeout: 30_000 })
  const elPost = posts.find(item => new URL(item.url).pathname === '/kling/v1/general/advanced-custom-elements')
  expect(elPost?.body.element_name).toMatch(/^vt-el-[0-9a-z]{1,8}$/)
  expect(elPost?.body.reference_type).toBe('image_refer')
  expect(elPost?.body.element_image_list.frontal_image).toBe(PIG_FRONT)
  expect(elPost?.body.element_image_list.refer_images).toEqual([
    { image_url: PIG_SIDE },
    { image_url: PIG_BACK },
  ])
  expect(elPost?.body.tag_list).toEqual([{ tag_id: 'o_108' }])
  expect(gets.some(u => u === `https://api.ainowork.ai/kling/v1/general/advanced-custom-elements/${ELEMENT_TASK_ID}`)).toBeTruthy()
  // external 复查要走 external_task_id 路径，不是系统 task_id
  expect(gets.some(u => u === `https://api.ainowork.ai/kling/v1/general/advanced-custom-elements/${elementExtId}`)).toBeTruthy()

  // 主体 · 自定义列表：data 数组里找回本轮主体的 task_id
  await runNamedCase(page, '主体 · 自定义列表')
  await expect(page.locator('[data-case-name="主体 · 自定义列表"]').getByText(/✓ 通过/)).toBeVisible({ timeout: 15_000 })
  expect(gets.some(u => u === 'https://api.ainowork.ai/kling/v1/general/advanced-custom-elements?pageNum=1&pageSize=100')).toBeTruthy()

  // 全能参考 · 多图主体：引用刚建出的 18 位 element_id，必须是字符串
  await runNamedCase(page, '全能参考 · 多图主体 · 720p · 5s')
  await expect(page.locator('[data-case-name="全能参考 · 多图主体 · 720p · 5s"]').getByText(/✓ 通过/)).toBeVisible({ timeout: 30_000 })
  const omniPost = posts.find(item => new URL(item.url).pathname === '/kling/omni-video/kling-4.0')
  expect(omniPost?.body.contents[1]).toEqual({ type: 'element', element_id: BIG_ELEMENT_ID, id: 'element_1' })
  expect(typeof omniPost?.body.contents[1].element_id).toBe('string')
  expect(omniPost?.body.contents[0].text).toContain('@element_1')
  expect(omniPost?.body.settings).toEqual({ resolution: '720p', aspect_ratio: '16:9', duration: 5 })

  // 全能参考 · 官方音色：contents 里引用 owned_by=kling 的那条
  await runNamedCase(page, '全能参考 · 官方音色')
  await expect(page.locator('[data-case-name="全能参考 · 官方音色"]').getByText(/✓ 通过/)).toBeVisible({ timeout: 30_000 })
  const omniVoicePost = posts.filter(item => new URL(item.url).pathname === '/kling/omni-video/kling-4.0').at(-1)
  expect(omniVoicePost?.body.contents[1]).toEqual({ type: 'voice', voice_id: PRESET_VOICE_ID, id: 'voice_1' })

  // 拒绝 · audio=original 加音色：会话里已有官方音色；200 + code≠0 无 id → ✓ 已拒绝
  await runNamedCase(page, '拒绝 · audio=original 加音色')
  await expect(page.locator('[data-case-name="拒绝 · audio=original 加音色"]').getByText('✓ 已拒绝')).toBeVisible({ timeout: 15_000 })
  const omniRejPost = posts.filter(item => new URL(item.url).pathname === '/kling/omni-video/kling-4.0').at(-1)
  expect(omniRejPost?.body.settings).toEqual({ resolution: '720p', aspect_ratio: 'adaptive', duration: 5, audio: 'original' })
  expect(omniRejPost?.body.contents.map((c: { type: string }) => c.type)).toEqual(['prompt', 'feature_video', 'voice'])

  // 文生 · 720p：查询里 18 位裸整数成片 id 进会话，给「拒绝 · 音色用 4.0 成片 video_id」取数
  await runNamedCase(page, '文生 · 720p · 16:9 · 5s')
  await expect(page.locator('[data-case-name="文生 · 720p · 16:9 · 5s"]').getByText(/✓ 通过/)).toBeVisible({ timeout: 30_000 })

  // 拒绝 · 音色用 4.0 成片 video_id：发出去的 video_id 必须是字符串、不丢精度
  await runNamedCase(page, '拒绝 · 音色用 4.0 成片 video_id')
  await expect(page.locator('[data-case-name="拒绝 · 音色用 4.0 成片 video_id"]').getByText('✕ 未被拒绝')).toBeVisible({ timeout: 15_000 })
  const outVoicePost = posts.find(item => item.body?.video_id === VIDEO_OUTPUT_ID)
  expect(outVoicePost).toBeTruthy()
  expect(typeof outVoicePost?.body.video_id).toBe('string')

  // 主体 · 视频：video_refer + 左栏主体视频；element_voice_info 的非官方音色进会话清理名单
  await runNamedCase(page, '主体 · 视频')
  await expect(page.locator('[data-case-name="主体 · 视频"]').getByText(/✓ 通过/)).toBeVisible({ timeout: 30_000 })
  const evPost = posts.find(item => new URL(item.url).pathname === '/kling/v1/general/advanced-custom-elements' && item.body?.reference_type === 'video_refer')
  expect(evPost?.body.element_video_list).toEqual({ refer_videos: [{ video_url: ELEMENT_VIDEO_URL }] })

  // 拒绝 · 主体名 21 字：网关仍受理 → 记未被拒绝，泄漏的主体 id 进清理名单
  await runNamedCase(page, '拒绝 · 主体名 21 字')
  const leakRow = page.locator('[data-case-name="拒绝 · 主体名 21 字"]')
  await expect(leakRow.getByText('任务成功并建出资源')).toBeVisible({ timeout: 30_000 })
  await expect(leakRow.getByText('✕ 未被拒绝')).toBeVisible()

  // 拒绝 · 缺 element_image_list：HTTP 400 → ✓ 已拒绝
  await runNamedCase(page, '拒绝 · 缺 element_image_list')
  await expect(page.locator('[data-case-name="拒绝 · 缺 element_image_list"]').getByText('✓ 已拒绝')).toBeVisible({ timeout: 15_000 })

  // 拒绝 · refer_images 4 张：任务被受理但终态 failed → ✓ 已拒绝；不建出主体，不进清理名单
  await runNamedCase(page, '拒绝 · refer_images 4 张')
  await expect(page.locator('[data-case-name="拒绝 · refer_images 4 张"]').getByText('✓ 已拒绝')).toBeVisible({ timeout: 30_000 })

  // 拒绝 · 主体描述 101 字：创建自称 succeed 但单查 HTTP 500 → 请求异常，不是「未被拒绝」
  await runNamedCase(page, '拒绝 · 主体描述 101 字')
  const descRow = page.locator('[data-case-name="拒绝 · 主体描述 101 字"]')
  await expect(descRow.getByText(/已受理但未查到资源/).first()).toBeVisible({ timeout: 30_000 })
  await expect(descRow.getByText('✕ 未被拒绝')).toHaveCount(0)

  // 清理 · 删除主体：POST element_id 为字符串，含泄漏的 id，删除后按各自创建 task_id 复查 deleted
  await runNamedCase(page, '清理 · 删除主体')
  await expect(page.locator('[data-case-name="清理 · 删除主体"]').getByText(/✓ 通过/)).toBeVisible({ timeout: 30_000 })
  const delIds = deleted.filter(item => new URL(item.url).pathname === '/kling/v1/general/delete-advanced-elements').map(item => item.body.element_id)
  // 「拒绝 · refer_images 4 张」任务 failed 没建出主体，删除名单仍只有三个
  expect(delIds).toEqual([BIG_ELEMENT_ID, EV_ELEMENT_ID, LEAK_ELEMENT_ID])
  expect(delIds.every(id => typeof id === 'string')).toBeTruthy()
  // 多图主体创建自称 succeed 但首次单查 500：轮询不能被创建响应的终态提前停，必须查到第二次拿到资源
  expect(elTaskPollGets).toBe(2)
  expect(gets.filter(u => u === `https://api.ainowork.ai/kling/v1/general/advanced-custom-elements/${ELEMENT_TASK_ID}`).length).toBeGreaterThanOrEqual(2)
  expect(gets.filter(u => u === `https://api.ainowork.ai/kling/v1/general/advanced-custom-elements/${EV_TASK_ID}`).length).toBeGreaterThanOrEqual(2)
  expect(gets.filter(u => u === `https://api.ainowork.ai/kling/v1/general/advanced-custom-elements/${LEAK_TASK_ID}`).length).toBeGreaterThanOrEqual(2)

  // 清理 · 删除音色：本轮音色 + 视频主体顺带建出的非官方音色，code===0 即通过
  await runNamedCase(page, '清理 · 删除音色')
  await expect(page.locator('[data-case-name="清理 · 删除音色"]').getByText(/✓ 通过/)).toBeVisible({ timeout: 30_000 })
  const delVoiceIds = deleted.filter(item => new URL(item.url).pathname === '/kling/v1/general/delete-voices').map(item => item.body.voice_id)
  expect(delVoiceIds).toEqual([VOICE_ID, AUTO_VOICE_ID, LEAK_VOICE_ID])
})

test('Kling 管理用例在 Flash 下整批隐藏、删除音色仍在；切 Seedance 隐藏素材槽位', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.goto('/tools/videotest')
  await setupChannel(page, 'https://api.ainowork.ai')
  await selectOption(page, '接口类型', 'Kling 4.0')

  await inputByLabel(page, '模型编码').fill('kling-4.0-flash')
  await inputByLabel(page, '模型编码').blur()
  for (const name of FLASH_HIDDEN) {
    await expect(page.locator(`[data-case-name="${name}"]`)).toHaveCount(0)
  }
  await expect(page.locator('[data-case-name="清理 · 删除音色"]')).toBeVisible()
  await expect(page.locator('[data-case-name="清理 · 删除主体"]')).toBeVisible()
  await expect(page.locator('[data-case-name="主体 · 多图（小猪）"]')).toBeVisible()

  await selectOption(page, '接口类型', 'Seedance 火山原生')
  for (const slot of KLING_SLOTS) {
    await expect(page.getByTestId(slot)).toHaveCount(0)
  }
  expect(errors).toEqual([])
})
