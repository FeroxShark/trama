<div align="center">
  <img src="app/public/icon-192.png" width="64" height="64" alt="Trama logo">
  <h1>Trama</h1>
  <p>Work with several AI agents on your computer: talk to one, it splits the work into git branches and asks only when it needs you.</p>
  <p>
    Download: <a href="https://github.com/FeroxShark/trama/releases/latest"><strong>Windows</strong></a> ·
    <a href="https://github.com/FeroxShark/trama/releases/latest"><strong>Linux</strong></a> ·
    <a href="README.md">Español</a>
  </p>
</div>

![Walkthrough of a request in Trama: a task is typed, the logo thinks as a brain, reads and writes files, runs a command in the console, splits the work across three helpers, asks a question, gets an answer and finishes](docs/portada/recorrido-en.gif)

## A team that never touches your branch

Ask the chat for a task and, if it is big, it splits the work among **helpers** (called `workers` in the terminal). Each one works in its own git branch with its model's logo, and nothing merges into your branch until you approve it.

![The chat splits a task across helpers: each one shows its model's logo changing with what it is doing](docs/portada/equipo-en.gif)

## See what it is doing without reading logs

The model's logo changes with what it is doing: brain while thinking, reading, writing, console while running a command and press while compacting. At a glance you know if it is moving forward or failed.

![The same logo switching through its states with labels: thinking as a brain, reading, writing, running a command in a console and compacting as a press](docs/portada/logos-en.gif)

## When a decision needs you, it stops and asks

When a call is yours, the logo pauses and brings you the question with its options; pick one and it keeps going. If you are away, it waits on the Board until you return.

![The logo pauses its work and brings a question with its options; once one is picked, the answer flies back to the logo](docs/portada/pregunta-en.gif)

## Keep going from your phone, over your private network

Open the same app from your phone over Tailscale: it is never exposed to the internet and only your devices can connect. Check progress, answer questions, send photos or switch models from anywhere.

<p align="center">
  <img src="docs/portada/celular-en.gif" width="320" alt="A Trama chat on the phone, with the logo working live">
</p>

## Pick models by quality and plan usage

Uses the subscriptions you already have (Claude, ChatGPT, Gemini, Grok, OpenCode or Ollama). A chart compares quality against plan usage, and you can assign several models to a task so it picks by remaining quota.

![Model chart in Trama comparing how well each model performs against how much of your plan it uses](docs/portada/modelos-en.png)

## Review every step before merging

Open any helper to see what it was asked, what it is doing and every step with its diffs on a timeline. When it finishes, merge its branch in one click or discard it.

![A helper screen in Trama: the request at the top, the logo with what it is doing in the middle and the timeline of every step below](docs/portada/ayudante-en.png)

## Install

Download the installer from the [latest release](https://github.com/FeroxShark/trama/releases/latest):

- **Windows 11:** run `Trama-Nativo-Setup-<version>.exe` (no WSL).
- **Linux:** make `Trama-<version>.AppImage` executable and open it:

  ```bash
  chmod +x Trama-<version>.AppImage
  ./Trama-<version>.AppImage
  ```

If an engine installed from source is already running, the window connects to it; otherwise, it starts one inside.

## Requirements

- An account on Claude Code (`claude`), ChatGPT (`codex`), Gemini (`agy`) or Grok (`grok`), or free and local models with [OpenCode](docs/manual.en.md#using-trama-for-free-opencode--ollama) or [Ollama](https://ollama.com).
- **Git**, for each helper's worktree and branch.
- **Optional:** [Tailscale](https://tailscale.com) (phone), `opencode` (free models) and `dsh` (Ollama or DeepSeek).

## Full manual

Terminal usage (`pa`, `tablero`, briefs, verification, lessons and audits), `modelos.json`, free setup and building from source: [docs/manual.en.md](docs/manual.en.md).

## License

MIT license ([LICENSE](LICENSE)). Third-party notices in [app/THIRD_PARTY.md](app/THIRD_PARTY.md).
