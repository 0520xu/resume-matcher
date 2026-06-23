// ─── 简历管理（V5.2+ 支持 title、解析入口、批量解析、查看结构化字段）───

const STATUS_MAP = { parsed: '解析完毕', parsing: '解析中', pending: '未解析', failed: '解析失败' };
function statusText(s) { return STATUS_MAP[s] || s; }

let currentPage = 1;
const PAGE_SIZE = 10;
let selectedIds = new Set();
let allItems = [];
let searchQuery = '';
let searchTimer = null;

export async function render() {
  await loadList();
}

function updateBatchButton() {
  const btn = document.getElementById('batchParseBtn');
  if (!btn) return;
  const count = selectedIds.size;
  if (count > 0) {
    btn.disabled = false;
    btn.className = 'px-3 py-1.5 border rounded text-sm bg-orange-500 text-white hover:bg-orange-600';
    btn.textContent = `批量解析 (${count})`;
  } else {
    btn.disabled = true;
    btn.className = 'px-3 py-1.5 border rounded text-sm bg-gray-100 text-gray-400 cursor-not-allowed';
    btn.textContent = '批量解析';
  }
  // 联动删除按钮
  const delBtn = document.getElementById('batchDeleteBtn');
  if (!delBtn) return;
  delBtn.disabled = count === 0;
  delBtn.textContent = count > 0 ? `批量删除 (${count})` : '批量删除';
}

