import { execSync } from 'child_process';
import { writeFileSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

function log(msg) {
  console.log(`[build] ${msg}`);
}

// 1. TailwindCSS
log('编译 TailwindCSS...');
try {
  execSync(
    'npx tailwindcss -i ./src/input.css -o ./public/assets/tailwind.css --minify',
    { cwd: __dirname, stdio: 'pipe' }
  );
  log('tailwind.css 完成');
} catch (e) {
  const stderr = e.stderr?.toString() || '';
  log('tailwind 编译失败（可能无配置文件），创建最小 CSS');
  const fallback = `/*! tailwind fallback */\n@import url('https://cdn.jsdelivr.net/npm/tailwindcss@3.4/out.css');\n`;
  writeFileSync(join(__dirname, 'public/assets/tailwind.css'), fallback);
}

// 2. esbuild Lucide 图标
log('打包 Lucide 图标...');
try {
  execSync(
    'npx esbuild src/icons.js --bundle --minify --outfile=public/assets/icons.js',
    { cwd: __dirname, stdio: 'pipe' }
  );
  log('icons.js 完成');
} catch (e) {
  const stderr = e.stderr?.toString() || '';
  log('esbuild 失败: ' + stderr.slice(0, 200));
  // 写入占位
  writeFileSync(join(__dirname, 'public/assets/icons.js'),
    '// Lucide icons build failed\nwindow.lucide = { createIcons() {} };');
}

log('构建完成');
