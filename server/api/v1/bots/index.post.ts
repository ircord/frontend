/** Adds a bot with its password. `taken` is a bot that someone else already manages. */
export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const body = await readBody<{ username?: string; password?: string }>(event)
  const username = body?.username?.trim().toLowerCase()
  if (!username || !body?.password) throw refuse(400, 'Enter the bot name and its password.')
  if (username === 'taken')
    throw refuse(409, 'This bot already has an owner. Ask them to hand it over.')
  const known = state.bots.find((bot) => bot.username === username)
  if (known) {
    if (known.owner.id === state.me.id) return known
    throw refuse(409, 'This bot already has an owner. Ask them to hand it over.')
  }
  const bot = createBot(state, username, state.me, 'password')
  record(state, bot, 'bot-link', 'created')
  return bot
})
