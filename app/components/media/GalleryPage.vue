<script setup lang="ts" vapor>
import { useQuery } from '@pinia/colada'
import type { LinkCard, LinkSource } from '../../../shared/types/chat'
import { GALLERY_TAG, galleryFilter } from '../../../shared/utils/gallery'
import {
  linkQueryParams,
  linksQuery,
  linksRevision,
  linksClassificationOverrides,
  updateLinkClassifications,
} from '../../queries/links'
import { useCursorPages } from '../../composables/shared/useCursorPages'
import { defaultContentView, type ContentView } from '../../../shared/preferences'

/**
 * Images and GIFs posted in your channels, newest first, as a wall of pictures. From a channel
 * it is that channel's own gallery. Otherwise it is the server-wide Gallery: channels tagged
 * gallery that take part in server-wide views. NSFW channels stay out until Include NSFW is on,
 * which is stored with your preferences. Built from the link catalog of your own history, so a
 * picture only ever comes from posts you can read.
 */
const props = defineProps<{ conversationId?: string }>()
const emit = defineEmits<{ close: []; open: [source: LinkSource]; all: [] }>()
const chat = useChatStore()
const { t, n } = useI18n()
const errorMessage = (value: unknown) => errorText(value, (key) => t(key))

const channel = computed(() =>
  chat.data?.conversations.find(
    (c) => c.id === props.conversationId && c.kind === 'channel' && !c.party,
  ),
)
const serverWide = computed(() => !channel.value)

const preferences = usePreferencesStore()
const stored = computed<ContentView>(
  () => preferences.preferences.contentViews.gallery ?? defaultContentView,
)
const includeNsfw = computed(() => stored.value.includeNsfw)
function setIncludeNsfw(on: boolean) {
  preferences.update({
    contentViews: {
      ...preferences.preferences.contentViews,
      gallery: { ...stored.value, includeNsfw: on },
    },
  })
}
const { query: tagList, channelsWith } = useChannelTags(serverWide)
/** No channel you're in has the gallery tag, so the server-wide Gallery can't list anything. */
const noGalleryChannel = computed(
  () => serverWide.value && !!tagList.data.value && !channelsWith([GALLERY_TAG]).size,
)

const filter = computed(() =>
  galleryFilter({ conversationId: channel.value?.id, includeNsfw: includeNsfw.value }),
)
const first = useQuery(() => linksQuery(filter.value))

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

/** Pages after the first, loaded on demand; dropped whenever the listing may have changed. */
const { items, cursor, loadMore, loadingMore, moreError } = useCursorPages<LinkCard>({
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
const loading = computed(() => first.isLoading.value && !first.data.value)
const failed = computed(() => !!first.error.value && !first.data.value)
const offline = computed(() => chat.status === 'offline')
const offlineText = computed(() => t('collectionsUi.gallery.offline'))
const indexingText = computed(() => t('collectionsUi.links.indexing'))
useAnnouncedStatus(() => (offline.value ? offlineText.value : ''))
useAnnouncedStatus(() => (first.data.value?.indexing ? indexingText.value : ''))

function jump(source: LinkSource) {
  if (!chat.data?.conversations.some((c) => c.id === source.conversationId))
    return chat.notify(t('collectionsUi.links.channelClosed'))
  emit('open', source)
}
</script>
<template>
  <WorkspacePage
    :title="t('collectionsUi.gallery.title')"
    :description="
      channel
        ? t('collectionsUi.gallery.channelDescription', { channel: channel.name })
        : t('collectionsUi.gallery.description')
    "
    :meta="
      items.length
        ? t(
            cursor ? 'collectionsUi.gallery.metaMore' : 'collectionsUi.gallery.meta',
            { count: n(items.length) },
            items.length,
          )
        : undefined
    "
    @close="emit('close')"
    ><WorkspaceToolbar>
      <div
        class="gallery-filters flex min-h-7 flex-wrap items-center gap-2 text-[length:var(--ui-caption)] font-[550] text-muted-foreground"
      >
        <template v-if="channel">
          <span class="inline-flex items-center gap-1.5"
            ><AppIcon
              name="hash"
              :size="13"
            />{{ channel.name }}</span
          >
          <UiButton
            variant="link"
            size="text"
            class="gallery-all ml-auto"
            @click="emit('all')"
          >
            {{ t('collectionsUi.gallery.showAll') }}
          </UiButton>
        </template>
        <label
          v-else
          class="gallery-nsfw ml-auto inline-flex items-center gap-2"
          :title="t('collectionsUi.gallery.includeNsfwHelp')"
        >
          <AppSwitch
            :model-value="includeNsfw"
            :aria-description="t('collectionsUi.gallery.includeNsfwHelp')"
            @update:model-value="setIncludeNsfw"
          />{{ t('collectionsUi.links.includeNsfw') }}
        </label>
      </div>
    </WorkspaceToolbar>
    <p
      v-if="offline"
      class="saved-offline mx-4 mt-0 mb-2 text-[13px] text-muted-foreground"
    >
      {{ offlineText }}
    </p>
    <p
      v-if="first.data.value?.indexing"
      class="saved-offline mx-4 mt-0 mb-2 text-[13px] text-muted-foreground"
    >
      {{ indexingText }}
    </p>
    <div class="gallery-results min-h-0 flex-1 overflow-y-auto px-4 pb-4 max-[700px]:px-1.5">
      <WorkspaceLoading
        v-if="loading"
        :label="t('collectionsUi.gallery.loading')"
      />
      <EmptyState
        v-else-if="failed"
        role="alert"
      >
        <AppIcon
          name="alert"
          :size="27"
        />
        <p>
          {{ t('collectionsUi.gallery.loadFailed', { error: errorMessage(first.error.value) }) }}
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
          name="image"
          :size="28"
        />
        <template v-if="noGalleryChannel">
          <p>{{ t('collectionsUi.gallery.noGalleryChannel') }}</p>
          <small class="max-w-[46ch] text-muted-foreground">{{
            t('collectionsUi.gallery.noGalleryChannelHint')
          }}</small>
        </template>
        <p v-else-if="channel">
          {{ t('collectionsUi.gallery.noImagesInChannel', { channel: channel.name }) }}
        </p>
        <template v-else>
          <p>{{ t('collectionsUi.gallery.noServerImages') }}</p>
          <small class="max-w-[46ch] text-muted-foreground"
            >{{ t('collectionsUi.gallery.serverScopeHint') }}
            <template v-if="!includeNsfw">{{
              t('collectionsUi.links.nsfwScopeHint')
            }}</template></small
          >
        </template>
      </EmptyState>
      <ul
        v-else
        class="gallery-list m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(calc(180px*var(--interface-scale,1)),1fr))] gap-3 p-0 max-[700px]:grid-cols-[repeat(auto-fill,minmax(140px,1fr))] max-[700px]:gap-1.5"
        :aria-label="t('collectionsUi.gallery.list')"
      >
        <GalleryCard
          v-for="card in items"
          :key="card.identity"
          :card="card"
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
        v-if="!loading && cursor && !failed"
        variant="link"
        size="text"
        class="gallery-more mt-3 mr-auto mb-0 ml-auto block"
        :disabled="loadingMore"
        @click="loadMore"
      >
        {{
          loadingMore
            ? t('collectionsUi.links.loadingMore')
            : moreError
              ? t('common.tryAgain')
              : t('collectionsUi.gallery.loadOlder')
        }}
      </UiButton>
    </div>
  </WorkspacePage>
</template>
