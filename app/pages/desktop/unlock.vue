<script setup lang="ts" vapor>
// Outside the workspace, and with or without a session in this browser: nothing from the passkey
// prompt goes to the server.
definePageMeta({ standalone: true, sessionless: true })
</script>
<template><DesktopUnlock /></template>
