import type { LinkKind, Message } from '../types/chat'
import type { LinkFilter } from './link-catalog'
import { hasChannelTag, messageHas, type TaggedConversation } from './search-filter'

/** The channel tag whose channels fill the server-wide Gallery. */
export const GALLERY_TAG = 'gallery'
/** What the Gallery lists from the link catalog: pictures and animated GIFs. */
export const galleryKinds: readonly LinkKind[] = ['image', 'gif']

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
    kinds: [...galleryKinds],
    q: '',
    channelTags: channel ? [] : [GALLERY_TAG],
    includeNsfw: !channel && view.includeNsfw,
  }
}

/** The parts of a conversation that decide whether the Gallery lists it. */
interface GalleryConversation extends TaggedConversation {
  id: string
  inServerViews?: boolean
  channelSettings?: { nsfw?: boolean; tags?: string[] }
}

/**
 * Whether a Gallery lists a channel's posts, as the server selects them: a channel's own
 * Gallery lists only that channel. The server-wide Gallery lists a channel tagged gallery that
 * takes part in server-wide views, an NSFW or unclassified one only with Include NSFW on.
 */
export function galleryListed(
  c: GalleryConversation | undefined,
  view: { conversationId?: string; includeNsfw: boolean },
) {
  if (!c) return false
  if (view.conversationId) return c.id === view.conversationId
  if (!c.inServerViews || !hasChannelTag(c, [GALLERY_TAG])) return false
  return view.includeNsfw || c.channelSettings?.nsfw === false
}

/** Whether a post carries a picture the Gallery may list: an image or GIF link, or upload. */
export const hasPicture = (message: Message) => {
  const kinds = messageHas(message)
  return kinds.has('image') || kinds.has('gif')
}
