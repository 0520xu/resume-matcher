// ─── 企业搜索配置 ───

/** 内联渲染（供 config.js 标签页使用） */
export function renderInline(cfg) {
  return `
    <div class="bg-white rounded-xl border w-2/3 p-6 space-y-4" style="border-color:var(--c-border);">
      <div>
        <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">启用企业搜索</label>
        <select id="entEnabled" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);">
          <option value="true" ${cfg.enabled ? 'selected' : ''}>开启</option>
          <option value="false" ${!cfg.enabled ? 'selected' : ''}>关闭</option>
        </select>
      </div>
      <div>
        <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">API 地址</label>
        <input id="entApiUrl" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" placeholder="https://api.example.com/search" value="${cfg.api_url || ''}">
      </div>
      <div>
        <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">API Key</label>
        <input id="entApiKey" type="password" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" placeholder="${cfg.api_key_set ? '(已配置)' : '输入 API Key'}" value="">
      </div>
      <p id="entStatus" class="text-sm hidden"></p>
      <div class="flex gap-2">
        <button onclick="saveEnterprise()" class="px-4 py-2 rounded-card text-sm transition-colors" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">保存</button>
        <button onclick="testEnterprise()" class="px-4 py-2 rounded-card text-sm transition-colors" style="background:var(--c-accent);color:white;" onmouseover="this.style.background='var(--c-text-muted)'" onmouseout="this.style.background='var(--c-accent)'">测试连通性</button>
      </div>
    </div>
  `;
}

export async function render() {
  const { get, post } = await import('/public/assets/api.js');

  const r = await get('/api/enterprise/config');
  const cfg = r.data || {};

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="p-6 space-y-4">
      <h2 class="text-2xl font-bold" style="color:var(--c-text-title);">企业搜索配置</h2>
      <div class="bg-white rounded-xl border w-2/3 p-6 space-y-4" style="border-color:var(--c-border);">
        <div>
          <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">启用企业搜索</label>
          <select id="entEnabled" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);">
            <option value="true" ${cfg.enabled ? 'selected' : ''}>开启</option>
            <option value="false" ${!cfg.enabled ? 'selected' : ''}>关闭</option>
          </select>
        </div>
        <div>
          <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">API 地址</label>
          <input id="entApiUrl" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" placeholder="https://api.example.com/search" value="${cfg.api_url || ''}">
        </div>
        <div>
          <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">API Key</label>
          <input id="entApiKey" type="password" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" placeholder="${cfg.api_key_set ? '(已配置)' : '输入 API Key'}" value="">
        </div>
        <p id="entStatus" class="text-sm hidden"></p>
        <div class="flex gap-2">
          <button onclick="saveEnterprise()" class="px-4 py-2 rounded-card text-sm transition-colors" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">保存</button>
          <button onclick="testEnterprise()" class="px-4 py-2 rounded-card text-sm transition-colors" style="background:var(--c-accent);color:white;" onmouseover="this.style.background='var(--c-text-muted)'" onmouseout="this.style.background='var(--c-accent)'">测试连通性</button>
        </div>
      </div>
    </div>
  `;
}

window.saveEnterprise = async () => {
  const { post } = await import('/public/assets/api.js');
  const body = {
    enabled: document.getElementById('entEnabled').value === 'true',
    api_url: document.getElementById('entApiUrl').value,
  };
  const apiKey = document.getElementById('entApiKey').value;
  if (apiKey) body.api_key = apiKey;

  const r = await post('/api/enterprise/config', body);
  const st = document.getElementById('entStatus');
  st.classList.remove('hidden');
  st.className = r.success ? 'text-sm' : 'text-sm';
  st.style.color = r.success ? 'var(--c-text-title)' : 'var(--c-text-action)';
  st.textContent = r.success ? '已保存' : r.error?.message || '保存失败';
};

window.testEnterprise = async () => {
  const { post } = await import('/public/assets/api.js');
  const r = await post('/api/enterprise/test', {});
  const st = document.getElementById('entStatus');
  st.classList.remove('hidden');
  st.style.color = r.success && r.data?.ok ? 'var(--c-text-title)' : 'var(--c-text-action)';
  st.textContent = r.success && r.data?.ok ? '连接正常' : (r.error?.message || r.data?.error || '连接失败');
};
