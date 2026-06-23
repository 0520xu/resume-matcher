import { createHash, randomBytes } from 'crypto';
import { getDb } from './db.js';

const SALT_LENGTH = 16;

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function hashPassword(password) {
  const salt = randomBytes(SALT_LENGTH).toString('hex');
  const hash = sha256(salt + password);
  return salt + '$' + hash;
}

function verifyHash(stored, password) {
  // 兼容旧密码 : 分隔符和新密码 $ 分隔符
  const sep = stored.includes('$') ? '$' : ':';
  const idx = stored.indexOf(sep);
  if (idx === -1) return false;
  const salt = stored.slice(0, idx);
  const hash = stored.slice(idx + 1);
  return sha256(salt + password) === hash;
}

/** 查询是否设置了密码 */
export function status() {
  const db = getDb();
  const row = db.prepare("SELECT value FROM app_config WHERE key = 'access_password_hash'").get();
  const hasPassword = !!(row && row.value);
  return { required: hasPassword, hasPassword };
}

/** 验证 Bearer token（即明文密码） */
export function verify(password) {
  if (!password) return false;
  const db = getDb();
  const row = db.prepare("SELECT value FROM app_config WHERE key = 'access_password_hash'").get();
  if (!row || !row.value) return false;        // 7.1 全局拦截：未设密码时只放行白名单
  return verifyHash(row.value, password);
}

/** 校验密码是否正确（用于修改密码时的旧密码校验） */
export function checkPassword(password) {
  const db = getDb();
  const row = db.prepare("SELECT value FROM app_config WHERE key = 'access_password_hash'").get();
  if (!row || !row.value) return false;
  return verifyHash(row.value, password);
}

/** 设置（覆盖）密码，传空字符串清空密码 */
export function setPassword(password) {
  const db = getDb();
  if (!password) {
    db.prepare("UPDATE app_config SET value = '', updated_at = datetime('now','localtime') WHERE key = 'access_password_hash'").run();
    return;
  }
  const hashed = hashPassword(password);
  db.prepare("UPDATE app_config SET value = ?, updated_at = datetime('now','localtime') WHERE key = 'access_password_hash'").run(hashed);
}
