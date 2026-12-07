import { useQueryCache } from '@pinia/colada'
import type { Attachment, LinkCard, MessagePage } from '../../../shared/types/chat'
import { messagesQuery } from '../../queries/chat'
import {
  attachmentMediaAsset,
  messageAttachments,
  publicMediaURL,
} from '../../../shared/utils/link-media'

/**
 * The upload a catalog card points to, so its preview needs no link resolution: the newest
 * post's attachment when that message is loaded, otherwise the file named by an IRCord upload
 * address (/files/…/name).
 */
export function useCatalogAttachment(card: () => LinkCard) {
  const queryCache = useQueryCache()
  return computed<Attachment | undefined>(() => {
    const src = card().sources[0]
    if (src) {
      const page = queryCache.getQueryData<MessagePage>(messagesQuery(src.conversationId).key)
      const msg = page?.items.find((item) => item.id === src.messageId)
      if (msg) {
        const target = publicMediaURL(card().url)
        const found = messageAttachments(msg).find(
          (item) => publicMediaURL(item.url) === target || item.url === card().url,
        )
        if (found) return found
      }
    }
    try {
      const parsed = new URL(card().url)
      const match = parsed.pathname.match(/\/files\/[0-9a-f]{32}\/[0-9a-f]{48}\/([^/?#]+)$/i)
      if (match?.[1]) {
        const name = decodeURIComponent(match[1])
        const asset = attachmentMediaAsset(
          { alt: '', name, url: card().url, width: 0, height: 0 },
          window.location.href,
        )
        if (asset) {
          return {
            alt: '',
            name,
            url: asset.url,
            contentType: asset.contentType,
            width: 0,
            height: 0,
          }
        }
      }
    } catch {
      // Ignore malformed URLs.
    }
    return undefined
  })
}
