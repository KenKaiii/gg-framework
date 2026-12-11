<p align="center">
  <img src="gg-app/icon-source.png" alt="GG Coder app icon" width="128">
</p>

<p align="center">
  <img src="docs/art/home.png" alt="GG Coder desktop home screen">
</p>

<p align="center">
  <strong>다른 에이전트들이 너무 짜증 나서 만들었습니다.</strong>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.ja.md">日本語</a> | <strong>한국어</strong> | <a href="README.es.md">Español</a> | <a href="README.pt-BR.md">Português</a> | <a href="README.de.md">Deutsch</a> | <a href="README.fr.md">Français</a>
</p>

<p align="center">
  <a href="https://github.com/KenKaiii/gg-framework/releases/latest"><img src="https://img.shields.io/github/v/release/KenKaiii/gg-framework?style=for-the-badge&label=Download&color=b0b6ff" alt="GG Coder desktop release"></a>
  <a href="https://github.com/KenKaiii/gg-framework"><img src="https://img.shields.io/github/stars/KenKaiii/gg-framework?style=for-the-badge&label=Stars&color=yellow" alt="Star GG Coder on GitHub"></a>
  <a href="https://github.com/KenKaiii/gg-framework/releases"><img src="https://img.shields.io/github/downloads/KenKaiii/gg-framework/total?style=for-the-badge&label=App%20downloads&color=2ecc71" alt="Desktop app downloads"></a>
  <a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/dm/@kenkaiiii/ggcoder?style=for-the-badge&label=CLI%20downloads&color=2ecc71" alt="ggcoder npm downloads per month"></a>
  <a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/v/@kenkaiiii/ggcoder?style=for-the-badge&label=CLI&color=blue" alt="ggcoder npm version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg?style=for-the-badge" alt="AGPL-3.0 License"></a>
  <a href="https://youtube.com/@kenkaidoesai"><img src="https://img.shields.io/badge/YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white" alt="YouTube"></a>
  <a href="https://www.skool.com/kenkai"><img src="https://img.shields.io/badge/Skool-Raid%2B-b0b6ff?style=for-the-badge" alt="Raid+ on Skool"></a>
</p>

<sub>이 페이지는 번역본이라 영어판보다 업데이트가 늦을 수 있습니다. 내용이 다르면 [English README](README.md)가 우선합니다.</sub>

GG Coder는 이미 결제하고 있는 AI 구독을 더 알차게 쓰게 해 주는 데스크톱 코딩 에이전트입니다.

> ⭐ **GG Coder로 시간이나 비용을 아꼈다면 Star를 눌러 주세요.** 다른 개발자들이 GG Coder를 찾는 가장 큰 경로입니다.

## GG Coder를 써야 하는 이유

대형 AI 제공업체의 코딩 에이전트는 비대합니다. 요청마다 거대한 내장 지침을 보내고, 스킬 같은 추가 기능 말고는 바꿀 수 있는 것이 거의 없습니다. 그 군더더기만큼 사용량을 내고, 단계마다 기다려야 합니다.

GG Coder는 같은 강력한 모델을 군더더기 없이 씁니다. 작업은 더 빨리 끝나고 사용량은 줄어듭니다. 구독을 더 알차게 쓰거나 API 비용을 줄일 수 있습니다.

> [!NOTE]
> **더 빠르다는 건 초당 토큰이 더 많다는 뜻이 아닙니다.** 아래 에이전트는 모두 같은 모델을 썼으니 모델 자체의 속도는 모두 같았습니다. 차이를 만드는 건 에이전트입니다. 모델에게 얼마나 많이 읽고 쓰게 하는지, 끝내기까지 몇 단계를 거치는지. 둘 다 적을수록 더 빨리 끝나고 사용량도 줄어듭니다.

<img src="docs/art/readme-usage.webp" alt="사용량이 가는 곳: 비대한 에이전트는 요청마다 거대한 지침을 다시 보내고, GG Coder는 일부만 보내 더 적은 요청으로 끝냅니다" width="100%">

