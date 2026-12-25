'use strict';

/**
 * Multi-Protocol AI Engine for com.111330.aippt (AI一键生成可编辑PPT演示工坊).
 *
 * Supported protocols (non-stream + SSE/NDJSON streaming + model discovery + connectivity probe):
 *  1. openai-chat       POST {baseUrl}/chat/completions   GET {baseUrl}/models
 *  2. openai-responses  POST {baseUrl}/responses          GET {baseUrl}/models
 *  3. anthropic         POST {baseUrl}/messages           GET {baseUrl}/models
 *  4. gemini            POST {baseUrl}/models/{m}:generateContent | :streamGenerateContent?alt=sse
 *  5. ollama            POST {baseUrl}/api/chat           GET {baseUrl}/api/tags
 *
 * High-level PPT workflows:
 *  - generateOutline()       Streaming slide deck outline & content generation
 *  - generateSpeakerNotes()  Generate concise presenter notes for a slide or whole deck
 *  - polishSlide()           Single-slide AI polish / rewrite / expand / condense
 */

const http = require('http');
const https = require('https');
const { URL } = require('url');

const PROTOCOLS = [
  { id: 'openai-chat', label: 'OpenAI Chat Completions (/v1/chat/completions)' },
  { id: 'openai-responses', label: 'OpenAI Responses API (/v1/responses)' },
  { id: 'anthropic', label: 'Anthropic Claude Messages (/v1/messages)' },
  { id: 'gemini', label: 'Google Gemini API (/v1beta/models/...)' },
  { id: 'ollama', label: 'Ollama Native (/api/chat · /api/tags)' }
];

const AI_PRESETS = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai-chat',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKeyPlaceholder: 'sk-...',
    modelsHint: ['deepseek-chat', 'deepseek-reasoner']
  },
  {
    id: 'qwen',
    name: '通义千问 (DashScope)',
    protocol: 'openai-chat',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    apiKeyPlaceholder: 'sk-...',
    modelsHint: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwen2.5-72b-instruct']
  },
  {
    id: 'doubao',
    name: '豆包 · 火山方舟 (Ark)',
    protocol: 'openai-chat',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    model: 'doubao-1-5-pro-32k-250115',
    apiKeyPlaceholder: '填写火山方舟 API Key',
    modelsHint: ['doubao-1-5-pro-32k-250115', 'doubao-seed-1-6-250615']
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    protocol: 'openai-chat',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-plus',
    apiKeyPlaceholder: '填写智谱 API Key',
    modelsHint: ['glm-4-plus', 'glm-4-flash', 'glm-4-air']
  },
  {
    id: 'kimi',
    name: 'Kimi (Moonshot)',
    protocol: 'openai-chat',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'kimi-k2-0711-preview',
    apiKeyPlaceholder: 'sk-...',
    modelsHint: ['kimi-k2-0711-preview', 'moonshot-v1-32k', 'moonshot-v1-8k']
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow 硅基流动',
    protocol: 'openai-chat',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'deepseek-ai/DeepSeek-V3',
    apiKeyPlaceholder: 'sk-...',
    modelsHint: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct', 'deepseek-ai/DeepSeek-R1']
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai-chat',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o',
    apiKeyPlaceholder: 'sk-...',
    modelsHint: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'o4-mini']
  },
  {
    id: 'openai-responses',
    name: 'OpenAI Responses',
    protocol: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1',
    apiKeyPlaceholder: 'sk-...',
    modelsHint: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'o4-mini']
  },
  {
    id: 'claude',
    name: 'Claude (Anthropic)',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-20250514',
    apiKeyPlaceholder: 'sk-ant-...',
    modelsHint: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219', 'claude-3-5-haiku-20241022']
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
    apiKeyPlaceholder: 'AIza...',
    modelsHint: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash']
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai-chat',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.5-flash',
    apiKeyPlaceholder: 'sk-or-...',
    extraHeaders: { 'HTTP-Referer': 'https://111330.com', 'X-Title': 'AI PPT Studio' },
    modelsHint: ['google/gemini-2.5-flash', 'anthropic/claude-sonnet-4', 'openai/gpt-4o', 'deepseek/deepseek-chat']
  },
  {
    id: 'groq',
    name: 'Groq',
    protocol: 'openai-chat',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    apiKeyPlaceholder: 'gsk_...',
    modelsHint: ['llama-3.3-70b-versatile', 'meta-llama/llama-4-scout-17b-16e-instruct']
  },
  {
    id: 'stepfun',
    name: '阶跃星辰 (StepFun)',
    protocol: 'openai-chat',
    baseUrl: 'https://api.stepfun.com/v1',
    model: 'step-2-mini',
    apiKeyPlaceholder: '填写 StepFun API Key',
    modelsHint: ['step-2-mini', 'step-1-32k']
  },
  {
    id: 'minimax',
    name: 'MiniMax 海螺',
    protocol: 'openai-chat',
    baseUrl: 'https://api.minimax.chat/v1',
    model: 'MiniMax-Text-01',
    apiKeyPlaceholder: '填写 MiniMax API Key',
    modelsHint: ['MiniMax-Text-01', 'abab6.5s-chat']
  },
  {
    id: 'lmstudio',
    name: 'LM Studio (本地)',
    protocol: 'openai-chat',
    baseUrl: 'http://127.0.0.1:1234/v1',
    model: 'local-model',
    apiKeyPlaceholder: '本地可留空 (lm-studio)',
    modelsHint: ['local-model']
  },
  {
    id: 'ollama',
    name: 'Ollama (本地)',
    protocol: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    model: 'qwen2.5:14b',
    apiKeyPlaceholder: '本地通常无需填写',
    modelsHint: ['qwen2.5:14b', 'deepseek-r1:14b', 'llama3.3:latest']
  },
  {
    id: 'custom',
    name: '自定义兼容接口',
    protocol: 'openai-chat',
    baseUrl: 'https://api.example.com/v1',
    model: 'gpt-4o',
    apiKeyPlaceholder: '填写 API Key',
    modelsHint: []
  }
];

