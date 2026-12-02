/** Deletes a bot. The password `wrong` is refused, so the denied path can be shown. */
export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const bot = ownBot(state, getRouterParam(event, 'botId'))
  const body = await readBody<{ password?: string; confirmation?: string }>(event)
  if (body?.password === 'wrong') throw refuse(403, 'Your password is not correct.')
  removeBot(state, bot)
  setResponseStatus(event, 204)
  return null
})
