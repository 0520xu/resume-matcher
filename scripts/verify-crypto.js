import { encrypt, decrypt, generateKey } from '../lib/crypto.js';

const key = generateKey();

const tests = [
  '',
  'hello',
  '这是一段中文测试文本',
  'sk-ant-api03-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  '{"nested": {"data": true}}',
];

let allPass = true;
for (const original of tests) {
  const encrypted = encrypt(original, key);
  const decrypted = decrypt(encrypted, key);
  const ok = original === decrypted;
  if (!ok) {
    console.error(`❌ FAIL: "${original}" -> "${decrypted}"`);
    allPass = false;
  } else {
    console.log(`✅ "${original.slice(0, 30)}${original.length > 30 ? '...' : ''}"`);
  }
  // 密文应为 hex 格式，长度可推算
  if (encrypted.length < 64) {
    console.error(`   Ciphertext too short: ${encrypted.length}`);
    allPass = false;
  }
}

console.log(`\nKey (hex): ${key.toString('hex')}`);
console.log(`Ciphertext example: ${encrypt('hello', key).slice(0, 50)}...`);

// 相同明文每次密文不同（iv 随机）
const c1 = encrypt('same', key);
const c2 = encrypt('same', key);
if (c1 === c2) {
  console.error('❌ iv not random - ciphertexts identical');
  allPass = false;
} else {
  console.log('✅ iv uniqueness verified');
}

if (allPass) {
  console.log('\n✅ All crypto tests passed');
} else {
  process.exit(1);
}
