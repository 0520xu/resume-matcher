# 简历与岗位批量匹配分析工具 (Resume Matcher)

一款本地运行的 AI 求职助手，支持多份简历与多个岗位的批量匹配分析，帮助求职者、猎头和 HR 高效筛选和评估匹配度。

## 功能

- **简历解析** — 粘贴文本 / 上传文件 / 图片文字识别，AI 自动提取结构化信息
- **批量匹配** — 多份简历 × 多个岗位交叉匹配，AI 评分并输出详细分析
- **多 AI 厂商** — 支持 DeepSeek、OpenAI、通义千问、智谱 GLM 及自定义兼容接口
- **队列引擎** — 自动调度匹配任务，支持暂停、恢复、重试、熔断
- **分析报告** — 生成综合匹配分析报告，支持导出 Markdown / HTML / CSV / JSON
- **简历优化** — AI 给出简历优化建议和求职方向推荐
- **公司信息** — 联网查询目标公司背景信息并生成评价
- **资金安全** — 三层熔断（单次/累计/异常）+ API 熔断器，防止超额消费

## 技术栈

| 层面 | 选型 |
|------|------|
| 桌面壳 | Electron |
| 后端 | Node.js (原生 HTTP) |
| 数据库 | SQLite (better-sqlite3) |
| 前端 | 原生 HTML + CSS + JS (ES Module) |
| 样式 | TailwindCSS |
| 图标 | Lucide |

## 快速开始

```bash
# 安装依赖
npm install

# 启动服务 (浏览器访问 http://localhost:3456)
npm run dev

# 启动 Electron 桌面应用
npm run dev:electron
```

## 构建打包

```bash
npm run build:win    # Windows 安装包
npm run build:mac    # macOS DMG
npm run build:linux  # Linux AppImage
```

## 使用场景

- **求职者** — 批量投递前评估简历与岗位的匹配度，获取优化建议
- **猎头** — 多简历×多岗位批量筛选，快速定位候选人
- **HR** — 初步筛选简历，评估候选人与岗位的适配性

## 许可证

[MIT](LICENSE)
