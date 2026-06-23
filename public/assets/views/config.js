// ─── 设置页（标签页：通用/供应商/限额/定价） ───

let currentTab = 'general';

const PROVIDER_MODELS = {
  deepseek: [
    { id: 'deepseek-chat',     label: 'deepseek-chat（默认）' },
    { id: 'deepseek-v4-flash', label: 'deepseek-v4-flash（推荐）', recommended: true },
    { id: 'deepseek-v4-pro',   label: 'deepseek-v4-pro' },
    { id: 'deepseek-v3.2',     label: 'deepseek-v3.2' },
  ],
  openai: [
    { id: 'gpt-4o-mini', label: 'gpt-4o-mini（推荐）', recommended: true },
    { id: 'gpt-4o',      label: 'gpt-4o' },
    { id: 'gpt-4-turbo', label: 'gpt-4-turbo' },
  ],
  qwen: [
    { id: 'qwen-plus', label: 'qwen-plus（推荐）', recommended: true },
    { id: 'qwen-turbo', label: 'qwen-turbo' },
    { id: 'qwen-max',   label: 'qwen-max' },
  ],
  glm: [
    { id: 'glm-4-flash', label: 'glm-4-flash（推荐）', recommended: true },
    { id: 'glm-4-plus',  label: 'glm-4-plus' },
  ],
  custom: [],
};
function getModelsForProvider(providerId) {
  return PROVIDER_MODELS[providerId] || [];
}

export async function render() {
  currentTab = 'general';
  await renderTabs();
}

