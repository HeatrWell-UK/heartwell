'use client'

import { useSyncExternalStore } from 'react'
import { createLocalStore } from './store'
import { addViewed, parseViewed } from './viewed-model'

const EMPTY: string[] = []
const viewedStore = createLocalStore('hw-viewed-v1', parseViewed, EMPTY)

export function rememberViewed(slug: string): void {
  if (viewedStore.get()[0] === slug) return
  viewedStore.set(addViewed(viewedStore.get(), slug))
}

export function useViewed(): string[] {
  return useSyncExternalStore(viewedStore.subscribe, viewedStore.get, viewedStore.getServer)
}
