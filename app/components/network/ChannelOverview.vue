<script setup vapor lang="ts">
import {
  markdownToIrc,
  stripFormatting,
  topPrefix,
  type ChannelRights,
} from '../../../shared/utils/irc'
import type {
  ChannelSettingsChange,
  Conversation,
  Network,
  ServerViews,
} from '../../../shared/types/chat'
import { safeHref } from '../../../shared/utils/changelog'

/** Channel settings → Overview: the topic, what everyone is notified about, and leaving. */
const props = defineProps<{ c: Conversation; network?: Network; rights: ChannelRights }>()
const emit = defineEmits<{ close: [] }>()
const chat = useChatStore()
const notifications = useNotificationStore()
const { t, n } = useI18n()
const { name, set, send } = useChannelContext(
  () => props.c,
  () => props.network,
)
const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })
const myPrefix = computed(() => topPrefix('you', props.c, props.network))
// The server supplies the website, so only web links are followed.
const website = computed(() => (props.c.url ? safeHref(props.c.url) : undefined))

const topic = ref(stripFormatting(props.c.topic ?? ''))
const topicChanged = computed(() => topic.value !== stripFormatting(props.c.topic ?? ''))
watch(
  () => props.c.topic,
  (value) => (topic.value = stripFormatting(value ?? '')),
)
const maxTopic = computed(() => Number(props.network?.isupport.TOPICLEN ?? 390))
function saveTopic() {
  send(`TOPIC ${name.value} :${markdownToIrc(topic.value.trim())}`)
}

// ---- Channel-wide settings -----------------------------------------------------------------
const shared = computed(() => props.c.channelSettings)
const canShare = computed(() => !!shared.value && props.rights.op)
const levelName = (value: string) =>
  t(
    value === 'all'
      ? 'collectionsUi.channel.overview.all'
      : value === 'mentions'
        ? 'collectionsUi.channel.overview.mentions'
        : 'collectionsUi.channel.overview.mute',
  )
function changeShared(changes: ChannelSettingsChange) {
  const current = shared.value
  if (!current || !canShare.value) return
  // Choosing the value that is already set changes nothing; don't send it.
  if (
    (changes.notifications ?? current.notifications) === current.notifications &&
    (changes.groupMentions ?? current.groupMentions) === current.groupMentions &&
    (changes.nsfw ?? current.nsfw ?? false) === (current.nsfw ?? false) &&
    (changes.serverViews ?? serverViews.value) === serverViews.value &&
    (changes.tags ?? tags.value).join(',') === tags.value.join(',')
  )
    return
  return chat.channelSettings.mutateAsync({ c: props.c, changes })
}

// ---- Channel tags and server-wide views -----------------------------------------------------
const { tags: serverTags, tagName } = useChannelTags()
const tagsHeadingId = useId()
const sharedTags = computed(() => shared.value?.tags ?? [])
/**
 * Each change replaces the whole tag list, so quick toggles build on the list still being
 * sent, not on the last one the server confirmed. Cleared once nothing is in flight and the
 * channel's tags arrive (or a change failed).
 */
const pendingTags = ref<string[]>()
let tagChanges = 0
const tags = computed(() => pendingTags.value ?? sharedTags.value)
const sameTags = (a: readonly string[], b: readonly string[]) =>
  [...a].sort().join(',') === [...b].sort().join(',')
watch(sharedTags, () => {
  if (!tagChanges) pendingTags.value = undefined
})
const serverViews = computed<ServerViews>(() => shared.value?.serverViews ?? 'auto')
/** The server's tags, and any tag this channel still has that the list no longer offers. */
const tagOptions = computed(() => [
  ...new Set([...serverTags.value.map((tag) => tag.id), ...tags.value]),
])
async function toggleTag(id: string) {
  const next = (
    tags.value.includes(id) ? tags.value.filter((t) => t !== id) : [...tags.value, id]
  ).sort()
  const request = changeShared({ tags: next })
  if (!request) return
  pendingTags.value = next
  tagChanges++
  let failed = false
  try {
    await request
  } catch {
    failed = true
  } finally {
    tagChanges--
    if (!tagChanges && (failed || sameTags(sharedTags.value, next))) pendingTags.value = undefined
  }
}
/**
 * What the settings above mean for you, from the server's own answer (inServerViews). The
 * client can't tell a hidden channel from one whose modes aren't confirmed yet, so one
 * sentence names both.
 */
const participation = computed(() => {
  if (!shared.value) return ''
  if (props.c.inServerViews) return t('collectionsUi.channel.overview.inServerViews')
  if (serverViews.value === 'exclude') return t('collectionsUi.channel.overview.outExcluded')
  return t('collectionsUi.channel.overview.outHidden')
})

const leaveChannel = useLeaveChannel()
async function leave() {
  if (await leaveChannel(props.c)) emit('close')
}
const rankName = (prefix: string) =>
  t(
    prefix === '~'
      ? 'collectionsUi.channel.overview.owner'
      : prefix === '&'
        ? 'collectionsUi.channel.overview.admin'
        : prefix === '@'
          ? 'collectionsUi.channel.overview.operator'
          : prefix === '%'
            ? 'collectionsUi.channel.overview.halfOperator'
            : prefix === '+'
              ? 'collectionsUi.channel.overview.voiced'
              : 'collectionsUi.channel.overview.member',
  )
