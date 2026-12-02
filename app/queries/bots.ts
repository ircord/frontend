import { defineQueryOptions } from '@pinia/colada'

/** The bots this account manages. Nothing pushes bot links, so mutations refetch it. */
export const botsQuery = defineQueryOptions({
  key: ['bots'],
  query: () => apiClient().bots(),
  staleTime: 10_000,
  refetchOnWindowFocus: true,
})

/** Hand-over offers other accounts made to this account. */
export const botOffersQuery = defineQueryOptions({
  key: ['bots', 'offers'],
  query: () => apiClient().botOffers(),
  staleTime: 10_000,
  refetchOnWindowFocus: true,
})

export const botActivityQuery = defineQueryOptions((botId: string) => ({
  key: ['bots', botId, 'activity'],
  query: () => apiClient().botActivity(botId),
  staleTime: 10_000,
}))

export const administrationBotsQuery = defineQueryOptions({
  key: ['administration', 'bots'],
  query: () => apiClient().administrationBots(),
  staleTime: 10_000,
  refetchOnWindowFocus: true,
})
