<script setup vapor lang="ts">
import { useQuery, useQueryCache } from '@pinia/colada'
import type { components } from '../../../shared/generated/api'
import {
  MAX_OWNER_TAGS,
  MAX_TAG_ID,
  MAX_TAG_NAME,
  suggestedTagId,
  tagIdProblem,
  tagNameProblem,
} from '../../../shared/utils/channel-tags'
import { administrationChannelTagsQuery } from '../../queries/administration'
import { channelTagsQuery } from '../../queries/links'
import { errorText } from '../../utils/api'

type TagList = components['schemas']['AdminChannelTags']
type Tag = TagList['tags'][number]

/**
 * Administration → Channel tags: the built-in tags and the server owner's own. Owners add a tag
 * with an ID and a name, rename it, or remove it from every channel. Built-in tags are fixed.
 * The ID never changes, so a rename keeps each channel's tag. The backend checks every rule;
 * the same checks here explain a problem before the request.
 */
const list = useQuery(administrationChannelTagsQuery)
const refused = useAdministrationRefusal()
watch(() => list.error.value, refused)
const queryCache = useQueryCache()
const { ask, confirm } = usePrompt()
const { t, te } = useI18n()
const $t = t
const tags = computed(() => list.data.value?.tags ?? [])
const ownerCount = computed(() => tags.value.filter((tag) => !tag.builtIn).length)
const maxOwnerTags = computed(() => list.data.value?.maxOwnerTags ?? MAX_OWNER_TAGS)
const full = computed(() => ownerCount.value >= maxOwnerTags.value)
const label = (tag: Tag) =>
  tag.name?.trim() ||
  (te(`channelTags.names.${tag.id}`) ? t(`channelTags.names.${tag.id}`) : tag.id)

const name = ref('')
const id = ref('')
/** The ID follows the name until the owner edits it. */
const idEdited = ref(false)
watch(name, (value) => {
  if (!idEdited.value) id.value = suggestedTagId(value)
})
function editId(value: string) {
  id.value = value
  idEdited.value = value !== ''
}
/**
 * An empty form shows no problems. Once either field has text, every problem that keeps Add tag
 * disabled is explained, a missing name or ID included: a name in another script suggests no ID.
 */
const started = computed(() => name.value !== '' || id.value !== '')
const nameProblem = computed(() =>
  started.value ? tagNameProblem(name.value, tags.value) : undefined,
)
const idProblem = computed(() => (started.value ? tagIdProblem(id.value, tags.value) : undefined))
const problemText = (problem?: string) =>
  problem
    ? t(`administration.channelTags.problems.${problem}`, {
        max: problem.startsWith('name') ? MAX_TAG_NAME : MAX_TAG_ID,
      })
    : undefined
const busy = ref(false)
const canAdd = computed(
  () =>
    !busy.value &&
    !full.value &&
    !tagNameProblem(name.value, tags.value) &&
    !tagIdProblem(id.value, tags.value),
)

/** The form's own answer, under the form. */
const formFeedback = reactive({ notice: '', error: '' })
/** The answer to an action on a row: an error stays on its row, a notice heads the list. */
const listFeedback = reactive({ notice: '', error: '', tag: '' })
/**
 * An error about a tag that is no longer listed heads the list instead. A removal that failed
 * partway takes the tag off the list, and the backend then asks the owner to remove it again.
 */
const orphanError = computed(() =>
  listFeedback.error && !tags.value.some((tag) => tag.id === listFeedback.tag)
    ? listFeedback.error
    : '',
)

function clearFeedback() {
  Object.assign(formFeedback, { notice: '', error: '' })
  Object.assign(listFeedback, { notice: '', error: '', tag: '' })
}
/**
 * Runs a change. The answer is the new list, which replaces this page's copy. The tag list the
 * rest of the app reads, and the audit log, are read again.
 */
async function attempt(
  tagId: string,
  fromList: boolean,
  done: () => string,
  run: () => Promise<TagList>,
) {
  clearFeedback()
  busy.value = true
  try {
    queryCache.setQueryData(administrationChannelTagsQuery.key, await run())
    if (fromList) listFeedback.notice = done()
    else formFeedback.notice = done()
    void queryCache.invalidateQueries({ key: channelTagsQuery.key }).catch(() => {})
    void queryCache.invalidateQueries({ key: ['administration', 'audit'] }).catch(() => {})
    return true
  } catch (e) {
    refused(e)
    const text = errorText(e, (key) => t(key))
    if (fromList) Object.assign(listFeedback, { error: text, tag: tagId })
    else formFeedback.error = text
    // A refused change can mean the list moved on (another owner): show the current one.
    void queryCache.invalidateQueries({ key: administrationChannelTagsQuery.key }).catch(() => {})
    return false
  } finally {
    busy.value = false
  }
}

async function add() {
  if (!canAdd.value) return
  const tag = { id: id.value, name: name.value.trim() }
  if (
    await attempt(
      tag.id,
      false,
      () => t('administration.channelTags.added', { name: tag.name }),
      () => apiClient().addChannelTag(tag),
    )
  ) {
    name.value = ''
    id.value = ''
    idEdited.value = false
  }
}

