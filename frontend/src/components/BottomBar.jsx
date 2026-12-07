// Fixed bottom bar (Faraz, 7 Dec 2026): the bar is FIXED in one
// place at the bottom of the screen — always visible, stuck, never
// sliding away, never moving. There is no hiding behaviour and no
// Menu handle. The scrollable content area always ends above the
// bar (bottom padding on <main>), so no card, button, text or list
// item is ever hidden underneath it. On desktop the bar never shows
// (the top tab row is used instead).
//
// The round gold Post (+) button rides inside the bar, so it is
// always reachable in exactly the same place.

export default function BottomBar({ label, children }) {
  return (
    <nav className="bottombar bottombar-fixed" aria-label={label}>
      <div className="bottombar-inner">{children}</div>
    </nav>
  )
}
