import type { VideoCheck } from './types.ts'

/** 「素材登记 · 宽度过小」错误透传校验的输入 */
export interface VideoAssetErrorInput {
  /** HTTP 状态码，0 表示无响应 */
  status: number
  requestBody: unknown
  /** CreateAsset 响应解析后的 JSON，解析失败为 null */
  createJson: unknown
  expected: { code: string; messageIncludes: string }
}

function asRecord(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  return v as Record<string, unknown>
}

function shown(v: unknown): string {
  if (v == null || v === '') return '无'
  return String(v)
}

function check(name: string, target: string, actual: string, pass: boolean): VideoCheck {
  return { name, target, actual, pass }
}

/** Result.Id，兼容网关写成 id。空字符串不算有 Id */
function readAssetId(json: unknown): string {
  const result = asRecord(asRecord(json)?.Result)
  if (!result) return ''
  const id = result.Id ?? result.id
  return typeof id === 'string' && id !== '' ? id : ''
}

/**
 * 只服务「素材登记 · 宽度过小」。
 * 核心是透传核对：上游拒绝时渠道必须严格 HTTP 400，并把 ResponseMetadata.Error 的
 * Code / Message 原样带回来。Code 精确相等，Message 只要求包含官方片段
 * （网关加前后缀可以，改写或翻译不行）。错误落在顶层 error（OpenAI 风格）算未透传。
 */
export function videoAssetErrorChecks(input: VideoAssetErrorInput): VideoCheck[] {
  const checks: VideoCheck[] = []

  checks.push(check('HTTP 状态', '400', input.status ? `HTTP ${input.status}` : '无响应', input.status === 400))

  const metaErr = asRecord(asRecord(asRecord(input.createJson)?.ResponseMetadata)?.Error)
  const topErr = asRecord(asRecord(input.createJson)?.error)
  const metaHasError = !!(metaErr && (metaErr.Code || metaErr.Message))
  checks.push(check(
    '错误位置',
    'ResponseMetadata.Error',
    metaHasError ? 'ResponseMetadata.Error' : topErr ? '顶层 error（OpenAI 风格，未透传）' : '无',
    metaHasError,
  ))

  const code = typeof metaErr?.Code === 'string' ? metaErr.Code.trim() : ''
  checks.push(check('错误 Code', input.expected.code, code || '无', code === input.expected.code))

  const message = typeof metaErr?.Message === 'string' ? metaErr.Message : ''
  const messageOk = message.length > 0 && message.includes(input.expected.messageIncludes)
  checks.push(check('错误 Message', `包含 "${input.expected.messageIncludes}"`, message || '无', messageOk))

  const assetId = readAssetId(input.createJson)
  checks.push(check('素材未创建', 'Result.Id 为空', assetId ? `建出了素材 ${assetId}` : '无 Id', !assetId))

  const requestId = asRecord(asRecord(input.createJson)?.ResponseMetadata)?.RequestId
  const requestIdOk = typeof requestId === 'string' && requestId.trim() !== ''
  checks.push({
    name: '请求ID',
    target: 'ResponseMetadata.RequestId 非空',
    actual: requestIdOk ? String(requestId) : shown(requestId),
    pass: true,
    info: !requestIdOk,
  })

  return checks
}
