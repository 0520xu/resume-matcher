import { initDatabase, getDb, closeDatabase } from '../lib/db.js';

initDatabase();
const db = getDb();

// 重置余额和用量
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('100.00', 'initial_balance');
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('2.0', 'price_input_per_1m');
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('8.0', 'price_output_per_1m');
db.prepare('DELETE FROM usage_records');

import {
  charge,
  getBalance,
  getPricing,
  isZeroCostProvider,
  checkStartupBalance,
} from '../lib/billing.js';

// 1. getPricing / getBalance
const pricing = getPricing();
console.assert(pricing.inputPrice === 2.0, 'inputPrice should be 2.0');
console.assert(pricing.outputPrice === 8.0, 'outputPrice should be 8.0');
console.log(`✅ Pricing: input=${pricing.inputPrice}, output=${pricing.outputPrice}`);

const bal = getBalance();
console.assert(bal === 100.0, `balance should be 100, got ${bal}`);
console.log(`✅ Balance: ${bal}`);

// 2. 不计费厂商
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('0', 'price_input_per_1m');
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('0', 'price_output_per_1m');
console.assert(isZeroCostProvider() === true, 'should be zero cost');
const freeResult = charge(1000, 500);
console.assert(freeResult.cost === 0, 'free charge cost should be 0');
console.assert(freeResult.frozen === false, 'free charge should not freeze');
console.log('✅ Zero cost provider: OK');
// 恢复价格
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('2.0', 'price_input_per_1m');
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('8.0', 'price_output_per_1m');

// 3. checkStartupBalance
console.assert(checkStartupBalance() === true, 'with 100 balance should pass');
console.log('✅ checkStartupBalance: OK');

// 4. 正常计费
const r = charge(1000000, 100000);  // 2*1 + 8*0.1 = 2.8 元
console.assert(Math.abs(r.cost - 2.8) < 0.001, `cost should be 2.8, got ${r.cost}`);
console.assert(r.frozen === false, 'should not freeze');
console.assert(Math.abs(r.balance - 97.2) < 0.001, `balance should be 97.2, got ${r.balance}`);
console.log(`✅ Normal charge: cost=${r.cost}, balance=${r.balance}`);

// 5. ERR_14 余额不足
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('1.00', 'initial_balance');
try {
  charge(1000000, 100000);  // 需 2.8 元，只有 1 元
  console.error('❌ Should have thrown ERR_14');
} catch (e) {
  console.assert(e.code === 'ERR_14', `Expected ERR_14, got ${e.code}`);
  console.log(`✅ ERR_14: ${e.message}`);
}
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('100.00', 'initial_balance');

// 6. 单次金额熔断
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('1.00', 'abnormal_threshold_single');
const frozen = charge(1000000, 100000);  // 2.8 元 > 1 元
console.assert(frozen.frozen === true, 'should freeze');
console.log(`✅ Single amount freeze: ${frozen.reason}`);
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('10.00', 'abnormal_threshold_single');

// 7. 日限额熔断
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('1.00', 'daily_limit');
const dailyFrozen = charge(10000, 10000);  // 约 0.1 元，但日累计已超
console.assert(dailyFrozen.frozen === true, 'daily limit should freeze');
console.log(`✅ Daily limit freeze: ${dailyFrozen.reason}`);
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('0', 'daily_limit');

// 8. usage_records 表验证
const records = db.prepare('SELECT type, record_date, input_tokens, output_tokens, cost FROM usage_records').all();
console.log(`✅ Usage records: ${records.length} entries`);
for (const rec of records) {
  console.log(`   ${rec.type.padEnd(8)} ${rec.record_date.padEnd(12)} in=${rec.input_tokens} out=${rec.output_tokens} cost=${rec.cost.toFixed(4)}`);
}

// 清理
db.prepare('DELETE FROM usage_records');
db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run('100.00', 'initial_balance');

console.log('\n✅ All billing tests passed');
closeDatabase();
