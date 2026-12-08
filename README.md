# Markdown Notes App

一个功能完整的 Markdown 笔记应用，支持实时预览、语法高亮、自动保存、主题切换和导出功能。

## 🚀 快速开始

### 安装依赖

```bash
pnpm install
```

### 开发模式

```bash
pnpm dev
```

应用将在 [http://localhost:3000](http://localhost:3000) 启动。

### 构建生产版本

```bash
pnpm build
```

### 预览生产版本

```bash
pnpm preview
```

## 📦 可用脚本

当前优先维护网页端，使用 Node.js 和 pnpm 即可开发、测试与构建，无需安装 Rust、C++ Build Tools 或 Windows SDK。笔记继续保存在当前浏览器的 IndexedDB 中，可通过备份导出、导入迁移。

Tauri 桌面迁移暂时暂停，已有脚手架保留供后续使用。此前进度见 [桌面迁移说明](docs/desktop-migration.md)。

| 命令                | 描述                 |
| ------------------- | -------------------- |
| `pnpm dev`          | 启动开发服务器       |
| `pnpm build`        | 构建生产版本         |
| `pnpm preview`      | 预览生产版本         |
| `pnpm lint`         | 运行 ESLint 检查     |
| `pnpm lint:fix`     | 自动修复 ESLint 问题 |
| `pnpm format`       | 格式化代码           |
| `pnpm format:check` | 检查代码格式         |
| `pnpm type-check`   | TypeScript 类型检查  |
| `pnpm test`         | 运行单元测试         |
| `pnpm test:watch`   | 监听模式运行测试     |

## 🎯 核心功能

- ✅ 创建/编辑/删除笔记
- ✅ 文件夹树形管理与拖拽排序
- ✅ 实时 Markdown 预览
- ✅ 代码块语法高亮（支持多种语言）
- ✅ 数学公式（KaTeX）与 Mermaid 图表
- ✅ 自动保存（防抖机制 + IndexedDB）
- ✅ 主题切换（亮色/暗色）
- ✅ 全文搜索笔记
- ✅ 高级搜索（范围/时间筛选、相关度排序、摘要高亮、标签识别）
- ✅ 本地版本历史（自动快照、限量保留、安全恢复）
- ✅ 导出 Markdown / HTML / TXT / PDF 文件
- ✅ 回收站（删除笔记可恢复）
- ✅ 模板系统与命令面板
- ✅ 大纲视图与查找替换
- ✅ AI 助手（选区/章节上下文、回复应用到笔记、语音播报、自定义 UI 主题）
- ✅ 数据备份与跨浏览器迁移（可选密码加密、导入预检与回滚备份）
- ✅ 笔记、设置、文件夹、模板、主题和 AI 会话多标签页同步
- ✅ 健康提醒、护眼模式、专注/打字机模式
- ✅ 使用时长统计
- ✅ 手机扫码打开当前应用地址
- ✅ 响应式设计

## 📱 手机访问

Toolbar 中的“手机打开”按钮会生成当前页面地址二维码，手机扫码即可打开应用页面。同源部署环境下，可继续使用浏览器的 PWA 安装能力添加到主屏幕。

开发环境如需让手机访问电脑上的服务，请确保手机和电脑在同一局域网，并使用可被局域网访问的地址启动：

```bash
pnpm dev -- --host 0.0.0.0
```

如果二维码地址是 `localhost` 或 `127.0.0.1`，手机通常无法直接访问，请改用电脑的局域网 IP 或部署后的 HTTPS 地址。打开笔记时，二维码会带上当前笔记定位信息；只有手机端已有这篇笔记时才会自动打开。笔记数据存储在各自浏览器的 IndexedDB 中，不会自动同步，也不会分享当前笔记内容。

## 🛠️ 技术栈

- **前端框架**: React 19 + TypeScript + Vite
- **Markdown 解析**: react-markdown + remark-gfm + rehype-raw/sanitize/katex
- **代码高亮**: react-syntax-highlighter (Prism)
- **图表**: Mermaid；**数学**: KaTeX
- **样式方案**: Tailwind CSS
- **数据存储**: IndexedDB（自动迁移 LocalStorage 旧数据）
- **拖拽排序**: @dnd-kit
- **状态管理**: React Hooks
- **测试**: Vitest + Testing Library
- **代码格式化**: Prettier
- **代码检查**: ESLint

## 📁 项目结构

```
markdown-notes/
├── public/              # 静态资源
├── src/
│   ├── components/      # React 组件
│   ├── hooks/          # 自定义 Hooks
│   ├── types/          # TypeScript 类型定义
│   ├── utils/          # 工具函数（IndexedDB、导出）
│   ├── context/        # React Context（Theme、Toast、ContextMenu）
│   ├── constants/      # 常量（主题色、字体、AI 提示词）
│   ├── test/           # 测试 setup
│   ├── App.tsx         # 主应用组件
│   ├── main.tsx        # 应用入口
│   └── index.css       # 全局样式
├── package.json        # 项目配置
├── tsconfig.json       # TypeScript 配置
├── tailwind.config.js  # Tailwind CSS 配置
├── vite.config.ts      # Vite 配置
└── vitest.config.ts    # Vitest 测试配置
```

## 🎨 主题

应用支持亮色和暗色两种主题，主题设置会自动保存到 IndexedDB。

## 📝 开发指南

### 代码规范

- 使用 TypeScript 严格模式
- 遵循 ESLint 规则
- 使用 Prettier 格式化代码
- 组件使用 PascalCase 命名
- 工具函数使用 camelCase 命名

### Git 提交规范

```
feat: 添加新功能
fix: 修复 bug
style: 代码格式调整
refactor: 代码重构
perf: 性能优化
test: 测试相关
docs: 文档更新
```

### 笔记 Agent

“审核工作流”Tab 提供第一版线性文档审核模板：从文件树选择笔记，上传 MD/TXT/Word/PDF 规则，编辑审核提示词，运行后查看逐节点状态与报告，并可启用第二次 AI 复核。点击运行前不会上传规则。文本规则随笔记一起发送；Word/PDF 使用当前服务商的云端文件处理，智谱走同步解析，DeepSeek 需选择文件输入支持的 `deepseek-flash`。原文件处理可能单独计费；DeepSeek 上传设置一小时有效期，执行结束后尝试删除。报告支持 MD 下载和 PDF 打印保存；停止或失败时不把部分输出标记为完整报告。不修改原笔记，AI 审核结论需人工确认。当前模板的配置与报告保留在本次页面会话中，刷新后需重新配置和上传规则。

编辑器中选中文字后，会就近显示浮动工具栏，支持加粗、斜体、链接、AI 分析和 AI 润色。AI 操作会保留点击时的选区快照并打开对话 Tab，填入提示语，确认发送后才调用服务商；不会自动替换正文。

主工作区提供“笔记 / AI 对话”两个 Tab。AI 对话使用整个主区域；在此 Tab 下点击左侧文件树中的笔记，会直接将它设为分析对象，保持聊天页打开，可继续选择章节或行范围。切换 Tab 不卸载聊天和编辑器，保留对话及输入草稿；圆形助手作为进入 AI 对话的快捷入口。

每条 AI 回复完成后，下方提供“下载 MD”和“导出 PDF”。MD 下载保留该条回复的原始 Markdown；PDF 复用浏览器打印窗口，选择“另存为 PDF”保存。导出不包含其他聊天消息，也不会创建或修改笔记。

对话框底部的引用范围提供“指定笔记与范围”：可搜索应用内笔记，选择全文、Markdown `#` 章节（包含下级章节）或起止行，不必切换编辑器。点击范围摘要可预览实际引用内容，发送时会重新校验笔记和行号。所选内容超过 8000 字时会明确提示截断，可缩小范围分次分析。指定范围分析时 Agent 只可读取该片段，不能读取其他笔记或写入；取消引用后可恢复完整笔记管理功能。

AI 设置中的“模型”支持从当前服务商获取后下拉选择：填写 API 地址和 Key，点击“获取模型”；已有列表可点击“刷新模型”。获取使用 OpenAI 兼容的 `GET /models` 接口，开发环境的内置服务商请求经过本地代理。切换地址或 Key 会取消旧请求并清除旧列表；获取失败或接口不支持时保留当前模型配置。返回列表可能包含不同用途的模型，使用笔记 Agent 时需选择支持工具调用的对话模型。

打开圆形 AI 助手，启用“笔记 Agent”，即可用自然语言搜索和读取笔记、新建笔记、重命名或修改正文。例如：“搜索会议记录，提取待办并创建一篇新笔记”。开启后，Agent 可按任务搜索和读取当前笔记库，相关结果会发送给设置中选择的 AI 服务商。关闭开关可回到普通对话。

每次创建或修改都需在完整预览中点击“确认保存”，也可取消此次操作或停止任务。修改前会保存历史版本，确认期间正文发生变化时会拒绝覆盖。停止会中断后续执行，已经确认并保存的修改会保留。第一版不提供删除笔记工具。

Agent 沿用现有 API 地址、Key 和模型，所选模型须支持 OpenAI 兼容的 `tools` 工具调用协议。执行过程显示在当前助手中；每个任务最多 8 轮、16 次工具操作，长笔记按段读取。Agent 按轮次执行工具并显示最终答复，普通对话继续使用流式回复。

### AI 接口跨域

运行 `pnpm dev` 时，内置 AI 服务商的聊天请求通过本地 `/api/ai/<服务商>/chat/completions` 代理转发，支持流式回复，无需修改设置中的 API 地址。API Key 随请求转发给对应服务商，不写入代理配置。

此代理仅用于开发服务器。生产构建、静态部署及桌面生产包仍直接请求设置中的 API 地址；如果服务商不支持浏览器跨域，需要配置允许跨域的自有中转地址。自定义 API 地址始终直接请求，不经过内置代理。

## 🚀 部署

### 构建

```bash
pnpm build
```

构建产物将生成在 `dist` 目录。

### 部署

可以将 `dist` 目录部署到任何静态托管服务：

- Vercel
- Netlify
- GitHub Pages
- Cloudflare Pages

## 📄 许可证

MIT

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！
