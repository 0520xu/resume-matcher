import { getDb } from './db.js';
import { randomUUID } from 'crypto';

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

function getDateStr() {
  return new Date().toISOString().slice(0, 10);
}

function getMonthStr() {
  return new Date().toISOString().slice(0, 7);
}

function getHourKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}`;
}

// 合并当天同一类型的用量（upsert 增量）
function addUsage(recordDate, type, inputTokens, outputTokens, cost) {
  const db = getDb();
  const existing = db.prepare('SELECT id, input_tokens, output_tokens, cost FROM usage_records WHERE record_date = ? AND type = ?').get(recordDate, type);
  if (existing) {
    db.prepare('UPDATE usage_records SET input_tokens = input_tokens + ?, output_tokens = output_tokens + ?, cost = cost + ? WHERE id = ?')
      .run(inputTokens, outputTokens, cost, existing.id);
  } else {
    db.prepare('INSERT INTO usage_records (id, record_date, type, input_tokens, output_tokens, cost) VALUES (?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), recordDate, type, inputTokens, outputTokens, cost);
  }
}

function getTodayCost() {
  const db = getDb();
  const row = db.prepare('SELECT COALESCE(SUM(cost), 0) as total FROM usage_records WHERE record_date = ? AND type = ?').get(getDateStr(), 'daily');
  return row.total;
}

function getMonthCost() {
  const db = getDb();
  const row = db.prepare('SELECT COALESCE(SUM(cost), 0) as total FROM usage_records WHERE record_date LIKE ? AND type = ?').get(getMonthStr() + '%', 'monthly');
  return row.total;
}

export function getBalance() {
  return getConfig('initial_balance') || 0;
}

export function getPricing() {
  return {
    inputPrice: getConfig('price_input_per_1m') || 0,
    outputPrice: getConfig('price_output_per_1m') || 0,
  };
}

export function isZeroCostProvider() {
  const { inputPrice, outputPrice } = getPricing();
  return inputPrice === 0 && outputPrice === 0;
}

// 启动队列时检查余额是否足以支付一次最低调用
export function checkStartupBalance() {
  if (isZeroCostProvider()) return true;
  const balance = getBalance();
  // 最低估算：假设一次调用~1000 token
  const { inputPrice, outputPrice } = getPricing();
  const minEstimate = (500 / 1000000) * inputPrice + (500 / 1000000) * outputPrice;
  return balance >= minEstimate;
}

export function charge(inputTokens, outputTokens) {
  const { inputPrice, outputPrice } = getPricing();

  // 价格全零不计费
  if (inputPrice === 0 && outputPrice === 0) {
    return { cost: 0, balance: getBalance(), frozen: false, reason: '' };
  }

  // 11.1 计费公式
  const cost = (inputTokens / 1000000) * inputPrice + (outputTokens / 1000000) * outputPrice;

  // 11.2 第一层：单次金额熔断
  const threshold = getConfig('abnormal_threshold_single');
  if (threshold > 0 && cost > threshold) {
    return { cost, balance: getBalance(), frozen: true, reason: `单次费用 ${cost.toFixed(4)} 元超阈值 ${threshold} 元` };
  }

  // 扣减前判断余额是否充足
  const balance = getBalance();
  if (balance < cost) {
    const err = new Error(`余额不足：当前 ${balance.toFixed(4)} 元，需 ${cost.toFixed(4)} 元`);
    err.code = 'ERR_14';
    throw err;
  }

  // 11.2 第二层：累计额度检查
  const dailyLimit = getConfig('daily_limit');
  if (dailyLimit > 0) {
    const todayCost = getTodayCost();
    if (todayCost + cost > dailyLimit) {
      return { cost, balance: balance - cost, frozen: true, reason: `当日累计 ${(todayCost + cost).toFixed(4)} 元超日限额 ${dailyLimit} 元` };
    }
  }

  const monthlyLimit = getConfig('monthly_limit');
  if (monthlyLimit > 0) {
    const monthCost = getMonthCost();
    if (monthCost + cost > monthlyLimit) {
      return { cost, balance: balance - cost, frozen: true, reason: `当月累计 ${(monthCost + cost).toFixed(4)} 元超月限额 ${monthlyLimit} 元` };
    }
  }

  // 扣减余额
  const newBalance = balance - cost;
  const db = getDb();
  db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run(String(newBalance), 'initial_balance');

  // 记录用量
  addUsage(getDateStr(), 'daily', inputTokens, outputTokens, cost);
  addUsage(getMonthStr(), 'monthly', inputTokens, outputTokens, cost);
  addUsage(getHourKey(), 'hourly', inputTokens, outputTokens, cost);

  // 11.2 第三层：小时费用环比告警（仅 warn 不熔断）
  let warn = '';
  const abnormalDetection = getConfig('abnormal_detection');
  if (abnormalDetection) {
    const thresholdGrowth = getConfig('abnormal_threshold_hourly_growth');
    if (thresholdGrowth > 0) {
      const prevRecord = db.prepare(
        "SELECT cost FROM usage_records WHERE type = 'hourly' AND record_date < ? ORDER BY record_date DESC LIMIT 1"
      ).get(getHourKey());
      if (prevRecord && prevRecord.cost > 0) {
        const currentHourCost = db.prepare(
          'SELECT COALESCE(SUM(cost), 0) as total FROM usage_records WHERE record_date = ? AND type = ?'
        ).get(getHourKey(), 'hourly').total;
        const growth = (currentHourCost / prevRecord.cost) * 100;
        if (growth > thresholdGrowth) {
          warn = `小时费用环比增长 ${growth.toFixed(0)}%，超阈值 ${thresholdGrowth}%`;
        }
      }
    }
  }

  return { cost, balance: newBalance, frozen: false, reason: warn };
}
