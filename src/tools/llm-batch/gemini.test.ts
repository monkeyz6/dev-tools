import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  llmFlattenedToPrompt, llmGeminiDeltaText, llmGeminiEndpointTemplate, llmGeminiLossReason,
  llmGeminiModelsMatch, llmGeminiReadPrompt, llmGeminiRequestUrl, llmGeminiRootFromEndpoint,
  llmGeminiThoughtNote, llmGeminiTurnProblem, llmGeminiUsage, llmIsGeminiBody, llmPickPromptSource, llmPrepareGeminiSend,
  llmPromptToApi, llmPromptToGemini,
} from './gemini.ts'

describe('Gemini 地址', () => {
  it('主机、已有 /v1beta、贴整段地址都只拼一次', () => {
    assert.equal(
      llmGeminiRequestUrl('https://generativelanguage.googleapis.com', 'gemini-2.5-flash', false),
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    )
    assert.equal(
      llmGeminiRequestUrl('https://generativelanguage.googleapis.com/v1beta/', 'gemini-2.5-flash', false),
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    )
    assert.equal(
      llmGeminiRequestUrl('https://host/v1beta/models/old:generateContent', 'gemini-2.5-flash', true),
      'https://host/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse',
    )
  })

  it('以 /v1 结尾的根保留，vendor/模型 编成一段', () => {
    assert.equal(
      llmGeminiRequestUrl('https://gateway.example/v1', 'google/gemini-2.5-flash', false),
      'https://gateway.example/v1/v1beta/models/google%2Fgemini-2.5-flash:generateContent',
    )
  })

  it('报告模板与历史复用能把模型段剥回根', () => {
    assert.equal(llmGeminiEndpointTemplate('https://host'), 'https://host/v1beta/models/{model}:generateContent')
    assert.equal(llmGeminiRootFromEndpoint('https://host/v1beta/models/{model}:generateContent'), 'https://host')
    assert.equal(
      llmGeminiRootFromEndpoint('https://host/v1/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse'),
      'https://host/v1',
    )
    assert.equal(llmGeminiRootFromEndpoint('https://host/v1/chat/completions'), null)
  })
})

