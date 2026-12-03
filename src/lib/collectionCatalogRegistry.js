let entries = []
const listeners = new Set()
export const collectionCatalogSnapshot = () => entries
export const subscribeCollectionCatalog = listener => { listeners.add(listener); return () => listeners.delete(listener) }
export function setCollectionCatalog(next) {
  entries = next
  for (const listener of listeners) listener()
}
