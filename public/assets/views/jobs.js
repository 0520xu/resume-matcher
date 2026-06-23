// ─── 岗位管理（查看/编辑/搜索/投递状态/匹配回显）───

const APPLY_STATUS_MAP = { none: '未投递', applied: '已投递', interview: '面试中', rejected: '已淘汰', offer: '已录用', accepted: '已入职' };
function applyStatusText(s) { return APPLY_STATUS_MAP[s] || s; }

let currentPage = 1;
const PAGE_SIZE = 10;
let searchQuery = '';
let statusFilter = '';
let searchTimer = null;
let selectedIds = new Set();
let allItems = [];

export async function render() {
  await loadList();
}

async function loadList() {
  const { get, post, del } = await import('/public/assets/api.js');
  const params = `page=${currentPage}&page_size=${PAGE_SIZE}${searchQuery ? '&search=' + encodeURIComponent(searchQuery) : ''}${statusFilter ? '&apply_status=' + statusFilter : ''}`;
  const r = await get(`/api/jobs?${params}`);
  const data = r.data || { items: [], total: 0, page: 1, total_pages: 1 };
  allItems = data.items;
  selectedIds.clear();

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="max-w-5xl mx-auto p-6 space-y-5">
      <div class="flex justify-between items-start">
        <div>
          <h2 class="text-2xl font-bold tracking-tight" style="color:var(--c-text-title);">岗位管理</h2>
          <p class="text-base mt-0.5" style="color:var(--c-text-muted);">管理目标岗位，支持上传和公司信息查询</p>
        </div>
        <div class="flex gap-2">
          <button onclick="showUploadJob()" class="px-4 py-2 rounded text-base bg-white" style="border:1px solid var(--c-border);color:var(--c-text-body);" onmouseover="this.style.background='var(--c-bg-hover)'" onmouseout="this.style.background='white'">📄 上传文件</button>
          <button onclick="showAddJob()" class="px-4 py-2 rounded text-base shadow-sm" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">+ 添加岗位</button>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <input id="jobSearch" type="text" class="border rounded px-3 py-2 text-sm w-44" style="border-color:var(--c-border);" placeholder="搜索公司/职位/内容..." value="${escapeHtml(searchQuery)}" oninput="onSearchJob(this.value)">
        <select class="border rounded px-3 py-2 text-sm" style="border-color:var(--c-border);" onchange="onFilterStatus(this.value)">
          <option value="">全部状态</option>
          ${Object.entries(APPLY_STATUS_MAP).map(([k, v]) => `<option value="${k}" ${statusFilter === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
        <button id="batchDeleteBtn" onclick="batchDeleteSelected()" class="px-3 py-1.5 border rounded text-sm disabled:opacity-50" style="background:var(--c-primary);color:white;border-color:var(--c-primary);" disabled>批量删除</button>
        <button id="batchAnalyzeBtn" onclick="batchAnalyzeCompany()" class="px-3 py-1.5 border rounded text-sm disabled:opacity-50" style="background:var(--c-accent);color:white;border-color:var(--c-accent);" disabled>批量分析公司</button>
      </div>
      <div class="bg-white rounded-xl overflow-hidden" style="border:1px solid var(--c-border);">
        <table class="w-full text-sm">
          <thead>
            <tr class="text-sm uppercase tracking-wider" style="color:var(--c-text-label);">
              <th class="w-14 px-4 py-3"><input type="checkbox" id="jobHeaderCb" class="sr-only" onchange="toggleSelectAll(this.checked)" ${data.items.length === 0 ? 'disabled' : ''}><span id="jobHeaderSpan" onclick="document.getElementById('jobHeaderCb').click()" class="w-5 h-5 rounded flex items-center justify-center cursor-pointer" style="background:white;border:2px solid var(--c-border);"></span></th>
              <th class="text-left px-4 py-3 font-semibold">公司</th>
              <th class="text-left px-4 py-3 font-semibold">职位</th>
              <th class="text-left px-4 py-3 font-semibold">状态</th>
              <th class="text-left px-4 py-3 font-semibold">来源</th>
              <th class="text-left px-4 py-3 font-semibold">创建时间</th>
              <th class="text-right px-4 py-3 font-semibold">操作</th>
            </tr>
          </thead>
          <tbody>
            ${data.items.length === 0 ? '<tr><td colspan="7" class="px-4 py-8 text-center" style="color:var(--c-text-muted);">没有找到匹配的记录</td></tr>' : data.items.map(item => {
              const as = item.apply_status || 'none';
              const asStyle = as === 'none' ? 'background:#F3F4F6;color:#6B7280;border:1px solid #E5E7EB' : as === 'applied' ? 'background:#EFF6FF;color:#2563EB;border:1px solid #BFDBFE' : as === 'interview' ? 'background:#FFFBEB;color:#CA8A04;border:1px solid #FDE68A' : as === 'rejected' ? 'background:#FEE2E2;color:#DC2626;border:1px solid #FECACA' : as === 'offer' ? 'background:#EDF5E8;color:#6B9E6B;border:1px solid #D8E8D0' : 'background:#F3E8FF;color:#9333EA;border:1px solid #E9D5FF';
              const checked = selectedIds.has(item.id) ? 'checked' : '';
              return `
              <tr class="border-t" style="border-color:var(--c-border-light);">
                <td class="px-4 py-3"><input type="checkbox" id="jobRowCb_${item.id}" class="row-checkbox sr-only" ${checked} onchange="toggleSelectItem('${item.id}', this.checked)"><span id="jobRowSpan_${item.id}" onclick="document.getElementById('jobRowCb_${item.id}').click()" class="w-5 h-5 rounded flex items-center justify-center cursor-pointer" style="background:${checked ? 'var(--c-primary)' : 'white'};border:2px solid ${checked ? 'var(--c-primary)' : 'var(--c-border)'};">${checked ? '<span class="text-white text-xs font-bold">✓</span>' : ''}</span></td>
                <td class="px-4 py-3 font-medium" style="color:var(--c-text-title);">${item.company_name || '—'}</td>
                <td class="px-4 py-3" style="color:var(--c-text-title);">${item.position || '—'}</td>
                <td class="px-4 py-3"><span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-medium" style="${asStyle}">${APPLY_STATUS_MAP[as]}</span></td>
                <td class="px-4 py-3" style="color:var(--c-text-muted);">${item.source_type || 'text'}</td>
                <td class="px-4 py-3" style="color:var(--c-text-muted);">${item.created_at || ''}</td>
                <td class="px-4 py-3 text-right" style="white-space:nowrap;">
                  <button onclick="viewJob('${item.id}')" class="text-sm font-medium hover:opacity-80" style="color:var(--c-text-action);">查看</button>
                  <button onclick="showEditJob('${item.id}')" class="text-sm font-medium hover:opacity-80" style="color:var(--c-text-action);">编辑</button>
                  ${item.company_name ? `<button onclick="analyzeCompany('${item.id}')" class="text-sm font-medium hover:opacity-80" style="color:var(--c-text-action);">分析公司</button>` : ''}
                  <button onclick="deleteJob('${item.id}')" class="text-sm font-medium hover:opacity-80" style="color:var(--c-text-action);">删除</button>
                </td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      <div class="flex justify-between items-center text-sm" style="color:var(--c-text-muted);">
        <span>共 ${data.total} 条，第 ${data.page}/${data.total_pages} 页</span>
        <div class="space-x-2">
          <button onclick="prevPage()" class="px-3 py-1 border rounded hover:bg-gray-100 transition-colors ${currentPage <= 1 ? 'opacity-50' : ''}" style="border-color:var(--c-border);">上一页</button>
          <button onclick="nextPage()" class="px-3 py-1 border rounded hover:bg-gray-100 transition-colors ${currentPage >= data.total_pages ? 'opacity-50' : ''}" style="border-color:var(--c-border);">下一页</button>
        </div>
      </div>
    </div>

    <!-- 查看岗位弹窗 -->
    <div id="viewJobModal" class="fixed inset-0 bg-black/40 backdrop-blur-sm hidden items-center justify-center">
      <div class="bg-white rounded-card p-6 w-full max-w-2xl mx-4 max-h-[80vh] flex flex-col shadow-xl">
        <h3 class="text-lg font-bold mb-4 text-gray-800">岗位原文</h3>
        <pre id="viewJobContent" class="flex-1 overflow-y-auto bg-gray-50 p-4 rounded text-xs whitespace-pre-wrap border"></pre>
        <div id="viewJobMatches" class="mt-4 hidden">
          <h4 class="text-sm font-bold mb-2">匹配结果</h4>
          <div id="viewJobMatchesList" class="space-y-1 max-h-40 overflow-y-auto"></div>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button id="viewJobMatchBtn" class="px-4 py-2 bg-orange-500 text-white rounded-card text-sm hover:bg-orange-600 transition-colors hidden">拿去匹配</button>
          <button onclick="closeViewJob()" class="px-4 py-2 border rounded-card text-sm hover:bg-gray-50 transition-colors">关闭</button>
        </div>
      </div>
    </div>

    <!-- 添加岗位弹窗 -->
    <div id="addJobModal" class="fixed inset-0 bg-black/40 backdrop-blur-sm hidden items-center justify-center">
      <div class="bg-white rounded-card p-6 w-full max-w-lg mx-4 shadow-xl">
        <h3 class="text-lg font-bold mb-4 text-gray-800">添加岗位</h3>
        <div class="space-y-3">
          <input id="jobCompany" class="w-full border rounded-lg px-3 py-2 text-sm" placeholder="公司名称">
          <input id="jobPosition" class="w-full border rounded-lg px-3 py-2 text-sm" placeholder="职位名称">
          <textarea id="jobText" rows="6" class="w-full border rounded-lg px-3 py-2 text-sm" placeholder="粘贴岗位描述..."></textarea>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button onclick="closeAddJob()" class="px-4 py-2 border rounded-card text-sm hover:bg-gray-50 transition-colors">取消</button>
          <button onclick="submitJob()" class="px-4 py-2 bg-brand-600 text-white rounded-card text-sm hover:bg-brand-700 transition-colors">添加</button>
        </div>
      </div>
    </div>

    <!-- 上传文件弹窗 -->
    <div id="uploadJobModal" class="fixed inset-0 bg-black/40 backdrop-blur-sm hidden items-center justify-center">
      <div class="bg-white rounded-card p-6 w-full max-w-lg mx-4 shadow-xl">
        <h3 class="text-lg font-bold mb-4 text-gray-800">上传岗位文件</h3>
        <p class="text-sm text-gray-500 mb-3">支持 txt / md / html / png / jpg / jpeg 格式</p>
        <input id="jobFileInput" type="file" accept=".txt,.md,.html,.png,.jpg,.jpeg" class="w-full text-sm" multiple>
        <div class="flex justify-end gap-2 mt-4">
          <button onclick="closeUploadJob()" class="px-4 py-2 border rounded-card text-sm hover:bg-gray-50 transition-colors">取消</button>
          <button onclick="submitUploadJob()" class="px-4 py-2 bg-green-600 text-white rounded-card text-sm hover:bg-green-700 transition-colors">上传</button>
        </div>
      </div>
    </div>

    <!-- 编辑岗位弹窗 -->
    <div id="editJobModal" class="fixed inset-0 bg-black/40 backdrop-blur-sm hidden items-center justify-center">
      <div class="bg-white rounded-card p-6 w-full max-w-lg mx-4 shadow-xl">
        <h3 class="text-lg font-bold mb-4 text-gray-800">编辑岗位</h3>
        <div class="space-y-3">
          <input id="editJobCompany" class="w-full border rounded-lg px-3 py-2 text-sm" placeholder="公司名称">
          <input id="editJobPosition" class="w-full border rounded-lg px-3 py-2 text-sm" placeholder="职位名称">
          <textarea id="editJobText" rows="6" class="w-full border rounded-lg px-3 py-2 text-sm" placeholder="岗位描述..."></textarea>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button onclick="closeEditJob()" class="px-4 py-2 border rounded-card text-sm hover:bg-gray-50 transition-colors">取消</button>
          <button onclick="submitEditJob()" class="px-4 py-2 bg-brand-600 text-white rounded-card text-sm hover:bg-brand-700 transition-colors">保存</button>
        </div>
      </div>
    </div>

    <!-- 公司分析结果弹窗 -->
    <div id="companyModal" class="fixed inset-0 bg-black/40 backdrop-blur-sm hidden items-center justify-center">
      <div class="bg-white rounded-card p-6 w-full max-w-lg mx-4 max-h-[70vh] overflow-y-auto shadow-xl">
        <h3 class="text-lg font-bold mb-4 text-gray-800">公司分析结果</h3>
        <div id="companyContent" class="text-sm space-y-3">
          <div class="text-gray-400">正在查询...</div>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button onclick="closeCompanyModal()" class="px-4 py-2 border rounded-card text-sm hover:bg-gray-50 transition-colors">关闭</button>
        </div>
      </div>
    </div>
  `;
  window.toggleSelectAll = toggleSelectAll;
  window.toggleSelectItem = toggleSelectItem;
  window.updateBatchButtons = updateBatchButtons;
}

window.showAddJob = () => document.getElementById('addJobModal')?.classList.replace('hidden', 'flex');
window.closeAddJob = () => document.getElementById('addJobModal')?.classList.replace('flex', 'hidden');
window.showUploadJob = () => document.getElementById('uploadJobModal')?.classList.replace('hidden', 'flex');
window.closeUploadJob = () => document.getElementById('uploadJobModal')?.classList.replace('flex', 'hidden');
window.closeCompanyModal = () => document.getElementById('companyModal')?.classList.replace('flex', 'hidden');
window.closeViewJob = () => document.getElementById('viewJobModal')?.classList.replace('flex', 'hidden');
window.closeEditJob = () => document.getElementById('editJobModal')?.classList.replace('flex', 'hidden');
window.nextPage = () => { currentPage++; loadList(); };
window.prevPage = () => { if (currentPage > 1) { currentPage--; loadList(); } };
window.onSearchJob = (value) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { searchQuery = value; currentPage = 1; loadList(); }, 300);
};
window.clearSearchJob = () => {
  searchQuery = '';
  document.getElementById('jobSearch').value = '';
  currentPage = 1;
  loadList();
};
window.onFilterStatus = (value) => { statusFilter = value; currentPage = 1; loadList(); };

window.updateApplyStatus = async (id, status) => {
  const { put } = await import('/public/assets/api.js');
  await put(`/api/jobs/${id}/status`, { apply_status: status });
};

window.viewJob = async (id) => {
  const { get } = await import('/public/assets/api.js');
  const r = await get(`/api/jobs/${id}`);
  const el = document.getElementById('viewJobContent');
  const modal = document.getElementById('viewJobModal');
  const titleEl = modal?.querySelector('h3');
  const matchBtn = document.getElementById('viewJobMatchBtn');
  if (r.success && r.data) {
    const d = r.data;
    const label = [d.company_name, d.position].filter(Boolean).join(' · ');
    if (titleEl) titleEl.textContent = label ? `岗位原文 — ${label}` : '岗位原文';
    el.textContent = d.raw_text || '(无原文内容)';
    if (matchBtn) {
      matchBtn.classList.remove('hidden');
      matchBtn.onclick = () => { window.location.hash = '#matching'; };
    }
    const mr = await get(`/api/results?job_id=${id}&page_size=5`);
    const matchesBox = document.getElementById('viewJobMatches');
    const matchesList = document.getElementById('viewJobMatchesList');
    if (mr.success && mr.data?.items?.length > 0) {
      matchesBox.classList.remove('hidden');
      matchesList.innerHTML = mr.data.items.map(m => `
        <div class="flex justify-between items-center text-xs bg-gray-50 px-3 py-1.5 rounded">
          <span>${escapeHtml(m.resume_name || '未知简历')}</span>
          <span class="font-medium ${m.score >= 70 ? 'text-green-600' : m.score >= 50 ? 'text-yellow-600' : 'text-red-600'}">${m.score ?? '—'}分</span>
        </div>
      `).join('');
    } else {
      matchesBox.classList.add('hidden');
    }
  } else {
    if (titleEl) titleEl.textContent = '岗位原文';
    el.textContent = '加载失败: ' + (r.error?.message || '未知错误');
    if (matchBtn) matchBtn.classList.add('hidden');
  }
  modal?.classList.replace('hidden', 'flex');
};

let editingJobId = null;

window.showEditJob = async (id) => {
  editingJobId = id;
  const { get } = await import('/public/assets/api.js');
  const r = await get(`/api/jobs/${id}`);
  if (r.success && r.data) {
    document.getElementById('editJobCompany').value = r.data.company_name || '';
    document.getElementById('editJobPosition').value = r.data.position || '';
    document.getElementById('editJobText').value = r.data.raw_text || '';
  }
  document.getElementById('editJobModal')?.classList.replace('hidden', 'flex');
};

window.submitEditJob = async () => {
  if (!editingJobId) return;
  const company = document.getElementById('editJobCompany')?.value;
  const position = document.getElementById('editJobPosition')?.value;
  const text = document.getElementById('editJobText')?.value;
  const { put } = await import('/public/assets/api.js');
  const body = {};
  if (company !== undefined) body.company_name = company;
  if (position !== undefined) body.position = position;
  if (text) body.raw_text = text;
  const r = await put(`/api/jobs/${editingJobId}`, body);
  window.closeEditJob();
  if (r.success) {
    loadList();
  } else {
    alert('编辑失败: ' + (r.error?.message || '未知错误'));
  }
};

window.submitJob = async () => {
  const text = document.getElementById('jobText')?.value;
  const company = document.getElementById('jobCompany')?.value;
  const position = document.getElementById('jobPosition')?.value;
  if (!text) return;
  const { post } = await import('/public/assets/api.js');
  await post('/api/jobs', { raw_text: text, company_name: company, position });
  window.closeAddJob();
  document.getElementById('jobText').value = '';
  loadList();
};

window.submitUploadJob = async () => {
  const input = document.getElementById('jobFileInput');
  const files = input?.files;
  if (!files || files.length === 0) return;

  const { post } = await import('/public/assets/api.js');
  const results = [];
  for (const file of files) {
    const buf = await file.arrayBuffer();
    const base64 = btoa(new Uint8Array(buf).reduce((d, b) => d + String.fromCharCode(b), ''));
    try {
      const r = await post('/api/jobs/upload', { file_name: file.name, file_data: base64 });
      results.push({ name: file.name, success: r.success, data: r.data });
    } catch (e) {
      results.push({ name: file.name, success: false, error: e.message });
    }
  }
  window.closeUploadJob();
  input.value = '';
  loadList();
  const successCount = results.filter(r => r.success).length;
  alert(`上传完成：${successCount}/${files.length} 个成功`);
};

window.deleteJob = async (id) => {
  if (!confirm('确认删除？关联的匹配结果和队列任务将被级联删除，不可恢复。')) return;
  const { del } = await import('/public/assets/api.js');
  await del('/api/jobs/' + id);
  loadList();
};

// ─── 选择控制 ───
function toggleSelectAll(checked) {
  if (checked) allItems.forEach(item => selectedIds.add(item.id));
  else selectedIds.clear();
  document.querySelectorAll('.row-checkbox').forEach(cb => cb.checked = checked);
  document.querySelectorAll('[id^="jobRowSpan_"]').forEach(span => {
    span.style.background = checked ? 'var(--c-primary)' : 'white';
    span.style.borderColor = checked ? 'var(--c-primary)' : 'var(--c-border)';
    span.innerHTML = checked ? '<span class="text-white text-xs font-bold">✓</span>' : '';
  });
  const headerSpan = document.getElementById('jobHeaderSpan');
  if (headerSpan) {
    headerSpan.style.background = 'white';
    headerSpan.style.borderColor = 'var(--c-border)';
    headerSpan.innerHTML = '';
  }
  if (checked && allItems.length > 0) {
    headerSpan.style.background = 'var(--c-primary)';
    headerSpan.style.borderColor = 'var(--c-primary)';
    headerSpan.innerHTML = '<span class="text-white text-xs font-bold">✓</span>';
  }
  updateBatchButtons();
};
function toggleSelectItem(id, checked) {
  if (checked) selectedIds.add(id); else selectedIds.delete(id);
  const rowSpan = document.getElementById('jobRowSpan_' + id);
  if (rowSpan) {
    rowSpan.style.background = checked ? 'var(--c-primary)' : 'white';
    rowSpan.style.borderColor = checked ? 'var(--c-primary)' : 'var(--c-border)';
    rowSpan.innerHTML = checked ? '<span class="text-white text-xs font-bold">✓</span>' : '';
  }
  const allChecked = selectedIds.size === allItems.length && allItems.length > 0;
  const headerSpan = document.getElementById('jobHeaderSpan');
  if (headerSpan) {
    headerSpan.style.background = allChecked ? 'var(--c-primary)' : 'white';
    headerSpan.style.borderColor = allChecked ? 'var(--c-primary)' : 'var(--c-border)';
    headerSpan.innerHTML = allChecked ? '<span class="text-white text-xs font-bold">✓</span>' : '';
  }
  updateBatchButtons();
};
function updateBatchButtons() {
  const count = selectedIds.size;
  const delBtn = document.getElementById('batchDeleteBtn');
  if (delBtn) { delBtn.disabled = count === 0; delBtn.textContent = count > 0 ? `批量删除 (${count})` : '批量删除'; }
  const azBtn = document.getElementById('batchAnalyzeBtn');
  if (azBtn) { azBtn.disabled = count === 0; azBtn.textContent = count > 0 ? `批量分析 (${count})` : '批量分析公司'; }
}

// ─── 批量删除 ───
window.batchDeleteSelected = async () => {
  if (selectedIds.size === 0) return;
  const ids = Array.from(selectedIds);
  if (!confirm(`确认删除 ${ids.length} 条岗位？关联的匹配结果和队列任务也将被级联删除，不可恢复。`)) return;
  const { post } = await import('/public/assets/api.js');
  const r = await post('/api/jobs/batch-delete', { ids });
  selectedIds.clear();
  loadList();
  if (r.success) {
    const msg = `已删除 ${r.data.deleted} 条` + (r.data.not_found > 0 ? `，${r.data.not_found} 条未找到` : '');
    alert(msg);
  } else {
    alert('批量删除失败: ' + (r.error?.message || '未知错误'));
  }
};

window.analyzeCompany = async (id) => {
  document.getElementById('companyModal')?.classList.replace('hidden', 'flex');
  document.getElementById('companyContent').innerHTML = '<div class="text-gray-400">正在查询公司信息...</div>';

  const { post } = await import('/public/assets/api.js');
  const r = await post(`/api/jobs/${id}/analyze-company`, {});
  const el = document.getElementById('companyContent');

  if (!r.success) {
    el.innerHTML = `<div class="text-red-500">查询失败: ${r.error?.message || '未知错误'}</div>`;
    return;
  }

  const data = r.data;
  el.innerHTML = `
    <div><strong>公司名称：</strong>${escapeHtml(data.company_name)}</div>
    <div><strong>查询状态：</strong><span class="${data.search_status === 'success' ? 'text-green-600' : 'text-red-600'}">${data.search_status}</span></div>
    ${data.company_overview ? `<div><strong>公司概况：</strong><p class="text-gray-700 mt-1">${escapeHtml(data.company_overview)}</p></div>` : ''}
    ${data.benefits ? `<div><strong>福利待遇：</strong><p class="text-gray-700 mt-1">${escapeHtml(data.benefits)}</p></div>` : ''}
    ${data.reputation ? `<div><strong>口碑评价：</strong><p class="text-gray-700 mt-1">${escapeHtml(data.reputation)}</p></div>` : ''}
    ${data.growth_potential ? `<div><strong>发展前景：</strong><p class="text-gray-700 mt-1">${escapeHtml(data.growth_potential)}</p></div>` : ''}
    ${data.source ? `<div class="text-xs text-gray-400 mt-2">信息来源：${escapeHtml(data.source)}</div>` : ''}
    ${data.error ? `<div class="text-red-500 mt-2">错误信息：${escapeHtml(data.error)}</div>` : ''}
  `;
};

// ─── 批量分析公司 ───
window.batchAnalyzeCompany = async () => {
  if (selectedIds.size === 0) return;
  const ids = Array.from(selectedIds);
  if (!confirm(`确认分析 ${ids.length} 条岗位的公司信息？将联网查询并消耗 AI 费用。`)) return;
  document.getElementById('companyModal')?.classList.replace('hidden', 'flex');
  document.getElementById('companyContent').innerHTML = '<div class="text-gray-400">正在批量查询，请稍候...</div>';
  const { post } = await import('/public/assets/api.js');
  const r = await post('/api/jobs/batch-analyze-company', { ids });
  selectedIds.clear();
  loadList();
  const el = document.getElementById('companyContent');
  if (r.success && r.data) {
    const d = r.data;
    let html = `<div class="mb-3"><strong>批量分析完成</strong></div>`;
    html += `<div class="text-sm text-gray-600 mb-3">共 ${d.summary.total} 条，成功 ${d.summary.success}，失败 ${d.summary.failed}，跳过 ${d.summary.skipped}</div>`;
    html += `<div class="max-h-60 overflow-y-auto space-y-1 text-xs">`;
    d.results.forEach(res => {
      const statusIcon = res.status === 'success' ? '✅' : res.status === 'failed' ? '❌' : '⏭️';
      html += `<div class="flex justify-between bg-gray-50 px-3 py-1.5 rounded">`;
      html += `<span>${statusIcon} ${escapeHtml(res.company_name || '未知')}</span>`;
      html += `<span class="${res.status === 'success' ? 'text-green-600' : 'text-red-500'}">${res.status === 'success' ? '成功' : (res.error || '失败')}</span>`;
      html += `</div>`;
    });
    html += `</div>`;
    el.innerHTML = html;
  } else {
    el.innerHTML = `<div class="text-red-500">批量分析失败: ${r.error?.message || '未知错误'}</div>`;
  }
};

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
