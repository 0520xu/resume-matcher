import { randomBytes, createCipheriv, createDecipheriv } from 'crypto';
import { createRequire } from 'module';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const _require = createRequire(import.meta.url);

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const TAG_LENGTH = 16;
const KEY_LENGTH = 32;

// 密文格式：iv(hex) + authTag(hex) + ciphertext(hex)
export function encrypt(plaintext, key) {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return iv.toString('hex') + tag.toString('hex') + encrypted.toString('hex');
}

export function decrypt(ciphertextHex, key) {
  const iv = Buffer.from(ciphertextHex.slice(0, 32), 'hex');
  const tag = Buffer.from(ciphertextHex.slice(32, 64), 'hex');
  const encrypted = Buffer.from(ciphertextHex.slice(64), 'hex');
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return decipher.update(encrypted) + decipher.final('utf8');
}

// 生成 32 字节 AES-256 密钥
export function generateKey() {
  return randomBytes(KEY_LENGTH);
}

// 收集所有可用密钥（按优先级），用于解密兼容
function collectKeys() {
  const keys = [];

  // 1. STORE_KEY 环境变量
  if (process.env.STORE_KEY) {
    keys.push({ key: Buffer.from(process.env.STORE_KEY, 'hex'), source: 'env' });
  }

  // 2. Electron safeStorage
  try {
    const { safeStorage } = _require('electron');
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      const stored = safeStorage.getSynchronous('resume-matcher-key');
      if (stored) keys.push({ key: stored, source: 'safeStorage(有)' });
      else {
        // safeStorage 可用但无存储 -> 生成新密钥并持久化
        const newKey = generateKey();
        safeStorage.setSynchronous('resume-matcher-key', newKey);
        keys.push({ key: newKey, source: 'safeStorage(新生成)' });
      }
    }
  } catch { /* 非 Electron 环境 */ }

  // 3. .store-key 文件
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const DATA_DIR = join(__dirname, '..', 'data');
  const KEY_FILE = join(DATA_DIR, '.store-key');
  if (existsSync(KEY_FILE)) {
    const stored = readFileSync(KEY_FILE, 'utf8').trim();
    if (stored.length === 64) {
      keys.push({ key: Buffer.from(stored, 'hex'), source: 'file' });
    }
  }

  return keys;
}

let cachedKey = null;

export function getStoreKey() {
  if (cachedKey) return cachedKey;

  const all = collectKeys();
  // 首个为默认加密用密钥
  cachedKey = all[0]?.key || generateAndPersist();
  return cachedKey;
}

/** 尝试所有可用密钥解密，用于兼容密钥变更场景 */
export function tryDecrypt(ciphertextHex) {
  const all = collectKeys();
  let lastErr;
  for (const { key, source } of all) {
    try {
      return decrypt(ciphertextHex, key);
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('无法解密：无可用密钥');
}

function generateAndPersist() {
  const newKey = generateKey();
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const DATA_DIR = join(__dirname, '..', 'data');
  const KEY_FILE = join(DATA_DIR, '.store-key');
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(KEY_FILE, newKey.toString('hex'), 'utf8');
  console.log('[crypto] AES-256密钥已持久化到 data/.store-key');
  return newKey;
}
