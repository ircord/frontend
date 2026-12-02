export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const bot = ownBot(state, getRouterParam(event, 'botId'))
  const input = await readBody<Record<string, unknown>>(event)
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw refuse(400, 'Send the profile fields to change.')
  const changed = patchBotProfile(bot, input)
  record(state, bot, 'bot-profile', 'saved', changed.join(', '))
  return bot.profile
})
