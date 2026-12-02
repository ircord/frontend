/** Offers a bot to another account. Your password `wrong` is refused. */
export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const bot = ownBot(state, getRouterParam(event, 'botId'))
  const body = await readBody<{ username?: string; current?: string; confirmation?: string }>(event)
  const to = body?.username?.trim()
  if (!to) throw refuse(400, 'Enter the username of the new owner.')
  if (body?.current === 'wrong') {
    record(state, bot, 'bot-handover', 'refused', `to: ${to}`)
    throw refuse(403, 'Your password is not correct.')
  }
  if (to.toLowerCase() === state.me.username.toLowerCase())
    throw refuse(409, 'You already manage this bot.')
  newOwnerOffer(state, bot, to)
  record(state, bot, 'bot-handover', 'offered', `to: ${to}`)
  return bot
})
