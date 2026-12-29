import { atom } from 'nanostores'

import type { LayoutNode } from './model'

export function findSplitWeights(node: LayoutNode, splitId: string): number[] | null {
  if (node.type !== 'split') {
    return null
  }

  if (node.id === splitId) {
    return node.weights
  }

  for (const child of node.children) {
    const hit = findSplitWeights(child, splitId)

    if (hit) {
      return hit
    }
  }

  return null
}

/**
 * INSTANTIABLE (design/multi-instance-panetree.md M2): `createViewSplitsStore()` builds one
 * independent in-memory view-split-weight map. `defaultViewSplitsStore` is the one Chats has always
 * used; every name below it is a thin delegate, so every existing importer keeps working unchanged.
 * A second pane-tree instance passes its OWN `createViewSplitsStore()` result as
 * `PaneTreeStoreOptions.viewSplits` to keep its view-split memory independent of Chats'.
 */
export function createViewSplitsStore() {
  /** Weights of the splits a view draws that the saved tree does not hold (`LayoutTreeRoot`'s `view`,
   *  e.g. the phone's terminal under the chat): their dividers resize in memory, never into the saved
   *  arrangement. */
  const $viewSplitWeights = atom<ReadonlyMap<string, number[]>>(new Map())

  /** Keeps `weights` in memory when `splitId` is a view's: absent from the saved `tree`, or saved at
   *  another length (a wrong-length list would make the loader reject the whole saved layout). */
  function keptAsViewSplit(tree: LayoutNode, splitId: string, weights: number[]): boolean {
    if (findSplitWeights(tree, splitId)?.length === weights.length) {
      return false
    }

    $viewSplitWeights.set(new Map($viewSplitWeights.get()).set(splitId, weights))

    return true
  }

  return { $viewSplitWeights, keptAsViewSplit }
}

export type ViewSplitsStore = ReturnType<typeof createViewSplitsStore>

export const defaultViewSplitsStore = createViewSplitsStore()

export const $viewSplitWeights = defaultViewSplitsStore.$viewSplitWeights
export const keptAsViewSplit = defaultViewSplitsStore.keptAsViewSplit