async function renderTabs() {
  const { get, post, put } = await import('/public/assets/api.js');

  // 并行拉取所需配置
  const [configR, providersR, currentR, usageR, balanceR, pricingR, apiKeyStatusR, enterpriseR] = await Promise.all([
    get('/api/config'),
    get('/api/config/providers'),
    get('/api/config/provider/current'),
    get('/api/config/usage-limit'),
    get('/api/config/balance'),
    get('/api/config/pricing'),
    get('/api/config/api-key/status'),
    get('/api/enterprise/config'),
  ]);

  const configMap = {};
  (configR.data || []).forEach(c => { configMap[c.key] = c.value; });
  const providers = providersR.data || [];
  const current = currentR.data || {};
  const usage = usageR.data || {};
  const balance = balanceR.data || {};
  const pricing = pricingR.data || {};
  const apiKeyStatus = apiKeyStatusR.data || {};
  const enterpriseCfg = enterpriseR.data || {};
  const themeColor = configMap['theme_color'] || '#E8AEAE';

  const enterpriseModule = await import('/public/assets/views/enterprise.js');

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="p-6 space-y-4">
      <h2 class="text-2xl font-bold" style="color:var(--c-text-title);">设置</h2>

      <!-- 标签页 -->
      <div class="flex gap-1 border-b" style="border-color:var(--c-border-light);">
        ${[
          { id: 'general', label: '通用' },
          { id: 'provider', label: '供应商' },
          { id: 'limits', label: '限额' },
          { id: 'pricing', label: '定价' },
          { id: 'enterprise', label: '企业搜索' },
          { id: 'vision', label: '视觉识别' },
          { id: 'theme', label: '主题' },
        ].map(tab => `
          <button onclick="switchTab('${tab.id}')"
                  class="px-4 py-2 text-sm transition-colors"
                  style="${currentTab === tab.id ? 'border-bottom:2px solid var(--c-primary);color:var(--c-primary-text);font-weight:500;' : 'color:var(--c-text-muted);'}">
            ${tab.label}
          </button>
        `).join('')}
      </div>

      <!-- 通用 -->
      <div id="tabGeneral" class="${currentTab !== 'general' ? 'hidden' : ''} space-y-4">
        <div class="bg-white rounded-xl border w-2/3 p-6 space-y-4" style="border-color:var(--c-border);">
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">匹配阈值（最低分数）</label>
            <input id="cfgThreshold" type="number" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${configMap.match_threshold_minimum || 50}">
          </div>
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">异常检测</label>
            <select id="cfgAbnormal" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);">
              <option value="true" ${configMap.abnormal_detection !== 'false' ? 'selected' : ''}>开启</option>
              <option value="false" ${configMap.abnormal_detection === 'false' ? 'selected' : ''}>关闭</option>
            </select>
          </div>
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">单次金额告警阈值（元）</label>
            <input id="cfgSingleThreshold" type="number" step="0.01" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${configMap.abnormal_threshold_single || 10}">
          </div>
          <button onclick="saveGeneral()" class="px-4 py-2 rounded-card text-sm transition-colors" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">保存通用设置</button>
        </div>
      </div>

      <!-- 供应商 -->
      <div id="tabProvider" class="${currentTab !== 'provider' ? 'hidden' : ''} space-y-4">
        <div class="bg-white rounded-xl border w-2/3 p-6 space-y-4" style="border-color:var(--c-border);">
          <p class="text-sm" style="color:var(--c-text-muted);">当前: ${current.provider || '—'} / ${current.model || '—'}</p>
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">选择厂商</label>
            <select id="cfgProvider" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" onchange="updateModelOptions()">
              ${providers.map(p => `
                <option value="${p.id}" ${p.id === current.provider ? 'selected' : ''}>${p.name}</option>
              `).join('')}
              <option value="custom" ${current.provider === 'custom' ? 'selected' : ''}>自定义</option>
            </select>
          </div>
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">API Key <span class="text-xs" style="${apiKeyStatus.configured ? 'color:var(--c-text-title);' : 'color:var(--c-text-action);'}">${apiKeyStatus.configured ? '已配置' : '未配置'}</span></label>
            <input id="cfgApiKey" type="password" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" placeholder="${apiKeyStatus.configured ? '已配置 Key，输入新 Key 可覆盖' : '粘贴 API Key...'}">
          </div>
          <div class="${current.provider === 'custom' ? 'hidden' : ''}">
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">API 地址</label>
            <input id="cfgBaseUrl" type="text" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" placeholder="留空则使用厂商默认地址" value="${current.base_url || ''}">
            <p class="text-xs mt-1" style="color:var(--c-text-muted);">留空则使用厂商默认地址</p>
          </div>
          <div id="modelSelectGroup" class="${current.provider === 'custom' ? 'hidden' : ''}">
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">模型名</label>
            <select id="cfgModelName" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);">
              ${getModelsForProvider(current.provider).map(m => `
                <option value="${m.id}" ${m.id === current.model ? 'selected' : (!current.model && m.recommended ? 'selected' : '')}>${m.label}</option>
              `).join('')}
              ${getModelsForProvider(current.provider).length === 0 ? '<option value="">无可用模型</option>' : ''}
            </select>
            <p class="text-xs mt-1" style="color:var(--c-text-muted);">
              ${current.provider === 'deepseek' ? '推荐 deepseek-v4-flash：最新主力，支持联网搜索' : ''}
              ${current.provider === 'openai' ? '推荐 gpt-4o-mini：性价比高，日常够用' : ''}
              ${current.provider === 'qwen' ? '推荐 qwen-plus：平衡速度和效果' : ''}
              ${current.provider === 'glm' ? '推荐 glm-4-flash：快速响应，日常够用' : ''}
            </p>
          </div>
          <div id="customFields" class="${current.provider !== 'custom' ? 'hidden' : ''} space-y-3">
            <div><label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">自定义 API 地址</label><input id="cfgCustomUrl" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${current.base_url || ''}"></div>
            <div><label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">模型名</label><input id="cfgCustomModel" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${current.model || ''}"></div>
          </div>
          <button onclick="saveProvider()" class="px-4 py-2 rounded-card text-sm transition-colors" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">保存厂商设置</button>
        </div>
      </div>

      <!-- 限额 -->
      <div id="tabLimits" class="${currentTab !== 'limits' ? 'hidden' : ''} space-y-4">
        <div class="bg-white rounded-xl border w-2/3 p-6 space-y-4" style="border-color:var(--c-border);">
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">日限额（元，0=不限制）</label>
            <input id="cfgDailyLimit" type="number" step="0.01" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${usage.daily_limit || 0}">
          </div>
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">月限额（元，0=不限制）</label>
            <input id="cfgMonthlyLimit" type="number" step="0.01" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${usage.monthly_limit || 0}">
          </div>
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">余额（元）</label>
            <input id="cfgBalance" type="number" step="0.01" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${balance.balance || 0}">
          </div>
          <button onclick="saveLimits()" class="px-4 py-2 rounded-card text-sm transition-colors" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">保存限额</button>
        </div>
      </div>

      <!-- 定价 -->
      <div id="tabPricing" class="${currentTab !== 'pricing' ? 'hidden' : ''} space-y-4">
        <div class="bg-white rounded-xl border w-2/3 p-6 space-y-4" style="border-color:var(--c-border);">
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">输入价格（元/百万 token）</label>
            <input id="cfgInputPrice" type="number" step="0.1" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${pricing.input_price || 0}">
          </div>
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">输出价格（元/百万 token）</label>
            <input id="cfgOutputPrice" type="number" step="0.1" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${pricing.output_price || 0}">
          </div>
          <button onclick="savePricing()" class="px-4 py-2 rounded-card text-sm transition-colors" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">保存定价</button>
        </div>
      </div>

      <!-- 企业搜索 -->
      <div id="tabEnterprise" class="${currentTab !== 'enterprise' ? 'hidden' : ''} space-y-4">
        ${enterpriseModule.renderInline(enterpriseCfg)}
      </div>

      <!-- 视觉识别 -->
      <div id="tabVision" class="${currentTab !== 'vision' ? 'hidden' : ''} space-y-4">
        <div class="bg-white rounded-xl border w-2/3 p-6 space-y-4" style="border-color:var(--c-border);">
          <div class="flex items-center gap-2">
            <span class="text-sm font-medium" style="color:var(--c-text-body);">启用视觉识别</span>
            <select id="visionEnabled" class="border rounded px-3 py-1.5 text-sm" style="border-color:var(--c-border);">
              <option value="true" ${configMap.vision_enabled === 'true' ? 'selected' : ''}>启用</option>
              <option value="false" ${configMap.vision_enabled !== 'true' ? 'selected' : ''}>禁用</option>
            </select>
          </div>
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">API 地址</label>
            <input id="visionBaseUrl" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${configMap.vision_base_url || 'https://ark.cn-beijing.volces.com/api/v3'}" placeholder="https://ark.cn-beijing.volces.com/api/v3">
          </div>
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">模型名</label>
            <input id="visionModel" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${configMap.vision_model || 'doubao-1-5-vision-pro-32k-250115'}" placeholder="doubao-1-5-vision-pro-32k-250115">
          </div>
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">API Key</label>
            <input id="visionApiKey" type="password" class="w-full border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" placeholder="火山引擎方舟 API Key">
          </div>
          <button onclick="saveVisionConfig()" class="px-4 py-2 rounded-card text-sm transition-colors" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">保存</button>
        </div>
      </div>

      <!-- 主题 -->
      <div id="tabTheme" class="${currentTab !== 'theme' ? 'hidden' : ''} space-y-4">
        <div class="bg-white rounded-xl border w-2/3 p-6 space-y-4" style="border-color:var(--c-border);">
          <p class="text-sm font-medium mb-1" style="color:var(--c-text-body);">选择配色方案</p>
          <div class="flex gap-3 mb-4">
            ${['#E8AEAE','#A8D8EA','#A8E8C8','#D0A8E8','#F0C8A0'].map(c => `
              <div onclick="previewThemeColor('${c}')" class="w-10 h-10 rounded-full cursor-pointer border-2 transition-transform hover:scale-110" style="background:${c};border-color:${c === themeColor ? 'var(--c-text-title)' : 'transparent'};" title="${c}"></div>
            `).join('')}
          </div>
          <div>
            <label class="block text-sm font-medium mb-1" style="color:var(--c-text-body);">或输入自定义颜色</label>
            <div class="flex gap-2 items-center">
              <input id="cfgThemeColor" class="w-32 border rounded-lg px-3 py-2 text-sm" style="border-color:var(--c-border);" value="${themeColor}" placeholder="#E8AEAE">
              <input type="color" id="cfgThemeColorPicker" value="${themeColor}" oninput="document.getElementById('cfgThemeColor').value=this.value;previewThemeColor(this.value)" class="w-10 h-10 rounded cursor-pointer border-0 p-0">
            </div>
          </div>
          <button onclick="saveThemeColor()" class="mt-4 px-4 py-2 rounded-card text-sm transition-colors" style="background:var(--c-primary);color:white;" onmouseover="this.style.background='var(--c-primary-hover)'" onmouseout="this.style.background='var(--c-primary)'">保存主题</button>
        </div>
      </div>
    </div>
  `;
}

window.switchTab = (tab) => { currentTab = tab; renderTabs(); };

async function api() { return await import('/public/assets/api.js'); }

window.saveGeneral = async () => {
  const { put } = await api();
  await put('/api/config/match_threshold_minimum', { value: parseFloat(document.getElementById('cfgThreshold').value) });
  await put('/api/config/abnormal_detection', { value: document.getElementById('cfgAbnormal').value === 'true' });
  await put('/api/config/abnormal_threshold_single', { value: parseFloat(document.getElementById('cfgSingleThreshold').value) });
  alert('已保存');
};

window.saveProvider = async () => {
  const { post, put } = await api();
  const provider = document.getElementById('cfgProvider').value;
  const apiKey = document.getElementById('cfgApiKey')?.value;
  let modelName;
  if (provider === 'custom') {
    modelName = document.getElementById('cfgCustomModel')?.value?.trim();
  } else {
    modelName = document.getElementById('cfgModelName')?.value;
  }
  const baseUrl = document.getElementById('cfgBaseUrl')?.value?.trim();

  if (apiKey) {
    await post('/api/config/api-key', { api_key: apiKey });
  }
  if (baseUrl) {
    await put('/api/config/llm_base_url', { value: baseUrl });
  }
  if (modelName) {
    await put('/api/config/llm_model', { value: modelName });
  }

  if (provider === 'custom') {
    await post('/api/config/provider/custom', {
      model: document.getElementById('cfgCustomModel').value,
      base_url: document.getElementById('cfgCustomUrl').value,
    });
  } else {
    try {
      await post('/api/config/provider/select', { provider });
    } catch (e) {
      alert('API Key 已保存，但厂商切换失败: ' + (e.message || ''));
      return;
    }
  }
  alert('厂商和 API Key 已保存');
  renderTabs();
};

window.updateModelOptions = () => {
  const provider = document.getElementById('cfgProvider').value;
  const modelSelect = document.getElementById('cfgModelName');
  if (!modelSelect) return;
  const models = getModelsForProvider(provider);
  modelSelect.innerHTML = models.map(m =>
    `<option value="${m.id}" ${m.recommended ? 'selected' : ''}>${m.label}</option>`
  ).join('') || '<option value="">无可用模型</option>';
  const hint = modelSelect.parentElement.querySelector('p');
  if (hint) {
    const hints = {
      deepseek: '推荐 deepseek-v4-flash：最新主力，支持联网搜索',
      openai: '推荐 gpt-4o-mini：性价比高，日常够用',
      qwen: '推荐 qwen-plus：平衡速度和效果',
      glm: '推荐 glm-4-flash：快速响应，日常够用',
    };
    hint.textContent = hints[provider] || '';
  }
  document.getElementById('modelSelectGroup').classList.toggle('hidden', provider === 'custom');
  document.getElementById('customFields').classList.toggle('hidden', provider !== 'custom');
};

window.saveLimits = async () => {
  const { post } = await api();
  await post('/api/config/usage-limit', {
    daily_limit: parseFloat(document.getElementById('cfgDailyLimit').value),
    monthly_limit: parseFloat(document.getElementById('cfgMonthlyLimit').value),
  });
  await post('/api/config/balance', { balance: parseFloat(document.getElementById('cfgBalance').value) });
  alert('已保存');
};

window.savePricing = async () => {
  const { post } = await api();
  await post('/api/config/pricing', {
    input_price: parseFloat(document.getElementById('cfgInputPrice').value),
    output_price: parseFloat(document.getElementById('cfgOutputPrice').value),
  });
  alert('已保存');
};

window.previewThemeColor = (color) => {
  document.documentElement.style.setProperty('--c-primary', color);
  document.documentElement.style.setProperty('--c-primary-hover', darkenColor(color, 8));
  document.documentElement.style.setProperty('--c-primary-bg', color + '22');
  document.documentElement.style.setProperty('--c-primary-text', darkenColor(color, 25));
  document.documentElement.style.setProperty('--c-sidebar-start', color);
  document.documentElement.style.setProperty('--c-sidebar-end', darkenColor(color, 6));
  const input = document.getElementById('cfgThemeColor');
  if (input) input.value = color;
};

window.saveThemeColor = async () => {
  const { put } = await api();
  const color = document.getElementById('cfgThemeColor').value || '#E8AEAE';
  await put('/api/config/theme_color', { value: color });
  window.__themeColor = color;
  window.previewThemeColor(color);
  alert('主题已保存');
};

window.saveVisionConfig = async () => {
  const { put } = await api();
  const enabled = document.getElementById('visionEnabled').value === 'true';
  await put('/api/config/vision_enabled', { value: String(enabled) });
  const baseUrl = document.getElementById('visionBaseUrl').value?.trim();
  if (baseUrl) {
    await put('/api/config/vision_base_url', { value: baseUrl });
  }
  const model = document.getElementById('visionModel').value?.trim();
  if (model) {
    await put('/api/config/vision_model', { value: model });
  }
  const apiKey = document.getElementById('visionApiKey')?.value;
  if (apiKey) {
    await put('/api/config/vision_api_key', { value: apiKey });
  }
  alert('视觉识别配置已保存');
  renderTabs();
};

function darkenColor(hex, percent) {
  const num = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (num >> 16) + Math.round(-2.55 * percent)));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0x00FF) + Math.round(-2.55 * percent)));
  const b = Math.max(0, Math.min(255, (num & 0x0000FF) + Math.round(-2.55 * percent)));
  return `rgb(${r},${g},${b})`;
}