function createProfileFromPreset(presetId, overrides = {}) {
  const preset = AI_PRESETS.find((p) => p.id === presetId) || AI_PRESETS[0];
  return {
    id: overrides.id || `prof_${preset.id}_${Date.now().toString(36)}`,
    presetId: preset.id,
    name: overrides.name || preset.name,
    protocol: overrides.protocol || preset.protocol,
    baseUrl: overrides.baseUrl || preset.baseUrl,
    apiKey: overrides.apiKey !== undefined ? String(overrides.apiKey) : '',
    model: overrides.model || preset.model,
    temperature: overrides.temperature !== undefined ? Number(overrides.temperature) : 0.65,
    maxTokens: overrides.maxTokens !== undefined ? Number(overrides.maxTokens) : 4096,
    anthropicVersion: overrides.anthropicVersion || '2023-06-01',
    extraHeaders: Object.assign({}, preset.extraHeaders || {}, overrides.extraHeaders || {})
  };
}

function sanitizeProfileForLog(profile) {
  if (!profile || typeof profile !== 'object') return {};
  return {
    id: profile.id || '',
    name: profile.name || '',
    protocol: profile.protocol || '',
    baseUrl: profile.baseUrl || '',
    model: profile.model || '',
    hasApiKey: !!String(profile.apiKey || '').trim()
  };
}

function stripTrailingSlash(u) {
  return String(u || '').trim().replace(/\/+$/, '');
}

