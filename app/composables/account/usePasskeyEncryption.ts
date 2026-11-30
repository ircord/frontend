import { askPasskeySecret, confirmForSecret, NoPasskeySecret } from '../../utils/passkeys'
import { passkeyCancelled, type PasskeySecret } from '../../../shared/webauthn'
import { fromBase64, sameBytes } from '../../../shared/e2ee/codec'
import { PASSKEY_UNLOCK_CANCELLED } from '../../utils/platform'

/**
 * Letting a passkey add devices to encrypted chats (ircord/issues#236), from Settings →
 * Encryption and right after a passkey is added: says what it costs, asks for the passkey's
 * secret, and stores the wrap. Off until the person turns it on for a passkey.
 */
export function usePasskeyEncryption() {
  const e2ee = useE2eeStore()
  const { confirm } = usePrompt()
  const { t } = useI18n()

  /**
   * Whether this device can turn a passkey on: it holds the identity key, in a web browser or in
   * a desktop shell that turns passkeys on through the system browser.
   */
  const canTurnOn = computed(
    () =>
      e2ee.ready && !!e2ee.info.holdsIdentity && (passkeysSupported() || !!e2ee.desktopTurnOn),
  )
  /**
   * In the desktop shell, where a turn-on stands: waiting for the browser (which Cancel stops),
   * then storing after the browser answered.
   */
  const desktopStep = ref<'' | 'browser' | 'storing'>('')
  function cancelDesktop() {
    void e2ee.desktopTurnOn?.cancel().catch(() => {})
  }
  // Closing Settings while the browser waits stops the shell listening for it.
  onScopeDispose(() => {
    if (desktopStep.value === 'browser') cancelDesktop()
  })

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
    if (!passkeysSupported() && e2ee.desktopTurnOn) return turnOnFromDesktop(passkey)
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
        secret = found.secret
        // A passkey that is on already is known by its credential ID; otherwise the one whose
        // last use changed. enablePasskey checks the guess against what the server stores.
        const listed = e2ee.wraps?.passkeys.find((p) =>
          sameBytes(fromBase64(p.credentialId), found.secret!.credentialId),
        )
        if (listed) target = { id: listed.passkeyId, name: listed.name }
        else if (found.passkey) target = found.passkey
        else throw new Error(t('encryption.passkey.whichPasskey'))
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

  /** The desktop shell: the passkey prompt runs in the system browser. */
  async function turnOnFromDesktop(passkey: { id: string; name: string }) {
    desktopStep.value = 'browser'
    try {
      await e2ee.enablePasskeyFromDesktop(passkey.id, () => (desktopStep.value = 'storing'))
      return t('encryption.passkey.turnedOn', { name: passkey.name })
    } catch (error) {
      if (error === PASSKEY_UNLOCK_CANCELLED) return ''
      throw error
    } finally {
      desktopStep.value = ''
    }
  }

  async function turnOff(passkey: { id: string; name: string }) {
    await e2ee.disablePasskey(passkey.id)
    return t('encryption.passkey.turnedOff', { name: passkey.name })
  }

  return { canTurnOn, turnOn, turnOff, desktopStep, cancelDesktop }
}
