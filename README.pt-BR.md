<h1 align="center">
  <img src="gg-app/installer/logo.png" alt="" width="96"><br>
  GG Coder
</h1>

<p align="center">
  <strong>Conclua tarefas de programação mais rápido e com menos tokens.</strong><br>
  O GG Coder é um framework de IA otimizado com aplicativo para desktop e CLI.
</p>

<p align="center">
  <a href="https://github.com/KenKaiii/gg-framework/releases/latest"><img src="https://img.shields.io/github/v/release/KenKaiii/gg-framework?style=flat&amp;label=Download&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="GG Coder desktop release"></a>
  <a href="https://github.com/KenKaiii/gg-framework"><img src="https://img.shields.io/github/stars/KenKaiii/gg-framework?style=flat&amp;label=Stars&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="Star GG Coder on GitHub"></a>
  <a href="https://github.com/KenKaiii/gg-framework/releases"><img src="https://img.shields.io/github/downloads/KenKaiii/gg-framework/total?style=flat&amp;label=App%20downloads&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="Desktop app downloads"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <strong>Português</strong> · <a href="README.de.md">Deutsch</a> · <a href="README.fr.md">Français</a>
</p>

<p align="center">
  <img src="docs/art/code.png" alt="GG Coder no modo Código com uma nova sessão no projeto gg-coder" width="100%">
</p>

<sub>Esta é uma tradução e pode estar desatualizada em relação à versão em inglês. Em caso de diferença, vale o [README em inglês](README.md).</sub>

Se você programa por horas todos os dias, cada solicitação extra custa tempo e tokens. Usar menos tokens por tarefa permite fazer mais antes de atingir o limite da assinatura ou gastar menos com a API. Se você reduzir a espera em apenas 25 minutos por dia, ganha **mais de duas horas em cinco dias de trabalho**.

## Por que o GG Coder

**Porque os outros agentes me tiram do sério.**

Trocar a interface de um agente não muda os prompts que ele envia. O GG Coder tem seu próprio [loop de agente](packages/gg-agent/README.md) e seu próprio [motor de programação](packages/gg-engine/README.md). Você pode usar os dois nos seus projetos sem o aplicativo para desktop.

### Troque de modelo sem mudar seu fluxo de trabalho

Quando surge um modelo melhor, você não deveria precisar trocar de aplicativo nem configurar tudo de novo. No mesmo projeto do GG Coder, você pode planejar uma funcionalidade com o Claude, revisar as alterações com o GPT ou rodar um modelo local.

Inclua os comandos de teste nas instruções do projeto, transforme sua lista de verificação de lançamentos em uma skill e conecte seu sistema de gestão de tarefas via MCP. Essa configuração continua com você mesmo ao trocar de provedor.

### Como o GG Coder economiza tokens e tempo

Para corrigir uma linha, o modelo precisa saber como ler e editar um arquivo. Não precisa das instruções de todas as ferramentas disponíveis. O GG Coder carrega as ferramentas especializadas sob demanda e mantém o início do prompt estável para que o provedor possa reutilizar os tokens em cache.

<img src="docs/art/readme-usage.webp" alt="Exemplo: em quatro solicitações, instruções internas de 100 tokens por solicitação somam 400 tokens, contra 4.000 se cada uma tiver 1.000 tokens." width="100%">

Medimos **o tempo até chegar a um resultado correto**, não os tokens por segundo. No nosso teste de novembro de 2026, 20 agentes executaram as mesmas sete tarefas com o Claude Haiku 5.5. O GG Coder foi o mais rápido e teve o menor custo.

<img src="docs/art/readme-race.webp" alt="Mesma tarefa, mesmo modelo: o GG Coder termina em 102 s por $0.014, o Claude Code leva 142 s e $0.037" width="100%">

<details>
<summary>Veja os 20 agentes e como fizemos os testes</summary>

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

</details>

> ⭐ **Se o GG Coder economiza seu tempo ou dinheiro, deixe uma estrela.** É a principal forma de outros desenvolvedores o encontrarem.

## Também incluso

- **Suas assinaturas.** Planos Claude, ChatGPT, Kimi Code, MiniMax e MiMo, qualquer chave de API ou modelos locais.
- **Lance do jeito certo, mesmo sendo iniciante.** Programar é só uma parte. Verificações com um clique de segurança, conformidade, proteção de dados, acessibilidade, testes e mais, para você não precisar saber o que pedir.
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

<a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/v/@kenkaiiii/ggcoder?style=flat&amp;label=CLI&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="ggcoder npm version"></a>
<a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/dm/@kenkaiiii/ggcoder?style=flat&amp;label=CLI%20downloads&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="ggcoder npm downloads per month"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-e4f2ff?style=flat&amp;labelColor=1d62b5" alt="AGPL-3.0 License"></a>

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

[YouTube](https://youtube.com/@kenkaidoesai) · [Raid+](https://www.skool.com/kenkai)

Venha construir comigo na minha [comunidade no Skool](https://www.skool.com/kenkai). Tire dúvidas, mostre o que está criando e aprenda a aproveitar mais a IA.

## Histórico de estrelas

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="Gráfico do histórico de estrelas do GG Coder" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">Se o GG Coder for útil para você, ⭐ deixe uma estrela no repositório para que mais pessoas o encontrem.</p>
