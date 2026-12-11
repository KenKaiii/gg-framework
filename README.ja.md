<p align="center">
  <img src="gg-app/icon-source.png" alt="GG Coder app icon" width="128">
</p>

<p align="center">
  <img src="docs/art/home.png" alt="GG Coder desktop home screen">
</p>

<p align="center">
  <strong>他のエージェントにイライラしたから。</strong>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <strong>日本語</strong> | <a href="README.ko.md">한국어</a> | <a href="README.es.md">Español</a> | <a href="README.pt-BR.md">Português</a> | <a href="README.de.md">Deutsch</a> | <a href="README.fr.md">Français</a>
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

<sub>このページは翻訳版のため、英語版より更新が遅れる場合があります。内容に違いがある場合は [English README](README.md) が優先されます。</sub>

GG Coder は、すでに払っている AI サブスクリプションからより多くを引き出すデスクトップ向けコーディングエージェントです。

> ⭐ **GG Coder で時間やお金を節約できたら、ぜひスターをお願いします。** 他の開発者が GG Coder を見つける一番のきっかけになります。

## GG Coder を選ぶ理由

大手 AI プロバイダーのコーディングエージェントは肥大化しています。リクエストのたびに巨大な組み込み指示を送り、スキルのような追加機能以外はほとんどカスタマイズできません。その無駄の分だけ使用量を払い、毎ステップ待たされます。

GG Coder は同じ強力なモデルを、無駄なしで動かします。作業は早く終わり、使用量も少なく済みます。サブスクリプションをもっと活かせて、API の費用も下がります。

> [!NOTE]
> **速さとは、1 秒あたりのトークン数のことではありません。** 下のエージェントはすべて同じモデルを使ったので、モデル自体の速さはどれも同じです。違いを生むのはエージェントです。モデルにどれだけ読ませ、書かせるか、そして完了までに何ステップかかるか。その両方が少ないほど、早く終わり、使用量も減ります。

<img src="docs/art/readme-usage.webp" alt="使用量の行き先：肥大化したエージェントは毎回巨大な指示を送り直し、GG Coder はごく一部だけを送って少ないリクエストで終わる" width="100%">

同じモデルで 20 のエージェントを競わせたところ、GG Coder が最も早く終わり、使用量も最少でした。同じ作業で Claude Code は 39% 長くかかり、169% 多く使いました。

<img src="docs/art/readme-race.webp" alt="同じタスク、同じモデル：GG Coder は 102 秒・$0.014、Claude Code は 142 秒・$0.037" width="100%">

| エージェント       | 完了までの時間 | 使用量          |
| ------------------ | -------------- | --------------- |
| **GG Coder**       | **102 s**      | **$0.014**      |
| Codewhale          | 112 s (+10%)   | $0.022 (+58%)   |
| Goose              | 132 s (+29%)   | $0.020 (+46%)   |
| GitHub Copilot CLI | 136 s (+33%)   | $0.025 (+83%)   |
| Kimi Code          | 138 s (+36%)   | $0.024 (+74%)   |
| Claude Code        | 142 s (+39%)   | $0.037 (+169%)  |
| ForgeCode          | 155 s (+52%)   | $0.042 (+204%)  |
| Dirac              | 160 s (+57%)   | $0.029 (+114%)  |
| Crush              | 165 s (+62%)   | $0.037 (+173%)  |
| Factory Droid      | 167 s (+64%)   | $0.025 (+83%)   |
| Mistral Vibe       | 169 s (+66%)   | $0.036 (+164%)  |
| DeepSeek-Reasonix  | 170 s (+67%)   | $0.027 (+99%)   |
| Oh My Pi           | 170 s (+67%)   | $0.031 (+123%)  |
| Xum                | 172 s (+69%)   | $0.041 (+203%)  |
| Docker Agent       | 173 s (+70%)   | $0.021 (+51%)   |
| Qwen Code          | 177 s (+74%)   | $0.049 (+257%)  |
| Prime Agent        | 190 s (+86%)   | $0.029 (+111%)  |
| Hermes Agent       | 190 s (+87%)   | $0.027 (+100%)  |
| Deep Agents        | 201 s (+97%)   | $0.041 (+198%)  |
| jcode              | 380 s (+274%)  | $0.178 (+1196%) |

