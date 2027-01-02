<h1 align="center">
  <img src="gg-app/installer/logo.png" alt="" width="96"><br>
  GG Coder
</h1>

<p align="center">
  <strong>用更少的 token，更快完成编程任务。</strong><br>
  GG Coder 是专为编程优化的 AI 框架，提供桌面应用和命令行工具。
</p>

<p align="center">
  <a href="https://github.com/KenKaiii/gg-framework/releases/latest"><img src="https://img.shields.io/github/v/release/KenKaiii/gg-framework?style=flat&amp;label=Download&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="GG Coder desktop release"></a>
  <a href="https://github.com/KenKaiii/gg-framework"><img src="https://img.shields.io/github/stars/KenKaiii/gg-framework?style=flat&amp;label=Stars&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="Star GG Coder on GitHub"></a>
  <a href="https://github.com/KenKaiii/gg-framework/releases"><img src="https://img.shields.io/github/downloads/KenKaiii/gg-framework/total?style=flat&amp;label=App%20downloads&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="Desktop app downloads"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="README.pt-BR.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.fr.md">Français</a>
</p>

<p align="center">
  <img src="docs/art/code.png" alt="GG Coder 的代码模式：在 gg-coder 项目中新建会话" width="100%">
</p>

<sub>本页为翻译版本，内容可能晚于英文版更新。如有出入，以 [English README](README.md) 为准。</sub>

如果你每天都写好几个小时的代码，每多一次请求，就多花一份时间和 token。每个任务用的 token 越少，你就能在订阅额度内做更多事，或者少付一些 API 费用。每天只要少等 25 分钟，**五个工作日就能省下两个多小时**。

## 为什么选择 GG Coder

**因为别的 AI 编程 agent 实在让我火大。**

给现成的 agent 换个界面，它发送的提示词还是一样。GG Coder 有自己的 [agent 循环](packages/gg-agent/README.md)和[编程引擎](packages/gg-engine/README.md)。即使不用桌面应用，也可以把它们集成到自己的项目中。

### 换模型，不用换工作流

有了更合适的模型，不必换应用，也不用从头配置。在 GG Coder 的同一个项目中，你可以用 Claude 规划新功能，用 GPT 审查代码改动，也可以运行本地模型。

把测试命令写进项目指令，把发布前的检查清单做成技能，再通过 MCP 接入工单系统。即使换了模型提供商，这些配置也能继续用。

### GG Coder 如何节省 token 和时间

比如只改一行代码，模型需要知道怎么读取和编辑文件，没必要把所有工具的说明都读一遍。GG Coder 按需加载专用工具，并保持提示词开头的内容不变，方便模型提供商复用缓存中的 token。

<img src="docs/art/readme-usage.webp" alt="示例：发送四次请求时，每次 100 个 token 的内置指令共消耗 400 个 token，每次 1,000 个则共消耗 4,000 个。" width="100%">

我们衡量的是**得出正确结果需要多长时间**，而不是每秒生成多少 token。在 2026 年 11 月的基准测试中，20 个 agent 用 Claude Haiku 5.5 完成相同的 7 项任务。GG Coder 用时最短，费用也最低。

<img src="docs/art/readme-race.webp" alt="同样的任务、同样的模型：GG Coder 用 102 秒、$0.014 完成，Claude Code 用了 142 秒、$0.037" width="100%">

<details>
<summary>查看全部 20 个 agent 的结果和测试方法</summary>

| Agent              | 完成用时      | 用量            |
| ------------------ | ------------- | --------------- |
| **GG Coder**       | **102 s**     | **$0.014**      |
| Codewhale          | 112 s (+10%)  | $0.022 (+58%)   |
| Goose              | 132 s (+29%)  | $0.020 (+46%)   |
| GitHub Copilot CLI | 136 s (+33%)  | $0.025 (+83%)   |
| Kimi Code          | 138 s (+36%)  | $0.024 (+74%)   |
| Claude Code        | 142 s (+39%)  | $0.037 (+169%)  |
| ForgeCode          | 155 s (+52%)  | $0.042 (+204%)  |
| Dirac              | 160 s (+57%)  | $0.029 (+114%)  |
| Crush              | 165 s (+62%)  | $0.037 (+173%)  |
| Factory Droid      | 167 s (+64%)  | $0.025 (+83%)   |
| Mistral Vibe       | 169 s (+66%)  | $0.036 (+164%)  |
| DeepSeek-Reasonix  | 170 s (+67%)  | $0.027 (+99%)   |
| Oh My Pi           | 170 s (+67%)  | $0.031 (+123%)  |
| Xum                | 172 s (+69%)  | $0.041 (+203%)  |
| Docker Agent       | 173 s (+70%)  | $0.021 (+51%)   |
| Qwen Code          | 177 s (+74%)  | $0.049 (+257%)  |
| Prime Agent        | 190 s (+86%)  | $0.029 (+111%)  |
| Hermes Agent       | 190 s (+87%)  | $0.027 (+100%)  |
| Deep Agents        | 201 s (+97%)  | $0.041 (+198%)  |
| jcode              | 380 s (+274%) | $0.178 (+1196%) |

