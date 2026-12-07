import type { LinkKind } from '../types/chat'
import type { LinkFilter } from './link-catalog'
import { hasChannelTag, type TaggedConversation } from './search-filter'

/** The built-in channel tag whose channels feed News. Its operators curate what it lists. */
export const NEWS_TAG = 'news'

/**
 * What News lists: pages, videos, audio and YouTube links. Images and GIFs belong to the
 * Gallery, so a news channel's memes and photos stay out of the feed.
 */
export const newsKinds: LinkKind[] = ['link', 'video', 'audio', 'youtube']

/** The parts of a conversation that decide whether it feeds News. */
interface NewsConversation extends TaggedConversation {
  inServerViews?: boolean
  channelSettings?: { nsfw?: boolean; tags?: string[] }
}

/** A joined channel (not a party) whose operators tagged it News. */
export const isNewsChannel = (c: NewsConversation | undefined) => hasChannelTag(c, [NEWS_TAG])

/** Your news channels, for the navigation entries and the channel filter. */
export const newsChannels = <T extends NewsConversation>(conversations: readonly T[]) =>
  conversations.filter(isNewsChannel)

export interface NewsView {
  /** Chosen channels; none is the server-wide feed. */
  conversations: string[]
  network: string
  q: string
  host?: string
  /** The server-wide feed's Include NSFW switch. Chosen channels list every post you hold. */
  includeNsfw: boolean
}

/**
 * The link catalog request behind News: the `news` channel tag and its kinds. Without chosen
 * channels it is the server-wide feed (scope=server, NSFW left out until included); with them,
 * those channels' own feeds.
 */
export function newsFilter(view: NewsView): LinkFilter {
  const server = !view.conversations.length
  return {
    conversations: view.conversations,
    network: server ? view.network : '',
    kinds: newsKinds,
    q: view.q,
    host: view.host ?? '',
    channelTags: [NEWS_TAG],
    includeNsfw: server && view.includeNsfw,
  }
}

/**
 * The channels a story's posts came from, newest first, once each. A channel is its network and
 * conversation, so same-named channels on two networks stay apart; their labels then carry the
 * network (`onNetwork`).
 */
export function sourcePlaces<S extends { networkId: string; conversationId: string }>(
  sources: readonly S[],
  label: (source: S) => string,
  onNetwork: (source: S, label: string) => string,
) {
  const channels = new Map<string, S>()
  for (const source of sources) {
    const key = JSON.stringify([source.networkId, source.conversationId])
    if (!channels.has(key)) channels.set(key, source)
  }
  const unique = [...channels.values()]
  const labels = unique.map(label)
  return unique.map((source, i) =>
    labels.indexOf(labels[i]!) !== labels.lastIndexOf(labels[i]!)
      ? onNetwork(source, labels[i]!)
      : labels[i]!,
  )
}

/**
 * Whether the feed lists a conversation's new posts, as the server selects them: a news
 * channel, and in the server-wide feed one that takes part in server-wide views and is not
 * NSFW unless Include NSFW is on.
 */
export function newsListed(
  c: NewsConversation | undefined,
  view: Pick<NewsView, 'conversations' | 'includeNsfw'>,
) {
  if (!c || !isNewsChannel(c)) return false
  if (view.conversations.length) return true
  return !!c.inServerViews && (view.includeNsfw || c.channelSettings?.nsfw === false)
}
