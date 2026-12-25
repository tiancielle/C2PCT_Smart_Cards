import { useSyncExternalStore } from 'react'

const subscribe = () => () => {}

/**
 * false during server rendering and the first client (hydration) render,
 * true afterwards. Lets pages wait for persisted client stores (localStorage)
 * without calling setState inside an effect.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false)
}
