# 前端项目命令行学习笔记：安装依赖、启动、构建与排错

整理日期：2026-12-10。

适合第一次接触前端项目的学习者，结合本仓库 Markdown Notes 的实际配置说明。本文主要在 **Windows PowerShell** 中操作；服务器命令会另外标明。文中的命令是操作示例，整理本文时没有自动安装软件、启动服务、提交或部署。

## 1. 先认识命令的三部分

以这条命令为例：

```powershell
pnpm run dev
```

| 部分 | 含义 |
| --- | --- |
| `pnpm` | 使用哪个依赖管理工具 |
| `run` | 执行项目定义的某个脚本 |
| `dev` | 要执行的脚本名称，在 `package.json` 中查找 |

再看：

```powershell
pnpm install --frozen-lockfile
```

这里的 `install` 是 pnpm 自带的安装命令，`--frozen-lockfile` 是安装参数。这条命令不需要项目在 `scripts` 中定义一个名叫 `install` 的脚本。

**先分清“工具自带命令”和“项目脚本”，再判断该执行什么。**

## 2. 在哪里输入命令

### 2.1 本地 PowerShell

在自己 Windows 电脑上打开 PowerShell、Windows Terminal 或 VS Code 的终端，然后进入项目根目录：

```powershell
Set-Location 'D:\webProject\markdown-notesKKK_111'
Get-Location
Get-ChildItem
```

- `Set-Location`：切换目录，也常写为 `cd`。
- `Get-Location`：查看当前目录。
- `Get-ChildItem`：查看当前目录中的文件和文件夹。

这个项目根目录应该能看到 `package.json`、`pnpm-lock.yaml`、`src` 等内容。若你的项目放在其他路径，需要替换示例中的路径。

提示符可能类似：

```text
PS D:\webProject\markdown-notesKKK_111>
```

提示符本身不用输入。代码框上的 `powershell` 也不是命令。

### 2.2 服务器终端

执行 SSH 登录后，同一个窗口就变成在操作服务器，提示符可能类似：

```text
ubuntu@主机名:~$
```

服务器没有自己 Windows 电脑上的 `D:\webProject\...` 路径。返回本地 PowerShell 可在服务器终端执行：

```bash
exit
```

本文中，依赖安装、项目启动、检查和构建默认都在本地项目目录执行。不要混淆本地和服务器。

## 3. 怎样确定项目使用哪个包管理工具

### 3.1 先查看项目约定

查看 README、`AGENTS.md`、贡献指南等项目说明。README 可能由脚手架生成，也可能由开发者编写，还可能不存在或过时，不能只靠是否有 README 判断。

### 3.2 查看 `packageManager`

某些项目会在 `package.json` 中明确指定工具和版本，例如：

```json
{
  "packageManager": "pnpm@10.33.0"
}
```

这是说明格式的示例，不是要求把每个项目都改成这个值。**当前本仓库的 `package.json` 未声明该字段**，需要结合其他依据判断。

### 3.3 查看锁文件

| 锁文件 | 对应工具 | 通常的依赖安装命令 |
| --- | --- | --- |
| `pnpm-lock.yaml` | pnpm | `pnpm install` |
| `package-lock.json` | npm | `npm install` |
| `yarn.lock` | Yarn | `yarn install` |
| `bun.lock` 或一些旧项目的 `bun.lockb` | Bun | `bun install` |

锁文件记录解析后的依赖版本，帮助团队和构建环境获得一致的安装结果。

### 3.4 查看 CI 实际使用什么

本仓库的 `.github/workflows/ci.yml` 和 `desktop.yml` 都安装 pnpm 10，使用：

```powershell
pnpm install --frozen-lockfile
```

结合本项目说明和 `pnpm-lock.yaml`，可以确定当前项目使用 pnpm。

### 3.5 依据冲突时怎么办

- 多个锁文件可能是历史遗留，先看项目约定、`packageManager` 和实际 CI。
- 不要因为电脑上已经有 Yarn，就直接把使用 pnpm 的项目换成 Yarn 安装。
- 如果说明、锁文件与 CI 明显不一致，先向维护者确认，不要随意删除锁文件或生成一套新的锁文件。
- 正式更换包管理工具时，应统一调整锁文件、专用配置、说明和 CI，再验证构建与测试。

