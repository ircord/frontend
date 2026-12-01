/**
 * Which way the timeline pages its history, if at all. Pure, so the components only measure.
 *
 * The loaded window has a cap. Once another page would pass it, a page no longer grows the
 * window, it slides it: an older page leaves the present and a newer one returns to it.
 */
export type PageDirection = 'older' | 'newer'

/** Another page would push the loaded window past its cap, so it would slide, not grow. */
export function windowFull(loaded: number, pageSize: number, cap: number) {
  return loaded + pageSize > cap
}

export interface PagingState {
  /** Older history can be requested: there is a cursor and no sync error. */
  canFetchOlder: boolean
  /** Newer history can be requested. */
  canPageNewer: boolean
  /** Loaded rows still hidden above: paging older reveals them without a request. */
  hiddenRows: boolean
  windowFull: boolean
  /** The way the timeline last moved, from any scroll, its own corrections included. */
  pageDirection: PageDirection
}

export interface EdgeState extends PagingState {
  nearTop: boolean
  nearBottom: boolean
  /**
   * The way the reader last scrolled with the wheel, a key or touch, not yet used. A scrollbar
   * drag sets none, so it does not page a sliding window; the present button still does.
   */
  readerDirection?: PageDirection
}

/**
 * Paging for a reader near an edge. `sliding` means the reader's intent was the deciding input
 * and is now used up.
 *
 * When a full window is short enough to reach both edges (a channel of mostly joins and parts),
 * the scroll correction after one page would page straight back, leaving the present and
 * returning forever. Only the reader's own scrolling moves it then.
 */
export function edgePage(state: EdgeState): {
  direction: PageDirection | undefined
  sliding: boolean
} {
  const { nearTop, nearBottom, canPageNewer } = state
  const canPageOlder = state.hiddenRows || state.canFetchOlder
  const sliding = nearTop && nearBottom && !state.hiddenRows && state.windowFull
  const wanted = sliding ? state.readerDirection : state.pageDirection
  let direction: PageDirection | undefined
  if (canPageNewer && nearBottom && (!nearTop || wanted === 'newer')) direction = 'newer'
  else if (canPageOlder && nearTop && (!nearBottom || wanted === 'older')) direction = 'older'
  return { direction, sliding }
}

/**
 * Paging to fill a timeline that is too short to scroll. A full window can't fill any further:
 * another page would only slide it.
 */
export function fillPage(state: PagingState): PageDirection | undefined {
  if (state.pageDirection === 'newer' && state.canPageNewer && !state.windowFull) return 'newer'
  if (
    state.pageDirection === 'older' &&
    (state.hiddenRows || (state.canFetchOlder && !state.windowFull))
  )
    return 'older'
}
