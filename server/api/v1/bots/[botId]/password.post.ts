/** Sets a new bot password. Your password `wrong` is refused, so the denied path can be shown. */
export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const bot = ownBot(state, getRouterParam(event, 'botId'))
  const body = await readBody<{ current?: string; confirmation?: string; password?: string }>(event)
  if (body?.current === 'wrong') {
    record(state, bot, 'bot-password', 'refused')
    throw refuse(403, 'Your password is not correct.')
  }
  if (!body?.password || body.password.length < 8)
    throw refuse(400, 'Use a password with at least 8 characters.')
  record(state, bot, 'bot-password', 'completed')
  return {
    username: bot.username,
    status: 'completed',
    sessionsRevoked: 0,
    passkeysRemoved: 0,
    associated: true,
  }
})
