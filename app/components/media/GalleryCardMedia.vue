<script setup lang="ts">
import type { LinkCard, LinkSource } from '../../../shared/types/chat'

/**
 * A Gallery picture: the newest post's media in a square box (the same embed, request and
 * cache as the timeline and Links), with who posted it where. The box is reserved before the
 * picture loads, so the wall never moves. Selecting the picture opens the viewer; the caption
 * jumps to the post.
 */
const props = defineProps<{ card: LinkCard }>()
const emit = defineEmits<{ jump: [source: LinkSource] }>()
const { t } = useI18n()
const { full } = useTimeFormat()
const { networkName, place, author } = useLinkSourceLabels()

const latest = computed(() => props.card.sources[0])
const root = ref<HTMLElement | null>(null)
const { context: embed, renderer, style: embedStyle } = useCatalogEmbed(() => props.card, root)
/** The catalog box, square. */
const boxStyle = computed(() => ({ ...embedStyle.value, aspectRatio: '1 / 1' }))
</script>
<template>
  <li
    ref="root"
    class="gallery-card group/media relative min-w-0 overflow-hidden rounded-[12px] border border-solid border-border/60 bg-secondary transition-[border-color] hover:border-primary/45"
  >
    <div
      class="gallery-card-media relative bg-secondary [&_.direct-media-frame>img]:object-cover! [&_.media-still]:object-cover! [&_video]:object-cover! [&_.direct-media]:rounded-none [&_.link-card]:rounded-none [&_.link-card]:border-0 [&_.link-file-card]:rounded-none [&_.link-file-card]:border-0 [&_.link-widget]:rounded-none [&_.media-gallery-mosaic]:rounded-none"
      :style="boxStyle"
    >
      <component
        :is="renderer"
        :embed="embed"
      />
    </div>
    <button
      v-if="latest"
      type="button"
      class="gallery-card-source absolute inset-x-0 bottom-0 z-4 flex min-w-0 flex-col items-start gap-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-2.5 pt-6 pb-2 text-left text-white [text-shadow:0_1px_6px_rgb(0_0_0/45%)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      :aria-label="
        t('mediaUi.linkCatalog.jumpToMessage', { author: author(latest), place: place(latest) })
      "
      :title="full(latest.postedAt)"
      @click="emit('jump', latest)"
    >
      <span class="w-full truncate text-[length:var(--ui-caption)] font-semibold">{{
        author(latest)
      }}</span>
      <span class="w-full truncate text-[length:var(--ui-caption)] text-white/80">{{
        t('collectionsUi.gallery.place', {
          channel: place(latest),
          network: networkName(latest.networkId),
        })
      }}</span>
    </button>
  </li>
</template>
