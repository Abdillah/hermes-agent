import { useStore } from '@nanostores/react'

import { useTouchTitlebar } from '@/app/shell/use-touch-titlebar'
import { matchesQuery } from '@/hooks/use-media-query'
import { hostHas } from '@/lib/host-capabilities'
import { TOUCH_POINTER_QUERY } from '@/lib/touch-interaction'

import { $narrowViewport } from '../store'
import { usePaneTree } from '../store-context'

/** A narrow touch window swaps a chat zone's tab strip for the compact picker.
 *  The identity chip belongs in that picker's place: no tab face is rendered
 *  there, so the chip must stay visible instead of being merged into a tab. */
export function useCompactChatTabs(): boolean {
  const paneTree = usePaneTree()
  const touchTitlebar = useTouchTitlebar()
  const narrow = useStore(paneTree.$narrowViewport)

  return touchTitlebar && narrow
}

/** The same answer outside React (menu construction, event-time reads). `$narrowViewport` is
 *  synced from the same two global sources ($shellChoice/$widthClass) in every instance, so
 *  reading the default instance's copy here is equivalent to reading any other instance's. */
export function compactChatTabsNow(): boolean {
  return hostHas('touchSizedControls') && matchesQuery(TOUCH_POINTER_QUERY) && $narrowViewport.get()
}
