<p align="center">
  <img src="app/icon.svg" alt="Prove" width="112">
</p>

<h1 align="center">Prove</h1>

<p align="center"><strong>An adaptive tutor harness, knowledge graph, and spaced-repetition companion — desktop & Android.</strong></p>

> **Upstream Attribution:** **Prove** is derived from and built upon [amosblomqvist/learnharness](https://github.com/amosblomqvist/learnharness) (licensed under **AGPL-3.0**). It keeps LearnHarness's core teaching/practice/knowledge-graph engine and adds an offline-first Android companion app, cloud auth/sync, KaTeX math rendering, study tools, and custom branding.

<p align="center">
  <a href="https://github.com/SaifanX/prove/releases">Releases (.exe &amp; .apk)</a> ·
  <a href="#whats-added-in-prove">What's Added</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="docs/README.md">Documentation</a>
</p>

## What's added in Prove

Built directly on top of [LearnHarness](https://github.com/amosblomqvist/learnharness), **Prove** adds:

- **Android Companion App (`mobile-app/`, Expo / React Native):** Native mobile workspace with offline SQLite storage, responsive swipeable session drawer, Haptic feedback, bottom navigation, Interactive Knowledge Graph (60fps pan/pinch), Flashcards with FSRS scheduling, and Plan DAG viewer.
- **Convex Auth & Cloud Sync (`convex/`):** Username/password account authentication and bidirectional cloud sync of chats, thinking traces, knowledge graph nodes/chains, flashcards, usage stats, and study events across desktop and mobile.
- **Offline KaTeX & Markdown Rendering:** Clean block/inline LaTeX math rendering (`$$...$$`, `\(...\)`, `\[...\]`) on both desktop and Android.
- **Study & Habit System:** Configurable Pomodoro / 5-minute sprint timer with scroll wheel picker, daily streak tracking with rest days, 12-week activity heatmap, and local study reminders.
- **Expanded Mobile Capabilities:** Model & thinking-level selector, usage/context-window/cost inspection, voice dictation, PDF & screenshot uploads, and web search integration.
- **Prove Rebrand:** Renamed to **Prove** with the Calibrated Ring mark (`app/icon.svg`, desktop Windows icon, and Android app icon).

---

Prove (via LearnHarness's core engine) uses AI agents to plan and teach lessons from your current understanding to your goal. It builds a detailed picture of what you understand and how you reason. That picture is updated as you learn.

Instead of just giving you an explanation, it uses your answers and thinking to decide what you need next. Teaching builds understanding one reasoning step at a time. Practice makes it usable. A persistent knowledge graph carries it across sessions.

![LearnHarness teaching session](docs/assets/teaching-session.png)

## How it works

1. **Measure.** Before teaching, the agent finds where your understanding ends on each part the lesson depends on. Your answers, confidence, and thinking show it where to start.
2. **Plan.** It works out a dependency map from that starting point to your goal. You can see the plan, and the lesson adapts when your understanding turns out different.
3. **Teach.** Each step builds on something you already understand. You predict, get an explanation, and check your understanding. Confusions are repaired before anything is built on them. The aim is for the goal to feel obviously true, not merely familiar.
4. **Practice.** Separate sessions pose varied problems that require the right knowledge to come to mind without being named first. Problems and hints adapt to your reasoning.

**Think out loud.** The thinking fields let you explain your reasoning, uncertainties, and reactions in your own words. This is how the agent gets a detailed picture rather than just a record of right and wrong answers. You can type or use dictation.

**Bring your files.** In the desktop app, attach PDFs, photos, or any other file with the paperclip, or drag them in. The file stays where it is: the message carries its path, and the agent reads it from there.

The agent can also research questions in the background, create visual explanations, show your own images in the lesson and mark them up with arrows and labels (including figures it crops straight out of your PDFs, such as lecture slides), and build interactive demonstrations.

## Knowledge that carries forward

What you are taught accumulates as propositions and reasoning chains: individual claims and the premises that lead to them. The graph shows this structure, with links back to the source sessions. You can also import notes.

Future teaching sessions can read the graph instead of starting from scratch. Practice sessions can draw their material from it. It stores the ideas and their connections, not ratings of your ability.

![LearnHarness knowledge graph](docs/assets/knowledge-graph.png)

## Download and get started

- **[GitHub Releases (Windows `.exe` & Android `.apk`)](https://github.com/SaifanX/prove/releases)** — download the desktop installer and Android APK directly from the Releases tab.
- **Upstream LearnHarness:** [github.com/amosblomqvist/learnharness](https://github.com/amosblomqvist/learnharness) ([learnharness.ai](https://learnharness.ai))

- **Windows (x64):** run `Prove-<version>-x64-setup.exe`. It is currently unsigned; Windows may show an "unknown publisher" or SmartScreen warning.
- **Android:** install the `.apk` from Releases (or run `cd mobile-app && npx expo start`).
- **macOS / Linux:** build from source using the upstream Electron scripts.

Choose your models, then start a session with what you want to understand. You can use provider API keys, supported subscription connections in the desktop app, an installed [Claude Code CLI](docs/claude-code.md), or a [custom OpenAI-compatible endpoint](docs/custom-providers.md), including a local model server. Dictation supports cloud services, a custom transcription server, and on-device Parakeet with an explicitly downloaded speech model.

For optional web search, add a key under Settings → Providers → Search for Tavily, Brave, Exa, Firecrawl, hosted Ollama, or DeepSeek Search. DeepSeek Search sends queries to DeepSeek and uses your account balance. Adding a DeepSeek model key alone does not activate search.

See [Getting started](docs/getting-started.md) for model setup, dictation, files, and notes imports, and [context, caching, and costs](docs/compaction-accounting.md) for advanced cache preferences.

All three platforms support in-app updates.

## Your keys, your data

- **Your keys and models.** No LearnHarness subscription or markup. Billing depends on your provider, CLI configuration, subscription, or local setup. The live cost meter estimates known API costs, not subscription, CLI, or custom-endpoint charges.
- **Local storage.** Your chats, graph, settings, and API keys live on your machine. Learning records are plain files you can inspect.
- **External services.** Models run through your configured providers. Model requests send the context needed for the task; web research and dictation also contact external services. Local storage does not mean offline processing.
- **Inspectable behavior.** System prompts are visible and editable. The app is open source under the AGPL-3.0 license.

## Development and support

```bash
npm ci
npm run plugins:setup
npm run dev        # http://localhost:3000
npm test           # fixtures and fake providers
```

See the [documentation index](docs/README.md) for all guides, [development](docs/development.md) for setup and checks, [architecture](docs/architecture.md) for the runtime, [keyboard shortcuts](docs/keyboard.md), [themes](docs/themes.md) for the theme file format, and [desktop builds and releases](docs/desktop-release.md).

For trusted local plugins, start with the [authoring guide and capability map](docs/plugin-authoring.md), or open **Settings → Community plugins → Download authoring skill** for the guide, examples and SDK in one ZIP. To publish a release ZIP for automatic Community catalog discovery, see [Get your plugin discovered](docs/plugin-authoring.md#get-your-plugin-discovered). Use [`examples/plugins/`](examples/plugins/) for small runnable templates, [`plugins/`](plugins/) for feature source projects, and the [host architecture](docs/plugin-architecture.md) for internals.

Questions, bug reports, and feature requests: [GitHub Issues](https://github.com/amosblomqvist/learnharness/issues).

Security vulnerabilities: report privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## License

[AGPL-3.0](LICENSE)

The app is free and open forever. If we ever charge for anything, it will be for convenience — managed keys, hosting — never for features you can run locally.
