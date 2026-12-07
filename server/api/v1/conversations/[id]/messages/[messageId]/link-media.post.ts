import { demoLinkMedia } from '../../../../../../utils/demo-link-media'
export default defineEventHandler(async (event) => {
  const body = await readBody<{ url?: unknown }>(event)
  const preview = demoLinkMedia(
    await demoSession(event),
    getRouterParam(event, 'id')!,
    decodeURIComponent(getRouterParam(event, 'messageId')!),
    typeof body?.url === 'string' ? body.url : '',
    getRequestURL(event).origin,
  )
  if (!preview) throw createError({ statusCode: 404, statusMessage: 'No preview for this link.' })
  return preview
})
