<p align="center">
  <img src="gg-app/icon-source.png" alt="GG Coder app icon" width="128">
</p>

<p align="center">
  <img src="docs/art/home.png" alt="GG Coder desktop home screen">
</p>

<p align="center">
  <strong>Porque los demás agentes me sacan de quicio.</strong>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a> | <strong>Español</strong> | <a href="README.pt-BR.md">Português</a> | <a href="README.de.md">Deutsch</a> | <a href="README.fr.md">Français</a>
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

<sub>Esta es una traducción y puede ir por detrás de la versión en inglés. Si hay diferencias, manda el [README en inglés](README.md).</sub>

GG Coder es un agente de programación de escritorio que saca más partido a la suscripción de IA que ya pagas.

> ⭐ **Si GG Coder te ahorra tiempo o dinero, dale una estrella.** Es la principal forma en que otros desarrolladores lo descubren.

## Por qué GG Coder

Los agentes de programación de los grandes proveedores de IA están inflados: instrucciones internas enormes en cada petición y poco que puedas cambiar, más allá de extras como las skills. Esa carga la pagas en consumo y la esperas en cada paso.

GG Coder usa los mismos modelos potentes sin esa carga. El trabajo termina antes y consume menos: le sacas más a tu suscripción o pagas menos en API.

> [!NOTE]
> **Más rápido no significa más tokens por segundo.** Todos los agentes de abajo usaron el mismo modelo, así que el modelo fue igual de rápido para todos. Lo que cambia es el agente: cuánto hace leer y escribir al modelo y cuántos pasos necesita para terminar. Menos de ambas cosas significa terminar antes y consumir menos.

<img src="docs/art/readme-usage.webp" alt="Adónde va tu consumo: un agente inflado reenvía enormes instrucciones en cada petición, GG Coder solo una fracción y termina en menos peticiones" width="100%">

En una carrera de 20 agentes con el mismo modelo, GG Coder terminó primero y consumió menos que nadie. Claude Code tardó un 39% más y consumió un 169% más para el mismo trabajo.

<img src="docs/art/readme-race.webp" alt="Misma tarea, mismo modelo: GG Coder termina en 102 s por $0.014, Claude Code tarda 142 s y $0.037" width="100%">

| Agente             | Tiempo hasta terminar | Consumo         |
| ------------------ | --------------------- | --------------- |
| **GG Coder**       | **102 s**             | **$0.014**      |
| Codewhale          | 112 s (+10%)          | $0.022 (+58%)   |
| Goose              | 132 s (+29%)          | $0.020 (+46%)   |
| GitHub Copilot CLI | 136 s (+33%)          | $0.025 (+83%)   |
| Kimi Code          | 138 s (+36%)          | $0.024 (+74%)   |
| Claude Code        | 142 s (+39%)          | $0.037 (+169%)  |
| ForgeCode          | 155 s (+52%)          | $0.042 (+204%)  |
| Dirac              | 160 s (+57%)          | $0.029 (+114%)  |
| Crush              | 165 s (+62%)          | $0.037 (+173%)  |
| Factory Droid      | 167 s (+64%)          | $0.025 (+83%)   |
| Mistral Vibe       | 169 s (+66%)          | $0.036 (+164%)  |
| DeepSeek-Reasonix  | 170 s (+67%)          | $0.027 (+99%)   |
| Oh My Pi           | 170 s (+67%)          | $0.031 (+123%)  |
| Xum                | 172 s (+69%)          | $0.041 (+203%)  |
| Docker Agent       | 173 s (+70%)          | $0.021 (+51%)   |
| Qwen Code          | 177 s (+74%)          | $0.049 (+257%)  |
| Prime Agent        | 190 s (+86%)          | $0.029 (+111%)  |
| Hermes Agent       | 190 s (+87%)          | $0.027 (+100%)  |
| Deep Agents        | 201 s (+97%)          | $0.041 (+198%)  |
| jcode              | 380 s (+274%)         | $0.178 (+1196%) |

<sub>Tabla: una carrera completa el 4 de noviembre de 2026. 20 agentes, cada uno en su versión estable actual (GG Coder v0.102.0), 7 tareas, 5 ejecuciones cada una (700 ejecuciones), todos con Claude Haiku 5.5 y la misma configuración de razonamiento. Cada agente recibió los mismos prompts y una copia nueva del proyecto en cada ejecución, y se ejecutó tal cual, GG Coder incluido: con su propio prompt y herramientas integrados, sin skills, plugins, servidores MCP ni instrucciones personalizadas. Las tareas usan pequeños proyectos de prueba más una pregunta sobre el código de Vite (v8.3.5), así que ningún agente trabaja sobre su propio código. Una ejecución solo cuenta si pasan los tests ocultos o la respuesta es correcta.</sub>