function buildEndpointUrl(profile, kind, stream = false) {
  const protocol = String((profile && profile.protocol) || 'openai-chat').trim();
  const base = stripTrailingSlash((profile && profile.baseUrl) || '');
  if (!base) throw new Error('请先配置接口地址 (Base URL)');

  if (protocol === 'openai-chat') {
    if (kind === 'models') return base.endsWith('/models') ? base : `${base}/models`;
    return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  }

  if (protocol === 'openai-responses') {
    if (kind === 'models') return base.endsWith('/models') ? base : `${base}/models`;
    return base.endsWith('/responses') ? base : `${base}/responses`;
  }

  if (protocol === 'anthropic') {
    if (kind === 'models') return base.endsWith('/models') ? base : `${base}/models`;
    return base.endsWith('/messages') ? base : `${base}/messages`;
  }

  if (protocol === 'gemini') {
    const key = encodeURIComponent(String(profile.apiKey || '').trim());
    if (kind === 'models') {
      const url = base.endsWith('/models') ? base : `${base}/models`;
      return key ? `${url}?key=${key}` : url;
    }
    const model = encodeURIComponent(String(profile.model || 'gemini-2.5-flash').replace(/^models\//, ''));
    const action = stream ? 'streamGenerateContent' : 'generateContent';
    const qs = [];
    if (stream) qs.push('alt=sse');
    if (key) qs.push(`key=${key}`);
    return `${base}/models/${model}:${action}${qs.length ? '?' + qs.join('&') : ''}`;
  }

  if (protocol === 'ollama') {
    const root = base.replace(/\/api(?:\/chat|\/tags)?$/i, '');
    if (kind === 'models') return `${root}/api/tags`;
    return `${root}/api/chat`;
  }

  throw new Error(`不支持的 AI 协议: ${protocol}`);
}

function buildProtocolRequest(profile, options = {}) {
  const protocol = String((profile && profile.protocol) || 'openai-chat').trim();
  const stream = !!options.stream;
  const temperature = options.temperature !== undefined
    ? Number(options.temperature)
    : (Number.isFinite(Number(profile.temperature)) ? Number(profile.temperature) : 0.65);
  const maxTokens = options.maxTokens !== undefined
    ? Number(options.maxTokens)
    : (Number(profile.maxTokens) || 4096);
  const system = String(options.system || '').trim();
  const rawMessages = Array.isArray(options.messages) ? options.messages : [];
  const apiKey = String((profile && profile.apiKey) || '').trim();

  const normalizedMsgs = rawMessages.map((m) => ({
    role: m.role || 'user',
    text: String(m.content || m.text || '')
  }));

  const url = buildEndpointUrl(profile, 'chat', stream);
  const headers = Object.assign({ 'Content-Type': 'application/json' }, (profile && profile.extraHeaders) || {});

  if (protocol === 'openai-chat') {
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const msgs = [];
    if (system) msgs.push({ role: 'system', content: system });
    for (const m of normalizedMsgs) msgs.push({ role: m.role, content: m.text });
    return {
      url,
      method: 'POST',
      headers,
      body: {
        model: profile.model,
        messages: msgs,
        temperature,
        max_tokens: maxTokens,
        stream
      },
      protocol,
      stream
    };
  }

  if (protocol === 'openai-responses') {
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const input = normalizedMsgs.map((m) => ({
      role: m.role,
      content: [{ type: m.role === 'assistant' ? 'output_text' : 'input_text', text: m.text }]
    }));
    const body = {
      model: profile.model,
      input,
      temperature,
      max_output_tokens: maxTokens,
      stream
    };
    if (system) body.instructions = system;
    return { url, method: 'POST', headers, body, protocol, stream };
  }

  if (protocol === 'anthropic') {
    if (apiKey) headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = (profile && profile.anthropicVersion) || '2023-06-01';
    const msgs = normalizedMsgs
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.text }));
    const body = {
      model: profile.model,
      max_tokens: maxTokens,
      temperature,
      stream,
      messages: msgs
    };
    if (system) body.system = system;
    return { url, method: 'POST', headers, body, protocol, stream };
  }

  if (protocol === 'gemini') {
    if (apiKey) headers['x-goog-api-key'] = apiKey;
    const contents = normalizedMsgs
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }]
      }));
    const body = {
      contents,
      generationConfig: {
        temperature,
        maxOutputTokens: maxTokens
      }
    };
    if (system) {
      body.systemInstruction = { parts: [{ text: system }] };
    }
    return { url, method: 'POST', headers, body, protocol, stream };
  }

  if (protocol === 'ollama') {
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const msgs = [];
    if (system) msgs.push({ role: 'system', content: system });
    for (const m of normalizedMsgs) msgs.push({ role: m.role, content: m.text });
    return {
      url,
      method: 'POST',
      headers,
      body: {
        model: profile.model,
        messages: msgs,
        stream,
        options: {
          temperature,
          num_predict: maxTokens
        }
      },
      protocol,
      stream
    };
  }

  throw new Error(`不支持的 AI 协议: ${protocol}`);
}

