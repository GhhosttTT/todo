export function preferLatestSnapshot<T extends { revision: number }>(current: T | null, incoming: T): T {
  return current !== null && incoming.revision < current.revision ? current : incoming;
}