같은 모델로 20개 에이전트를 경주시킨 결과, GG Coder가 가장 먼저 끝냈고 가장 적게 썼습니다. 같은 작업에 Claude Code는 39% 더 오래 걸렸고 169% 더 많이 썼습니다.

<img src="docs/art/readme-race.webp" alt="같은 작업, 같은 모델: GG Coder는 102초·$0.014, Claude Code는 142초·$0.037" width="100%">

| 에이전트           | 완료까지 걸린 시간 | 사용량          |
| ------------------ | ------------------ | --------------- |
| **GG Coder**       | **102 s**          | **$0.014**      |
| Codewhale          | 112 s (+10%)       | $0.022 (+58%)   |
| Goose              | 132 s (+29%)       | $0.020 (+46%)   |
| GitHub Copilot CLI | 136 s (+33%)       | $0.025 (+83%)   |
| Kimi Code          | 138 s (+36%)       | $0.024 (+74%)   |
| Claude Code        | 142 s (+39%)       | $0.037 (+169%)  |
| ForgeCode          | 155 s (+52%)       | $0.042 (+204%)  |
| Dirac              | 160 s (+57%)       | $0.029 (+114%)  |
| Crush              | 165 s (+62%)       | $0.037 (+173%)  |
| Factory Droid      | 167 s (+64%)       | $0.025 (+83%)   |
| Mistral Vibe       | 169 s (+66%)       | $0.036 (+164%)  |
| DeepSeek-Reasonix  | 170 s (+67%)       | $0.027 (+99%)   |
| Oh My Pi           | 170 s (+67%)       | $0.031 (+123%)  |
| Xum                | 172 s (+69%)       | $0.041 (+203%)  |
| Docker Agent       | 173 s (+70%)       | $0.021 (+51%)   |
| Qwen Code          | 177 s (+74%)       | $0.049 (+257%)  |
| Prime Agent        | 190 s (+86%)       | $0.029 (+111%)  |
| Hermes Agent       | 190 s (+87%)       | $0.027 (+100%)  |
| Deep Agents        | 201 s (+97%)       | $0.041 (+198%)  |
| jcode              | 380 s (+274%)      | $0.178 (+1196%) |

<sub>표: 2026년 11월 4일에 진행한 한 번의 전체 경주. 20개 에이전트(모두 현재 안정 버전, GG Coder는 v0.102.0), 7개 작업, 작업당 5회(총 700회) 실행했으며 모두 Claude Haiku 5.5와 같은 사고(thinking) 설정을 사용했습니다. 모든 에이전트가 같은 프롬프트를 받았고 매번 새 프로젝트 사본에서 실행했으며, GG Coder를 포함해 기본 상태로 실행했습니다. 즉 자체 내장 프롬프트와 도구만 사용하고 스킬, 플러그인, MCP 서버, 사용자 지정 지침은 없었습니다. 작업은 작은 테스트 프로젝트와 Vite 코드베이스(v8.3.5)에 대한 질문 하나로 구성되어, 어떤 에이전트도 자기 코드를 다루지 않습니다. 숨겨진 테스트를 통과하거나 답이 맞은 경우에만 성공으로 집계했습니다.</sub>

## 함께 제공되는 기능

- **완료는 곧 검증 완료.** Ken Autopilot은 실제로 검증될 때까지 작업을 계속합니다.
- **초보자도 제대로 출시.** 코딩은 일의 일부일 뿐입니다. 보안, 컴플라이언스, 데이터 안전, 접근성, 테스트 등을 클릭 한 번으로 점검할 수 있으니, 무엇을 요청해야 할지 몰라도 됩니다.
- **내 구독 그대로.** Claude, ChatGPT, Kimi Code, MiniMax, MiMo 플랜, 모든 API 키 또는 로컬 모델.
- **Play:** 모든 프로젝트를 하나의 채널에서. 캡틴이 각 작업을 알맞은 프로젝트의 coder에게 맡기고, CI와 풀 리퀘스트를 지켜보며, 위험한 작업 전에는 항상 승인을 기다립니다.
  <br><img src="docs/art/readme-play.webp" alt="Play 채널: 캡틴이 수정을 coder에게 맡기고, push 전에 묻고, 결과를 보고합니다" width="100%">
