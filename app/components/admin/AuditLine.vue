<script setup vapor lang="ts">
import { auditFailed, auditKeypath, auditLabelKey, deletions } from '../../utils/audit'

/**
 * One entry of the audit log: who did what to whom. An attempt (refused, failed) says so, so a
 * refused password change never reads like a changed one.
 */
const props = defineProps<{
  event: { actor: string; action: string; target: string; outcome: string; reason?: string }
}>()
const { t } = useI18n()
const label = computed(() => {
  const key = auditLabelKey(props.event)
  return key ? t(key) : props.event.action
})
const failed = computed(() => auditFailed(props.event))
</script>
<template>
  <span
    ><i18n-t
      :keypath="auditKeypath(event)"
      tag="span"
    >
      <template #actor
        ><strong>{{ event.actor }}</strong></template
      >
      <template #target
        ><strong>{{ event.target }}</strong></template
      >
      <template #action>{{ label }}</template>
      <template #outcome>{{ event.outcome }}</template> </i18n-t
    ><small v-if="deletions.has(event.action) && !failed"> ({{ event.outcome }})</small
    ><small v-if="event.reason"> — {{ event.reason }}</small></span
  >
</template>
