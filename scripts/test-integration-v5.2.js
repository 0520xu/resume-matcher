import { initDatabase, closeDatabase, getDb } from '../lib/db.js';
import { handleRequest } from '../lib/router.js';
import { extract } from '../lib/extractor.js';
import * as auth from '../lib/auth.js';
import { writeFileSync, unlinkSync, existsSync, mkdirSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { deflateSync, crc32 } from 'zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TMP = join(__dirname, '..', 'data', 'tmp-integration');
if (!existsSync(TMP)) mkdirSync(TMP, { recursive: true });

// 生成有效的 1x1 白色 PNG（可被 Tesseract 安全读取，不会崩溃）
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

initDatabase();
const db = getDb();
db.prepare('INSERT OR IGNORE INTO queue_state (id) VALUES (1)').run();

function base64Encode(str) {
  return Buffer.from(str, 'utf-8').toString('base64');
}

async function req(method, url, headers = {}, body) {
  const ch = [];
  if (body) ch.push(Buffer.from(JSON.stringify(body)));
  return new Promise(resolve => {
    const ireq = { method, url, headers, on(e, cb) { if (e === 'data' && ch.length) cb(ch.shift()); if (e === 'end') cb(); } };
    const ires = { writeHead(s) { ires.status = s; }, end(b) { try { ires.body = JSON.parse(b); } catch { ires.body = b; } resolve(ires); }, setHeader() {} };
    handleRequest(ireq, ires);
  });
}

let pass = 0;
let fail = 0;

function check(label, ok, detail) {
  if (ok) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label}${detail ? ': ' + detail : ''}`); }
}

auth.setPassword('test123');
const H = { authorization: 'Bearer test123' };

// 设置测试用的 API Key（避免 crypto 解密空 key 报错）
db.prepare("UPDATE app_config SET value = 'sk-test-placeholder', value_type = 'text', updated_at = datetime('now','localtime') WHERE key = 'llm_api_key'").run();

// ════════════════════════════════════════
// A 组 — extractor 魔数校验
// ════════════════════════════════════════
console.log('\n═══ A 组 — extractor 魔数校验 ═══\n');

const fakePngPath = join(TMP, 'fake.png');
writeFileSync(fakePngPath, 'this is not a png file');
try {
  await extract(fakePngPath);
  check('魔数校验：伪装的 .png 应抛出 ERR_50', false, '未抛出异常');
} catch (err) {
  check('魔数校验：伪装的 .png 返回 ERR_50', err.code === 'ERR_50', err.message);
} finally {
  try { unlinkSync(fakePngPath); } catch {}
}

const validPngPath = join(TMP, 'valid.png');
writeFileSync(validPngPath, makeWhitePng());
try {
  await extract(validPngPath);
  check('魔数校验：有效 PNG 魔数通过', true);
} catch (err) {
  check('魔数校验：有效 PNG 不应抛异常', false, err.message);
} finally {
  try { unlinkSync(validPngPath); } catch {}
}

// ════════════════════════════════════════
// B 组 — API 接口测试
// ════════════════════════════════════════
console.log('\n═══ B 组 — API 接口测试 ═══\n');

// B1. upload 文本简历（用时间戳确保 content_hash 唯一）
const ts = Date.now();
const txtContent = `张三是一名有 ${ts % 10} 年后端开发经验的工程师，精通 Node.js 和 SQL。联系方式：test${ts}@example.com`;
const txtB64 = base64Encode(txtContent);
const r1 = await req('POST', '/api/resumes/upload', H, { file_name: 'test.txt', file_data: txtB64 });
check('upload 文本文件 → 返回 id（可能因无 AI 解析失败，但创建成功）', r1.status === 200 && !!r1.body.data?.id && (r1.body.data?.status === 'parsed' || r1.body.data?.status === 'failed'), JSON.stringify(r1.body));
const uploadResumeId = r1.body.data?.id;

// B2. 重复内容上传
const r2 = await req('POST', '/api/resumes/upload', H, { file_name: 'test.txt', file_data: txtB64 });
check('upload 重复内容 → ERR_05', r2.status === 409 && r2.body.error?.code === 'ERR_05', JSON.stringify(r2.body));

// B3. upload 岗位文件
const jobTxt = `招聘 ${ts % 5 + 1} 年经验 Node.js 后端工程师，base64 岗位描述。`;
const jobB64 = base64Encode(jobTxt);
const r3 = await req('POST', '/api/jobs/upload', H, { file_name: 'job.txt', file_data: jobB64 });
check('upload 岗位文件 → 返回 id', r3.status === 200 && !!r3.body.data?.id, JSON.stringify(r3.body));

// B4. optimize 不存在的简历
const r4 = await req('POST', '/api/resumes/nonexist/optimize', H, {});
check('optimize 不存在简历 → ERR_03', r4.status === 404 && r4.body.error?.code === 'ERR_03', JSON.stringify(r4.body));

// B5. optimize 未解析简历
const r5a = await req('POST', '/api/resumes', H, { raw_text: '一个未解析的简历_' + Date.now() });
const pendingId = r5a.body.data?.id;
check('创建 pending 简历', !!pendingId, 'no id');
if (pendingId) {
  const r5b = await req('POST', `/api/resumes/${pendingId}/optimize`, H, {});
  check('optimize 未解析简历 → ERR_38', r5b.status === 409 && r5b.body.error?.code === 'ERR_38', JSON.stringify(r5b.body));
}

// B6. analyze-company 无公司名
const r6a = await req('POST', '/api/jobs', H, { raw_text: '岗位描述_' + Date.now() });
const noCompanyJobId = r6a.body.data?.id;
check('创建无公司名岗位', !!noCompanyJobId, 'no id');
if (noCompanyJobId) {
  const r6b = await req('POST', `/api/jobs/${noCompanyJobId}/analyze-company`, H, {});
  check('analyze-company 无公司名 → ERR_01', r6b.status === 400 && r6b.body.error?.code === 'ERR_01', JSON.stringify(r6b.body));
}

// B7. upload 缺少参数
const r7a = await req('POST', '/api/resumes/upload', H, { file_name: 'test.txt' });
check('upload 缺少 file_data → ERR_01', r7a.status === 400 && r7a.body.error?.code === 'ERR_01', JSON.stringify(r7a.body));
const r7b = await req('POST', '/api/jobs/upload', H, { file_data: 'b64' });
check('upload 缺少 file_name → ERR_01', r7b.status === 400 && r7b.body.error?.code === 'ERR_01', JSON.stringify(r7b.body));

// B8. match-report 缺少 jobIds
const r8 = await req('POST', '/api/results/match-report/test', H, {});
check('match-report 缺少 jobIds → ERR_01', r8.status === 400 && r8.body.error?.code === 'ERR_01', JSON.stringify(r8.body));

// B9. export resume-optimization 不存在
const r9 = await req('GET', '/api/export/resume-optimization/nonexist', H);
check('export resume-optimization 不存在 → ERR_03', r9.status === 404 && r9.body.error?.code === 'ERR_03', JSON.stringify(r9.body));

// B10. export match-analysis 缺少 jobIds
const r10 = await req('GET', '/api/export/match-analysis/test', H);
check('export match-analysis 缺少 jobIds → ERR_01', r10.status === 400 && r10.body.error?.code === 'ERR_01', JSON.stringify(r10.body));

// B11. export match-analysis 报告不存在
const r11 = await req('GET', '/api/export/match-analysis/test?jobIds=id1,id2', H);
check('export match-analysis 无报告 → ERR_03', r11.status === 404 && r11.body.error?.code === 'ERR_03', JSON.stringify(r11.body));

// ════════════════════════════════════════
// C 组 — 手动测试指引
// ════════════════════════════════════════
console.log('\n═══ C 组 — 手动测试指引 ═══\n');
console.log([
  '以下功能需要真实的 AI API Key 或网络连接，无法自动验证：',
  '',
  'C1. 简历优化（需 AI）',
  '    步骤：简历页 → 已解析简历 → 点击"优化"',
  '    预期：弹窗显示优化后简历、建议、推荐岗位、改进优先级',
  '    验证：可导出 Markdown；resume_optimizations 表有记录',
  '',
  'C2. 匹配分析报告（需 AI + 队列）',
  '    步骤：匹配分析 → 选简历→选岗位→生成报告',
  '    预期：有结果直接跳报告；无结果自动创建队列→进度条→跳报告',
  '    验证：缓存生效（二次请求不调 AI）；match_reports 表有记录',
  '',
  'C3. 公司信息查询（需企业搜索 API）',
  '    步骤：岗位页 → 有公司名 → 点击"分析公司"',
  '    预期：搜索成功→AI 评价；搜索失败→标记失败状态',
  '    验证：companies 表新增/更新；无公司名返回 ERR_01',
].join('\n'));

// ════════════════════════════════════════
console.log(`\n═══════════════════════════════════════`);
if (fail === 0) {
  console.log(`✅ 全部 ${pass} 项测试通过`);
} else {
  console.log(`❌ ${fail} 项失败，${pass} 项通过（共 ${pass + fail} 项）`);
}

closeDatabase();

// 清理临时文件
for (const f of ['fake.png', 'valid.png']) {
  try { unlinkSync(join(TMP, f)); } catch {}
}
try { unlinkSync(TMP); } catch {}
