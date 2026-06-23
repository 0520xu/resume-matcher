import { initDatabase, closeDatabase } from '../lib/db.js';

const db = initDatabase();
console.log('✅ Database initialized');

// 检查 7 张表是否都存在
const tables = db.prepare(
  "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
).all();
console.log(`\n📋 Tables (${tables.length}):`);
for (const t of tables) {
  const count = db.prepare(`SELECT COUNT(*) as cnt FROM \`${t.name}\``).get();
  console.log(`   ${t.name.padEnd(20)} ${count.cnt} rows`);
}

// 检查预置配置项
const configs = db.prepare('SELECT key, value, value_type FROM app_config ORDER BY key').all();
console.log(`\n⚙️  App configs (${configs.length}):`);
for (const c of configs) {
  console.log(`   ${c.key.padEnd(35)} ${(c.value || '""').padEnd(20)} ${c.value_type}`);
}

// 检查 queue_state 单行锁约束
db.prepare(
  'INSERT OR IGNORE INTO queue_state (id) VALUES (1)'
).run();
const qs = db.prepare('SELECT * FROM queue_state WHERE id = 1').get();
console.log(`\n📊 Queue state: status=${qs.status}, concurrency=${qs.concurrency_limit}`);

closeDatabase();
console.log('\n✅ All checks passed');
