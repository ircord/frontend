import { demoAdminChannelTags } from '../../../utils/demo-channel-tags'

/** The demo server's channel tags for its owner: built-in tags first, then owner tags. */
export default defineEventHandler(async (event) => demoAdminChannelTags(await demoSession(event)))
