/** Assigns or changes a bot's owner. `inuse` is an account that someone is signed in to. */
export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const body = await readBody<{ bot?: string; owner?: string; reason?: string }>(event)
  const name = body?.bot?.trim().toLowerCase()
  const owner = body?.owner?.trim().toLowerCase()
  if (!name || !owner) throw refuse(400, 'Enter the bot and the owner.')
  if (name === 'inuse')
    throw refuse(
      409,
      'Someone uses this account: it is signed in or has a passkey. They can add it as a bot themselves, with its password.',
    )
  const person = {
    id: owner === state.me.username.toLowerCase() ? state.me.id : owner,
    username: owner,
  }
  const known = state.bots.find((bot) => bot.username === name)
  const bot = known ?? createBot(state, name, person, 'admin')
  const former = known?.owner.username
  bot.owner = {
    id: person.id,
    username: person.username,
    source: 'admin',
    grantedAt: new Date().toISOString(),
    grantedBy: 'demo',
  }
  clearOffer(state, bot)
  record(
    state,
    bot,
    'bot-assign',
    'assigned',
    [`owner: ${owner}`, former && `was: ${former}`, body?.reason].filter(Boolean).join(', '),
    'demo',
  )
  return bot
})
