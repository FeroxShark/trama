# Trama

Trama is a desktop app to run several AI coding agents at once (Claude Code, ChatGPT with Codex, Gemini,
OpenCode or local models): a leader that hands out tasks and workers that do them, each in its own git
worktree, and a board where the questions that need your answer are kept.

🇦🇷 [Versión en español](README.md)

![Trama with three projects open, each with its leader, its workers and the account usage](docs/portada/hero.png)

![A task finishes at 74% context, Trama compacts it with a handoff note and the next task starts at 12%](docs/portada/flujo.gif)

It has two parts:

- **app/**: the interface, in Electron and in the browser.
- **motor/**: `pa` (delegate work to a worker), `tablero` (pending items and questions), `trama-motor`
  (the server without a window, at `127.0.0.1:8791`) and the hooks that protect the workers.

## Download

Everything is on the latest release page: <https://github.com/FeroxShark/trama/releases/latest>

- **Windows 11:** download `Trama-Nativo-Setup-<version>.exe` and run it. It does not need WSL.
- **Linux:** download `Trama-<version>.AppImage`, make it executable and open it:

  ```bash
  chmod +x Trama-<version>.AppImage
  ./Trama-<version>.AppImage
  ```

If no engine is running, Trama starts the engine inside the window. If one is already running
(installed from the source, see below), it connects to that one.

## Requirements

- Claude Code (`claude`) with your account, or `agy` (Gemini) with yours.
- Git. Workers work in git worktrees.
- Optional: [Ollama](https://ollama.com), for local models.
- Optional: `opencode` (`npm i -g opencode-ai`), for leaders and workers with OpenCode's free models.
- Optional: `dsh` (DeepSeek Harness, `npm i -g --prefix ~/.local @deepseek-ai/dsh`; the Linux installer downloads it if
  `npm` is present), for Ollama or DeepSeek models. See [Using Trama for free](#using-trama-for-free-opencode--ollama).

## How it works

The idea is simple: you talk to a **leader**, and the leader splits the work among **workers**.

Each worker is a Claude (or a Gemini) that runs **inside your project**, in its own git worktree and its
own branch. It never touches your working copy: you can keep writing code while they work. When one
finishes, it leaves the branch ready and you decide whether it goes in.

### The app

Open Trama from the menu (Windows) or from the AppImage (Linux). If you installed from the source, you can
also run `trama-motor abrir`.

- **The left bar** is the tree: one row per leader, and its workers hanging under each one.
  A colored dot shows what each one is doing: working, done, needs you, stuck.
- **A new leader** is created with the button at the top. You pick a model and, if you want, the folder
  where it runs. You write to it like any chat.
- **If you write while it is working**, the message waits in the queue and goes out when the turn ends.
  If you don't want to wait, `Ctrl+Enter` (or the lightning button) sends it right away: the agent gets it at
  the first safe pause, without cutting what it is doing. This works with Claude and Gemini leaders; with a
  local model (Ollama) there is no such channel, and the message waits in the queue.
- **To see what a worker did**, click its row: the steps it took are there, with the diffs.
- **The ✓ button** on a row merges the branch (or archives it, if there is no branch). If the tests fail,
  it does not merge and tells you.

Trama keeps running in the background: closing the window only hides it. To quit completely, `Ctrl+Q`.

### `pa`: delegate from the terminal

The same thing the leader does, by hand. Projects come from `~/.config/proyectos/registry.json`.

```bash
pa miproyecto "fix date parsing in the importer"              # waits and returns the result
pa miproyecto --async "same, without blocking the terminal"
pa miproyecto --tipo mecanico "rename the old function"       # cheap type, cheap model
pa miproyecto --leer "where is login validated?"              # read-only, writes nothing
```

While they run:

```bash
workers                        # what is working now
workers ver <id>               # peek at its chat
pa --esperar miproyecto --id <id>
```

When they finish, the work **is not in your main branch** until you merge it:

```bash
pa miproyecto --ramas                  # what was left unmerged
pa miproyecto --integrar <id>          # goes into main
pa miproyecto --integrar <id> --tests  # only if the tests pass
pa miproyecto --revertir <id>          # undo a merge
pa miproyecto --descartar <id>         # throw the branch away
```

If the worker runs into something only you can decide, it does not guess: it leaves a note on the board.

#### Well-given tasks, verified work

- **Brief.** A leader writes each task with five sections: *Objetivo, Archivos, Listo cuando, Cómo verificar, No tocar*
  (`pa --brief` prints the template; `pa miproyecto --brief-archivo tarea.md` reads it from a file). If "Listo cuando"
  or "Cómo verificar" are missing, `pa` warns on stderr but does not block. With a low-intelligence model (< 70 in
  `reparto --tabla`) it also warns that small steps are advisable, and the worker gets that instruction in its contract.
- **`AGENTS.md`.** Gemini, Codex and OpenCode models do not read `CLAUDE.md`. `pa` injects the project's `AGENTS.md`
  into them (or its `CLAUDE.md` if there is none), up to 8000 characters. `pa miproyecto --agents-md` prints a template
  (build, tests, conventions, what not to touch) to fill in when it is missing.
- **Mandatory verification.** The worker's RESULTADO has a `VERIFICACION` section with the command it ran and a real
  excerpt of the output. If it is missing or says "ninguna", the run still ends, but it is marked `verificado: false`:
  `pa` prints `SIN VERIFICAR`, and `pa --estado`, `pa --hilos --json` and `workers ultimo` show it too.
- **Lessons.** `pa miproyecto --leccion "don't use X: it fails without network"` saves a line in
  `~/.local/state/pa/<proyecto>/lecciones.md` (cap of 30 lines / 3000 characters; past the cap `pa --estado` marks
  `NECESITA-PODA` and `--lecciones-podar` explains how to rewrite them). `pa --bien-auto` adds only the discarded or
  reworked runs. The latest lessons travel in each worker's contract for the project. `--lecciones` prints them.
- **Audit.** `pa miproyecto --auditar <id|rama> [-m modelo]` launches a read-only reviewer that reads the diff against
  main and reports issues by severity (CRITICO / ALTO / MEDIO / BAJO). It does not run tests (read-only mode does not
  allow it): for that, `pa miproyecto --integrar <id> --tests`.

### `tablero`: what is waiting for you

One place for pending items, questions, ideas and what is done. Workers write here on their own when they need a
decision from you.

```bash
tablero resumen                      # what waits for you, unmerged branches, notices
tablero listar                       # everything open
tablero agregar "try the importer with a big CSV"
tablero ver 42                       # a whole item, with its options
tablero responder 42 "option 2"      # answer without closing it
tablero cerrar 42                    # done
```

Two views worth using:

```bash
tablero ficha miproyecto   # where it stands: last commit, loose branches, what's next
tablero hoy                # what was done today
```

The columns go `bandeja → sigue → en-curso → espera → hecho`, plus `ideas` on the side. In the app, the
**Te esperan** tab of the Board shows the same and lets you answer with buttons.

## Models

Without configuring anything, `pa` asks `reparto` to pick the model for each worker: based on the task type
(the minimum quality it needs) and the quota you have left in each subscription (Claude, and Gemini or ChatGPT if
you have them). If `reparto` does not answer, or the task does not go through it (for example with `--effort xhigh`),
it falls back to Claude Sonnet with effort `high` (`--tipo mecanico` goes to Haiku). `-m` always wins.

To fix the model per task type, or to use local Ollama models, write `~/.config/trama/modelos.json`:

```json
{
  "version": 1,
  "reparto": "fijo",
  "lider":   {"modelo": "claude-opus-5-5", "effort": "high"},
  "workers": {
    "default":  {"modelo": "claude-sonnet-5-5", "effort": "high"},
    "mecanico": {"modelo": "ollama:qwen3-coder:30b"}
  },
  "locales": [
    {"id": "ollama:qwen3-coder:30b", "nombre": "Qwen3 Coder 30B",
     "url": "http://localhost:11434", "modelo": "qwen3-coder:30b"}
  ]
}
```

- `reparto` is `"auto"` (the default) or `"fijo"`. With `"auto"`, `reparto` picks each worker's model and
  `workers.<tipo>` is only used as a backup, if `reparto` cannot answer. With `"fijo"` it uses `workers.<tipo>`:
  it picks model and effort from `pa --tipo <tipo>` (without `-m`), and anything not set falls back to `default`.
  If you want `workers` to be respected, set `"reparto": "fijo"`.
- `ollama:<modelo>` uses the server at `url` (default `http://localhost:11434`). Ollama's variables are passed only
  to that worker's process.
- `dsh:<proveedor>/<modelo>` (`dsh:ollama/qwen3-coder:30b`, `dsh:deepseek/deepseek-v4-flash`) and
  `opencode:<proveedor>/<modelo>` (`opencode:opencode/deepseek-v4.1-flash-free`; the list comes from
  `opencode models`) are also valid in `workers.<tipo>.modelo` and in `lider`. No `effort`.
- `calidad` overrides the quality (0 to 100) that `reparto` gives each model, for example
  `"calidad": {"opencode:opencode/glm-5.3-flash-free": 55, "dsh:ollama/*": 40}`.
- If the file does not validate, `pa` warns in one line and keeps the factory models.
- `pa --modelos` shows which model and effort each type will use (and what `reparto` would pick today).

## Using Trama for free (OpenCode / Ollama)

There are two paths, both without Claude, Gemini or ChatGPT. They work for leaders (the app's chat) and for workers (`pa`).

**OpenCode's free models: through the `opencode` program.** OpenCode (opencode.ai) gives away models such as
`deepseek-v4.1-flash-free`, `glm-5.3-flash-free`, `nemotron-3-ultra-free` or `big-pickle`, but only lets you use them
from its own program, with your OpenCode Console account: from any other client (even with your key) they answer
`429 Free usage limit reached`. That is why Trama does not call them: it launches `opencode` and leaves it the login and the model.

1. **Install opencode:** `npm i -g opencode-ai` (or the installer at opencode.ai).
2. **Connect:** run `opencode`, type `/connect` and choose **OpenCode Console**. Done once; Trama uses that login.
3. **Use it.** In the app, the model selector has the company **OpenCode** with the models from `opencode models` (free
   ones first and marked "Gratis"; **Ajustes > DeepSeek Harness > El programa opencode** shows whether it is installed and
   connected, and **Actualizar modelos** lists them again). In `pa`:
   ```bash
   pa miproyecto -m opencode:opencode/deepseek-v4.1-flash-free "fix date parsing"
   pa --modelos        # opencode and dsh models, which work and which are free
   ```
   The id is `opencode:` followed by what `opencode models` prints (`<proveedor>/<modelo>`). Without `-m`, if you have no
   Claude, Gemini or ChatGPT, `reparto` picks the best free opencode model on its own (group `opencode-free`); with Claude
   installed, it only uses them for what does not ask for more quality than they have: adjust with `calidad` in `modelos.json`.

**Ollama (your machine) and DeepSeek: through `dsh`.**

1. **Install dsh.** The Linux installer does it by itself if you have `npm`; by hand:
   `npm i -g --prefix ~/.local @deepseek-ai/dsh` (with `--prefix ~/.local` you don't need `sudo`).
   `trama-estado --json` says whether it is there (`dsh.instalado`).
2. **Choose where the models come from:**
   - **Ollama:** run `ollama serve` and pull a model (`ollama pull qwen3-coder:30b`). No key. If Ollama is on another
     machine, `OLLAMA_HOST=http://other:11434` or a `locales` entry in `modelos.json`.
   - **DeepSeek** (paid): save your key in **Ajustes > DeepSeek Harness**, or in `~/.config/trama/claves.env`
     (mode `0600`): `DEEPSEEK_API_KEY=your-key`. The OpenCode key on that same screen is only for its paid models
     through dsh; the free ones do not use it.
3. **Use it:**
   ```bash
   pa miproyecto -m dsh:ollama/qwen3-coder:30b --tipo mecanico "rename the old function"
   ```

Keep in mind: free cloud models are smaller and less polished than Claude or Gemini. What you send to
OpenCode or DeepSeek leaves your machine (pa does not send your personal `CLAUDE.md` or the project card, nor anything if
the request or the repo seem to contain secrets); with Ollama everything stays local. A dsh or opencode worker does not
resume sessions (`--seguir`), nor support `--leer`, `--mcp`, `--aca` or `--max-budget-usd`.

## Install from source (developers)

For anyone who wants to run Trama from this repository (Ubuntu, Debian or derivatives with systemd).
The Linux installer downloads Node.js 22 or newer, `claude` and `agy` if they are missing.

From the root of this tree:

```bash
cd app && npm ci && npm run build && cd ..                 # builds the interface and the engine (dist-electron/)
sudo bash motor/scripts/instalar-producto.sh --solo-apt    # system packages, once
bash motor/scripts/instalar-producto.sh                    # user install
```

It leaves `pa`, `tablero`, `trama-estado` and `trama-motor` in `~/.local/bin`, the engine as a user service
(`trama-motor.service`), the Claude Code hooks and the Gemini plugin if `agy` is present. It is idempotent: if
something cannot be done, it says so as a warning, and `trama-estado --json` shows what was left.

If there is a graphical session (or you pass `--escritorio`; `--sin-escritorio` skips it) it also updates the desktop app:
it downloads Electron to `~/.local/share/trama/app`, installs the `trama` launcher and restarts the window if it was open.

**Updating** is one command:

```bash
cd ~/Proyectos/trama; git pull; bash motor/scripts/instalar-producto.sh
```

The commands are links to this folder: do not move or delete it. When it finishes, run
`trama-motor abrir` (opens `http://localhost:8791` with this installation's key).

On Windows the engine runs natively. Its design, with what is a contract with the app and the platform
pitfalls, is in `motor/docs/port-windows.md`; read it before porting a piece.

## License

Trama is distributed under the MIT license (see `LICENSE`). Third-party components and their licenses are in
`app/THIRD_PARTY.md`.
