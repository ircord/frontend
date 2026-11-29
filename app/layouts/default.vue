<script setup lang="ts" vapor>
import { errorText } from '../utils/api'
const auth = useAuthStore()
const { titleBar } = usePlatform()
const route = useRoute()
const { t } = useI18n()
const $t = t
/** A page's `sessionless` meta: a flag, or a function of the route for a page with two modes. */
const sessionless = computed(() => {
  const value = route.meta.sessionless
  return typeof value === 'function' ? !!value(route) : !!value
})
</script>
<template>
  <div :class="titleBar ? 'desktop-window' : 'contents'">
    <DesktopTitleBar v-if="titleBar" />
    <!-- A page that needs no session, such as the desktop app's passkey unlock, shows whether or
         not this browser is signed in, with its own prompt host. -->
    <template v-if="sessionless">
      <slot />
      <PromptDialog />
    </template>
    <template v-else-if="auth.status === 'signed-in'">
      <!-- A standalone page, such as the desktop app's sign-in, runs without the workspace, so it
           brings its own prompt host: usePrompt and usePasswordProof render into PromptDialog. -->
      <template v-if="route.meta.standalone">
        <slot />
        <PromptDialog />
      </template>
      <AppWorkspace v-else><slot /></AppWorkspace>
    </template>
    <LoginScreen v-else-if="auth.status === 'signed-out'" />
    <BootScreen
      v-else-if="auth.status === 'error'"
      :title="$t('app.couldNotReach')"
      :detail="errorText(auth.session.error, (key) => t(key))"
      @retry="auth.session.refetch()"
    />
    <BootScreen v-else />
  </div>
</template>
