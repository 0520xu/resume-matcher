import { initDatabase, closeDatabase, getDb } from '../lib/db.js';
import { handleRequest } from '../lib/router.js';
import * as auth from '../lib/auth.js';

initDatabase();
const db = getDb();
db.prepare('INSERT OR IGNORE INTO queue_state (id) VALUES (1)').run();

async function req(method, url, headers={}, body) {
  const ch = [];
  if (body) ch.push(Buffer.from(JSON.stringify(body)));
  return new Promise(resolve => {
    const ireq = { method, url, headers, on(e, cb) { if (e==='data' && ch.length) cb(ch.shift()); if (e==='end') cb(); if (e==='error') {}; } };
    const ires = { writeHead(s) { ires.status = s; }, end(b) { try { ires.body = JSON.parse(b); } catch { ires.body = b; } resolve(ires); }, setHeader() {} };
    handleRequest(ireq, ires);
  });
}

let pass = 0, fail = 0;
function check(label, ok) { if (ok) { pass++; } else { fail++; console.log('  ❌', label); } }

// Set password first so auth tests work
auth.setPassword('test123');
const H = { authorization: 'Bearer test123' };

/* ══════════ 1. 白名单 ══════════ */
console.log('=== 1. 白名单 ===');
let r = await req('GET', '/api/health');         check('health', r.status===200 && r.body.success);
r = await req('GET', '/api/status');             check('status', r.status===200 && r.body.success);
r = await req('GET', '/');                       check('root', r.status===200 && r.body.success);
r = await req('GET', '/api/config/api-key/status'); check('api-key/status whitelist', r.status===200);

/* ══════════ 2. 鉴权 ══════════ */
console.log('=== 2. 鉴权 ===');
r = await req('GET', '/api/config', {});                            check('no auth 401', r.status===401 && r.body.error.code==='ERR_20');
r = await req('GET', '/api/config', { authorization: 'Bearer wrong' }); check('wrong pw 401', r.status===401 && r.body.error.code==='ERR_20');
r = await req('GET', '/api/config', H);                               check('correct pw 200', r.status===200);

// 白名单不受密码影响
r = await req('GET', '/api/health'); check('whitelist unaffected', r.status===200);

/* ══════════ 3. CORS ══════════ */
console.log('=== 3. CORS ===');
r = await req('OPTIONS', '/api/health', { origin: 'http://localhost:5173' }); check('localhost OPTIONS 204', r.status===204);
let blocked;
await handleRequest(
  { method:'OPTIONS', url:'/api/health', headers:{origin:'http://evil.com'}, on(){} },
  { writeHead(s){blocked=s;}, end(){}, setHeader(){} }
); check('evil origin 403', blocked===403);

/* ══════════ 4. 配置 7.3 ══════════ */
console.log('=== 4. 配置 ===');
r = await req('GET', '/api/config', H);                check('list configs', Array.isArray(r.body.data));
r = await req('GET', '/api/config/providers', H);       check('list providers', Array.isArray(r.body.data) && r.body.data.length>0);
r = await req('GET', '/api/config/provider/current', H); check('current provider', !!r.body.data?.provider);
r = await req('GET', '/api/config/usage-limit', H);     check('usage-limit', r.body.data?.daily_limit!==undefined);
r = await req('GET', '/api/config/balance', H);         check('get balance', r.body.data?.balance!==undefined);
r = await req('GET', '/api/config/pricing', H);         check('get pricing', r.body.data?.input_price!==undefined);
r = await req('GET', '/api/config/api-key/status', H);  check('api-key/status authed', r.body.data?.configured!==undefined);
r = await req('GET', '/api/config/app_version', H);     check('get single key', r.body.data?.key==='app_version');
r = await req('PUT', '/api/config/app_version', H, {value:'V6.0'}); check('update key', r.status===200);
r = await req('GET', '/api/config/app_version', H);     check('verify update', r.body.data?.value?.includes('V6'));
r = await req('PUT', '/api/config/app_version', H, {}); check('update no value ERR_01', r.status===400 && r.body.error.code==='ERR_01');
r = await req('GET', '/api/config/nonexist', H);       check('get nonexistent ERR_03', r.status===404);
r = await req('PUT', '/api/config/nonexist', H, {value:'x'}); check('put nonexistent ERR_03', r.status===404);
r = await req('POST', '/api/config/api-key', H, {api_key:'sk-test'}); check('set api-key', r.status===200);
r = await req('POST', '/api/config/usage-limit', H, {daily_limit:100}); check('set usage-limit', r.status===200);
r = await req('POST', '/api/config/balance', H, {balance:999}); check('set balance', r.status===200);
r = await req('POST', '/api/config/balance', H, {balance:'abc'}); check('set balance invalid ERR_02', r.status===400);
r = await req('POST', '/api/config/pricing', H, {input_price:5}); check('set pricing', r.status===200);
r = await req('POST', '/api/config/initialization', H); check('reset config', r.status===200);

