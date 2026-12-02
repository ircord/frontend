/**
 * A WHOIS answer for the profile card. Only what the card shows from the bot link: the
 * demo has no IRC server, so a person's card gets no server rows, and a bot's card names who
 * manages it.
 */
export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const nick = String(getQuery(event).nick ?? '')
  const bot = state.bots.find((item) => item.username === nick.toLowerCase())
  const members = state.session.bootstrap.members
  const ownerMember = bot
    ? bot.owner.id === state.me.id
      ? state.session.bootstrap.user
      : members.find((member) => member.id === bot.owner.id)
    : undefined
  return {
    found: !!bot,
    nickname: nick,
    channels: [],
    secure: true,
    operator: false,
    ...(bot ? { managedBy: { username: bot.owner.username, member: ownerMember } } : {}),
  }
})
