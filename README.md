# DeepSeek Harness Code (DSHCode)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-0.4.0--rc.1-5f6cff.svg)](#环境要求)
[![Language servers](https://img.shields.io/badge/LSP-clangd%20%7C%20Pyright-2f9e44.svg)](#语言服务器)
[![GitHub](https://img.shields.io/badge/GitHub-defineyumi%2FDSHCode-181717?logo=github)](https://github.com/defineyumi/DSHCode)

> A Cursor-style coding workbench for **DeepSeek Harness (DSH)**, with a standalone Linux Electron desktop app (its own window, icon and dock identity).

DeepSeek Harness Code（简称 **DSHCode**）是运行在 DeepSeek Harness（DSH）上的 Cursor 式编码工作台插件：**左侧文件树、中间可编辑的 Monaco 编辑器 / 审阅中心、右侧 Agent 对话**，并附带 Linux 独立桌面应用（Electron）。双击桌面图标后，它会自动停止旧的 DSH 服务、启动独立的 `dsh web`，并在自有图标/应用身份的 IDE 窗口中打开（不再借用 Edge/Chrome 浏览器窗口），**不再需要 VS Code 的 DSH 面板扩展**。

> DSHCode 是 CursorLike v0.1.2 的重度修改 fork；CursorLike 本身是 dsh-vscode-mode 0.20.2 的 MIT fork。详见[来源与许可](#来源与许可)。  
> 社区项目，与 DeepSeek、Cursor / Anysphere 无关联。

## 截图

以下截图来自一个隔离的 demo 工作区（亮/暗主题 + C 语言引用 Peek）：

<p align="center">
  <img src="assets/screenshots/workbench-light.png" alt="DeepSeek Harness Code 亮色工作台：左侧文件树、中间 Monaco 编辑器、右侧 Agent 对话" width="1100">
</p>
<p align="center"><em>亮色工作台：左侧文件树 · 中间 Monaco 编辑器 · 右侧 Agent；底部状态栏显示 clangd 已就绪</em></p>

<p align="center">
  <img src="assets/screenshots/workbench-dark.png" alt="DeepSeek Harness Code 暗色工作台" width="1100">
</p>
<p align="center"><em>暗色主题（工作台跟随 DSH 的亮/暗/系统主题）</em></p>

<p align="center">
  <img src="assets/screenshots/c-references.png" alt="C 代码查找所有引用：Monaco Peek 视图" width="1100">
</p>
<p align="center"><em>C/C++：在 <code>g_stop = 1;</code> 上执行「查找所有引用」，由 clangd 返回 4 处引用</em></p>

## 特性

- **Cursor 式三栏工作台** — 左侧 CursorLike 活动栏 + 文件树；中间编辑器与审阅中心；右侧保留 DSH 官方 Conversation（Agent 对话、工具调用、任务/目标、模型选择、输入框）。Agent 列可拖动调宽（最小 280px；上限随窗口宽度自适应，始终为编辑区保留至少 380px），双击分界线恢复默认宽度。进入「插件」等全局主面板时自动切回 DSH 官方布局（侧栏可见、面板全宽），点击会话即可回到工作台。
- **编辑器** — Monaco：页签、面包屑、行内差异标记、外部修改保护、`Ctrl/Cmd+S` 保存；文件树、QuickOpen、工作区搜索与大纲。资源管理器标题栏提供「新建文件」「新建文件夹」按钮（落点跟随当前选中的目录；选中文件时取其父目录），也支持右键菜单新建、重命名、删除、复制/粘贴。
- **多根工作区文件夹** — 左侧资源管理器以 DSH 工作区的文件夹为根（对齐 VS Code / Cursor）：单根时直接展开根目录内容，多根时每个文件夹显示为可折叠的根行；在弹窗中添加/移除文件夹后文件树立即更新。点击资源管理器顶部的根目录名（或右键根行/空白处「工作区文件夹…」）可管理 DSH 工作区的目录：添加文件夹、移除文件夹、设为主目录。修改作用于该工作区的全部会话（已有会话从下一轮开始使用新目录，新会话从主目录启动）；当前会话目录仍用于相对路径解析和新会话主目录。文件打开、新建、重命名、删除、复制/粘贴与 OS 定位均支持任一工作区文件夹。QuickOpen 与内容搜索目前仍只覆盖会话目录。
- **差异审查** — 每个会话的待审文件条固定在编辑区顶部（`待审文件 N`、`+/-`、`Review`、`Undo All`、`Keep All` 与逐文件 chip），同一文件多轮修改按会话累计为一份 diff；Keep / Undo 在编辑区内完成。官方改动卡、Review 页与文件链接也会被导向工作台中间列。
- **AI 编辑** — Tab 补全（Monaco ghost text）、Quick Edit（选中代码 → 浮层修改 → diff 预览 → 接受/拒绝）、Add to Chat、把文件/文件夹拖进输入框生成引用。
- **语言智能** —
  - **C/C++**：clangd（转到定义、查找所有引用、悬停、补全、大纲、诊断、语义高亮）；
  - **Python**：Pyright / basedpyright（同上）；
  - 自动发现语言服务器（PATH、`~/.local/bin`、pnpm、nvm 各 Node 版本 `bin`、VS Code/Cursor 的 clangd 扩展目录），也可在设置页手动指定命令/路径；
  - 自动启动 clangd 时传入 `--query-driver` 查询系统编译器，避免标准 C++ 头（如 `<array>`）搜索路径猜错；clangd 不读取 `.vscode/c_cpp_properties.json`，功能开关宏请写入项目 `.clangd` 的 `CompileFlags.Add`；
  - 语言服务器未安装或启动失败时明确降级，不影响语法高亮与编辑；
  - **Lua / C# 的语言服务器支持已在本 fork 中移除**（保留语法高亮与 fallback 大纲）。
- **文档与工程文件** — PDF 阅读与批注（分页/缩放/文本层；文本框、画笔、高亮并保存回写）；Markdown 与图片预览；`CMakeLists.txt` / `*.cmake` / `*.cmake.in` 语法高亮、注释/括号/折叠与常用命令补全；Makefile / `*.mk` / `*.make` 及 Protobuf、GraphQL、HCL/Terraform、WGSL、Solidity、reStructuredText 的语法识别。
- **性能** — 后台轮询按内容去重（LSP 状态/诊断、差异记录、文件树跟随），空闲时不再周期性触发整页重渲染；LSP 状态只在真正切换会话时强制刷新（运行中会话的重复通知不再反复请求）；LSP 就绪后轮询降频（1.5s → 5s）；滚动时暂时隐藏选区操作条，避免每帧 React 更新。
- **外观** — 亮 / 暗 / 跟随系统；「设置 → DeepSeek Harness Code → 差异外观」可按主题分别调节新增行/删除行颜色、对比度（50%–200%）与透明度（0%–100%），即时预览并自动保存。
- **字号** — 「设置 → DeepSeek Harness Code → 字号」可独立调节 DSHCode 的**界面字号**（80%–140%，覆盖文件树、文件标签、待审文件条、状态栏、菜单与设置页）与**代码字号**（10–28px，默认跟随官方正文字号）；改动即时生效并自动保存，重启或换端口后恢复。文件标签与待审文件条默认已放大。
- **独立桌面模式（Linux）** — App 窗口无浏览器栏，默认最大化；使用跟随 DSH 主题的自定义标题栏：左侧 DSHCode 鲸鱼 logo + 左对齐产品名，右侧保留原生最小化/最大化/关闭按钮与窗口边缘缩放；标题栏可拖动、双击最大化/还原，主题切换实时同步；检测并优雅停止旧 DSH 服务（如 VS Code 扩展启动的服务），本启动器启动的服务则直接复用；窗口标题固定为 **DeepSeek Harness Code**，不随当前会话名变化。
- **兼容** — 仍可作为普通 DSH 插件在 DSH Web / VS Code 面板中加载；独立运行时不需要 VS Code、`dsh-vscode-bridge` 或 `dsh-cursorlike-vscode-open`。

## 环境要求

- **DeepSeek Harness（DSH）0.4.0-rc.1**（`engines.dsh: >=0.4.0-rc.1 <0.5.0-0`）。DSH 是独立的上游项目，不随本仓库分发。
- **Node.js** `^22.19.0 || >=24.0.0`，以及 npm（构建插件）。
- **语言服务器（按需）**：clangd（C/C++）、Pyright 或 basedpyright（Python）。
- **独立桌面应用（可选）**：Linux + 桌面环境；需要 `dsh` 命令在 PATH 中（或通过 `DSH_DESKTOP_BIN` 指定）、`ss`、`flock`；安装脚本会优先从本机 Electron 缓存（或 `DSH_DESKTOP_ELECTRON`）准备独立窗口运行时；Electron 不可用时退化为 Edge / Chrome / Chromium 的 `--app` 窗口。

## 安装

### 1. 构建插件

```bash
git clone https://github.com/defineyumi/DSHCode.git
cd DSHCode
npm install
npm run build
```

`lib/` 是构建产物，不进入版本库；`npm install` 会触发 `prepare` 构建，也可以显式运行 `npm run build`。

### 2. 接入 DSH web profile

在 `~/.dsh/profiles/web/package.json` 中加入本地 link，并把包名追加到 `dsh.profile.bundles`：

```json
{
  "dependencies": {
    "dsh-cursorlike": "link:/absolute/path/to/DSHCode"
  },
  "dsh": {
    "profile": {
      "bundles": [
        "@deepseek-ai/dsh-base",
        "@deepseek-ai/dsh-web-app",
        "dsh-cursorlike"
      ]
    }
  }
}
```

在 profile 目录执行安装并完全重启 DSH：

```bash
cd ~/.dsh/profiles/web
pnpm install
```

> 为兼容历史配置，**插件包名 / 插件 ID 仍为 `dsh-cursorlike`**；界面显示名与窗口标题为 DeepSeek Harness Code。若你的 profile 不是 `web`，把路径换成对应 profile。

### 3. 语言服务器

```bash
# C/C++：任选其一
pip install --user clangd            # PyPI wheel（用户级安装）
# 或 sudo apt install clangd / 系统包管理器

# Python：任选其一
npm install -g pyright
pip install basedpyright
```

- **C/C++**：Makefile 等无编译数据库的项目，在项目根目录放 `.clangd` 或生成 `compile_commands.json`：

  ```yaml
  CompileFlags:
    Add: [-std=c11, -I., -Iinclude]
  ```

  CMake 项目可用 `cmake -S . -B build -DCMAKE_EXPORT_COMPILE_COMMANDS=ON`。没有编译数据库时 clangd 只做单文件回退解析。
- **Python**：不需要编译数据库。Pyright 会读取项目的 `pyrightconfig.json`、`pyproject.toml` 并自动识别虚拟环境；自定义环境可在 `pyrightconfig.json` 中设置 `venvPath` / `venv`。
- 安装后如果状态栏未显示对应 LSP，可在「设置 → DeepSeek Harness Code → 语言服务器」查看候选并「重新检测」（首次保存配置后重启一次 DSH 更稳妥）。

### 4. 安装桌面应用（Linux，可选）

```bash
./packaging/linux/install-desktop.sh
```

脚本会安装：

- 启动器：`~/.local/bin/dsh-desktop`（源码在 `packaging/linux/dsh-desktop`）
- Electron 桌面壳：`~/.local/share/dsh-desktop/app`（源码在 `packaging/linux/electron-app`）
- Electron 运行时：`~/.local/share/dsh-desktop/electron`（优先从 `~/.cache/electron` 中已有的 `electron-v*-linux-x64.zip` 解压；也可在安装时用 `DSH_DESKTOP_ELECTRON=/path/to/electron` 指定）
- 图标：`~/.local/share/icons/dsh-desktop.png`
- 应用菜单项：`~/.local/share/applications/dsh-desktop.desktop`
- 桌面图标：`<桌面目录>/DeepSeek Harness Code.desktop`（桌面目录存在时）

之后双击桌面上的 **DeepSeek Harness Code**：

1. 检查 3080 端口上的 DSH 服务；如果它是 VS Code 扩展或手动启动的服务，先优雅停止；
2. 启动独立的 `dsh web --host 127.0.0.1 --port 3080 --no-open`；
3. 解析带 token 的启动 URL，用 Electron 独立窗口打开（自有 WM_CLASS/图标，Ubuntu Dock 显示 DSHCode 而不是 Edge）；
4. 如果服务已经是该启动器启动的，则直接复用并打开窗口，不重启（不会打断正在进行的会话）；
5. 端口被非 DSH 程序占用时不杀进程，只提示错误。

Electron 窗口的 `WM_CLASS` 与桌面项的 `StartupWMClass=dsh-desktop` 匹配，因此任务栏/Dock 显示 DSHCode 自己。窗口使用独立用户数据目录 `~/.config/dsh-desktop`，首次启动可能需要在界面里重新选择一次工作区/会话（插件侧栏/页签等状态会从 Host 镜像恢复）。若 Electron 不可用，启动器会自动退化为 Edge/Chrome/Chromium 的 `--app` 窗口。

状态与日志位于 `~/.local/state/dsh-desktop/`（`web.log`、`web.pid`、`url`、`electron.log`，权限 700/600）。

启动器支持以下环境变量：`DSH_DESKTOP_BIN`、`DSH_DESKTOP_HOST`、`DSH_DESKTOP_PORT`、`DSH_DESKTOP_STATE_DIR`、`DSH_DESKTOP_NO_OPEN`、`DSH_DESKTOP_ELECTRON`、`DSH_DESKTOP_APP_DIR`、`DSH_DESKTOP_BROWSER`（设置后强制用浏览器 App 窗口）。

> 桌面环境首次可能把 `.desktop` 当作“不受信任的启动器”：右键选择“允许启动”，或执行  
> `gio set "$(xdg-user-dir DESKTOP)/DeepSeek Harness Code.desktop" metadata::trusted true`。  
> 启动器需要 `dsh` 在桌面会话的 PATH 中；若你的 DSH 安装不在默认位置，可创建 `~/.local/bin/dsh` wrapper，或在启动器里设置 `DSH_DESKTOP_BIN`。

### 5. 不用桌面图标时手动启动

```bash
dsh web --host 127.0.0.1 --port 3080
```

DSH 会打印带 token 的访问 URL，用浏览器打开即可。此方式使用普通浏览器标签；若想获得无浏览器栏的 App 窗口，请使用上面的桌面启动器。

## 使用与快捷键

- 打开文件：左侧文件树；QuickOpen「快速打开文件」（浮动搜索框，通过命令或平台可用的快捷键触发）；文件统一在中间列的 CursorLike 编辑器打开。
- 工作区文件夹：点击资源管理器顶部的根目录名，或右键根行/资源管理器空白处选「工作区文件夹…」；可添加/移除目录或设为主目录（不删除磁盘文件）。左侧文件树立即按新的文件夹列表显示（单根直接展开，多根显示可折叠根行）。
- 转到定义：F12 或右键「转到定义」；查找所有引用：Shift+F12 或右键「查找所有引用」（自动弹出 Peek 视图）。
- 保存：`Ctrl/Cmd+S`；显示/隐藏文件资源管理器：左侧图标列底部箭头；命令栏：`Ctrl+Shift+P`（插件快捷键在 DSH Web/Linux 下可能未绑定，以当前平台实际键位为准）。
- 待审改动：编辑区顶部待审条与代码区内的 Keep/Undo；审批记录支持多轮累计和归档回滚。
- 设置：DSH 设置中的 DeepSeek Harness Code 页（编辑器 / 差异外观 / AI 补全 / 语言服务器 / 性能优化 / 兼容性）。

## 开发与测试

```bash
npm run typecheck
npm test -- --testTimeout=15000
npm run build
```

当前基线：**113 个测试文件通过；1439 项通过，1 项跳过**。

主要目录：

- `src/client/` — 浏览器侧：三栏工作台、编辑器/差异审查 UI、LSP 客户端、设置、主题与桌面窗口标题
- `src/lsp/` — Host 侧：LSP provider 发现、JSON-RPC、文档同步、符号/诊断查询
- `src/shared/` — 共享类型与配置
- `packaging/linux/` — Linux 桌面启动器与安装脚本
- `tests/` — Vitest 单元/回归测试

## 已知限制

- 本项目是 DSH 插件，仍需安装 DSH 0.4.x；Linux 桌面应用由 Electron 外壳 + `dsh web` 服务 + 启动器组成，通过安装脚本创建桌面图标。
- 已在 DSH `0.4.0-rc.1` 上验证；DSH 升级后可能需要小幅适配。
- 需要本机自行安装语言服务器；C/C++ 跨文件解析依赖 `compile_commands.json` 或 `.clangd`。
- Lua / C# 的 LSP 支持已移除（语法高亮与 fallback 大纲仍在）。
- 桌面应用当前只提供 Linux 版本；默认使用 Electron 独立窗口，Electron 不可用时才退化到 Edge/Chrome/Chromium 的 `--app` 窗口。
- DSH 官方扩展（VS Code 的 DSH 面板扩展）与本插件独立，本项目不捆绑也不修改 DSH 本体。

## 来源与许可

DSHCode 是以下项目的衍生作品，按 MIT 许可发布：

| 项目 | 说明 |
|---|---|
| [CursorLike](https://github.com/leifangwen88/dsh-cursorlike) `v0.1.2` | 本仓库的直接上游（重度修改 fork） |
| [dsh-vscode-mode](https://github.com/Lenonss/DSH_VsCodeMode) `0.20.2` | CursorLike 的上游（MIT） |
| DeepSeek Harness (DSH) | 独立的上游运行时与宿主，不随本仓库分发 |

**本 fork 相对 CursorLike v0.1.2 的主要改动**

- 适配 DSH 0.4.0-rc.1（Cordis 服务、slots、会话/设置 API、React 19 等）；
- 重做 Cursor 式三栏工作台（可拖拽 Agent 列、官方导航浮层、亮/暗主题、差异外观设置）；
- 新增 Linux 独立桌面启动器与 App 窗口支持，不再依赖 VS Code 扩展；窗口标题固定为 DeepSeek Harness Code；使用跟随主题并带 DSHCode logo 的自定义标题栏（保留原生窗口按钮与边缘缩放）；
- 接入 C/C++ clangd 与 Python Pyright，移除 Lua / C# 的语言服务器支持；
- 修复 PDF 阅读（加载、挂载、布局与文本层）并补齐 CMake/Makefile 等工程文件语法支持；优化编辑器滚动与后台轮询的重渲染开销；
- 新增 DSHCode 独立字号设置（界面字号/代码字号），并放大文件标签栏与待审文件条，不再受官方文字大小仅影响对话栏的限制；
- 大幅收敛界面文案与品牌（DeepSeek Harness Code / DSHCode），清理历史内部文档与素材。

完整的版权与第三方声明见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)：

- 上游与 CursorLike 的 MIT 许可及版权声明均保留；
- 内置的 Monaco Editor（MIT）、PDF.js（Apache-2.0）等资产保留各自许可；
- DeepSeek Harness Code 是社区项目，与 DeepSeek、Cursor / Anysphere 及上游维护者无关联。
