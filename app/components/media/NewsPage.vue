<script setup lang="ts" vapor>
import { useQuery } from '@pinia/colada'
import type { LinkCard, LinkSource } from '../../../shared/types/chat'
import type { TagChip, TagKey, TagSuggestion } from '../shared/TagQueryField.vue'
import {
  channelChoiceLabel,
  channelSelectable,
  linkHostFilter,
} from '../../../shared/utils/link-catalog'
import {
  linkQueryParams,
  linksListed,
  linksQuery,
  linksRevision,
  linksClassificationOverrides,
  updateLinkClassifications,
  postedIn,
} from '../../queries/links'
import { useCursorPages } from '../../composables/shared/useCursorPages'
import { defaultContentView, type ContentView } from '../../../shared/preferences'
import {
  isNewsChannel,
  newsChannels,
  newsFilter,
  newsListed,
  NEWS_TAG,
} from '../../../shared/utils/news'

/**
 * News: links posted in channels whose operators tagged them News, read as a feed, newest
 * first. Without chosen channels it is the server-wide feed, which follows the same rules as
 * Links: secret, private, invite-only and keyed channels stay out unless their operators include
 * them, and NSFW channels stay out until Include NSFW is on. A channel's own feed lists every
 * story you hold there. Built from your own history on the server; Include NSFW is stored with
 * your preferences.
 */
const props = defineProps<{ conversationId?: string }>()
const emit = defineEmits<{ close: []; open: [source: LinkSource] }>()
const chat = useChatStore()
const { t, n } = useI18n()
const errorMessage = (value: unknown) => errorText(value, (key) => t(key))
const translate = (key: string, values?: Record<string, string | number>, plural?: number) =>
  t(
    key,
    Object.fromEntries(
      Object.entries(values ?? {}).map(([name, value]) => [
        name,
        typeof value === 'number' ? n(value) : value,
      ]),
    ),
    { plural },
  )

const conversation = (id: string) => chat.data?.conversations.find((c) => c.id === id)
/** The channel the feed was opened from, tagged News or not (its empty state explains). */
const channel = computed(() => {
  const c = props.conversationId ? conversation(props.conversationId) : undefined
  return c?.kind === 'channel' && !c.party ? c : undefined
})
const channels = computed(() => newsChannels(chat.data?.conversations ?? []))
/** Chosen channels; none is the server-wide feed. Channels closed meanwhile drop out. */
const chosen = ref<string[]>(channel.value ? [channel.value.id] : [])
watch(
  () => props.conversationId,
  () => (chosen.value = channel.value ? [channel.value.id] : []),
)
const picked = computed(() => chosen.value.filter((id) => !!conversation(id)))
const serverWide = computed(() => !picked.value.length)
/** Chosen channels that aren't tagged News: the server lists nothing from them. */
const untagged = computed(() => picked.value.filter((id) => !isNewsChannel(conversation(id))))
/**
 * The one chosen channel is tagged News but you left it or were kicked: News lists only
 * channels you're in, so its feed is empty for that reason, not for a missing tag.
 */
const left = computed(() => {
  const c = picked.value.length === 1 ? conversation(picked.value[0]!) : undefined
  return (
    !!c &&
    !isNewsChannel(c) &&
    (c.joined === false || !!c.kicked) &&
    !!c.channelSettings?.tags?.includes(NEWS_TAG)
  )
})

const preferences = usePreferencesStore()
const stored = computed<ContentView>(
  () => preferences.preferences.contentViews.news ?? defaultContentView,
)
const includeNsfw = computed(() => stored.value.includeNsfw)
function storeNsfw(on: boolean) {
  preferences.update({
    contentViews: {
      ...preferences.preferences.contentViews,
      news: { ...stored.value, includeNsfw: on },
    },
  })
}

