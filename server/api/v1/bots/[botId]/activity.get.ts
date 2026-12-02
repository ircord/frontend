export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  const bot = ownBot(state, getRouterParam(event, 'botId'))
  return { items: state.activity[bot.id] ?? [] }
})
