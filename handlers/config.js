import { getDb } from '../lib/db.js';
import * as auth from '../lib/auth.js';
import { testConnection } from '../lib/llm.js';
import { encrypt, getStoreKey } from '../lib/crypto.js';

const SENSITIVE_KEYS = new Set([
  'deepseek_api_key', 'llm_api_key', 'access_password_hash', 'enterprise_search_api_key',
  'vision_api_key',
]);

const PROVIDERS = [
  { id: 'deepseek', name: 'DeepSeek' },
  { id: 'openai', name: 'OpenAI' },
  { id: 'qwen', name: '通义千问' },
  { id: 'glm', name: '智谱 GLM' },
  { id: 'custom', name: '自定义' },
];

function mask(key, value) {
  if (!SENSITIVE_KEYS.has(key) || !value || value.length <= 8) return value || '';
  return value.slice(0, 4) + '****' + value.slice(-4);
}

/** GET /api/config — 列出全部配置（值脱敏） */
export async function list() {
  const db = getDb();
  const rows = db.prepare('SELECT key, value, value_type FROM app_config ORDER BY key').all();
  return rows.map(r => ({ key: r.key, value: mask(r.key, r.value), value_type: r.value_type }));
}

/** GET /api/config/:key — 获取单个配置 */
export async function get(key) {
  const db = getDb();
  const row = db.prepare('SELECT key, value, value_type FROM app_config WHERE key = ?').get(key);
  if (!row) {
    const err = new Error(`配置项不存在: ${key}`);
    err.code = 'ERR_03';
    err.httpStatus = 404;
    throw err;
  }
  return { key: row.key, value: mask(row.key, row.value), value_type: row.value_type };
}

