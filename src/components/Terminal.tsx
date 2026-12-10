import { useEffect, useRef } from 'react'
import { Terminal as Xterm } from 'xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import 'xterm/css/xterm.css'

import { ipc, listenClaudeSession, listenPtyData, listenPtyExit } from '../lib/ipc'
import { xtermTheme, theme } from '../theme'
import { useStore } from '../state/store'
import type { PaneKind } from '../state/types'

type Props = { paneId: string; kind: PaneKind }

export function Terminal({ paneId, kind }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const startPane = useStore((s) => s.startPane)
  const rememberCodexThread = useStore((s) => s.rememberCodexThread)
  const rememberClaudeSession = useStore((s) => s.rememberClaudeSession)
  const setExitCode = useStore((s) => s.setExitCode)
  const updateStatus = useStore((s) => s.updateStatus)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const term = new Xterm({
      theme: xtermTheme,
      fontFamily: theme.fontMono,
      fontSize: 13,
      lineHeight: 1.2,
      allowTransparency: true,
      cursorBlink: true,
      scrollback: 5000,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon())
    term.open(container)

    // Input: xterm → Rust
    const disposeData = term.onData((data) => {
      const bytes = Array.from(new TextEncoder().encode(data))
      ipc.write(paneId, bytes).catch(() => {})
    })

    const disposeTitle = kind === 'codex'
      ? term.onTitleChange((title) => rememberCodexThread(paneId, title))
      : undefined
    let disposed = false
    let ptySize: { cols: number; rows: number } | null = null
    const unlisten: (() => void)[] = []

    function trackListener(stop: () => void) {
      if (disposed) stop()
      else unlisten.push(stop)
    }

    function fitTerminal() {
      if (!container?.clientWidth || !container.clientHeight) return
      fit.fit()
      if (!ptySize || (ptySize.cols === term.cols && ptySize.rows === term.rows)) return
      ptySize = { cols: term.cols, rows: term.rows }
      ipc.resize(paneId, ptySize.cols, ptySize.rows).catch(() => {})
    }

    async function connect() {
      try {
        // Subscribe before the PTY starts so we see initial TUI output and early exits.
        await Promise.all([
          listenPtyData(paneId, (bytes) => {
            if (!disposed) term.write(bytes)
          }).then(trackListener),
          kind === 'claude' && listenClaudeSession(paneId, (session) => {
            if (!disposed) rememberClaudeSession(paneId, session)
          }).then(trackListener),
          listenPtyExit(paneId, (code) => {
            if (disposed) return
            setExitCode(paneId, code)
            updateStatus(paneId, 'exited')
          }).then(trackListener),
        ])
        if (disposed) return
        fitTerminal()
        if (container?.clientWidth && useStore.getState().focusedId === paneId) term.focus()
        const initialSize = { cols: term.cols, rows: term.rows }
        await startPane(paneId, initialSize.cols, initialSize.rows)
        if (disposed) return
        ptySize = initialSize
        fitTerminal()
      } catch (error) {
        if (disposed) return
        setExitCode(paneId, -1)
        updateStatus(paneId, 'exited')
        term.writeln(`Could not start the terminal. ${String(error)}`)
      }
    }

    void connect()

    // Window/container resize. Coalesced to one fit per frame — dragging a pane
    // gutter fires the observer continuously, and an un-throttled fit would send
    // a resize IPC call per observation.
    let resizeRaf: number | null = null
    const ro = new ResizeObserver(() => {
      if (resizeRaf !== null) return
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = null
        fitTerminal()
      })
    })
    ro.observe(container)

    return () => {
      disposed = true
      disposeData.dispose()
      disposeTitle?.dispose()
      unlisten.forEach((stop) => stop())
      if (resizeRaf !== null) cancelAnimationFrame(resizeRaf)
      ro.disconnect()
      term.dispose()
    }
  }, [paneId, kind, rememberClaudeSession, rememberCodexThread, setExitCode, startPane, updateStatus])

  return <div ref={containerRef} className="terminal-mount" />
}
