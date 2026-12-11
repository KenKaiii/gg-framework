<p align="center">
  <img src="gg-app/icon-source.png" alt="GG Coder app icon" width="128">
</p>

<p align="center">
  <img src="docs/art/home.png" alt="GG Coder desktop home screen">
</p>

<p align="center">
  <strong>Porque os outros agentes me tiram do sério.</strong>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a> | <a href="README.es.md">Español</a> | <strong>Português</strong> | <a href="README.de.md">Deutsch</a> | <a href="README.fr.md">Français</a>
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

<sub>Esta é uma tradução e pode estar desatualizada em relação à versão em inglês. Em caso de diferença, vale o [README em inglês](README.md).</sub>

GG Coder é um agente de programação para desktop que tira mais proveito da assinatura de IA que você já paga.

> ⭐ **Se o GG Coder economiza seu tempo ou dinheiro, deixe uma estrela.** É a principal forma de outros desenvolvedores o encontrarem.

## Por que o GG Coder

Os agentes de programação dos grandes provedores de IA são inchados: instruções internas enormes em cada requisição e quase nada que você possa mudar, além de extras como skills. Você paga por esse peso em uso e espera por ele a cada passo.

O GG Coder usa os mesmos modelos poderosos, sem o peso. O trabalho termina antes e gasta menos: você aproveita mais a sua assinatura ou paga menos de API.

> [!NOTE]
> **Mais rápido não significa mais tokens por segundo.** Todos os agentes abaixo usaram o mesmo modelo, então o modelo foi igualmente rápido para todos. O que muda é o agente: quanto ele faz o modelo ler e escrever, e quantos passos leva para terminar. Menos das duas coisas significa terminar antes e gastar menos.

<img src="docs/art/readme-usage.webp" alt="Para onde vai seu uso: um agente inchado reenvia instruções enormes a cada requisição, o GG Coder só uma fração e termina com menos requisições" width="100%">

Numa corrida de 20 agentes no mesmo modelo, o GG Coder terminou primeiro e gastou menos. O Claude Code levou 39% mais tempo e gastou 169% a mais para o mesmo trabalho.

<img src="docs/art/readme-race.webp" alt="Mesma tarefa, mesmo modelo: o GG Coder termina em 102 s por $0.014, o Claude Code leva 142 s e $0.037" width="100%">

| Agente             | Tempo até terminar | Uso             |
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

<sub>Tabela: uma corrida completa em 4 de novembro de 2026. 20 agentes, cada um na versão estável atual (GG Coder v0.102.0), 7 tarefas, 5 execuções cada (700 execuções), todos no Claude Haiku 5.5 com a mesma configuração de raciocínio. Todos os agentes receberam os mesmos prompts e uma cópia nova do projeto a cada execução, e rodaram sem extras, GG Coder incluído: só com o próprio prompt e as ferramentas embutidas, sem skills, plugins, servidores MCP ou instruções personalizadas. As tarefas usam pequenos projetos de teste e uma pergunta sobre o código do Vite (v8.3.5), então nenhum agente trabalha no próprio código. Uma execução só conta se os testes ocultos passarem ou a resposta estiver correta.</sub>

## Também incluso

- **Pronto significa verificado.** O Ken Autopilot continua o trabalho até tudo estar realmente verificado.
- **Lance do jeito certo, mesmo sendo iniciante.** Programar é só uma parte. Verificações com um clique de segurança, conformidade, proteção de dados, acessibilidade, testes e mais, para você não precisar saber o que pedir.
- **Suas assinaturas.** Planos Claude, ChatGPT, Kimi Code, MiniMax e MiMo, qualquer chave de API ou modelos locais.
- **Play:** um canal para todos os seus projetos. O capitão passa cada tarefa para um coder no projeto certo, acompanha seu CI e seus pull requests e espera sua aprovação antes de qualquer passo arriscado.
  <br><img src="docs/art/readme-play.webp" alt="Um canal do Play: o capitão passa a correção para um coder, pergunta antes do push e depois relata" width="100%">
- **GG Goals:** entregue um objetivo inteiro e uma equipe de workers leva até o fim.
- **Chat:** conversas que lembram o contexto.
- **GG Motion:** transforma suas ideias em vídeos.
- **GG Coder para iPhone:** seus agentes no bolso. Responda, aprove e pare tudo de qualquer lugar. [Entre no beta pelo TestFlight](https://testflight.apple.com/join/gHGMuU1K).

## Primeiros passos

1. Instale o GG Coder:

   **macOS (Apple Silicon):** [baixe a versão mais recente](https://github.com/KenKaiii/gg-framework/releases/latest) e abra o `.dmg`.

   **Windows:** [baixe a versão mais recente](https://github.com/KenKaiii/gg-framework/releases/latest) e execute o instalador `.exe`.

   **Linux (x86_64):** [baixe a versão mais recente](https://github.com/KenKaiii/gg-framework/releases/latest) e instale o `.deb` (`sudo apt install ./GG*.deb`) ou o `.rpm` (`sudo dnf install ./GG*.rpm`).

   **Desenvolvimento:** com Node.js, pnpm e os [pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/) instalados:

   ```bash
   git clone https://github.com/KenKaiii/gg-framework.git
   cd gg-framework
   pnpm install
   pnpm build
   pnpm --filter gg-app tauri dev
   ```

2. Abra o app, conecte seu provedor de IA e escolha Play, Code, Chat, Goals ou Motion.

## Construa com o framework

Quer o motor sem o app desktop? Use os mesmos pacotes nos seus próprios apps. Instale só o que precisar.

- [**@kenkaiiii/gg-ai**](packages/gg-ai/README.md): Conecte-se a provedores de IA e receba respostas em streaming.
- [**@kenkaiiii/gg-agent**](packages/gg-agent/README.md): Crie agentes que usam suas ferramentas e resolvem tarefas.
- [**@kenkaiiii/gg-core**](packages/gg-core/README.md): Seleção de modelos, autenticação e descoberta de modelos locais.
- [**@kenkaiiii/ggcoder**](packages/ggcoder/README.md): O agente de programação, as sessões e as ferramentas por trás do app e da CLI.

Para o seu próprio agente, comece aqui:

```bash
npm install @kenkaiiii/gg-ai @kenkaiiii/gg-agent
```

Os links dos pacotes acima explicam configuração e uso. Licenciado sob AGPL-3.0: você pode construir em cima dele e, se distribuir suas alterações ou rodá-las como serviço de rede, deve compartilhar o código-fonte delas sob a mesma licença.

## Contribuindo

Relatos de bugs, ideias e pull requests são bem-vindos. Leia o [CONTRIBUTING.md](CONTRIBUTING.md) e o [Código de Conduta](CODE_OF_CONDUCT.md) antes de começar.

## Aprenda comigo

Venha construir comigo na minha [comunidade no Skool](https://www.skool.com/kenkai). Tire dúvidas, mostre o que está criando e aprenda a aproveitar mais a IA.

## Histórico de estrelas

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="Gráfico do histórico de estrelas do GG Coder" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">Se o GG Coder for útil para você, ⭐ deixe uma estrela no repositório para que mais pessoas o encontrem.</p>
