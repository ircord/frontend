<script setup vapor lang="ts">
/** Settings → Account → Passkeys: add, rename and remove the passkeys that sign in to this account. */
import { useQuery, useQueryCache } from '@pinia/colada'
import { passkeysQuery } from '../../queries/passkeys'
import { createPasskey } from '../../utils/passkeys'
import { passkeyCancelled, passkeyDefaultName, passkeyName } from '../../../shared/webauthn'
import type { components } from '../../../shared/generated/api'

type Passkey = components['schemas']['Passkey']
/** The backend's MaxPasskeys; above it the server answers 409. */
const MAX_PASSKEYS = 20
const { ask, confirm } = usePrompt()
const prove = usePasswordProof()
const { t, d } = useI18n()
const $t = t
const queryCache = useQueryCache()
const list = useQuery(passkeysQuery)
const passkeys = computed(() => list.data.value?.passkeys ?? [])
const busy = ref(false)
const error = ref('')
const notice = ref('')

const date = (iso?: string) =>
  iso ? d(new Date(iso), { year: 'numeric', month: 'short', day: 'numeric' }) : ''
const details = (passkey: Passkey) =>
  [
    t('passkeys.added', { date: date(passkey.createdAt) }),
    passkey.lastUsedAt
      ? t('passkeys.lastUsed', { date: date(passkey.lastUsedAt) })
      : t('passkeys.neverUsed'),
    ...(passkey.synced ? [t('passkeys.synced')] : []),
    ...(passkey.encryption ? [t('passkeys.encryption')] : []),
  ].join(' · ')
const e2ee = useE2eeStore()
const encryption = usePasskeyEncryption()

/** Runs one passkey action; a string it resolves with is shown as the result. */
async function run(action: () => Promise<unknown>) {
  error.value = ''
  notice.value = ''
  busy.value = true
  try {
    const result = await action()
    notice.value = typeof result === 'string' ? result : ''
  } catch (e) {
    if (!passkeyCancelled(e)) error.value = passkeyErrorText(e, (key) => t(key))
  } finally {
    busy.value = false
    void queryCache.invalidateQueries({ key: passkeysQuery.key }).catch(() => {})
  }
}

const add = () =>
  run(async () => {
    const proof = await prove({
      title: t('passkeys.add.title'),
      body: t('passkeys.add.body'),
      confirm: t('passkeys.add.continue'),
      passkey: passkeys.value.length > 0,
    })
    if (!proof) return
    const created = await createPasskey(proof)
    const fallback = passkeyName(
      passkeyDefaultName(navigator.userAgent) || t('passkeys.defaultName'),
    )
    // The passkey exists in the browser now, so closing this prompt still saves it.
    const name = await ask({
      title: t('passkeys.name.title'),
      body: t('passkeys.name.body'),
      label: t('passkeys.name.label'),
      value: fallback,
      confirm: t('common.save'),
    })
    const saved = await created.save(passkeyName(name?.trim() ?? '') || fallback)
    const added = t('passkeys.addedNotice', { name: saved.name })
    // Offered once, right after: letting the new passkey add devices to encrypted chats. The
    // creation's secret saves a second prompt when the authenticator gave one.
    if (!encryption.canTurnOn.value) return added
    void queryCache.invalidateQueries({ key: passkeysQuery.key }).catch(() => {})
    if (!e2ee.wraps) await e2ee.refreshWraps()
    if (!e2ee.wraps?.rpId) return added
    try {
      const turned = await encryption.turnOn(saved, {
        secret: created.secret,
        credentialId: created.credentialId,
      })
      return turned ? `${added} ${turned}` : added
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
      return added
    }
  })

/**
 * A link or search result opened Add a passkey (the desktop apps open /?settings=add-passkey):
 * starts adding once the list has loaded. The first step is the proof prompt, so the passkey
 * prompt still follows a click.
 */
async function addFromLink() {
  await until(list.isPending).toBe(false)
  if (!list.data.value || busy.value || passkeys.value.length >= MAX_PASSKEYS) return
  await add()
}

