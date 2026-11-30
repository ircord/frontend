<script setup lang="ts" vapor>
// Outside the workspace. Confirming needs the session of the app's account, so the layout shows
// sign-in first, then this page on its own.
definePageMeta({ standalone: true })
</script>
<template><DesktopConfirm /></template>
