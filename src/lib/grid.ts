import { MAX_VISIBLE } from './limits'

export type GridSpec = { columns: string; rows: string; cells: number }

const FOUR_BY_THREE = { columns: '1fr 1fr 1fr 1fr', rows: '1fr 1fr 1fr', cells: 12 }

const TABLE: Record<number, GridSpec> = {
  1:  { columns: '1fr',                 rows: '1fr',          cells: 1 },
  2:  { columns: '1fr 1fr',             rows: '1fr',          cells: 2 },
  3:  { columns: '1fr 1fr 1fr',         rows: '1fr',          cells: 3 },
  4:  { columns: '1fr 1fr',             rows: '1fr 1fr',      cells: 4 },
  5:  { columns: '1fr 1fr 1fr',         rows: '1fr 1fr',      cells: 6 },
  6:  { columns: '1fr 1fr 1fr',         rows: '1fr 1fr',      cells: 6 },
  7:  { columns: '1fr 1fr 1fr',         rows: '1fr 1fr 1fr',  cells: 9 },
  8:  { columns: '1fr 1fr 1fr',         rows: '1fr 1fr 1fr',  cells: 9 },
  9:  { columns: '1fr 1fr 1fr',         rows: '1fr 1fr 1fr',  cells: 9 },
  10: { columns: '1fr 1fr 1fr 1fr 1fr', rows: '1fr 1fr',      cells: 10 },
  11: FOUR_BY_THREE,
  12: FOUR_BY_THREE,
}

export function gridForCount(n: number): GridSpec {
  const clamped = Math.min(MAX_VISIBLE, Math.max(1, n | 0))
  return TABLE[clamped]
}

/** How many tracks a `grid-template-*` string declares. */
export function trackCount(template: string): number {
  const trimmed = template.trim()
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length
}
