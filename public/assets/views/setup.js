// ─── 首次引导页 ───

export async function render() {
  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="min-h-full flex items-center justify-center bg-page p-6">
      <div class="w-full max-w-md">
        <div class="text-center mb-8">
          <div class="inline-flex items-center justify-center w-16 h-16 bg-blue-600 rounded-2xl shadow-lg mb-4">
            <svg class="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
          </div>
          <h1 class="text-2xl font-bold text-gray-900">简历匹配分析工具</h1>
          <p class="text-gray-500 mt-1">首次使用需要完成初始化配置</p>
        </div>
        <div class="bg-white rounded-2xl shadow-xl p-8">
          <h2 class="text-xl font-semibold text-gray-900 mb-1">初始化配置</h2>
          <p class="text-sm text-gray-500 mb-6">请设置访问密码和 API Key</p>
          <form id="setupForm" class="space-y-5">
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1.5">访问密码</label>
              <input type="password" id="setupPassword" class="w-full border-2 border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition placeholder-gray-400" placeholder="设置密码" required>
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1.5">确认密码</label>
              <input type="password" id="setupPassword2" class="w-full border-2 border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition placeholder-gray-400" placeholder="再次输入" required>
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1.5">API Key</label>
              <input type="text" id="setupApiKey" class="w-full border-2 border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition placeholder-gray-400" placeholder="sk-..." required>
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1.5">LLM 厂商</label>
              <select id="setupProvider" class="w-full border-2 border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition bg-white">
                <option value="deepseek">DeepSeek</option>
                <option value="openai">OpenAI</option>
                <option value="qwen">通义千问</option>
                <option value="glm">智谱 GLM</option>
              </select>
            </div>
            <div id="setupError" class="bg-red-50 border border-red-200 text-red-600 text-sm rounded-lg px-4 py-3 hidden"></div>
            <button type="submit" class="w-full bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-medium py-2.5 rounded-xl transition shadow-md hover:shadow-lg">
              完成初始化
            </button>
          </form>
        </div>
      </div>
    </div>
  `;

  document.getElementById('setupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pwd = document.getElementById('setupPassword').value;
    const pwd2 = document.getElementById('setupPassword2').value;
    const apiKey = document.getElementById('setupApiKey').value;
    const provider = document.getElementById('setupProvider').value;
    const errEl = document.getElementById('setupError');

    if (pwd !== pwd2) {
      errEl.textContent = '两次密码不一致';
      errEl.classList.remove('hidden');
      document.getElementById('setupPassword').classList.add('border-red-300', 'bg-red-50');
      document.getElementById('setupPassword2').classList.add('border-red-300', 'bg-red-50');
      return;
    }

    errEl.classList.add('hidden');

    // 1. 设密码
    let r = await fetch('/api/config/access-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pwd }),
    });
    let data = await r.json();
    if (!data.success) { errEl.textContent = data.error.message; errEl.classList.remove('hidden'); return; }

    // 2. 设 API Key（写入 localStorage 供 api.js 使用）
    localStorage.setItem('rm_password', pwd);

    r = await fetch('/api/config/api-key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + pwd },
      body: JSON.stringify({ api_key: apiKey }),
    });
    data = await r.json();
    if (!data.success) { errEl.textContent = data.error.message; errEl.classList.remove('hidden'); return; }

    // 3. 选厂商
    r = await fetch('/api/config/provider/select', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + pwd },
      body: JSON.stringify({ provider }),
    });
    data = await r.json();
    if (!data.success) { errEl.textContent = data.error.message; errEl.classList.remove('hidden'); return; }

    window.location.hash = '#dashboard';
  });
}
