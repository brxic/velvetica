import LZString from 'lz-string'
import type { PlannedRoute } from './domain'
import { plannedRouteSchema } from './route-schema'

const compressedPrefix = 'lz1:'

export function readStoredRoutes(storage: Pick<Storage, 'getItem'>, key: string): PlannedRoute[] {
  try {
    const value = storage.getItem(key)
    if (!value) return []
    const json = value.startsWith(compressedPrefix) ? LZString.decompressFromUTF16(value.slice(compressedPrefix.length)) : value
    const items: unknown = JSON.parse(json ?? '[]')
    return Array.isArray(items) ? items.flatMap(item => {
      const parsed = plannedRouteSchema.safeParse(item)
      return parsed.success ? [parsed.data] : []
    }) : []
  } catch { return [] }
}

export function writeStoredRoutes(storage: Pick<Storage, 'setItem'>, key: string, routes: PlannedRoute[]) {
  try {
    storage.setItem(key, compressedPrefix + LZString.compressToUTF16(JSON.stringify(routes)))
    return true
  } catch { return false }
}
