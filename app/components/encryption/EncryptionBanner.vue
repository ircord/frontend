<script setup lang="ts" vapor>
import { useQuery } from '@pinia/colada'
import { messagesQuery } from '../../queries/chat'
/**
 * What needs attention in the open encrypted conversation: the other person started fresh, a
 * message arrived unencrypted, or this device cannot read the chat yet. In every conversation, it
 * also shows a device another device added to this account, until the person dismisses it.
 */
const { t } = useI18n()
const chat = useChatStore()
const e2ee = useE2eeStore()
const actions = useWorkspaceActions()
const record = computed(() => (chat.activeId ? e2ee.conversations[chat.activeId] : undefined))
const group = computed(() => (record.value?.kind === 'group' ? record.value : undefined))
const view = computed(() => (group.value ? e2ee.groups[group.value.groupId] : undefined))
/** In a group: a member who started fresh, named as this channel shows them. */
const freshNotice = computed(() =>
  view.value
    ? e2ee.notices.find(
        (n) =>
          n.account.toLowerCase() !== e2ee.account.toLowerCase() &&
          view.value!.members.some((m) => m.account.toLowerCase() === n.account.toLowerCase()),
      )
    : undefined,
)
const freshName = computed(() => {
  const account = freshNotice.value?.account ?? ''
  const id = account ? e2ee.memberIdFor(chat.activeId, account) : ''
  return (id && chat.member(id)?.nick) || account
})
const fellOut = computed(() => (group.value ? e2ee.fellOut[group.value.groupId] : undefined))
/** This device was removed from the group, or left it on another device. */
const removed = computed(() => !!group.value?.on && e2ee.ready && !view.value && !fellOut.value)
const name = computed(() =>
  chat.active ? (chat.directPartner(chat.active)?.nick ?? record.value?.peer ?? '') : '',
)
const notice = computed(() =>
  record.value && !group.value
    ? e2ee.notices.find((n) => n.account === record.value!.peer)
    : undefined,
)
const history = useQuery(() => messagesQuery(chat.activeId))
const plaintext = computed(
  () =>
    !!record.value?.on &&
    (history.data.value?.items ?? []).some(
      (m) => !m.encrypted && e2ee.present(m)?.e2ee?.state === 'plain',
    ),
)
const needsDevice = computed(() => !!record.value?.on && !e2ee.ready)
/** A passkey added this device, and nobody let it into this chat yet. */
const waiting = computed(() => !!chat.activeId && e2ee.waitingToLetIn(chat.activeId))
/**
 * People in this chat whose device list could not be verified, so their new devices are not
 * added for now: one line each, this account first, named as this chat shows them.
 */