- **GG Goals:** 목표 전체를 맡기면 워커 팀이 끝까지 해냅니다.
- **Chat:** 맥락을 기억하는 대화.
- **GG Motion:** 아이디어를 영상으로 만들어 줍니다.
- **iPhone용 GG Coder:** 에이전트를 주머니 속에. 어디서든 답하고, 승인하고, 멈출 수 있습니다. [TestFlight 베타 참여](https://testflight.apple.com/join/gHGMuU1K).

## 시작하기

1. GG Coder 설치:

   **macOS (Apple Silicon):** [최신 릴리스를 다운로드](https://github.com/KenKaiii/gg-framework/releases/latest)하고 `.dmg`를 엽니다.

   **Windows:** [최신 릴리스를 다운로드](https://github.com/KenKaiii/gg-framework/releases/latest)하고 `.exe` 설치 프로그램을 실행합니다.

   **Linux (x86_64):** [최신 릴리스를 다운로드](https://github.com/KenKaiii/gg-framework/releases/latest)하고 `.deb`(`sudo apt install ./GG*.deb`) 또는 `.rpm`(`sudo dnf install ./GG*.rpm`)을 설치합니다.

   **개발:** Node.js, pnpm, [Tauri 사전 요구 사항](https://v2.tauri.app/start/prerequisites/)을 설치한 뒤:

   ```bash
   git clone https://github.com/KenKaiii/gg-framework.git
   cd gg-framework
   pnpm install
   pnpm build
   pnpm --filter gg-app tauri dev
   ```

2. 앱을 열고 AI 제공자를 연결한 다음 Play, Code, Chat, Goals, Motion 중 하나를 선택합니다.

## 프레임워크로 개발하기

데스크톱 앱 없이 엔진만 필요하신가요? 같은 패키지를 내 앱에서 사용하세요. 필요한 것만 설치하면 됩니다.

- [**@kenkaiiii/gg-ai**](packages/gg-ai/README.md): AI 제공자에 연결하고 응답을 스트리밍합니다.
- [**@kenkaiiii/gg-agent**](packages/gg-agent/README.md): 내 도구를 사용해 작업을 해결하는 에이전트를 만듭니다.
- [**@kenkaiiii/gg-core**](packages/gg-core/README.md): 모델 선택, 인증, 로컬 모델 검색.
- [**@kenkaiiii/ggcoder**](packages/ggcoder/README.md): 앱과 CLI를 구동하는 코딩 에이전트, 세션, 도구.

나만의 에이전트는 여기서 시작하세요:

```bash
npm install @kenkaiiii/gg-ai @kenkaiiii/gg-agent
```

설정과 사용법은 위 패키지 링크에 있습니다. AGPL-3.0 라이선스: 이를 기반으로 자유롭게 개발할 수 있으며, 변경 사항을 배포하거나 네트워크 서비스로 운영한다면 같은 라이선스로 해당 소스 코드를 공개해야 합니다.

## 기여하기

버그 신고, 아이디어, 풀 리퀘스트 모두 환영합니다. 시작하기 전에 [CONTRIBUTING.md](CONTRIBUTING.md)와 [행동 강령](CODE_OF_CONDUCT.md)을 읽어 주세요.

## 함께 배워요

제 [Skool 커뮤니티](https://www.skool.com/kenkai)에서 함께 만들어요. 도움을 받고, 만든 것을 공유하고, AI를 더 잘 활용하는 방법을 배울 수 있습니다.

## Star 기록

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="GG Coder Star 기록 차트" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">GG Coder가 유용했다면 ⭐ Star를 눌러 더 많은 사람이 찾을 수 있게 해 주세요.</p>
