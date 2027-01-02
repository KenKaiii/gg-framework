<h1 align="center">
  <img src="gg-app/installer/logo.png" alt="" width="96"><br>
  GG Coder
</h1>

<p align="center">
  <strong>少ないトークンで、コーディングをより速く。</strong><br>
  GG Coder は、デスクトップアプリと CLI を備えた、コーディング向けに最適化された AI フレームワークです。
</p>

<p align="center">
  <a href="https://github.com/KenKaiii/gg-framework/releases/latest"><img src="https://img.shields.io/github/v/release/KenKaiii/gg-framework?style=flat&amp;label=Download&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="GG Coder desktop release"></a>
  <a href="https://github.com/KenKaiii/gg-framework"><img src="https://img.shields.io/github/stars/KenKaiii/gg-framework?style=flat&amp;label=Stars&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="Star GG Coder on GitHub"></a>
  <a href="https://github.com/KenKaiii/gg-framework/releases"><img src="https://img.shields.io/github/downloads/KenKaiii/gg-framework/total?style=flat&amp;label=App%20downloads&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="Desktop app downloads"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <strong>日本語</strong> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="README.pt-BR.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.fr.md">Français</a>
</p>

<p align="center">
  <img src="docs/art/code.png" alt="GG Coder のコードモードで gg-coder プロジェクトの新規セッションを開いた画面" width="100%">
</p>

<sub>このページは翻訳版のため、英語版より更新が遅れる場合があります。内容に違いがある場合は [English README](README.md) が優先されます。</sub>

毎日何時間もコードを書くなら、余分なリクエストのたびにかかる時間とトークンは無視できません。タスクごとのトークンを減らせば、同じサブスクリプションの上限内でより多くの作業をこなせます。API を使う場合は料金を抑えられます。待ち時間が 1 日 25 分短くなるだけで、**週 5 日なら 2 時間以上**を取り戻せます。

## GG Coder を選ぶ理由

**他のエージェントにイライラしたから。**

既存のエージェントに新しい UI をかぶせても、モデルに送るプロンプトは変わりません。GG Coder は独自の[エージェントループ](packages/gg-agent/README.md)と[コーディングエンジン](packages/gg-engine/README.md)を備えています。どちらもデスクトップアプリなしで自分のプロジェクトに組み込めます。

### モデルを替えても、作業手順はそのまま

より良いモデルが登場するたびに、アプリを乗り換えたり設定をやり直したりする必要はありません。GG Coder では、同じプロジェクトで Claude に機能の実装計画を立ててもらい、GPT に差分のレビューを頼んだり、ローカルモデルを使ったりできます。

テストコマンドをプロジェクトの指示に書き、リリース前のチェックリストをスキルにして、MCP で課題管理ツールを接続できます。プロバイダーを替えても、その設定を引き続き使えます。

### GG Coder がトークンと時間を節約できる理由

たとえば 1 行だけ直すなら、モデルはファイルの読み方と編集方法を知っていれば十分です。すべてのツールの説明は必要ありません。GG Coder は専門ツールを必要に応じて読み込み、プロンプトの冒頭を固定して、プロバイダーがキャッシュ済みのトークンを再利用できるようにします。

<img src="docs/art/readme-usage.webp" alt="例：リクエストを 4 回送ると、組み込みの指示が毎回 100 トークンなら合計 400、毎回 1,000 トークンなら合計 4,000 になります。" width="100%">

測定したのは 1 秒あたりのトークン数ではなく、**正しい結果が出るまでの時間**です。2026 年 11 月のベンチマークでは、20 のエージェントが Claude Haiku 5.5 で同じ 7 つのタスクに取り組みました。GG Coder は所要時間が最も短く、コストも最低でした。

<img src="docs/art/readme-race.webp" alt="同じタスク、同じモデル：GG Coder は 102 秒・$0.014、Claude Code は 142 秒・$0.037" width="100%">

<details>
<summary>全 20 エージェントの結果と測定方法を見る</summary>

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

</details>

> ⭐ **GG Coder で時間やお金を節約できたら、ぜひスターをお願いします。** 他の開発者が GG Coder を見つける一番のきっかけになります。

## その他の機能

- **お手持ちのサブスクリプションで。** Claude、ChatGPT、Kimi Code、MiniMax、MiMo のプラン、各種 API キー、ローカルモデルに対応。
- **初心者でも、きちんとリリース。** コーディングは仕事の一部にすぎません。セキュリティ、コンプライアンス、データ保護、アクセシビリティ、テストなどをワンクリックでチェックできるので、何を頼めばいいか知らなくても大丈夫です。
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

<a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/v/@kenkaiiii/ggcoder?style=flat&amp;label=CLI&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="ggcoder npm version"></a>
<a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/dm/@kenkaiiii/ggcoder?style=flat&amp;label=CLI%20downloads&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="ggcoder npm downloads per month"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-e4f2ff?style=flat&amp;labelColor=1d62b5" alt="AGPL-3.0 License"></a>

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

[YouTube](https://youtube.com/@kenkaidoesai) · [Raid+](https://www.skool.com/kenkai)

[Skool コミュニティ](https://www.skool.com/kenkai)で一緒に作りましょう。サポートを受けたり、作ったものを共有したり、AI をもっと活用する方法を学べます。

## スター履歴

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="GG Coder スター履歴グラフ" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">GG Coder が役に立ったら、⭐ スターを付けて、もっと多くの人に届けてください。</p>
