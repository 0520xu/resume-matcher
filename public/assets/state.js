// ─── 全局状态 ───

let state = {
  hasPassword: false,
  hasApiKey: false,
  queueStatus: 'idle',
  page: 'dashboard',
};

const listeners = [];

export function getState() { return { ...state }; }

export function setState(partial) {
  Object.assign(state, partial);
  listeners.forEach(fn => fn(state));
}

export function onChange(fn) {
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

/** 启动时拉取系统状态 */
export async function bootstrap() {
  try {
    const r = await fetch('/api/config/api-key/status');
    const data = await r.json();
    if (data.success) {
      setState({ hasApiKey: data.data.configured });
    }
  } catch {}
}