describe('Gemini 请求体转换', () => {
  it('没有 user 回合或 assistant 开头时不能转成 Gemini', () => {
    const onlySystem = llmFlattenedToPrompt('openai_chat', {
      messages: [{ role: 'system', content: 'be brief' }],
    })
    assert.match(llmGeminiTurnProblem(onlySystem) ?? '', /contents 不能为空/)
    const instructionsOnly = llmFlattenedToPrompt('openai_responses', { instructions: 'be brief', max_output_tokens: 20 })
    assert.match(llmGeminiTurnProblem(instructionsOnly) ?? '', /contents 不能为空/)
    const assistantFirst = llmFlattenedToPrompt('openai_chat', {
      messages: [{ role: 'assistant', content: '先说' }, { role: 'user', content: '然后呢' }],
    })
    assert.match(llmGeminiTurnProblem(assistantFirst) ?? '', /第一轮是 user/)
    assert.equal(llmGeminiTurnProblem(llmFlattenedToPrompt('openai_chat', {
      messages: [{ role: 'user', content: 'hi' }],
    })), null)
  })

  it('相邻同角色回合并进同一条 content，避免 Gemini 拒绝连续 user', () => {
    const body = llmPromptToGemini(llmFlattenedToPrompt('openai_chat', {
      messages: [
        { role: 'user', content: '第一问' },
        { role: 'user', content: '再补一句' },
        { role: 'assistant', content: '好' },
      ],
    }))
    assert.deepEqual(body.contents, [
      { role: 'user', parts: [{ text: '第一问' }, { text: '再补一句' }] },
      { role: 'model', parts: [{ text: '好' }] },
    ])
  })

  it('转到 Anthropic 时没有上限就补 max_tokens 1024', () => {
    const back = llmPromptToApi('anthropic', llmGeminiReadPrompt({
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
    }))
    assert.equal(back.max_tokens, 1024)
    const kept = llmPromptToApi('anthropic', llmGeminiReadPrompt({
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      generationConfig: { maxOutputTokens: 16 },
    }))
    assert.equal(kept.max_tokens, 16)
    const chat = llmPromptToApi('openai_chat', llmGeminiReadPrompt({
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
    }))
    assert.equal(chat.max_tokens, undefined)
  })

  it('Chat 纯文本转成 contents，assistant 写成 model，不发明缺省上限', () => {
    const prompt = llmFlattenedToPrompt('openai_chat', {
      temperature: 0,
      stream: true,
      messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'hello' },
      ],
    })
    assert.deepEqual(llmPromptToGemini(prompt), {
      systemInstruction: { parts: [{ text: 'be brief' }] },
      contents: [
        { role: 'user', parts: [{ text: 'hi' }] },
        { role: 'model', parts: [{ text: 'hello' }] },
      ],
      generationConfig: { temperature: 0 },
      stream: true,
    })
  })

  it('Anthropic 的 max_tokens 与 Responses 的字符串 input 都搬过去', () => {
    const fromAnthropic = llmPromptToGemini(llmFlattenedToPrompt('anthropic', {
      system: 'sys', max_tokens: 100,
      messages: [{ role: 'user', content: 'Say hello.' }],
    }))
    assert.equal((fromAnthropic.generationConfig as { maxOutputTokens: number }).maxOutputTokens, 100)
    assert.equal((fromAnthropic.systemInstruction as { parts: { text: string }[] }).parts[0].text, 'sys')

    const fromResponses = llmPromptToGemini(llmFlattenedToPrompt('openai_responses', {
      instructions: 'be brief',
      max_output_tokens: 50,
      input: [{ role: 'developer', content: 'extra' }, { role: 'user', content: 'hi' }],
    }))
    assert.equal((fromResponses.systemInstruction as { parts: { text: string }[] }).parts[0].text, 'be brief\nextra')
    assert.deepEqual(fromResponses.contents, [{ role: 'user', parts: [{ text: 'hi' }] }])
  })

  it('Chat 同时有两个上限字段时用 max_completion_tokens', () => {
    const prompt = llmFlattenedToPrompt('openai_chat', { max_tokens: 10, max_completion_tokens: 32, messages: [] })
    assert.equal(prompt.maxTokens, 32)
  })

  it('转回 Chat 时 model 角色改回 assistant，并留下模型占位', () => {
    const gemini = {
      stream: true,
      systemInstruction: { parts: [{ text: 'sys' }] },
      generationConfig: { maxOutputTokens: 16, temperature: 0.5 },
      contents: [
        { role: 'user', parts: [{ text: 'hi' }] },
        { role: 'model', parts: [{ text: 'hello' }] },
      ],
    }
    assert.equal(llmGeminiLossReason(gemini), null)
    assert.equal(llmIsGeminiBody(gemini), true)
    const back = llmPromptToApi('openai_chat', llmGeminiReadPrompt(gemini))
    assert.equal(back.model, '__MODEL__')
    assert.equal(back.max_tokens, 16)
    assert.equal(back.stream, true)
    assert.deepEqual(back.messages, [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
    ])
  })

  it('工具、非文本 part、thinkingConfig 拒绝转换', () => {
    assert.match(llmGeminiLossReason({ contents: [], tools: [{}] }) ?? '', /tools/)
    assert.match(llmGeminiLossReason({
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/png', data: 'xx' } }] }],
    }) ?? '', /inlineData/)
    assert.match(llmGeminiLossReason({
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      generationConfig: { maxOutputTokens: 8, thinkingConfig: { thinkingLevel: 'low' } },
    }) ?? '', /thinkingConfig/)
    assert.match(llmGeminiLossReason({
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      safetySettings: [],
    }) ?? '', /safetySettings/)
  })

  it('发出前去掉 stream、stream_options 和 model', () => {
    const prep = llmPrepareGeminiSend({
      model: 'gemini-2.5-flash', stream: true, stream_options: { include_usage: true },
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
    })
    assert.equal(prep.stream, true)
    assert.deepEqual(prep.body, { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] })
  })
})

