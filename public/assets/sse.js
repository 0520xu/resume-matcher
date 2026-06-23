// ─── SSE 事件封装 ───

let eventSource = null;
const handlers = {};

export function on(event, fn) {
  if (!handlers[event]) handlers[event] = [];
  handlers[event].push(fn);
  // 返回卸载函数
  return () => {
    if (!handlers[event]) return;
    handlers[event] = handlers[event].filter(h => h !== fn);
  };
}

export function off(event, fn) {
  if (!handlers[event]) return;
  handlers[event] = handlers[event].filter(h => h !== fn);
}

export function connect() {
  if (eventSource && eventSource.readyState !== EventSource.CLOSED) return;

  eventSource = new EventSource('/api/queue/events');

  eventSource.addEventListener('task_complete', (e) => {
    try { fire('task_complete', JSON.parse(e.data)); } catch {}
  });
  eventSource.addEventListener('task_failed', (e) => {
    try { fire('task_failed', JSON.parse(e.data)); } catch {}
  });
  eventSource.addEventListener('queue_progress', (e) => {
    try { fire('queue_progress', JSON.parse(e.data)); } catch {}
  });
  eventSource.addEventListener('queue_frozen', (e) => {
    try { fire('queue_frozen', JSON.parse(e.data)); } catch {}
  });

  eventSource.onerror = () => {
    // 自动重连
    if (eventSource.readyState === EventSource.CLOSED) {
      setTimeout(connect, 3000);
    }
  };
}

export function disconnect() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

function fire(event, data) {
  if (handlers[event]) handlers[event].forEach(fn => fn(data));
}
