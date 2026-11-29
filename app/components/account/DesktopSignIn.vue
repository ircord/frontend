<script setup vapor lang="ts">
/**
 * The page a desktop app opens in the system browser to sign in there (docs/desktop-sign-in.md).
 * The person confirms, the server issues a one-time code for the app's challenge, and the browser
 * goes to the app's loopback listener with it. The app trades the code for a session of its own.
 * When the app also sends its one-time public key (`unlock`), the page can add the app to
 * encrypted chats: it seals a passkey's secret to that key. A passkey sign-in or confirmation on
 * this page gives the secret with no second prompt.
 */
import { useQuery } from '@pinia/colada'
import { passkeysQuery } from '../../queries/passkeys'
import { handoffCallback, handoffRequest, requestHandoffCode } from '../../../shared/handoff'
import { askPasskeySecret, NoPasskeySecret } from '../../utils/passkeys'
import { takeSecret } from '../../utils/passkey-secret'
import { sealForApp } from '../../utils/e2ee-handoff'
import { fromBase64 } from '../../../shared/e2ee/codec'
import { passkeyCancelled } from '../../../shared/webauthn'

const auth = useAuthStore()
const prove = usePasswordProof()
const { t } = useI18n()
const $t = t
const request = handoffRequest(useRoute().query)
const state = ref<'ask' | 'working' | 'unlock-failed' | 'done' | 'cancelled'>('ask')
const error = ref('')
const passkeyList = useQuery({ ...passkeysQuery, enabled: () => auth.passkeys })
const hasPasskey = computed(() => auth.passkeys && !!passkeyList.data.value?.passkeys.length)
/** The app asked to be added to encrypted chats, and one of the account's passkeys can. */
const canUnlock = computed(
  () =>
    !!request?.unlock &&
    auth.passkeys &&
    !!passkeyList.data.value?.passkeys.some((p) => p.encryption),
)
const alsoUnlock = ref(true)
/** The one-time code, kept while the person decides about encrypted chats. */
let code = ''

/** The passkey's secret sealed to the app, or '' when no passkey can add devices. */
async function sealedSecret() {
  const wraps = await apiClient()
    .e2eePasskeyWraps()
    .catch(() => undefined)
  if (!wraps?.passkeys.length) return ''
  const ids = wraps.passkeys.map((p) => fromBase64(p.credentialId))
  const secret =
    takeSecret(auth.account?.id, ids) ??
    (await askPasskeySecret({ rpId: wraps.rpId, credentialIds: ids }))
  return sealForApp(request!.unlock!, secret)
}

function finish(unlock = '') {
  if (!request) return
  state.value = 'done'
  location.replace(handoffCallback(request.port, { code, ...(unlock && { unlock }) }))
}

async function addApp() {
  state.value = 'working'
  error.value = ''
  try {
    finish(await sealedSecret())
  } catch (e) {
    state.value = 'unlock-failed'
    if (passkeyCancelled(e)) return
    error.value = t('desktopSignIn.unlockFailed', {
      reason:
        e instanceof NoPasskeySecret
          ? t('encryption.passkey.noResultHere')
          : passkeyErrorText(e, (key) => t(key)),
    })
  }
}

async function approve() {
  if (!request) return
  error.value = ''
  state.value = 'working'
  try {
    const { challenge } = request
    const result = await requestHandoffCode(
      (proof) => apiClient().startHandoff({ challenge, ...proof }),
      () =>
        prove({
          title: t('desktopSignIn.proveTitle'),
          body: t('desktopSignIn.proveBody'),
          confirm: t('desktopSignIn.approve'),
          passkey: hasPasskey.value,
          keepPasskeySecret: canUnlock.value && alsoUnlock.value,
        }),
      errorStatus,
    )
    if (!result) {
      state.value = 'ask'
      return
    }
    code = result.code
  } catch (e) {
    state.value = 'ask'
    error.value = passkeyErrorText(e, (key) => t(key))
    return
  }
  if (canUnlock.value && alsoUnlock.value) await addApp()
  else finish()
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
    >
      <BrandMark class="brand-mark block w-12 h-12 flex-none" />
      <h1 class="text-[22px] font-[700] tracking-[-0.02em]">{{ $t('desktopSignIn.title') }}</h1>
      <template v-if="!request">
        <p class="text-[14px] text-muted-foreground leading-[1.55]">
          {{ $t('desktopSignIn.invalid') }}
        </p>
      </template>
      <template v-else-if="state === 'done'">
        <p
          class="text-[14px] text-muted-foreground leading-[1.55]"
          role="status"
        >
          {{ $t('desktopSignIn.done') }}
        </p>
      </template>
      <template v-else-if="state === 'cancelled'">
        <p
          class="text-[14px] text-muted-foreground leading-[1.55]"
          role="status"
        >
          {{ $t('desktopSignIn.cancelled') }}
        </p>
      </template>
      <template v-else-if="state === 'unlock-failed'">
        <div class="grid gap-2 w-full">
          <UiButton
            class="w-full"
            data-desktop-retry-unlock
            @click="addApp"
          >
            {{ $t('desktopSignIn.retryUnlock') }}
          </UiButton>
          <UiButton
            class="w-full"
            variant="secondary"
            data-desktop-continue-without
            @click="finish()"
          >
            {{ $t('desktopSignIn.continueWithout') }}
          </UiButton>
        </div>
      </template>
      <template v-else>
        <p class="text-[14px] text-muted-foreground leading-[1.55]">
          {{ $t('desktopSignIn.body', { username: auth.account?.username ?? '' }) }}
        </p>
        <p class="text-[13px] text-muted-foreground leading-[1.55]">
          {{ $t('desktopSignIn.warning') }}
        </p>
        <label
          v-if="canUnlock"
          class="flex items-center gap-2 text-[13px] text-body text-left"
          data-desktop-unlock-option
          ><UiCheckbox
            v-model="alsoUnlock"
            :disabled="state === 'working'"
          />{{ $t('desktopSignIn.unlockOption') }}</label
        >
        <div class="grid gap-2 w-full">
          <UiButton
            class="w-full"
            :disabled="state === 'working'"
            @click="approve"
          >
            {{ $t('desktopSignIn.approve') }}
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
      </UiAlert>
    </div>
  </main>
</template>
