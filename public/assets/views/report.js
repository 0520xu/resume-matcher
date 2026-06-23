// ─── 报告（V5.2 匹配分析报告展示页）───

export async function render() {
  const raw = sessionStorage.getItem('currentReport');
  if (!raw) {
    document.getElementById('main').innerHTML = `
      <div class="p-6">
        <p style="color:var(--c-text-muted);">暂无报告数据，请先在 <a href="#matching" style="color:var(--c-text-action);" class="underline">匹配分析</a> 页面生成报告。</p>
      </div>
    `;
    return;
  }

  let data;
  try { data = JSON.parse(raw); } catch {
    document.getElementById('main').innerHTML = '<div class="p-6 text-red-500">报告数据解析失败</div>';
    return;
  }

  const resumeId = data.resume_id || '';
  const jobIds = data.job_ids || [];

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="p-6 max-w-4xl mx-auto space-y-6">
      <div class="flex justify-between items-center">
        <h2 class="text-2xl font-bold" style="color:var(--c-text-title);">匹配分析报告</h2>
        <button onclick="exportMatchReport()" class="px-4 py-2 rounded-card text-sm transition-colors" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">导出 Markdown</button>
      </div>

      <div class="bg-white rounded-xl border" style="border-color:var(--c-border); p-6">
        <h3 class="font-bold text-lg mb-3" style="color:var(--c-text-title);"><svg class="w-5 h-5 inline mr-1.5 align-middle" style="color:var(--c-text-action);" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg><span class="align-middle">整体评价</span></h3>
        <p class="leading-relaxed" style="color:var(--c-text-body);">${escapeHtml(data.overall_assessment || '无')}</p>
      </div>

      ${buildPositionSection('高适配岗位', data.high_match_positions, 'green')}
      ${buildPositionSection('低适配岗位', data.low_match_positions, 'red')}

      <div class="grid grid-cols-2 gap-4">
        <div class="bg-white rounded-xl border" style="border-color:var(--c-border); p-6">
          <h3 class="font-bold text-lg mb-3" style="color:var(--c-text-title);"><svg class="w-5 h-5 inline mr-1.5 align-middle" style="color:var(--c-text-action);" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M21.21 15.89A10 10 0 118 2.83M22 12A10 10 0 0012 2v10z"/></svg><span class="align-middle">技能差距分析</span></h3>
          <p class="leading-relaxed" style="color:var(--c-text-body);">${escapeHtml(data.skill_gap_analysis || '无')}</p>
        </div>
        <div class="bg-white rounded-xl border" style="border-color:var(--c-border); p-6">
          <h3 class="font-bold text-lg mb-3" style="color:var(--c-text-title);"><svg class="w-5 h-5 inline mr-1.5 align-middle" style="color:var(--c-text-action);" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg><span class="align-middle">综合建议</span></h3>
          <p class="leading-relaxed" style="color:var(--c-text-body);">${escapeHtml(data.comprehensive_advice || '无')}</p>
        </div>
      </div>

      <div class="text-xs text-right" style="color:var(--c-text-label);">
        报告 ID: ${data.id || '—'}
      </div>
    </div>
  `;

  // 保存 resumeId + jobIds 供导出使用
  window._reportExport = { resumeId, jobIds };
}

function buildPositionSection(title, positions, color) {
  if (!positions || positions.length === 0) return '';
  const barBg = { green: 'var(--c-primary)', red: 'var(--c-text-action)' };

  return `
    <div class="bg-white rounded-xl border" style="border-color:var(--c-border); p-6">
      <h3 class="font-bold text-lg mb-3" style="color:var(--c-text-title);">${title}</h3>
      <div class="space-y-3">
        ${positions.map(p => `
          <div class="border rounded-lg p-4" style="border-color:${color === 'green' ? 'var(--c-primary)' : 'var(--c-border)'};background:${color === 'green' ? 'var(--c-primary-bg)' : '#FFF'};">
            <div class="flex justify-between items-center mb-2">
              <span class="font-medium" style="color:var(--c-text-title);">${escapeHtml(p.title || '未知')}</span>
              <span class="text-sm font-bold" style="color:var(--c-primary-text);">${p.score ?? '—'} 分</span>
            </div>
            <div class="w-full rounded-full h-1.5 mb-2" style="background:var(--c-border-light);">
              <div class="h-1.5 rounded-full" style="width:${Math.min(100, p.score || 0)}%;background:${barBg[color] || 'var(--c-primary)'};"></div>
            </div>
            <p class="text-sm" style="color:var(--c-text-body);">${escapeHtml(p.reason || '')}</p>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

window.exportMatchReport = async () => {
  const info = window._reportExport;
  if (!info || !info.resumeId || info.jobIds.length === 0) return;

  const { get } = await import('/public/assets/api.js');
  const jobIdsParam = info.jobIds.join(',');
  const r = await get(`/api/export/match-analysis/${info.resumeId}?jobIds=${encodeURIComponent(jobIdsParam)}`);

  if (r.success) {
    const blob = new Blob([r.data.content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = r.data.fileName || `match-analysis-${info.resumeId.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  } else {
    alert('导出失败: ' + (r.error?.message || '未知错误'));
  }
};

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
