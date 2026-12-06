import { useQuery } from '@pinia/colada'
import type { MaybeRefOrGetter } from 'vue'
import { channelTagsQuery } from '../../queries/links'

/** A channel tag's name: built-in tags are translated, other tags show their ID. */
export function useChannelTagName() {
  const { t, te } = useI18n()
  return (id: string) => (te(`channelTags.names.${id}`) ? t(`channelTags.names.${id}`) : id)
}

/**
 * The server's channel tags (GET /api/v1/channel-tags) with your joined channels that have
 * each one, and their names. `enabled` false skips the request where no tag filter is offered.
 */
export function useChannelTags(enabled: MaybeRefOrGetter<boolean> = true) {
  const tagName = useChannelTagName()
  const query = useQuery(() => ({ ...channelTagsQuery, enabled: toValue(enabled) }))
  const tags = computed(() => query.data.value?.tags ?? [])
  /** Your joined channels with one of these tags. */
  const channelsWith = (ids: readonly string[]) =>
    new Set(tags.value.filter((tag) => ids.includes(tag.id)).flatMap((tag) => tag.conversationIds))
  return { query, tags, tagName, channelsWith }
}
