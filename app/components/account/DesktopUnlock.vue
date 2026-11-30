<script setup vapor lang="ts">
/**
 * The page a signed-in desktop app opens in the system browser to use a passkey for encrypted
 * chats (docs/desktop-sign-in.md). It has two modes:
 *
 * - Unlock: add the app to encrypted chats. The page needs no session and sends nothing from the
 *   prompt to the server: it asks one passkey for its secret, with a challenge of its own whose
 *   signature it throws away.
 * - Turn on (`handoff` and `passkey` in the query): let the passkey add devices, from the app.
 *   The page needs the session of the app's account. It answers the server's challenge for the
 *   app's hand-off with that passkey alone, takes the hand-off's secret, and seals it with the
 *   passkey's secret (docs/wire.md 12.5.1 in ircord/e2ee).
 *
 * Either way it seals the result to the app's one-time public key and returns it to the app's
 * loopback listener. No secret goes into an address or into storage.
 */
import { useQuery } from '@pinia/colada'
import { passkeysQuery } from '../../queries/passkeys'
import {
  askPasskeySecret,
  HandoffInvalid,
  NoPasskeySecret,
  takeHandoffSecret,
} from '../../utils/passkeys'
import { sealForApp } from '../../utils/e2ee-handoff'
import { handoffCallback, unlockRequest } from '../../../shared/handoff'
import { passkeyCancelled } from '../../../shared/webauthn'

const { t } = useI18n()
const $t = t
const auth = useAuthStore()
const request = unlockRequest(useRoute().query)
const turnOn = request?.turnOn
const state = ref<'ask' | 'working' | 'done' | 'cancelled'>('ask')
const error = ref('')
/**
 * Turning on failed because the passkey gave no output for encrypted chats. A new passkey may
 * give one, so the error links to Add a passkey in a new tab; this page keeps the app's request.
 */
const addAgain = ref(false)
const supported =
  typeof window !== 'undefined' &&
  typeof window.PublicKeyCredential === 'function' &&
  typeof navigator.credentials?.get === 'function'

const passkeyList = useQuery({ ...passkeysQuery, enabled: () => !!turnOn && auth.passkeys })
/** The passkey the app asks to turn on, when it is one of this account's. */
const passkey = computed(() =>
  passkeyList.data.value?.passkeys.find((p) => p.id === turnOn?.passkey),
)
/**
 * The app's account is not this one: this account's list loaded and lacks the passkey it names.
 * Decided only from a loaded list, so a slow server or a failed request never claims it.
 */
const otherAccount = computed(
  () => !!turnOn && passkeyList.status.value === 'success' && !passkey.value,
)
/** The server has passkeys turned off: no hand-off can be taken here. */
const passkeysOff = computed(
  () =>
    !!turnOn &&
    supported &&
    auth.registration.status === 'success' &&
    auth.registration.data?.passkeys !== true,
)
/** Why the server policy or the passkey list could not be read; the page offers to try again. */
const loadError = computed(() => {
  if (!turnOn) return ''
  const failed =
    auth.registration.status === 'error'
      ? auth.registration.error
      : passkeyList.status.value === 'error'
        ? passkeyList.error.value
        : undefined
  return failed ? errorText(failed, (key) => t(key)) : ''
})
function retryLoad() {
  if (auth.registration.status === 'error') void auth.registration.refetch()
  else void passkeyList.refetch()
}
const title = computed(() =>
  turnOn
    ? passkey.value
      ? t('encryption.passkey.confirmTitle', { name: passkey.value.name })
      : t('desktopUnlock.turnOnTitle')
    : t('desktopUnlock.title'),
)

/** Why turning the passkey on failed, by the server's answer to the challenge or the assertion. */
function turnOnErrorText(e: unknown) {
  if (e instanceof NoPasskeySecret)
    return `${t('encryption.passkey.noResult')} ${t('encryption.passkey.noResultHelp')}`
  if (e instanceof HandoffInvalid) return t('desktopUnlock.handoffInvalid')
  const status = errorStatus(e)
  if (status === 404) return t('desktopUnlock.handoffGone')
  if (status === 409) return t('desktopUnlock.challengeExpired')
  if (status === 422) return t('desktopUnlock.wrongPasskey', { name: passkey.value?.name ?? '' })
  return passkeyErrorText(e, (key) => t(key))
}

