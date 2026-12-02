<script setup vapor lang="ts">
import { useQuery, useQueryCache } from '@pinia/colada'
import { administrationBotsQuery } from '../../queries/bots'
import { errorText } from '../../utils/api'

/**
 * Administration → Bots: every bot an account manages, with who manages it. A server owner can
 * assign, change or remove the owner without the bot's password. The server refuses an account
 * that someone is signed in to or that has a passkey: that person can add it themselves.
 */
const bots = useQuery(administrationBotsQuery)
const refused = useAdministrationRefusal()
watch(() => bots.error.value, refused)
const queryCache = useQueryCache()
const { ask } = usePrompt()
const { t } = useI18n()
const $t = t
const { full } = useTimeFormat()
const items = computed(() => bots.data.value?.items ?? [])

const bot = ref('')
const owner = ref('')
const reason = ref('')
const busy = ref(false)
/** The form's own answer, under the form. */
const formFeedback = reactive({ notice: '', error: '' })
/**
 * The answer to an action on a row, shown beside the list, where the person is looking: an
 * error stays on the row it is about; a notice, which can be about a row that is gone, heads the
 * list.
 */
const listFeedback = reactive({ notice: '', error: '', bot: '' })

async function refresh() {
  await Promise.all([
    queryCache.invalidateQueries({ key: administrationBotsQuery.key }).catch(() => {}),
    queryCache.invalidateQueries({ key: ['administration', 'audit'] }).catch(() => {}),
  ])
}
function clearFeedback() {
  Object.assign(formFeedback, { notice: '', error: '' })
  Object.assign(listFeedback, { notice: '', error: '', bot: '' })
}
/** Runs an action, reports it in `feedback`, and reports whether it worked. */
async function attempt(
  botName: string,
  fromList: boolean,
  done: string,
  run: () => Promise<unknown>,
) {
  clearFeedback()
  busy.value = true
  try {
    await run()
    if (fromList) listFeedback.notice = done
    else formFeedback.notice = done
    await refresh()
    return true
  } catch (e) {
    refused(e)
    const text = errorText(e, (key) => t(key))
    if (fromList) Object.assign(listFeedback, { error: text, bot: botName })
    else formFeedback.error = text
    return false
  } finally {
    busy.value = false
  }
}
const assign = (botName: string, ownerName: string, fromList: boolean, why?: string) =>
  attempt(
    botName,
    fromList,
    t('administration.botOwnerAssigned', { owner: ownerName, bot: botName }),
    () =>
      apiClient().administrationAssignBotOwner({
        bot: botName,
        owner: ownerName,
        ...(why ? { reason: why } : {}),
      }),
  )
