export type PaneStatus = 'starting' | 'idle' | 'working' | 'attention' | 'exited'

export const PANE_KIND_LABELS = {
  claude: 'Claude Code',
  codex: 'Codex',
  shell: 'Shell',
} as const

export type PaneKind = keyof typeof PANE_KIND_LABELS

export type SavedPane = {
  id: string
  cwd: string
  task: string
  kind: PaneKind
  minimized: boolean
  codexThread?: string | null
  claudeSession?: string | null
}

export type Workspace = { panes: SavedPane[]; focusedId: string | null }

export type Pane = SavedPane & {
  repo: string
  status: PaneStatus
  unread: boolean
  exitCode: number | null
  restoring: boolean
}

export type AddPaneArgs = {
  cwd: string
  task: string
  kind: PaneKind
}