async function rename(tag: Tag) {
  const before = label(tag)
  const next = await ask({
    title: t('administration.channelTags.renameTitle', { name: before }),
    body: t('administration.channelTags.renameBody'),
    label: t('administration.channelTags.name'),
    value: before,
    confirm: t('administration.channelTags.rename'),
  })
  if (next === null) return
  const value = next.trim()
  if (value === tag.name) return
  const problem = tagNameProblem(value, tags.value, tag.id)
  if (problem) {
    clearFeedback()
    Object.assign(listFeedback, { error: problemText(problem), tag: tag.id })
    return
  }
  await attempt(
    tag.id,
    true,
    () => t('administration.channelTags.renamed', { before, name: value }),
    () => apiClient().renameChannelTag(tag.id, value),
  )
}

async function remove(tag: Tag) {
  const tagName = label(tag)
  const ok = await confirm({
    title: t('administration.channelTags.removeTitle', { name: tagName }),
    body: tag.channels
      ? t('administration.channelTags.removeBodyUsed', { name: tagName }, tag.channels)
      : t('administration.channelTags.removeBody', { name: tagName }),
    confirm: t('administration.channelTags.remove'),
    danger: true,
  })
  if (!ok) return
  await attempt(
    tag.id,
    true,
    () => t('administration.channelTags.removed', { name: tagName }),
    () => apiClient().removeChannelTag(tag.id),
  )
}
</script>
<template>
  <div class="admin-page grid gap-7">
    <SettingsDescription>{{ $t('administration.channelTags.intro') }}</SettingsDescription>
    <SettingGroup
      :title="$t('administration.channelTags.addTitle')"
      :scope="
        list.data.value
          ? $t('administration.channelTags.count', { count: ownerCount, max: maxOwnerTags })
          : undefined
      "
    >
      <form
        class="admin-channel-tag-form grid gap-2 max-w-105"
        @submit.prevent="add"
      >
        <AppInput
          id="admin-channel-tag-name"
          v-model="name"
          :label="$t('administration.channelTags.name')"
          :help="$t('administration.channelTags.nameHelp', { max: MAX_TAG_NAME })"
          :error="problemText(nameProblem)"
          autocomplete="off"
          required
        />
        <AppInput
          id="admin-channel-tag-id"
          :model-value="id"
          :label="$t('administration.channelTags.id')"
          :help="$t('administration.channelTags.idHelp', { max: MAX_TAG_ID })"
          :error="problemText(idProblem)"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          class="font-mono"
          required
          @update:model-value="editId"
        />
        <div class="form-actions flex justify-end items-center gap-2 mt-2">
          <UiButton
            size="sm"
            :disabled="!canAdd"
            >{{ $t('administration.channelTags.add') }}</UiButton
          >
        </div>
      </form>
      <FieldHint
        v-if="full"
        role="status"
        >{{ $t('administration.channelTags.full', { max: maxOwnerTags }) }}</FieldHint
      >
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
    <SettingGroup :title="$t('administration.channelTags.listTitle')">
      <FieldHint
        v-if="listFeedback.notice"
        role="status"
        >{{ listFeedback.notice }}</FieldHint
      >
      <UiAlert
        v-if="orphanError"
        as="p"
        variant="destructive"
        presentation="inline"
        class="admin-channel-tags-error"
        >{{ orphanError }}</UiAlert
      >
      <UiAlert
        v-if="list.error.value && !list.data.value"
        as="p"
        variant="destructive"
        presentation="inline"
        >{{ errorText(list.error.value, (key) => t(key)) }}</UiAlert
      >
      <SettingsDescription v-else-if="!list.data.value">{{
        $t('common.loading')
      }}</SettingsDescription>
      <ul
        v-else
        class="admin-channel-tags list-none m-0 p-0 grid gap-2 [&_li]:flex [&_li]:flex-wrap [&_li]:items-center [&_li]:gap-3 [&_li]:rounded-[var(--radius-large)] [&_li]:bg-card [&_li]:px-3.5 [&_li]:py-3 [&_li]:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--border)_55%,transparent)]"
      >
        <li
          v-for="tag in tags"
          :key="tag.id"
          :data-tag="tag.id"
        >
          <AppIcon
            name="tag"
            :size="16"
            class="shrink-0 text-muted-foreground"
          />
          <div
            class="flex-1 min-w-0 grid gap-0.5 [&_small]:text-muted-foreground [&_small]:text-[12px]"
          >
            <strong class="truncate">{{ label(tag) }}</strong>
            <small
              ><code class="font-mono">{{ tag.id }}</code> ·
              {{
                tag.builtIn
                  ? $t('administration.channelTags.builtIn')
                  : $t('administration.channelTags.ownerTag')
              }}
              · {{ $t('administration.channelTags.channels', tag.channels) }}</small
            >
          </div>
          <template v-if="!tag.builtIn">
            <UiButton
              variant="secondary"
              size="sm"
              :disabled="busy"
              :aria-label="`${$t('administration.channelTags.rename')}: ${label(tag)}`"
              @click="rename(tag)"
              >{{ $t('administration.channelTags.rename') }}</UiButton
            >
            <UiButton
              variant="secondary"
              size="sm"
              :disabled="busy"
              :aria-label="`${$t('administration.channelTags.remove')}: ${label(tag)}`"
              @click="remove(tag)"
              >{{ $t('administration.channelTags.remove') }}</UiButton
            >
          </template>
          <UiAlert
            v-if="listFeedback.error && listFeedback.tag === tag.id"
            as="p"
            variant="destructive"
            presentation="inline"
            class="basis-full"
            >{{ listFeedback.error }}</UiAlert
          >
        </li>
      </ul>
      <SettingsDescription v-if="list.data.value && !ownerCount">{{
        $t('administration.channelTags.none')
      }}</SettingsDescription>
    </SettingGroup>
  </div>
</template>
