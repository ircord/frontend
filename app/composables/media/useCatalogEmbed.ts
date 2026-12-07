import type { Ref } from 'vue'
import type { LinkCard } from '../../../shared/types/chat'

/**
 * The timeline's embed for a catalog card's newest post (the same request and cache), in the
 * catalog's fixed box: an upload previews without link resolution, and previews load only near
 * the card's scroll root. `nearby` false keeps a card from resolving at all.
 */
export function useCatalogEmbed(
  card: () => LinkCard,
  root: Ref<HTMLElement | null>,
  nearby: () => boolean = () => true,
) {
  const attachment = useCatalogAttachment(card)
  // Metadata can arrive ahead of scrolling; actual players use the smaller render zone.
  const { preload, visible } = useEmbedVisibility(root)
  const embed = useEmbed({
    url: () => card().url,
    message: () => {
      const latest = card().sources[0]
      return latest ? { id: latest.messageId, conversationId: latest.conversationId } : undefined
    },
    attachment,
    nearby: () => nearby() && preload.value,
    visible,
    surface: 'catalog',
  })
  return { ...embed, attachment, preload }
}
