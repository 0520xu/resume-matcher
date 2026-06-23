// ─── 登录页 ───

export async function render() {
  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="min-h-full flex items-center justify-center bg-page p-6">
      <div class="w-full max-w-sm">
        <div class="text-center mb-8">
          <div class="inline-flex items-center justify-center w-16 h-16 bg-blue-600 rounded-2xl shadow-lg mb-4">
            <svg class="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
          </div>
          <h1 class="text-2xl font-bold text-gray-900">简历匹配分析工具</h1>
          <p class="text-gray-500 mt-1">请输入访问密码</p>
        </div>
        <div class="bg-white rounded-2xl shadow-xl p-8">
          <form id="loginForm" class="space-y-5">
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1.5">访问密码</label>
              <input type="password" id="loginPassword" class="w-full border-2 border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition placeholder-gray-400" placeholder="输入密码" autofocus required>
            </div>
            <div id="loginError" class="bg-red-50 border border-red-200 text-red-600 text-sm rounded-lg px-4 py-3 hidden"></div>
            <button type="submit" class="w-full bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-medium py-2.5 rounded-xl transition shadow-md hover:shadow-lg">
              登录
            </button>
          </form>
        </div>
      </div>
    </div>
  `;

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pwd = document.getElementById('loginPassword').value;
    const errEl = document.getElementById('loginError');
    errEl.classList.add('hidden');

    const { setPassword, verifyPassword } = await import('/public/assets/api.js');
    setPassword(pwd);

    const ok = await verifyPassword();
    if (ok) {
      window.location.hash = '#dashboard';
    } else {
      setPassword('');
      errEl.textContent = '密码错误，请重试';
      errEl.classList.remove('hidden');
      document.getElementById('loginPassword').classList.add('border-red-300', 'bg-red-50');
    }
  });
}
