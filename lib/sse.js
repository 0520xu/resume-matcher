import { setEventHandlers } from './queue-engine.js';

const clients = new Set();

export function sseHandler(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*',
  });

  // 初始心跳
  res.write(':keepalive\n\n');

  const client = { id: Date.now(), res };
  clients.add(client);

  req.on('close', () => {
    clients.delete(client);
  });
}

export function broadcast(eventName, data) {
  const message = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    client.res.write(message);
  }
}

// 注入 queue-engine 事件回调
export function initSseEvents() {
  setEventHandlers({
    onTaskComplete: (data) => broadcast('task_complete', { type: 'task_complete', ...data }),
    onTaskFailed: (data) => broadcast('task_failed', { type: 'task_failed', ...data }),
    onQueueProgress: (data) => broadcast('queue_progress', { type: 'queue_progress', ...data }),
    onQueueFrozen: (data) => broadcast('queue_frozen', { type: 'queue_frozen', ...data }),
  });
}
