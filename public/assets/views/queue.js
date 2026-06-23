// ─── 队列监控 + SSE 实时更新 ───

const QUEUE_STATUS_MAP = { idle: '空闲', running: '运行中', paused: '已暂停', frozen: '已冻结' };
const STATUS_DOT_MAP = {
  idle: { color: '#A0D8B0', label: '空闲' },
  running: { color: '#6BCB7C', label: '运行中' },
  paused: { color: '#F0C860', label: '已暂停' },
  frozen: { color: '#E07070', label: '已冻结' },
};

import { on, off, connect } from '/public/assets/sse.js';

let unsubs = [];

export async function render() {
  // 清理旧订阅
  unsubs.forEach(fn => fn());
  unsubs = [];

  await loadStatus();

  // SSE 实时更新
  connect();
  unsubs.push(on('queue_progress', (data) => {
    updateProgress(data);
  }));
  unsubs.push(on('queue_frozen', (data) => {
    updateFrozen(data);
  }));
}

async function loadStatus() {
  const { get, post } = await import('/public/assets/api.js');
  const r = await get('/api/queue/status');
  const s = r.data || {};

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="max-w-4xl mx-auto p-6 space-y-6">
      <div>
        <h2 class="text-2xl font-bold tracking-tight" style="color:var(--c-text-title);">队列监控</h2>
        <p class="text-base mt-0.5" style="color:var(--c-text-muted);">实时查看队列运行状态</p>
      </div>
      <div class="flex gap-2 flex-wrap" id="queueActions">
        <button onclick="queueAction('start')" class="px-5 py-2.5 rounded-lg text-base shadow-sm" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">启动</button>
        <button onclick="queueAction('pause')" class="px-5 py-2.5 rounded-lg text-base bg-white" style="border:1px solid var(--c-border);color:var(--c-text-body);" onmouseover="this.style.background='var(--c-bg-hover)'" onmouseout="this.style.background='white'">暂停</button>
        <button onclick="queueAction('resume')" class="px-5 py-2.5 rounded-lg text-base bg-white" style="border:1px solid var(--c-border);color:var(--c-text-body);" onmouseover="this.style.background='var(--c-bg-hover)'" onmouseout="this.style.background='white'">恢复</button>
        <button onclick="queueAction('unfreeze')" class="px-5 py-2.5 rounded-lg text-base bg-white" style="border:1px solid var(--c-border);color:var(--c-text-body);" onmouseover="this.style.background='var(--c-bg-hover)'" onmouseout="this.style.background='white'">解冻</button>
      </div>
      <div id="queueStatusCards" class="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div class="stat-card bg-white rounded-xl p-5" style="border:1px solid var(--c-border);">
          <p class="text-sm font-medium mb-1" style="color:var(--c-text-label);">状态</p>
          <p id="qStatus" class="text-2xl font-bold flex items-center gap-2" style="color:var(--c-text-title);">
            <span class="w-2.5 h-2.5 rounded-full inline-block" style="background:${(STATUS_DOT_MAP[s.status] || STATUS_DOT_MAP.idle).color};"></span>
            ${QUEUE_STATUS_MAP[s.status] || s.status}
          </p>
        </div>
        <div class="stat-card bg-white rounded-xl p-5" style="border:1px solid var(--c-border);">
          <p class="text-sm font-medium mb-1" style="color:var(--c-text-label);">完成</p>
          <p id="qCompleted" class="text-2xl font-bold" style="color:var(--c-text-title);">${s.completed_tasks || 0}</p>
        </div>
        <div class="stat-card bg-white rounded-xl p-5" style="border:1px solid var(--c-border);">
          <p class="text-sm font-medium mb-1" style="color:var(--c-text-label);">失败</p>
          <p id="qFailed" class="text-2xl font-bold" style="color:#D4A0A0;">${s.failed_tasks || 0}</p>
        </div>
        <div class="stat-card bg-white rounded-xl p-5" style="border:1px solid var(--c-border);">
          <p class="text-sm font-medium mb-1" style="color:var(--c-text-label);">待处理</p>
          <p id="qPending" class="text-2xl font-bold" style="color:#D09088;">${s.pending || 0}</p>
        </div>
      </div>
      <div id="queueProgressBar" class="bg-white rounded-xl p-5 ${(s.total_tasks || 0) === 0 ? 'hidden' : ''}" style="border:1px solid var(--c-border);">
        <p class="text-base font-medium mb-3" style="color:var(--c-text-body);">整体进度</p>
        <div class="w-full rounded-full h-2.5" style="background:var(--c-border-light);">
          <div id="qProgressFill" class="h-2.5 rounded-full" style="width:${progressPercent(s)}%;background:var(--c-primary);"></div>
        </div>
        <p id="qProgressPct" class="text-sm mt-2" style="color:var(--c-text-label);">${progressPercent(s)}% 已完成</p>
      </div>
    </div>
  `;
}

function progressPercent(s) {
  const total = (s.completed_tasks || 0) + (s.failed_tasks || 0) + (s.pending || 0) + (s.processing || 0);
  if (total === 0) return 0;
  return Math.round(((s.completed_tasks || 0) + (s.failed_tasks || 0)) / total * 100);
}

function updateProgress(data) {
  const st = document.getElementById('qStatus');
  const co = document.getElementById('qCompleted');
  const fa = document.getElementById('qFailed');
  const pe = document.getElementById('qPending');
  const bar = document.getElementById('qProgressFill');
  const cont = document.getElementById('queueProgressBar');

  if (st) st.textContent = QUEUE_STATUS_MAP[data.status] || data.status || '—';
  if (co) co.textContent = data.completed || 0;
  if (fa) fa.textContent = data.failed || 0;
  if (pe) pe.textContent = (data.total || 0) - (data.completed || 0) - (data.failed || 0);
  if (bar) bar.style.width = progressPercent(data) + '%';
  const pp = document.getElementById('qProgressPct');
  if (pp) pp.textContent = progressPercent(data) + '% 已完成';
  if (cont) cont.classList.toggle('hidden', (data.total || 0) === 0);
}

function updateFrozen(data) {
  const st = document.getElementById('qStatus');
  if (st) st.textContent = '已冻结';
}

window.queueAction = async (action) => {
  const { post } = await import('/public/assets/api.js');
  await post(`/api/queue/${action}`, {});
  render();
};