/** PUT /api/config/:key — 更新单个配置（UPSERT，支持 vision_api_key 加密） */
export async function update(key, body) {
  if (body.value === undefined || body.value === null) {
    const err = new Error('缺少 value 字段');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  let val = String(body.value);
  const valueType = typeof body.value === 'number' ? 'number'
    : typeof body.value === 'boolean' ? 'boolean'
    : 'text';

  // 敏感 Key 自动加密
  if (SENSITIVE_KEYS.has(key) && val) {
    const storeKey = getStoreKey();
    val = encrypt(val, storeKey);
  }

  // UPSERT
  db.prepare(`
    INSERT INTO app_config (key, value, value_type, updated_at)
    VALUES (?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      value_type = excluded.value_type,
      updated_at = datetime('now','localtime')
  `).run(key, val, valueType);
  return { key, value: body.value, value_type: valueType };
}

/** GET /api/config/api-key/status — 查询 API Key 配置状态 */
export async function apiKeyStatus() {
  const db = getDb();
  const row = db.prepare("SELECT value FROM app_config WHERE key = 'llm_api_key'").get();
  const configured = !!(row && row.value);
  const provider = db.prepare("SELECT value FROM app_config WHERE key = 'llm_provider'").get();
  return { configured, provider: provider ? provider.value : 'deepseek' };
}

/** POST /api/config/api-key — 设置 API Key */
export async function setApiKey(body) {
  const apiKey = body.api_key || body.value || '';
  if (!apiKey) {
    const err = new Error('缺少 api_key 字段');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  const key = getStoreKey();
  const encrypted = encrypt(apiKey, key);
  db.prepare("UPDATE app_config SET value = ?, value_type = 'text', updated_at = datetime('now','localtime') WHERE key = 'llm_api_key'").run(encrypted);
  return { ok: true };
}

/** POST /api/config/access-password — 设置/修改密码 */
export async function setAccessPassword(body) {
  const password = body.password;
  if (!password) {
    const err = new Error('缺少 password 字段');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }

  const { hasPassword } = auth.status();
  if (hasPassword) {
    // 修改密码需要旧密码
    if (!body.old_password || !auth.checkPassword(body.old_password)) {
      const err = new Error('旧密码错误');
      err.code = 'ERR_20';
      err.httpStatus = 401;
      throw err;
    }
  }

  auth.setPassword(password);
  return { ok: true };
}

/** POST /api/config/provider/select — 切换 LLM 厂商（连通性验证+切换限流+切换价格表） */
export async function selectProvider(body) {
  const provider = body.provider;
  if (!provider) {
    const err = new Error('缺少 provider 字段');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const validIds = PROVIDERS.map(p => p.id);
  if (!validIds.includes(provider)) {
    const err = new Error(`不支持的厂商，可选: ${validIds.join(', ')}`);
    err.code = 'ERR_02';
    err.httpStatus = 400;
    throw err;
  }

  const db = getDb();

  // 切换前保存旧 Key 到 {旧providerId}_api_key
  const oldProvider = db.prepare("SELECT value FROM app_config WHERE key = 'llm_provider'").get();
  const oldApiKey = db.prepare("SELECT value FROM app_config WHERE key = 'llm_api_key'").get();
  if (oldProvider && oldProvider.value && oldProvider.value !== provider && oldApiKey && oldApiKey.value) {
    const oldKeyConfig = `${oldProvider.value}_api_key`;
    // 使用 INSERT OR REPLACE 确保即使表中的 oldKeyConfig 行不存在也能写入
    const existing = db.prepare('SELECT key FROM app_config WHERE key = ?').get(oldKeyConfig);
    if (existing) {
      db.prepare("UPDATE app_config SET value = ?, value_type = 'text', updated_at = datetime('now','localtime') WHERE key = ?")
        .run(oldApiKey.value, oldKeyConfig);
    } else {
      db.prepare("INSERT INTO app_config (key, value, value_type) VALUES (?, ?, 'text')")
        .run(oldKeyConfig, oldApiKey.value);
    }
  }

  // 1. 写入 provider
  db.prepare("UPDATE app_config SET value = ?, value_type = 'text', updated_at = datetime('now','localtime') WHERE key = 'llm_provider'").run(provider);

  // 2. 切换限流参数（在 llm.js 中通过读取 app_config 动态生效，无需额外操作）

  // 3. 切换价格表
  const pricingMap = {
    deepseek: { input: 2.0, output: 8.0 },
    openai:   { input: 15.0, output: 60.0 },
    qwen:     { input: 2.0, output: 8.0 },
    glm:      { input: 1.0, output: 1.0 },
    custom:   { input: 0, output: 0 },
  };
  const p = pricingMap[provider];
  if (p) {
    db.prepare("UPDATE app_config SET value = ?, value_type = 'number', updated_at = datetime('now','localtime') WHERE key = 'price_input_per_1m'").run(String(p.input));
    db.prepare("UPDATE app_config SET value = ?, value_type = 'number', updated_at = datetime('now','localtime') WHERE key = 'price_output_per_1m'").run(String(p.output));
  }

  // 4. 连通性测试
  let ok = false;
  let error = null;
  try {
    ok = await testConnection();
  } catch (e) {
    error = e.message;
  }

  return { provider, connection_test: ok, error };
}

/** GET /api/config/provider/current — 当前厂商信息 */
export async function currentProvider() {
  const db = getDb();
  const provider = db.prepare("SELECT value FROM app_config WHERE key = 'llm_provider'").get();
  const model = db.prepare("SELECT value FROM app_config WHERE key = 'llm_model'").get();
  const baseUrl = db.prepare("SELECT value FROM app_config WHERE key = 'llm_base_url'").get();
  return {
    provider: provider ? provider.value : 'deepseek',
    model: model ? model.value : '',
    base_url: baseUrl ? baseUrl.value : '',
  };
}

/** POST /api/config/provider/custom — 自定义厂商配置 */
export async function setCustomProvider(body) {
  const { model, base_url, api_key, auth_type } = body;
  if (!model || !base_url) {
    const err = new Error('缺少 model 或 base_url 字段');
    err.code = 'ERR_01';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  db.prepare("UPDATE app_config SET value = ?, value_type = 'text', updated_at = datetime('now','localtime') WHERE key = 'llm_provider'").run('custom');
  db.prepare("UPDATE app_config SET value = ?, value_type = 'text', updated_at = datetime('now','localtime') WHERE key = 'llm_model'").run(model);
  db.prepare("UPDATE app_config SET value = ?, value_type = 'text', updated_at = datetime('now','localtime') WHERE key = 'llm_base_url'").run(base_url);
  if (api_key) {
    const key = getStoreKey();
    const encrypted = encrypt(api_key, key);
    db.prepare("UPDATE app_config SET value = ?, value_type = 'text', updated_at = datetime('now','localtime') WHERE key = 'llm_api_key'").run(encrypted);
  }
  if (auth_type) {
    db.prepare("UPDATE app_config SET value = ?, value_type = 'text', updated_at = datetime('now','localtime') WHERE key = 'custom_auth_type'").run(auth_type);
  }
  return { ok: true };
}

/** GET /api/config/providers — 可选厂商列表 */
export async function listProviders() {
  return PROVIDERS.map(p => ({ id: p.id, name: p.name }));
}

/** GET /api/config/usage-limit — 获取用量限额 */
export async function getUsageLimit() {
  const db = getDb();
  const daily = db.prepare("SELECT value FROM app_config WHERE key = 'daily_limit'").get();
  const monthly = db.prepare("SELECT value FROM app_config WHERE key = 'monthly_limit'").get();
  return {
    daily_limit: daily ? parseFloat(daily.value) || 0 : 0,
    monthly_limit: monthly ? parseFloat(monthly.value) || 0 : 0,
  };
}

/** POST /api/config/usage-limit — 设置用量限额 */
export async function setUsageLimit(body) {
  const { daily_limit, monthly_limit } = body;
  const db = getDb();
  if (daily_limit !== undefined) {
    db.prepare("UPDATE app_config SET value = ?, value_type = 'number', updated_at = datetime('now','localtime') WHERE key = 'daily_limit'").run(String(daily_limit));
  }
  if (monthly_limit !== undefined) {
    db.prepare("UPDATE app_config SET value = ?, value_type = 'number', updated_at = datetime('now','localtime') WHERE key = 'monthly_limit'").run(String(monthly_limit));
  }
  return { ok: true };
}

/** GET /api/config/balance — 获取余额 */
export async function getBalanceConfig() {
  const db = getDb();
  const row = db.prepare("SELECT value FROM app_config WHERE key = 'initial_balance'").get();
  const balance = row ? parseFloat(row.value) || 0 : 0;
  return { balance };
}

/** POST /api/config/balance — 设置余额 */
export async function setBalanceConfig(body) {
  const balance = body.balance;
  if (balance === undefined || balance === null || typeof balance !== 'number') {
    const err = new Error('balance 必须是数值');
    err.code = 'ERR_02';
    err.httpStatus = 400;
    throw err;
  }
  const db = getDb();
  db.prepare("UPDATE app_config SET value = ?, value_type = 'number', updated_at = datetime('now','localtime') WHERE key = 'initial_balance'").run(String(balance));
  return { balance };
}

/** POST /api/config/initialization — 重置配置到出厂状态 */
export async function resetConfig() {
  const db = getDb();
  db.prepare("DELETE FROM app_config").run();
  // 重新插入默认配置
  const defaults = [
    ['deepseek_api_key', '', 'text'],
    ['deepseek_base_url', 'https://api.deepseek.com', 'text'],
    ['app_version', 'V5.2', 'text'],
    ['access_password_hash', '', 'text'],
    ['enable_company_search', 'true', 'boolean'],
    ['enterprise_search_api_key', '', 'text'],
    ['enterprise_search_api_url', '', 'text'],
    ['initial_balance', '0.00', 'number'],
    ['daily_limit', '0', 'number'],
    ['monthly_limit', '0', 'number'],
    ['abnormal_detection', 'true', 'boolean'],
    ['abnormal_threshold_single', '10.00', 'number'],
    ['abnormal_threshold_hourly_growth', '300', 'number'],
    ['price_input_per_1m', '2.0', 'number'],
    ['price_output_per_1m', '8.0', 'number'],
    ['llm_provider', 'deepseek', 'text'],
    ['llm_model', 'deepseek-chat', 'text'],
    ['llm_api_key', '', 'text'],
    ['llm_base_url', '', 'text'],
    ['match_threshold_minimum', '50', 'number'],
    ['auto_open_browser', 'true', 'boolean'],
  ];
  const insert = db.prepare('INSERT INTO app_config (key, value, value_type) VALUES (?, ?, ?)');
  for (const [k, v, t] of defaults) insert.run(k, v, t);
  return { ok: true };
}

/** GET /api/config/pricing — 获取价格配置 */
export async function getPricing() {
  const db = getDb();
  const input = db.prepare("SELECT value FROM app_config WHERE key = 'price_input_per_1m'").get();
  const output = db.prepare("SELECT value FROM app_config WHERE key = 'price_output_per_1m'").get();
  return {
    input_price: input ? parseFloat(input.value) || 0 : 0,
    output_price: output ? parseFloat(output.value) || 0 : 0,
  };
}

/** POST /api/config/pricing — 设置价格 */
export async function setPricing(body) {
  const { input_price, output_price } = body;
  const db = getDb();
  if (input_price !== undefined) {
    db.prepare("UPDATE app_config SET value = ?, value_type = 'number', updated_at = datetime('now','localtime') WHERE key = 'price_input_per_1m'").run(String(input_price));
  }
  if (output_price !== undefined) {
    db.prepare("UPDATE app_config SET value = ?, value_type = 'number', updated_at = datetime('now','localtime') WHERE key = 'price_output_per_1m'").run(String(output_price));
  }
  return { ok: true };
}
