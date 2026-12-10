import { create } from 'zustand'
import { v4 as uuid } from 'uuid'
import type { Pane, PaneStatus, AddPaneArgs, SavedPane, Workspace } from './types'
import { ipc, recentDirs, workspace } from '../lib/ipc'
import { codexThreadFromTitle } from '../lib/codexThread'
import { movePaneOrder } from '../lib/reorder'
import { MAX_PANES, MAX_VISIBLE, visibleCount } from '../lib/limits'

type State = {
  panes: Pane[]
  focusedId: string | null
  isLauncherOpen: boolean
  draggingId: string | null
  dropTargetId: string | null
  workspaceError: string | null

  insertPane(pane: Pane): void
  removePaneLocal(id: string): void
  setFocus(id: string): void
  toggleMinimize(id: string): void
  updateStatus(id: string, status: PaneStatus): void
  setExitCode(id: string, code: number | null): void
  renameTask(id: string, task: string): void
  openLauncher(): void
  closeLauncher(): void
  addPane(args: AddPaneArgs): void
  startPane(id: string, cols: number, rows: number): Promise<void>
  rememberCodexThread(id: string, title: string): void
  rememberClaudeSession(id: string, session: string): void
  removePane(id: string): Promise<void>
  beginDrag(id: string): void
  setDropTarget(id: string | null): void
  endDrag(): void
  movePane(fromId: string, toId: string): void
}

const pendingSpawns = new Map<string, Promise<void>>()
let workspaceWrite = Promise.resolve()

export const useStore = create<State>((set, get) => ({
  panes: [],
  focusedId: null,
  isLauncherOpen: false,
  draggingId: null,
  dropTargetId: null,
  workspaceError: null,

  insertPane: (pane) =>
    set((s) => ({ panes: [...s.panes, pane], focusedId: pane.id })),

  removePaneLocal: (id) =>
    set((s) => {
      const panes = s.panes.filter((p) => p.id !== id)
      const focusedId = s.focusedId === id ? (panes[0]?.id ?? null) : s.focusedId
      return { panes, focusedId }
    }),

  setFocus: (id) =>
    set((s) => ({
      focusedId: id,
      panes: s.panes.map((p) => (p.id === id ? { ...p, unread: false } : p)),
    })),

  toggleMinimize: (id) =>
    set((s) => {
      const current = s.panes.find((p) => p.id === id)
      if (!current) return s
      // Restoring while the grid is already full is refused rather than bumping
      // something else off screen. The dock shows the count so the block reads
      // as intentional.
      if (current.minimized && visibleCount(s.panes) >= MAX_VISIBLE) return s

      const panes = s.panes.map((p) =>
        p.id === id ? { ...p, minimized: !p.minimized } : p,
      )
      // When minimizing the focused pane, move focus to the next visible one
      let focusedId = s.focusedId
      const target = panes.find((p) => p.id === id)
      if (target?.minimized && s.focusedId === id) {
        focusedId = panes.find((p) => !p.minimized)?.id ?? null
      }
      return { panes, focusedId }
    }),

  updateStatus: (id, status) =>
    set((s) => ({
      panes: s.panes.map((p) =>
        p.id === id
          ? {
              ...p,
              status,
              unread:
                status === 'attention' && s.focusedId !== id ? true : p.unread,
            }
          : p,
      ),
    })),

  setExitCode: (id, code) =>
    set((s) => ({
      panes: s.panes.map((p) => (p.id === id ? { ...p, exitCode: code } : p)),
    })),

  renameTask: (id, task) =>
    set((s) => ({ panes: s.panes.map((p) => (p.id === id ? { ...p, task } : p)) })),

  openLauncher: () => set({ isLauncherOpen: true }),
  closeLauncher: () => set({ isLauncherOpen: false }),

  addPane: (args) => {
    if (get().panes.length >= MAX_PANES) return
    // Past MAX_VISIBLE the new pane starts archived, so nothing already on
    // screen is pushed out from under the user. Its PTY still spawns.
    const startArchived = visibleCount(get().panes) >= MAX_VISIBLE
    const pane = makePane(args, startArchived)
    set((s) => ({
      panes: [...s.panes, pane],
      focusedId: startArchived ? s.focusedId : pane.id,
    }))
  },

  startPane: async (id, cols, rows) => {
    const pane = get().panes.find((p) => p.id === id)
    if (pane?.status !== 'starting') return
    const pending = pendingSpawns.get(id)
    if (pending) return pending

    const spawn = workspaceWrite.then(async () => {
      if (!get().panes.some((p) => p.id === id)) return
      await ipc.spawn({
        id,
        cwd: pane.cwd,
        kind: pane.kind,
        cols,
        rows,
        restore: pane.restoring,
        codex_thread: pane.codexThread ?? undefined,
        claude_session: pane.claudeSession ?? undefined,
      })
      set((s) => ({
        panes: s.panes.map((p) =>
          p.id === id && p.status === 'starting' ? { ...p, status: 'idle' } : p,
        ),
      }))
      if (!pane.restoring) void recentDirs.add(pane.cwd).catch(() => {})
    })
    pendingSpawns.set(id, spawn)
    try {
      await spawn
    } finally {
      pendingSpawns.delete(id)
    }
  },

  rememberCodexThread: (id, title) => {
    const thread = codexThreadFromTitle(title)
    if (!thread) return
    set((s) => {
      const pane = s.panes.find((p) => p.id === id)
      if (pane?.kind !== 'codex' || pane.codexThread?.startsWith(thread)) return s
      return { panes: s.panes.map((p) => (p === pane ? { ...p, codexThread: thread } : p)) }
    })
  },

  rememberClaudeSession: (id, session) =>
    set((s) => ({
      panes: s.panes.map((p) => p.id === id && p.kind === 'claude' ? { ...p, claudeSession: session } : p),
    })),

  removePane: async (id) => {
    set((s) => {
      const panes = s.panes.filter((p) => p.id !== id)
      const focusedId = s.focusedId === id
        ? (panes.find((p) => !p.minimized)?.id ?? null)
        : s.focusedId
      return { panes, focusedId }
    })
    await pendingSpawns.get(id)?.catch(() => {})
    await ipc.kill(id).catch(() => {})
  },

  beginDrag: (id) => set({ draggingId: id, dropTargetId: null }),

  // Guarded so a pointermove that stays inside the same pane doesn't re-render.
  setDropTarget: (id) =>
    set((s) => (s.dropTargetId === id ? s : { dropTargetId: id })),

  endDrag: () => set({ draggingId: null, dropTargetId: null }),

  movePane: (fromId, toId) =>
    set((s) => {
      const panes = movePaneOrder(s.panes, fromId, toId)
      return panes === s.panes ? s : { panes }
    }),
}))

