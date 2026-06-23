import { getDb } from './db.js';
import { tryDecrypt, getStoreKey } from './crypto.js';

const PROVIDER_CONFIGS = {
  deepseek: {
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
  },
  qwen: {
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
  },
  glm: {
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-plus',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
  },
};

// 按 2.5 节限流参数（每分钟上限，每秒上限）
const RATE_LIMITS = {
  deepseek:  { rpm: 30, rps: 3 },
  openai:    { rpm: 500, rps: 8 },
  qwen:      { rpm: 100, rps: 2 },
  glm:       { rpm: 30, rps: 3 },
  custom:    { rpm: 10, rps: 1 },
};

// 按 2.4 节 Token 计费字段映射
const TOKEN_PATHS = {
  deepseek: { input: 'usage.input_tokens', output: 'usage.output_tokens' },
  openai:   { input: 'usage.prompt_tokens', output: 'usage.completion_tokens' },
  qwen:     { input: 'usage.input_tokens', output: 'usage.output_tokens' },
  glm:      { input: 'usage.prompt_tokens', output: 'usage.completion_tokens' },
  custom:   { input: 'usage.prompt_tokens', output: 'usage.completion_tokens' },
};

// 限流状态
const rateState = {
  tokens: 0,        // 当前可用 token（秒级）
  lastRefill: 0,
  rpmTokens: 0,
  rpmRefill: 0,
};

function getValue(obj, path) {
  return path.split('.').reduce((acc, key) => (acc && acc[key] !== undefined ? acc[key] : 0), obj);
}

// 限流等待
async function waitForRateLimit(providerId) {
  const limits = RATE_LIMITS[providerId] || RATE_LIMITS.custom;
  const now = Date.now();

  // 秒级 refill
  if (!rateState.lastRefill) rateState.lastRefill = now;
  const elapsedSec = (now - rateState.lastRefill) / 1000;
  rateState.tokens = Math.min(limits.rps, rateState.tokens + elapsedSec * limits.rps);
  rateState.lastRefill = now;

  // 分钟级 refill
  if (!rateState.rpmRefill) rateState.rpmRefill = now;
  const elapsedMin = (now - rateState.rpmRefill) / 60000;
  rateState.rpmTokens = Math.min(limits.rpm, rateState.rpmTokens + elapsedMin * limits.rpm);
  rateState.rpmRefill = now;

  if (rateState.tokens < 1 || rateState.rpmTokens < 1) {
    // 需等待——保守取 1 秒
    await new Promise(r => setTimeout(r, 1000));
    return waitForRateLimit(providerId);
  }

  rateState.tokens -= 1;
  rateState.rpmTokens -= 1;
}

// 从 app_config 读取当前厂商配置
function loadProviderConfig(db) {
  const configs = {};
  const rows = db.prepare('SELECT key, value FROM app_config').all();
  for (const row of rows) configs[row.key] = row.value;

  const providerId = configs.llm_provider || 'deepseek';
  const model = configs.llm_model || PROVIDER_CONFIGS[providerId]?.model || 'deepseek-chat';
  let baseUrl = configs.llm_base_url || PROVIDER_CONFIGS[providerId]?.baseUrl || '';
  if (baseUrl && !baseUrl.endsWith('/v1/chat/completions') && !baseUrl.includes('/chat/completions')) {
    baseUrl = baseUrl.replace(/\/+$/, '') + '/v1/chat/completions';
  }
  const apiKeyEncrypted = configs.llm_api_key || '';
  const authType = configs.custom_auth_type || 'bearer';

  return { providerId, model, baseUrl, apiKeyEncrypted, authType };
}

