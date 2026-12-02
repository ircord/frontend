<script setup vapor lang="ts">
/**
 * The page a signed-in desktop app opens in the system browser to confirm with a passkey, in
 * place of the current password (docs/desktop-sign-in.md). The app cannot use passkeys, and a
 * confirmation belongs to the session that made it, so the app starts a confirmation hand-off
 * over its own session. This page, signed in to the same account, confirms with a passkey as
 * Settings does and spends that confirmation to complete the hand-off. The app then collects a
 * confirmation of its own session, which the server accepts only for the hand-off's action.
 *
 * The server stores that action when the app starts the hand-off. The page reads it before the
 * passkey prompt and shows it; the `action` in the app's link only has to agree with it.
 * Nothing secret goes into an address.
 */
import { useQuery } from '@pinia/colada'
import { confirmWithPasskey } from '../../utils/passkeys'
import { confirmRequest, handoffCallback } from '../../../shared/handoff'
import { passkeyCancelled } from '../../../shared/webauthn'

const { t } = useI18n()
const $t = t
const auth = useAuthStore()
const request = confirmRequest(useRoute().query)
const state = ref<'ask' | 'working' | 'done' | 'cancelled'>('ask')
const error = ref('')
/** The complete route answered 404: the hand-off expired, was used, or is not this account's. */
const completeGone = ref(false)
const username = computed(() => auth.account?.username ?? '')

const {
  supported,
  passkeyList,
  passkeysOff,
  loadError: gateError,
  retryLoad: retryGate,
} = useDesktopPasskeyGate(() => !!request)

/** The hand-off as the server stores it: the action the app started it for. */
const handoff = useQuery({
  key: () => ['confirm-handoff', request?.handoff ?? ''],
  query: () => apiClient().confirmHandoff(request!.handoff),
  enabled: () => !!request && auth.passkeys,
  refetchOnWindowFocus: false,
})
/** The action to show: the server's, never the link's. */
const action = computed(() => handoff.data.value?.action)
/** The read route answered 404: expired, used, another account's, or passkeys are off. */
const handoffGone = computed(
  () => handoff.status.value === 'error' && errorStatus(handoff.error.value) === 404,
)
/**
 * The hand-off cannot be completed any more. Another try would ask for the passkey only to fail
 * the same way, so only Cancel stays.
 */
const gone = computed(() => completeGone.value || handoffGone.value)
/** The app's link names another action than the one the hand-off was started for. */
const mismatch = computed(() => !!action.value && action.value !== request?.action)
const loadError = computed(() => {
  if (gateError.value) return gateError.value
  if (handoff.status.value !== 'error' || handoffGone.value) return ''
  return errorText(handoff.error.value, (key) => t(key))
})
function retryLoad() {
  if (gateError.value) retryGate()
  else void handoff.refetch()
}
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
    handoff.status.value === 'success' &&
    !noPasskeys.value &&
    !passkeysOff.value &&
    !loadError.value &&
    !gone.value &&
    !mismatch.value,
)

/** Why the server refused to complete the hand-off with this browser's confirmation. */
function completeErrorText(e: unknown) {
  const status = errorStatus(e)
  if (status === 404) {
    completeGone.value = true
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
      :data-action="action"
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
        <!-- The action comes from the server. An account without passkeys is most likely not the
             app's, so the page does not say that the app acts on "your account" there. -->
        <p
          v-if="action && !mismatch && !noPasskeys"
          class="text-[14px] text-muted-foreground leading-[1.55]"
          data-desktop-confirm-body
        >
          {{ $t(`desktopConfirm.body.${action}`, { username }) }}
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
        <p
          v-else-if="handoffGone"
          class="text-[13px] text-destructive leading-[1.55]"
          role="alert"
          data-desktop-handoff-gone
        >
          {{ $t('desktopConfirm.handoffGone') }}
        </p>
        <p
          v-else-if="mismatch"
          class="text-[13px] text-destructive leading-[1.55]"
          role="alert"
          data-desktop-action-mismatch
        >
          {{ $t('desktopConfirm.actionMismatch') }}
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
            :variant="
              action === 'delete-account' || action === 'bot-delete' ? 'destructive' : undefined
            "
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
