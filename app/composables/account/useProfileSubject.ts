import type { BotAccount, Member, ProfileUpdate } from '../../../shared/types/chat'

/**
 * Whose profile the Settings profile editors change: your own on one server, or the profile of a
 * bot you manage. The editors read and write only through this, so one form serves both.
 */
export interface ProfileSubject {
  /** For element ids and :key: the network id for yourself, `bot-<id>` for a bot. */
  key: string
  member: Ref<Member | undefined>
  /** Shown while no profile name is set. */
  fallbackNick: Ref<string | undefined>
  fallbackRealname: Ref<string | undefined>
  /** The server's name for "Profile for {server}"; a bot's profile has no server heading. */
  serverName: Ref<string | undefined>
  load: () => Promise<Member>
  save: (input: ProfileUpdate) => Promise<Member>
  upload: (file: File) => Promise<{ url: string }>
}

export function useOwnProfileSubject(networkId: string): ProfileSubject {
  const chat = useChatStore()
  const network = computed(() => chat.data?.networks.find((item) => item.id === networkId))
  return {
    key: networkId,
    member: computed(() => chat.selfFor(networkId)),
    fallbackNick: computed(() => network.value?.nick),
    fallbackRealname: computed(() => network.value?.realname),
    serverName: computed(() => network.value?.name),
    load: () => chat.loadNetworkProfile(networkId),
    save: (input) => chat.networkProfile.mutateAsync({ id: networkId, input }),
    upload: (file) => apiClient().upload(file, networkId),
  }
}

/** The profile of a bot the signed-in account manages. Each load and save replaces it. */
export function useBotProfileSubject(bot: Ref<BotAccount>): ProfileSubject {
  const member = ref<Member | undefined>(bot.value.profile)
  // The list refetches after changes; a profile that arrives with it is newer than the copy held.
  watch(
    () => bot.value.profile,
    (profile) => {
      if (profile) member.value = profile
    },
  )
  return {
    key: `bot-${bot.value.id}`,
    member,
    fallbackNick: computed(() => bot.value.username),
    fallbackRealname: computed(() => undefined),
    serverName: computed(() => undefined),
    load: async () => (member.value = await apiClient().botProfile(bot.value.id)),
    save: async (input) => (member.value = await apiClient().updateBotProfile(bot.value.id, input)),
    upload: (file) => {
      const networkId = bot.value.networkId
      if (!networkId) throw new Error('This bot has no connection to the server.')
      return apiClient().uploadForBot(bot.value.id, file, networkId)
    },
  }
}
