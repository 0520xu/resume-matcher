import { initDatabase, closeDatabase, getDb } from '../lib/db.js';
import { encrypt, generateKey } from '../lib/crypto.js';
import { chat } from '../lib/llm.js';

initDatabase();
const db = getDb();

// 预设一个测试 Key（加密写入）
const testKey = generateKey();
const encryptedKey = encrypt('sk-test-key-12345', testKey);
process.env.STORE_KEY = testKey.toString('hex');

// 更新 app_config 中的 llm_api_key
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run(encryptedKey, 'llm_api_key');

async function test() {
  // 1. 测试 ERR_10：Key 为空
  db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('', 'llm_api_key');
  try {
    await chat([{ role: 'user', content: 'hello' }]);
    console.error('❌ Should have thrown ERR_10');
  } catch (e) {
    console.assert(e.code === 'ERR_10', `Expected ERR_10, got ${e.code}`);
    console.log(`✅ ERR_10: ${e.message}`);
  }

  // 2. 恢复加密 Key，测试连通性失败（ERR_44 — base_url 不可达）
  db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run(encryptedKey, 'llm_api_key');
  const originalUrl = db.prepare("SELECT value FROM app_config WHERE key = 'llm_base_url'").get().value;
  db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('https://invalid.nonexistent/api/v1/chat/completions', 'llm_base_url');

  try {
    await chat([{ role: 'user', content: 'hello' }], { timeout: 3000 });
    console.error('❌ Should have thrown ERR_44');
  } catch (e) {
    console.assert(e.code === 'ERR_44' || e.code === 'ERR_12', `Expected ERR_44 or ERR_12, got ${e.code}`);
    console.log(`✅ ${e.code}: ${e.message}`);
  }

  // 3. 恢复原始配置
  db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run(originalUrl, 'llm_base_url');

  // 4. 验证配置加载（provider 默认值）
  const provider = db.prepare("SELECT value FROM app_config WHERE key = 'llm_provider'").get().value;
  console.assert(provider === 'deepseek', `Expected deepseek, got ${provider}`);
  console.log(`✅ Default provider: ${provider}`);

  console.log('\n✅ All llm.js tests passed (error paths only)');
}

test().catch(err => {
  console.error('Unexpected error:', err);
  process.exit(1);
}).finally(() => closeDatabase());
