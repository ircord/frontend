import { useQuery } from '@pinia/colada'
import { passkeysQuery } from '../../queries/passkeys'
import { errorText } from '../../utils/api'

/**
 * What a desktop hand-off page that needs this account's passkeys checks before it offers its
 * action (docs/desktop-sign-in.md): whether this browser can use passkeys, whether the server has
 * them on, and this account's passkey list. `active` is false for a page or mode that needs none
 * of this; the flags then stay false and nothing is fetched.
 */
export function useDesktopPasskeyGate(active: () => boolean) {
  const { t } = useI18n()
  const auth = useAuthStore()
  const supported =
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator.credentials?.get === 'function'

  const passkeyList = useQuery({ ...passkeysQuery, enabled: () => active() && auth.passkeys })
  /** The server has passkeys turned off: no hand-off can be finished here. */
  const passkeysOff = computed(
    () =>
      active() &&
      supported &&
      auth.registration.status === 'success' &&
      auth.registration.data?.passkeys !== true,
  )
  /** The error that stopped the server policy or the passkey list from loading, if any. */
  function loadFailure(): unknown {
    if (auth.registration.status === 'error') return auth.registration.error
    if (passkeyList.status.value === 'error') return passkeyList.error.value
    return undefined
  }
  /** Why the server policy or the passkey list could not be read; the page offers to try again. */
  const loadError = computed(() => {
    if (!active()) return ''
    const failed = loadFailure()
    return failed ? errorText(failed, (key) => t(key)) : ''
  })
  function retryLoad() {
    if (auth.registration.status === 'error') void auth.registration.refetch()
    else void passkeyList.refetch()
  }
  return { supported, passkeyList, passkeysOff, loadError, retryLoad }
}
