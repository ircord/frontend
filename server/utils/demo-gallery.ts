/**
 * Demo pictures for the Gallery. Demo posts link to images.ircord.example, a reserved host
 * nobody serves. The demo resolves those links to artwork bundled under /media/gallery/, so
 * previews show without fetching anything from the internet.
 */
import type { components } from '../../shared/generated/api'

export const DEMO_IMAGE_HOST = 'images.ircord.example'

const pictures: Record<string, { file: string; width: number; height: number }> = {
  '/design/dunes.jpg': { file: 'dunes.svg', width: 1200, height: 900 },
  '/design/harbor.jpg': { file: 'harbor.svg', width: 900, height: 1200 },
  '/design/palette.png': { file: 'palette.svg', width: 1000, height: 1000 },
  '/design/terrazzo.webp': { file: 'terrazzo.svg', width: 1200, height: 800 },
  '/design/loading.gif': { file: 'loader.svg', width: 480, height: 480 },
  '/off-topic/after-hours.jpg': { file: 'after-hours.svg', width: 1000, height: 1000 },
}

/** The demo's link preview for one of its pictures, or undefined for any other address. */
export function demoPicture(
  raw: string,
  origin: string,
): components['schemas']['LinkMediaResponse'] | undefined {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return
  }
  if (url.protocol !== 'https:' || url.hostname !== DEMO_IMAGE_HOST) return
  const picture = pictures[url.pathname]
  if (!picture) return
  return {
    kind: 'media',
    provider: url.pathname.endsWith('.gif') ? 'gif' : 'image',
    url: raw,
    title: url.pathname.split('/').at(-1),
    assets: [
      {
        kind: 'image',
        url: new URL(`/media/gallery/${picture.file}`, origin).href,
        contentType: 'image/svg+xml',
        width: picture.width,
        height: picture.height,
      },
    ],
  }
}
