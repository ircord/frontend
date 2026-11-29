<script setup vapor lang="ts">
/**
 * The page a signed-in desktop app opens in the system browser to add itself to encrypted chats
 * with a passkey (docs/desktop-sign-in.md). It needs no session and sends nothing from the
 * prompt to the server: it asks one passkey for its secret, with a challenge of its own whose
 * signature it throws away, seals the secret to the app's one-time public key, and returns it to
 * the app's loopback listener.
 */
import { askPasskeySecret, NoPasskeySecret } from '../../utils/passkeys'
import { sealForApp } from '../../utils/e2ee-handoff'
import { handoffCallback, unlockRequest } from '../../../shared/handoff'
import { passkeyCancelled } from '../../../shared/webauthn'

const { t } = useI18n()
const $t = t
const request = unlockRequest(useRoute().query)
const state = ref<'ask' | 'working' | 'done' | 'cancelled'>('ask')
const error = ref('')
const supported =
  typeof window !== 'undefined' &&
  typeof window.PublicKeyCredential === 'function' &&
  typeof navigator.credentials?.get === 'function'

async function unlock() {
  if (!request) return
  error.value = ''
  state.value = 'working'
  try {
    const secret = await askPasskeySecret({ rpId: request.rpId })
    const sealed = await sealForApp(request.unlock, secret)
    state.value = 'done'
    location.replace(handoffCallback(request.port, { unlock: sealed }))
  } catch (e) {
    state.value = 'ask'
    if (passkeyCancelled(e)) return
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
    >
      <BrandMark class="brand-mark block w-12 h-12 flex-none" />
      <h1 class="text-[22px] font-[700] tracking-[-0.02em]">{{ $t('desktopUnlock.title') }}</h1>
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
        <p class="text-[14px] text-muted-foreground leading-[1.55]">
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
        <div class="grid gap-2 w-full">
          <UiButton
            class="w-full"
            :disabled="state === 'working' || !supported"
            @click="unlock"
          >
            {{ $t('desktopUnlock.action') }}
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
