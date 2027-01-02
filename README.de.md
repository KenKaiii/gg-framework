<h1 align="center">
  <img src="gg-app/installer/logo.png" alt="" width="96"><br>
  GG Coder
</h1>

<p align="center">
  <strong>Programmieraufgaben schneller und mit weniger Tokens erledigen.</strong><br>
  GG Coder ist ein optimiertes KI-Framework mit Desktop-App und CLI.
</p>

<p align="center">
  <a href="https://github.com/KenKaiii/gg-framework/releases/latest"><img src="https://img.shields.io/github/v/release/KenKaiii/gg-framework?style=flat&amp;label=Download&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="GG Coder desktop release"></a>
  <a href="https://github.com/KenKaiii/gg-framework"><img src="https://img.shields.io/github/stars/KenKaiii/gg-framework?style=flat&amp;label=Stars&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="Star GG Coder on GitHub"></a>
  <a href="https://github.com/KenKaiii/gg-framework/releases"><img src="https://img.shields.io/github/downloads/KenKaiii/gg-framework/total?style=flat&amp;label=App%20downloads&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="Desktop app downloads"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="README.pt-BR.md">Português</a> · <strong>Deutsch</strong> · <a href="README.fr.md">Français</a>
</p>

<p align="center">
  <img src="docs/art/code.png" alt="GG Coder im Code-Modus mit einer neuen Sitzung im Projekt gg-coder" width="100%">
</p>

<sub>Dies ist eine Übersetzung und kann hinter der englischen Version zurückliegen. Im Zweifel gilt die [englische README](README.md).</sub>

Wenn du jeden Tag stundenlang programmierst, kostet dich jede zusätzliche Anfrage Zeit und Tokens. Mit weniger Tokens pro Aufgabe schaffst du mehr, bevor du dein Abo-Limit erreichst, oder zahlst weniger für die API. Wartest du täglich nur 25 Minuten weniger, gewinnst du **über zwei Stunden in einer Fünftagewoche**.

## Warum GG Coder

**Weil mich die anderen Agents tierisch nerven.**

Eine neue Oberfläche ändert nichts an den Prompts, die ein Agent sendet. GG Coder hat eine eigene [Agentenschleife](packages/gg-agent/README.md) und eine eigene [Coding-Engine](packages/gg-engine/README.md). Beides kannst du ohne die Desktop-App in eigenen Projekten nutzen.

### Das Modell wechseln, den Workflow behalten

Wenn ein besseres Modell erscheint, solltest du nicht die App wechseln oder alles neu einrichten müssen. Im selben GG Coder-Projekt kannst du mit Claude ein Feature planen, mit GPT den Diff prüfen oder ein lokales Modell nutzen.

Hinterlege deine Testbefehle in den Projektanweisungen, speichere deine Release-Checkliste als Skill und binde deinen Issue-Tracker über MCP an. Diese Einrichtung bleibt dir beim Anbieterwechsel erhalten.

### Wie GG Coder Tokens und Zeit spart

Um eine Zeile zu korrigieren, muss das Modell wissen, wie es eine Datei liest und bearbeitet. Es braucht dafür keine Anleitung zu jedem verfügbaren Werkzeug. GG Coder lädt Spezialwerkzeuge bei Bedarf und hält den Anfang des Prompts stabil, damit Anbieter Tokens aus dem Cache wiederverwenden können.

<img src="docs/art/readme-usage.webp" alt="Beispiel: Bei vier Anfragen verbrauchen eingebaute Anweisungen mit je 100 Tokens insgesamt 400 Tokens, mit je 1.000 Tokens dagegen 4.000." width="100%">

Wir messen die **Zeit bis zum richtigen Ergebnis**, nicht die Tokens pro Sekunde. In unserem Benchmark vom November 2026 bearbeiteten 20 Agents dieselben sieben Aufgaben mit Claude Haiku 5.5. GG Coder war am schnellsten und verursachte die geringsten Kosten.

<img src="docs/art/readme-race.webp" alt="Gleiche Aufgabe, gleiches Modell: GG Coder ist in 102 s für $0.014 fertig, Claude Code braucht 142 s und $0.037" width="100%">

<details>
<summary>Alle 20 Agents und die Testmethode anzeigen</summary>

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

</details>

> ⭐ **Wenn dir GG Coder Zeit oder Geld spart, gib ihm einen Stern.** So finden andere Entwickler das Projekt am ehesten.

## Außerdem dabei

- **Deine Abos.** Claude-, ChatGPT-, Kimi-Code-, MiniMax- und MiMo-Pläne, jeder API-Schlüssel oder lokale Modelle.
- **Sauber veröffentlichen, auch als Einsteiger.** Programmieren ist nur ein Teil. Prüfungen per Klick für Sicherheit, Compliance, Datensicherheit, Barrierefreiheit, Tests und mehr, damit du nicht wissen musst, wonach du fragen sollst.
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

<a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/v/@kenkaiiii/ggcoder?style=flat&amp;label=CLI&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="ggcoder npm version"></a>
<a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/dm/@kenkaiiii/ggcoder?style=flat&amp;label=CLI%20downloads&amp;labelColor=1d62b5&amp;color=e4f2ff" alt="ggcoder npm downloads per month"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-e4f2ff?style=flat&amp;labelColor=1d62b5" alt="AGPL-3.0 License"></a>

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

[YouTube](https://youtube.com/@kenkaidoesai) · [Raid+](https://www.skool.com/kenkai)

Bau mit mir in meiner [Skool-Community](https://www.skool.com/kenkai). Hol dir Hilfe, zeig, woran du arbeitest, und lerne, mehr aus KI herauszuholen.

## Sterne-Verlauf

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="Sterne-Verlauf von GG Coder" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">Wenn GG Coder dir hilft, ⭐ gib dem Repo einen Stern, damit mehr Leute es finden.</p>
