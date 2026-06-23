// ─── API 封装 ───
// 内存管理密码，无 session token，无 cookie

let currentPassword = localStorage.getItem('rm_password') || '';

export function setPassword(pwd) {
  currentPassword = pwd;
  if (pwd) localStorage.setItem('rm_password', pwd);
  else localStorage.removeItem('rm_password');
}

export function getPassword() {
  if (!currentPassword) currentPassword = localStorage.getItem('rm_password') || '';
  return currentPassword;
}

export function logout() {
  setPassword('');
  window.location.hash = '#login';
}

function getHeaders() {
  const h = { 'Content-Type': 'application/json' };
  const pwd = getPassword();
  if (pwd) h['Authorization'] = 'Bearer ' + pwd;
  return h;
}

export async function request(method, path, body) {
  const opts = { method, headers: getHeaders() };
  if (body !== undefined && method !== 'GET' && method !== 'DELETE') {
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);
  let data;
  try { data = await res.json(); } catch { data = { success: false, error: { code: 'ERR_44', message: '响应解析失败' } }; }

  return data;
}

// 快捷方法
export const get    = (path)       => request('GET', path);
export const post   = (path, body) => request('POST', path, body);
export const put    = (path, body) => request('PUT', path, body);
export const del    = (path)       => request('DELETE', path);

/** 验证当前密码是否正确 */
export async function verifyPassword() {
  const r = await get('/api/config');
  return r.success;
}
