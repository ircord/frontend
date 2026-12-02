<script setup vapor lang="ts">
/**
 * Settings → Bots, one bot you manage: its profile, its password, a hand-over to another
 * account, what changed, and the two ways to let go of it. Every change goes through your own
 * sign-in; the bot's password is only ever replaced, never asked for.
 */
import { useQuery, useQueryCache } from '@pinia/colada'
import { botActivityQuery } from '../../queries/bots'
import { passkeysQuery } from '../../queries/passkeys'
import { auditLabelKey } from '../../utils/audit'
import { confirmWithPasskey } from '../../utils/passkeys'
import { passkeyCancelled } from '../../../shared/webauthn'
import type { BotAccount } from '../../../shared/types/chat'

const props = defineProps<{ bot: BotAccount }>()
const auth = useAuthStore()
const prove = usePasswordProof()
const { confirm } = usePrompt()
const queryCache = useQueryCache()
const { t, d } = useI18n()
const { full } = useTimeFormat()
const $t = t

const subject = useBotProfileSubject(toRef(props, 'bot'))

const passkeyList = useQuery({ ...passkeysQuery, enabled: () => auth.passkeys })
// "Use a passkey" is offered only to an account that has one.
const hasPasskey = computed(() => auth.passkeys && !!passkeyList.data.value?.passkeys.length)
const activity = useQuery(() => botActivityQuery(props.bot.id))
const date = (iso: string) => d(new Date(iso), { year: 'numeric', month: 'long', day: 'numeric' })

/** Reread everything about bots: the list, the offers and each bot's activity. */
async function refresh() {
  await queryCache.invalidateQueries({ key: ['bots'] }).catch(() => {})
}

const current = ref('')
const next = ref('')
const withPasskey = ref(false)
const passwordError = ref('')
const passwordNotice = ref('')
const passwordBusy = ref(false)
watch(hasPasskey, (has) => {
  if (!has) withPasskey.value = false
})
function togglePasskey() {
  withPasskey.value = !withPasskey.value
  current.value = ''
  passwordError.value = ''
}
async function setPassword() {
  passwordError.value = ''
  passwordNotice.value = ''
  passwordBusy.value = true
  try {
    const proof = withPasskey.value
      ? { confirmation: await confirmWithPasskey() }
      : { current: current.value }
    const result = await apiClient().setBotPassword(props.bot.id, {
      ...proof,
      password: next.value,
    })
    current.value = next.value = ''
    passwordNotice.value =
      result.status === 'pending'
        ? [t('bots.password.pending'), result.detail].filter(Boolean).join(' ')
        : t('bots.password.saved')
    await refresh()
  } catch (e) {
    if (!passkeyCancelled(e)) passwordError.value = passkeyErrorText(e, (key) => t(key))
  } finally {
    passwordBusy.value = false
  }
}

const newOwner = ref('')
const handoverError = ref('')
const handoverNotice = ref('')
const handoverBusy = ref(false)
async function offer() {
  handoverError.value = ''
  handoverNotice.value = ''
  const to = newOwner.value.trim()
  if (!to) return
  handoverBusy.value = true
  try {
    const proof = await prove({
      title: t('bots.handover.confirmTitle', { name: props.bot.username, to }),
      body: t('bots.handover.confirmBody', { name: props.bot.username, to }),
      confirm: t('bots.handover.submit'),
      passkey: hasPasskey.value,
    })
    if (!proof) return
    await apiClient().offerBot(props.bot.id, {
      username: to,
      ...('password' in proof ? { current: proof.password } : proof),
    })
    newOwner.value = ''
    handoverNotice.value = t('bots.handover.offered', { to })
    await refresh()
  } catch (e) {
    handoverError.value = passkeyErrorText(e, (key) => t(key))
  } finally {
    handoverBusy.value = false
  }
}
async function cancelOffer() {
  handoverError.value = ''
  handoverNotice.value = ''
  handoverBusy.value = true
  try {
    await apiClient().cancelBotOffer(props.bot.id)
    await refresh()
  } catch (e) {
    handoverError.value = errorText(e, (key) => t(key))
  } finally {
    handoverBusy.value = false
  }
}

