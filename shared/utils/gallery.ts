import type { LinkKind } from '../types/chat'
import type { LinkFilter } from './link-catalog'

/** The channel tag whose channels fill the server-wide Gallery. */
export const GALLERY_TAG = 'gallery'
/** What the Gallery lists from the link catalog: pictures and animated GIFs. */
export const galleryKinds: LinkKind[] = ['image', 'gif']

/**
 * The link catalog request behind the Gallery. With a channel it is that channel's own gallery,
 * whatever its tags. Without one it is the server-wide Gallery: channels tagged gallery that take
 * part in server-wide views, NSFW channels only with Include NSFW on.
 */
export function galleryFilter(view: { conversationId?: string; includeNsfw: boolean }): LinkFilter {
  const channel = view.conversationId
  return {
    conversations: channel ? [channel] : [],
    network: '',
    kinds: galleryKinds,
    q: '',
    channelTags: channel ? [] : [GALLERY_TAG],
    includeNsfw: !channel && view.includeNsfw,
  }
}