本项目还有 `pnpm.overrides` 专用配置，迁移工具时也需要适配。

## 4. 查看本机工具是否存在

```powershell
node --version
npm --version
pnpm --version
```

这些命令查看版本，不是安装依赖。

如果某个命令无法识别，说明该工具可能尚未安装或没有加入 PATH；安装后通常需要重新打开终端。是否需要更新版本，应结合项目约定、工具兼容性和当前受支持版本判断，不要只追求最新版本。

如果 Node.js/npm 已可用，而你需要安装 pnpm 10 系列工具，安装命令的例子是：

```powershell
npm install -g pnpm@10
```

这里是使用 npm 安装 **pnpm 工具本身**。之后本项目的依赖仍由 pnpm 管理；这与混用 npm 和 pnpm 安装同一个项目的依赖是不同的事情。

`-g` 表示全局安装工具。确认 `pnpm --version` 已正常显示时，一般不需要每次运行项目都重复安装 pnpm。

## 5. 安装已有项目依赖

### 5.1 普通安装

在本项目根目录执行：

```powershell
pnpm install
```

工具会读取 `package.json` 和适用的锁文件，将项目依赖准备到 `node_modules` 等对应安装位置。不是把运行结果打包到 `dist`。

常见使用场景：

- 第一次下载/克隆项目。
- 换电脑，尚未安装项目依赖。
- 更新代码后，项目依赖声明或锁文件发生变化。
- 依赖目录缺失，需要重新安装。

日常只修改笔记、修改普通业务代码时，通常不必每次都重新安装全部依赖。

### 5.2 严格按锁文件安装

```powershell
pnpm install --frozen-lockfile
```

适合复现已有项目和 CI 构建。它要求依赖声明与锁文件一致，不允许通过这次安装更新锁文件来解决不一致。

如果提示锁文件与 `package.json` 不一致，先确认代码和锁文件是否来自同一版本。开发者有意修改依赖时，应正常更新锁文件并一起提交；使用者不要直接绕过错误，假设任何重新解析的版本都正确。

npm 项目常用 `npm ci` 做锁定安装，它需要匹配的锁文件，并会重建该项目的安装目录；不是拿来安装当前 pnpm 项目的命令。

Yarn 不同主要版本的严格安装参数有所区别，先执行 `yarn --version`，再查相应版本文档；不要把别的项目的参数机械照搬。

## 6. 给项目新增或移除依赖

这些操作会修改依赖声明和/或锁文件，应与业务代码一起检查、提交。

| 操作 | pnpm 命令示例 | 含义 |
| --- | --- | --- |
| 新增运行依赖 | `pnpm add axios` | 添加应用代码使用的库 |
| 新增开发依赖 | `pnpm add -D typescript` | 添加构建、检查等开发工具 |
| 移除依赖 | `pnpm remove axios` | 移除一个依赖声明并更新安装结果 |

这里的包名用于说明命令，不代表当前项目需要再安装 Axios 或 TypeScript。是否加 `-D` 依据依赖的用途与项目约定决定。

通常：

- `dependencies`：应用所需的运行依赖。
- `devDependencies`：开发、构建、测试和检查工具。

浏览器前端通常先在构建环境安装所需的开发依赖，再生成静态产物。部署静态网站时上传产物即可，不需要把所有 `node_modules` 一起上传。

## 7. 怎样知道启动和构建命令

打开项目的 `package.json`，查看 `scripts`。当前项目包含：

```json
"scripts": {
  "dev": "vite",
  "build": "vite build",
  "preview": "vite preview",
  "type-check": "tsc --noEmit"
}
```

