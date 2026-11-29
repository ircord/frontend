import { askPasskeySecret, confirmForSecret, NoPasskeySecret } from '../../utils/passkeys'
import { passkeyCancelled, type PasskeySecret } from '../../../shared/webauthn'

/**
 * Letting a passkey add devices to encrypted chats (ircord/issues#236), from Settings →
 * Encryption and right after a passkey is added: says what it costs, asks for the passkey's
 * secret, and stores the wrap. Off until the person turns it on for a passkey.
 */
export function usePasskeyEncryption() {
  const e2ee = useE2eeStore()
  const { confirm } = usePrompt()
  const { t } = useI18n()

  /** Whether this device can turn a passkey on: it holds the identity key, in a web browser. */
  const canTurnOn = computed(() => e2ee.ready && !!e2ee.info.holdsIdentity && passkeysSupported())

  /**
   * Turns `passkey` on. `given` is what the passkey's creation already returned: its secret, or
   * at least its credential ID so the prompt asks for that passkey alone. Resolves with the
   * message to show, or '' when the person declined or closed the prompt. Throws a readable Error.
   */
  async function turnOn(
    passkey: { id: string; name: string },
    given: { secret?: PasskeySecret; credentialId?: Uint8Array } = {},
  ) {
    const ok = await confirm({
      title: t('encryption.passkey.confirmTitle', { name: passkey.name }),
      body: t('encryption.passkey.trade'),
      confirm: t('encryption.passkey.confirm'),
    })
    if (!ok) return ''
    try {
      let secret = given.secret
      let target = passkey
      if (!secret && given.credentialId) {
        if (!e2ee.wraps) await e2ee.refreshWraps()
        secret = await askPasskeySecret({
          rpId: e2ee.wraps?.rpId,
          credentialIds: [given.credentialId],
        })
      }
      if (!secret) {
        const found = await confirmForSecret()
        if (!found.secret) throw new NoPasskeySecret()
        if (!found.passkey) throw new Error(t('encryption.passkey.whichPasskey'))
        secret = found.secret
        target = found.passkey
      }
      await e2ee.enablePasskey(target.id, secret)
      return target.id === passkey.id
        ? t('encryption.passkey.turnedOn', { name: passkey.name })
        : t('encryption.passkey.turnedOnOther', { name: target.name })
    } catch (error) {
      if (passkeyCancelled(error)) return ''
      if (error instanceof NoPasskeySecret)
        throw new Error(
          `${t('encryption.passkey.noResult')} ${t('encryption.passkey.noResultHelp')}`,
          { cause: error },
        )
      throw error
    }
  }

  async function turnOff(passkey: { id: string; name: string }) {
    await e2ee.disablePasskey(passkey.id)
    return t('encryption.passkey.turnedOff', { name: passkey.name })
  }

  return { canTurnOn, turnOn, turnOff }
}
