<p align="center">
  <img src="gg-app/icon-source.png" alt="GG Coder app icon" width="128">
</p>

<p align="center">
  <img src="docs/art/home.png" alt="GG Coder desktop home screen">
</p>

<p align="center">
  <strong>Weil mich die anderen Agents tierisch nerven.</strong>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a> | <a href="README.es.md">Español</a> | <a href="README.pt-BR.md">Português</a> | <strong>Deutsch</strong> | <a href="README.fr.md">Français</a>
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

<sub>Dies ist eine Übersetzung und kann hinter der englischen Version zurückliegen. Im Zweifel gilt die [englische README](README.md).</sub>

GG Coder ist ein Coding-Agent für den Desktop, der mehr aus dem KI-Abo herausholt, das du ohnehin bezahlst.

> ⭐ **Wenn dir GG Coder Zeit oder Geld spart, gib ihm einen Stern.** So finden andere Entwickler das Projekt am ehesten.

## Warum GG Coder

Die Coding-Agents der großen KI-Anbieter sind aufgebläht: riesige eingebaute Anweisungen bei jeder Anfrage und kaum etwas, das du anpassen kannst, außer Add-ons wie Skills. Diesen Ballast bezahlst du mit Verbrauch, und bei jedem Schritt wartest du darauf.

GG Coder nutzt dieselben starken Modelle ohne den Ballast. Die Arbeit ist schneller erledigt und verbraucht weniger: mehr aus deinem Abo oder eine kleinere API-Rechnung.

> [!NOTE]
> **Schneller heißt nicht mehr Tokens pro Sekunde.** Alle Agents unten liefen auf demselben Modell, das Modell selbst war also für alle gleich schnell. Den Unterschied macht der Agent: wie viel er das Modell lesen und schreiben lässt und wie viele Schritte er bis zum Ziel braucht. Weniger von beidem heißt: schneller fertig und weniger Verbrauch.

<img src="docs/art/readme-usage.webp" alt="Wohin dein Verbrauch geht: ein aufgeblähter Agent schickt bei jeder Anfrage riesige Anweisungen mit, GG Coder nur einen Bruchteil und braucht weniger Anfragen" width="100%">

Im Rennen von 20 Agents auf demselben Modell war GG Coder als Erster fertig und hat am wenigsten verbraucht. Claude Code brauchte für dieselbe Arbeit 39 % länger und verbrauchte 169 % mehr.

<img src="docs/art/readme-race.webp" alt="Gleiche Aufgabe, gleiches Modell: GG Coder ist in 102 s für $0.014 fertig, Claude Code braucht 142 s und $0.037" width="100%">

| Agent              | Zeit bis fertig | Verbrauch        |
| ------------------ | --------------- | ---------------- |
| **GG Coder**       | **102 s**       | **$0.014**       |
| Codewhale          | 112 s (+10 %)   | $0.022 (+58 %)   |
| Goose              | 132 s (+29 %)   | $0.020 (+46 %)   |
| GitHub Copilot CLI | 136 s (+33 %)   | $0.025 (+83 %)   |
| Kimi Code          | 138 s (+36 %)   | $0.024 (+74 %)   |
| Claude Code        | 142 s (+39 %)   | $0.037 (+169 %)  |
| ForgeCode          | 155 s (+52 %)   | $0.042 (+204 %)  |
| Dirac              | 160 s (+57 %)   | $0.029 (+114 %)  |
| Crush              | 165 s (+62 %)   | $0.037 (+173 %)  |
| Factory Droid      | 167 s (+64 %)   | $0.025 (+83 %)   |
| Mistral Vibe       | 169 s (+66 %)   | $0.036 (+164 %)  |
| DeepSeek-Reasonix  | 170 s (+67 %)   | $0.027 (+99 %)   |
| Oh My Pi           | 170 s (+67 %)   | $0.031 (+123 %)  |
| Xum                | 172 s (+69 %)   | $0.041 (+203 %)  |
| Docker Agent       | 173 s (+70 %)   | $0.021 (+51 %)   |
| Qwen Code          | 177 s (+74 %)   | $0.049 (+257 %)  |
| Prime Agent        | 190 s (+86 %)   | $0.029 (+111 %)  |
| Hermes Agent       | 190 s (+87 %)   | $0.027 (+100 %)  |
| Deep Agents        | 201 s (+97 %)   | $0.041 (+198 %)  |
| jcode              | 380 s (+274 %)  | $0.178 (+1196 %) |

<sub>Tabelle: ein vollständiges Rennen am 4. November 2026. 20 Agents, jeweils in der aktuellen stabilen Version (GG Coder v0.102.0), 7 Aufgaben, je 5 Durchläufe (700 Durchläufe), alle mit Claude Haiku 5.5 und derselben Thinking-Einstellung. Jeder Agent bekam dieselben Prompts und bei jedem Durchlauf eine frische Kopie des Projekts und lief ohne Extras, GG Coder eingeschlossen: nur mit dem eigenen eingebauten Prompt und den eigenen Tools, ohne Skills, Plugins, MCP-Server oder eigene Anweisungen. Die Aufgaben nutzen kleine Testprojekte plus eine Frage zur Codebasis von Vite (v8.3.5), sodass kein Agent an seinem eigenen Code arbeitet. Ein Durchlauf zählt nur, wenn versteckte Tests bestehen oder die Antwort richtig ist.</sub>

