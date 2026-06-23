import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { deflateSync, crc32 } from 'zlib';
import { extract } from '../lib/extractor.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, '..', 'data');
const TEST_FILES_DIR = join(DATA_DIR, 'test-files');
if (!existsSync(TEST_FILES_DIR)) mkdirSync(TEST_FILES_DIR, { recursive: true });

let passed = 0;
let failed = 0;

// 生成有效的 1x1 白色 PNG（用于测试 OCR 正常路径）
function makeWhitePng() {
  const sig = Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A]);
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(1,0); ihdrData.writeUInt32BE(1,4);
  ihdrData[8]=8; ihdrData[9]=2;
  const ihdrType = Buffer.from('IHDR');
  const ihdrCrcB = Buffer.alloc(4); ihdrCrcB.writeUInt32BE(crc32(Buffer.concat([ihdrType, ihdrData])) >>> 0);
  const raw = Buffer.from([0, 255, 255, 255]);
  const compressed = deflateSync(raw);
  const idatType = Buffer.from('IDAT');
  const idatCrcB = Buffer.alloc(4); idatCrcB.writeUInt32BE(crc32(Buffer.concat([idatType, compressed])) >>> 0);
  const iendType = Buffer.from('IEND');
  const iendCrcB = Buffer.alloc(4); iendCrcB.writeUInt32BE(crc32(iendType) >>> 0);
  const ihdrLen = Buffer.alloc(4); ihdrLen.writeUInt32BE(13);
  const idatLen = Buffer.alloc(4); idatLen.writeUInt32BE(compressed.length);
  const iendLen = Buffer.alloc(4);
  return Buffer.concat([sig, ihdrLen, ihdrType, ihdrData, ihdrCrcB, idatLen, idatType, compressed, idatCrcB, iendLen, iendType, iendCrcB]);
}

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (err) {
    console.log(`  ❌ ${name}: ${err.message}`);
    failed++;
  }
}

// 准备测试文件
writeFileSync(join(TEST_FILES_DIR, 'test.txt'), 'Hello World\n这是纯文本文件测试。', 'utf-8');
writeFileSync(join(TEST_FILES_DIR, 'test.md'), '# Title\n\nMarkdown content *test*.\n\n- 中文测试', 'utf-8');
writeFileSync(join(TEST_FILES_DIR, 'test.html'), '<html><body><h1>HTML Test</h1><p>段落内容。</p></body></html>', 'utf-8');
writeFileSync(join(TEST_FILES_DIR, 'test.zip'), 'fake zip content', 'utf-8');
writeFileSync(join(TEST_FILES_DIR, 'blank.png'), makeWhitePng());

console.log('\n📁 文本文件读取');

await test('读取 .txt 文件 → sourceType=text', async () => {
  const result = await extract(join(TEST_FILES_DIR, 'test.txt'));
  if (result.sourceType !== 'text') throw new Error(`期望 text, 得到 ${result.sourceType}`);
  if (!result.content.includes('纯文本文件')) throw new Error('内容不完整');
  if (!result.fileName) throw new Error('缺少 fileName');
});

await test('读取 .md 文件 → sourceType=markdown', async () => {
  const result = await extract(join(TEST_FILES_DIR, 'test.md'));
  if (result.sourceType !== 'markdown') throw new Error(`期望 markdown, 得到 ${result.sourceType}`);
  if (!result.content.includes('Markdown')) throw new Error('内容不完整');
});

await test('读取 .html 文件 → sourceType=html', async () => {
  const result = await extract(join(TEST_FILES_DIR, 'test.html'));
  if (result.sourceType !== 'html') throw new Error(`期望 html, 得到 ${result.sourceType}`);
  if (!result.content.includes('HTML Test')) throw new Error('内容不完整');
});

console.log('\n📁 格式不支持');

await test('不支持格式 → ERR_50', async () => {
  try {
    await extract(join(TEST_FILES_DIR, 'test.zip'));
    throw new Error('应抛出异常');
  } catch (err) {
    if (err.code !== 'ERR_50') throw new Error(`期望 ERR_50, 得到 ${err.code}`);
  }
});

console.log('\n📁 文件大小超限');

writeFileSync(join(TEST_FILES_DIR, 'oversize.txt'), 'x'.repeat(11 * 1024 * 1024 + 1), 'utf-8');

await test('超大文本文件 → ERR_52', async () => {
  try {
    await extract(join(TEST_FILES_DIR, 'oversize.txt'));
    throw new Error('应抛出异常');
  } catch (err) {
    if (err.code !== 'ERR_52') throw new Error(`期望 ERR_52, 得到 ${err.code}`);
  }
});

console.log('\n📁 图片 OCR');

await test('不支持的图片格式 → ERR_50', async () => {
  try {
    await extract(join(TEST_FILES_DIR, 'test.bmp'));
    throw new Error('应抛出异常');
  } catch (err) {
    if (err.code !== 'ERR_50') throw new Error(`期望 ERR_50, 得到 ${err.code}`);
  }
});

await test('有效空白图片 OCR 返回空文本', async () => {
  const result = await extract(join(TEST_FILES_DIR, 'blank.png'));
  if (result.sourceType !== 'image') throw new Error(`期望 image, 得到 ${result.sourceType}`);
  if (typeof result.content !== 'string') throw new Error('content 应返回字符串');
  if (!result.fileName) throw new Error('缺少 fileName');
});

console.log('');
if (failed === 0) {
  console.log(`🎉 全部 ${passed} 项测试通过`);
} else {
  console.log(`${passed} 通过, ${failed} 失败`);
}
