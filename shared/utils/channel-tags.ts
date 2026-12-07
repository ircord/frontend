import { CHANNEL_TAG_ID, validChannelTag } from './search-filter'

/** Most owner tags a server can have, as the backend enforces when it omits its own limit. */
export const MAX_OWNER_TAGS = 32
/** Longest owner tag name, in characters after trimming. */
export const MAX_TAG_NAME = 32
/** Longest tag ID (see CHANNEL_TAG_ID). */
export const MAX_TAG_ID = 24

/** A tag as the server's tag lists give it: owner tags carry a name, built-in tags don't. */
export interface NamedTag {
  id: string
  name?: string
  builtIn?: boolean
}

/**
 * The name to show for a tag ID: an owner tag's own name, a built-in tag's translated name, or
 * the ID when the tag is not (or no longer) on the server's list.
 */
export function channelTagLabel(
  id: string,
  tags: readonly NamedTag[] | undefined,
  builtInName: (id: string) => string | undefined,
) {
  const name = tags?.find((tag) => tag.id === id)?.name?.trim()
  return name || builtInName(id) || id
}

/** Names that would read as a built-in tag or a reserved filter word, in any case. */
const reservedNames = new Set(['news', 'gallery', 'nsfw', 'sfw', 'all', 'none'])
/** Control and format characters, such as zero-width spaces and direction overrides. */
const hiddenCharacter = /[\p{Cc}\p{Cf}]/u
/** A character that shows: not a space, separator, mark or unassigned code point. */
const visibleCharacter = /[^\p{White_Space}\p{Z}\p{M}\p{C}]/u

export type TagIdProblem = 'idRequired' | 'idFormat' | 'idReserved' | 'idTaken'
export type TagNameProblem =
  'nameRequired' | 'nameLength' | 'nameHidden' | 'nameInvisible' | 'nameReserved' | 'nameTaken'

/**
 * Why a new tag ID can't be used, as the backend decides it, or undefined. `tags` is the full
 * list, built-in tags included: an ID already on it is taken.
 */
export function tagIdProblem(id: string, tags: readonly NamedTag[]): TagIdProblem | undefined {
  if (!id) return 'idRequired'
  if (!CHANNEL_TAG_ID.test(id)) return 'idFormat'
  if (!validChannelTag(id)) return 'idReserved'
  if (tags.some((tag) => tag.id === id)) return 'idTaken'
  return undefined
}

/**
 * Why an owner tag name can't be used, as the backend decides it, or undefined. Another owner
 * tag with the same name (case ignored) makes it taken; `except` is the tag being renamed.
 */
export function tagNameProblem(
  raw: string,
  tags: readonly NamedTag[],
  except?: string,
): TagNameProblem | undefined {
  const name = raw.trim()
  if (!name) return 'nameRequired'
  if ([...name].length > MAX_TAG_NAME) return 'nameLength'
  if (hiddenCharacter.test(name)) return 'nameHidden'
  if (!visibleCharacter.test(name)) return 'nameInvisible'
  const folded = name.toLowerCase()
  if (reservedNames.has(folded)) return 'nameReserved'
  if (
    tags.some(
      (tag) => !tag.builtIn && tag.id !== except && tag.name?.trim().toLowerCase() === folded,
    )
  )
    return 'nameTaken'
  return undefined
}

/**
 * A tag ID suggested from a name: lowercase ASCII letters and digits with single hyphens, such
 * as "Food & drink" → "food-drink". Empty when the name has no such characters.
 */
export function suggestedTagId(name: string) {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, MAX_TAG_ID)
    .replace(/-+$/, '')
}
