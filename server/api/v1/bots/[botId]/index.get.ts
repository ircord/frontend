export default defineEventHandler(async (event) =>
  ownBot(await demoBots(event), getRouterParam(event, 'botId')),
)
