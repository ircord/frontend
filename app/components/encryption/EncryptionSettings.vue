<script setup lang="ts" vapor>
/**
 * Settings → Encryption: this device's encryption state, approving devices in both directions,
 * adding this device with a passkey and letting passkeys add devices, the account's devices, and
 * starting fresh. Shown only when the server offers encryption.
 */
import { useQuery, useQueryCache } from '@pinia/colada'
import { passkeysQuery } from '../../queries/passkeys'
import { passkeyCancelled } from '../../../shared/webauthn'
import { passkeyUnlockCancelled } from '../../utils/platform'
import { NoPasskeySecret } from '../../utils/passkeys'
import type { components } from '../../../shared/generated/api'

const { t } = useI18n()
const { day } = useTimeFormat()
const e2ee = useE2eeStore()
const prompt = usePrompt()
const platform = usePlatform()
const queryCache = useQueryCache()

const stateText = computed(() => {
  switch (e2ee.phase) {
    case 'off':
      return t('encryption.settings.state.off')
    case 'unsupported':
      return t('encryption.settings.state.unsupported')
    case 'starting':
      return t('encryption.settings.state.starting')
    case 'waiting':
      return t('encryption.settings.state.waiting')
    case 'needs-approval':
      return e2ee.wraps?.passkeys.length
        ? t('encryption.settings.state.needsApprovalPasskey')
        : t('encryption.settings.state.needsApproval')
    case 'reset-elsewhere':
      return t('encryption.settings.state.resetElsewhere')
    case 'elsewhere':
      return t('encryption.settings.state.elsewhere')
    case 'failed':
      return t('encryption.settings.state.failed', { reason: e2ee.failure })
    default:
      return e2ee.info.holdsIdentity
        ? t('encryption.settings.state.readyIdentity')
        : t('encryption.settings.state.ready')
  }
})

// ---- This device asks for approval ------------------------------------------------------------

const request = shallowRef<{ qr: string; code: string; cancel: () => void }>()
const requestProblem = ref('')
const approvedHere = ref(false)
async function askApproval() {
  requestProblem.value = ''
  try {
    request.value = await e2ee.requestApproval(() => {
      request.value = undefined
      approvedHere.value = true
    })
  } catch (error) {
    requestProblem.value = error instanceof Error ? error.message : String(error)
  }
}
function cancelRequest() {
  request.value?.cancel()
  request.value = undefined
}
onBeforeUnmount(() => request.value?.cancel())

// ---- This device approves another ---------------------------------------------------------------

