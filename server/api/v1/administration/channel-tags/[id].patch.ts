import { demoAdminChannelTags, renameOwnerTag } from '../../../../utils/demo-channel-tags'

/** Renames an owner tag; its ID, and so each channel's use of it, stays. */
export default defineEventHandler(async (event) => {
  const session = await demoSession(event)
  renameOwnerTag(
    session,
    getRouterParam(event, 'id') ?? '',
    (await readBody<{ name?: unknown }>(event)) ?? {},
  )
  return demoAdminChannelTags(session)
})
