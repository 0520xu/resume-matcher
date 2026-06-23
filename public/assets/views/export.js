// ─── 导出结果展示 ───

export async function render() {
  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="p-6 space-y-4">
      <h2 class="text-xl font-bold">导出</h2>
      <div class="bg-white rounded-lg shadow p-6 max-w-lg">
        <div class="space-y-4">
          <div>
            <label class="block text-sm font-medium mb-1">岗位 ID</label>
            <input id="exportJobId" class="w-full border rounded-lg px-3 py-2" placeholder="输入 Job ID">
          </div>
          <div>
            <label class="block text-sm font-medium mb-1">格式</label>
            <select id="exportFormat" class="w-full border rounded-lg px-3 py-2">
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
              <option value="report">汇总报告</option>
            </select>
          </div>
          <button onclick="doExport()" class="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 text-sm">导出</button>
          <div id="exportOutput" class="hidden mt-4">
            <pre id="exportContent" class="text-xs max-h-96 overflow-auto bg-gray-50 p-2 rounded"></pre>
          </div>
        </div>
      </div>
    </div>
  `;
}

window.doExport = async () => {
  const jobId = document.getElementById('exportJobId').value;
  const format = document.getElementById('exportFormat').value;
  if (!jobId) return alert('请输入岗位 ID');
  const { get } = await import('/public/assets/api.js');
  const r = await get(`/api/export/${format}?jobId=${encodeURIComponent(jobId)}`);
  const out = document.getElementById('exportOutput');
  const content = document.getElementById('exportContent');
  out.classList.remove('hidden');
  if (r.success) {
    content.textContent = JSON.stringify(r.data, null, 2).slice(0, 5000);
  } else {
    content.textContent = '导出失败: ' + (r.error?.message || '未知错误');
  }
};