function extractStreamDelta(protocol, eventObj) {
  if (!eventObj || typeof eventObj !== 'object') return { text: '', reasoning: '', done: false };

  if (protocol === 'openai-chat') {
    const choice = eventObj.choices && eventObj.choices[0];
    if (!choice) return { text: '', reasoning: '', done: false };
    const delta = choice.delta || {};
    return {
      text: typeof delta.content === 'string' ? delta.content : '',
      reasoning: typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '',
      done: !!choice.finish_reason
    };
  }

  if (protocol === 'openai-responses') {
    if (eventObj.type === 'response.output_text.delta') {
      return { text: String(eventObj.delta || ''), reasoning: '', done: false };
    }
    if (eventObj.type === 'response.completed' || eventObj.type === 'response.done') {
      return { text: '', reasoning: '', done: true };
    }
    if (typeof eventObj.delta === 'string' && !eventObj.type) {
      return { text: eventObj.delta, reasoning: '', done: false };
    }
    return { text: '', reasoning: '', done: false };
  }

  if (protocol === 'anthropic') {
    if (eventObj.type === 'content_block_delta' && eventObj.delta) {
      if (eventObj.delta.type === 'text_delta') {
        return { text: String(eventObj.delta.text || ''), reasoning: '', done: false };
      }
      if (eventObj.delta.type === 'thinking_delta') {
        return { text: '', reasoning: String(eventObj.delta.thinking || ''), done: false };
      }
    }
    if (eventObj.type === 'message_stop') return { text: '', reasoning: '', done: true };
    return { text: '', reasoning: '', done: false };
  }

  if (protocol === 'gemini') {
    const cand = eventObj.candidates && eventObj.candidates[0];
    const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
    const text = parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('');
    return { text, reasoning: '', done: false };
  }

  if (protocol === 'ollama') {
    const text = eventObj.message && typeof eventObj.message.content === 'string'
      ? eventObj.message.content
      : (typeof eventObj.response === 'string' ? eventObj.response : '');
    return { text, reasoning: '', done: !!eventObj.done };
  }

  return { text: '', reasoning: '', done: false };
}

function extractNonStreamText(protocol, json) {
  if (!json || typeof json !== 'object') return '';

  if (protocol === 'openai-chat') {
    const msg = json.choices && json.choices[0] && json.choices[0].message;
    if (!msg) return '';
    if (typeof msg.content === 'string') return msg.content;
    if (Array.isArray(msg.content)) {
      return msg.content.map((p) => (typeof p === 'string' ? p : (p.text || ''))).join('');
    }
    return '';
  }

  if (protocol === 'openai-responses') {
    if (typeof json.output_text === 'string' && json.output_text) return json.output_text;
    if (Array.isArray(json.output)) {
      const chunks = [];
      for (const item of json.output) {
        if (typeof item.text === 'string') chunks.push(item.text);
        if (Array.isArray(item.content)) {
          for (const c of item.content) {
            if (typeof c.text === 'string') chunks.push(c.text);
          }
        }
      }
      return chunks.join('');
    }
    return '';
  }

  if (protocol === 'anthropic') {
    if (Array.isArray(json.content)) {
      return json.content.filter((b) => b && b.type === 'text').map((b) => b.text || '').join('');
    }
    return '';
  }

  if (protocol === 'gemini') {
    const cand = json.candidates && json.candidates[0];
    const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
    return parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('');
  }

  if (protocol === 'ollama') {
    if (json.message && typeof json.message.content === 'string') return json.message.content;
    if (typeof json.response === 'string') return json.response;
    return '';
  }

  return '';
}