<sub>表格：2026 年 11 月 4 日的一次完整比拼。20 个 agent，均为当前稳定版（GG Coder v0.102.0），7 个任务，每个跑 5 次（共 700 次），全部使用 Claude Haiku 5.5 和相同的思考设置。每个 agent 拿到相同的提示词，每次运行都使用项目的全新副本，并以原始状态运行（GG Coder 也一样）：只用自带的内置提示词和工具，没有技能、插件、MCP 服务器或自定义指令。任务使用小型测试项目，外加一个关于 Vite 代码库（v8.3.5）的问题，因此没有 agent 是在处理自己的代码。只有隐藏测试通过或答案正确时，该次运行才算数。</sub>

</details>

> ⭐ **如果 GG Coder 帮你省了时间或钱，请给它点个 Star。** 这是其他开发者发现它的主要方式。

## 还包括

- **用你自己的订阅。** Claude、ChatGPT、Kimi Code、MiniMax、MiMo 套餐，任意 API 密钥或本地模型。
- **新手也能规范上线。** 写代码只是其中一部分。一键检查安全、合规、数据安全、无障碍、测试等，你不需要知道该问什么。
- **Play：** 一个频道管好你所有的项目。它的 captain 把每项任务交给对应项目里的 coder，盯着你的 CI 和 pull request，任何有风险的操作都会先等你批准。
  <br><img src="docs/art/readme-play.webp" alt="一个 Play 频道：captain 把修复交给 coder，push 前先问你，然后汇报结果" width="100%">
- **GG Goals：** 交出一个完整目标，由一组 worker 帮你完成。
- **Chat：** 能记住上下文的对话。
- **GG Motion：** 把你的想法变成视频。
- **iPhone 版 GG Coder：** 把智能体装进口袋。随时随地回答、批准或叫停。[在 TestFlight 加入测试](https://testflight.apple.com/join/gHGMuU1K)。

## 快速开始

1. 安装 GG Coder：

   **macOS（Apple Silicon）：** [下载最新版本](https://github.com/KenKaiii/gg-framework/releases/latest)，然后打开 `.dmg`。

   **Windows：** [下载最新版本](https://github.com/KenKaiii/gg-framework/releases/latest)，然后运行 `.exe` 安装程序。

   **Linux（x86_64）：** [下载最新版本](https://github.com/KenKaiii/gg-framework/releases/latest)，然后安装 `.deb`（`sudo apt install ./GG*.deb`）或 `.rpm`（`sudo dnf install ./GG*.rpm`）。

   **开发：** 安装好 Node.js、pnpm 和 [Tauri 前置依赖](https://v2.tauri.app/start/prerequisites/) 后：

   ```bash
   git clone https://github.com/KenKaiii/gg-framework.git
   cd gg-framework
   pnpm install
   pnpm build
   pnpm --filter gg-app tauri dev
   ```

2. 打开应用，连接你的 AI 服务商，然后选择 Play、Code、Chat、Goals 或 Motion。

## 基于框架开发

<a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/v/@kenkaiiii/ggcoder?style=flat&amp;label=CLI&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="ggcoder npm version"></a>
<a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/dm/@kenkaiiii/ggcoder?style=flat&amp;label=CLI%20downloads&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="ggcoder npm downloads per month"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-e4f2ff?style=flat&amp;labelColor=1d62b5" alt="AGPL-3.0 License"></a>

只想要引擎，不要桌面应用？在你自己的应用里使用同样的包，按需安装。

- [**@kenkaiiii/gg-ai**](packages/gg-ai/README.md): 连接 AI 服务商并流式获取响应。
- [**@kenkaiiii/gg-agent**](packages/gg-agent/README.md): 构建能使用你的工具、逐步完成任务的 agent。
- [**@kenkaiiii/gg-core**](packages/gg-core/README.md): 模型选择、身份验证和本地模型发现。
- [**@kenkaiiii/ggcoder**](packages/ggcoder/README.md): 应用和 CLI 背后的编程 agent、会话和工具。

构建你自己的 agent，从这里开始：

```bash
npm install @kenkaiiii/gg-ai @kenkaiiii/gg-agent
```

上面的包链接里有安装和使用说明。采用 AGPL-3.0 许可：你可以在此基础上开发；如果你分发修改后的版本，或将其作为网络服务运行，需要以相同许可证公开相应源代码。

## 参与贡献

欢迎提交 bug 报告、想法和 pull request。开始前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 和[行为准则](CODE_OF_CONDUCT.md)。

## 跟我一起学

[YouTube](https://youtube.com/@kenkaidoesai) · [Raid+](https://www.skool.com/kenkai)

来我的 [Skool 社区](https://www.skool.com/kenkai)一起构建。获取帮助、分享你的作品，学习如何更好地利用 AI。

## Star 历史

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="GG Coder Star 历史图表" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">如果 GG Coder 对你有用，⭐ 点个 Star，让更多人发现它。</p>