// password 变更流程
// 先清密码（模拟首次引导）
db.prepare("UPDATE app_config SET value = '' WHERE key = 'access_password_hash'").run();
r = await req('POST', '/api/config/access-password', {}, {password:'passA'}); check('first set pw (no auth)', r.status===200);
// 现在密码是 passA，修改需要旧密码
r = await req('POST', '/api/config/access-password', {authorization:'Bearer passA'}, {password:'passB', old_password:'passA'}); check('change pw with old', r.status===200);
// 旧密码错误
r = await req('POST', '/api/config/access-password', {authorization:'Bearer passB'}, {password:'passC', old_password:'wrong'}); check('change pw wrong old ERR_20', r.status===401);

// 恢复 test123 用于后续测试
auth.setPassword('test123');
const H2 = { authorization: 'Bearer test123' };

/* ══════════ 5. 简历 7.4 ══════════ */
console.log('=== 5. 简历 ===');
r = await req('POST', '/api/resumes', H2, {raw_text:'Alice engineer '+Date.now()}); check('create resume', r.status===200 && !!r.body.data?.id);
const rid = r.body.data.id;
r = await req('POST', '/api/resumes', H2, {}); check('create missing raw_text ERR_01', r.status===400);
r = await req('POST', '/api/resumes/parse', H2, {raw_text:'Bob data '+Date.now()}); check('create+parse', r.status===200 && r.body.data?.status==='parsing');
r = await req('GET', '/api/resumes', H2); check('list', Array.isArray(r.body.data?.items) && r.body.data.total>0);
r = await req('GET', '/api/resumes/'+rid, H2); check('get by id', r.body.data?.id===rid);
r = await req('GET', '/api/resumes/nonexist', H2); check('get 404', r.status===404);
r = await req('POST', '/api/resumes/'+rid+'/parse', H2); check('submit parse', r.status===200 && r.body.data?.status==='parsing');
r = await req('DELETE', '/api/resumes/'+rid, H2); check('delete', r.status===200);
r = await req('GET', '/api/resumes/'+rid, H2); check('get deleted 404', r.status===404);

/* ══════════ 6. 岗位 7.5 ══════════ */
console.log('=== 6. 岗位 ===');
r = await req('POST', '/api/jobs', H2, {raw_text:'Job '+Date.now(), company_name:'ACME', position:'Engineer'}); check('create job', r.status===200 && !!r.body.data?.id);
const jid = r.body.data.id;
r = await req('POST', '/api/jobs', H2, {}); check('create no raw_text ERR_01', r.status===400);
r = await req('POST', '/api/jobs/batch', H2, {entries:[{raw_text:'Batch1 '+Date.now()},{raw_text:'Batch2 '+Date.now()}]}); check('batch create', Array.isArray(r.body.data?.results));
r = await req('POST', '/api/jobs/batch', H2, {}); check('batch no entries ERR_01', r.status===400);
r = await req('GET', '/api/jobs', H2); check('list jobs', Array.isArray(r.body.data?.items));
r = await req('GET', '/api/jobs/'+jid, H2); check('get by id', r.body.data?.id===jid);
r = await req('GET', '/api/jobs/nonexist', H2); check('get 404', r.status===404);
r = await req('PUT', '/api/jobs/'+jid, H2, {position:'Senior Engineer'}); check('update', r.status===200);
r = await req('GET', '/api/jobs/'+jid, H2); check('verify position', r.body.data?.position==='Senior Engineer');
r = await req('DELETE', '/api/jobs/'+jid, H2); check('delete', r.status===200);
r = await req('POST', '/api/jobs/resync-companies', H2); check('resync-companies', r.status===200);