function rawHttpRequest({ url, method = 'GET', headers = {}, body = null, timeoutMs = 120000, signal = null, onResponse }) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (e) {
      reject(new Error(`接口 URL 无效: ${url}`));
      return;
    }

    if (signal && signal.aborted) {
      const err = new Error('请求已取消');
      err.code = 'ABORTED';
      reject(err);
      return;
    }

    const client = parsed.protocol === 'https:' ? https : http;
    const payload = body !== null && body !== undefined
      ? (Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8'))
      : null;

    const reqHeaders = Object.assign({}, headers);
    if (payload) reqHeaders['Content-Length'] = Buffer.byteLength(payload);

    let settled = false;
    const done = (fn, val) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      fn(val);
    };

    const req = client.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: `${parsed.pathname}${parsed.search}`,
      method,
      headers: reqHeaders
    }, (res) => {
      const status = res.statusCode || 0;
      if (status < 200 || status >= 300) {
        let errText = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { if (errText.length < 16384) errText += c; });
        res.on('end', () => {
          let detail = errText.trim();
          try {
            const parsedErr = JSON.parse(errText);
            detail = (parsedErr.error && (parsedErr.error.message || parsedErr.error.type))
              || parsedErr.message || detail;
          } catch (_) { /* keep raw */ }
          const err = new Error(`AI 接口返回 HTTP ${status}: ${String(detail || '未知错误').slice(0, 320)}`);
          err.statusCode = status;
          done(reject, err);
        });
        res.on('error', (e) => done(reject, e));
        return;
      }

      if (typeof onResponse === 'function') {
        Promise.resolve(onResponse(res))
          .then((result) => done(resolve, result))
          .catch((err) => done(reject, err));
        return;
      }

      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => done(resolve, { status, headers: res.headers, body: data }));
      res.on('error', (e) => done(reject, e));
    });

    const onAbort = () => {
      try { req.destroy(); } catch (_) { /* ignore */ }
      const err = new Error('AI 请求已手动取消');
      err.code = 'ABORTED';
      done(reject, err);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const timer = timeoutMs > 0 ? setTimeout(() => {
      try { req.destroy(); } catch (_) { /* ignore */ }
      const err = new Error(`AI 请求超时（超过 ${Math.round(timeoutMs / 1000)} 秒）`);
      err.code = 'TIMEOUT';
      done(reject, err);
    }, timeoutMs) : null;

    req.on('error', (e) => {
      if (settled) return;
      done(reject, new Error(`无法连接 AI 接口 (${parsed.host}): ${e.message}`));
    });

    if (payload) req.write(payload);
    req.end();
  });
}

