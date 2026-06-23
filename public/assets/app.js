// ─── app.js — 路由 + 布局切换 ───

import { setPassword, getPassword, logout, verifyPassword } from './api.js';
import { setState, getState, bootstrap } from './state.js';
import { connect as sseConnect, disconnect as sseDisconnect } from './sse.js';

// 视图加载缓存
const views = {};

async function loadView(name) {
  if (!views[name]) {
    views[name] = await import(`./views/${name}.js`);
  }
  return views[name];
}

function darkenColor(hex, percent) {
  const num = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (num >> 16) + Math.round(-2.55 * percent)));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0x00FF) + Math.round(-2.55 * percent)));
  const b = Math.max(0, Math.min(255, (num & 0x0000FF) + Math.round(-2.55 * percent)));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

// ─── 导航项目 ───

const NAV_ITEMS = [
  { id: 'dashboard',    label: '概览', icon: '<svg class="w-4 h-4 shrink-0" style="color:var(--c-accent)" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>' },
  { id: 'resumes',      label: '简历', icon: '<svg class="w-4 h-4 shrink-0" style="color:var(--c-accent)" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>' },
  { id: 'jobs',         label: '岗位', icon: '<svg class="w-4 h-4 shrink-0" style="color:var(--c-accent)" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>' },
  { id: 'matching',     label: '匹配分析', icon: '<svg class="w-4 h-4 shrink-0" style="color:var(--c-accent)" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"/></svg>' },
  { id: 'queue',        label: '队列', icon: '<svg class="w-4 h-4 shrink-0" style="color:var(--c-accent)" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 10h16M4 14h16M4 18h16"/></svg>' },
  { id: 'results',      label: '结果', icon: '<svg class="w-4 h-4 shrink-0" style="color:var(--c-accent)" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/></svg>' },
  { id: 'config',       label: '设置', icon: '<svg class="w-4 h-4 shrink-0" style="color:var(--c-accent)" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>' },
];

// ─── 渲染导航 ───

function renderNav(activeId) {
  const sidebar = document.getElementById('sidebar');
  if (!sidebar) return;

  sidebar.innerHTML = `
    <div class="px-4 pt-5 pb-3">
      <div class="flex items-center gap-2.5">
        <div class="w-9 h-9 rounded-xl flex items-center justify-center shadow-sm" style="background:linear-gradient(135deg,var(--c-sidebar-start),var(--c-sidebar-end));">
          <svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
        </div>
        <div>
          <div class="text-base font-bold tracking-tight" style="color:var(--c-text-title);">简历匹配</div>
          <div class="text-xs -mt-0.5" style="color:var(--c-text-muted);">AI 求职助手</div>
        </div>
      </div>
    </div>
    <div class="mx-4" style="border-bottom:1px solid var(--c-border-light);"></div>
    <nav class="flex-1 p-2 space-y-1" style="background:var(--c-bg-card);border-right:1px solid var(--c-border-light);">
      ${NAV_ITEMS.map(item => `
        <a href="#${item.id}"
           class="flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition"
           style="${activeId === item.id ? 'background:var(--c-bg-hover);color:var(--c-primary-text);' : 'color:var(--c-text-body);'}${activeId !== item.id ? 'background:transparent;' : ''}"
           onmouseover="this.style.background='${activeId === item.id ? 'var(--c-bg-hover)' : 'var(--c-bg-hover)'}"
           onmouseout="this.style.background='${activeId === item.id ? 'var(--c-bg-hover)' : 'transparent'}">
          ${item.icon}
          ${item.label}
        </a>
      `).join('')}
    </nav>
    <div class="p-4" style="border-top:1px solid var(--c-border-light);background:var(--c-bg-card);"></div>
  `;
}

// ─── 路由 ───

async function route() {
  const hash = window.location.hash.slice(1) || 'dashboard';
  const name = hash.split('?')[0];
  const main = document.getElementById('main');

  // 已取消密码登录，跳过登录/引导页
  const target = (name === 'login' || name === 'setup') ? 'dashboard' : name;
  const sidebar = document.getElementById('sidebar');

  sidebar?.classList.remove('hidden');
  main.className = 'flex-1 overflow-auto';
  main.style.background = 'var(--c-bg-page)';
  renderNav(target);

  const view = await loadView(target);
  try {
    await view.render();
  } catch (err) {
    main.innerHTML = `<div class="p-6" style="color:var(--c-text-action);">页面加载失败: ${escapeHtml(err.message)}</div>`;
    console.error(err);
  }
  if (window.lucide) window.lucide.createIcons();
  applyTheme();
}

function applyTheme() {
  const color = window.__themeColor || '#E8AEAE';
  document.documentElement.style.setProperty('--c-primary', color);
  document.documentElement.style.setProperty('--c-primary-hover', darkenColor(color, 8));
  document.documentElement.style.setProperty('--c-primary-bg', color + '22');
  document.documentElement.style.setProperty('--c-primary-text', darkenColor(color, 25));
  document.documentElement.style.setProperty('--c-sidebar-start', color);
  document.documentElement.style.setProperty('--c-sidebar-end', darkenColor(color, 6));
}

// ─── 启动 ───

async function init() {
  try {
    const r = await fetch('/api/config/theme_color');
    const json = await r.json();
    if (json.success && json.data) window.__themeColor = json.data.value;
  } catch {}
  applyTheme();

  window.addEventListener('hashchange', route);
  route();
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

init();
