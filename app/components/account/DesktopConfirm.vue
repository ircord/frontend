<script setup vapor lang="ts">
/**
 * The page a signed-in desktop app opens in the system browser to confirm with a passkey, in
 * place of the current password (docs/desktop-sign-in.md). The app cannot use passkeys, and a
 * confirmation belongs to the session that made it, so the app starts a confirmation hand-off
 * over its own session. This page, signed in to the same account, confirms with a passkey as
 * Settings does and spends that confirmation to complete the hand-off. The app then collects a
 * confirmation of its own session. Nothing secret goes into an address.
 */
import { confirmWithPasskey } from '../../utils/passkeys'
import { confirmRequest, handoffCallback } from '../../../shared/handoff'
import { passkeyCancelled } from '../../../shared/webauthn'

const { t } = useI18n()
const $t = t
const auth = useAuthStore()
const request = confirmRequest(useRoute().query)
const state = ref<'ask' | 'working' | 'done' | 'cancelled'>('ask')
const error = ref('')
/**
 * The hand-off cannot be completed any more: it expired, was used, or is not this account's.
 * Another try would ask for the passkey only to fail the same way, so only Cancel stays.
 */
const gone = ref(false)
const username = computed(() => auth.account?.username ?? '')

const { supported, passkeyList, passkeysOff, loadError, retryLoad } = useDesktopPasskeyGate(
  () => !!request,
)
/**
 * This account has no passkeys. The server starts a hand-off only for an account with one, so
 * this is most likely not the app's account. Decided only from a loaded list, so a slow server
 * never claims it.
 */
const noPasskeys = computed(
  () => passkeyList.status.value === 'success' && !passkeyList.data.value?.passkeys.length,
)
const ready = computed(
  () =>
    supported &&
    passkeyList.status.value === 'success' &&
    !noPasskeys.value &&
    !passkeysOff.value &&
    !loadError.value &&
    !gone.value,
)

/** Why the server refused to complete the hand-off with this browser's confirmation. */
function completeErrorText(e: unknown) {
  const status = errorStatus(e)
  if (status === 404) {
    gone.value = true
    return t('desktopConfirm.handoffGone')
  }
  if (status === 403) return t('desktopConfirm.confirmationExpired')
  return errorText(e, (key) => t(key))
}

async function confirm() {
  if (!request || !ready.value) return
  error.value = ''
  state.value = 'working'
  let confirmation: string
  try {
    confirmation = await confirmWithPasskey()
  } catch (e) {
    state.value = 'ask'
    if (!passkeyCancelled(e)) error.value = passkeyErrorText(e, (key) => t(key))
    return
  }
  try {
    await apiClient().completeConfirmHandoff(request.handoff, { confirmation })
  } catch (e) {
    state.value = 'ask'
    error.value = completeErrorText(e)
    return
  }
  state.value = 'done'
  location.replace(handoffCallback(request.port, { confirmed: true }))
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
      data-desktop-confirm
      :data-action="request?.action"
    >
      <BrandMark class="brand-mark block w-12 h-12 flex-none" />
      <h1 class="text-[22px] font-[700] tracking-[-0.02em]">{{ $t('desktopConfirm.title') }}</h1>
      <p
        v-if="!request"
        class="text-[14px] text-muted-foreground leading-[1.55]"
      >
        {{ $t('desktopConfirm.invalid') }}
      </p>
      <p
        v-else-if="state === 'done'"
        class="text-[14px] text-muted-foreground leading-[1.55]"
        role="status"
      >
        {{ $t('desktopConfirm.done') }}
      </p>
      <p
        v-else-if="state === 'cancelled'"
        class="text-[14px] text-muted-foreground leading-[1.55]"
        role="status"
      >
        {{ $t('desktopConfirm.cancelled') }}
      </p>
      <template v-else>
        <!-- An account without passkeys is most likely not the app's, so the page does not say
             that the app acts on "your account" here. -->
        <p
          v-if="!noPasskeys"
          class="text-[14px] text-muted-foreground leading-[1.55]"
          data-desktop-confirm-body
        >
          {{ $t(`desktopConfirm.body.${request.action}`, { username }) }}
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
          v-else-if="passkeysOff"
          class="text-[13px] text-destructive leading-[1.55]"
          role="alert"
          data-desktop-passkeys-off
        >
          {{ $t('desktopConfirm.passkeysOff') }}
        </p>
        <p
          v-else-if="noPasskeys"
          class="text-[13px] text-destructive leading-[1.55]"
          role="alert"
          data-desktop-other-account
        >
          {{ $t('desktopConfirm.noPasskeys', { username }) }}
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
            :variant="request.action === 'delete-account' ? 'destructive' : undefined"
            :disabled="state === 'working' || !ready"
            data-desktop-confirm-action
            @click="confirm"
          >
            {{ $t('desktopConfirm.action') }}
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
