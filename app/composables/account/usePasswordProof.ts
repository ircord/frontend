import { confirmWithPasskey, type PasswordProof } from '../../utils/passkeys'
import { passkeyCancelled } from '../../../shared/webauthn'

/** Why a passkey step failed, in words: the browser's own errors are not server errors. */
export function passkeyErrorText(error: unknown, t: (key: string) => string) {
  if (error instanceof DOMException) {
    if (error.name === 'InvalidStateError') return t('passkeys.errors.alreadyOnDevice')
    if (error.name === 'SecurityError') return t('passkeys.errors.notThisAddress')
    return t('passkeys.errors.browser')
  }
  return errorText(error, t)
}

/**
 * Asks for the current password, or, when the account has a passkey, offers "Use a passkey" in its
 * place. Resolves with the proof to send, or null when the person cancels either prompt.
 */
export function usePasswordProof() {
  const { ask } = usePrompt()
  const { t } = useI18n()
  return async function prove(request: {
    title: string
    body?: string
    confirm: string
    danger?: boolean
    passkey: boolean
    /** Keep the passkey's secret for encrypted chats, for the page's next step. */
    keepPasskeySecret?: boolean
  }): Promise<PasswordProof | null> {
    let usePasskey = false
    const { passkey, keepPasskeySecret, ...prompt } = request
    const password = await ask({
      ...prompt,
      label: t('account.currentPassword'),
      password: true,
      alternative: passkey
        ? { label: t('passkeys.usePasskey'), choose: () => (usePasskey = true) }
        : undefined,
    })
    if (usePasskey) {
      try {
        return {
          confirmation: await confirmWithPasskey(
            keepPasskeySecret ? useAuthStore().account?.id : undefined,
          ),
        }
      } catch (error) {
        if (passkeyCancelled(error)) return null
        throw error
      }
    }
    return password ? { password } : null
  }
}
