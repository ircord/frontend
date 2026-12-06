/**
 * Demo counterpart of Go's channel tags and content selection (backend/internal/channeltag and
 * irc/selection.go): the server's fixed tag list, participation in server-wide views and the
 * `scope`, `channelTag` and `sensitive` parameters of Links and Search.
 */
import type { components } from '../../shared/generated/api'
import type { Conversation } from '../../shared/types/chat'
import { CHANNEL_TAG_ID, MAX_CHANNEL_TAGS, hasChannelTag } from '../../shared/utils/search-filter'
import type { DemoSession } from './demo-store'

/** The server's tag list: the two built-in tags. */
export const demoTagIds = ['news', 'gallery'] as const

/** Why a list of tags can't be used, or an empty string. Matches the Go sentences. */
export function channelTagProblem(tags: readonly string[]) {
  if (tags.length > MAX_CHANNEL_TAGS) return `Choose at most ${MAX_CHANNEL_TAGS} channel tags.`
  const unknown = tags.find(
    (tag) => !CHANNEL_TAG_ID.test(tag) || !(demoTagIds as readonly string[]).includes(tag),
  )
  return unknown === undefined
    ? ''
    : "This server has no such channel tag. Choose a tag from the server's tag list."
}

/** Sorted, without repeats or tags that left the list. */
export const normalTags = (tags: readonly string[]) =>
  [...new Set(tags)].filter((tag) => (demoTagIds as readonly string[]).includes(tag)).sort()

/**
 * Like Go's inServerViews: a joined channel with known shared settings takes part when its
 * operators chose include, or auto while it is neither secret, private, invite-only nor keyed.
 */
export function demoInServerViews(c: Conversation) {
  if (c.kind !== 'channel' || c.party || c.joined === false || c.kicked || !c.channelSettings)
    return false
  const views = c.channelSettings.serverViews ?? 'auto'
  if (views !== 'auto') return views === 'include'
  return !/[spik]/.test(c.modes ?? '')
}

export function demoChannelTags(session: DemoSession): components['schemas']['ChannelTagList'] {
  return {
    tags: demoTagIds.map((id) => ({
      id,
      builtIn: true,
      conversationIds: session.bootstrap.conversations
        .filter((c) => hasChannelTag(c, [id]))
        .map((c) => c.id)
        .sort(),
    })),
  }
}

export interface DemoSelection {
  scope: 'all' | 'server'
  channelTags: string[]
  sensitive: 'include' | 'exclude'
}

/** The selection parameters as Go reads them; problems are 422 sentences. */
export function readSelection(query: Record<string, unknown>): DemoSelection | { error: string } {
  const one = (value: unknown) => (Array.isArray(value) ? value[0] : value)
  const scope = String(one(query.scope) ?? 'all') || 'all'
  if (scope !== 'all' && scope !== 'server') return { error: 'scope must be all or server.' }
  const raw = query.channelTag
  const channelTags = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map(String)
  const problem = channelTagProblem(channelTags)
  if (problem) return { error: problem }
  const sensitive =
    String(one(query.sensitive) ?? '') || (scope === 'server' ? 'exclude' : 'include')
  if (sensitive !== 'include' && sensitive !== 'exclude')
    return { error: 'sensitive must be include or exclude.' }
  return { scope, channelTags: normalTags(channelTags), sensitive }
}

/** Whether a conversation stays in a listing with this selection. */
export function selected(c: Conversation, sel: DemoSelection) {
  if (sel.scope === 'server' && !demoInServerViews(c)) return false
  if (sel.channelTags.length && !hasChannelTag(c, sel.channelTags)) return false
  if (sel.sensitive === 'exclude' && c.kind === 'channel' && !c.party)
    return !!c.channelSettings && !c.channelSettings.nsfw
  return true
}