</script>
<template>
  <div class="appearance-settings grid gap-7">
    <!-- The channel at a glance, before anything that can be changed. -->
    <dl
      class="channel-facts stat-strip"
      :aria-label="t('collectionsUi.channel.overview.about')"
    >
      <div>
        <dt>{{ t('collectionsUi.channel.overview.network') }}</dt>
        <dd>{{ network?.name }}</dd>
      </div>
      <div>
        <dt>{{ t('collectionsUi.channel.overview.people') }}</dt>
        <dd>{{ n(c.memberIds.length) }}</dd>
      </div>
      <div>
        <dt>{{ t('collectionsUi.channel.overview.modes') }}</dt>
        <dd>
          <code>+{{ c.modes || '' }}</code>
        </dd>
      </div>
      <div>
        <dt>{{ t('collectionsUi.channel.overview.yourRank') }}</dt>
        <dd>{{ rankName(myPrefix) }}</dd>
      </div>
      <div v-if="c.createdAt">
        <dt>{{ t('collectionsUi.channel.overview.created') }}</dt>
        <dd>{{ date(c.createdAt) }}</dd>
      </div>
      <div v-if="c.url">
        <dt>{{ t('collectionsUi.channel.overview.website') }}</dt>
        <dd>
          <a
            v-if="website"
            :href="website"
            target="_blank"
            rel="noopener noreferrer"
            >{{ c.url }}</a
          >
          <template v-else>{{ c.url }}</template>
        </dd>
      </div>
    </dl>
    <section class="setting-group grid gap-3.5">
      <h3>{{ t('collectionsUi.channel.overview.topic') }}</h3>
      <form
        class="topic-editor grid gap-2"
        @submit.prevent="saveTopic"
      >
        <UiTextarea
          v-model="topic"
          rows="3"
          :maxlength="maxTopic"
          :readonly="!rights.topic"
          :aria-label="t('collectionsUi.channel.overview.topicLabel')"
          :placeholder="t('collectionsUi.channel.overview.noTopic')"
        />
        <div class="topic-meta flex items-center gap-3 text-[12px] text-faint">
          <span v-if="c.topicSetBy"
            >{{ t('collectionsUi.channel.overview.setBy', { person: c.topicSetBy }) }}
            <template v-if="c.topicSetAt"> · {{ date(c.topicSetAt) }}</template></span
          >
          <span
            v-if="rights.topic"
            class="topic-count tabular-nums"
            >{{ n(topic.length) }}/{{ n(maxTopic) }}</span
          >
          <UiButton
            v-if="rights.topic"
            size="sm"
            class="ml-auto"
            :disabled="!topicChanged"
          >
            {{ t('collectionsUi.channel.overview.saveTopic') }}
          </UiButton>
        </div>
        <FieldHint v-if="!rights.topic && set.has('t')">
          {{ t('collectionsUi.channel.overview.topicLocked') }}
        </FieldHint>
        <FieldHint v-else-if="rights.topic">
          {{ t('collectionsUi.channel.overview.formattingHelp') }}
        </FieldHint>
      </form>
    </section>
    <section
      class="setting-group grid gap-3.5"
      aria-labelledby="channel-wide-heading"
    >
      <h3 id="channel-wide-heading">
        {{ t('collectionsUi.channel.overview.forEveryone', { channel: name }) }}
      </h3>
      <FieldHint class="channel-wide-note">
        <template v-if="!shared">{{ t('collectionsUi.channel.overview.notInChannel') }}</template>
        <template v-else-if="rights.op">{{
          t('collectionsUi.channel.overview.everyoneInChannel', { prefix: '@' })
        }}</template>
        <template v-else>{{
          t('collectionsUi.channel.overview.setByOperators', { prefix: '@' })
        }}</template>
        <template v-if="shared?.updatedBy">
          {{ t('collectionsUi.channel.overview.lastChangedBy', { person: shared.updatedBy })
          }}<template v-if="shared.updatedAt"> · {{ date(shared.updatedAt) }}</template
          >.</template
        >
      </FieldHint>
      <div class="setting-card">
        <div class="setting-row flex items-center justify-between gap-4">
          <span class="setting-copy flex flex-col gap-[1px] flex-1 min-w-0"
            ><strong>{{ t('collectionsUi.channel.overview.notifications') }}</strong
            ><small>{{
              t('collectionsUi.channel.overview.notificationsHelp', {
                level: levelName(notifications.settings.channelDefault),
              })
            }}</small></span
          >
          <AppSegmented
            :model-value="shared?.notifications ?? 'default'"
            :label="t('collectionsUi.channel.overview.notificationsForEveryone')"
            :options="
              [
                { value: 'default', label: t('collectionsUi.channel.overview.default') },
                { value: 'all', label: t('collectionsUi.channel.overview.all') },
                { value: 'mentions', label: t('collectionsUi.channel.overview.mentions') },
                { value: 'none', label: t('collectionsUi.channel.overview.mute') },
              ] as const
            "
            :disabled="!canShare"
            reselect
            @change="changeShared({ notifications: $event })"
          />
        </div>
        <SettingRow
          :label="t('collectionsUi.channel.overview.groupMentionsName')"
          :description="t('collectionsUi.channel.overview.groupMentionsDescription')"
        >
          <AppSegmented
            :model-value="shared?.groupMentions ?? 'ops'"
            :label="t('collectionsUi.channel.overview.groupMentionsLabel')"
            :options="
              [
                { value: 'all', label: t('collectionsUi.channel.overview.everyone') },
                { value: 'ops', label: t('collectionsUi.channel.overview.operators') },
                { value: 'off', label: t('collectionsUi.channel.overview.off') },
              ] as const
            "
            :disabled="!canShare"
            reselect
            @change="changeShared({ groupMentions: $event })"
          />
        </SettingRow>
        <SettingRow
          :label="t('collectionsUi.channel.overview.markNsfw')"
          :description="t('collectionsUi.channel.overview.markNsfwHelp')"
        >
          <AppSwitch
            :model-value="shared?.nsfw === true"
            :disabled="!canShare"
            :aria-label="t('collectionsUi.channel.overview.markNsfw')"
            @update:model-value="changeShared({ nsfw: $event })"
          />
        </SettingRow>
        <SettingRow
          :label="t('collectionsUi.channel.overview.serverViews')"
          :description="t('collectionsUi.channel.overview.serverViewsHelp')"
        >
          <AppSegmented
            :model-value="serverViews"
            :label="t('collectionsUi.channel.overview.serverViewsLabel')"
            :options="
              [
                { value: 'auto', label: t('collectionsUi.channel.overview.serverViewsAuto') },
                {
                  value: 'include',
                  label: t('collectionsUi.channel.overview.serverViewsInclude'),
                },
                {
                  value: 'exclude',
                  label: t('collectionsUi.channel.overview.serverViewsExclude'),
                },
              ] as const
            "
            :disabled="!canShare"
            reselect
            @change="changeShared({ serverViews: $event })"
          />
        </SettingRow>
        <div class="setting-row channel-tags grid gap-2.5">
          <span class="setting-copy flex flex-col gap-[1px] min-w-0"
            ><strong :id="tagsHeadingId">{{ t('collectionsUi.channel.overview.tags') }}</strong
            ><small>{{ t('collectionsUi.channel.overview.tagsHelp') }}</small></span
          >
          <div
            v-if="tagOptions.length"
            class="flex flex-wrap gap-1.5"
            role="group"
            :aria-labelledby="tagsHeadingId"
          >
            <button
              v-for="id in tagOptions"
              :key="id"
              type="button"
              class="channel-tag inline-flex h-7 items-center gap-1.5 rounded-full bg-secondary/45 px-3 text-[length:var(--ui-caption)] font-[550] text-muted-foreground shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--border)_55%,transparent)] transition-colors enabled:hover:bg-accent enabled:hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60 aria-pressed:bg-selection aria-pressed:text-primary aria-pressed:shadow-[inset_0_0_0_1px_var(--primary)] [@media(pointer:coarse)]:h-9"
              :aria-pressed="tags.includes(id)"
              :disabled="!canShare"
              @click="toggleTag(id)"
            >
              <AppIcon
                :name="tags.includes(id) ? 'check' : 'tag'"
                :size="13"
              />{{ tagName(id) }}
            </button>
          </div>
          <small
            v-else
            class="text-faint"
            >{{ t('collectionsUi.channel.overview.noServerTags') }}</small
          >
        </div>
      </div>
      <FieldHint
        v-if="participation"
        class="server-views-state"
        role="status"
        >{{ participation }}</FieldHint
      >
    </section>
    <section class="setting-group grid gap-3.5">
      <h3>{{ t('collectionsUi.channel.overview.you') }}</h3>
      <div class="setting-card">
        <div class="setting-row flex items-center justify-between gap-4">
          <span class="setting-copy flex flex-col gap-[1px] flex-1 min-w-0"
            ><strong>{{ t('collectionsUi.channel.overview.yourNotifications') }}</strong
            ><small>{{ t('collectionsUi.channel.overview.personalHelp') }}</small></span
          >
        </div>
        <div class="setting-row flex items-center justify-between gap-4">
          <span class="setting-copy flex flex-col gap-[1px] flex-1 min-w-0"
            ><strong>{{ t('collectionsUi.channel.overview.leaveChannel') }}</strong
            ><small>{{ t('collectionsUi.channel.overview.leaveHelp') }}</small></span
          >
          <UiButton
            variant="destructive"
            size="sm"
            @click="leave"
          >
            {{ t('collectionsUi.channel.overview.leave') }}
          </UiButton>
        </div>
      </div>
    </section>
  </div>
</template>
