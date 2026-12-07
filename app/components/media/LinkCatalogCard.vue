<script setup vapor lang="ts">
import type { LinkCard, LinkSource } from '../../../shared/types/chat'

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
    class="catalog-card catalog-card-nsfw relative flex min-w-0 flex-col overflow-hidden rounded-[14px] border border-solid border-border/60 bg-card [background:linear-gradient(180deg,color-mix(in_srgb,var(--raised)_45%,var(--card)),var(--card))] [&.is-selected]:border-primary"
  >
    <button
      type="button"
      class="relative flex w-full flex-1 flex-col text-left"
      @click="reveal"
    >
      <div
        class="relative grid aspect-video w-full overflow-hidden bg-secondary place-items-center"
      >
        <div
          aria-hidden="true"
          class="absolute inset-0 flex items-center justify-center gap-5 blur-xl opacity-50"
        >
          <span class="h-24 w-28 rounded-full bg-muted-foreground/30" />
          <span class="h-20 w-32 rounded-full bg-primary/30" />
        </div>
        <span
          aria-hidden="true"
          class="relative rounded-md bg-card px-3 py-1 text-[length:var(--ui-small)] font-semibold text-foreground"
          >{{
            t(
              blocked === 'nsfw'
                ? 'mediaUi.linkCatalog.nsfw'
                : 'mediaUi.linkCatalog.unknownClassification',
            )
          }}</span
        >
      </div>
      <div class="catalog-card-body flex w-full flex-col gap-2 p-3">
        <strong>{{
          t(
            blocked === 'nsfw'
              ? 'mediaUi.linkCatalog.nsfw'
              : 'mediaUi.linkCatalog.unknownClassification',
          )
        }}</strong>
        <p class="m-0 text-[length:var(--ui-small)] text-muted-foreground">
          {{
            t(
              blocked === 'nsfw'
                ? 'mediaUi.linkCatalog.nsfwHint'
                : 'mediaUi.linkCatalog.unknownClassificationHint',
            )
          }}
        </p>
      </div>
    </button>
  </li>
  <LinkCatalogContent
    v-else
    v-bind="attrs"
    :card="card"
    @jump="emit('jump', $event)"
  />
</template>