## También incluye

- **Terminado significa comprobado.** Ken Autopilot sigue trabajando hasta que todo está realmente verificado.
- **Publica bien, aunque estés empezando.** Programar es solo una parte. Revisiones con un clic de seguridad, cumplimiento normativo, protección de datos, accesibilidad, tests y más, para que no necesites saber qué pedir.
- **Tus suscripciones.** Planes de Claude, ChatGPT, Kimi Code, MiniMax y MiMo, cualquier clave de API o modelos locales.
- **Play:** un canal para todos tus proyectos. Su capitán pasa cada tarea a un coder en el proyecto correcto, vigila tu CI y tus pull requests, y espera tu aprobación antes de cualquier paso arriesgado.
  <br><img src="docs/art/readme-play.webp" alt="Un canal de Play: el capitán pasa el arreglo a un coder, pregunta antes del push y luego informa" width="100%">
- **GG Goals:** entrega un objetivo completo y un equipo de workers lo lleva hasta el final.
- **Chat:** conversaciones que recuerdan el contexto.
- **GG Motion:** convierte tus ideas en vídeos.
- **GG Coder para iPhone:** tus agentes en el bolsillo. Responde, aprueba y detenlos desde cualquier lugar. [Únete a la beta en TestFlight](https://testflight.apple.com/join/gHGMuU1K).

## Primeros pasos

1. Instala GG Coder:

   **macOS (Apple Silicon):** [descarga la última versión](https://github.com/KenKaiii/gg-framework/releases/latest) y abre el `.dmg`.

   **Windows:** [descarga la última versión](https://github.com/KenKaiii/gg-framework/releases/latest) y ejecuta el instalador `.exe`.

   **Linux (x86_64):** [descarga la última versión](https://github.com/KenKaiii/gg-framework/releases/latest) e instala el `.deb` (`sudo apt install ./GG*.deb`) o el `.rpm` (`sudo dnf install ./GG*.rpm`).

   **Desarrollo:** con Node.js, pnpm y los [requisitos previos de Tauri](https://v2.tauri.app/start/prerequisites/) instalados:

   ```bash
   git clone https://github.com/KenKaiii/gg-framework.git
   cd gg-framework
   pnpm install
   pnpm build
   pnpm --filter gg-app tauri dev
   ```

2. Abre la app, conecta tu proveedor de IA y elige Play, Code, Chat, Goals o Motion.

## Construye con el framework

¿Quieres el motor sin la app de escritorio? Usa los mismos paquetes en tus propias apps. Instala solo lo que necesites.

- [**@kenkaiiii/gg-ai**](packages/gg-ai/README.md): Conecta con proveedores de IA y recibe las respuestas en streaming.
- [**@kenkaiiii/gg-agent**](packages/gg-agent/README.md): Crea agentes que usan tus herramientas y resuelven tareas.
- [**@kenkaiiii/gg-core**](packages/gg-core/README.md): Selección de modelos, autenticación y detección de modelos locales.
- [**@kenkaiiii/ggcoder**](packages/ggcoder/README.md): El agente de programación, las sesiones y las herramientas detrás de la app y la CLI.

Para tu propio agente, empieza aquí:

```bash
npm install @kenkaiiii/gg-ai @kenkaiiii/gg-agent
```

Los enlaces de los paquetes explican la configuración y el uso. Con licencia AGPL-3.0: puedes construir sobre él y, si distribuyes tus cambios o los ofreces como servicio en red, debes compartir su código fuente bajo la misma licencia.

## Contribuir

Los reportes de bugs, las ideas y los pull requests son bienvenidos. Lee [CONTRIBUTING.md](CONTRIBUTING.md) y el [Código de Conducta](CODE_OF_CONDUCT.md) antes de empezar.

## Aprende conmigo

Ven a construir conmigo en mi [comunidad de Skool](https://www.skool.com/kenkai). Consigue ayuda, comparte lo que estás haciendo y aprende a sacarle más partido a la IA.

## Historial de estrellas

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="Gráfico del historial de estrellas de GG Coder" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">Si GG Coder te resulta útil, ⭐ dale una estrella al repositorio para que más gente lo encuentre.</p>
