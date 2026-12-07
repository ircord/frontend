/**
 * Demo counterpart of Go's channel tags and content selection (backend/internal/channeltag and
 * irc/selection.go): the server's tag list with its owner tags, participation in server-wide
 * views and the `scope`, `channelTag` and `sensitive` parameters of Links and Search.
 */
import type { components } from '../../shared/generated/api'
import type { Conversation } from '../../shared/types/chat'
import { CHANNEL_TAG_ID, MAX_CHANNEL_TAGS, hasChannelTag } from '../../shared/utils/search-filter'
import {
  MAX_OWNER_TAGS,
  MAX_TAG_NAME,
  tagIdProblem,
  tagNameProblem,
  type NamedTag,
} from '../../shared/utils/channel-tags'
import { refuse } from './demo-bots'
import type { DemoSession } from './demo-store'

/** The built-in tags, first on the server's tag list. */
export const builtInTagIds = ['news', 'gallery'] as const

/** An owner tag: the server owner chose its ID and name. */
export interface OwnerTag {
  id: string
  name: string
}
/** Each demo session's owner tags, in the order they were added. */
const ownerTagLists = new WeakMap<DemoSession, OwnerTag[]>()
export function demoOwnerTags(session: DemoSession) {
  let list = ownerTagLists.get(session)
  if (!list) ownerTagLists.set(session, (list = []))
  return list
}

/** The server's tag list: the built-in tags, then the owner tags. */
export const demoTagIds = (session: DemoSession): string[] => [
  ...builtInTagIds,
  ...demoOwnerTags(session).map((tag) => tag.id),
]

/** Why a list of tags can't be used, or an empty string. Matches the Go sentences. */
export function channelTagProblem(session: DemoSession, tags: readonly string[]) {
  if (tags.length > MAX_CHANNEL_TAGS) return `Choose at most ${MAX_CHANNEL_TAGS} channel tags.`
  const known = demoTagIds(session)
  const unknown = tags.find((tag) => !CHANNEL_TAG_ID.test(tag) || !known.includes(tag))
  return unknown === undefined
    ? ''
    : "This server has no such channel tag. Choose a tag from the server's tag list."
}

/** Sorted, without repeats or tags that left the list. */
export const normalTags = (session: DemoSession, tags: readonly string[]) => {
  const known = demoTagIds(session)
  return [...new Set(tags)].filter((tag) => known.includes(tag)).sort()
}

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
  const withTag = (id: string) =>
    session.bootstrap.conversations
      .filter((c) => hasChannelTag(c, [id]))
      .map((c) => c.id)
      .sort()
  return {
    tags: [
      ...builtInTagIds.map((id) => ({ id, builtIn: true, conversationIds: withTag(id) })),
      ...demoOwnerTags(session).map((tag) => ({
        id: tag.id,
        name: tag.name,
        builtIn: false,
        conversationIds: withTag(tag.id),
      })),
    ],
  }
}

/** The owners' view of the list: every tag with how many channels carry it. */
export function demoAdminChannelTags(
  session: DemoSession,
): components['schemas']['AdminChannelTags'] {
  const channels = (id: string) =>
    session.bootstrap.conversations.filter(
      (c) => c.kind === 'channel' && !c.party && c.channelSettings?.tags?.includes(id),
    ).length
  return {
    tags: [
      ...builtInTagIds.map((id) => ({ id, builtIn: true, channels: channels(id) })),
      ...demoOwnerTags(session).map((tag) => ({
        id: tag.id,
        name: tag.name,
        builtIn: false,
        channels: channels(tag.id),
      })),
    ],
    maxOwnerTags: MAX_OWNER_TAGS,
  }
}

/**
 * Owner tag changes, with the Go statuses and sentences: 409 for a taken ID or a built-in tag,
 * 422 for a broken rule or a full list, 404 for a rename of a tag that isn't an owner tag.
 */
