/**
 * The demo person is a server owner, so Administration opens. Only Bots and Channel tags have demo
 * data: the other sections show their own errors, as they have no demo routes.
 */
export default defineEventHandler(() => ({ owner: true }))
