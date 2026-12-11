<p align="center">
  <img src="gg-app/icon-source.png" alt="GG Coder app icon" width="128">
</p>

<p align="center">
  <img src="docs/art/home.png" alt="GG Coder desktop home screen">
</p>

<p align="center">
  <strong>Parce que les autres agents me tapent sur les nerfs.</strong>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a> | <a href="README.es.md">Español</a> | <a href="README.pt-BR.md">Português</a> | <a href="README.de.md">Deutsch</a> | <strong>Français</strong>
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

<sub>Ceci est une traduction qui peut être en retard sur la version anglaise. En cas de différence, le [README en anglais](README.md) fait foi.</sub>

GG Coder est un agent de code pour ordinateur qui tire davantage de l'abonnement IA que vous payez déjà.

> ⭐ **Si GG Coder vous fait gagner du temps ou de l'argent, donnez-lui une étoile.** C'est le principal moyen pour d'autres développeurs de le découvrir.

## Pourquoi GG Coder

Les agents de code des grands fournisseurs d'IA sont surchargés : d'énormes instructions intégrées à chaque requête, et presque rien à personnaliser, à part des ajouts comme les skills. Cette surcharge, vous la payez en consommation et vous l'attendez à chaque étape.

GG Coder utilise les mêmes modèles puissants, sans la surcharge. Le travail est fini plus vite et consomme moins : plus de valeur pour votre abonnement, ou une facture API plus légère.

> [!NOTE]
> **Plus rapide ne veut pas dire plus de tokens par seconde.** Tous les agents ci-dessous utilisaient le même modèle, donc le modèle était aussi rapide pour chacun. Ce qui change, c'est l'agent : combien il fait lire et écrire au modèle, et combien d'étapes il lui faut pour finir. Moins des deux, c'est un travail fini plus tôt et moins de consommation.

<img src="docs/art/readme-usage.webp" alt="Où part votre consommation : un agent surchargé renvoie d'énormes instructions à chaque requête, GG Coder une fraction et finit en moins de requêtes" width="100%">

Dans une course de 20 agents sur le même modèle, GG Coder a fini premier en consommant le moins. Claude Code a mis 39 % de temps en plus et consommé 169 % de plus pour le même travail.

<img src="docs/art/readme-race.webp" alt="Même tâche, même modèle : GG Coder finit en 102 s pour $0.014, Claude Code met 142 s pour $0.037" width="100%">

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

## Également inclus

- **Terminé veut dire vérifié.** Ken Autopilot poursuit le travail jusqu'à ce qu'il soit réellement vérifié.
- **Livrez proprement, même en débutant.** Coder n'est qu'une partie du travail. Des vérifications en un clic pour la sécurité, la conformité, la protection des données, l'accessibilité, les tests et plus, pour que vous n'ayez pas besoin de savoir quoi demander.
- **Vos abonnements.** Forfaits Claude, ChatGPT, Kimi Code, MiniMax et MiMo, toute clé API ou modèles locaux.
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

Venez construire avec moi dans ma [communauté Skool](https://www.skool.com/kenkai). Obtenez de l'aide, partagez ce que vous créez et apprenez à tirer davantage de l'IA.

## Historique des étoiles

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="Graphique de l'historique des étoiles de GG Coder" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">Si GG Coder vous est utile, ⭐ donnez une étoile au dépôt pour que plus de monde le découvre.</p>