async function chatCompletion(profile, options = {}) {
  const reqSpec = buildProtocolRequest(profile, options);
  const timeoutMs = options.timeoutMs !== undefined ? options.timeoutMs : 180000;
  const onChunk = typeof options.onChunk === 'function' ? options.onChunk : null;

  if (!reqSpec.stream) {
    const res = await rawHttpRequest({
      url: reqSpec.url,
      method: reqSpec.method,
      headers: reqSpec.headers,
      body: reqSpec.body,
      timeoutMs,
      signal: options.signal
    });
    let parsed;
    try {
      parsed = JSON.parse(res.body);
    } catch (e) {
      throw new Error(`AI 返回了非 JSON 数据: ${String(res.body || '').slice(0, 200)}`);
    }
    const text = extractNonStreamText(reqSpec.protocol, parsed);
    if (onChunk && text) onChunk(text, { fullText: text, protocol: reqSpec.protocol });
    return { text, reasoning: '', raw: parsed, protocol: reqSpec.protocol };
  }

  return rawHttpRequest({
    url: reqSpec.url,
    method: reqSpec.method,
    headers: reqSpec.headers,
    body: reqSpec.body,
    timeoutMs,
    signal: options.signal,
    onResponse(res) {
      return new Promise((resolve, reject) => {
        let buffer = '';
        let fullText = '';
        let fullReasoning = '';
        const isNdjson = reqSpec.protocol === 'ollama';

        const processLine = (rawLine) => {
          const line = rawLine.trim();
          if (!line) return;
          if (!isNdjson) {
            if (line.startsWith(':') || line.startsWith('event:')) return;
            if (!line.startsWith('data:')) return;
            const dataStr = line.slice(5).trim();
            if (!dataStr || dataStr === '[DONE]') return;
            try {
              const obj = JSON.parse(dataStr);
              const d = extractStreamDelta(reqSpec.protocol, obj);
              if (d.reasoning) fullReasoning += d.reasoning;
              if (d.text) {
                fullText += d.text;
                if (onChunk) onChunk(d.text, { fullText, reasoning: fullReasoning, protocol: reqSpec.protocol });
              }
            } catch (_) { /* ignore partial SSE chunk */ }
          } else {
            try {
              const obj = JSON.parse(line);
              const d = extractStreamDelta('ollama', obj);
              if (d.text) {
                fullText += d.text;
                if (onChunk) onChunk(d.text, { fullText, reasoning: fullReasoning, protocol: 'ollama' });
              }
            } catch (_) { /* ignore malformed line */ }
          }
        };

        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buffer += chunk;
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop();
          for (const l of lines) processLine(l);
        });
        res.on('end', () => {
          if (buffer.trim()) processLine(buffer);
          if (!fullText && buffer.trim().startsWith('{')) {
            try {
              const fallbackObj = JSON.parse(buffer.trim());
              const t = extractNonStreamText(reqSpec.protocol, fallbackObj);
              if (t) {
                fullText = t;
                if (onChunk) onChunk(t, { fullText, reasoning: fullReasoning, protocol: reqSpec.protocol });
              }
            } catch (_) { /* ignore */ }
          }
          resolve({ text: fullText, reasoning: fullReasoning, protocol: reqSpec.protocol });
        });
        res.on('error', reject);
      });
    }
  });
}

async function fetchModels(profile, options = {}) {
  const protocol = String((profile && profile.protocol) || 'openai-chat').trim();
  const url = buildEndpointUrl(profile, 'models', false);
  const apiKey = String((profile && profile.apiKey) || '').trim();
  const headers = Object.assign({}, (profile && profile.extraHeaders) || {});

  if (protocol === 'openai-chat' || protocol === 'openai-responses' || protocol === 'ollama') {
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  } else if (protocol === 'anthropic') {
    if (apiKey) headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = (profile && profile.anthropicVersion) || '2023-06-01';
  } else if (protocol === 'gemini') {
    if (apiKey) headers['x-goog-api-key'] = apiKey;
  }

  const res = await rawHttpRequest({
    url,
    method: 'GET',
    headers,
    timeoutMs: options.timeoutMs || 20000,
    signal: options.signal
  });

  const json = JSON.parse(res.body || '{}');
  let models = [];
  if (protocol === 'ollama') {
    models = (Array.isArray(json.models) ? json.models : []).map((m) => m.name || m.model).filter(Boolean);
  } else if (protocol === 'gemini') {
    models = (Array.isArray(json.models) ? json.models : [])
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter(Boolean);
  } else {
    const list = Array.isArray(json.data) ? json.data : (Array.isArray(json.models) ? json.models : []);
    models = list.map((m) => (typeof m === 'string' ? m : (m.id || m.name))).filter(Boolean);
  }
  return Array.from(new Set(models)).sort();
}

async function testConnection(profile, options = {}) {
  const start = Date.now();
  const res = await chatCompletion(profile, {
    system: 'You are a connectivity probe. Reply with OK.',
    messages: [{ role: 'user', content: 'Reply with OK' }],
    stream: options.stream === true,
    maxTokens: 32,
    temperature: 0,
    timeoutMs: options.timeoutMs || 25000,
    signal: options.signal
  });
  return {
    ok: true,
    latencyMs: Date.now() - start,
    protocol: res.protocol,
    model: profile.model,
    reply: String(res.text || '').trim().slice(0, 120)
  };
}

