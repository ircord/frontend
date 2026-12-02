export default defineEventHandler(async (event) => ({ items: (await demoBots(event)).offers }))
