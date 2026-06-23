import { getDb } from '../lib/db.js';
import { testConnection } from '../lib/llm.js';

/** GET /api/enterprise/config — 获取企业搜索配置 */
export async function getConfig() {
  const db = getDb();
  const apiKey = db.prepare("SELECT value FROM app_config WHERE key = 'enterprise_search_api_key'").get();
  const apiUrl = db.prepare("SELECT value FROM app_config WHERE key = 'enterprise_search_api_url'").get();
  const enabled = db.prepare("SELECT value FROM app_config WHERE key = 'enable_company_search'").get();
  return {
    enabled: enabled ? enabled.value === 'true' : false,
    api_key_set: !!(apiKey && apiKey.value),
    api_url: (apiUrl && apiUrl.value) || '',
  };
}

/** POST /api/enterprise/config — 设置企业搜索配置 */
export async function setConfig(body) {
  const db = getDb();
  if (body.enabled !== undefined) {
    db.prepare("UPDATE app_config SET value = ?, value_type = 'boolean', updated_at = datetime('now','localtime') WHERE key = 'enable_company_search'").run(body.enabled ? 'true' : 'false');
  }
  if (body.api_key !== undefined) {
    db.prepare("UPDATE app_config SET value = ?, value_type = 'text', updated_at = datetime('now','localtime') WHERE key = 'enterprise_search_api_key'").run(body.api_key);
  }
  if (body.api_url !== undefined) {
    db.prepare("UPDATE app_config SET value = ?, value_type = 'text', updated_at = datetime('now','localtime') WHERE key = 'enterprise_search_api_url'").run(body.api_url);
  }
  return { ok: true };
}

/** POST /api/enterprise/test — 测试企业搜索连通性 */
export async function testSearchConfig() {
  const db = getDb();
  const apiKey = db.prepare("SELECT value FROM app_config WHERE key = 'enterprise_search_api_key'").get();
  const apiUrl = db.prepare("SELECT value FROM app_config WHERE key = 'enterprise_search_api_url'").get();
  if (!apiKey || !apiKey.value || !apiUrl || !apiUrl.value) {
    const err = new Error('企业搜索未配置完整');
    err.code = 'ERR_10';
    err.httpStatus = 403;
    throw err;
  }
  // 发送测试请求
  try {
    const resp = await fetch(apiUrl.value, {
      method: 'GET',
      headers: { 'Authorization': 'Bearer ' + apiKey.value },
      signal: AbortSignal.timeout(10000),
    });
    return { ok: resp.ok, status: resp.status };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
