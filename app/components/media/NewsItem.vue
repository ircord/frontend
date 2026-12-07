<script setup lang="ts">
import type { LinkCard, LinkSource } from '../../../shared/types/chat'
import { linkTitle, openableLink } from '../../../shared/utils/link-catalog'
import { linkMediaReasonKey, publicMediaURL } from '../../../shared/utils/link-media'
import { maskedLinkLabels } from '../../../shared/utils/masked-links'
import { parseMessageLink } from '../../../shared/utils/message-links'
import { offlineStatus } from '../../utils/offline-archive'
import { relativeTime } from '../../../shared/utils/devices'
import { sourcePlaces } from '../../../shared/utils/news'

/**
 * One story in News: headline, site, summary and picture from the newest post's preview (the
 * request and cache the timeline uses), then who shared it where and when. The picture box and
 * the summary lines are reserved, so a row keeps its height while the preview loads.
 */
defineOptions({ inheritAttrs: false })
const props = defineProps<{ card: LinkCard }>()
const emit = defineEmits<{ jump: [source: LinkSource] }>()
const attrs = useAttrs()
const chat = useChatStore()
const { t, n, locale } = useI18n()
const $t = t
const { blocked, revealed, reveal } = useLinkCardSensitivity(() => props.card)
const hidden = computed(() => !!blocked.value && !revealed.value)

const { full } = useTimeFormat()
const ago = (iso: string) =>
  relativeTime(iso, Date.now(), locale.value, (key, values) =>
    t(`mediaUi.devices.${key}`, values ?? {}),
  )
const conversation = (id: string) => chat.data?.conversations.find((c) => c.id === id)
const networkName = (id: string) =>
  chat.data?.networks.find((x) => x.id === id)?.name ?? t('mediaUi.linkCatalog.unknownNetwork')
const place = (s: LinkSource) => {
  const c = conversation(s.conversationId)
  return c ? `#${c.name}` : t('mediaUi.linkCatalog.closedChannel')
}
const author = (s: LinkSource) =>
  chat.member(s.senderId, s.networkId)?.displayName ||
  chat.member(s.senderId, s.networkId)?.nick ||
  t('mediaUi.linkCatalog.unknownAuthor')
const latest = computed(() => props.card.sources[0])
/**
 * The channels behind the newest posts the server returned, newest first, once each. Older posts
 * aren't returned, so with more posts than sources the line says "most recently".
 */
const places = computed(() =>
  sourcePlaces(props.card.sources, place, (s, label) =>
    t('collectionsUi.news.placeOnNetwork', { place: label, network: networkName(s.networkId) }),
  ),
)
const shared = computed(() => {
  const count = props.card.count
  const channels = places.value.join(', ')
  if (count > props.card.sources.length)
    return t('collectionsUi.news.sharedRecently', { count: n(count), channels }, count)
  if (places.value.length > 1)
    return t('collectionsUi.news.sharedIn', { count: n(count), channels }, count)
  return t('mediaUi.linkCatalog.postedTimes', { count: n(count) }, count)
})
/** What the newest post said besides the link. A masked link reads as its text. */
const remark = computed(() =>
  maskedLinkLabels(latest.value?.excerpt ?? '')
    .replace(/\bhttps?:\/\/\S+/gi, '')
    .replace(/[\s:–—-]+$/, '')
    .trim(),
)