const network = ref('')
const query = ref('')
const hostInput = ref('')
const debounced = ref('')
const debouncedHost = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
/** What has been typed, without a filter token still being written (`in:#ne`). */
const typed = computed(() => query.value.replace(/(^|\s)(?:in|network|host):\S*$/i, '').trim())
watch([typed, hostInput], ([q, host]) => {
  clearTimeout(timer)
  timer = setTimeout(() => {
    debounced.value = q
    debouncedHost.value = host.trim()
  }, 220)
})
onBeforeUnmount(() => clearTimeout(timer))
const hostFilter = computed(() => linkHostFilter(debouncedHost.value, translate))
const problem = computed(() => ('error' in hostFilter.value && hostFilter.value.error) || '')

const networks = computed(() => chat.data?.networks ?? [])
const filter = computed(() =>
  newsFilter({
    conversations: picked.value,
    network: network.value,
    q: debounced.value,
    host: 'host' in hostFilter.value ? hostFilter.value.host : '',
    includeNsfw: includeNsfw.value,
  }),
)
const listed = (id: string) =>
  newsListed(conversation(id), { conversations: picked.value, includeNsfw: includeNsfw.value })

const pickerLabel = computed(() =>
  channelChoiceLabel(
    picked.value.map((id) => conversation(id)?.name ?? ''),
    translate,
  ),
)
function clearFilters() {
  query.value = ''
  debounced.value = ''
  hostInput.value = ''
  debouncedHost.value = ''
  network.value = ''
}
// Nothing to ask while no chosen channel is a news channel.
const first = useQuery(() => ({
  ...linksQuery(filter.value),
  enabled: !(picked.value.length && untagged.value.length === picked.value.length),
}))

// Retained sources stay gated until a request started after their update succeeds.
watch(
  [linksRevision, filter],
  async ([revision]) => {
    if (!linksClassificationOverrides.size) return
    try {
      await first.refetch()
      if (!first.error.value && first.data.value)
        updateLinkClassifications(first.data.value, revision)
    } catch {
      // Keep unknown sources gated until a later successful refresh.
    }
  },
  { immediate: true },
)

const { items, cursor, loadMore, loadingMore, moreError, reset } = useCursorPages<LinkCard>({
  firstPage: first.data,
  resetOn: [filter, linksRevision],
  itemKey: (card) => card.identity,
  load: async (cursor, signal) => {
    const revision = linksRevision.value
    const page = await apiClient().links(linkQueryParams(filter.value, cursor), signal)
    updateLinkClassifications(page, revision)
    return page
  },
})
/** Stories posted in the shown channels since the first page loaded (see LinksPage). */
const networkOf = (id: string) => conversation(id)?.networkId
const postedAtLoad = ref(postedIn(filter.value, networkOf, listed))
watch(
  () => first.data.value,
  () => (postedAtLoad.value = postedIn(filter.value, networkOf, listed)),
)
const newPosted = computed(() => postedIn(filter.value, networkOf, listed) > postedAtLoad.value)
function showNew() {
  reset()
  void first.refetch()
}

// The posts this feed lists, so the chat store refreshes it when one of them changes. Links
// often lists the same posts; each view owns its entries (see ListedPosts).
watch(
  items,
  (list) =>
    linksListed.set(
      'news',
      list.flatMap((card) => card.sources.map((source) => source.messageId)),
    ),
  { immediate: true },
)
onBeforeUnmount(() => linksListed.release('news'))
const loading = computed(
  () =>
    typed.value !== debounced.value ||
    hostInput.value.trim() !== debouncedHost.value ||
    (first.isLoading.value && !first.data.value),
)
const offline = computed(() => chat.status === 'offline')
const offlineText = computed(() => t('collectionsUi.news.offline'))
const indexingText = computed(() => t('collectionsUi.links.indexing'))
useAnnouncedStatus(() => (offline.value ? offlineText.value : ''))
useAnnouncedStatus(() => (first.data.value?.indexing ? indexingText.value : ''))
useAnnouncedStatus(() => problem.value)
const filtered = computed(() => !!(debounced.value || filter.value.network || filter.value.host))
useAnnouncedStatus(() =>
  filtered.value && !loading.value && !problem.value && !first.error.value
    ? t(
        cursor.value ? 'collectionsUi.news.countFoundMore' : 'collectionsUi.news.countFound',
        { count: n(items.value.length) },
        items.value.length,
      )
    : '',
)

