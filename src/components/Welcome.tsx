import { useState } from 'react'
import { homeDir, join } from '@tauri-apps/api/path'
import { useStore } from '../state/store'
import type { PaneKind } from '../state/types'
import { MatrixRain } from './MatrixRain'
import { PaneKindPicker } from './PaneKindPicker'

function parsePath(raw: string): string | null {
  let s = raw.trim()
  if (!s) return null
  if (s.toLowerCase().startsWith('cd ')) s = s.slice(3).trim()
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1)
  }
  return s || null
}

export function Welcome({ canLaunch }: { canLaunch: boolean }) {
  const addPane = useStore((s) => s.addPane)
  const [input, setInput] = useState('')
  const [kind, setKind] = useState<PaneKind>('claude')
  const [error, setError] = useState<string | null>(null)

  async function launch() {
    if (!canLaunch) return
    let cwd = parsePath(input)
    if (!cwd) {
      setError('type a path (or "cd /path/to/repo") and press enter')
      return
    }
    try {
      if (cwd === '~') cwd = await homeDir()
      else if (cwd.startsWith('~/')) cwd = await join(await homeDir(), cwd.slice(2))
      addPane({ cwd, task: '', kind })
    } catch (e) {
      setError(String(e))
    }
  }

  return (
    <div className="welcome">
      <MatrixRain />
      <div className="welcome-overlay">
        <h1 className="welcome-title">NEO</h1>
        <p className="welcome-sub">enter the matrix</p>
        <PaneKindPicker kind={kind} onChange={setKind} />
        <div className="welcome-prompt">
          <span className="welcome-prompt-prefix">$&nbsp;cd&nbsp;</span>
          <input
            className="welcome-prompt-input"
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              setError(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                launch()
              }
            }}
            autoFocus
            disabled={!canLaunch}
            aria-label="Working directory"
            spellCheck={false}
            autoComplete="off"
            placeholder="~/projects/your-repo"
          />
        </div>
        {!canLaunch && <div className="welcome-error">Restore and close a pane to open another.</div>}
        {error && <div className="welcome-error">{error}</div>}
      </div>
    </div>
  )
}
