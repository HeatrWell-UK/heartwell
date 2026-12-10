// Run 19D: one page scroll lock shared by every overlay (cookie question, menu).
// Each overlay takes a lock and gives it back; the page scrolls again only when
// the last one is released, and it returns to exactly what it was before, so
// two overlays opening and closing out of order can never leave it stuck.

let holders = 0
let before = ''

export function lockScroll(): () => void {
  const root = document.documentElement
  if (holders++ === 0) {
    before = root.style.overflow
    root.style.overflow = 'hidden'
  }
  let released = false
  return () => {
    if (released) return
    released = true
    holders = Math.max(0, holders - 1)
    if (holders === 0) root.style.overflow = before
  }
}

/** For tests. */
export const scrollLockHolders = () => holders
