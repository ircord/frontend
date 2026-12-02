export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const bot = findBot(state, getRouterParam(event, 'botId'))
  if (!state.offers.some((offer) => offer.botId === bot.id)) throw refuse(404, 'No offer found.')
  clearOffer(state, bot)
  record(state, bot, 'bot-handover', 'declined', `from: ${bot.owner.username}`)
  setResponseStatus(event, 204)
  return null
})