/* ══════════ 7. 队列 7.6 ══════════ */
console.log('=== 7. 队列 ===');
r = await req('GET', '/api/queue/status', H2); check('queue status idle', r.body.data?.status==='idle');
r = await req('POST', '/api/queue/resync-counters', H2); check('resync counters', r.status===200);
r = await req('DELETE', '/api/queue/pending', H2); check('clear pending', r.status===200);
r = await req('POST', '/api/queue/unfreeze', H2); check('unfreeze (not frozen)', r.status===409);

/* ══════════ 8. 匹配结果 7.7 ══════════ */
console.log('=== 8. 匹配结果 ===');
r = await req('GET', '/api/results', H2); check('list results', Array.isArray(r.body.data?.items));
r = await req('GET', '/api/results/nonexist', H2); check('get 404', r.status===404);
r = await req('DELETE', '/api/results/nonexist', H2); check('delete 404', r.status===404);

/* ══════════ 9. 系统管理 7.8 ══════════ */
console.log('=== 9. 系统管理 ===');
r = await req('POST', '/api/shutdown', H2); check('shutdown', r.status===200 && r.body.data?.ok);

/* ══════════ 10. 导出 7.9 ══════════ */
console.log('=== 10. 导出 ===');
// Create a real job for the export report test
let exportJobR = await req('POST', '/api/jobs', H2, {raw_text:'Export test '+Date.now(), company_name:'TestCo', position:'Engineer'});
const exportJobId = exportJobR.body.data?.id;
r = await req('GET', '/api/export/csv?jobId=test', H2); check('export csv', r.status===200);
r = await req('GET', '/api/export/csv', H2); check('csv no jobId ERR_01', r.status===400);
r = await req('GET', '/api/export/json?jobId=test', H2); check('export json', r.status===200);
r = await req('GET', '/api/export/report?jobId='+exportJobId, H2); check('export report', r.status===200);
r = await req('GET', '/api/export/report?jobId=nonexist', H2); check('report job 404', r.status===404);

/* ══════════ 11. 监控 7.10 ══════════ */
console.log('=== 11. 监控 ===');
r = await req('GET', '/api/monitor/task-stats', H2);  check('task-stats', r.body.data?.status!==undefined);
r = await req('GET', '/api/monitor/db-stats', H2);    check('db-stats', r.body.data?.resumes!==undefined);
r = await req('GET', '/api/monitor/usage-stats', H2); check('usage-stats', r.body.data?.today_cost!==undefined);
r = await req('GET', '/api/monitor/balance', H2);     check('monitor balance', r.body.data?.balance!==undefined);

/* ══════════ 12. 企业搜索 7.12 ══════════ */
console.log('=== 12. 企业搜索 ===');
r = await req('GET', '/api/enterprise/config', H2); check('get config', r.status===200);
r = await req('POST', '/api/enterprise/config', H2, {enabled:true}); check('set config', r.status===200);
r = await req('POST', '/api/enterprise/test', H2); check('test (not configured)', r.status===403);

/* ══════════ 13. 404 ══════════ */
console.log('=== 13. 404 ===');
r = await req('GET', '/api/nonexistent', H2);  check('GET unknown', r.status===404);
r = await req('POST', '/api/nonexistent', H2); check('POST unknown', r.status===404);

/* ══════════ done ══════════ */
console.log(fail===0 ? `\n✅ All ${pass} tests passed` : `\n❌ ${fail} failures out of ${pass+fail}`);
closeDatabase();
