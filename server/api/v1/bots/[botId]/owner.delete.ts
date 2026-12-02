/** Stops managing a bot: it is a normal account afterwards, so it leaves the list. */
export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const bot = ownBot(state, getRouterParam(event, 'botId'))
  record(state, bot, 'bot-unlink', 'released', `owner: ${state.me.username}`)
  removeBot(state, bot)
  setResponseStatus(event, 204)
  return null
})
