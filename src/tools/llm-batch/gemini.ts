// LLM 批量测试的 Gemini generateContent。地址与用量读数复用模型探测，避免两套折叠规则。
import {
  geminiGenerateContentUrl, geminiModelVersion, geminiReadUsage,
  geminiStreamUrl, geminiThoughtsTokenCount, geminiUnwrap,
} from '../model-probe/protocol'

export type LlmGeminiSrc = 'anthropic' | 'openai_chat' | 'openai_responses'
export type LlmGeminiDst = LlmGeminiSrc

export interface LlmTextPrompt {
  system?: string
  messages: { role: string; content: string }[]
  maxTokens?: number
  temperature?: number
  stream: boolean
}

export function llmGeminiRequestUrl(baseUrl: string, model: string, stream: boolean): string {
  return stream ? geminiStreamUrl(baseUrl, model) : geminiGenerateContentUrl(baseUrl, model)
}

/** 报告里记的非流式模板。模型名不编码进样例，避免 {model} 被转义。 */
export function llmGeminiEndpointTemplate(baseUrl: string): string {
  const sample = geminiGenerateContentUrl(baseUrl, 'placeholder-model')
  return sample.replace('/models/placeholder-model:', '/models/{model}:')
}

export function llmGeminiRootFromEndpoint(endpoint: string): string | null {
  const e = endpoint.trim().replace(/\/+$/, '')
  const at = e.toLowerCase().indexOf('/v1beta/models/')
  if (at <= 0) return null
  const root = e.slice(0, at).replace(/\/+$/, '')
  return root || null
}

export function llmIsGeminiBody(obj: Record<string, unknown>): boolean {
  return Array.isArray(obj.contents) && !Array.isArray(obj.messages) && obj.input === undefined
}

function isPlainTextPart(part: unknown): part is { text: string } {
  if (!part || typeof part !== 'object' || Array.isArray(part)) return false
  const p = part as Record<string, unknown>
  const keys = Object.keys(p)
  return keys.length === 1 && keys[0] === 'text' && typeof p.text === 'string'
}

function instructionText(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const o = value as Record<string, unknown>
  const extra = Object.keys(o).filter(k => k !== 'parts' && k !== 'role')
  if (extra.length || !Array.isArray(o.parts) || !o.parts.every(isPlainTextPart)) return null
  return o.parts.map(p => p.text).join('')
}

function contentProblem(item: unknown): string | null {
  const roleLabel = item && typeof item === 'object' && !Array.isArray(item) && typeof (item as { role?: unknown }).role === 'string'
    ? String((item as { role: string }).role) : 'user'
  const bad = `contents 中角色为 "${roleLabel}" 的内容不是纯文本 part（如 inlineData / functionCall / fileData）`
  if (!item || typeof item !== 'object' || Array.isArray(item)) return bad
  const o = item as Record<string, unknown>
  if (o.role !== undefined && o.role !== 'user' && o.role !== 'model' && o.role !== 'assistant') return bad
  const extra = Object.keys(o).filter(k => k !== 'role' && k !== 'parts')
  if (extra.length || !Array.isArray(o.parts) || !o.parts.every(isPlainTextPart)) return bad
  return null
}

/** 从 Gemini 转出时的有损原因。已经是目标协议时调用方不要走这里。 */
export function llmGeminiLossReason(obj: Record<string, unknown>): string | null {
  for (const key of ['tools', 'toolConfig', 'tool_config'] as const) {
    if (obj[key] !== undefined) return `工具调用相关字段 "${key}"（转换逻辑不支持迁移，会被静默丢弃）`
  }
  if (obj.safetySettings !== undefined || obj.safety_settings !== undefined) {
    const key = obj.safetySettings !== undefined ? 'safetySettings' : 'safety_settings'
    return `${key}（转换逻辑不支持迁移，会被静默丢弃）`
  }
  const cfg = obj.generationConfig !== undefined ? obj.generationConfig : obj.generation_config
  if (cfg !== undefined) {
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return 'generationConfig 不是对象（转换逻辑无法迁移）'
    for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
      if (k !== 'maxOutputTokens' && k !== 'max_output_tokens' && k !== 'temperature') {
        return `generationConfig 中的 "${k}"（转换逻辑不支持迁移，会被静默丢弃）`
      }
      if (typeof v !== 'number') return `generationConfig 中的 "${k}"不是数字（转换逻辑无法迁移）`
    }
  }
  const sys = obj.systemInstruction !== undefined ? obj.systemInstruction : obj.system_instruction
  if (sys !== undefined && instructionText(sys) === null) return 'systemInstruction 中的非纯文本内容'
  if (!Array.isArray(obj.contents)) return 'contents 不是数组'
  for (const item of obj.contents) {
    const problem = contentProblem(item)
    if (problem) return problem
  }
  return null
}

