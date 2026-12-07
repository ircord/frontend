/**
 * Demo counterpart of the backend's link previews, for the demo's news and Gallery fixtures
 * only: known publishers with a headline, summary and picture, an unknown blog with a headline
 * but no picture, and the Gallery pictures (see demo-gallery). Other links get no preview. Pictures are local files, so the demo fetches
 * nothing from other sites.
 */
import type { components } from '../../shared/generated/api'
import type { DemoSession } from './demo-store'
import { demoPicture } from './demo-gallery'
import { uploadAddresses } from './demo-links'

type LinkMediaResponse = components['schemas']['LinkMediaResponse']

const previews: Record<
  string,
  { site: string; title: string; description: string; image?: string }
> = {
  'https://www.bbc.com/news/technology-68546450': {
    site: 'BBC News',
    title: 'EU agrees landmark rules on artificial intelligence',
    description:
      'The rules set new duties for companies that build and use AI systems, with the strictest checks for high-risk uses.',
    image: '/media/demo-news-bbc.svg',
  },
  'https://www.dr.dk/nyheder/viden/teknologi/danske-forskere-bygger-ny-kvantecomputer': {
    site: 'DR',
    title: 'Danske forskere bygger ny kvantecomputer',
    description:
      'Et hold på Niels Bohr Institutet vil have den første prototype klar til forsøg inden for to år.',
    image: '/media/demo-news-dr.svg',
  },
  'https://nyheder.tv2.dk/samfund/2026-12-06-togtrafikken-koerer-igen': {
    site: 'TV 2',
    title: 'Togtrafikken kører igen efter nattens storm',
    description: 'DSB venter stadig forsinkelser på flere strækninger i løbet af formiddagen.',
    image: '/media/demo-news-tv2.svg',
  },
  'https://notes.example.org/2026/12/what-the-ai-act-means': {
    site: 'notes.example.org',
    title: 'What the AI Act means for small teams',
    description: 'A short reading of the new rules, without the legal language.',
  },
}

/** The preview of a link in one of the session's messages, or undefined when the demo has none. */
export function demoLinkMedia(
  session: DemoSession,
  conversationId: string,
  messageId: string,
  url: string,
  origin: string,
): LinkMediaResponse | undefined {
  const message = session.messages[conversationId]?.find((m) => m.id === messageId)
  if (!message) return undefined
  // An upload previews as itself, as in Go (see uploadAddresses).
  const uploads = message.attachments ?? (message.attachment ? [message.attachment] : [])
  const upload = uploads.find((_, i) => uploadAddresses(message, origin)[i] === url)
  if (
    upload &&
    (upload.contentType?.startsWith('image/') || /\.(png|jpe?g|webp|avif|gif)$/i.test(upload.url))
  )
    return {
      kind: 'media',
      provider: 'image',
      url,
      title: upload.name,
      assets: [
        {
          kind: 'image',
          url,
          ...(upload.contentType ? { contentType: upload.contentType } : {}),
          ...(upload.width && upload.height ? { width: upload.width, height: upload.height } : {}),
        },
      ],
    }
  if (!message.text.includes(url)) return undefined
  const picture = demoPicture(url, origin)
  if (picture) return picture
  const preview = previews[url]
  if (!preview) return undefined
  return {
    kind: 'card',
    provider: 'demo',
    url,
    assets: [],
    card: {
      site: preview.site,
      title: preview.title,
      description: preview.description,
      ...(preview.image ? { image: new URL(preview.image, origin).href } : {}),
    },
  }
}
