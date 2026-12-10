<div align="center">

![NEO](docs/images/hero-welcome.png)

# NEO

**A native macOS multi-pane terminal for Claude Code, Codex, and shell sessions.**

Frosted-glass window, monochrome terminals, and resizable panes you can drag to reorder.

[![License: MIT](https://img.shields.io/badge/License-MIT-39FF14.svg)](LICENSE)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-39FF14.svg)](https://tauri.app)
[![macOS](https://img.shields.io/badge/macOS-arm64%20%7C%20intel-39FF14.svg)](#)

</div>

---

## Why NEO

- **Up to 20 sessions** in one window, with 12 visible at once and the rest running in the archive dock.
- **Drag to reorder** — grab any pane by its header and drop it on another. Insert-and-shift, like a Kanban board, and the grid stays gapless.
- **Resizable panes** — drag the gutter between two panes to resize them; double-click it to even them out again. Sizes are held as fractions, so proportions survive a window resize.
- **Archive running panes** — minimize a pane to keep its terminal and scrollback in the dock.
- **Recover your workspace on restart** — NEO reopens your panes and resumes locally saved Claude Code and Codex conversations.
- **Native macOS feel** — `NSVisualEffectView` vibrancy, transparent overlay title bar, hidden titles.

## Stack

| Layer | Choice |
|---|---|
| Shell | Tauri 2 (native macOS bundle) |
| Frontend | React 19 + Vite + TypeScript |
| State | Zustand |
| Terminal | xterm.js |
| PTY | `portable-pty` (Rust) |
| Vibrancy | `window-vibrancy` (`NSVisualEffectMaterial::HudWindow`) |

## Quick start

```bash
git clone https://github.com/Steviewonders99/neo.git
cd neo
npm install
npm run tauri dev
```

First Tauri build downloads + compiles ~440 Rust crates (5–10 min). Subsequent builds are instant.

## Building a signed `.app`

```bash
export APPLE_ID=you@example.com
export APPLE_PASSWORD=<app-specific password>
export APPLE_TEAM_ID=ABCDE12345

npm run tauri build
```

Output: `src-tauri/target/release/bundle/macos/NEO.app` (signed + notarized) and `.dmg`.

## Tests

```bash
npm test                              # frontend (vitest — grid math)
cd src-tauri && cargo test --lib      # backend
```

## Usage

1. Launch NEO. You'll see the matrix rain welcome with a `$ cd` prompt centered.
2. Choose Claude Code, Codex, or Shell. Enter a working directory, such as `~/projects/your-repo`, and press Enter. Install the CLI for each agent you want to use and make it available to your login shell.
3. Add panes with the `+` button in the bottom right. NEO tiles up to 12 visible panes. Panes 13–20 start archived when the grid is full.
4. Drag a pane by its header onto another to reorder them. Drag the gutter between two panes to resize. Double-click a gutter to reset it.
5. Click `−` in a pane header to archive it. Click its chip in the dock to restore it when a slot is available.

## Session recovery

NEO saves open panes, their order, working directories, and archive state in local application data. On launch, it reopens shell panes in their launch directories and resumes agent conversations using the local history saved by each CLI. Closing a pane removes it from the workspace while its CLI history stays available.

Recovery can restore saved conversations and files already written to disk. After a reboot, running commands, unsent text, and shell scrollback are lost. A pane with no saved conversation starts fresh. Codex thread detection was tested with Codex CLI 0.169.0.

## Configuration

NEO ships with sensible defaults. The most useful knobs live in code rather than a settings UI for v1:

- Theme tokens: `src/theme.ts`
- xterm.js options: `src/components/Terminal.tsx`

## Roadmap

v1.5+:
- Restore custom pane sizes on relaunch
- Settings UI
- Custom keybindings
- Optional LLM-call task summarization (OpenRouter / Anthropic)
- Cross-platform (Windows Mica, Linux compositor blur)

Contributions welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Design + plan

The full design document and the 26-task implementation plan are committed in this repo:

- [`docs/superpowers/specs/2026-06-02-terminal-panes-design.md`](docs/superpowers/specs/2026-06-02-terminal-panes-design.md)
- [`docs/superpowers/plans/2026-06-02-terminal-panes.md`](docs/superpowers/plans/2026-06-02-terminal-panes.md)
- [`docs/manual-test-checklist.md`](docs/manual-test-checklist.md)

## License

[MIT](LICENSE) © 2026 Steven Junop
