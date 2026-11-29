<script setup lang="ts" vapor>
import { unlockRequest } from '../../../shared/handoff'

// Outside the workspace. Unlocking needs no session in this browser: nothing from the passkey
// prompt goes to the server. Turning a passkey on for the app (`handoff`) needs the session of
// the app's account, so the layout shows sign-in first.
definePageMeta({
  standalone: true,
  sessionless: (route: { query: Record<string, unknown> }) => !unlockRequest(route.query)?.turnOn,
})
</script>
<template><DesktopUnlock /></template>
