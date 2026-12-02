import { createError, type H3Event } from 'h3'
import type { components } from '../../shared/generated/api'
import type { BotAccount, BotOfferView, Member } from '../../shared/types/chat'
import type { DemoSession } from './demo-store'

type OwnerEvent = components['schemas']['OwnerEvent']
export interface Person {
  id: string
  username: string
}

/**
 * The demo's bots: who manages which bot, hand-over offers and each bot's activity. Kept per
 * demo session, like the rest of the demo's chat state. The demo person starts with no bot and
 * one offer from Noah; `echo`, the demo bot, belongs to Noah.
 */
export interface DemoBots {
  session: DemoSession
  /** The signed-in demo person. */
  me: Person
  bots: BotAccount[]
  offers: BotOfferView[]
  activity: Record<string, OwnerEvent[]>
}
const states = new WeakMap<DemoSession, DemoBots>()
const week = 7 * 24 * 60 * 60 * 1000
const noah: Person = { id: 'noah', username: 'noah' }

const profileFor = (username: string): Member => ({
  id: `bot-${username}`,
  nick: username,
  displayName: username,
  color: 'mint',
  status: 'online',
  role: 'bot',
  bio: '',
  account: username,
})

function botFor(
  session: DemoSession,
  username: string,
  owner: Person,
  source: 'password' | 'handover' | 'admin',
  extra: Partial<BotAccount> = {},
): BotAccount {
  const now = new Date().toISOString()
  return {
    id: `bot-${username}`,
    username,
    createdAt: now,
    sessions: 0,
    status: 'connected',
    networkId: session.bootstrap.networks[0]?.id,
    owner: {
      id: owner.id,
      username: owner.username,
      source,
      grantedAt: now,
      ...(source === 'admin' ? { grantedBy: 'demo' } : {}),
    },
    profile: profileFor(username),
    ...extra,
  }
}

/** The demo state for the signed-in person, created with its first use. */
export async function demoBots(event: H3Event): Promise<DemoBots> {
  const session = await demoSession(event)
  const account = await requireAccount(event)
  let state = states.get(session)
  if (!state) {
    const me = { id: account.id, username: account.username }
    const echo = botFor(session, 'echo', noah, 'password', {
      profile: session.bootstrap.members.find((m) => m.id === 'echo') ?? profileFor('echo'),
    })
    // Tally never connected: it has no network, so its profile cannot be changed yet.
    const tally = botFor(session, 'tally', noah, 'password', {
      status: 'disconnected',
      networkId: undefined,
    })
    const offeredAt = new Date().toISOString()
    const expiresAt = new Date(Date.now() + week).toISOString()
    tally.offer = { id: 'offer-tally', username: me.username, offeredAt, expiresAt }
    state = {
      session,
      me,
      bots: [echo, tally],
      offers: [
        {
          botId: tally.id,
          username: tally.username,
          from: noah.username,
          offeredAt,
          expiresAt,
          profile: tally.profile,
        },
      ],
      activity: {},
    }
    states.set(session, state)
  }
  return state
}

export function findBot(state: DemoBots, botId: string | undefined) {
  const bot = state.bots.find((item) => item.id === botId)
  if (!bot) throw refuse(404, 'Bot not found.')
  return bot
}

/** A bot the signed-in person manages; anyone else's answers 404, as the server does. */
export function ownBot(state: DemoBots, botId: string | undefined) {
  const bot = findBot(state, botId)
  if (bot.owner.id !== state.me.id) throw refuse(404, 'Bot not found.')
  return bot
}

export function record(
  state: DemoBots,
  bot: BotAccount,
  action: string,
  outcome: string,
  reason?: string,
  actor = state.me.username,
) {
  const list = (state.activity[bot.id] ??= [])
  list.unshift({
    actor,
    action,
    target: bot.username,
    outcome,
    at: new Date().toISOString(),
    ...(reason ? { reason } : {}),
  })
}

export function clearOffer(state: DemoBots, bot: BotAccount) {
  delete bot.offer
  state.offers = state.offers.filter((offer) => offer.botId !== bot.id)
}

export function createBot(
  state: DemoBots,
  username: string,
  owner: Person,
  source: 'password' | 'admin',
) {
  const bot = botFor(state.session, username, owner, source)
  state.bots.push(bot)
  return bot
}

export function removeBot(state: DemoBots, bot: BotAccount) {
  state.bots = state.bots.filter((item) => item.id !== bot.id)
  state.offers = state.offers.filter((offer) => offer.botId !== bot.id)
}

/** A problem answer; the client shows its text as the server's own. */
export const refuse = (statusCode: number, statusMessage: string) =>
  createError({ statusCode, statusMessage })

export function newOwnerOffer(state: DemoBots, bot: BotAccount, to: string) {
  const offeredAt = new Date().toISOString()
  bot.offer = {
    id: `offer-${bot.username}`,
    username: to,
    offeredAt,
    expiresAt: new Date(Date.now() + week).toISOString(),
  }
  return bot.offer
}

const profileFields = [
  'displayName',
  'bio',
  'nameColor',
  'statusEmoji',
  'statusText',
  'headline',
  'pronouns',
  'location',
  'timezone',
  'homepageUrl',
  'languages',
  'interests',
  'bannerUrl',
  'profileBackgroundUrl',
  'profileAccentColor',
  'avatarFrame',
  'avatarUrl',
] as const

/** Applies a profile patch to a bot's card: set fields change; empty or null ones clear. */
export function patchBotProfile(bot: BotAccount, input: Record<string, unknown>) {
  const member = bot.profile as unknown as Record<string, unknown>
  for (const key of profileFields) {
    if (!(key in input)) continue
    const value = input[key]
    if (value === null || value === '' || (Array.isArray(value) && !value.length)) {
      if (key === 'displayName') member.displayName = bot.username
      else delete member[key]
    } else member[key] = key === 'displayName' ? String(value).trim() : value
  }
  // The demo keeps a picture as the data URL it was sent as.
  if (typeof input.avatarDataUrl === 'string') member.avatarUrl = input.avatarDataUrl
  else if (input.avatarDataUrl === null) delete member.avatarUrl
  return Object.keys(input).filter((key) => key !== 'avatarDataUrl')
}
