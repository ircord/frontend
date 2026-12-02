import { storeUpload } from '../../../../utils/irc-mock'

/** A banner or background for a bot: stored like the person's own uploads. */
export default defineEventHandler(async (event) => {
  const state = await demoBots(event)
  ownBot(state, getRouterParam(event, 'botId'))
  const parts = await readMultipartFormData(event)
  const file = parts?.find((part) => part.name === 'file' && part.filename)
  if (!file) throw refuse(400, 'Choose a file to upload.')
  try {
    return storeUpload(state.session, {
      name: file.filename!,
      type: file.type?.split(';', 1)[0]?.trim().toLowerCase() || 'application/octet-stream',
      data: new Uint8Array(file.data),
      width: 0,
      height: 0,
    })
  } catch (error) {
    routeError(error)
  }
})
