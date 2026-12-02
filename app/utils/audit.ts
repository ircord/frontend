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
  'bot-handover': 'administration.handedOverBot',
  'bot-handover:offered': 'administration.offeredBot',
  'bot-handover:cancelled': 'administration.cancelledBotOffer',
  'bot-handover:declined': 'administration.declinedBotOffer',
  'bot-profile': 'administration.changedBotProfile',
  'bot-password': 'administration.changedBotPassword',
  'bot-password:pending': 'administration.startedBotPasswordChange',
  'bot-delete': 'administration.deletedBot',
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
])