<sub>表：2026 年 11 月 4 日に行った 1 回の完全なレース。20 のエージェント（いずれも現行の安定版、GG Coder は v0.102.0）、7 タスク、各 5 回（計 700 回）、すべて Claude Haiku 5.5 で同じ思考設定。各エージェントには同じプロンプトを与え、毎回プロジェクトの新しいコピーを使い、GG Coder も含めて素の状態で実行しました。つまり組み込みのプロンプトとツールのみで、スキル、プラグイン、MCP サーバー、カスタム指示はなしです。タスクは小さなテストプロジェクトと、Vite のコードベース（v8.3.5）に関する質問 1 つなので、自分自身のコードを扱うエージェントはありません。隠しテストに合格するか、回答が正しい場合のみ成功とカウントしています。</sub>

## その他の機能

- **「完了」は検証済みという意味。** Ken Autopilot は、本当に検証が通るまで作業を続けます。
- **初心者でも、きちんとリリース。** コーディングは仕事の一部にすぎません。セキュリティ、コンプライアンス、データ保護、アクセシビリティ、テストなどをワンクリックでチェックできるので、何を頼めばいいか知らなくても大丈夫です。
- **お手持ちのサブスクリプションで。** Claude、ChatGPT、Kimi Code、MiniMax、MiMo のプラン、各種 API キー、ローカルモデルに対応。
- **Play：** すべてのプロジェクトをひとつのチャンネルに。キャプテンが各ジョブを適切なプロジェクトの coder に渡し、CI とプルリクエストを見守り、危険な操作の前には必ずあなたの承認を待ちます。
  <br><img src="docs/art/readme-play.webp" alt="Play のチャンネル：キャプテンが修正を coder に任せ、push の前に確認し、結果を報告する" width="100%">
- **GG Goals：** 目標をまるごと任せれば、ワーカーのチームが最後までやり遂げます。
- **Chat：** 文脈を覚えている会話。
- **GG Motion：** アイデアを動画にします。
- **iPhone 版 GG Coder：** エージェントをポケットに。どこからでも回答、承認、停止できます。[TestFlight でベータに参加](https://testflight.apple.com/join/gHGMuU1K)。

## はじめに

1. GG Coder をインストールします：

   **macOS（Apple Silicon）：** [最新リリースをダウンロード](https://github.com/KenKaiii/gg-framework/releases/latest)して `.dmg` を開きます。

   **Windows：** [最新リリースをダウンロード](https://github.com/KenKaiii/gg-framework/releases/latest)して `.exe` インストーラーを実行します。

   **Linux（x86_64）：** [最新リリースをダウンロード](https://github.com/KenKaiii/gg-framework/releases/latest)して `.deb`（`sudo apt install ./GG*.deb`）または `.rpm`（`sudo dnf install ./GG*.rpm`）をインストールします。

   **開発：** Node.js、pnpm、[Tauri の前提条件](https://v2.tauri.app/start/prerequisites/)をインストールした上で：

   ```bash
   git clone https://github.com/KenKaiii/gg-framework.git
   cd gg-framework
   pnpm install
   pnpm build
   pnpm --filter gg-app tauri dev
   ```

2. アプリを開き、AI プロバイダーを接続して、Play、Code、Chat、Goals、Motion のいずれかを選びます。

## フレームワークで開発する

デスクトップアプリなしでエンジンだけ使いたいですか？同じパッケージを自分のアプリで使えます。必要なものだけインストールしてください。

- [**@kenkaiiii/gg-ai**](packages/gg-ai/README.md): AI プロバイダーに接続し、レスポンスをストリーミングします。
- [**@kenkaiiii/gg-agent**](packages/gg-agent/README.md): あなたのツールを使ってタスクをこなすエージェントを構築します。
- [**@kenkaiiii/gg-core**](packages/gg-core/README.md): モデル選択、認証、ローカルモデルの検出。
- [**@kenkaiiii/ggcoder**](packages/ggcoder/README.md): アプリと CLI を支えるコーディングエージェント、セッション、ツール。

自分のエージェントを作るなら、ここから：

```bash
npm install @kenkaiiii/gg-ai @kenkaiiii/gg-agent
```

セットアップと使い方は上記の各パッケージのリンクにあります。ライセンスは AGPL-3.0 です。自由にこれをベースに開発できますが、変更を配布したりネットワークサービスとして運用したりする場合は、同じライセンスでそのソースコードを公開してください。

## コントリビュート

バグ報告、アイデア、プルリクエストを歓迎します。始める前に [CONTRIBUTING.md](CONTRIBUTING.md) と[行動規範](CODE_OF_CONDUCT.md)をお読みください。

## 一緒に学ぼう

[Skool コミュニティ](https://www.skool.com/kenkai)で一緒に作りましょう。サポートを受けたり、作ったものを共有したり、AI をもっと活用する方法を学べます。

## スター履歴

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="GG Coder スター履歴グラフ" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">GG Coder が役に立ったら、⭐ スターを付けて、もっと多くの人に届けてください。</p>