function jump(source: LinkSource) {
  if (!conversation(source.conversationId))
    return chat.notify(t('collectionsUi.links.channelClosed'))
  emit('open', source)
}

/** The filters as chips in the search box: `in:` news channels, `network:` and `host:`. */
const field = ref<{ focus: () => void; start: (key: string) => void } | null>(null)
const newsKeys = computed<TagKey[]>(() =>
  [
    // Offered while a news channel is left to choose, so the empty state's in: hint holds.
    { key: 'in', icon: 'hash', show: channels.value.some((c) => !picked.value.includes(c.id)) },
    { key: 'network', icon: 'globe', show: networks.value.length > 1 && serverWide.value },
    { key: 'host', icon: 'link', show: true },
  ]
    .filter((k) => k.show)
    .map((k) => ({ key: k.key, icon: k.icon, label: t(`collectionsUi.news.tags.${k.key}`) })),
)
const newsChips = computed<TagChip[]>(() => [
  ...picked.value.map((value) => ({ key: 'in', value })),
  ...(network.value && serverWide.value ? [{ key: 'network', value: network.value }] : []),
  ...(hostInput.value ? [{ key: 'host', value: hostInput.value }] : []),
])
function chipLabel(chip: TagChip) {
  if (chip.key === 'in') return `#${conversation(chip.value)?.name ?? ''}`
  if (chip.key === 'network') return networks.value.find((x) => x.id === chip.value)?.name ?? ''
  return chip.value
}
function suggest(key: string, q: string): TagSuggestion[] {
  const matches = (label: string) => !q || label.toLowerCase().includes(q)
  switch (key) {
    case 'in':
      return channels.value
        .filter((c) => !picked.value.includes(c.id) && channelSelectable(picked.value, c.id))
        .filter((c) => matches(c.name))
        .slice(0, 8)
        .map((c) => ({
          id: `in-${c.id}`,
          label: `#${c.name}`,
          detail: networks.value.find((x) => x.id === c.networkId)?.name,
          icon: 'hash',
          value: c.id,
        }))
    case 'network':
      return networks.value
        .filter((x) => x.id !== network.value && matches(x.name))
        .map((x) => ({ id: `network-${x.id}`, label: x.name, icon: 'globe', value: x.id }))
    case 'host': {
      const hosts = [...new Set(items.value.map((card) => card.host))].filter(
        (host) => host && matches(host),
      )
      return [...(q && !hosts.includes(q) ? [q] : []), ...hosts]
        .slice(0, 8)
        .map((host) => ({ id: `host-${host}`, label: host, icon: 'link', value: host }))
    }
    default:
      return []
  }
}
function addChip(chip: TagChip) {
  if (chip.key === 'in') {
    if (channelSelectable(picked.value, chip.value)) chosen.value = [...picked.value, chip.value]
  } else if (chip.key === 'network') network.value = chip.value
  else if (chip.key === 'host') hostInput.value = chip.value
}
function removeChip(chip: TagChip) {
  if (chip.key === 'in') chosen.value = picked.value.filter((id) => id !== chip.value)
  else if (chip.key === 'network') network.value = ''
  else if (chip.key === 'host') hostInput.value = ''
}

