import { computed, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { LinkCard, LinkSource } from '../../../shared/types/chat'
import { cardSensitivity } from '../../../shared/utils/link-catalog'
import { linksClassificationOverrides, linkSourceKey } from '../../queries/links'

/**
 * Whether a catalog card (Links, News, Gallery) hides behind a notice: 'nsfw' when a source
 * channel is marked NSFW, 'unknown' while one isn't classified yet, null when it shows (see
 * cardSensitivity). Your Show NSFW content setting for the source's network lifts both.
 * `revealed` is the reveal for this card, reset whenever the reason to hide it changes.
 */
export function useLinkCardSensitivity(card: MaybeRefOrGetter<LinkCard>) {
  const chat = useChatStore()
  const preferences = usePreferencesStore()
  const { revealed, reveal } = useSensitiveReveal(
    () =>
      JSON.stringify([
        toValue(card).identity,
        toValue(card).url,
        toValue(card).sources.map((source) => [
          source.networkId,
          source.conversationId,
          source.messageId,
        ]),
      ]),
    () => toValue(card).sources.map((source) => source.networkId),
  )

  /**
   * Whether a source's channel is NSFW. A current conversation is authoritative only when it
   * belongs to this source's server. Missing classifications stay unknown until the server
   * supplies one.
   */
  function sourceNsfw(source: LinkSource): boolean | undefined {
    const conversation = chat.data?.conversations.find(
      (item) => item.id === source.conversationId && item.networkId === source.networkId,
    )
    const current = conversation?.channelSettings?.nsfw
    if (typeof current === 'boolean') return current
    const key = linkSourceKey(source.networkId, source.conversationId)
    if (linksClassificationOverrides.has(key)) return linksClassificationOverrides.get(key)
    return source.nsfwKnown === true ? source.nsfw : undefined
  }
  const blocked = computed(() =>
    cardSensitivity(
      toValue(card).sources.map((source) => ({
        nsfw: sourceNsfw(source),
        optedIn:
          !!source.networkId &&
          !!chat.data?.networks.some((network) => network.id === source.networkId) &&
          preferences.allowsNsfw(source.networkId),
      })),
    ),
  )
  watch(
    blocked,
    (current, previous) => {
      if (current && current !== previous) revealed.value = false
    },
    { flush: 'sync' },
  )
  return { blocked, revealed, reveal }
}
