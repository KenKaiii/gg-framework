<h1 align="center">
  <img src="gg-app/installer/logo.png" alt="" width="96"><br>
  GG Coder
</h1>

<p align="center">
  <strong>Terminez vos tâches de programmation plus vite, avec moins de tokens.</strong><br>
  GG Coder est un framework d’IA optimisé, avec une application de bureau et une interface en ligne de commande.
</p>

<p align="center">
  <a href="https://github.com/KenKaiii/gg-framework/releases/latest"><img src="https://img.shields.io/github/v/release/KenKaiii/gg-framework?style=flat&amp;label=Download&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="GG Coder desktop release"></a>
  <a href="https://github.com/KenKaiii/gg-framework"><img src="https://img.shields.io/github/stars/KenKaiii/gg-framework?style=flat&amp;label=Stars&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="Star GG Coder on GitHub"></a>
  <a href="https://github.com/KenKaiii/gg-framework/releases"><img src="https://img.shields.io/github/downloads/KenKaiii/gg-framework/total?style=flat&amp;label=App%20downloads&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="Desktop app downloads"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="README.pt-BR.md">Português</a> · <a href="README.de.md">Deutsch</a> · <strong>Français</strong>
</p>

<p align="center">
  <img src="docs/art/code.png" alt="Nouvelle session du projet gg-coder dans le mode Code de GG Coder" width="100%">
</p>

<sub>Ceci est une traduction qui peut être en retard sur la version anglaise. En cas de différence, le [README en anglais](README.md) fait foi.</sub>

Si vous codez plusieurs heures par jour, chaque requête supplémentaire vous coûte du temps et des tokens. Avec moins de tokens par tâche, vous faites davantage avant d’atteindre la limite de votre abonnement ou vous payez moins pour l’API. En réduisant l’attente de seulement 25 minutes par jour, vous récupérez **plus de deux heures sur cinq jours de travail**.

## Pourquoi GG Coder

**Parce que les autres agents me tapent sur les nerfs.**

Changer l’interface d’un agent ne change pas les prompts qu’il envoie. GG Coder possède sa propre [boucle d’agent](packages/gg-agent/README.md) et son propre [moteur de programmation](packages/gg-engine/README.md). Vous pouvez les intégrer à vos projets sans l’application de bureau.

### Changez de modèle, gardez vos habitudes

Quand un meilleur modèle arrive, vous ne devriez pas avoir à changer d’application ni à tout reconfigurer. Dans un même projet GG Coder, vous pouvez planifier une fonctionnalité avec Claude, relire les modifications avec GPT ou utiliser un modèle local.

Ajoutez vos commandes de test aux instructions du projet, transformez votre liste de vérifications avant publication en skill et connectez votre outil de suivi des tickets via MCP. Vous gardez cette configuration même si vous changez de fournisseur.

### Comment GG Coder vous fait économiser des tokens et du temps

Pour corriger une ligne, le modèle doit savoir lire et modifier un fichier. Il n’a pas besoin du mode d’emploi de tous les outils disponibles. GG Coder charge les outils spécialisés à la demande et conserve le même début de prompt pour que les fournisseurs puissent réutiliser les tokens en cache.

<img src="docs/art/readme-usage.webp" alt="Exemple : en quatre requêtes, des instructions intégrées de 100 tokens par requête totalisent 400 tokens, contre 4 000 si elles en comptent 1 000." width="100%">

Nous mesurons **le temps nécessaire pour obtenir un résultat correct**, pas le nombre de tokens par seconde. Lors de notre test de novembre 2026, 20 agents ont réalisé les sept mêmes tâches avec Claude Haiku 5.5. GG Coder a été le plus rapide et le moins coûteux.

<img src="docs/art/readme-race.webp" alt="Même tâche, même modèle : GG Coder finit en 102 s pour $0.014, Claude Code met 142 s pour $0.037" width="100%">

<details>
<summary>Voir les 20 agents et notre méthode de test</summary>

| Agent              | Temps pour finir | Consommation     |
| ------------------ | ---------------- | ---------------- |
| **GG Coder**       | **102 s**        | **$0.014**       |
| Codewhale          | 112 s (+10 %)    | $0.022 (+58 %)   |
| Goose              | 132 s (+29 %)    | $0.020 (+46 %)   |
| GitHub Copilot CLI | 136 s (+33 %)    | $0.025 (+83 %)   |
| Kimi Code          | 138 s (+36 %)    | $0.024 (+74 %)   |
| Claude Code        | 142 s (+39 %)    | $0.037 (+169 %)  |
| ForgeCode          | 155 s (+52 %)    | $0.042 (+204 %)  |
| Dirac              | 160 s (+57 %)    | $0.029 (+114 %)  |
| Crush              | 165 s (+62 %)    | $0.037 (+173 %)  |
| Factory Droid      | 167 s (+64 %)    | $0.025 (+83 %)   |
| Mistral Vibe       | 169 s (+66 %)    | $0.036 (+164 %)  |
| DeepSeek-Reasonix  | 170 s (+67 %)    | $0.027 (+99 %)   |
| Oh My Pi           | 170 s (+67 %)    | $0.031 (+123 %)  |
| Xum                | 172 s (+69 %)    | $0.041 (+203 %)  |
| Docker Agent       | 173 s (+70 %)    | $0.021 (+51 %)   |
| Qwen Code          | 177 s (+74 %)    | $0.049 (+257 %)  |
| Prime Agent        | 190 s (+86 %)    | $0.029 (+111 %)  |
| Hermes Agent       | 190 s (+87 %)    | $0.027 (+100 %)  |
| Deep Agents        | 201 s (+97 %)    | $0.041 (+198 %)  |
| jcode              | 380 s (+274 %)   | $0.178 (+1196 %) |

