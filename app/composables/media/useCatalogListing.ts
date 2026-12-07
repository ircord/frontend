import { useQuery } from '@pinia/colada'
import { computed, onBeforeUnmount, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { LinkCard } from '../../../shared/types/chat'
import { linkRangeOpen } from '../../../shared/utils/link-catalog'
import {
  linkQueryParams,
  linksClassificationOverrides,
  linksListed,
  linksQuery,
  linksRevision,
  postedIn,
  updateLinkClassifications,
  type LinkFilter,
} from '../../queries/links'
import { useCursorPages } from '../shared/useCursorPages'

/**
 * What a catalog view (Links, News, Gallery) lists, and how it follows its sources: the first
 * page from the cache, older pages on demand, fresh classifications for retained sources, an
 * offer of posts made after the list loaded, and a refresh when a listed post changes or is
 * deleted. `view` names the view's own entries in the shared registry of listed posts.
 */
export function useCatalogListing(options: {
  view: string
  filter: () => LinkFilter
  /** Whether the view lists a channel's posts, as the server selects them (for the offer). */
  listed: (conversationId: string) => boolean
  /** Which posts the offer counts, per channel; every link post by default. */
  posted?: ReadonlyMap<string, number>
  /** False while the view can't ask for anything. */
  enabled?: MaybeRefOrGetter<boolean>
}) {
  const chat = useChatStore()
  const filter = computed(options.filter)
  const first = useQuery(() => ({
    ...linksQuery(filter.value),
    enabled: toValue(options.enabled ?? true),
  }))

  // Retained sources stay gated until a request started after their update succeeds.
  watch(
    [linksRevision, filter],
    async ([revision]) => {
      if (!linksClassificationOverrides.size) return
      try {
        await first.refetch()
        if (!first.error.value && first.data.value)
          updateLinkClassifications(first.data.value, revision)
      } catch {
        // Keep unknown sources gated until a later successful refresh.
      }
    },
    { immediate: true },
  )

  /** Pages after the first, loaded on demand; dropped whenever the listing may have changed. */
  const { items, cursor, loadMore, loadingMore, moreError, reset } = useCursorPages<LinkCard>({
    firstPage: first.data,
    resetOn: [filter, linksRevision],
    itemKey: (card) => card.identity,
    load: async (cursor, signal) => {
      const revision = linksRevision.value
      const page = await apiClient().links(linkQueryParams(filter.value, cursor), signal)
      updateLinkClassifications(page, revision)
      return page
    },
  })

  /**
   * Posts made in the shown channels since the first page loaded: counted when it loads (also
   * from the cache, which then refreshes), so the offer never covers posts already listed.
   */
  const networkOf = (id: string) => chat.data?.conversations.find((c) => c.id === id)?.networkId
  const posted = () => postedIn(filter.value, networkOf, options.listed, options.posted)
  const postedAtLoad = ref(posted())
  watch(
    () => first.data.value,
    () => (postedAtLoad.value = posted()),
  )
  // A range that already ended can't gain new posts, so it never offers them.
  const newPosted = computed(
    () => linkRangeOpen(filter.value.until) && posted() > postedAtLoad.value,
  )
  /** Shows the posts made since the list loaded, from the top. */
  function showNew() {
    reset()
    void first.refetch()
  }

  // The posts this view lists, so the chat store refreshes it when one of them changes. Views
  // stay alive side by side and often list the same posts; each owns its entries.
  watch(
    items,
    (list) =>
      linksListed.set(
        options.view,
        list.flatMap((card) => card.sources.map((source) => source.messageId)),
      ),
    { immediate: true },
  )
  onBeforeUnmount(() => linksListed.release(options.view))

  return { first, items, cursor, loadMore, loadingMore, moreError, newPosted, showNew }
}