export function llmGeminiReadPrompt(obj: Record<string, unknown>): LlmTextPrompt {
  const sysRaw = obj.systemInstruction !== undefined ? obj.systemInstruction : obj.system_instruction
  const systemText = sysRaw === undefined ? undefined : instructionText(sysRaw) ?? undefined
  const cfgRaw = obj.generationConfig !== undefined ? obj.generationConfig : obj.generation_config
  const cfg = cfgRaw && typeof cfgRaw === 'object' && !Array.isArray(cfgRaw) ? cfgRaw as Record<string, unknown> : undefined
  const maxTokens = typeof cfg?.maxOutputTokens === 'number' ? cfg.maxOutputTokens
    : typeof cfg?.max_output_tokens === 'number' ? cfg.max_output_tokens : undefined
  const temperature = typeof cfg?.temperature === 'number' ? cfg.temperature : undefined
  const messages: { role: string; content: string }[] = []
  for (const item of (obj.contents as { role?: unknown; parts?: { text: string }[] }[]) ?? []) {
    const role = item?.role === 'model' || item?.role === 'assistant' ? 'assistant' : 'user'
    const text = (item?.parts ?? []).map(p => p.text).join('')
    messages.push({ role, content: text })
  }
  return {
    system: systemText ? systemText : undefined,
    messages, maxTokens, temperature, stream: obj.stream === true,
  }
}

function joinContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map(b => b && typeof b === 'object' && typeof (b as { text?: unknown }).text === 'string' ? (b as { text: string }).text : '').join('')
}

export function llmFlattenedToPrompt(src: LlmGeminiSrc, obj: Record<string, unknown>): LlmTextPrompt {
  const temperature = typeof obj.temperature === 'number' ? obj.temperature : undefined
  const stream = obj.stream === true
  const maxTokens = src === 'openai_responses'
    ? (typeof obj.max_output_tokens === 'number' ? obj.max_output_tokens : undefined)
    : (typeof obj.max_completion_tokens === 'number' ? obj.max_completion_tokens
      : typeof obj.max_tokens === 'number' ? obj.max_tokens : undefined)
  const systemParts: string[] = []
  const messages: { role: string; content: string }[] = []
  const push = (role: string, text: string) => {
    if (role === 'system' || role === 'developer') { if (text) systemParts.push(text); return }
    messages.push({ role: role === 'assistant' || role === 'model' ? 'assistant' : 'user', content: text })
  }
  if (src === 'openai_responses') {
    if (typeof obj.instructions === 'string' && obj.instructions) systemParts.push(obj.instructions)
    const input = obj.input
    if (typeof input === 'string') messages.push({ role: 'user', content: input })
    else if (Array.isArray(input)) {
      for (const item of input as { role?: unknown; content?: unknown }[]) {
        push(typeof item?.role === 'string' ? item.role : 'user', joinContent(item?.content))
      }
    }
  } else {
    if (typeof obj.system === 'string' && obj.system) systemParts.push(obj.system)
    for (const m of (obj.messages as { role?: unknown; content?: unknown }[]) ?? []) {
      push(typeof m?.role === 'string' ? m.role : 'user', typeof m?.content === 'string' ? m.content : joinContent(m?.content))
    }
  }
  return { system: systemParts.join('\n') || undefined, messages, maxTokens, temperature, stream }
}

/** 官方要求 contents 非空，且第一轮是 user。空对话或 assistant 开头转过去会 400。 */
export function llmGeminiTurnProblem(prompt: LlmTextPrompt): string | null {
  if (prompt.messages.length === 0) return '没有 user 回合的对话（Gemini 的 contents 不能为空，官方会拒绝）'
  if (prompt.messages[0].role === 'assistant' || prompt.messages[0].role === 'model') {
    return '以 assistant 开头的对话（Gemini 要求 contents 第一轮是 user，官方会拒绝）'
  }
  return null
}

export function llmPromptToGemini(prompt: LlmTextPrompt): Record<string, unknown> {
  const contents: { role: string; parts: { text: string }[] }[] = []
  for (const m of prompt.messages) {
    const role = m.role === 'assistant' || m.role === 'model' ? 'model' : 'user'
    const last = contents[contents.length - 1]
    if (last && last.role === role) last.parts.push({ text: m.content })
    else contents.push({ role, parts: [{ text: m.content }] })
  }
  const out: Record<string, unknown> = { contents }
  if (prompt.system) out.systemInstruction = { parts: [{ text: prompt.system }] }
  const generationConfig: Record<string, unknown> = {}
  if (prompt.maxTokens !== undefined) generationConfig.maxOutputTokens = prompt.maxTokens
  if (prompt.temperature !== undefined) generationConfig.temperature = prompt.temperature
  if (Object.keys(generationConfig).length) out.generationConfig = generationConfig
  if (prompt.stream) out.stream = true
  return out
}

