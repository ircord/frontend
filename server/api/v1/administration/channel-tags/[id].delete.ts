import { wireConversation } from '../../../../../shared/utils/conversation'
import {
  demoAdminChannelTags,
  demoInServerViews,
  removeOwnerTag,
} from '../../../../utils/demo-channel-tags'
import { emit } from '../../../../utils/demo-store'

/**
 * Removes an owner tag from the list and from every channel that had it. Members of those
 * channels get the new settings; "last changed by" stays, as no channel operator changed them.
 */
export default defineEventHandler(async (event) => {
  const session = await demoSession(event)
  const id = getRouterParam(event, 'id') ?? ''
  for (const c of removeOwnerTag(session, id)) {
    if (!c.channelSettings) continue
    c.channelSettings = {
      ...c.channelSettings,
      tags: (c.channelSettings.tags ?? []).filter((tag) => tag !== id),
    }
    c.inServerViews = demoInServerViews(c)
    emit(session, { type: 'conversation.updated', data: wireConversation(c) })
  }
  return demoAdminChannelTags(session)
})
