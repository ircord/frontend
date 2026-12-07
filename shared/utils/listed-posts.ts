/**
 * The posts that open catalog views (Links, News, Gallery) list, so a change to one of them
 * refreshes those views. Views stay alive side by side and often list the same posts, so each
 * view owns its own entries: replacing or releasing one view's posts never drops a post that
 * another view still lists.
 */
export class ListedPosts {
  private readonly views = new Map<string, Set<string>>()
  private readonly counts = new Map<string, number>()

  /** The posts a view lists now, replacing what it listed before. */
  set(view: string, ids: Iterable<string>) {
    const next = new Set(ids)
    const previous = this.views.get(view)
    for (const id of next)
      if (!previous?.has(id)) this.counts.set(id, (this.counts.get(id) ?? 0) + 1)
    if (previous) for (const id of previous) if (!next.has(id)) this.drop(id)
    if (next.size) this.views.set(view, next)
    else this.views.delete(view)
  }

  /** The view closed: it lists nothing any more. */
  release(view: string) {
    this.set(view, [])
  }

  /** Whether any open view lists this post. */
  has(id: string) {
    return (this.counts.get(id) ?? 0) > 0
  }

  private drop(id: string) {
    const left = (this.counts.get(id) ?? 0) - 1
    if (left > 0) this.counts.set(id, left)
    else this.counts.delete(id)
  }
}