const waiting = ref(0)
const approving = ref(false)
const approveStatus = ref('')
const approveProblem = ref('')
const typedCode = ref('')
let waitingTimer: ReturnType<typeof setInterval> | undefined
const canApprove = computed(() => e2ee.ready && !!e2ee.info.holdsIdentity)
async function refreshWaiting() {
  if (!canApprove.value || approving.value) return
  waiting.value = await e2ee.waitingApprovals().catch(() => 0)
}
watch(
  canApprove,
  (on) => {
    clearInterval(waitingTimer)
    if (!on) return
    void refreshWaiting()
    waitingTimer = setInterval(() => void refreshWaiting(), 3000)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(waitingTimer))

/** Approves the device whose code was scanned or typed. */
async function approve(code: string) {
  approving.value = true
  approveProblem.value = ''
  approveStatus.value = t('encryption.approval.approving')
  try {
    await e2ee.approve(code)
    approveStatus.value = t('encryption.approval.done')
    typedCode.value = ''
  } catch (error) {
    approveStatus.value = ''
    approveProblem.value = t('encryption.approval.failed', {
      reason: error instanceof Error ? error.message : String(error),
    })
  } finally {
    approving.value = false
    void refreshWaiting()
  }
}
const scanning = ref(false)
function scanned(text: string) {
  scanning.value = false
  void approve(text)
}

// ---- This device adds itself with a passkey -------------------------------------------------------

/** Passkeys can add devices on this server: it lists their relying-party ID. */
const passkeysOn = computed(() => !!e2ee.wraps?.rpId)
// After a fresh start elsewhere the passkeys hold the new identity, which this device's old keys
// refuse: only a device without keys, or one waiting for a code, can use them.
const canUsePasskey = computed(
  () =>
    e2ee.phase === 'needs-approval' &&
    !!e2ee.wraps?.passkeys.length &&
    (passkeysSupported() || !!e2ee.desktopUnlock),
)
const passkeyBusy = ref(false)
const passkeyProblem = ref('')
async function usePasskey(signIn = false) {
  passkeyBusy.value = true
  passkeyProblem.value = ''
  try {
    cancelRequest()
    if (passkeysSupported()) await e2ee.addWithPasskey(signIn)
    else await e2ee.addWithDesktopPasskey()
  } catch (error) {
    if (passkeyCancelled(error) || passkeyUnlockCancelled(error)) return
    passkeyProblem.value = e2ee.passkeyFailure(error)
  } finally {
    passkeyBusy.value = false
  }
}

// ---- Passkeys that add devices ------------------------------------------------------------------

type Passkey = components['schemas']['Passkey']
const passkeyList = useQuery({ ...passkeysQuery, enabled: () => e2ee.ready && passkeysOn.value })
const passkeys = computed(() => passkeyList.data.value?.passkeys ?? [])
const { canTurnOn, turnOn, turnOff, desktopStep, cancelDesktop } = usePasskeyEncryption()
/** In the desktop shell the passkey prompt for turning one on opens in the system browser. */
const turnOnInBrowser = computed(() => canTurnOn.value && !passkeysSupported())
const switchingName = ref('')
const switching = ref(false)
const switchNotice = ref('')
const switchProblem = ref('')
/** The passkey gave no output for encrypted chats: a new passkey may, so the problem offers one. */
const switchAddAgain = ref(false)
const showOffer = computed(
  () => e2ee.passkeyOffer && passkeys.value.length > 0 && !passkeys.value.some((p) => p.encryption),
)
async function setPasskey(passkey: Passkey, on: boolean) {
  switching.value = true
  switchingName.value = passkey.name
  switchNotice.value = ''
  switchProblem.value = ''
  switchAddAgain.value = false
  try {
    switchNotice.value = on ? await turnOn(passkey) : await turnOff(passkey)
  } catch (error) {
    switchProblem.value = error instanceof Error ? error.message : String(error)
    switchAddAgain.value = error instanceof Error && error.cause instanceof NoPasskeySecret
  } finally {
    switching.value = false
    switchingName.value = ''
    void queryCache.invalidateQueries({ key: passkeysQuery.key }).catch(() => {})
  }
}
const unavailableText = computed(() =>
  platform.kind === 'web'
    ? t('encryption.passkey.unsupported')
    : t('encryption.passkey.unsupportedDesktop'),
)

// ---- Devices and starting fresh -----------------------------------------------------------------

const devices = computed(() => e2ee.directory?.devices ?? [])
/** How a device was added, as the account record says, for the Devices list. */
function addedWithText(deviceId: string) {
  const entry = e2ee.addedWith(deviceId)
  if (!entry) return ''
  if (entry.added === 'passkey')
    return t('encryption.passkey.addedWith.passkey', { name: entry.passkey ?? '' })
  return t(`encryption.passkey.addedWith.${entry.added}`)
}
async function remove(device: { deviceId: string; label?: string }) {
  const name = device.label || device.deviceId.slice(0, 8)
  if (
    !(await prompt.confirm({
      title: t('encryption.settings.removeTitle', { name }),
      body: t('encryption.settings.removeBody'),
      confirm: t('encryption.settings.remove'),
      danger: true,
    }))
  )
    return
  await e2ee.removeDevice(device.deviceId).catch(() => {})
}
async function startFresh() {
  const instead = !e2ee.ready && canUsePasskey.value
  if (
    !(await prompt.confirm({
      title: t('encryption.settings.startFreshTitle'),
      body: instead
        ? `${t('encryption.settings.startFreshBody')} ${t('encryption.passkey.startFreshInstead')}`
        : t('encryption.settings.startFreshBody'),
      confirm: t('encryption.settings.startFreshConfirm'),
      danger: true,
    }))
  )
    return
  cancelRequest()
  await e2ee.startFresh()
}
</script>

<template>
  <div
    class="encryption-settings grid gap-6"
    data-encryption-settings
  >
    <div class="grid gap-2 text-[13px]">
      <p class="m-0 flex flex-wrap items-center gap-2">
        <UiBadge variant="secondary">{{ t('encryption.experimental') }}</UiBadge>
        <span>{{ t('encryption.settings.intro') }}</span>
      </p>
      <p class="m-0 text-muted-foreground">{{ t('encryption.experimentalHelp') }}</p>
      <div
        class="flex gap-2.5 rounded-md border border-border bg-card px-3 py-2.5"
        data-encryption-limits
      >
        <AppIcon
          name="shieldAlert"
          :size="16"
          class="mt-0.5 shrink-0 text-warning"
        />
        <div class="grid gap-1.5">
          <p class="m-0">{{ t('encryption.webLimit') }}</p>
          <p class="m-0">{{ t('encryption.storageLimit') }}</p>
          <p class="m-0 text-muted-foreground">{{ t('encryption.trustYou') }}</p>
        </div>
      </div>
    </div>

    <SettingGroup :title="t('encryption.settings.thisDevice')">
      <p
        class="m-0 flex items-center gap-2 text-[13px]"
        :class="e2ee.ready ? 'text-success' : 'text-body'"
        data-encryption-phase
        :data-phase="e2ee.phase"
      >
        <AppIcon
          :name="e2ee.ready ? 'lock' : 'lockOpen'"
          :size="15"
        />{{ stateText }}
      </p>
      <p
        v-if="e2ee.ready && devices.length <= 1"
        class="m-0 text-[13px] text-muted-foreground"
      >
        {{ t('encryption.settings.secondDevice') }}
      </p>
      <template v-if="e2ee.phase === 'needs-approval' || e2ee.phase === 'reset-elsewhere'">
        <div
          v-if="request"
          class="grid gap-3"
          data-encryption-request
        >
          <h4 class="m-0 text-[14px] font-[650]">{{ t('encryption.approval.requestTitle') }}</h4>
          <p class="m-0 text-[13px] text-muted-foreground">
            {{ t('encryption.approval.requestHelp') }}
          </p>
          <QrCode
            class="size-44"
            :text="request.qr"
            :label="t('encryption.approval.requestTitle')"
          />
          <p class="m-0 text-[13px]">
            {{ t('encryption.approval.noCamera') }}
            <strong
              class="font-code text-[16px] tracking-wider tabular-nums"
              data-approval-code
              >{{ request.code }}</strong
            >
          </p>
          <p class="m-0 text-[13px] text-muted-foreground">
            {{ t('encryption.approval.keepSecret') }}
          </p>
          <p
            class="m-0 text-[13px] text-muted-foreground"
            role="status"
          >
            {{ t('encryption.approval.waiting') }}
          </p>
          <div>
            <UiButton
              variant="secondary"
              size="sm"
              @click="cancelRequest"
            >
              {{ t('encryption.approval.cancel') }}
            </UiButton>
          </div>
        </div>
        <template v-else>
          <p
            v-if="e2ee.signInSecret"
            class="m-0 text-[13px] text-muted-foreground"
          >
            {{ t('encryption.passkey.addBrowserHelp') }}
          </p>
          <div class="flex flex-wrap gap-2">
            <UiButton
              v-if="e2ee.signInSecret"
              data-encryption-add-browser
              :disabled="passkeyBusy"
              @click="usePasskey(true)"
            >
              <AppIcon
                name="lock"
                :size="15"
              />{{ t('encryption.passkey.addBrowser') }}
            </UiButton>
            <UiButton
              v-if="canUsePasskey"
              data-encryption-use-passkey
              :variant="e2ee.signInSecret ? 'secondary' : 'default'"
              :disabled="passkeyBusy"
              @click="usePasskey()"
            >
              <AppIcon
                name="lock"
                :size="15"
              />{{ t('encryption.passkey.use') }}
            </UiButton>
            <UiButton
              data-encryption-ask-approval
              :variant="canUsePasskey ? 'secondary' : 'default'"
              :disabled="passkeyBusy"
              @click="askApproval"
            >
              <AppIcon
                name="qr"
                :size="15"
              />{{
                canUsePasskey
                  ? t('encryption.passkey.useDevice')
                  : t('encryption.banner.approveAction')
              }}
            </UiButton>
          </div>
          <p
            v-if="passkeyBusy"
            class="m-0 text-[13px] text-muted-foreground"
            role="status"
          >
            {{ t('encryption.passkey.adding') }}
          </p>
        </template>
        <p
          v-if="requestProblem || passkeyProblem"
          class="m-0 text-[13px] text-destructive"
          role="alert"
          data-encryption-passkey-problem
        >
          {{ requestProblem || passkeyProblem }}
        </p>
      </template>
      <p
        v-if="approvedHere"
        class="m-0 text-[13px] text-success"
        role="status"
      >
        {{ t('encryption.approval.approved') }}
      </p>
      <template v-if="e2ee.addedWithPasskey && e2ee.ready">
        <p
          class="m-0 text-[13px] text-success"
          role="status"
          data-encryption-added-passkey
        >
          {{ t('encryption.passkey.added') }}
        </p>
        <p class="m-0 text-[13px] text-muted-foreground">
          {{ t('encryption.passkey.reviewDevices') }}
        </p>
      </template>
      <UiAlert
        v-if="e2ee.passkeysVanished"
        as="p"
        variant="destructive"
        presentation="inline"
        role="alert"
      >
        {{ t('encryption.passkey.vanished') }}
      </UiAlert>
    </SettingGroup>

    <SettingGroup
      v-if="e2ee.ready && passkeysOn"
      :title="t('encryption.passkey.heading')"
      data-setting="encryption-passkeys"
    >
      <div
        class="flex gap-2.5 rounded-md border border-border bg-card px-3 py-2.5 text-[13px]"
        data-encryption-passkey-trade
      >
        <AppIcon
          name="shieldAlert"
          :size="16"
          class="mt-0.5 shrink-0 text-warning"
        />
        <div class="grid gap-1.5">
          <p class="m-0">{{ t('encryption.passkey.trade') }}</p>
          <p class="m-0 text-muted-foreground">{{ t('encryption.passkey.help') }}</p>
        </div>
      </div>
      <div
        v-if="showOffer && canTurnOn"
        class="grid gap-2 rounded-md border border-border px-3 py-2.5 text-[13px]"
        data-encryption-passkey-offer
      >
        <strong>{{ t('encryption.passkey.offerTitle') }}</strong>
        <p class="m-0 text-muted-foreground">{{ t('encryption.passkey.offerBody') }}</p>
        <div>
          <UiButton
            size="sm"
            variant="secondary"
            @click="e2ee.offerPasskey(false)"
          >
            {{ t('encryption.passkey.notNow') }}
          </UiButton>
        </div>
      </div>
      <FieldHint v-if="!e2ee.info.holdsIdentity">{{ t('encryption.passkey.needsKey') }}</FieldHint>
      <FieldHint v-else-if="!canTurnOn">{{ unavailableText }}</FieldHint>
      <FieldHint v-else-if="turnOnInBrowser && passkeys.length">
        {{ t('encryption.passkey.browser') }}
      </FieldHint>
      <FieldHint v-if="!passkeys.length && !passkeyList.isPending.value">
        {{
          passkeysSupported()
            ? t('encryption.passkey.noPasskeys')
            : t('encryption.passkey.noPasskeysDesktop')
        }}
      </FieldHint>
      <ul
        v-if="passkeys.length"
        class="m-0 grid list-none gap-3 p-0"
        data-encryption-passkeys
      >
        <li
          v-for="passkey in passkeys"
          :key="passkey.id"
        >
          <SettingRow
            :label="passkey.name"
            :description="passkey.encryption ? t('passkeys.encryption') : undefined"
          >
            <AppSwitch
              :model-value="passkey.encryption"
              :disabled="switching || (!passkey.encryption && !canTurnOn)"
              :aria-label="t('encryption.passkey.switchLabel', { name: passkey.name })"
              @update:model-value="setPasskey(passkey, $event)"
            />
          </SettingRow>
        </li>
      </ul>
      <FieldHint
        v-if="e2ee.recordTooLarge"
        role="status"
      >
        {{ t('encryption.passkey.tooLarge') }}
      </FieldHint>
      <div
        v-if="desktopStep"
        class="flex flex-wrap items-center gap-2"
        data-encryption-passkey-browser
      >
        <p
          class="m-0 text-[13px] text-muted-foreground"
          role="status"
        >
          {{
            desktopStep === 'browser'
              ? t('encryption.passkey.browserWaiting')
              : t('encryption.passkey.storing', { name: switchingName })
          }}
        </p>
        <UiButton
          v-if="desktopStep === 'browser'"
          variant="secondary"
          size="sm"
          @click="cancelDesktop"
        >
          {{ t('encryption.approval.cancel') }}
        </UiButton>
      </div>
      <p
        v-if="switchNotice"
        class="m-0 text-[13px] text-muted-foreground"
        role="status"
      >
        {{ switchNotice }}
      </p>
      <UiAlert
        v-if="switchProblem"
        as="p"
        variant="destructive"
        presentation="inline"
        role="alert"
        data-encryption-passkey-problem
      >
        {{ switchProblem }}
        <template v-if="switchAddAgain">
          <SettingLink
            to="add-passkey"
            data-encryption-passkey-add-again
            >{{ t('encryption.passkey.addAgain') }}</SettingLink
          >.
        </template>
      </UiAlert>
    </SettingGroup>

    <SettingGroup
      v-if="e2ee.ready"
      :title="t('encryption.settings.approveDevice')"
    >
      <template v-if="canApprove">
        <p class="m-0 text-[13px] text-muted-foreground">
          {{ t('encryption.settings.approveHelp') }}
        </p>
        <QrScanner
          v-if="scanning"
          @result="scanned"
        />
        <div v-else>
          <UiButton
            size="sm"
            :disabled="approving"
            @click="scanning = true"
          >
            <AppIcon
              name="qr"
              :size="15"
            />{{ t('encryption.approval.scanTitle') }}
          </UiButton>
        </div>
        <form
          class="grid gap-2"
          data-encryption-pending
          @submit.prevent="approve(typedCode)"
        >
          <label
            class="text-[13px] font-[600]"
            for="encryption-approval-code"
            >{{ t('encryption.approval.typeCode') }}</label
          >
          <div class="flex flex-wrap items-center gap-2">
            <UiInput
              id="encryption-approval-code"
              v-model="typedCode"
              class="max-w-72 font-code tabular-nums"
              inputmode="numeric"
              autocomplete="off"
              :placeholder="'00000 00000 00000 00000'"
            />
            <UiButton
              size="sm"
              type="submit"
              :disabled="approving || !typedCode.trim()"
            >
              {{ t('encryption.approval.approveThis') }}
            </UiButton>
          </div>
          <p class="m-0 text-[13px] text-muted-foreground">
            {{
              waiting
                ? t('encryption.approval.waitingCount', { count: waiting }, waiting)
                : t('encryption.approval.pendingNone')
            }}
          </p>
        </form>
      </template>
      <p
        v-else
        class="m-0 text-[13px] text-muted-foreground"
      >
        {{ t('encryption.settings.approveNeedsIdentity') }}
      </p>
      <p
        v-if="approveStatus"
        class="m-0 text-[13px]"
        role="status"
      >
        {{ approveStatus }}
      </p>
      <p
        v-if="approveProblem"
        class="m-0 text-[13px] text-destructive"
        role="alert"
      >
        {{ approveProblem }}
      </p>
    </SettingGroup>

    <SettingGroup
      v-if="devices.length"
      :title="t('encryption.settings.devices')"
    >
      <p class="m-0 text-[13px] text-muted-foreground">
        {{ t('encryption.settings.devicesHelp') }}
      </p>
      <ul
        class="m-0 grid list-none gap-2 p-0"
        data-encryption-devices
      >
        <li
          v-for="device in devices"
          :key="device.deviceId"
          class="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-[13px]"
        >
          <span class="grid min-w-0">
            <strong class="truncate">{{ device.label || device.deviceId.slice(0, 8) }}</strong>
            <small class="text-muted-foreground">
              <template v-if="device.deviceId === e2ee.info.deviceId"
                >{{ t('encryption.settings.current') }} ·
              </template>
              {{ t('encryption.settings.added', { date: day(device.createdAt) }) }}
              <template v-if="addedWithText(device.deviceId)">
                · {{ addedWithText(device.deviceId) }}
              </template>
            </small>
          </span>
          <UiButton
            v-if="device.deviceId !== e2ee.info.deviceId && e2ee.ready"
            size="sm"
            variant="secondary"
            @click="remove(device)"
          >
            {{ t('encryption.settings.remove') }}
          </UiButton>
        </li>
      </ul>
    </SettingGroup>

    <SettingGroup
      v-if="
        e2ee.phase === 'ready' ||
        e2ee.phase === 'needs-approval' ||
        e2ee.phase === 'reset-elsewhere'
      "
      :title="t('encryption.settings.startFresh')"
    >
      <SettingRow
        :label="t('encryption.settings.startFresh')"
        :description="t('encryption.settings.startFreshHelp')"
      >
        <UiButton
          variant="destructive"
          size="sm"
          data-encryption-start-fresh
          @click="startFresh"
        >
          {{ t('encryption.settings.startFreshConfirm') }}
        </UiButton>
      </SettingRow>
    </SettingGroup>
  </div>
</template>
