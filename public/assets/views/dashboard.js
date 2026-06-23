// ─── 概览页 ───

const QUEUE_STATUS_MAP = { idle: '空闲', running: '运行中', paused: '已暂停', frozen: '已冻结' };
const STATUS_DOT_MAP = {
  idle: { color: '#A0D8B0', label: '空闲' },
  running: { color: '#6BCB7C', label: '运行中' },
  paused: { color: '#F0C860', label: '已暂停' },
  frozen: { color: '#E07070', label: '已冻结' },
};

export async function render() {
  const { get } = await import('/public/assets/api.js');

  const [statusRes, dbRes] = await Promise.all([
    get('/api/status'),
    get('/api/monitor/db-stats'),
  ]);

  const status = statusRes.data || {};
  const db = dbRes.data || {};

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="max-w-5xl mx-auto p-6 space-y-6">
      <div>
        <h2 class="text-2xl font-bold tracking-tight" style="color:var(--c-text-title);">系统概览</h2>
        <p class="text-base mt-0.5" style="color:var(--c-text-muted);">查看系统运行状态和统计数据</p>
      </div>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div class="stat-card bg-white rounded-xl p-5" style="border:1px solid var(--c-border);">
          <p class="text-sm font-medium uppercase tracking-wider mb-1.5" style="color:var(--c-text-label);">队列状态</p>
          <p class="text-3xl font-bold flex items-center gap-2" style="color:var(--c-text-title);">
            <span class="w-2.5 h-2.5 rounded-full inline-block" style="background:${(STATUS_DOT_MAP[status.status] || STATUS_DOT_MAP.idle).color};"></span>
            ${QUEUE_STATUS_MAP[status.status] || status.status}
          </p>
        </div>
        <div class="stat-card bg-white rounded-xl p-5" style="border:1px solid var(--c-border);">
          <p class="text-sm font-medium uppercase tracking-wider mb-1.5" style="color:var(--c-text-label);">简历</p>
          <p class="text-3xl font-bold" style="color:var(--c-text-title);">${db.resumes || 0}</p>
        </div>
        <div class="stat-card bg-white rounded-xl p-5" style="border:1px solid var(--c-border);">
          <p class="text-sm font-medium uppercase tracking-wider mb-1.5" style="color:var(--c-text-label);">岗位</p>
          <p class="text-3xl font-bold" style="color:var(--c-text-title);">${db.jobs || 0}</p>
        </div>
        <div class="stat-card bg-white rounded-xl p-5" style="border:1px solid var(--c-border);">
          <p class="text-sm font-medium uppercase tracking-wider mb-1.5" style="color:var(--c-text-label);">匹配结果</p>
          <p class="text-3xl font-bold" style="color:var(--c-text-title);">${db.matches || 0}</p>
        </div>
      </div>
    </div>
  `;
}
