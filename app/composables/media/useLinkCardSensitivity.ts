import { computed, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { LinkCard } from '../../../shared/types/chat'
import { linksClassificationOverrides, linkSourceKey } from '../../queries/links'

/**
 * Whether a catalog card (Links, News) hides behind a notice: 'nsfw' when a source channel is
 * marked NSFW, 'unknown' while one isn't classified yet, null when it shows. Your Show NSFW
 * content setting for the source's network lifts both. `revealed` is the reveal for this card,
 * reset whenever the reason to hide it changes.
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

  // A current conversation is authoritative only when it belongs to this source's server.
  // Missing classifications are treated as sensitive until the server supplies one.
  const blocked = computed(() => {
    const sources = toValue(card).sources
    if (!sources.length) return 'unknown'
    let unknown = false
    for (const source of sources) {
      const conversation = chat.data?.conversations.find(
        (item) => item.id === source.conversationId && item.networkId === source.networkId,
      )
      const current = conversation?.channelSettings?.nsfw
      const key = linkSourceKey(source.networkId, source.conversationId)
      const classification =
        typeof current === 'boolean'
          ? current
          : linksClassificationOverrides.has(key)
            ? linksClassificationOverrides.get(key)
            : source.nsfwKnown === true
              ? source.nsfw
              : undefined
      const optedIn =
        !!source.networkId &&
        !!chat.data?.networks.some((network) => network.id === source.networkId) &&
        preferences.allowsNsfw(source.networkId)
      if (optedIn || classification === false) continue
      if (classification === true) return 'nsfw'
      unknown = true
    }
    return unknown ? 'unknown' : null
  })
  watch(
    blocked,
    (current, previous) => {
      if (current && current !== previous) revealed.value = false
    },
    { flush: 'sync' },
  )
  return { blocked, revealed, reveal }
}
