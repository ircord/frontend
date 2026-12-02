<script setup vapor lang="ts">
/**
 * Settings → Bots: the bots you manage from your own account. Add one with its password, then
 * change its profile and password, hand it over, or stop managing it, without signing in as it.
 */
import { useQuery, useQueryCache } from '@pinia/colada'
import { botOffersQuery, botsQuery } from '../../queries/bots'
import type { BotAccount } from '../../../shared/types/chat'

defineOptions({ name: 'BotSettings' })
const chat = useChatStore()
const queryCache = useQueryCache()
const { t, d } = useI18n()
const $t = t
const bots = useQuery(botsQuery)
const offers = useQuery(botOffersQuery)
const list = computed(() => bots.data.value?.items ?? [])
const offerList = computed(() => offers.data.value?.items ?? [])
const capability = computed(() => chat.data?.capabilities.bots)
const atLimit = computed(
  () => !!capability.value?.maxBots && list.value.length >= capability.value.maxBots,
)

const selectedId = ref('')
/** The notice below says something about this bot; it goes when the bot leaves the list. */
const notice = ref('')
let noticeBotId = ''
const selected = computed<BotAccount | undefined>(
  () => list.value.find((bot) => bot.id === selectedId.value) ?? list.value[0],
)
// Keep the choice on a bot that still exists; the first one otherwise.
watch(
  list,
  (items) => {
    if (!items.some((bot) => bot.id === selectedId.value)) selectedId.value = items[0]?.id ?? ''
    // "You now manage X" is stale once X is gone.
    if (!items.some((bot) => bot.id === noticeBotId)) notice.value = ''
  },
  { immediate: true },
)
const date = (iso: string) => d(new Date(iso), { year: 'numeric', month: 'long', day: 'numeric' })

async function refresh() {
  await queryCache.invalidateQueries({ key: ['bots'] }).catch(() => {})
}

const username = ref('')
const password = ref('')
const addError = ref('')
const adding = ref(false)
async function add() {
  addError.value = ''
  notice.value = ''
  adding.value = true
  try {
    const bot = await apiClient().linkBot({
      username: username.value.trim(),
      password: password.value,
    })
    username.value = password.value = ''
    await refresh()
    selectedId.value = bot.id
    noticeBotId = bot.id
    notice.value = t('bots.add.added', { name: bot.username })
  } catch (e) {
    addError.value = errorText(e, (key) => t(key))
  } finally {
    password.value = ''
    adding.value = false
  }
}

const offerError = ref('')
const answering = ref('')
async function answer(offer: { botId: string; username: string }, accept: boolean) {
  offerError.value = ''
  notice.value = ''
  answering.value = offer.botId
  try {
    if (accept) await apiClient().acceptBotOffer(offer.botId)
    else await apiClient().declineBotOffer(offer.botId)
    await refresh()
    if (accept) {
      selectedId.value = offer.botId
      noticeBotId = offer.botId
      notice.value = t('bots.offers.accepted', { name: offer.username })
    }
  } catch (e) {
    offerError.value = errorText(e, (key) => t(key))
  } finally {
    answering.value = ''
  }
}
</script>
<template>
  <div class="bot-settings grid gap-6">
    <p class="m-0 text-[13px] text-muted-foreground">{{ $t('bots.intro') }}</p>
    <UiAlert
      v-if="bots.error.value"
      as="p"
      variant="destructive"
      presentation="inline"
      >{{ errorText(bots.error.value, (key) => t(key)) }}</UiAlert
    >
    <FieldHint
      v-if="notice"
      role="status"
      >{{ notice }}</FieldHint
    >

    <SettingGroup
      v-if="offerList.length"
      :title="$t('bots.offers.title')"
    >
      <ul class="bot-offers list-none m-0 p-0 grid gap-2">
        <li
          v-for="offer in offerList"
          :key="offer.botId"
          class="flex flex-wrap items-center gap-3 rounded-[var(--radius-large)] bg-card px-3.5 py-3 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--border)_55%,transparent)]"
        >
          <span class="flex-1 min-w-0 grid gap-0.5"
            >{{ $t('bots.offers.text', { from: offer.from, name: offer.username })
            }}<small class="text-muted-foreground">{{
              $t('bots.offers.until', { date: date(offer.expiresAt) })
            }}</small></span
          >
          <UiButton
            size="sm"
            :disabled="answering === offer.botId"
            @click="answer(offer, true)"
          >
            {{ $t('bots.offers.accept') }}
          </UiButton>
          <UiButton
            variant="secondary"
            size="sm"
            :disabled="answering === offer.botId"
            @click="answer(offer, false)"
          >
            {{ $t('bots.offers.decline') }}
          </UiButton>
        </li>
      </ul>
      <UiAlert
        v-if="offerError"
        as="p"
        variant="destructive"
        presentation="inline"
        >{{ offerError }}</UiAlert
      >
    </SettingGroup>

    <FieldHint v-if="!bots.data.value && !bots.error.value">{{ $t('common.loading') }}</FieldHint>
    <template v-else-if="bots.data.value">
      <FieldHint v-if="!list.length">{{ $t('bots.empty') }}</FieldHint>
      <template v-else>
        <div class="grid gap-2">
          <label for="bots-select">{{ $t('bots.select') }}</label>
          <select
            id="bots-select"
            v-model="selectedId"
            class="w-full rounded-md border border-border bg-background px-3 py-2 text-foreground"
            @change="notice = ''"
          >
            <option
              v-for="bot in list"
              :key="bot.id"
              :value="bot.id"
            >
              {{ bot.username }}
            </option>
          </select>
        </div>
        <BotPanel
          v-if="selected"
          :key="selected.id"
          :bot="selected"
        />
      </template>

      <SettingGroup
        v-if="!atLimit"
        :title="$t('bots.add.title')"
        data-setting="bots-add"
      >
        <form
          class="grid gap-2 max-w-105"
          @submit.prevent="add"
        >
          <AppInput
            id="bots-add-username"
            v-model="username"
            :label="$t('bots.add.username')"
            autocomplete="off"
            maxlength="64"
            required
          />
          <AppInput
            id="bots-add-password"
            v-model="password"
            :label="$t('bots.add.password')"
            type="password"
            autocomplete="off"
            maxlength="256"
            required
            :help="
              capability?.canCreate
                ? `${$t('bots.add.hint')} ${$t('bots.add.hintCreate')}`
                : $t('bots.add.hint')
            "
            :error="addError || undefined"
          />
          <div class="form-actions flex justify-end items-center gap-2 mt-2">
            <UiButton
              size="sm"
              :disabled="!username.trim() || !password || adding"
            >
              {{ $t('bots.add.submit') }}
            </UiButton>
          </div>
        </form>
      </SettingGroup>
      <FieldHint v-else>{{ $t('bots.add.limit') }}</FieldHint>
    </template>
  </div>
</template>
