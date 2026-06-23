import { getDb } from './db.js';

const SEARCH_TIMEOUT = 10000;

function getConfig(key) {
  const db = getDb();
  const row = db.prepare('SELECT value, value_type FROM app_config WHERE key = ?').get(key);
  if (!row) return null;
  switch (row.value_type) {
    case 'number': return parseFloat(row.value) || 0;
    case 'boolean': return row.value === 'true';
    default: return row.value;
  }
}

/** 按公司名搜索企业信息 */
export async function searchCompany(name) {
  const apiUrl = getConfig('enterprise_search_api_url');
  const apiKey = getConfig('enterprise_search_api_key');
  const enabled = getConfig('enable_company_search');

  if (!enabled || !apiUrl || !apiKey) {
    return { success: false, error: '企业搜索未配置或未启用' };
  }

  try {
    const url = new URL(apiUrl);
    url.searchParams.set('keyword', name);
    const resp = await fetch(url.toString(), {
      method: 'GET',
      headers: { 'Authorization': 'Bearer ' + apiKey },
      signal: AbortSignal.timeout(SEARCH_TIMEOUT),
    });
    if (!resp.ok) {
      return { success: false, error: `搜索请求失败 (HTTP ${resp.status})` };
    }
    const data = await resp.json();
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err.message || '搜索请求异常' };
  }
}
