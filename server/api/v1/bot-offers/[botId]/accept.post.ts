export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const bot = findBot(state, getRouterParam(event, 'botId'))
  if (!state.offers.some((offer) => offer.botId === bot.id)) throw refuse(404, 'No offer found.')
  const from = bot.owner.username
  clearOffer(state, bot)
  bot.owner = {
    id: state.me.id,
    username: state.me.username,
    source: 'handover',
    grantedAt: new Date().toISOString(),
    grantedBy: from,
  }
  record(state, bot, 'bot-handover', 'accepted', `from: ${from}`)
  return bot
})
