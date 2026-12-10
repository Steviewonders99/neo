import { describe, expect, it } from 'vitest'
import { codexThreadFromTitle } from './codexThread'

describe('codexThreadFromTitle', () => {
  const prefix = '550e8400-e29b-41d4-a716-44665'
  const id = `${prefix}5440000`

  it('captures the full ID of an unnamed thread', () => {
    expect(codexThreadFromTitle(`${prefix}... | ${id}`)).toBe(id)
    expect(codexThreadFromTitle(id)).toBe(id)
  })

  it('keeps an ID prefix if a named thread has no full ID in its title', () => {
    expect(codexThreadFromTitle(`${prefix}... | Fix timeout`)).toBe(prefix)
  })

  it('ignores titles without a thread ID', () => {
    expect(codexThreadFromTitle('Fix timeout')).toBeUndefined()
    expect(codexThreadFromTitle(`Fix timeout | ${id}`)).toBeUndefined()
  })
})