function extractJsonFromAiText(rawText) {
  let text = String(rawText || '').trim();
  if (!text) throw new Error('AI 返回内容为空');

  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && fence[1]) {
    text = fence[1].trim();
  }

  try {
    return JSON.parse(text);
  } catch (_) {
    const firstObj = text.indexOf('{');
    const firstArr = text.indexOf('[');
    let start = -1;
    let end = -1;
    if (firstArr >= 0 && (firstObj < 0 || firstArr < firstObj)) {
      start = firstArr;
      end = text.lastIndexOf(']');
    } else if (firstObj >= 0) {
      start = firstObj;
      end = text.lastIndexOf('}');
    }
    if (start >= 0 && end > start) {
      const candidate = text.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(candidate);
    }
    throw new Error('无法从 AI 响应中解析有效 JSON 结构');
  }
}

// ---------------- High-Level PPT AI Workflows ----------------

const OUTLINE_SYSTEM_PROMPT = [
  '你是一名世界顶级的商业演示设计师与麦肯锡咨询顾问，擅长把主题、Markdown 笔记或文档提炼成高密度、视觉丰富、结构清晰的演示文稿 JSON。',
  '你必须只输出严格合法的 JSON（不要添加解释文字），结构如下：',
  '{',
  '  "title": "演示主标题",',
  '  "subtitle": "副标题 / 核心价值主张",',
  '  "author": "汇报人或机构",',
  '  "slides": [',
  '    {',
  '      "layout": "cover | toc | compare | cards | kpi | timeline | table | closing",',
  '      "title": "本页核心标题（简短有力，≤18字）",',
  '      "subtitle": "本页副标题或引导语",',
  '      "tag": "章节标签（如 01 / 战略洞察）",',
  '      "bullets": ["要点1", "要点2", "要点3"],',
  '      "cards": [{"title": "卡片标题", "body": "卡片说明", "badge": "01"}],',
  '      "compare": {"leftTitle": "左栏标题", "leftItems": ["要点A"], "rightTitle": "右栏标题", "rightItems": ["要点B"]},',
  '      "kpis": [{"value": "98.6%", "label": "指标名称", "delta": "+12.4% 同比"}],',
  '      "timeline": [{"time": "Q1 2026", "title": "阶段标题", "desc": "关键交付物"}],',
  '      "table": {"headers": ["维度", "方案A", "方案B"], "rows": [["成本", "低", "中"]]},',
  '      "notes": "演讲者口播备注（60-120字，自然口语化）"',
  '    }',
  '  ]',
  '}',
  '排版要求：',
  '1. 第 1 页必须用 cover，第 2 页优先用 toc，最后一页用 closing。',
  '2. 中间页充分混搭 cards（3卡片要点）、compare（双栏对比）、kpi（3-4个数据指标看板）、timeline（3-4步时间轴）、table（结构化对比表），避免连续两页用相同版式！',
  '3. 每页内容精炼有洞察力，每条要点控制在 12-28 字，不要写大段散文。',
  '4. 每一页都必须提供高质量的 notes 演讲备注。'
].join('\n');

