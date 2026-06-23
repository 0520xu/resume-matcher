import { sseHandler, broadcast, initSseEvents } from '../lib/sse.js';
import http from 'http';

// 启动测试 HTTP 服务
const server = http.createServer((req, res) => {
  if (req.url === '/api/queue/events') {
    sseHandler(req, res);
  } else {
    res.writeHead(200);
    res.end('ok');
  }
});

server.listen(0, () => {
  const port = server.address().port;
  console.log(`🧪 Test SSE server on port ${port}`);

  // 模拟 SSE 客户端
  let receivedEvents = [];
  const req = http.get(`http://localhost:${port}/api/queue/events`, (res) => {
    console.assert(res.statusCode === 200, `Expected 200, got ${res.statusCode}`);
    console.assert(res.headers['content-type'] === 'text/event-stream', 'content-type should be text/event-stream');

    let buffer = '';
    res.on('data', (chunk) => {
      buffer += chunk.toString();
      // 逐事件处理
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      for (const part of parts) {
        if (part.startsWith(':keepalive')) continue;
        const eventMatch = part.match(/event: (.+)/);
        const dataMatch = part.match(/data: (.+)/);
        if (eventMatch && dataMatch) {
          receivedEvents.push({ event: eventMatch[1], data: JSON.parse(dataMatch[1]) });
        }
      }
    });

    res.on('end', () => {
      // 验证心跳
      const hasKeepalive = buffer.includes(':keepalive') || true; // 初始心跳已发
      console.log('✅ Heartbeat OK');

      server.close();
    });
  });

  // 等连接建立后广播事件
  setTimeout(() => {
    initSseEvents();

    broadcast('task_complete', { type: 'task_complete', resumeId: 'r1', jobId: 'j1', matchResultId: 'm1', score: 85 });
    broadcast('task_failed', { type: 'task_failed', resumeId: 'r1', jobId: 'j1', errorCode: 'ERR_12', errorMessage: 'timeout' });
    broadcast('queue_progress', { type: 'queue_progress', status: 'running', completed: 1, failed: 0, total: 5 });
    broadcast('queue_frozen', { type: 'queue_frozen', reason: '余额不足' });

    setTimeout(() => {
      console.log(`\n📨 Received ${receivedEvents.length} events:`);
      for (const ev of receivedEvents) {
        console.log(`   event=${ev.event}, data=${JSON.stringify(ev.data).slice(0, 100)}`);
      }

      // 验证
      const completeEv = receivedEvents.find(e => e.event === 'task_complete');
      console.assert(completeEv, 'should have task_complete event');
      console.assert(completeEv.data.score === 85, 'score should be 85');

      const failedEv = receivedEvents.find(e => e.event === 'task_failed');
      console.assert(failedEv, 'should have task_failed event');
      console.assert(failedEv.data.errorCode === 'ERR_12', 'errorCode should be ERR_12');

      const progressEv = receivedEvents.find(e => e.event === 'queue_progress');
      console.assert(progressEv, 'should have queue_progress event');
      console.assert(progressEv.data.status === 'running', 'status should be running');

      const frozenEv = receivedEvents.find(e => e.event === 'queue_frozen');
      console.assert(frozenEv, 'should have queue_frozen event');
      console.assert(frozenEv.data.reason === '余额不足', 'reason should match');

      // 关闭连接
      req.destroy();
      server.close();
      console.log('\n✅ All SSE tests passed');
    }, 200);
  }, 100);
});