async function unlock() {
  if (!request) return
  error.value = ''
  addAgain.value = false
  state.value = 'working'
  try {
    let sealed: string
    if (turnOn) {
      const { secret, handoffSecret } = await takeHandoffSecret(turnOn.handoff)
      sealed = await sealForApp(request.unlock, secret, handoffSecret)
    } else {
      sealed = await sealForApp(request.unlock, await askPasskeySecret({ rpId: request.rpId }))
    }
    state.value = 'done'
    location.replace(handoffCallback(request.port, { unlock: sealed }))
  } catch (e) {
    state.value = 'ask'
    if (passkeyCancelled(e)) return
    if (turnOn) {
      error.value = turnOnErrorText(e)
      addAgain.value = e instanceof NoPasskeySecret
    } else
      error.value =
        e instanceof NoPasskeySecret
          ? t('encryption.passkey.noResultHere')
          : passkeyErrorText(e, (key) => t(key))
  }
}
function cancel() {
  if (!request) return
  state.value = 'cancelled'
  location.replace(handoffCallback(request.port, { error: 'cancelled' }))
}
</script>
<template>
  <main
    class="login-screen h-full grid [place-items:safe_center] py-6 px-4 [background:var(--rail)] overflow-y-auto"
  >
    <div
      class="login-card w-[min(420px,_100%)] grid gap-3.5 [justify-items:center] pt-8 pr-7 pb-7 pl-7 rounded-lg bg-background shadow-popover text-center"
      data-desktop-unlock
      :data-desktop-turn-on="turnOn ? '' : undefined"
    >
      <BrandMark class="brand-mark block w-12 h-12 flex-none" />
      <h1 class="text-[22px] font-[700] tracking-[-0.02em]">{{ title }}</h1>
      <p
        v-if="!request"
        class="text-[14px] text-muted-foreground leading-[1.55]"
      >
        {{ $t('desktopUnlock.invalid') }}
      </p>
      <p
        v-else-if="state === 'done'"
        class="text-[14px] text-muted-foreground leading-[1.55]"
        role="status"
      >
        {{ $t('desktopUnlock.done') }}
      </p>
      <p
        v-else-if="state === 'cancelled'"
        class="text-[14px] text-muted-foreground leading-[1.55]"
        role="status"
      >
        {{ $t('desktopUnlock.cancelled') }}
      </p>
      <template v-else>
        <template v-if="turnOn">
          <p class="text-[14px] text-muted-foreground leading-[1.55]">
            {{ $t('desktopUnlock.turnOnBody', { username: auth.account?.username ?? '' }) }}
          </p>
          <div
            class="flex gap-2.5 rounded-md border border-border bg-card px-3 py-2.5 text-[13px] text-left"
            data-encryption-passkey-trade
          >
            <AppIcon
              name="shieldAlert"
              :size="16"
              class="mt-0.5 shrink-0 text-warning"
            />
            <div class="grid gap-1.5">
              <p class="m-0">{{ $t('encryption.passkey.trade') }}</p>
              <p class="m-0 text-muted-foreground">{{ $t('encryption.passkey.help') }}</p>
            </div>
          </div>
        </template>
        <p
          v-else
          class="text-[14px] text-muted-foreground leading-[1.55]"
        >
          {{ $t('desktopUnlock.body') }}
        </p>
        <p class="text-[13px] text-muted-foreground leading-[1.55]">
          {{ $t('desktopSignIn.warning') }}
        </p>
        <p
          v-if="!supported"
          class="text-[13px] text-destructive leading-[1.55]"
          role="alert"
        >
          {{ $t('desktopUnlock.unsupported') }}
        </p>
        <p
          v-else-if="otherAccount"
          class="text-[13px] text-destructive leading-[1.55]"
          role="alert"
          data-desktop-other-account
        >
          {{ $t('desktopUnlock.otherAccount', { username: auth.account?.username ?? '' }) }}
        </p>
        <p
          v-else-if="passkeysOff"
          class="text-[13px] text-destructive leading-[1.55]"
          role="alert"
          data-desktop-passkeys-off
        >
          {{ $t('desktopUnlock.passkeysOff') }}
        </p>
        <template v-else-if="loadError">
          <p
            class="text-[13px] text-destructive leading-[1.55]"
            role="alert"
            data-desktop-load-failed
          >
            {{ loadError }}
          </p>
          <UiButton
            class="w-full"
            variant="secondary"
            @click="retryLoad"
          >
            {{ $t('common.tryAgain') }}
          </UiButton>
        </template>
        <div class="grid gap-2 w-full">
          <UiButton
            class="w-full"
            :disabled="
              state === 'working' || !supported || (!!turnOn && (!passkey || otherAccount))
            "
            @click="unlock"
          >
            {{ turnOn ? $t('encryption.passkey.confirm') : $t('desktopUnlock.action') }}
          </UiButton>
          <UiButton
            class="w-full"
            variant="secondary"
            :disabled="state === 'working'"
            @click="cancel"
          >
            {{ $t('common.cancel') }}
          </UiButton>
        </div>
      </template>
      <UiAlert
        v-if="error"
        as="p"
        variant="destructive"
        presentation="inline"
        role="alert"
      >
        {{ error }}
        <template v-if="addAgain">
          <a
            href="/?settings=add-passkey"
            target="_blank"
            rel="noopener noreferrer"
            class="text-primary underline [text-underline-offset:2px]"
            data-desktop-add-again
            >{{ $t('encryption.passkey.addAgain') }}</a
          >.
        </template>
      </UiAlert>
    </div>
  </main>
</template>