describe('Gemini 用量与验真', () => {
  it('promptTokenCount 与 candidatesTokenCount 分开，思考 token 不进输出', () => {
    const wrapped = {
      data: {
        candidates: [{ content: { parts: [{ text: 'Hi' }] } }],
        modelVersion: 'models/gemini-2.5-flash',
        usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 6, thoughtsTokenCount: 4 },
      },
    }
    const u = llmGeminiUsage(wrapped)
    assert.deepEqual(u, { inTok: 11, outTok: 6, model: 'models/gemini-2.5-flash', thoughts: 4 })
    assert.equal(llmGeminiThoughtNote(null, u.thoughts), '另有思考 token 4，未计入输出')
    assert.equal(llmGeminiThoughtNote('流式响应未包含 usage 数据', 4), '流式响应未包含 usage 数据；另有思考 token 4，未计入输出')
    assert.equal(llmGeminiUsage({ usageMetadata: { promptTokenCount: 0, candidatesTokenCount: 0, thoughtsTokenCount: 0 } }).thoughts, null)
  })

  it('认 snake_case，跳过 thought 文本', () => {
    const data = {
      candidates: [{ content: { parts: [{ text: 'secret', thought: true }, { text: 'Hi' }] } }],
      usage_metadata: { prompt_token_count: 3, candidates_token_count: 1 },
      model_version: 'gemini-2.5-flash',
    }
    assert.deepEqual(llmGeminiUsage(data), { inTok: 3, outTok: 1, model: 'gemini-2.5-flash', thoughts: null })
    assert.equal(llmGeminiDeltaText(data), 'Hi')
  })

  it('vendor 与 models 前缀不算偷换，lite 后缀仍算不一致', () => {
    assert.equal(llmGeminiModelsMatch('google/gemini-2.5-flash', 'models/gemini-2.5-flash'), true)
    assert.equal(llmGeminiModelsMatch('google/gemini-2.5-flash', 'google/gemini-2.5-flash'), true)
    assert.equal(llmGeminiModelsMatch('google/gemini-2.5-flash', 'models/google/gemini-2.5-flash'), true)
    assert.equal(llmGeminiModelsMatch('Google/Gemini-2.5-Flash', 'gemini-2.5-flash'), true)
    assert.equal(llmGeminiModelsMatch('gemini-2.5-pro', 'gemini-2.0-flash'), false)
    assert.equal(llmGeminiModelsMatch('gemini-2.5-flash', 'gemini-2.5-flash-lite'), false)
    assert.equal(llmGeminiModelsMatch('gemini-2.5-flash', 'google/gemini-2.5-flash-lite'), false)
  })
})

describe('协议归约', () => {
  it('Anthropic 与 Chat 二义时，目标不在其中才回落 Anthropic', () => {
    assert.equal(llmPickPromptSource(['anthropic', 'openai_chat'], 'openai_chat'), 'openai_chat')
    assert.equal(llmPickPromptSource(['anthropic', 'openai_chat'], 'gemini'), 'anthropic')
  })

  it('候选里没有 Anthropic 时不回落成 Anthropic', () => {
    assert.equal(llmPickPromptSource(['gemini', 'openai_responses'], 'anthropic'), 'gemini')
    assert.equal(llmPickPromptSource(['gemini', 'openai_responses'], 'openai_chat'), 'gemini')
    assert.equal(llmPickPromptSource(['gemini', 'openai_responses'], 'openai_responses'), 'openai_responses')
    assert.equal(llmPickPromptSource([], 'anthropic'), null)
  })
})
