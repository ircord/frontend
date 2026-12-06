import { demoChannelTags } from '../../utils/demo-channel-tags'

/** The server's channel tags, with the demo account's joined channels that have each one. */
export default defineEventHandler(async (event) => {
  try {
    return demoChannelTags(await demoSession(event))
  } catch (error) {
    routeError(error)
  }
})
