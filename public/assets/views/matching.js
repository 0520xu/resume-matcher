// ─── 匹配分析（V5.2 左右分栏 + 自动队列 + 报告跳转）───

let currentPage = 1;
const PAGE_SIZE = 50;
let totalJobs = 0;

export async function render() {
  const hasHash = window.location.hash.includes('?');
  const params = new URLSearchParams(window.location.hash.split('?')[1] || '');

  if (params.get('status') === 'processing') {
    await renderMatching(params.get('resumeId'));
    return;
  }

  await renderMatching();
}

async function renderMatching(selectResumeId) {
  const { get } = await import('/public/assets/api.js');
  const [resumesRes, jobsRes] = await Promise.all([
    get('/api/resumes?page_size=100&status=parsed'),
    get(`/api/jobs?page=${currentPage}&page_size=${PAGE_SIZE}`),
  ]);

  const resumes = resumesRes.data?.items || [];
  const jobsData = jobsRes.data || { items: [], total: 0, page: 1, total_pages: 1 };
  totalJobs = jobsData.total || 0;

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="h-full flex flex-col">
      <!-- 主体区域：左右各 50% -->
      <div class="flex-1 flex min-h-0">
        <!-- 左侧：简历列表 -->
        <div class="w-1/2 p-4 overflow-y-auto" style="border-right:1px solid var(--c-border-light);">
          <h3 class="font-bold text-sm mb-3 uppercase tracking-wider" style="color:var(--c-text-label);">选择简历</h3>
          <span class="text-sm" style="color:var(--c-text-label);">${resumes.length} 份</span>
          <div class="space-y-2">
            ${resumes.map(r => `
              <div class="rounded-xl border p-3 cursor-pointer transition-colors resume-card ${r.id === selectResumeId ? 'selected' : ''}" style="border-color:var(--c-border);background:white;${r.id === selectResumeId ? 'border-left:4px solid var(--c-primary);background:#FDF6F4;' : ''}" onclick="selectResumeCard(this, '${r.id}')">
                <label class="flex items-center gap-3 cursor-pointer">
                  <input type="radio" name="resumeSelect" value="${r.id}" ${r.id === selectResumeId ? 'checked' : resumes.length === 1 ? 'checked' : ''} class="resume-radio sr-only">
                  <span class="w-5 h-5 rounded-full border-2 flex items-center justify-center" style="border-color:${r.id === selectResumeId ? 'var(--c-primary)' : 'var(--c-border)'};background:${r.id === selectResumeId ? 'var(--c-primary)' : 'transparent'};">
                    ${r.id === selectResumeId || (resumes.length === 1 && !selectResumeId) ? '<span class="text-white text-xs font-bold leading-none">✓</span>' : ''}
                  </span>
                  <span class="text-sm" style="${r.title || r.name ? 'color:var(--c-text-title);' : 'color:var(--c-text-muted);'}">${r.title || r.name || '未命名简历'}</span>
                  <button onclick="event.stopPropagation();quickViewResume('${r.id}')" class="text-xs ml-2 px-1.5 py-0.5 rounded" style="color:var(--c-text-action);border:1px solid var(--c-border-light);">查看</button>
                </label>
              </div>
            `).join('')}
          </div>
          ${resumes.length === 0 ? '<p class="text-sm mt-4" style="color:var(--c-text-muted);">暂无已解析的简历</p>' : ''}
          <div class="mt-3 flex items-center gap-2 text-xs" style="color:var(--c-text-muted);">
            <input type="checkbox" id="parsedOnlyFilter" checked disabled style="accent-color:var(--c-primary);"><label for="parsedOnlyFilter">仅显示已解析简历</label>
          </div>
        </div>

        <!-- 右侧：岗位列表 -->
        <div class="w-1/2 p-4 overflow-y-auto">
          <div class="flex justify-between items-center mb-3">
            <span class="text-base font-semibold" style="color:var(--c-text-title);">选择岗位</span>
            <span class="flex items-center gap-2">
              <input type="checkbox" id="jobSelectAll" onchange="toggleSelectAllJobs(this.checked)" style="accent-color:var(--c-primary);">
              <label for="jobSelectAll" class="text-xs" style="color:var(--c-text-label);">全选</label>
            </span>
            <input id="jobSearch" oninput="filterJobs()" class="border rounded-lg px-3 py-1.5 text-sm w-48" style="border-color:var(--c-border);" placeholder="搜索公司/职位...">
          </div>
          <div id="jobList" class="space-y-1">
            ${jobsData.items.map(j => `
              <div class="rounded-xl border p-2 cursor-pointer transition-colors job-card" style="border-color:var(--c-border);background:white;display:flex;align-items:center;" onclick="toggleJobCard(this, '${j.id}')" data-company="${(j.company_name || '').toLowerCase()}" data-position="${(j.position || '').toLowerCase()}">
                <label class="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
                  <input type="checkbox" value="${j.id}" class="job-checkbox sr-only">
                  <span class="w-5 h-5 rounded border-2 flex items-center justify-center text-white text-xs shrink-0" style="border-color:var(--c-border);">✓</span>
                  <span class="text-sm truncate" style="color:var(--c-text-title);">${j.company_name || '—'} ${j.position ? '/ ' + j.position : ''}</span>
                </label>
                <button onclick="event.stopPropagation();quickViewJob('${j.id}')" class="text-xs px-1.5 py-0.5 rounded shrink-0 mr-1" style="color:var(--c-text-action);border:1px solid var(--c-border-light);background:white;">查看</button>
              </div>
            `).join('')}
          </div>
          <div class="flex justify-between items-center text-sm mt-4" style="color:var(--c-text-label);">
            <span id="selectedCount">共 ${jobsData.total || 0} 个 · 已选 <span id="selectedNum">0</span> 个</span>
            <div class="space-x-2">
              <button onclick="prevJobPage()" class="px-2 py-1 border rounded hover:bg-gray-100 transition-colors ${currentPage <= 1 ? 'opacity-50' : ''}" style="border-color:var(--c-border);">上一页</button>
              <button onclick="nextJobPage()" class="px-2 py-1 border rounded hover:bg-gray-100 transition-colors ${currentPage >= jobsData.total_pages ? 'opacity-50' : ''}" style="border-color:var(--c-border);">下一页</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 底部操作栏：左中右布局 -->
      <div class="shrink-0 p-4 flex items-center justify-between gap-4" style="border-top:1px solid var(--c-border-light);background:white;box-shadow:0 -2px 8px rgba(0,0,0,0.04);">
        <div class="flex items-center gap-6" id="matchProgress" style="display:none">
          <div class="flex items-center gap-3">
            <span class="text-sm" style="color:var(--c-text-label);">匹配进度</span>
            <div class="w-40 rounded-full h-2" style="background:var(--c-border-light);">
              <div id="progressBar" class="h-2 rounded-full transition-all" style="width:0%;background:var(--c-primary);"></div>
            </div>
            <span id="progressText" class="text-sm font-medium" style="color:var(--c-text-body);">0%</span>
          </div>
          <span id="matchStatus" class="text-sm" style="color:var(--c-text-label);"></span>
        </div>
        <div class="flex-1"></div>
        <button id="startMatchBtn" class="px-6 py-3 rounded-xl font-bold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed" style="background:var(--c-primary);color:white;box-shadow:0 2px 6px rgba(0,0,0,0.08);" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'" disabled>
          生成匹配分析报告
        </button>
        <p id="matchHint" class="text-xs mt-1" style="color:var(--c-text-muted);"></p>
      </div>
    </div>
  `;

  // Initialize selection states
  document.querySelectorAll('.job-checkbox').forEach(cb => {
    cb.addEventListener('change', updateMatchBtn);
  });
  document.querySelectorAll('.resume-radio').forEach(rb => {
    rb.addEventListener('change', updateMatchBtn);
  });
  document.getElementById('startMatchBtn')?.addEventListener('click', startMatch);

  // Init visual states
  document.querySelectorAll('.job-card').forEach(card => {
    const cb = card.querySelector('.job-checkbox');
    if (cb?.checked) {
      card.style.borderColor = 'var(--c-primary)';
      card.style.background = 'var(--c-primary-bg)';
      card.querySelector('span:last-child').style.color = 'var(--c-primary-text)';
    }
  });
  const firstChecked = document.querySelector('.resume-radio:checked');
  if (firstChecked) firstChecked.closest('.resume-card')?.classList.add('selected');

  updateMatchBtn();
}

// ─── 卡片选择逻辑 ───
window.selectResumeCard = (el, id) => {
  document.querySelectorAll('.resume-card').forEach(c => {
    c.style.borderColor = 'var(--c-border)';
    c.style.background = 'white';
    c.classList.remove('selected');
    const dot = c.querySelector('.rounded-full span');
    if (dot) dot.remove();
    const circle = c.querySelector('.rounded-full');
    if (circle) circle.innerHTML = '';
  });
  el.style.borderLeft = '4px solid var(--c-primary)';
  el.style.borderColor = 'var(--c-border)';
  el.style.background = '#FDF6F4';
  el.classList.add('selected');
  const circle = el.querySelector('.rounded-full');
  if (circle) {
    circle.style.background = 'var(--c-primary)';
    circle.innerHTML = '<span class="text-white text-xs font-bold leading-none">✓</span>';
  }
  const radio = el.querySelector('.resume-radio');
  if (radio) { radio.checked = true; radio.dispatchEvent(new Event('change')); }
};

window.toggleJobCard = (el, id) => {
  const cb = el.querySelector('.job-checkbox');
  if (!cb) return;
  cb.checked = !cb.checked;
  if (cb.checked) {
    el.style.borderColor = 'var(--c-primary)';
    el.style.background = 'var(--c-primary-bg)';
    el.querySelector('span:last-child').style.color = 'var(--c-primary-text)';
    el.querySelector('.rounded').style.background = 'var(--c-primary)';
    el.querySelector('.rounded').style.borderColor = 'var(--c-primary)';
    el.querySelector('.rounded').style.color = 'white';
  } else {
    el.style.borderColor = 'var(--c-border)';
    el.style.background = 'white';
    el.querySelector('span:last-child').style.color = 'var(--c-text-title)';
    el.querySelector('.rounded').style.background = 'transparent';
    el.querySelector('.rounded').style.borderColor = 'var(--c-border)';
    el.querySelector('.rounded').style.color = 'transparent';
  }
  cb.dispatchEvent(new Event('change'));
};

window.filterJobs = () => {
  const q = (document.getElementById('jobSearch')?.value || '').toLowerCase();
  document.querySelectorAll('.job-card').forEach(el => {
    const match = !q || el.dataset.company.includes(q) || el.dataset.position.includes(q);
    el.style.display = match ? '' : 'none';
  });
  // 全选联动：所有可见卡片都被勾上时，自动打勾全选框
  const visible = [...document.querySelectorAll('.job-card')].filter(el => el.style.display !== 'none');
  const allChecked = visible.every(el => el.querySelector('.job-checkbox')?.checked);
  const selectAllBtn = document.getElementById('jobSelectAll');
  if (selectAllBtn) selectAllBtn.checked = allChecked && visible.length > 0;
};

window.nextJobPage = () => { currentPage++; renderMatching(); };
window.prevJobPage = () => { if (currentPage > 1) { currentPage--; renderMatching(); } };

function updateMatchBtn() {
  const checked = document.querySelectorAll('.job-checkbox:checked').length;
  const selectedResume = document.querySelector('.resume-radio:checked');
  const btn = document.getElementById('startMatchBtn');
  if (btn) btn.disabled = !selectedResume || checked === 0;
  const countEl = document.getElementById('selectedCount');
  if (countEl) countEl.innerHTML = `共 ${totalJobs} 个 · 已选 <span id="selectedNum">${checked}</span> 个`;
  const info = document.getElementById('matchStatus');
  if (info) {
    if (!selectedResume) info.textContent = '请选择简历';
    else if (checked === 0) info.textContent = '请选择岗位';
    else info.textContent = '已选 ' + checked + ' 个岗位 · 1 份简历';
  }
  const hint = document.getElementById('matchHint');
  if (hint) {
    if (!selectedResume) hint.textContent = '提示：简历需先解析才能匹配';
    else if (checked === 0) hint.textContent = '提示：请至少选择一个岗位';
    else hint.textContent = '匹配将调用 AI 并消耗费用，默认每 30 秒处理一个';
  }
}

async function startMatch() {
  const selectedResume = document.querySelector('.resume-radio:checked');
  const jobCheckboxes = document.querySelectorAll('.job-checkbox:checked');
  if (!selectedResume || jobCheckboxes.length === 0) return;

  const resumeId = selectedResume.value;
  const jobIds = Array.from(jobCheckboxes).map(cb => cb.value);

  const progress = document.getElementById('matchProgress');
  const status = document.getElementById('matchStatus');
  const btn = document.getElementById('startMatchBtn');

  btn.disabled = true;
  btn.textContent = '处理中...';
  document.getElementById('matchProgress').style.display = 'flex';
  // 检查队列状态
  try {
    const api = await import('/public/assets/api.js');
    const statusR = await api.get('/api/queue/status');
    const qs = statusR.data?.status;
    if (qs === 'frozen') {
      status.textContent = '⚠️ 队列已冻结（可能余额不足），匹配任务已创建但不会运行';
      status.style.color = 'var(--c-text-action)';
    } else if (qs === 'paused') {
      status.textContent = '⚠️ 队列已暂停，匹配任务已创建但不会运行';
      status.style.color = 'var(--c-text-action)';
    }
  } catch(e) {}

  const { post, get } = await import('/public/assets/api.js');
  const r = await post(`/api/results/match-report/${resumeId}`, { jobIds });

  if (r.success && r.data?.status === 'processing') {
    const taskIds = r.data.taskIds || [];
    status.classList.remove('hidden');
    status.textContent = `已创建 ${taskIds.length} 个匹配任务，等待完成...`;
    if (r.data.warning) {
      status.textContent += ' ⚠️ ' + r.data.warning;
    }

    const { on, connect } = await import('/public/assets/sse.js');
    connect();
    const completedJobs = new Set();
    // 5分钟超时保护
    const timeoutTimer = setTimeout(() => {
      status.textContent = '匹配超时，请检查队列状态或 API Key 配置';
      status.style.color = 'var(--c-text-action)';
      btn.disabled = false;
      btn.textContent = '生成匹配分析报告';
      progress.classList.add('hidden');
    }, 300000);

    const unsubComplete = on('task_complete', (evt) => {
      if (evt.resumeId === resumeId && jobIds.includes(evt.jobId)) {
        completedJobs.add(evt.jobId);
        const pct = Math.round((completedJobs.size / jobIds.length) * 100);
        document.getElementById('progressBar').style.width = pct + '%';
        document.getElementById('progressText').textContent = pct + '%';
        status.textContent = pct + '%';
        document.getElementById('matchStatus').textContent = `${completedJobs.size}/${jobIds.length} 完成`;

        if (completedJobs.size >= jobIds.length) {
          clearTimeout(timeoutTimer);
          unsubComplete();
          status.textContent = '全部完成，正在生成报告...';
          fetchReport(resumeId, jobIds);
        }
      }
    });

    const unsubFailed = on('task_failed', (evt) => {
      if (evt.resumeId === resumeId && jobIds.includes(evt.jobId)) {
        completedJobs.add(evt.jobId);
        const pct = Math.round((completedJobs.size / jobIds.length) * 100);
        status.textContent = pct + '%（含失败）';
        if (completedJobs.size >= jobIds.length) {
          clearTimeout(timeoutTimer);
          unsubFailed();
          status.textContent = '全部完成，正在生成报告...';
          fetchReport(resumeId, jobIds);
        }
      }
    });

  } else if (r.success && r.data?.overall_assessment) {
    showReport(r.data);
  } else if (!r.success) {
    alert('匹配失败：' + (r.error?.message || '未知错误'));
    status.classList.remove('hidden');
    status.textContent = '出错了: ' + (r.error?.message || '未知错误');
    status.style.color = 'var(--c-text-action)';
    btn.disabled = false;
    btn.textContent = '生成匹配分析报告';
    progress.classList.add('hidden');
  }
}

async function fetchReport(resumeId, jobIds) {
  const { post } = await import('/public/assets/api.js');
  const r = await post(`/api/results/match-report/${resumeId}`, { jobIds });
  if (r.success && r.data?.overall_assessment) {
    showReport(r.data);
  } else {
    document.getElementById('matchStatus').textContent = '报告生成失败，请重试';
  }
}

function showReport(data) {
  sessionStorage.setItem('currentReport', JSON.stringify(data));
  window.location.hash = '#report';
}

// ─── 全选岗位 ───
window.toggleSelectAllJobs = (checked) => {
  const cards = document.querySelectorAll('.job-card');
  cards.forEach(card => {
    const cb = card.querySelector('.job-checkbox');
    if (!cb) return;
    // 跳过被搜索过滤隐藏的卡片
    if (card.style.display === 'none') return;
    if (checked !== cb.checked) {
      cb.checked = checked;
      // 模拟 toggleJobCard 的视觉更新
      if (checked) {
        card.style.borderColor = 'var(--c-primary)';
        card.style.background = 'var(--c-primary-bg)';
        card.querySelector('span:last-child').style.color = 'var(--c-primary-text)';
        card.querySelector('.rounded').style.background = 'var(--c-primary)';
        card.querySelector('.rounded').style.borderColor = 'var(--c-primary)';
        card.querySelector('.rounded').style.color = 'white';
      } else {
        card.style.borderColor = 'var(--c-border)';
        card.style.background = 'white';
        card.querySelector('span:last-child').style.color = 'var(--c-text-title)';
        card.querySelector('.rounded').style.background = 'transparent';
        card.querySelector('.rounded').style.borderColor = 'var(--c-border)';
        card.querySelector('.rounded').style.color = 'transparent';
      }
      cb.dispatchEvent(new Event('change'));
    }
  });
};

// ─── 查看简历详情弹窗 ───
window.quickViewResume = async (id) => {
  const { get } = await import('/public/assets/api.js');
  const r = await get(`/api/resumes/${id}`);
  if (!r.success) { alert('加载失败: ' + (r.error?.message || '')); return; }
  const d = r.data;
  const name = d.title || d.name || '未命名';
  let skills = [];
  if (d.parsed_json) {
    try { skills = JSON.parse(d.parsed_json).skills || []; } catch {}
  } else if (d.skills) {
    try { skills = JSON.parse(d.skills); } catch { skills = []; }
  }
  const content = `姓名：${d.name || '—'}\n电话：${d.phone || '—'}\n邮箱：${d.email || '—'}\n技能：${Array.isArray(skills) ? skills.join('、') : '—'}\n\n原文：\n${d.raw_text || ''}`;
  alert(`📄 ${name}\n\n${content}`);
};

// ─── 查看岗位详情弹窗 ───
window.quickViewJob = async (id) => {
  const { get } = await import('/public/assets/api.js');
  const r = await get(`/api/jobs/${id}`);
  if (!r.success) { alert('加载失败: ' + (r.error?.message || '')); return; }
  const d = r.data;
  const label = [d.company_name, d.position].filter(Boolean).join(' - ');
  alert(`💼 ${label || '岗位详情'}\n\n${d.raw_text || '(无内容)'}`);
};
