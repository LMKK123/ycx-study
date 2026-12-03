import { useSyncExternalStore } from 'react'
import { collectionCatalogSnapshot, subscribeCollectionCatalog } from '../lib/collectionCatalogRegistry'
export function useCollectionCatalog() {
  return useSyncExternalStore(subscribeCollectionCatalog, collectionCatalogSnapshot)
}