async function generateOutline(profile, params = {}, options = {}) {
  const topic = String(params.topic || '').trim();
  const sourceText = String(params.sourceText || '').trim();
  if (!topic && !sourceText) throw new Error('请输入 PPT 主题或粘贴大纲/文档内容');

  const slideCount = Math.max(4, Math.min(24, Number(params.slideCount) || 8));
  const tone = String(params.tone || '专业商务').trim();
  const audience = String(params.audience || '管理层与客户').trim();
  const language = String(params.language || '中文').trim();
  const includeNotes = params.includeNotes !== false;

  const userLines = [
    `请生成一份 ${slideCount} 页左右的完整演示文稿 JSON。`,
    `语言：${language}；风格基调：${tone}；目标受众：${audience}；${includeNotes ? '每页附带演讲备注 notes' : 'notes 可留简短要点'}。`
  ];
  if (topic) userLines.push(`\n【演示主题】\n${topic}`);
  if (sourceText) userLines.push(`\n【参考素材 / Markdown / 文档正文】\n${sourceText.slice(0, 18000)}`);

  const res = await chatCompletion(profile, {
    system: OUTLINE_SYSTEM_PROMPT,
    messages: [{ role: 'user', content: userLines.join('\n') }],
    stream: options.stream !== false,
    temperature: options.temperature !== undefined ? options.temperature : 0.65,
    maxTokens: options.maxTokens || 6000,
    timeoutMs: options.timeoutMs || 180000,
    signal: options.signal,
    onChunk: options.onChunk
  });

  const parsed = extractJsonFromAiText(res.text);
  return {
    rawText: res.text,
    reasoning: res.reasoning || '',
    protocol: res.protocol,
    outline: parsed
  };
}

async function generateSpeakerNotes(profile, slide, deckContext = {}, options = {}) {
  if (!slide || typeof slide !== 'object') throw new Error('缺少幻灯片数据');
  const system = '你是一名资深 TED 演讲教练。请为给定幻灯片撰写自然、流畅、有感染力的演讲者口播备注（80-160字），直接输出纯文本口播稿，不要输出 Markdown 标题或多余解释。';
  const prompt = [
    deckContext.title ? `演示总标题：${deckContext.title}` : '',
    `当前页版式：${slide.layout || 'cards'}`,
    `当前页标题：${slide.title || ''}`,
    slide.subtitle ? `副标题：${slide.subtitle}` : '',
    `页面内容 JSON：${JSON.stringify({
      bullets: slide.bullets,
      cards: slide.cards,
      compare: slide.compare,
      kpis: slide.kpis,
      timeline: slide.timeline,
      table: slide.table
    })}`
  ].filter(Boolean).join('\n');

  const res = await chatCompletion(profile, {
    system,
    messages: [{ role: 'user', content: prompt }],
    stream: options.stream === true,
    temperature: 0.7,
    maxTokens: 600,
    timeoutMs: options.timeoutMs || 60000,
    signal: options.signal,
    onChunk: options.onChunk
  });

  return {
    notes: String(res.text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim(),
    protocol: res.protocol
  };
}

async function polishSlide(profile, slide, instruction = '优化表达，使其更专业、精炼、有说服力', options = {}) {
  if (!slide || typeof slide !== 'object') throw new Error('缺少幻灯片数据');
  const system = [
    '你是一名顶级 PPT 视觉与文案总监。根据用户的润色/改写要求优化单页幻灯片内容。',
    '只输出严格合法的 JSON 对象，保留并优化该页的 layout、title、subtitle、tag、bullets、cards、compare、kpis、timeline、table、notes 字段。不要输出任何额外说明。'
  ].join('\n');

  const prompt = [
    `【润色要求】${String(instruction || '优化表达使其更专业有力').trim()}`,
    `【当前幻灯片 JSON】\n${JSON.stringify(slide, null, 2)}`
  ].join('\n\n');

  const res = await chatCompletion(profile, {
    system,
    messages: [{ role: 'user', content: prompt }],
    stream: options.stream === true,
    temperature: 0.6,
    maxTokens: 2048,
    timeoutMs: options.timeoutMs || 90000,
    signal: options.signal,
    onChunk: options.onChunk
  });

  const parsed = extractJsonFromAiText(res.text);
  return {
    slide: parsed,
    rawText: res.text,
    protocol: res.protocol
  };
}

module.exports = {
  PROTOCOLS,
  AI_PRESETS,
  OUTLINE_SYSTEM_PROMPT,
  createProfileFromPreset,
  sanitizeProfileForLog,
  buildEndpointUrl,
  buildProtocolRequest,
  extractStreamDelta,
  extractNonStreamText,
  chatCompletion,
  fetchModels,
  testConnection,
  extractJsonFromAiText,
  generateOutline,
  generateSpeakerNotes,
  polishSlide
};