const heldBack = computed(() =>
  (chat.activeId ? e2ee.heldBackIn(chat.activeId) : []).map((account) => {
    if (account.toLowerCase() === e2ee.account.toLowerCase())
      return { account, text: t('encryption.banner.heldBackOwn') }
    const id = group.value ? e2ee.memberIdFor(chat.activeId, account) : ''
    const who = (id && chat.member(id)?.nick) || (group.value ? '' : name.value) || account
    return { account, text: t('encryption.banner.heldBack', { name: who }) }
  }),
)
/** Ticks once a minute, so the offer to start over appears without another change. */
const minute = useNow({ interval: 60_000 })
const canStartOver = computed(
  () => (minute.value, !!chat.activeId && e2ee.canStartOver(chat.activeId)),
)
async function startOver() {
  busy.value = true
  try {
    await e2ee.startOver(chat.activeId)
  } catch (error) {
    chat.notify(error instanceof Error ? error.message : String(error), { error: true })
  } finally {
    busy.value = false
  }
}
const busy = ref(false)
async function accept(verify: boolean) {
  if (!notice.value) return
  busy.value = true
  try {
    await e2ee.acceptReset(notice.value)
    if (verify) e2ee.panel = chat.activeId
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div
    v-if="
      notice ||
      plaintext ||
      needsDevice ||
      freshNotice ||
      fellOut ||
      (removed && !waiting) ||
      waiting ||
      heldBack.length ||
      e2ee.deviceNotices.length ||
      e2ee.passkeysVanished
    "
    class="encryption-banner grid gap-2 border-b border-border px-4 py-2.5 text-[13px]"
    data-encryption-banner
  >
    <div
      v-for="added in e2ee.deviceNotices"
      :key="added.deviceId"
      class="flex gap-2.5"
      role="alert"
      data-encryption-device-added
    >
      <AppIcon
        name="shieldAlert"
        :size="16"
        class="mt-0.5 shrink-0 text-warning"
      />
      <div class="grid gap-1.5">
        <p class="m-0 text-body">{{ e2ee.deviceNoticeText(added) }}</p>
        <div class="flex flex-wrap gap-2">
          <UiButton
            size="sm"
            @click="actions.settings('encryption')"
          >
            {{ t('encryption.added.review') }}
          </UiButton>
          <UiButton
            size="sm"
            variant="secondary"
            @click="e2ee.dismissDeviceNotice(added.deviceId)"
          >
            {{ t('encryption.added.dismiss') }}
          </UiButton>
        </div>
      </div>
    </div>
    <div
      v-if="e2ee.passkeysVanished"
      class="flex gap-2.5"
      role="alert"
      data-encryption-passkeys-vanished
    >
      <AppIcon
        name="shieldAlert"
        :size="16"
        class="mt-0.5 shrink-0 text-warning"
      />
      <div class="grid gap-1.5">
        <p class="m-0 text-body">{{ t('encryption.passkey.vanished') }}</p>
        <div class="flex flex-wrap gap-2">
          <UiButton
            size="sm"
            variant="secondary"
            @click="e2ee.passkeysVanished = false"
          >
            {{ t('encryption.added.dismiss') }}
          </UiButton>
        </div>
      </div>
    </div>
    <p
      v-if="waiting"
      class="m-0 flex flex-wrap items-center gap-2 text-warning"
      role="status"
      data-encryption-waiting
    >
      <AppIcon
        name="lock"
        :size="15"
      />{{ canStartOver ? t('encryption.passkey.waitingLong') : t('encryption.passkey.waiting') }}
      <UiButton
        v-if="canStartOver"
        size="sm"
        variant="secondary"
        :disabled="busy"
        data-encryption-start-over
        @click="startOver"
      >
        {{ t('encryption.passkey.startOver') }}
      </UiButton>
    </p>
    <p
      v-for="held in heldBack"
      :key="held.account"
      class="m-0 flex items-start gap-2 text-warning"
      role="status"
      data-encryption-held-back
    >
      <AppIcon
        name="shieldAlert"
        :size="15"
        class="mt-0.5 shrink-0"
      />{{ held.text }}
    </p>
    <div
      v-if="freshNotice"
      class="flex gap-2.5"
      role="alert"
      data-group-fresh-banner
    >
      <AppIcon
        name="shieldAlert"
        :size="16"
        class="mt-0.5 shrink-0 text-warning"
      />
      <div class="grid gap-1.5">
        <p class="m-0 text-body">{{ t('encryption.group.startedFresh', { name: freshName }) }}</p>
        <div class="flex flex-wrap gap-2">
          <UiButton
            size="sm"
            @click="e2ee.panel = chat.activeId"
          >
            {{ t('encryption.group.details') }}
          </UiButton>
        </div>
      </div>
    </div>
    <p
      v-if="fellOut"
      class="m-0 flex items-center gap-2 text-warning"
      role="status"
      data-group-fell-out
    >
      <AppIcon
        name="shieldAlert"
        :size="15"
      />{{
        fellOut === 'asking' ? t('encryption.group.fellOut') : t('encryption.group.fellOutFailed')
      }}
    </p>
    <p
      v-if="removed && !waiting"
      class="m-0 flex items-center gap-2 text-warning"
      role="status"
      data-group-removed
    >
      <AppIcon
        name="lockOpen"
        :size="15"
      />{{ t('encryption.group.removedBanner') }}
    </p>
    <div
      v-if="notice"
      class="flex gap-2.5"
      role="alert"
      data-encryption-reset
    >
      <AppIcon
        name="shieldAlert"
        :size="16"
        class="mt-0.5 shrink-0 text-warning"
      />
      <div class="grid gap-1.5">
        <strong>{{ t('encryption.reset.title', { name }) }}</strong>
        <p class="m-0 text-body">{{ t('encryption.reset.body', { name }) }}</p>
        <div class="flex flex-wrap gap-2">
          <UiButton
            size="sm"
            :disabled="busy"
            @click="accept(true)"
          >
            {{ t('encryption.reset.verify', { name }) }}
          </UiButton>
          <UiButton
            size="sm"
            variant="secondary"
            :disabled="busy"
            @click="accept(false)"
          >
            {{ t('encryption.reset.ok') }}
          </UiButton>
        </div>
      </div>
    </div>
    <p
      v-if="plaintext"
      class="m-0 flex items-center gap-2 text-destructive"
      role="status"
    >
      <AppIcon
        name="alert"
        :size="15"
      />{{ t('encryption.banner.plaintext') }}
    </p>
    <p
      v-if="needsDevice"
      class="m-0 flex flex-wrap items-center gap-2"
      role="status"
    >
      <AppIcon
        name="lock"
        :size="15"
        class="text-warning"
      />{{
        e2ee.phase === 'elsewhere'
          ? t('encryption.settings.state.elsewhere')
          : e2ee.phase === 'reset-elsewhere'
            ? t('encryption.banner.resetElsewhere')
            : t('encryption.banner.approve')
      }}
      <UiButton
        v-if="e2ee.phase !== 'elsewhere'"
        size="sm"
        variant="secondary"
        @click="actions.settings('encryption')"
      >
        {{ t('encryption.banner.approveAction') }}
      </UiButton>
    </p>
  </div>
</template>
