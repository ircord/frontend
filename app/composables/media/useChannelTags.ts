import { useQuery } from '@pinia/colada'
import type { MaybeRefOrGetter } from 'vue'
import { channelTagLabel } from '../../../shared/utils/channel-tags'
import { channelTagsQuery } from '../../queries/links'

/**
 * A channel tag's name: owner tags show the name their server owner gave them, built-in tags are
 * translated, and a tag the server's list doesn't name shows its ID. The names come from
 * GET /api/v1/channel-tags; `enabled` false only reads a list another view already loaded.
 */
export function useChannelTagName(enabled: MaybeRefOrGetter<boolean> = true) {
  const { t, te } = useI18n()
  const query = useQuery(() => ({ ...channelTagsQuery, enabled: toValue(enabled) }))
  return (id: string) =>
    channelTagLabel(id, query.data.value?.tags, (tag) =>
      te(`channelTags.names.${tag}`) ? t(`channelTags.names.${tag}`) : undefined,
    )
}

/**
 * The server's channel tags (GET /api/v1/channel-tags) with your joined channels that have
 * each one, and their names. `enabled` false skips the request where no tag filter is offered.
 */
export function useChannelTags(enabled: MaybeRefOrGetter<boolean> = true) {
  const tagName = useChannelTagName(enabled)
  const query = useQuery(() => ({ ...channelTagsQuery, enabled: toValue(enabled) }))
  const tags = computed(() => query.data.value?.tags ?? [])
  /** Your joined channels with one of these tags. */
  const channelsWith = (ids: readonly string[]) =>
    new Set(tags.value.filter((tag) => ids.includes(tag.id)).flatMap((tag) => tag.conversationIds))
  return { query, tags, tagName, channelsWith }
}