const letGoError = ref('')
const letGoBusy = ref(false)
async function release() {
  letGoError.value = ''
  const ok = await confirm({
    title: t('bots.release.title', { name: props.bot.username }),
    body: t('bots.release.body', { name: props.bot.username }),
    confirm: t('bots.release.action'),
    danger: true,
  })
  if (!ok) return
  letGoBusy.value = true
  try {
    await apiClient().releaseBot(props.bot.id)
    await refresh()
  } catch (e) {
    letGoError.value = errorText(e, (key) => t(key))
  } finally {
    letGoBusy.value = false
  }
}
async function deleteBot() {
  letGoError.value = ''
  letGoBusy.value = true
  try {
    const proof = await prove({
      title: t('bots.delete.title', { name: props.bot.username }),
      body: t('bots.delete.body'),
      confirm: t('bots.delete.action'),
      danger: true,
      passkey: hasPasskey.value,
    })
    if (!proof) return
    await apiClient().deleteBot(props.bot.id, proof)
    await refresh()
  } catch (e) {
    letGoError.value = passkeyErrorText(e, (key) => t(key))
  } finally {
    letGoBusy.value = false
  }
}
const actionText = (event: { action: string; outcome: string }) => {
  const key = auditLabelKey(event)
  return key ? t(key) : event.action
}
</script>
<template>
  <div class="bot-panel grid gap-6">
    <div class="flex items-center gap-3 p-3.5 rounded-md bg-card text-primary">
      <AppIcon
        name="bot"
        :size="20"
      />
      <span class="setting-copy flex flex-col gap-[1px] flex-1 min-w-0"
        ><strong>@{{ bot.username }}</strong
        ><small>{{
          bot.networkId && bot.status === 'connected'
            ? $t('bots.connected')
            : $t('bots.notConnected')
        }}</small></span
      >
    </div>

    <div
      v-if="bot.networkId"
      class="grid gap-2"
    >
      <ProfileEditor :subject="subject" />
      <ProfileDetailsEditor :subject="subject" />
    </div>
    <FieldHint v-else>{{ $t('bots.noConnection') }}</FieldHint>

    <SettingGroup
      :title="$t('bots.password.title')"
      data-setting="bots-password"
    >
      <form
        class="grid gap-2 max-w-105"
        @submit.prevent="setPassword"
      >
        <input
          :value="auth.account?.username"
          autocomplete="username"
          hidden
        />
        <AppInput
          v-if="!withPasskey"
          :id="`bot-${bot.id}-current-password`"
          v-model="current"
          :label="$t('bots.password.yours')"
          type="password"
          autocomplete="current-password"
          required
        />
        <FieldHint v-else>{{ $t('passkeys.changeWithPasskey') }}</FieldHint>
        <UiButton
          v-if="hasPasskey"
          class="justify-self-start"
          variant="link"
          size="text"
          type="button"
          @click="togglePasskey"
        >
          {{ withPasskey ? $t('passkeys.useCurrentPassword') : $t('passkeys.usePasskey') }}
        </UiButton>
        <AppInput
          :id="`bot-${bot.id}-new-password`"
          v-model="next"
          :label="$t('bots.password.new')"
          type="password"
          autocomplete="new-password"
          minlength="8"
          maxlength="128"
          required
          :help="$t('bots.password.hint')"
          :error="passwordError || undefined"
          :status="passwordNotice || undefined"
        />
        <div class="form-actions flex justify-end items-center gap-2 mt-5">
          <UiButton
            size="sm"
            :disabled="(!withPasskey && !current) || next.length < 8 || passwordBusy"
          >
            {{ $t('bots.password.submit') }}
          </UiButton>
        </div>
      </form>
    </SettingGroup>

    <SettingGroup
      :title="$t('bots.handover.title')"
      data-setting="bots-handover"
    >
      <template v-if="bot.offer">
        <FieldHint>{{
          $t('bots.handover.pending', {
            to: bot.offer.username,
            date: date(bot.offer.expiresAt),
          })
        }}</FieldHint>
        <div class="flex justify-end">
          <UiButton
            variant="secondary"
            size="sm"
            :disabled="handoverBusy"
            @click="cancelOffer"
          >
            {{ $t('bots.handover.cancel') }}
          </UiButton>
        </div>
      </template>
      <form
        v-else
        class="grid gap-2 max-w-105"
        @submit.prevent="offer"
      >
        <AppInput
          :id="`bot-${bot.id}-new-owner`"
          v-model="newOwner"
          :label="$t('bots.handover.username')"
          autocomplete="off"
          maxlength="64"
          required
          :help="$t('bots.handover.hint')"
          :status="handoverNotice || undefined"
        />
        <div class="form-actions flex justify-end items-center gap-2 mt-2">
          <UiButton
            size="sm"
            :disabled="!newOwner.trim() || handoverBusy"
          >
            {{ $t('bots.handover.submit') }}
          </UiButton>
        </div>
      </form>
      <UiAlert
        v-if="handoverError"
        as="p"
        variant="destructive"
        presentation="inline"
        >{{ handoverError }}</UiAlert
      >
    </SettingGroup>

    <SettingGroup :title="$t('bots.activity.title')">
      <SettingsDescription v-if="!activity.data.value && !activity.error.value">{{
        $t('common.loading')
      }}</SettingsDescription>
      <UiAlert
        v-else-if="activity.error.value"
        as="p"
        variant="destructive"
        presentation="inline"
        >{{ errorText(activity.error.value, (key) => t(key)) }}</UiAlert
      >
      <SettingsDescription v-else-if="!activity.data.value?.items.length">{{
        $t('bots.activity.empty')
      }}</SettingsDescription>
      <ul
        v-else
        class="bot-activity list-none m-0 grid gap-1.5 rounded-lg bg-card p-3.5 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--border)_55%,transparent)] text-[13px] [&_li]:flex [&_li]:gap-2.5 [&_time]:shrink-0 [&_time]:w-[10ch] [&_time]:text-faint [&_time]:tabular-nums [&_small]:text-muted-foreground"
      >
        <li
          v-for="(event, index) in activity.data.value.items"
          :key="index"
        >
          <time
            :datetime="event.at"
            :title="full(event.at)"
            >{{ new Date(event.at).toLocaleDateString() }}</time
          >
          <span
            ><strong>{{ event.actor }}</strong> {{ actionText(event) }}
            <strong>{{ event.target }}</strong
            ><small> ({{ event.outcome }})</small
            ><small v-if="event.reason"> — {{ event.reason }}</small></span
          >
        </li>
      </ul>
    </SettingGroup>

    <SettingGroup :title="$t('bots.release.action')">
      <div class="flex flex-wrap gap-2">
        <UiButton
          variant="secondary"
          size="sm"
          :disabled="letGoBusy"
          @click="release"
        >
          {{ $t('bots.release.action') }}
        </UiButton>
        <UiButton
          variant="destructive"
          size="sm"
          :disabled="letGoBusy"
          @click="deleteBot"
        >
          {{ $t('bots.delete.action') }}
        </UiButton>
      </div>
      <UiAlert
        v-if="letGoError"
        as="p"
        variant="destructive"
        presentation="inline"
        >{{ letGoError }}</UiAlert
      >
    </SettingGroup>
  </div>
</template>