## Außerdem dabei

- **Fertig heißt geprüft.** Ken Autopilot arbeitet weiter, bis alles wirklich verifiziert ist.
- **Sauber veröffentlichen, auch als Einsteiger.** Programmieren ist nur ein Teil. Prüfungen per Klick für Sicherheit, Compliance, Datensicherheit, Barrierefreiheit, Tests und mehr, damit du nicht wissen musst, wonach du fragen sollst.
- **Deine Abos.** Claude-, ChatGPT-, Kimi-Code-, MiniMax- und MiMo-Pläne, jeder API-Schlüssel oder lokale Modelle.
- **Play:** ein Channel für all deine Projekte. Sein Captain gibt jeden Job an einen Coder im richtigen Projekt, behält CI und Pull Requests im Blick und wartet vor allem Riskanten auf deine Freigabe.
  <br><img src="docs/art/readme-play.webp" alt="Ein Play-Channel: der Captain gibt den Fix an einen Coder, fragt vor dem Push und meldet sich zurück" width="100%">
- **GG Goals:** Übergib ein ganzes Ziel, ein Team von Workern zieht es durch.
- **Chat:** Unterhaltungen, die sich an den Kontext erinnern.
- **GG Motion:** macht aus deinen Ideen Videos.
- **GG Coder fürs iPhone:** deine Agenten in der Hosentasche. Antworte, gib frei und stoppe sie von überall. [Zur Beta auf TestFlight](https://testflight.apple.com/join/gHGMuU1K).

## Loslegen

1. GG Coder installieren:

   **macOS (Apple Silicon):** [Neueste Version herunterladen](https://github.com/KenKaiii/gg-framework/releases/latest) und die `.dmg` öffnen.

   **Windows:** [Neueste Version herunterladen](https://github.com/KenKaiii/gg-framework/releases/latest) und den `.exe`-Installer ausführen.

   **Linux (x86_64):** [Neueste Version herunterladen](https://github.com/KenKaiii/gg-framework/releases/latest) und die `.deb` (`sudo apt install ./GG*.deb`) oder `.rpm` (`sudo dnf install ./GG*.rpm`) installieren.

   **Entwicklung:** Mit installiertem Node.js, pnpm und den [Tauri-Voraussetzungen](https://v2.tauri.app/start/prerequisites/):

   ```bash
   git clone https://github.com/KenKaiii/gg-framework.git
   cd gg-framework
   pnpm install
   pnpm build
   pnpm --filter gg-app tauri dev
   ```

2. App öffnen, KI-Anbieter verbinden und Play, Code, Chat, Goals oder Motion wählen.

## Mit dem Framework bauen

Du willst die Engine ohne die Desktop-App? Nutze dieselben Pakete in deinen eigenen Apps. Installiere nur, was du brauchst.

- [**@kenkaiiii/gg-ai**](packages/gg-ai/README.md): Mit KI-Anbietern verbinden und Antworten streamen.
- [**@kenkaiiii/gg-agent**](packages/gg-agent/README.md): Agents bauen, die deine Tools nutzen und Aufgaben abarbeiten.
- [**@kenkaiiii/gg-core**](packages/gg-core/README.md): Modellauswahl, Authentifizierung und Erkennung lokaler Modelle.
- [**@kenkaiiii/ggcoder**](packages/ggcoder/README.md): Der Coding-Agent, die Sessions und die Tools hinter App und CLI.

Für deinen eigenen Agent fängst du hier an:

```bash
npm install @kenkaiiii/gg-ai @kenkaiiii/gg-agent
```

Die Paket-Links oben erklären Einrichtung und Nutzung. Lizenziert unter AGPL-3.0: Du kannst darauf aufbauen. Wenn du deine Änderungen verbreitest oder als Netzwerkdienst betreibst, gibst du ihren Quellcode unter derselben Lizenz weiter.

## Mitmachen

Bug-Reports, Ideen und Pull Requests sind willkommen. Lies vorher [CONTRIBUTING.md](CONTRIBUTING.md) und den [Verhaltenskodex](CODE_OF_CONDUCT.md).

## Lern mit mir

Bau mit mir in meiner [Skool-Community](https://www.skool.com/kenkai). Hol dir Hilfe, zeig, woran du arbeitest, und lerne, mehr aus KI herauszuholen.

## Sterne-Verlauf

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="Sterne-Verlauf von GG Coder" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">Wenn GG Coder dir hilft, ⭐ gib dem Repo einen Stern, damit mehr Leute es finden.</p>
