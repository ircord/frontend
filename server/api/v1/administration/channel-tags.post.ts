import { addOwnerTag, demoAdminChannelTags } from '../../../utils/demo-channel-tags'

/** Adds an owner tag with an ID and a name. */
export default defineEventHandler(async (event) => {
  const session = await demoSession(event)
  addOwnerTag(session, (await readBody<{ id?: unknown; name?: unknown }>(event)) ?? {})
  setResponseStatus(event, 201)
  return demoAdminChannelTags(session)
})
