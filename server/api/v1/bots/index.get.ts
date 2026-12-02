export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  return { items: state.bots.filter((bot) => bot.owner.id === state.me.id) }
})