const root = ref<HTMLElement | null>(null)
const { preload, visible } = useEmbedVisibility(root)
const instanceOrigin = useInstanceOrigin()
const messageLink = computed(() => parseMessageLink(props.card.url, instanceOrigin()))
// Nothing is requested for a hidden story: its preview could show what the notice hides.
const { content, expired, pending, context } = useEmbed({
  url: () => props.card.url,
  message: () =>
    latest.value
      ? { id: latest.value.messageId, conversationId: latest.value.conversationId }
      : undefined,
  nearby: () => !hidden.value && !messageLink.value && preload.value,
  visible: () => !hidden.value && visible.value,
  surface: 'catalog',
})
const offline = computed(() => offlineStatus.value.offline)
const title = computed(
  () => content.value?.card?.title || content.value?.title || linkTitle(props.card),
)
const site = computed(() => content.value?.card?.site || props.card.host)
const summary = computed(() => content.value?.card?.description || content.value?.description)
/** The page's picture, or a video's thumbnail; never a player in a feed row. */
const image = computed(() =>
  expired.value || offline.value
    ? ''
    : publicMediaURL(content.value?.card?.image || content.value?.widget?.thumbnail || ''),
)
const icon = computed(() =>
  expired.value || offline.value ? '' : publicMediaURL(content.value?.card?.icon || ''),
)
const imageFailed = ref(false)
const iconFailed = ref(false)
watch(image, () => (imageFailed.value = false))
watch(icon, () => (iconFailed.value = false))
/** Why there is no summary: offline, loading, expired or a preview the site refused. */
const reason = computed(() => {
  if (messageLink.value) return ''
  if (offline.value) return t('workspaceUi.links.offline')
  if (preload.value && pending.value && !content.value) return t('mediaUi.linkPreview.loading')
  if (expired.value) return t('mediaUi.linkPreview.expired')
  if (context.value.failed) return t(linkMediaReasonKey('fetch_failed'))
  const code = content.value?.card?.reason
  return code && code !== 'no_oembed' ? t(linkMediaReasonKey(code)) : ''
})
const placeholderIcon = computed(() =>
  props.card.kind === 'youtube' || props.card.kind === 'video'
    ? 'play'
    : props.card.kind === 'audio'
      ? 'audio'
      : 'link',
)
const href = computed(() => (openableLink(props.card.url) ? props.card.url : undefined))
</script>
<template>
  <li
    ref="root"
    v-bind="attrs"
    class="news-item group relative flex min-w-0 gap-4 rounded-[14px] border border-solid border-border/60 bg-card p-3 transition-[border-color,box-shadow] [background:linear-gradient(180deg,color-mix(in_srgb,var(--raised)_45%,var(--card)),var(--card))] hover:border-primary/45 [&.is-selected]:border-primary [&.is-selected]:shadow-[0_0_0_1px_var(--accent)] max-[700px]:gap-3 max-[700px]:p-2.5"
  >
    <button
      v-if="hidden"
      type="button"
      class="news-item-hidden flex w-full min-w-0 items-center gap-4 text-left max-[700px]:gap-3"
      @click="reveal"
    >
      <span class="flex min-w-0 flex-1 flex-col gap-1">
        <strong>{{
          t(
            blocked === 'nsfw'
              ? 'mediaUi.linkCatalog.nsfw'
              : 'mediaUi.linkCatalog.unknownClassification',
          )
        }}</strong>
        <span class="text-[length:var(--ui-small)] text-muted-foreground">{{
          t(
            blocked === 'nsfw'
              ? 'mediaUi.linkCatalog.nsfwHint'
              : 'mediaUi.linkCatalog.unknownClassificationHint',
          )
        }}</span>
      </span>
      <span
        aria-hidden="true"
        class="news-item-picture relative grid aspect-video w-44 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-secondary max-[700px]:w-28"
      >
        <span class="absolute inset-0 flex items-center justify-center gap-3 opacity-50 blur-lg">
          <span class="h-12 w-14 rounded-full bg-muted-foreground/30" />
          <span class="h-10 w-16 rounded-full bg-primary/30" />
        </span>
      </span>
    </button>
    <template v-else>
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <div
          class="news-item-site flex min-w-0 items-center gap-1.5 text-[length:var(--ui-caption)] text-muted-foreground"
        >
          <AppImage
            v-if="icon && !iconFailed"
            :src="icon"
            width="14"
            height="14"
            alt=""
            class="size-3.5 shrink-0 rounded-[3px]"
            referrerpolicy="no-referrer"
            @error="iconFailed = true"
          /><AppIcon
            v-else
            name="link"
            :size="12"
            class="shrink-0"
          /><span class="min-w-0 truncate font-[550]">{{ site }}</span
          ><span aria-hidden="true">·</span
          ><time
            class="shrink-0 tabular-nums"
            :datetime="card.lastPostedAt"
            :title="
              latest
                ? t('mediaUi.linkCatalog.timeWithNetwork', {
                    time: full(card.lastPostedAt),
                    network: networkName(latest.networkId),
                  })
                : t('mediaUi.linkCatalog.timeOnly', { time: full(card.lastPostedAt) })
            "
            >{{ ago(card.lastPostedAt) }}</time
          >
        </div>
        <h3 class="m-0 min-w-0 text-[length:var(--ui-text)] leading-snug font-[650]">
          <a
            v-if="href"
            class="news-item-title line-clamp-2 text-foreground wrap-anywhere hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            :href="href"
            target="_blank"
            rel="noopener noreferrer nofollow"
            >{{ title }}</a
          ><span
            v-else
            class="news-item-title line-clamp-2 wrap-anywhere"
            >{{ title }}</span
          >
        </h3>
        <!-- Two lines are kept for the summary, so a preview that arrives never moves the row. -->
        <p
          class="news-item-summary m-0 line-clamp-2 min-h-[2lh] text-[length:var(--ui-small)] leading-snug wrap-anywhere max-[700px]:line-clamp-1 max-[700px]:min-h-[1lh]"
          :class="summary ? 'text-body' : 'text-muted-foreground'"
        >
          {{ summary || reason }}
        </p>
        <p
          v-if="remark"
          class="news-item-remark m-0 line-clamp-1 border-l-2 [border-left-style:solid] border-border pl-2 text-[length:var(--ui-small)] leading-snug text-muted-foreground wrap-anywhere"
        >
          {{ remark }}
        </p>
        <!-- On phones the repost line takes its own row, so the channel name stays readable. -->
        <div class="mt-auto flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pt-1">
          <button
            v-if="latest"
            type="button"
            class="news-item-source -mx-1.5 flex min-w-0 items-center gap-2 rounded-full px-1.5 py-0.5 text-left text-[length:var(--ui-caption)] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            :aria-label="
              $t('mediaUi.linkCatalog.jumpToMessage', {
                author: author(latest),
                place: place(latest),
              })
            "
            @click="emit('jump', latest)"
          >
            <UserAvatar
              :member="chat.member(latest.senderId, latest.networkId)"
              size="tiny"
            /><i18n-t
              keypath="mediaUi.linkCatalog.sourceCaption"
              tag="span"
              class="min-w-0 truncate"
              ><template #author
                ><strong class="font-semibold text-foreground">{{
                  author(latest)
                }}</strong></template
              ><template #place>{{ place(latest) }}</template></i18n-t
            >
          </button>
          <span
            v-if="card.count > 1"
            class="news-item-shared min-w-0 shrink truncate text-[length:var(--ui-caption)] text-faint max-[700px]:basis-full"
            :title="places.join(', ')"
            >{{ shared }}</span
          >
        </div>
      </div>
      <!-- A fixed 16:9 box, whether or not a picture arrives. -->
      <a
        v-if="href"
        class="news-item-picture relative grid aspect-video w-44 shrink-0 place-items-center self-start overflow-hidden rounded-[10px] bg-secondary text-muted-foreground max-[700px]:w-28"
        :href="href"
        target="_blank"
        rel="noopener noreferrer nofollow"
        tabindex="-1"
        aria-hidden="true"
      >
        <AppImage
          v-if="image && !imageFailed"
          :src="image"
          alt=""
          class="absolute inset-0 size-full object-cover"
          referrerpolicy="no-referrer"
          @error="imageFailed = true"
        /><AppIcon
          v-else
          :name="placeholderIcon"
          :size="22"
        />
      </a>
    </template>
  </li>
</template>