这只是完整 `package.json` 中的一段，不是整个配置文件。真实 JSON 使用双引号；复制时不要混入聊天富文本的 `&#x20;`、行尾 `\` 或代码框标记。

- 左边 `dev`：脚本名称。
- 右边 `vite`：该脚本实际执行的程序。
- `pnpm run dev`：让 pnpm 执行右边的命令。

本项目可简写：

```powershell
pnpm dev
```

为避免与工具自带命令混淆，学习时记成完整写法 `pnpm run 脚本名` 也可以。

查看当前项目有哪些脚本：

```powershell
pnpm run
```

脚本名没有要求必须完全一样。其他项目可能使用 `start`、`serve`、`develop`，甚至自定义名字，始终以它自己的配置和说明为准。

## 8. npm、pnpm、Yarn、Bun 的命令对照

| 场景 | pnpm | npm | Yarn | Bun |
| --- | --- | --- | --- | --- |
| 安装已有依赖 | `pnpm install` | `npm install` | `yarn install` | `bun install` |
| 执行 `dev` 脚本 | `pnpm run dev` | `npm run dev` | `yarn run dev` | `bun run dev` |
| 执行 `build` 脚本 | `pnpm run build` | `npm run build` | `yarn run build` | `bun run build` |
| 添加运行依赖 | `pnpm add axios` | `npm install axios` | `yarn add axios` | `bun add axios` |
| 添加开发依赖 | `pnpm add -D typescript` | `npm install -D typescript` | `yarn add -D typescript` | `bun add -d typescript` |
| 移除依赖 | `pnpm remove axios` | `npm uninstall axios` | `yarn remove axios` | `bun remove axios` |

表格用于认识各工具，不是让你轮流执行。当前仓库统一使用 pnpm。

尤其注意：npm 执行普通项目脚本通常写 `npm run build`、`npm run dev`，不要直接把 `pnpm build` 的前缀换成 `npm build`。`npm start`、`npm test` 是常见特殊入口，不能据此认为所有脚本都可省略 `run`。

## 9. 当前项目的脚本完整说明

| 命令 | 实际脚本 | 用途与场景 |
| --- | --- | --- |
| `pnpm dev` | `vite` | 启动开发服务；当前配置端口为 3000，以实际终端输出为准 |
| `pnpm build` | `vite build` | 生成生产产物，当前输出到 `dist` |
| `pnpm preview` | `vite preview` | 本地检查已构建的产物，先执行 build |
| `pnpm build:check` | `pnpm type-check && pnpm build` | 类型检查通过后再构建 |
| `pnpm type-check` | `tsc --noEmit` | 检查 TypeScript 类型，不输出编译文件 |
| `pnpm lint` | `eslint .` | 检查代码规则和部分错误 |
| `pnpm lint:fix` | `eslint . --fix` | 自动修复可修复的问题，会修改文件 |
| `pnpm format` | `prettier --write ...` | 按配置格式化源码，会修改文件 |
| `pnpm format:check` | `prettier --check ...` | 检查格式，不自动改写文件 |
| `pnpm test` | `vitest run` | 执行测试后结束 |
| `pnpm test:watch` | `vitest` | 进入监听测试模式，文件变化时重新运行相关测试 |
| `pnpm tauri info` | Tauri CLI 子命令 | 检查桌面端相关环境信息 |
| `pnpm desktop:check` | `cargo check --manifest-path src-tauri/Cargo.toml` | 检查 Rust 桌面应用，需要相应 Rust 工具链 |
| `pnpm desktop:dev` | `tauri dev` | 启动 Tauri 桌面开发窗口，需要桌面编译环境 |
| `pnpm desktop:build` | `tauri build` | 构建桌面安装包，需要桌面编译环境；不是普通网页构建 |

`format` 行在表格中省略了文件匹配表达式，完整值以 `package.json` 为准。理解命令用途后再运行会改文件的修复/格式化操作。

本项目仍在使用开发代理处理 AI 请求。`pnpm preview` 查看的是生产产物，开发代理不会因为运行 preview 就自动成为生产代理；本地开发能用 AI，不等于生产部署已经配置正确。

## 10. 按场景执行，而不是把所有命令一起运行

### 场景 A：第一次拿到当前项目

先检查项目约定和工具，再在本地 PowerShell 执行：

```powershell
Set-Location 'D:\webProject\markdown-notesKKK_111'
pnpm install --frozen-lockfile
pnpm dev
```

逐条确认成功。启动后看终端里的访问地址，再用浏览器打开。

### 场景 B：日常手动启动开发服务

依赖已经安装且未改变时：

```powershell
Set-Location 'D:\webProject\markdown-notesKKK_111'
pnpm dev
```

`dev` 通常会一直运行，用于提供页面和处理文件更新；没有自动返回提示符是正常的。停止时在原终端按 `Ctrl+C`，如出现终止批处理的确认提示，按实际意图选择。

### 场景 C：日常双击使用笔记

直接在项目根目录双击 `启动笔记.bat`，也可在本地 PowerShell 执行：

```powershell
& '.\启动笔记.bat'
```

它会自动准备本地服务、选择浏览器并显示带按钮的控制面板。结束使用时，可在面板点击“停止服务”，或运行：

```powershell
& '.\停止笔记服务.bat'
```

BAT 是启动流程的封装，仍依赖本机 Node.js 和完整项目依赖。当前设计中关闭应用窗口或控制面板会保留后台服务。详见[本地启动器说明](local-desktop-launcher.md)。

### 场景 D：修改代码后检查质量

```powershell
pnpm type-check
pnpm lint
pnpm test
```

若在当前电脑遇到旧 pytest 缓存目录无权限的问题，可只排除该缓存目录：

```powershell
pnpm lint --ignore-pattern "pytest-cache-files-*/**"
```

机器负载较高时，测试可限制并发：

```powershell
pnpm test --maxWorkers=2
```

这不修复失败的测试，也不能作为忽略真实错误的方式；仍需查看测试结果。

### 场景 E：准备网页发布文件

```powershell
pnpm type-check
pnpm lint
pnpm build
```

检查 `dist/index.html` 和 `dist/assets/` 是否存在。本地查看构建结果：

```powershell
pnpm preview
```

`dev`、`preview` 的地址和端口可能不同，按各自终端输出访问。浏览器按站点隔离数据，因此地址变化后看到空笔记不一定是数据被删除。

## 11. 参数、短选项和常见符号

| 写法 | 含义 |
| --- | --- |
| `-D` | pnpm 添加开发依赖的短选项，注意大小写与工具差异 |
| `-g` | 常用于全局安装工具，不是安装到当前项目 |
| `--version` | 查看工具版本 |
| `--frozen-lockfile` | pnpm 安装时禁止通过更新锁文件解决不一致 |
| `--noEmit` | TypeScript 只检查，不生成文件 |
| `--fix` | ESLint 自动修复可修复的问题 |
| `--write` | Prettier 改写文件 |
| `--check` | Prettier 检查格式 |
| `&&` | 前一条成功才执行后一条，是否能直接使用取决于执行它的 Shell |
| `& '路径'` | PowerShell 中调用一个用引号包住的程序或脚本路径 |

Windows PowerShell 5.1 不能直接照抄使用 `&&` 的 Shell 命令。可以把命令分开执行并检查结果。本项目 `build:check` 的 `&&` 由包管理器使用的脚本 Shell 执行，因此不要据此判断自己手动操作的 PowerShell 必然支持它。

带空格或中文的路径建议加引号；文档里的示例路径、用户名和域名需要替换。不要把普通说明文字、终端提示符、HTML 转义字符当成命令输入。

## 12. `pnpm exec` 与临时运行工具

例如：

```powershell
pnpm exec vite --version
```

用于在项目依赖的命令环境中执行工具。一般优先使用项目已经提供的脚本，避免手动拼出与项目约定不同的启动参数。

一些生态还有 `npx`、`pnpm dlx` 等工具执行入口，可能下载并运行工具包，并非单纯查看命令。初学时不必用它们替换已明确配置的项目脚本，运行前先确认工具来源、版本和用途。

## 13. Git 命令和依赖命令有什么区别

| 命令 | 作用 |
| --- | --- |
| `git status` | 查看当前分支与文件改动 |
| `git diff` | 查看尚未暂存的改动 |
| `git log -5 --oneline` | 查看最近 5 次提交摘要 |
| `git add 文件路径` | 将指定文件加入暂存区，供下一次提交使用 |
| `git commit -m "提交说明"` | 创建本地提交 |
| `git push` | 按已配置的远端/分支规则推送提交，实际目标应先确认 |
| `git pull` | 获取远端更新并按配置整合到本地，操作前先检查当前改动 |

这些命令管理源码版本，不会替你安装 `package.json` 中的依赖，也不等于把网站发布到自己的服务器。

拉取更新后，如果锁文件或依赖声明发生变化，再按项目约定安装依赖，然后检查和运行。

## 14. 上传和服务器命令各自做什么

| 操作 | 在哪里执行 | 用途 |
| --- | --- | --- |
| `pnpm build` | 自己电脑的项目目录，或专门的构建环境 | 生成网页产物 |
| `scp` | 本地终端 | 将构建包上传到服务器 |
| `ssh` | 本地终端 | 登录远程服务器，后面的输入开始在服务器执行 |
| `sudo apt install ...` | Ubuntu 服务器终端 | 安装服务器上的系统软件 |
| `sudo nginx -t` | 已安装 Nginx 的服务器终端 | 检查 Nginx 配置 |
| `sudo systemctl reload nginx` | 服务器终端 | 在配置检查成功后重载服务 |

Nginx 安装在服务器上负责提供页面和转发请求；它不负责从自己电脑上传项目文件。服务器部署可继续阅读[服务器部署指南](server-deployment.md)。

## 15. 常见报错和排查顺序

| 现象 | 先做什么 |
| --- | --- |
| `pnpm` 无法识别 | 检查是否安装及 PATH，重新打开终端后执行 `pnpm --version` |
| 找不到 `package.json` | 执行 `Get-Location`，进入正确项目根目录 |
| `Missing script` / 找不到脚本 | 查看 `package.json` 的 `scripts`，执行 `pnpm run` 核对名称 |
| 锁文件不一致 | 核对 `package.json` 与锁文件是否一起更新，不要直接删除锁文件 |
| Node.js 版本不兼容 | 查看错误要求及项目约定，检查 `node --version` |
| `vite` 找不到 | 先确认依赖安装成功，通过项目脚本启动 |
| 依赖下载超时 | 保留错误提示，检查网络、代理和软件源配置；不要反复切换包管理器 |
| 端口 3000 占用 | 查明原服务，在原终端正常停止，或使用本项目启动器复用已识别的服务 |
| 启动后一直不结束 | `dev` 或监听测试可能本就需要常驻，看是否已经显示访问地址 |
| build 结束后没有网页自动打开 | 构建负责生成文件，检查 `dist`；需要查看时再用 preview |
| 页面能打开但 AI 失败 | 检查页面错误、API 设置与代理；启动命令成功不保证所有外部服务可用 |
| 自动修复后文件发生变化 | 用 `git diff` 检查结果，确认是否符合预期 |
| 出现多个不同锁文件 | 核对项目约定与 CI，确认是否误用了其他包管理工具 |

出现错误时，一次处理一个问题。先记录“当前目录、执行的命令、原始错误提示”，再决定下一步；不要把删除依赖、删除锁文件或关闭权限限制作为通用解决办法。

## 16. 当前项目日常速查

```text
第一次准备环境：       pnpm install --frozen-lockfile
查看有哪些项目脚本：   pnpm run
手动启动网页：         pnpm dev
日常双击启动：         启动笔记.bat
停止双击启动的服务：   控制面板的停止按钮 / 停止笔记服务.bat
类型检查：             pnpm type-check
代码检查：             pnpm lint
执行测试：             pnpm test
构建网页发布文件：     pnpm build
本地预览发布文件：     pnpm preview
查看源码改动：         git status / git diff
```

记忆顺序：**先进入正确目录 → 查项目约定、配置和锁文件 → 安装依赖 → 执行指定脚本 → 看结果与错误提示。**