export function llmPromptToApi(target: LlmGeminiDst, prompt: LlmTextPrompt): Record<string, unknown> {
  const out: Record<string, unknown> = { model: '__MODEL__' }
  if (prompt.maxTokens !== undefined) {
    out[target === 'openai_responses' ? 'max_output_tokens' : 'max_tokens'] = prompt.maxTokens
  }
  if (prompt.temperature !== undefined) out.temperature = prompt.temperature
  if (prompt.stream) out.stream = true
  if (target === 'anthropic' && prompt.maxTokens === undefined) out.max_tokens = 1024
  if (target === 'anthropic') {
    out.messages = prompt.messages.map(m => ({ role: m.role === 'model' ? 'assistant' : m.role, content: m.content }))
    if (prompt.system) out.system = prompt.system
    return out
  }
  if (target === 'openai_chat') {
    const messages: { role: string; content: string }[] = []
    if (prompt.system) messages.push({ role: 'system', content: prompt.system })
    for (const m of prompt.messages) messages.push({ role: m.role === 'model' ? 'assistant' : m.role, content: m.content })
    out.messages = messages
    return out
  }
  if (prompt.messages.length === 0) out.input = prompt.system || ''
  else {
    out.input = prompt.messages.map(m => ({
      type: 'message',
      role: m.role === 'assistant' || m.role === 'model' ? 'assistant' : 'user',
      content: [{ type: 'input_text', text: m.content }],
    }))
    if (prompt.system) out.instructions = prompt.system
  }
  return out
}

/** stream 只作为本工具的开关，官方正文不收 model / stream / stream_options。 */
export function llmPrepareGeminiSend(body: Record<string, unknown>): { stream: boolean; body: Record<string, unknown> } {
  const stream = body.stream === true
  const next: Record<string, unknown> = { ...body }
  delete next.stream
  delete next.stream_options
  delete next.model
  return { stream, body: next }
}

export function llmGeminiUsage(data: unknown): { inTok: number | null; outTok: number | null; model: string | null; thoughts: number | null } {
  const u = geminiReadUsage(data)
  const thoughts = geminiThoughtsTokenCount(data)
  return {
    inTok: u.input,
    outTok: u.output,
    model: geminiModelVersion(data),
    thoughts: thoughts != null && thoughts > 0 ? thoughts : null,
  }
}

/** 只拼可见文本。thought 部分不写入存储的响应正文。 */
export function llmGeminiDeltaText(data: unknown): string {
  const o = geminiUnwrap(data)
  const cands = Array.isArray(o?.candidates) ? o.candidates : []
  const texts: string[] = []
  for (const cand of cands) {
    const parts = cand && typeof cand === 'object' ? (cand as { content?: { parts?: unknown } }).content?.parts : null
    if (!Array.isArray(parts)) continue
    for (const part of parts) {
      if (!part || typeof part !== 'object') continue
      const p = part as { thought?: unknown; text?: unknown }
      if (p.thought === true || typeof p.text !== 'string') continue
      texts.push(p.text)
    }
  }
  return texts.join('')
}

export function llmGeminiThoughtNote(existing: string | null | undefined, thoughts: number | null): string | null {
  if (thoughts == null || !(thoughts > 0)) return existing ?? null
  const extra = `另有思考 token ${thoughts}，未计入输出`
  return existing ? `${existing}；${extra}` : extra
}

function llmGeminiModelKey(name: string): string {
  let t = name.trim()
  if (t.toLowerCase().startsWith('models/')) t = t.slice('models/'.length)
  const i = t.indexOf('/')
  if (i > 0) t = t.slice(i + 1)
  return t.toLowerCase()
}

/** 两边都先去掉 models/，再去掉一段 vendor/。lite 等更长后缀仍算不一致。 */
export function llmGeminiModelsMatch(requested: string, returned: string): boolean {
  return llmGeminiModelKey(requested) === llmGeminiModelKey(returned)
}

/** 多候选时：目标在其中就用目标；否则只在候选真有 Anthropic 时回落它，避免把 Gemini 体当成 Messages 原样发送。 */
export function llmPickPromptSource(candidates: readonly string[], target?: string): string | null {
  if (candidates.length === 0) return null
  if (candidates.length === 1) return candidates[0]
  if (target && candidates.includes(target)) return target
  if (candidates.includes('anthropic')) return 'anthropic'
  return candidates[0]
}
