import { defineQueryOptions } from '@pinia/colada'

/** This account's passkeys, for Account settings and for offering "Use a passkey". */
export const passkeysQuery = defineQueryOptions({
  key: ['passkeys'],
  query: () => apiClient().passkeys(),
  staleTime: 30_000,
})