const selected = ref(0)
watch(items, (list) => (selected.value = Math.min(selected.value, Math.max(0, list.length - 1))))
const list = ref<HTMLElement | null>(null)
function keys(event: KeyboardEvent) {
  if (problem.value || loading.value) {
    if (event.key === 'Enter') event.preventDefault()
    return
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const count = items.value.length
    if (!count) return
    selected.value = (selected.value + (event.key === 'ArrowDown' ? 1 : -1) + count) % count
    nextTick(() => list.value?.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest' }))
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const source = items.value[selected.value]?.sources[0]
    if (source) jump(source)
  }
}
</script>
<template>
  <WorkspacePage
    :title="t('collectionsUi.news.title')"
    :description="t('collectionsUi.news.description')"
    :meta="
      items.length
        ? t(
            cursor ? 'collectionsUi.news.metaMore' : 'collectionsUi.news.meta',
            { count: n(items.length) },
            items.length,
          )
        : undefined
    "
    @close="emit('close')"
    ><WorkspaceToolbar>
      <div class="news-filters flex flex-wrap items-center gap-2">
        <TagQueryField
          ref="field"
          v-model:text="query"
          class="basis-full"
          :keys="newsKeys"
          :chips="newsChips"
          :suggest="suggest"
          :chip-label="chipLabel"
          :menu="false"
          :placeholder="t('collectionsUi.news.filter')"
          :label="t('collectionsUi.news.filterLabel')"
          @add="addChip"
          @remove="removeChip"
          @clear="((chosen = []), clearFilters())"
          @keydown="keys"
        />
        <div
          class="flex basis-full flex-wrap gap-1.5"
          role="group"
          :aria-label="t('collectionsUi.links.filters')"
        >
          <button
            v-for="k in newsKeys"
            :key="k.key"
            type="button"
            class="inline-flex h-7 items-center gap-1.5 rounded-full bg-secondary/45 px-3 text-[length:var(--ui-caption)] font-[550] text-muted-foreground shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--border)_55%,transparent)] transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:h-9"
            @click="field?.start(k.key)"
          >
            <AppIcon
              :name="k.icon"
              :size="13"
            />{{ k.label }}
          </button>
          <label
            v-if="serverWide"
            class="news-nsfw ml-auto inline-flex min-h-7 items-center gap-2 text-[length:var(--ui-caption)] font-[550] text-muted-foreground"
            :title="t('collectionsUi.news.includeNsfwHelp')"
          >
            <AppSwitch
              :model-value="includeNsfw"
              :aria-description="t('collectionsUi.news.includeNsfwHelp')"
              @update:model-value="storeNsfw"
            />{{ t('collectionsUi.links.includeNsfw') }}
          </label>
        </div>
        <p
          v-if="problem"
          class="m-0 basis-full text-[length:var(--ui-caption)] text-destructive"
        >
          {{ problem }}
        </p>
      </div>
    </WorkspaceToolbar>
    <p
      v-if="offline"
      class="mx-4 mt-0 mb-2 text-[13px] text-muted-foreground"
    >
      {{ offlineText }}
    </p>
    <p
      v-if="first.data.value?.indexing"
      class="mx-4 mt-0 mb-2 text-[13px] text-muted-foreground"
    >
      {{ indexingText }}
    </p>
    <UiButton
      v-else-if="newPosted && !loading"
      variant="link"
      size="text"
      class="news-new mx-4 mt-0 mb-2 self-start"
      @click="showNew"
    >
      {{ t('collectionsUi.news.newPosted') }}
    </UiButton>
    <div
      ref="list"
      class="min-h-0 flex-1 overflow-y-auto px-4 pb-4 max-[700px]:px-1.5"
    >
      <div class="mx-auto w-full max-w-[52rem]">
        <EmptyState v-if="problem">
          <AppIcon
            name="alert"
            :size="27"
          />
          <p>{{ problem }}</p>
        </EmptyState>
        <EmptyState v-else-if="picked.length && untagged.length === picked.length">
          <AppIcon
            name="newspaper"
            :size="28"
          />
          <p v-if="left">
            {{ t('collectionsUi.news.notInChannel', { channel: pickerLabel }) }}
          </p>
          <p v-else>
            {{
              t(
                'collectionsUi.news.notNewsChannel',
                { channels: pickerLabel, count: n(picked.length) },
                picked.length,
              )
            }}
          </p>
          <small
            v-if="!left"
            class="max-w-[46ch] text-muted-foreground"
            >{{ t('collectionsUi.news.tagHint') }}</small
          >
          <UiButton
            v-if="channels.length"
            variant="link"
            size="text"
            @click="chosen = []"
          >
            {{ t('collectionsUi.news.allNews') }}
          </UiButton>
        </EmptyState>
        <WorkspaceLoading
          v-else-if="loading"
          :label="t('collectionsUi.news.loading')"
        />
        <EmptyState
          v-else-if="first.error.value && !first.data.value"
          role="alert"
        >
          <AppIcon
            name="alert"
            :size="27"
          />
          <p>
            {{ t('collectionsUi.news.loadFailed', { error: errorMessage(first.error.value) }) }}
          </p>
          <UiButton
            variant="link"
            size="text"
            @click="first.refetch()"
          >
            {{ t('common.tryAgain') }}
          </UiButton>
        </EmptyState>
        <EmptyState v-else-if="!items.length">
          <AppIcon
            name="newspaper"
            :size="28"
          />
          <template v-if="filtered">
            <p>{{ t('collectionsUi.news.noMatches') }}</p>
            <UiButton
              variant="link"
              size="text"
              @click="clearFilters"
            >
              {{ t('collectionsUi.links.clearFilters') }}
            </UiButton>
          </template>
          <p v-else-if="picked.length === 1">
            {{ t('collectionsUi.news.noStoriesInChannel', { channel: pickerLabel }) }}
          </p>
          <p v-else-if="picked.length">
            {{ t('collectionsUi.news.noStoriesInChannels') }}
          </p>
          <template v-else-if="!channels.length">
            <p>{{ t('collectionsUi.news.noNewsChannels') }}</p>
            <small class="max-w-[46ch] text-muted-foreground">{{
              t('collectionsUi.news.tagHint')
            }}</small>
          </template>
          <template v-else>
            <p>{{ t('collectionsUi.news.noServerStories') }}</p>
            <small class="max-w-[46ch] text-muted-foreground"
              >{{ t('collectionsUi.news.serverScopeHint') }}
              <template v-if="!includeNsfw">{{
                t('collectionsUi.links.nsfwScopeHint')
              }}</template></small
            >
          </template>
        </EmptyState>
        <ul
          v-else
          class="news-list m-0 flex list-none flex-col gap-3 p-0"
          :aria-label="t('collectionsUi.news.list')"
        >
          <NewsItem
            v-for="(card, index) in items"
            :key="card.identity"
            :card="card"
            :class="{ 'is-selected': index === selected }"
            @focusin="selected = index"
            @jump="jump"
          />
        </ul>
        <UiAlert
          v-if="moreError"
          as="p"
          variant="destructive"
          presentation="inline"
          class="form-error mt-3"
        >
          {{ t('collectionsUi.links.loadMoreFailed', { error: errorMessage(moreError) }) }}
        </UiAlert>
        <UiButton
          v-if="!problem && !loading && cursor && !(first.error.value && !first.data.value)"
          variant="link"
          size="text"
          class="block mt-2 mr-auto mb-0 ml-auto"
          :disabled="loadingMore"
          @click="loadMore"
        >
          {{
            loadingMore
              ? t('collectionsUi.links.loadingMore')
              : moreError
                ? t('common.tryAgain')
                : t('collectionsUi.news.loadOlder')
          }}
        </UiButton>
      </div>
    </div>
    <WorkspaceFooter>
      <span><kbd>↑</kbd> <kbd>↓</kbd> {{ t('collectionsUi.links.keyboardChoose') }}</span
      ><span><kbd>↵</kbd> {{ t('collectionsUi.links.keyboardJump') }}</span
      ><span
        ><kbd>{{ t('workspaceUi.shortcuts.keys.escape') }}</kbd>
        {{ t('collectionsUi.links.keyboardReturn') }}</span
      >
    </WorkspaceFooter></WorkspacePage
  >
</template>
