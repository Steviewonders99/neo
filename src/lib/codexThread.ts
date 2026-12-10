const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const ABBREVIATED_ID = /^([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{5,11})(?:…|\.\.\.)$/i

export function codexThreadFromTitle(title: string): string | undefined {
  const [id, threadTitle = ''] = title.toLowerCase().split(' | ', 2)
  if (UUID.test(id)) return id
  const prefix = ABBREVIATED_ID.exec(id)?.[1]
  if (prefix && UUID.test(threadTitle) && threadTitle.startsWith(prefix)) return threadTitle
  return prefix
}
