/** Total panes NEO will keep alive at once, visible or archived. */
export const MAX_PANES = 20

/** Panes beyond the visible grid limit start archived with their PTYs running. */
export const MAX_VISIBLE = 12

export function visibleCount(panes: readonly { minimized: boolean }[]): number {
  let n = 0
  for (const p of panes) if (!p.minimized) n++
  return n
}
