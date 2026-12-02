/** Removes a bot's owner: the bot becomes a normal account and leaves the list. */
export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const bot = findBot(state, getRouterParam(event, 'botId'))
  const reason = getQuery(event).reason
  record(
    state,
    bot,
    'bot-unlink',
    'removed',
    [`owner: ${bot.owner.username}`, typeof reason === 'string' && reason]
      .filter(Boolean)
      .join(', '),
    'demo',
  )
  removeBot(state, bot)
  setResponseStatus(event, 204)
  return null
})
