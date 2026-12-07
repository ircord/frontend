import { demoLinkMedia } from '../../../../../../utils/demo-link-media'
export default defineEventHandler(async (event) => {
  const body = await readBody<{ url?: unknown }>(event)
  let messageId: string
  try {
    messageId = decodeURIComponent(getRouterParam(event, 'messageId')!)
  } catch {
    // Malformed percent-encoding names no message of this session.
    messageId = ''
  }
  const preview = demoLinkMedia(
    await demoSession(event),
    getRouterParam(event, 'id')!,
    messageId,
    typeof body?.url === 'string' ? body.url : '',
    getRequestURL(event).origin,
  )
  if (!preview) throw createError({ statusCode: 404, statusMessage: 'No preview for this link.' })
  return preview
})
