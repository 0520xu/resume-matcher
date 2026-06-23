// ─── 匹配结果（两层级：简历列表 → 按岗位详情）───

let currentResumeId = null;
let currentResumeName = '';
let matchDataMap = {};

export async function render() {
  const params = new URLSearchParams(window.location.hash.split('?')[1] || '');
  const resumeId = params.get('resumeId');
  if (resumeId) {
    currentResumeId = resumeId;
    currentResumeName = params.get('resumeName') || '匹配详情';
    await loadResumeResults(resumeId);
  } else {
    currentResumeId = null;
    currentResumeName = '';
    await loadList();
  }
}

// ─── 第一级：简历列表 ───

async function loadList() {
  const { get } = await import('/public/assets/api.js');
  const r = await get('/api/results?page_size=100');
  const items = r.data?.items || [];

  // 按 resume_id 聚合
  const resumeMap = {};
  for (const item of items) {
    const rid = item.resume_id;
    if (!resumeMap[rid]) {
      resumeMap[rid] = { resume_id: rid, resume_name: item.resume_name || rid.slice(0, 8), count: 0 };
    }
    resumeMap[rid].count++;
  }
  const resumeList = Object.values(resumeMap);

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="max-w-5xl mx-auto p-6 space-y-5">
      <div>
        <h2 class="text-2xl font-bold tracking-tight" style="color:var(--c-text-title);">匹配结果</h2>
        <p class="text-base mt-0.5" style="color:var(--c-text-muted);">查看简历与岗位匹配评分</p>
      </div>
      ${resumeList.length === 0 ? '<div class="bg-white rounded-xl p-8 text-center" style="color:var(--c-text-muted);border:1px solid var(--c-border);">暂无匹配结果，请先运行匹配分析</div>' : `
      <div class="bg-white rounded-xl overflow-hidden" style="border:1px solid var(--c-border);">
        <table class="w-full text-sm">
          <thead>
            <tr class="text-sm uppercase tracking-wider" style="color:var(--c-text-label);">
              <th class="text-left px-4 py-3 font-semibold">简历</th>
              <th class="text-left px-4 py-3 font-semibold">匹配数量</th>
              <th class="text-right px-4 py-3 font-semibold">操作</th>
            </tr>
          </thead>
          <tbody>
            ${resumeList.map(item => `
              <tr class="border-t cursor-pointer hover:bg-gray-50 transition-colors" style="border-color:var(--c-border-light);" onclick="navigateToResume('${item.resume_id}','${escapeHtml(item.resume_name)}')">
                <td class="px-4 py-3 font-medium" style="color:var(--c-text-title);">${escapeHtml(item.resume_name)}</td>
                <td class="px-4 py-3" style="color:var(--c-text-muted);">${item.count} 个岗位</td>
                <td class="px-4 py-3 text-right"><span class="text-sm font-medium" style="color:var(--c-text-action);">查看详情 →</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
      `}
    </div>
  `;
}

// ─── 第二级：简历下的匹配详情 ───

async function loadResumeResults(resumeId) {
  const { get } = await import('/public/assets/api.js');
  const r = await get(`/api/results?resume_id=${resumeId}&sort_by=score&sort_order=desc&page_size=100`);
  const items = r.data?.items || [];
  matchDataMap = {};
  items.forEach(item => { matchDataMap[item.id] = item; });

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="max-w-5xl mx-auto p-6 space-y-5">
      <div>
        <button onclick="backToList()" class="text-sm mb-2 flex items-center gap-1 hover:opacity-80" style="color:var(--c-text-action);">← 返回结果列表</button>
        <h2 class="text-2xl font-bold tracking-tight" style="color:var(--c-text-title);">${escapeHtml(currentResumeName)}</h2>
        <p class="text-base mt-0.5 mb-5" style="color:var(--c-text-muted);">共 ${items.length} 个匹配结果，按分数从高到低</p>
        ${items.length === 0 ? '<div class="bg-white rounded-xl p-8 text-center" style="color:var(--c-text-muted);border:1px solid var(--c-border);">暂无匹配结果</div>' : `
        <div class="space-y-2">
          ${items.map(item => {
            const score = item.score ?? 0;
            const scoreColor = score >= 70 ? '#6B9E6B' : score >= 50 ? '#B5A060' : 'var(--c-text-action)';
            return `
            <div class="bg-white rounded-xl" style="border:1px solid var(--c-border);">
              <div class="flex items-center justify-between p-4">
                <div class="flex-1 min-w-0">
                  <div class="font-medium" style="color:var(--c-text-title);">${escapeHtml(item.job_company_name || '—')} ${item.job_position ? '/ ' + escapeHtml(item.job_position) : ''}</div>
                  <div class="text-xs mt-1" style="color:var(--c-text-muted);">${item.created_at || ''}</div>
                </div>
                <div class="flex items-center gap-3 shrink-0 ml-4">
                  <span class="text-lg font-bold" style="color:${scoreColor};">${score}</span>
                  <button onclick="showDetailModal('${item.id}')" class="px-3 py-1.5 border rounded text-sm hover:bg-gray-50 transition-colors" style="color:var(--c-text-action);border-color:var(--c-border);">AI 分析</button>
                  <button onclick="deleteResult('${item.id}')" class="px-3 py-1.5 border rounded text-sm hover:bg-gray-50 transition-colors" style="color:var(--c-text-action);border-color:var(--c-border);">删除</button>
                </div>
              </div>
            </div>`;
          }).join('')}
        </div>
        `}
      </div>

      <!-- 居中弹窗（AI 分析详情） -->
      <div id="detailModal" class="fixed inset-0 bg-black/40 backdrop-blur-sm hidden items-center justify-center z-50">
        <div class="bg-white rounded-2xl p-6 w-full mx-4 overflow-y-auto shadow-xl" style="max-width:500px;height:700px;">
          <div id="modalContent"></div>
          <div class="mt-4 text-right">
            <button onclick="closeDetailModal()" class="px-4 py-2 border rounded-lg text-sm hover:bg-gray-50 transition-colors" style="border-color:var(--c-border);">关闭</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ─── 导航 ───

window.navigateToResume = (resumeId, resumeName) => {
  window.location.hash = `results?resumeId=${resumeId}&resumeName=${encodeURIComponent(resumeName)}`;
};

window.backToList = () => {
  window.location.hash = 'results';
};

function formatNumberedText(text) {
  let html = text
    // 一级标题：1.主要匹配点 / 2.扣分项: / 3.综合评估:
    .replace(/(\d+)[\.、]\s*(主要匹配点|扣分项|综合评估)\s*[：:]?\s*/g,
      '</div><div class="font-bold text-base mt-3" style="color:var(--c-text-title);">$1. $2</div><div class="ml-4">')
    // 二级条目：（1）（2）（3）（4）
    .replace(/（(\d+)）/g, '<br><span style="padding-left:1em;">（$1）</span>');
  html = html.replace(/^(<br>|\s)*/, '').replace(/(<br>\s)*$/, '');
  return `<div>${html}</div>`;
}

function formatAnalysisDetail(text) {
  return formatNumberedText(text);
}

window.showDetailModal = (id) => {
  const item = matchDataMap[id];
  if (!item) return;
  const content = document.getElementById('modalContent');
  const score = item.score ?? 0;
  const scoreColor = score >= 70 ? '#6B9E6B' : score >= 50 ? '#B5A060' : 'var(--c-text-action)';
  content.innerHTML = `
    <div class="flex justify-between items-start mb-4">
      <div>
        <h3 class="text-base font-bold" style="color:var(--c-text-title);">${escapeHtml(item.job_company_name || '—')} ${item.job_position ? '/ ' + escapeHtml(item.job_position) : ''}</h3>
        <div class="text-xs mt-0.5" style="color:var(--c-text-muted);">${item.created_at || ''}</div>
      </div>
      <button onclick="closeDetailModal()" class="text-xl leading-none hover:opacity-70 ml-4" style="color:var(--c-text-muted);">&times;</button>
    </div>
    <div class="flex items-center gap-2 mb-5 pb-4" style="border-bottom:1px solid var(--c-border-light);">
      <span class="text-3xl font-bold leading-none" style="color:${scoreColor};">${score}</span>
      <span class="text-sm pb-0.5" style="color:var(--c-text-muted);">/ 100</span>
      <span class="text-xs px-2 py-0.5 rounded-full ml-1" style="background:${scoreColor}22;color:${scoreColor};">${score >= 70 ? '高度匹配' : score >= 50 ? '部分匹配' : '匹配度较低'}</span>
    </div>
    <div class="space-y-5">
      ${item.advantage ? `
      <div>
        <div class="font-bold" style="margin-bottom:2px;font-size:20px;color:#6B9E6B;">优势</div>
        <div class="text-base leading-relaxed tracking-wide" style="color:var(--c-text-body);">${formatNumberedText(escapeHtml(item.advantage))}</div>
      </div>` : ''}
      ${item.weakness ? `
      <div>
        <div class="font-bold" style="margin-bottom:2px;font-size:20px;color:#DC2626;">不足</div>
        <div class="text-base leading-relaxed tracking-wide" style="color:var(--c-text-body);">${formatNumberedText(escapeHtml(item.weakness))}</div>
      </div>` : ''}
      ${item.analysis_detail ? `
      <div>
        <div class="font-bold" style="margin-bottom:2px;font-size:20px;color:var(--c-text-label);">详细分析</div>
        <div class="text-base leading-relaxed tracking-wide" style="color:var(--c-text-body);">${formatAnalysisDetail(escapeHtml(item.analysis_detail))}</div>
      </div>` : ''}
      ${!item.advantage && !item.weakness && !item.analysis_detail ? '<div style="color:var(--c-text-muted);">暂无详细分析数据</div>' : ''}
    </div>
  `;
  document.getElementById('detailModal').classList.replace('hidden', 'flex');
};

window.closeDetailModal = () => {
  const modal = document.getElementById('detailModal');
  if (modal) modal.classList.replace('flex', 'hidden');
};

// ─── 删除 ───

window.deleteResult = async (id) => {
  if (!confirm('确认删除此匹配结果？')) return;
  const { del } = await import('/public/assets/api.js');
  await del('/api/results/' + id);
  closeDetailModal();
  if (currentResumeId) {
    await loadResumeResults(currentResumeId);
  } else {
    await loadList();
  }
};

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
