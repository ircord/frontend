/**
 * Labels for the actions the audit log records (Administration → Overview, and a bot's own
 * activity). An entry is `action`, with an optional `action:outcome` entry that wins when the
 * outcome changes what happened: an offer is not a hand-over.
 */
const labels: Record<string, string> = {
  'owner-grant': 'administration.madeOwner',
  'owner-revoke': 'administration.removedOwner',
  'message-delete': 'administration.deletedMessage',
  'messages-delete-recent': 'administration.deletedRecentMessages',
  'file-delete': 'administration.deletedFile',
  'bot-mark': 'administration.markedBot',
  'bot-unmark': 'administration.unmarkedBot',
  'bot-link': 'administration.linkedBot',
  'bot-assign': 'administration.assignedBotOwner',
  'bot-unlink': 'administration.unlinkedBot',
  'bot-unlink:released': 'administration.stoppedManagingBot',
  'bot-handover': 'administration.handedOverBot',
  'bot-handover:accepted': 'administration.acceptedBot',
  'bot-handover:offered': 'administration.offeredBot',
  'bot-handover:cancelled': 'administration.cancelledBotOffer',
  'bot-handover:declined': 'administration.declinedBotOffer',
  'bot-profile': 'administration.changedBotProfile',
  'bot-password': 'administration.changedBotPassword',
  'bot-password:pending': 'administration.startedBotPasswordChange',
  'bot-delete': 'administration.deletedBot',
  'channel-tag-add': 'administration.addedChannelTag',
  'channel-tag-rename': 'administration.renamedChannelTag',
  'channel-tag-remove': 'administration.removedChannelTag',
}

/** The catalog key for an audit entry, or undefined for an action this client does not know. */
export function auditLabelKey(event: { action: string; outcome: string }): string | undefined {
  return labels[`${event.action}:${event.outcome}`] ?? labels[event.action]
}

/**
 * The bot actions whose labels start with a verb ("changed the profile of bot"), so the entry
 * reads "actor, action, bot". The older labels follow the person ("alice made an owner").
 */
export const verbFirstActions = new Set([
  'bot-link',
  'bot-assign',
  'bot-unlink',
  'bot-handover',
  'bot-profile',
  'bot-password',
  'bot-delete',
  'channel-tag-add',
  'channel-tag-rename',
  'channel-tag-remove',
])

/** Bot marks succeed only as “marked” or “unmarked”; refused or unconfirmed ones are attempts. */
const botMarks = new Set(['bot-mark', 'bot-unmark'])
/** Message deletions record how many were deleted; show that with the entry. */
export const deletions = new Set(['message-delete', 'messages-delete-recent'])

/**
 * Whether an entry records an attempt rather than something done. Deletions succeed only with an
 * outcome that starts with “deleted” or “started”; anything else (refused, unconfirmed, already
 * deleted, failed) is an attempt.
 */
export function auditFailed(event: { action: string; outcome: string }) {
  if (deletions.has(event.action))
    return !event.outcome.startsWith('deleted') && !event.outcome.startsWith('started')
  if (botMarks.has(event.action)) return event.outcome !== 'marked' && event.outcome !== 'unmarked'
  return (
    event.outcome.startsWith('refused') ||
    event.outcome === 'failed' ||
    event.outcome.startsWith('failed:')
  )
}

/** The catalog sentence that frames an entry: who, what, and whether it was an attempt. */
export function auditKeypath(event: { action: string; outcome: string }) {
  const failed = auditFailed(event)
  if (verbFirstActions.has(event.action))
    return failed ? 'administration.auditBotFailed' : 'administration.auditBotSuccess'
  return failed ? 'administration.auditFailed' : 'administration.auditSuccess'
}
