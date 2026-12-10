import { useEffect, useRef, useState } from 'react'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { homeDir } from '@tauri-apps/api/path'
import { useStore } from '../state/store'
import type { PaneKind } from '../state/types'
import { dirs, recentDirs, type RecentDir } from '../lib/ipc'
import { PaneKindPicker } from './PaneKindPicker'

export function PaneLauncher() {
  const isOpen = useStore((s) => s.isLauncherOpen)
  const close = useStore((s) => s.closeLauncher)
  const addPane = useStore((s) => s.addPane)

  const [recents, setRecents] = useState<RecentDir[]>([])
  const [cwd, setCwd] = useState('')
  const [kind, setKind] = useState<PaneKind>('claude')
  const [error, setError] = useState<string | null>(null)
  const [completions, setCompletions] = useState<string[]>([])
  const [highlight, setHighlight] = useState(0)
  const [showCompletions, setShowCompletions] = useState(false)
  const cwdInputRef = useRef<HTMLInputElement | null>(null)

  // On open: load recents, default cwd to last-used or $HOME
  useEffect(() => {
    if (!isOpen) return
    setError(null)
    setCompletions([])
    setShowCompletions(false)
    setHighlight(0)
    recentDirs.list().then(async (rs) => {
      setRecents(rs)
      if (!cwd) {
        const fallback = rs[0]?.cwd ?? (await homeDir())
        setCwd((current) => current || fallback)
      }
    }).catch(() => setRecents([]))
    // Focus the dir input shortly after the modal mounts
    setTimeout(() => cwdInputRef.current?.focus(), 30)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  // Filesystem autocomplete — debounced on cwd input
  useEffect(() => {
    if (!isOpen) return
    if (!cwd) {
      setCompletions([])
      return
    }
    const t = setTimeout(() => {
      dirs.list(cwd).then(setCompletions).catch(() => setCompletions([]))
    }, 80)
    return () => clearTimeout(t)
  }, [cwd, isOpen])

  if (!isOpen) return null

  async function browse() {
    const picked = await openDialog({ directory: true, multiple: false })
    if (typeof picked === 'string') setCwd(picked)
  }

  function applyCompletion(idx: number) {
    const match = completions[idx]
    if (!match) return
    setCwd(match)
    setShowCompletions(false)
  }

  function start() {
    const path = cwd.trim()
    if (!path) {
      setError('Pick a directory first')
      return
    }
    addPane({ cwd: path, task: '', kind })
    close()
  }

  function onCwdKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!showCompletions && (e.key === 'Tab' || e.key === 'ArrowDown')) {
      if (completions.length > 0) {
        e.preventDefault()
        setShowCompletions(true)
        setHighlight(0)
      }
      return
    }
    if (showCompletions) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setHighlight((h) => Math.min(h + 1, completions.length - 1))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setHighlight((h) => Math.max(h - 1, 0))
      } else if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault()
        applyCompletion(highlight)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        setShowCompletions(false)
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      start()
    }
  }

  return (
    <div className="launcher-backdrop" onClick={close}>
      <div className="launcher" onClick={(e) => e.stopPropagation()}>
        <h2>New pane</h2>

        <label htmlFor="pane-directory">Directory</label>
        <div className="launcher-row launcher-cwd-row">
          <div className="launcher-cwd-wrap">
            <input
              id="pane-directory"
              ref={cwdInputRef}
              value={cwd}
              onChange={(e) => {
                setCwd(e.target.value)
                setShowCompletions(true)
                setHighlight(0)
              }}
              onKeyDown={onCwdKeyDown}
              onFocus={() => setShowCompletions(true)}
              placeholder="/path/to/repo  (Tab to autocomplete)"
              spellCheck={false}
              autoComplete="off"
            />
            {showCompletions && completions.length > 0 && (
              <div className="launcher-completions">
                {completions.map((c, i) => (
                  <button
                    key={c}
                    className={`launcher-completion ${i === highlight ? 'highlighted' : ''}`}
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => applyCompletion(i)}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button onClick={browse}>Browse…</button>
        </div>

        {recents.length > 0 && (
          <>
            <label>Recent</label>
            <div className="launcher-recents">
              {recents.map((r) => (
                <button
                  key={r.cwd}
                  className="launcher-recent"
                  onClick={() => setCwd(r.cwd)}
                  title={r.cwd}
                >
                  {r.repo} <span className="muted">{r.cwd}</span>
                </button>
              ))}
            </div>
          </>
        )}

        <PaneKindPicker kind={kind} onChange={setKind} />

        {error && <div className="launcher-error">{error}</div>}

        <div className="launcher-actions">
          <button onClick={close}>Cancel</button>
          <button className="primary" onClick={start}>
            Start
          </button>
        </div>
      </div>
    </div>
  )
}
