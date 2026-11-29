<script setup vapor lang="ts">
/** Settings → Account: your username, password and passkeys, logging out and deletion. */
import { useQuery } from '@pinia/colada'
import { passkeysQuery } from '../../queries/passkeys'
import { confirmWithPasskey } from '../../utils/passkeys'
import { passkeyCancelled } from '../../../shared/webauthn'

const auth = useAuthStore()
const prove = usePasswordProof()
const { t, d } = useI18n()
const $t = t
const username = computed(() => auth.account?.username)
const passkeyList = useQuery({ ...passkeysQuery, enabled: () => auth.passkeys })
// "Use a passkey" is offered only to an account that has one.
const hasPasskey = computed(() => auth.passkeys && !!passkeyList.data.value?.passkeys.length)

const current = ref('')
const next = ref('')
const withPasskey = ref(false)
const passwordError = ref('')
const passwordSaved = ref(false)
watch(hasPasskey, (has) => {
  if (!has) withPasskey.value = false
})
function togglePasskey() {
  withPasskey.value = !withPasskey.value
  current.value = ''
  passwordError.value = ''
}
async function changePassword() {
  passwordError.value = ''
  passwordSaved.value = false
  try {
    const proof = withPasskey.value
      ? { confirmation: await confirmWithPasskey() }
      : { current: current.value }
    await auth.changePassword.mutateAsync({ ...proof, password: next.value })
    current.value = next.value = ''
    passwordSaved.value = true
  } catch (e) {
    if (!passkeyCancelled(e)) passwordError.value = passkeyErrorText(e, (key) => t(key))
  }
}

const deleteError = ref('')
async function deleteAccount() {
  deleteError.value = ''
  try {
    const proof = await prove({
      title: t('account.deleteConfirm.title'),
      body: t('account.deleteConfirm.body'),
      confirm: t('account.deleteAccount'),
      danger: true,
      passkey: hasPasskey.value,
    })
    if (!proof) return
    await auth.deleteAccount(proof)
  } catch (e) {
    deleteError.value = passkeyErrorText(e, (key) => t(key))
  }
}
const date = (iso?: string) =>
  iso
    ? d(new Date(iso), {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : ''
</script>
<template>
  <div class="appearance-settings grid gap-6">
    <div class="account-summary flex items-center gap-3 p-3.5 rounded-md bg-card text-primary">
      <AppIcon
        name="user"
        :size="20"
      />
      <span class="setting-copy flex flex-col gap-[1px] flex-1 min-w-0"
        ><strong>{{ username }}</strong
        ><small>{{
          $t('account.summary', {
            created: date(auth.account?.createdAt),
            expires: date(auth.account?.expiresAt),
          })
        }}</small></span
      >
    </div>
    <SettingGroup
      :title="$t('account.password')"
      data-setting="password"
    >
      <form
        class="password-form grid gap-2 max-w-105"
        @submit.prevent="changePassword"
      >
        <input
          :value="username"
          autocomplete="username"
          hidden
        />
        <AppInput
          v-if="!withPasskey"
          id="current-password"
          v-model="current"
          :label="$t('account.currentPassword')"
          type="password"
          autocomplete="current-password"
          required
        />
        <FieldHint v-else>{{ $t('passkeys.changeWithPasskey') }}</FieldHint>
        <UiButton
          v-if="hasPasskey"
          class="justify-self-start"
          variant="link"
          size="text"
          type="button"
          @click="togglePasskey"
        >
          {{ withPasskey ? $t('passkeys.useCurrentPassword') : $t('passkeys.usePasskey') }}
        </UiButton>
        <AppInput
          id="new-password"
          v-model="next"
          :label="$t('account.newPassword')"
          type="password"
          autocomplete="new-password"
          minlength="8"
          maxlength="128"
          required
          :help="$t('account.newPasswordHelp')"
          :error="passwordError || undefined"
          :status="passwordSaved ? $t('account.passwordChanged') : undefined"
        />
        <div class="form-actions flex justify-end items-center gap-2 mt-5">
          <UiButton
            size="sm"
            :disabled="
              (!withPasskey && !current) || next.length < 8 || auth.changePassword.isLoading
            "
          >
            {{ $t('account.changePassword') }}
          </UiButton>
        </div>
      </form>
    </SettingGroup>
    <PasskeySettings v-if="auth.passkeys" />
    <SettingGroup :title="$t('account.session')">
      <SettingRow
        data-setting="log-out"
        :label="$t('common.logOut')"
        :description="$t('account.logOutDescription')"
      >
        <UiButton
          variant="secondary"
          size="sm"
          @click="auth.confirmLogout()"
        >
          {{ $t('common.logOut') }}
        </UiButton>
      </SettingRow>
      <SettingRow
        data-setting="delete-account"
        :label="$t('account.deleteAccount')"
        :description="$t('account.deleteDescription')"
      >
        <UiButton
          variant="destructive"
          size="sm"
          @click="deleteAccount"
        >
          {{ $t('account.deleteAccount') }}
        </UiButton>
      </SettingRow>
      <UiAlert
        v-if="deleteError"
        as="p"
        variant="destructive"
        presentation="inline"
        role="alert"
        >{{ deleteError }}</UiAlert
      >
    </SettingGroup>
  </div>
</template>
