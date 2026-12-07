import type { LinkSource } from '../../../shared/types/chat'

/**
 * How catalog cards (Links, News, Gallery) name a post's origin: its channel, its network and
 * who posted it, with a neutral word when one of them is no longer known.
 */
export function useLinkSourceLabels() {
  const chat = useChatStore()
  const { t } = useI18n()
  const conversation = (id: string) => chat.data?.conversations.find((c) => c.id === id)
  const networkName = (id: string) =>
    chat.data?.networks.find((n) => n.id === id)?.name ?? t('mediaUi.linkCatalog.unknownNetwork')
  /** “#general”, or a closed channel. */
  const place = (s: LinkSource) => {
    const c = conversation(s.conversationId)
    return c ? `#${c.name}` : t('mediaUi.linkCatalog.closedChannel')
  }
  const author = (s: LinkSource) =>
    chat.member(s.senderId, s.networkId)?.displayName ||
    chat.member(s.senderId, s.networkId)?.nick ||
    t('mediaUi.linkCatalog.unknownAuthor')
  return { conversation, networkName, place, author }
}