async function loadList() {
  const { get } = await import('/public/assets/api.js');
  const r = await get(`/api/resumes?page=${currentPage}&page_size=${PAGE_SIZE}${searchQuery ? '&search=' + encodeURIComponent(searchQuery) : ''}`);
  const data = r.data || { items: [], total: 0, page: 1, total_pages: 1 };
  allItems = data.items;
  selectedIds.clear();

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="max-w-5xl mx-auto p-6 space-y-5">
      <div class="flex justify-between items-start">
        <div>
          <h2 class="text-2xl font-bold tracking-tight" style="color:var(--c-text-title);">简历管理</h2>
          <p class="text-base mt-0.5" style="color:var(--c-text-muted);">管理简历库，支持上传、解析和优化</p>
        </div>
        <div class="flex gap-2">
          <button onclick="showUploadResume()" class="px-4 py-2 rounded text-base bg-white" style="border:1px solid var(--c-border);color:var(--c-text-body);" onmouseover="this.style.background='var(--c-bg-hover)'" onmouseout="this.style.background='white'">📄 上传文件</button>
          <button onclick="showAddResume()" class="px-4 py-2 rounded text-base shadow-sm" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">+ 添加简历</button>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <input type="text" class="border rounded px-3 py-2 text-sm w-44" style="border-color:var(--c-border);" placeholder="搜索姓名/内容..." value="${escapeHtml(searchQuery)}" oninput="onSearchResume(this.value)">
        <button id="batchParseBtn" onclick="batchParseSelected()" class="px-3 py-1.5 border rounded text-sm bg-gray-100 text-gray-400 cursor-not-allowed" disabled>批量解析</button>
        <button id="batchDeleteBtn" onclick="batchDeleteSelected()" class="px-3 py-1.5 border rounded text-sm bg-red-500 text-white disabled:opacity-50" disabled>批量删除</button>
      </div>
      <div class="bg-white rounded-xl overflow-hidden" style="border:1px solid var(--c-border);">
        <table class="w-full text-sm">
          <thead>
            <tr class="text-sm uppercase tracking-wider" style="color:var(--c-text-label);">
              <th class="w-14 px-4 py-3"><input type="checkbox" id="headerCb" class="sr-only" onchange="toggleSelectAll(this.checked)" ${data.items.length === 0 ? 'disabled' : ''}><span id="headerCheckSpan" onclick="document.getElementById('headerCb').click()" class="w-5 h-5 rounded flex items-center justify-center cursor-pointer" style="background:white;border:2px solid var(--c-border);"></span></th>
              <th class="text-left px-4 py-3 font-semibold">名称</th>
              <th class="text-left px-4 py-3 font-semibold">来源</th>
              <th class="text-left px-4 py-3 font-semibold">状态</th>
              <th class="text-left px-4 py-3 font-semibold">创建时间</th>
              <th class="text-right px-4 py-3 font-semibold">操作</th>
            </tr>
          </thead>
          <tbody>
            ${data.items.length === 0 ? '<tr><td colspan="6" class="px-4 py-8 text-center" style="color:var(--c-text-muted);">没有找到匹配的记录</td></tr>' : data.items.map(item => {
              const checked = selectedIds.has(item.id) ? 'checked' : '';
              const sc = item.status;
              const statusStyle = sc === 'parsed' ? 'background:#EDF5E8;color:#6B9E6B;border:1px solid #D8E8D0' : sc === 'parsing' ? 'background:#FFFBEB;color:#CA8A04;border:1px solid #FDE68A' : sc === 'failed' ? 'background:#FEE2E2;color:#DC2626;border:1px solid #FECACA' : 'background:#F3F4F6;color:#6B7280;border:1px solid #E5E7EB';
              const nameDisplay = item.title || '未命名简历';
              return `
              <tr class="border-t" style="border-color:var(--c-border-light);">
                <td class="px-4 py-3"><input type="checkbox" id="rowCb_${item.id}" class="row-checkbox sr-only" ${checked} onchange="toggleSelectItem('${item.id}', this.checked)"><span id="rowSpan_${item.id}" onclick="document.getElementById('rowCb_${item.id}').click()" class="w-5 h-5 rounded flex items-center justify-center cursor-pointer" style="background:${checked ? 'var(--c-primary)' : 'white'};border:2px solid ${checked ? 'var(--c-primary)' : 'var(--c-border)'};">${checked ? '<span class="text-white text-xs font-bold">✓</span>' : ''}</span></td>
                <td class="px-4 py-3 font-medium" style="color:var(--c-text-title);">${escapeHtml(nameDisplay)}</td>
                <td class="px-4 py-3" style="color:var(--c-text-muted);">${item.source_type || 'text'}</td>
                <td class="px-4 py-3"><span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-medium" style="${statusStyle}">${statusText(sc)}</span></td>
                <td class="px-4 py-3" style="color:var(--c-text-muted);">${item.created_at || ''}</td>
                <td class="px-4 py-3 text-right">
                  ${sc === 'pending' ? `<button onclick="parseResume('${item.id}')" style="color:var(--c-text-action);" class="hover:opacity-80 text-sm font-medium">解析</button>` : ''}
                  ${sc === 'failed' ? `<button onclick="parseResume('${item.id}')" style="color:var(--c-text-action);" class="hover:opacity-80 text-sm font-medium">重试</button>` : ''}
                  ${sc === 'parsing' ? `<span class="text-sm" style="color:var(--c-text-muted);">解析中...</span>` : ''}
                  <button onclick="viewResume('${item.id}')" class="text-sm font-medium hover:opacity-80" style="color:var(--c-text-action);">查看</button>
                  ${sc === 'parsed' ? `<button onclick="optimizeResume('${item.id}')" style="color:var(--c-text-action);" class="hover:opacity-80 text-sm font-medium">优化</button>` : ''}
                  <button onclick="deleteResume('${item.id}')" style="color:var(--c-text-action);" class="hover:opacity-80 text-sm font-medium">删除</button>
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

    <!-- 添加简历弹窗 -->
    <div id="addResumeModal" class="fixed inset-0 bg-black/40 backdrop-blur-sm hidden items-center justify-center">
      <div class="bg-white rounded-card p-6 w-full max-w-lg mx-4 shadow-xl">
        <h3 class="text-lg font-bold mb-4 text-gray-800">添加简历</h3>
        <input type="text" id="resumeTitle" class="w-full border rounded-lg px-3 py-2 text-sm mb-3" placeholder="简历名称（选填）">
        <textarea id="resumeText" rows="8" class="w-full border rounded-lg px-3 py-2 text-sm" placeholder="粘贴简历文本..."></textarea>
        <div class="flex justify-end gap-2 mt-4">
          <button onclick="closeAddResume()" class="px-4 py-2 border rounded-card text-sm hover:bg-gray-50 transition-colors">取消</button>
          <button onclick="submitResume()" class="px-4 py-2 bg-brand-600 text-white rounded-card text-sm hover:bg-brand-700 transition-colors">添加</button>
        </div>
      </div>
    </div>

    <!-- 上传文件弹窗 -->
    <div id="uploadResumeModal" class="fixed inset-0 bg-black/40 backdrop-blur-sm hidden items-center justify-center">
      <div class="bg-white rounded-card p-6 w-full max-w-lg mx-4 shadow-xl">
        <h3 class="text-lg font-bold mb-4 text-gray-800">上传简历文件</h3>
        <input type="text" id="uploadResumeTitle" class="w-full border rounded-lg px-3 py-2 text-sm mb-3" placeholder="简历名称（选填）">
        <p class="text-sm text-gray-500 mb-3">支持 txt / md / html / png / jpg / jpeg 格式</p>
        <input id="resumeFileInput" type="file" accept=".txt,.md,.html,.png,.jpg,.jpeg" class="w-full text-sm">
        <div class="flex justify-end gap-2 mt-4">
          <button onclick="closeUploadResume()" class="px-4 py-2 border rounded-card text-sm hover:bg-gray-50 transition-colors">取消</button>
          <button onclick="submitUploadResume()" class="px-4 py-2 bg-green-600 text-white rounded-card text-sm hover:bg-green-700 transition-colors">上传</button>
        </div>
      </div>
    </div>

    <!-- 查看简历弹窗 -->
    <div id="viewResumeModal" class="fixed inset-0 bg-black/40 backdrop-blur-sm hidden items-center justify-center">
      <div class="bg-white rounded-card p-6 w-full max-w-2xl mx-4 max-h-[80vh] flex flex-col shadow-xl">
        <h3 class="text-lg font-bold mb-4">简历详情</h3>
        <div id="viewResumeParsed" class="mb-4 hidden">
          <div class="grid grid-cols-2 gap-3 text-sm bg-blue-50 p-4 rounded border">
            <div><span class="text-gray-500">姓名：</span><span id="rv_name" class="font-medium"></span></div>
            <div><span class="text-gray-500">电话：</span><span id="rv_phone"></span></div>
            <div><span class="text-gray-500">邮箱：</span><span id="rv_email"></span></div>
            <div class="col-span-2"><span class="text-gray-500">个人总结：</span><span id="rv_summary"></span></div>
            <div class="col-span-2"><span class="text-gray-500">技能：</span><span id="rv_skills"></span></div>
            <div class="col-span-2"><span class="text-gray-500">经历：</span><span id="rv_experience"></span></div>
            <div class="col-span-2"><span class="text-gray-500">教育：</span><span id="rv_education"></span></div>
          </div>
        </div>
        <h4 class="text-sm font-bold text-gray-500 mb-2">原文</h4>
        <pre id="viewResumeContent" class="flex-1 overflow-y-auto bg-gray-50 p-4 rounded text-xs whitespace-pre-wrap border"></pre>
        <div class="flex justify-end mt-4">
          <button onclick="closeViewResume()" class="px-4 py-2 border rounded-card text-sm hover:bg-gray-50 transition-colors">关闭</button>
        </div>
      </div>
    </div>

    <!-- 优化结果弹窗 -->
    <div id="optimizeModal" class="fixed inset-0 bg-black/40 backdrop-blur-sm hidden items-center justify-center">
      <div class="bg-white rounded-card p-6 w-full max-w-2xl mx-4 max-h-[80vh] overflow-y-auto shadow-xl">
        <h3 class="text-lg font-bold mb-4">简历优化报告</h3>
        <div id="optimizeContent" class="text-sm space-y-4">
          <div class="text-gray-400">正在生成优化报告...</div>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button onclick="closeOptimize()" class="px-4 py-2 border rounded-card text-sm hover:bg-gray-50 transition-colors">关闭</button>
        </div>
      </div>
    </div>
  `;
  window.toggleSelectAll = toggleSelectAll;
  window.toggleSelectItem = toggleSelectItem;
  window.updateBatchButton = updateBatchButton;
}

// ─── 弹窗开关 ───
window.showAddResume = () => document.getElementById('addResumeModal')?.classList.replace('hidden', 'flex');
window.closeAddResume = () => document.getElementById('addResumeModal')?.classList.replace('flex', 'hidden');
window.showUploadResume = () => document.getElementById('uploadResumeModal')?.classList.replace('hidden', 'flex');
window.closeUploadResume = () => document.getElementById('uploadResumeModal')?.classList.replace('flex', 'hidden');
window.closeOptimize = () => document.getElementById('optimizeModal')?.classList.replace('flex', 'hidden');
window.closeViewResume = () => document.getElementById('viewResumeModal')?.classList.replace('flex', 'hidden');
window.viewResume = async (id) => {
  const { get } = await import('/public/assets/api.js');
  const r = await get(`/api/resumes/${id}`);
  const el = document.getElementById('viewResumeContent');
  const modal = document.getElementById('viewResumeModal');
  const parsedBox = document.getElementById('viewResumeParsed');
  if (r.success && r.data) {
    el.textContent = r.data.raw_text || '(无原文内容)';
    const d = r.data;
    const parsed = d.parsed_json || {};
    const name = d.name || parsed.name || '';
    const phone = d.phone || parsed.phone || '';
    const email = d.email || parsed.email || '';
    const summary = d.summary || parsed.summary || '';
    const skills = d.skills || parsed.skills || [];
    const experience = d.experience || parsed.experience || [];
    const education = d.education || parsed.education || '';
    if (name || phone || email || summary || skills.length || experience.length || education) {
      parsedBox.classList.remove('hidden');
      document.getElementById('rv_name').textContent = name || '—';
      document.getElementById('rv_phone').textContent = phone || '—';
      document.getElementById('rv_email').textContent = email || '—';
      document.getElementById('rv_summary').textContent = summary || '—';
      document.getElementById('rv_skills').textContent = Array.isArray(skills) ? skills.join('、') : (skills || '—');
      document.getElementById('rv_experience').textContent = Array.isArray(experience) ? experience.join('；') : (experience || '—');
      document.getElementById('rv_education').textContent = education || '—';
    } else {
      parsedBox.classList.add('hidden');
    }
  } else {
    parsedBox.classList.add('hidden');
    el.textContent = '加载失败: ' + (r.error?.message || '未知错误');
  }
  modal?.classList.replace('hidden', 'flex');
};
window.nextPage = () => { currentPage++; loadList(); };
window.prevPage = () => { if (currentPage > 1) { currentPage--; loadList(); } };
window.onSearchResume = (value) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { searchQuery = value; currentPage = 1; loadList(); }, 300);
};
window.clearSearchResume = () => {
  searchQuery = '';
  document.querySelector('#main input[placeholder*="搜索"]').value = '';
  currentPage = 1;
  loadList();
};

// ─── 选择 ───
function toggleSelectAll(checked) {
  if (checked) allItems.forEach(item => selectedIds.add(item.id));
  else selectedIds.clear();
  document.querySelectorAll('.row-checkbox').forEach(cb => cb.checked = checked);
  document.querySelectorAll('[id^="rowSpan_"]').forEach(span => {
    span.style.background = checked ? 'var(--c-primary)' : 'white';
    span.style.borderColor = checked ? 'var(--c-primary)' : 'var(--c-border)';
    span.innerHTML = checked ? '<span class="text-white text-xs font-bold">✓</span>' : '';
  });
  // 更新表头 checkbox 视觉
  const headerSpan = document.getElementById('headerCheckSpan');
  if (headerSpan) {
    headerSpan.style.background = checked ? 'var(--c-primary)' : 'white';
    headerSpan.style.borderColor = checked ? 'var(--c-primary)' : 'var(--c-border)';
    headerSpan.innerHTML = checked ? '<span class="text-white text-xs font-bold">✓</span>' : '';
  }
  updateBatchButton();
};
function toggleSelectItem(id, checked) {
  if (checked) selectedIds.add(id); else selectedIds.delete(id);
  const rowSpan = document.getElementById('rowSpan_' + id);
  if (rowSpan) {
    rowSpan.style.background = checked ? 'var(--c-primary)' : 'white';
    rowSpan.style.borderColor = checked ? 'var(--c-primary)' : 'var(--c-border)';
    rowSpan.innerHTML = checked ? '<span class="text-white text-xs font-bold">✓</span>' : '';
  }
  const headerCb = document.querySelector('thead input[type="checkbox"]');
  if (headerCb) headerCb.checked = selectedIds.size === allItems.length && allItems.length > 0;
  const headerSpan = document.getElementById('headerCheckSpan');
  if (headerSpan) {
    const allChecked = selectedIds.size === allItems.length && allItems.length > 0;
    headerSpan.style.background = allChecked ? 'var(--c-primary)' : 'white';
    headerSpan.style.borderColor = allChecked ? 'var(--c-primary)' : 'var(--c-border)';
    headerSpan.innerHTML = allChecked ? '<span class="text-white text-xs font-bold">✓</span>' : '';
  }
  updateBatchButton();
};

// ─── 添加简历（粘贴 → pending，不触发解析）───
window.submitResume = async () => {
  const text = document.getElementById('resumeText')?.value;
  if (!text) return;
  const title = document.getElementById('resumeTitle')?.value?.trim() || undefined;
  const { post } = await import('/public/assets/api.js');
  await post('/api/resumes', { raw_text: text, title });
  window.closeAddResume();
  document.getElementById('resumeText').value = '';
  document.getElementById('resumeTitle').value = '';
  loadList();
};

// ─── 上传文件（创建为 pending，不自动解析）───
window.submitUploadResume = async () => {
  const input = document.getElementById('resumeFileInput');
  const file = input?.files?.[0];
  if (!file) return;
  const title = document.getElementById('uploadResumeTitle')?.value?.trim() || undefined;

  const buf = await file.arrayBuffer();
  const base64 = btoa(new Uint8Array(buf).reduce((d, b) => d + String.fromCharCode(b), ''));

  const { post } = await import('/public/assets/api.js');
  const r = await post('/api/resumes/upload', { file_name: file.name, file_data: base64, title });
  window.closeUploadResume();
  input.value = '';
  document.getElementById('uploadResumeTitle').value = '';
  if (r.success) {
    loadList();
  } else {
    alert('上传失败: ' + (r.error?.message || '未知错误'));
  }
};

// ─── 单条解析 / 重试 ───
window.parseResume = async (id) => {
  const { post } = await import('/public/assets/api.js');
  const r = await post(`/api/resumes/${id}/parse`, {});
  if (r.success) {
    loadList();
  } else {
    alert('解析失败: ' + (r.error?.message || '未知错误'));
  }
};

// ─── 批量解析 ───
window.batchParseSelected = async () => {
  if (selectedIds.size === 0) return;
  const ids = Array.from(selectedIds);
  const btn = document.getElementById('batchParseBtn');
  btn.disabled = true;
  btn.textContent = `解析中 (${ids.length})...`;

  const { post } = await import('/public/assets/api.js');
  const r = await post('/api/resumes/batch-parse', { ids });
  selectedIds.clear();
  loadList();

  if (r.success && r.data?.results) {
    const parsed = r.data.results.filter(x => x.status === 'parsed').length;
    const failed = r.data.results.filter(x => x.status === 'failed').length;
    const skipped = r.data.results.filter(x => x.status === 'skipped').length;
    const msg = [`解析完成：${parsed} 成功`];
    if (failed > 0) msg.push(`${failed} 失败`);
    if (skipped > 0) msg.push(`${skipped} 跳过（已在解析中）`);
    alert(msg.join('，'));
  }
};

// ─── 优化 ───
window.optimizeResume = async (id) => {
  document.getElementById('optimizeModal')?.classList.replace('hidden', 'flex');
  document.getElementById('optimizeContent').innerHTML = '<div class="text-gray-400">正在生成优化报告...</div>';

  const { post } = await import('/public/assets/api.js');
  const r = await post(`/api/resumes/${id}/optimize`, {});
  const el = document.getElementById('optimizeContent');

  if (!r.success) {
    el.innerHTML = `<div class="text-red-500">优化失败: ${r.error?.message || '未知错误'}</div>`;
    return;
  }

  const data = r.data;
  let html = '';

  if (data.optimized_text) {
    html += `<div><h4 class="font-bold mb-1">优化后简历</h4><pre class="bg-gray-50 p-3 rounded text-xs whitespace-pre-wrap">${escapeHtml(data.optimized_text)}</pre></div>`;
  }

  if (data.suggestions?.length > 0) {
    html += `<div><h4 class="font-bold mb-1">优化建议</h4><ul class="list-decimal list-inside space-y-1">${data.suggestions.map(s => `<li class="text-gray-700">${escapeHtml(s)}</li>`).join('')}</ul></div>`;
  }

  if (data.recommended_positions?.length > 0) {
    html += `<div><h4 class="font-bold mb-1">建议投递岗位</h4><ul class="list-disc list-inside">${data.recommended_positions.map(p => `<li class="text-gray-700">${escapeHtml(p)}</li>`).join('')}</ul></div>`;
  }

  if (data.position_reason) {
    html += `<div><h4 class="font-bold mb-1">推荐原因</h4><p class="text-gray-700">${escapeHtml(data.position_reason)}</p></div>`;
  }

  if (data.improvement_priority?.length > 0) {
    html += `<div><h4 class="font-bold mb-1">改进优先级</h4><ol class="list-decimal list-inside">${data.improvement_priority.map(p => `<li class="text-gray-700">${escapeHtml(p)}</li>`).join('')}</ol></div>`;
  }

  if (data.id) {
    html += `<div class="mt-4"><button onclick="exportOptimization('${data.id}')" class="px-4 py-2 bg-purple-600 text-white rounded-lg text-sm hover:bg-purple-700">导出 Markdown</button></div>`;
  }

  el.innerHTML = html;
};

window.exportOptimization = async (id) => {
  const { get } = await import('/public/assets/api.js');
  const r = await get(`/api/export/resume-optimization/${id}`);
  if (r.success) {
    const blob = new Blob([r.data.content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = r.data.fileName || `optimization-${id.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }
};

// ─── 删除 ───
window.deleteResume = async (id) => {
  if (!confirm('确认删除？此操作不可恢复。')) return;
  selectedIds.delete(id);
  const { del } = await import('/public/assets/api.js');
  await del('/api/resumes/' + id);
  loadList();
};

// ─── 批量删除 ───
window.batchDeleteSelected = async () => {
  if (selectedIds.size === 0) return;
  const ids = Array.from(selectedIds);
  if (!confirm(`确认删除 ${ids.length} 条简历？此操作不可恢复。`)) return;
  const { post } = await import('/public/assets/api.js');
  const r = await post('/api/resumes/batch-delete', { ids });
  selectedIds.clear();
  loadList();
  if (r.success) {
    const msg = `已删除 ${r.data.deleted} 条` + (r.data.not_found > 0 ? `，${r.data.not_found} 条未找到` : '');
    alert(msg);
  } else {
    alert('批量删除失败: ' + (r.error?.message || '未知错误'));
  }
};

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
