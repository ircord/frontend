<script setup lang="ts" vapor>
// Outside the workspace, and with or without a session in this browser: the page calls no API.
definePageMeta({ standalone: true, sessionless: true })
</script>
<template><DesktopUnlock /></template>