export function addOwnerTag(session: DemoSession, input: { id?: unknown; name?: unknown }) {
  const id = typeof input.id === 'string' ? input.id : ''
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const list = demoOwnerTags(session)
  const all = demoAdminChannelTags(session).tags
  const idProblem = tagIdProblem(id, all)
  if (idProblem === 'idTaken')
    throw refuse(409, 'A channel tag with this ID already exists. Choose another ID.')
  if (idProblem)
    throw refuse(
      422,
      idProblem === 'idReserved'
        ? 'This tag ID is reserved. Choose another ID.'
        : 'A tag ID is 1 to 24 lowercase letters, digits or hyphens, and starts with a letter or digit.',
    )
  nameCheck(name, all)
  if (list.length >= MAX_OWNER_TAGS)
    throw refuse(422, `This server already has ${MAX_OWNER_TAGS} owner tags. Remove one first.`)
  list.push({ id, name })
}

export function renameOwnerTag(session: DemoSession, id: string, input: { name?: unknown }) {
  if ((builtInTagIds as readonly string[]).includes(id))
    throw refuse(409, 'Built-in channel tags cannot be renamed.')
  const tag = demoOwnerTags(session).find((item) => item.id === id)
  if (!tag) throw refuse(404, 'This server has no such owner tag.')
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  nameCheck(name, demoAdminChannelTags(session).tags, id)
  tag.name = name
}

/** Takes the tag off the list; returns the channels that had it, for the caller to rewrite. */
export function removeOwnerTag(session: DemoSession, id: string) {
  if ((builtInTagIds as readonly string[]).includes(id))
    throw refuse(409, 'Built-in channel tags cannot be removed.')
  const list = demoOwnerTags(session)
  const index = list.findIndex((tag) => tag.id === id)
  if (index < 0) return []
  list.splice(index, 1)
  return session.bootstrap.conversations.filter((c) => c.channelSettings?.tags?.includes(id))
}

function nameCheck(name: string, tags: readonly NamedTag[], except?: string) {
  const problem = tagNameProblem(name, tags, except)
  if (!problem) return
  const sentences: Record<string, string> = {
    nameRequired: 'Enter a tag name.',
    nameLength: `A tag name has at most ${MAX_TAG_NAME} characters.`,
    nameHidden: 'A tag name cannot contain control or format characters.',
    nameInvisible: 'A tag name needs at least one visible character.',
    nameReserved: 'This tag name is reserved. Choose another name.',
    nameTaken: 'Another channel tag already has this name. Choose another name.',
  }
  throw refuse(422, sentences[problem]!)
}

export interface DemoSelection {
  scope: 'all' | 'server'
  channelTags: string[]
  sensitive: 'include' | 'exclude'
}

/** The selection parameters as Go reads them; problems are 422 sentences. */
export function readSelection(
  session: DemoSession,
  query: Record<string, unknown>,
): DemoSelection | { error: string } {
  const one = (value: unknown) => (Array.isArray(value) ? value[0] : value)
  const scope = String(one(query.scope) ?? 'all') || 'all'
  if (scope !== 'all' && scope !== 'server') return { error: 'scope must be all or server.' }
  const raw = query.channelTag
  const channelTags = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map(String)
  const problem = channelTagProblem(session, channelTags)
  if (problem) return { error: problem }
  const sensitive =
    String(one(query.sensitive) ?? '') || (scope === 'server' ? 'exclude' : 'include')
  if (sensitive !== 'include' && sensitive !== 'exclude')
    return { error: 'sensitive must be include or exclude.' }
  return { scope, channelTags: normalTags(session, channelTags), sensitive }
}

/** Whether a conversation stays in a listing with this selection. */
export function selected(c: Conversation, sel: DemoSelection) {
  if (sel.scope === 'server' && !demoInServerViews(c)) return false
  if (sel.channelTags.length && !hasChannelTag(c, sel.channelTags)) return false
  if (sel.sensitive === 'exclude' && c.kind === 'channel' && !c.party)
    return !!c.channelSettings && !c.channelSettings.nsfw
  return true
}
