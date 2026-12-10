import { WindowChrome } from './components/WindowChrome'
import { GridLayout } from './components/GridLayout'
import { PaneLauncher } from './components/PaneLauncher'
import { MinimizedDock } from './components/MinimizedDock'
import { Welcome } from './components/Welcome'
import { useStore } from './state/store'
import { MAX_PANES, visibleCount } from './lib/limits'

export default function App() {
  const panes = useStore((s) => s.panes)
  const openLauncher = useStore((s) => s.openLauncher)
  const workspaceError = useStore((s) => s.workspaceError)

  const showWelcome = visibleCount(panes) === 0

  return (
    <div className="app-root">
      <WindowChrome />
      {workspaceError && <div className="workspace-error" role="status">{workspaceError}</div>}
      <MinimizedDock />
      {showWelcome && <Welcome canLaunch={panes.length < MAX_PANES} />}
      <GridLayout />
      {!showWelcome && (
        <button
          className="fab-new-pane"
          onClick={openLauncher}
          disabled={panes.length >= MAX_PANES}
          aria-label="new pane"
          title={`New pane (${panes.length}/${MAX_PANES})`}
        >
          ＋
        </button>
      )}
      <PaneLauncher />
    </div>
  )
}
