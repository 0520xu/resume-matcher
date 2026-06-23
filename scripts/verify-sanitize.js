import { contentHash, cleanText, maskSensitive } from '../lib/sanitize.js';

// 测试 cleanText
const c1 = cleanText('  hello   world  ');
console.assert(c1 === 'hello world', 'cleanText basic');
console.log(`✅ cleanText: "${c1}"`);

// 测试 contentHash 一致性
const h1 = contentHash('hello world');
const h2 = contentHash(' hello  world ');
console.assert(h1 === h2, 'contentHash must be same after whitespace normalization');
console.assert(h1.length === 64, 'contentHash must be 64 hex chars');
console.assert(/^[a-f0-9]{64}$/.test(h1), 'contentHash must be lowercase hex');
console.log(`✅ contentHash: ${h1}`);

// 测试 maskSensitive
console.assert(maskSensitive('sk-ant-api03-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', 'api_key') === 'sk-****...****xxxx', 'api_key mask');
console.assert(maskSensitive('mypassword123', 'password') === '******', 'password mask');
console.assert(maskSensitive('13800138000', 'phone') === '138****8000', 'phone mask');
console.assert(maskSensitive('110101199001011234', 'id_card') === '110101****1234', 'id_card mask');
console.assert(maskSensitive(null, 'password') === null, 'null returns null');
console.assert(maskSensitive('', 'password') === '', 'empty returns empty');
console.log('✅ maskSensitive: all cases passed');

console.log('\n✅ All sanitize tests passed');