<sub>Tableau : une course complète le 4 novembre 2026. 20 agents, chacun dans sa version stable actuelle (GG Coder v0.102.0), 7 tâches, 5 exécutions chacune (700 exécutions), tous sur Claude Haiku 5.5 avec le même réglage de réflexion. Chaque agent a reçu les mêmes prompts et une copie neuve du projet à chaque exécution, et a tourné sans ajout, GG Coder compris : uniquement son prompt et ses outils intégrés, sans skills, plugins, serveurs MCP ni instructions personnalisées. Les tâches utilisent de petits projets de test et une question sur le code de Vite (v8.3.5), donc aucun agent ne travaille sur son propre code. Une exécution ne compte que si les tests cachés passent ou si la réponse est correcte.</sub>

</details>

> ⭐ **Si GG Coder vous fait gagner du temps ou de l'argent, donnez-lui une étoile.** C'est le principal moyen pour d'autres développeurs de le découvrir.

## Également inclus

- **Vos abonnements.** Forfaits Claude, ChatGPT, Kimi Code, MiniMax et MiMo, toute clé API ou modèles locaux.
- **Livrez proprement, même en débutant.** Coder n'est qu'une partie du travail. Des vérifications en un clic pour la sécurité, la conformité, la protection des données, l'accessibilité, les tests et plus, pour que vous n'ayez pas besoin de savoir quoi demander.
- **Play :** un channel pour tous vos projets. Son capitaine confie chaque tâche à un coder dans le bon projet, surveille votre CI et vos pull requests, et attend votre accord avant toute action risquée.
  <br><img src="docs/art/readme-play.webp" alt="Un channel Play : le capitaine confie le correctif à un coder, demande avant le push, puis fait son rapport" width="100%">
- **GG Goals :** confiez un objectif entier, une équipe de workers le mène à bien.
- **Chat :** des conversations qui se souviennent du contexte.
- **GG Motion :** transforme vos idées en vidéos.
- **GG Coder pour iPhone :** vos agents dans votre poche. Répondez, approuvez et arrêtez-les où que vous soyez. [Rejoindre la bêta sur TestFlight](https://testflight.apple.com/join/gHGMuU1K).

## Démarrer

1. Installez GG Coder :

   **macOS (Apple Silicon) :** [téléchargez la dernière version](https://github.com/KenKaiii/gg-framework/releases/latest) et ouvrez le `.dmg`.

   **Windows :** [téléchargez la dernière version](https://github.com/KenKaiii/gg-framework/releases/latest) et lancez l'installeur `.exe`.

   **Linux (x86_64) :** [téléchargez la dernière version](https://github.com/KenKaiii/gg-framework/releases/latest) et installez le `.deb` (`sudo apt install ./GG*.deb`) ou le `.rpm` (`sudo dnf install ./GG*.rpm`).

   **Développement :** avec Node.js, pnpm et les [prérequis Tauri](https://v2.tauri.app/start/prerequisites/) installés :

   ```bash
   git clone https://github.com/KenKaiii/gg-framework.git
   cd gg-framework
   pnpm install
   pnpm build
   pnpm --filter gg-app tauri dev
   ```

2. Ouvrez l'app, connectez votre fournisseur d'IA et choisissez Play, Code, Chat, Goals ou Motion.

## Construire avec le framework

<a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/v/@kenkaiiii/ggcoder?style=flat&amp;label=CLI&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="ggcoder npm version"></a>
<a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/dm/@kenkaiiii/ggcoder?style=flat&amp;label=CLI%20downloads&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="ggcoder npm downloads per month"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-e4f2ff?style=flat&amp;labelColor=1d62b5" alt="AGPL-3.0 License"></a>

Vous voulez le moteur sans l'app de bureau ? Utilisez les mêmes paquets dans vos propres apps. N'installez que ce dont vous avez besoin.

- [**@kenkaiiii/gg-ai**](packages/gg-ai/README.md): Se connecter aux fournisseurs d'IA et recevoir les réponses en streaming.
- [**@kenkaiiii/gg-agent**](packages/gg-agent/README.md): Créer des agents qui utilisent vos outils et accomplissent des tâches.
- [**@kenkaiiii/gg-core**](packages/gg-core/README.md): Choix du modèle, authentification et détection des modèles locaux.
- [**@kenkaiiii/ggcoder**](packages/ggcoder/README.md): L'agent de code, les sessions et les outils derrière l'app et la CLI.

Pour votre propre agent, commencez ici :

```bash
npm install @kenkaiiii/gg-ai @kenkaiiii/gg-agent
```

Les liens des paquets ci-dessus expliquent l'installation et l'utilisation. Sous licence AGPL-3.0 : vous pouvez construire dessus et, si vous distribuez vos modifications ou les exploitez comme service réseau, vous partagez leur code source sous la même licence.

## Contribuer

Les rapports de bugs, les idées et les pull requests sont les bienvenus. Lisez [CONTRIBUTING.md](CONTRIBUTING.md) et le [Code de conduite](CODE_OF_CONDUCT.md) avant de commencer.

## Apprenez avec moi

[YouTube](https://youtube.com/@kenkaidoesai) · [Raid+](https://www.skool.com/kenkai)

Venez construire avec moi dans ma [communauté Skool](https://www.skool.com/kenkai). Obtenez de l'aide, partagez ce que vous créez et apprenez à tirer davantage de l'IA.

## Historique des étoiles

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="Graphique de l'historique des étoiles de GG Coder" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">Si GG Coder vous est utile, ⭐ donnez une étoile au dépôt pour que plus de monde le découvre.</p>
