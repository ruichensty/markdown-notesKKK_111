# Note Agent Implementation Plan

**Goal:** 在现有助手中提供可停止、有确认预览的笔记管理 Agent，复用 API Key 和服务商配置。

**Architecture:** 独立工具注册表和有轮次限制的执行循环，调用 OpenAI 兼容 tools 协议。React Hook 管理进度、授权模式和待确认写入，App 提供笔记访问和写入适配器。

**Tech Stack:** React、TypeScript、现有 IndexedDB 存储和聊天 API。

## 决策

- 普通聊天继续使用原流式接口；Agent 按轮次请求工具调用。仅在用户打开开关后允许搜索和读取笔记库，工具结果按需发送给配置的服务商。
- 第一版工具为 search_notes、read_note、create_note、update_note。后续新增工具可复用同一执行协议。暂不加入删除、文件夹和网页操作。
- 所有写入显示完整前后内容，逐次确认；取消后告知模型结果，不误报成功。修改时检查读取时的快照，保存原版本，拒绝覆盖变化后的正文。
- 限制模型轮次、工具次数、文本长度；停止取消网络及等待确认。模型不支持 tools 时显示明确错误，不伪装执行成功。
- 相比自动解析模型自然语言，原生工具协议能明确区分操作和普通回答；相比引入 Agent 框架，独立小模块更便于维护。

## 实现与验证

1. 在 src/utils/noteAgent.ts 实现协议、工具校验和执行循环，在 src/utils/aiClient.ts 复用 URL、鉴权和错误分类。
2. 在 src/hooks/useNoteAgent.ts 实现确认队列、停止清理和执行步骤；useAiChat.ts 按所选模式调用运行器。
3. App.tsx 注入最新笔记快照与持久化适配器，AiAssistantWidget.tsx 连接状态；AiChatPanel.tsx 提供开关、说明、过程和预览。
4. 为循环、非法参数、读取范围、修改快照、取消、轮次上限编写模拟 API 测试，运行相关聊天组件测试、pnpm type-check、pnpm lint 和生产构建。