const rename = (passkey: Passkey) =>
  run(async () => {
    const name = await ask({
      title: t('passkeys.rename.title'),
      label: t('passkeys.name.label'),
      value: passkey.name,
      confirm: t('common.save'),
    })
    if (!name || name === passkey.name) return
    await apiClient().renamePasskey(passkey.id, passkeyName(name))
  })

const remove = (passkey: Passkey) =>
  run(async () => {
    const last = passkeys.value.length === 1
    const body = t(last ? 'passkeys.remove.lastBody' : 'passkeys.remove.body')
    const ok = await confirm({
      title: t('passkeys.remove.title', { name: passkey.name }),
      // Its wrap of the identity key goes with it (the same row on the server).
      body: passkey.encryption ? `${body} ${t('passkeys.remove.encryptionBody')}` : body,
      confirm: t('common.remove'),
      danger: true,
    })
    if (!ok) return
    if (passkey.encryption) e2ee.forgetPasskey(passkey.id)
    try {
      await apiClient().removePasskey(passkey.id)
    } catch (e) {
      if (errorStatus(e) !== 404) throw e
    }
    return t('passkeys.removedNotice', { name: passkey.name })
  })
</script>
<template>
  <SettingGroup
    :title="$t('passkeys.heading')"
    data-setting="passkeys"
  >
    <FieldHint>{{ $t('passkeys.intro') }}</FieldHint>
    <FieldHint
      v-if="list.isPending.value"
      role="status"
    >
      {{ $t('passkeys.loading') }}
    </FieldHint>
    <UiAlert
      v-else-if="list.error.value && !list.data.value"
      as="p"
      variant="destructive"
      presentation="inline"
    >
      {{ $t('passkeys.loadFailed', { error: errorText(list.error.value, (key) => t(key)) }) }}
    </UiAlert>
    <template v-else>
      <ul
        v-if="passkeys.length"
        class="passkey-list grid gap-3 list-none p-0 m-0"
        :aria-label="$t('passkeys.listLabel')"
      >
        <li
          v-for="passkey in passkeys"
          :key="passkey.id"
          class="passkey-row"
        >
          <SettingRow
            :label="passkey.name"
            :description="details(passkey)"
          >
            <div class="flex gap-2">
              <UiButton
                variant="secondary"
                size="sm"
                :disabled="busy"
                :aria-label="$t('passkeys.rename.label', { name: passkey.name })"
                @click="rename(passkey)"
              >
                {{ $t('passkeys.rename.action') }}
              </UiButton>
              <UiButton
                variant="secondary"
                size="sm"
                :disabled="busy"
                :aria-label="$t('passkeys.remove.label', { name: passkey.name })"
                @click="remove(passkey)"
              >
                {{ $t('common.remove') }}
              </UiButton>
            </div>
          </SettingRow>
        </li>
      </ul>
      <FieldHint v-else>{{ $t('passkeys.none') }}</FieldHint>
      <FieldHint v-if="passkeys.length === 1">{{ $t('passkeys.addSecond') }}</FieldHint>
    </template>
    <!-- Rendered while the list loads too, so a link to Add a passkey finds it and waits. -->
    <div
      v-show="list.data.value"
      class="form-actions flex justify-end items-center gap-2"
      data-setting="add-passkey"
      @setting-reveal="addFromLink"
    >
      <UiButton
        size="sm"
        :disabled="busy || passkeys.length >= MAX_PASSKEYS"
        @click="add"
      >
        {{ $t('passkeys.add.action') }}
      </UiButton>
    </div>
    <p
      v-if="notice"
      class="text-[13px] text-muted-foreground"
      role="status"
    >
      {{ notice }}
    </p>
    <UiAlert
      v-if="error"
      as="p"
      variant="destructive"
      presentation="inline"
      role="alert"
      >{{ error }}</UiAlert
    >
  </SettingGroup>
</template>
