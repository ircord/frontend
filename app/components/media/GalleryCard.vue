<script setup vapor lang="ts">
import type { LinkCard, LinkSource } from '../../../shared/types/chat'

/**
 * One picture of the Gallery. A picture from an NSFW channel, or from a channel whose
 * classification is unknown, stays covered until you reveal it or show NSFW content for its
 * server; nothing of it loads while covered.
 */
defineOptions({ inheritAttrs: false })
const props = defineProps<{ card: LinkCard }>()
const emit = defineEmits<{ jump: [source: LinkSource] }>()
const { t } = useI18n()
const attrs = useAttrs()
const { blocked, revealed, reveal } = useLinkCardSensitivity(() => props.card)
</script>

<template>
  <li
    v-if="blocked && !revealed"
    v-bind="attrs"
    class="gallery-card gallery-card-covered relative min-w-0 overflow-hidden rounded-[12px] border border-solid border-border/60 bg-secondary"
  >
    <button
      type="button"
      class="relative grid aspect-square w-full place-items-center p-4 text-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      @click="reveal"
    >
      <div
        aria-hidden="true"
        class="absolute inset-0 flex items-center justify-center gap-4 blur-xl opacity-50"
      >
        <span class="h-20 w-20 rounded-full bg-muted-foreground/30" />
        <span class="h-16 w-24 rounded-full bg-primary/30" />
      </div>
      <span class="relative flex flex-col items-center gap-1.5">
        <strong
          class="rounded-md bg-card px-3 py-1 text-[length:var(--ui-small)] font-semibold text-foreground"
          >{{
            t(
              blocked === 'nsfw'
                ? 'collectionsUi.gallery.nsfw'
                : 'mediaUi.linkCatalog.unknownClassification',
            )
          }}</strong
        >
        <span class="text-[length:var(--ui-caption)] text-muted-foreground">{{
          t('collectionsUi.gallery.revealHint')
        }}</span>
      </span>
    </button>
  </li>
  <GalleryCardMedia
    v-else
    v-bind="attrs"
    :card="card"
    @jump="emit('jump', $event)"
  />
</template>