export function makePane(args: AddPaneArgs, minimized = false): Pane {
  return createPane({ ...args, id: uuid(), minimized }, false)
}

function createPane(saved: SavedPane, restoring: boolean): Pane {
  return {
    ...saved,
    repo: saved.cwd.split('/').filter(Boolean).pop() ?? saved.cwd,
    status: 'starting',
    unread: false,
    exitCode: null,
    restoring,
  }
}

function snapshot(state: State): Workspace {
  return {
    focusedId: state.focusedId,
    panes: state.panes.map(({ id, cwd, task, kind, minimized, codexThread, claudeSession }) => ({
      id, cwd, task, kind, minimized, codexThread: codexThread ?? null,
      claudeSession: claudeSession ?? null,
    })),
  }
}

export async function restoreWorkspace() {
  try {
    const saved = await workspace.load()
    const panes: Pane[] = []
    const ids = new Set<string>()
    for (const pane of saved.panes) {
      if (panes.length === MAX_PANES) break
      if (ids.has(pane.id)) continue
      ids.add(pane.id)
      const minimized = pane.minimized || visibleCount(panes) >= MAX_VISIBLE
      panes.push(createPane({ ...pane, minimized }, true))
    }
    const visible = panes.filter((pane) => !pane.minimized)
    const focusedId = visible.find((pane) => pane.id === saved.focusedId)?.id
      ?? visible[0]?.id ?? null
    useStore.setState({ panes, focusedId })
  } catch (error) {
    useStore.setState({ workspaceError: `Could not load the saved workspace. ${String(error)}` })
    return
  }

  let lastSnapshot = JSON.stringify(snapshot(useStore.getState()))
  useStore.subscribe((state, previous) => {
    if (state.panes === previous.panes && state.focusedId === previous.focusedId) return
    const next = snapshot(state)
    const serialized = JSON.stringify(next)
    if (serialized === lastSnapshot) return
    lastSnapshot = serialized

    // Serialize writes, so an earlier save cannot overwrite a newer layout.
    workspaceWrite = workspaceWrite.then(() => workspace.save(next)).then(
      () => useStore.setState({ workspaceError: null }),
      (error) => useStore.setState({ workspaceError: `Could not save the workspace. ${String(error)}` }),
    )
  })
}