async function submit() {
  if (await assign(bot.value.trim(), owner.value.trim(), false, reason.value.trim() || undefined))
    bot.value = owner.value = reason.value = ''
}
async function change(botName: string) {
  const next = await ask({
    title: t('administration.changeBotOwnerTitle', { bot: botName }),
    label: t('administration.changeBotOwnerLabel'),
    confirm: t('administration.changeBotOwner'),
  })
  if (next?.trim()) await assign(botName, next.trim(), true)
}
async function remove(botId: string, botName: string) {
  const why = await ask({
    title: t('administration.removeBotOwnerTitle', { bot: botName }),
    body: t('administration.removeBotOwnerBody', { bot: botName }),
    label: t('collectionsUi.admin.reasonOptional'),
    confirm: t('administration.removeBotOwner'),
    danger: true,
    allowEmpty: true,
  })
  if (why === null) return
  await attempt(botName, true, t('administration.botOwnerRemoved', { bot: botName }), () =>
    apiClient().administrationRemoveBotOwner(botId, why.trim() || undefined),
  )
}
type Row = (typeof items.value)[number]
/** How the owner got the bot. */
function source(item: Row) {
  if (item.owner.source !== 'admin') return t(`administration.botSource.${item.owner.source}`)
  if (item.owner.grantedBy) return t('administration.botSource.admin', { by: item.owner.grantedBy })
  return t('administration.botSource.adminUnknown')
}
</script>
<template>
  <div class="admin-page grid gap-7">
    <SettingsDescription>{{ $t('administration.botsHelp') }}</SettingsDescription>
    <SettingGroup :title="$t('administration.assignBotOwner')">
      <form
        class="grid gap-2 max-w-105"
        @submit.prevent="submit"
      >
        <AppInput
          id="admin-bot-username"
          v-model="bot"
          :label="$t('administration.botUsername')"
          autocomplete="off"
          maxlength="64"
          required
        />
        <AppInput
          id="admin-bot-owner"
          v-model="owner"
          :label="$t('administration.botOwnerUsername')"
          autocomplete="off"
          maxlength="64"
          required
        />
        <AppInput
          id="admin-bot-reason"
          v-model="reason"
          :label="$t('collectionsUi.admin.reasonOptional')"
          autocomplete="off"
          maxlength="500"
        />
        <div class="form-actions flex justify-end items-center gap-2 mt-2">
          <UiButton
            size="sm"
            :disabled="!bot.trim() || !owner.trim() || busy"
          >
            {{ $t('administration.assignBotOwner') }}
          </UiButton>
        </div>
      </form>
      <FieldHint
        v-if="formFeedback.notice"
        role="status"
        >{{ formFeedback.notice }}</FieldHint
      >
      <UiAlert
        v-if="formFeedback.error"
        as="p"
        variant="destructive"
        presentation="inline"
        >{{ formFeedback.error }}</UiAlert
      >
    </SettingGroup>
    <SettingGroup :title="$t('administration.bots')">
      <FieldHint
        v-if="listFeedback.notice"
        role="status"
        >{{ listFeedback.notice }}</FieldHint
      >
      <UiAlert
        v-if="bots.error.value"
        as="p"
        variant="destructive"
        presentation="inline"
        >{{ errorText(bots.error.value, (key) => t(key)) }}</UiAlert
      >
      <SettingsDescription v-else-if="!bots.data.value">{{
        $t('common.loading')
      }}</SettingsDescription>
      <SettingsDescription v-else-if="!items.length">{{
        $t('administration.noBots')
      }}</SettingsDescription>
      <ul
        v-else
        class="admin-bots list-none m-0 p-0 grid gap-2 [&_li]:flex [&_li]:flex-wrap [&_li]:items-center [&_li]:gap-3 [&_li]:rounded-[var(--radius-large)] [&_li]:bg-card [&_li]:px-3.5 [&_li]:py-3 [&_li]:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--border)_55%,transparent)]"
      >
        <li
          v-for="item in items"
          :key="item.id"
          :data-bot="item.username"
        >
          <div
            class="flex-1 min-w-0 grid gap-0.5 [&_small]:text-muted-foreground [&_small]:text-[12px]"
          >
            <strong>{{ item.username }}</strong>
            <small
              >{{ item.status === 'connected' ? $t('bots.connected') : $t('bots.notConnected') }} ·
              {{ $t('administration.botOwner', { owner: item.owner.username }) }} ·
              <span :title="full(item.owner.grantedAt)">{{ source(item) }}</span
              ><template v-if="item.offer">
                · {{ $t('administration.botOffered', { to: item.offer.username }) }}</template
              ></small
            >
          </div>
          <UiButton
            variant="secondary"
            size="sm"
            :disabled="busy"
            :aria-label="`${$t('administration.changeBotOwner')}: ${item.username}`"
            @click="change(item.username)"
          >
            {{ $t('administration.changeBotOwner') }}
          </UiButton>
          <UiButton
            variant="secondary"
            size="sm"
            :disabled="busy"
            :aria-label="`${$t('administration.removeBotOwner')}: ${item.username}`"
            @click="remove(item.id, item.username)"
          >
            {{ $t('administration.removeBotOwner') }}
          </UiButton>
          <UiAlert
            v-if="listFeedback.error && listFeedback.bot === item.username"
            as="p"
            variant="destructive"
            presentation="inline"
            class="basis-full"
            >{{ listFeedback.error }}</UiAlert
          >
        </li>
      </ul>
    </SettingGroup>
  </div>
</template>