export async function chat(messages, options = {}) {
  const db = getDb();
  const { providerId, model, baseUrl, apiKeyEncrypted, authType } = loadProviderConfig(db);

  // ERR_10：Key 为空
  if (!apiKeyEncrypted) {
    const err = new Error('API Key 未配置');
    err.code = 'ERR_10';
    err.httpStatus = 403;
    throw err;
  }

  const key = getStoreKey();
  let apiKey;
  try {
    apiKey = tryDecrypt(apiKeyEncrypted);
  } catch {
    const err = new Error('API Key 加密数据损坏，请在设置中重新保存 API Key');
    err.code = 'ERR_10';
    err.httpStatus = 403;
    throw err;
  }
  const timeout = options.timeout || 45000;

  // 限流等待
  await waitForRateLimit(providerId);

  // 构建请求头
  const headers = { 'Content-Type': 'application/json' };
  if (providerId === 'custom' && authType === 'x-api-key') {
    headers['x-api-key'] = apiKey;
  } else {
    headers['Authorization'] = 'Bearer ' + apiKey;
  }

  // 构建请求体
  const body = {
    model,
    messages,
    temperature: options.temperature ?? 0.7,
    max_tokens: options.max_tokens ?? 2048,
  };
  if (options.enableSearch) {
    if (providerId === 'deepseek') {
      body.enable_search = true;
    } else {
      const err = new Error('联网搜索仅支持 DeepSeek 厂商，请切换后重试');
      err.code = 'ERR_15';
      err.httpStatus = 400;
      throw err;
    }
  }
  const bodyStr = JSON.stringify(body);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  let response;
  try {
    response = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: bodyStr,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    // ERR_44：连通性失败（DNS 解析失败、连接被拒、SSL 握手失败等）
    const e = new Error(`API 连通性失败: ${err.message || err.code || '未知错误'}`);
    e.code = 'ERR_44';
    e.httpStatus = 502;
    throw e;
  } finally {
    clearTimeout(timer);
  }

  // 超时——AbortController 的 signal 会抛出 AbortError，不会走到这里
  // 但如果 fetch 正常返回但耗时太长，由调用方处理

  // ERR_11：401/403
  if (response.status === 401 || response.status === 403) {
    const e = new Error(`Key 无效 (HTTP ${response.status})`);
    e.code = 'ERR_11';
    e.httpStatus = response.status;
    throw e;
  }

  // ERR_13：限流 429
  if (response.status === 429) {
    const e = new Error('请求过于频繁，已限流');
    e.code = 'ERR_13';
    e.httpStatus = 429;
    throw e;
  }

  // 5xx → ERR_44（连通性失败）
  if (response.status >= 500) {
    const e = new Error(`API 服务端错误 (HTTP ${response.status})`);
    e.code = 'ERR_44';
    e.httpStatus = response.status;
    throw e;
  }

  // 其他非 2xx → ERR_44
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const e = new Error(`API 返回异常 (HTTP ${response.status}): ${text.slice(0, 200)}`);
    e.code = 'ERR_44';
    e.httpStatus = response.status;
    throw e;
  }

  let data;
  try {
    data = await response.json();
  } catch {
    const e = new Error('API 响应 JSON 解析失败');
    e.code = 'ERR_44';
    e.httpStatus = 502;
    throw e;
  }

  if (!data.choices || !data.choices[0]) {
    const e = new Error('API 响应缺少 choices 字段');
    e.code = 'ERR_44';
    e.httpStatus = 502;
    throw e;
  }

  const content = data.choices[0].message?.content || '';
  const paths = TOKEN_PATHS[providerId] || TOKEN_PATHS.custom;
  const inputTokens = getValue(data, paths.input);
  const outputTokens = getValue(data, paths.output);

  return { content, inputTokens, outputTokens, model: data.model || model, providerId };
}

// 连通性测试——简化版 chat，用于首次配置验证
export async function testConnection() {
  const result = await chat([{ role: 'user', content: 'ping' }], { max_tokens: 10 });
  return result.content.length > 0;
}

/** 调用视觉识别 API（Doubao Vision）识别图片内容 */
export async function chatWithVision(base64Image, prompt) {
  const db = getDb();
  const configs = {};
  const rows = db.prepare('SELECT key, value FROM app_config').all();
  for (const row of rows) configs[row.key] = row.value;

  const apiKeyEncrypted = configs.vision_api_key || '';
  if (!apiKeyEncrypted) {
    const err = new Error('视觉识别 API Key 未配置');
    err.code = 'ERR_10';
    err.httpStatus = 403;
    throw err;
  }

  const storeKey = getStoreKey();
  // 兼容：新数据为密文，旧数据为明文
  let apiKey;
  try {
    apiKey = tryDecrypt(apiKeyEncrypted);
  } catch {
    apiKey = apiKeyEncrypted;
  }
  const baseUrl = configs.vision_base_url || 'https://ark.cn-beijing.volces.com/api/v3';
  const model = configs.vision_model || 'doubao-1-5-vision-pro-32k-250115';

  // 判断图片格式生成 MIME 前缀
  const mime = base64Image.startsWith('/9j/') ? 'image/jpeg'
    : base64Image.startsWith('iVBOR') ? 'image/png'
    : 'image/jpeg';
  const dataUrl = `data:${mime};base64,${base64Image}`;

  const messages = [
    {
      role: 'user',
      content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } }
      ]
    }
  ];

  const body = JSON.stringify({ model, messages, max_tokens: 2048, temperature: 0.3 });
  const timeout = 60000;

  const response = await fetch(baseUrl.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + apiKey,
    },
    body,
    signal: AbortSignal.timeout(timeout),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const err = new Error(`视觉识别 API 调用失败 (HTTP ${response.status}): ${text.slice(0, 200)}`);
    err.code = 'ERR_44';
    throw err;
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || '';
}
