export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const bot = ownBot(state, getRouterParam(event, 'botId'))
  if (!bot.offer) throw refuse(404, 'This bot has no offer.')
  clearOffer(state, bot)
  record(state, bot, 'bot-handover', 'cancelled')
  setResponseStatus(event, 204)
  return null
})
