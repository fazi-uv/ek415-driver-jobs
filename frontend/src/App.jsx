import { useEffect, useState } from 'react'
import AdminPage from './pages/Admin.jsx'
import DriverPage from './pages/Driver.jsx'
import LoginPanel from './components/LoginPanel.jsx'
import { NotifyToasts, NotificationPrompt, NotificationSettings } from './components/NotifyToasts.jsx'
import { registerServiceWorker } from './push.js'
import { clearLayers, initEdgeSwipeBack } from './history.js'
import { getDriverLogin, setDriverLogin, hasPin, setPin } from './api.js'
import { scrollMainToTop } from './lib.js'

// Tiny pathname router (no dependency). TWO portals only: /admin and
// /driver, from the landing page (/). Estimate lives ONLY as a tab inside
// the Admin panel — there is no standalone /estimate route; an old
// /estimate link redirects to /admin. A `public/_redirects` file sends deep
// links to index.html on static hosts (Cloudflare Pages) so /admin etc.
// load directly.
//
// ROLE SEPARATION (strict): the top bar never offers the other portal.
// There is no Admin/Drivers switcher anywhere on a portal page — a driver
// who is logged in sees no Admin option at all, and an admin sees no
// driver option. Each page carries its own screenshot header (the EK415
// logo + a gold avatar button) — the avatar opens a side menu with
// that role's own options only (driver: name, Find Jobs, Earnings,
// Contact Us, Log out; admin: Lock / Log out). The driver menu never
// contains anything admin-related. The only place both options appear
// together is the landing page — and a logged-in driver is sent
// straight to /driver from there, so they never even see the Admin card.
// The avatar buttons dispatch 'ek415:open-menu' (App owns the drawer).
const ROUTES = [
  { path: '/admin', label: 'Admin', Page: AdminPage },
  { path: '/driver', label: 'Drivers', Page: DriverPage },
]

function currentPath() {
  const p = window.location.pathname.replace(/\/$/, '') || '/'
  // Old /estimate links go to the admin panel, where Estimate is a tab.
  if (p === '/estimate') return '/admin'
  return p
}

// A logged-in driver never sees the landing page's login screen: send them
// straight to /driver from there. An unlocked admin goes straight to the
// admin panel. Anyone else sees the login screen.
function resolvePath(p) {
  if (p === '/') {
    if (hasPin()) return '/admin'
    if (getDriverLogin()) return '/driver'
  }
  return p
}

// Landing = the login screen (design screen 00): EK415 branding, an
// Admin/Driver switch, and on both sides a User ID + PIN. Admin signs in
// with User ID "fraz admin" + the admin PIN; a driver with the User ID
// Faraz allotted them + their personal PIN. There is no note text under
// Sign In. Behind the panel a muted, looping stock clip of premium cars
// on a highway at sunset plays (Faraz, 7 Dec 2026) — a dark tint keeps
// the panel readable, and the poster frame shows if the video cannot
// load. The video is a bundled royalty-free stock file, never generated.
function Landing({ go }) {
  return (
    <section className="landing">
      <video
        className="login-video"
        src="/login-cars.mp4"
        poster="/login-cars-poster.jpg"
        autoPlay
        muted
        loop
        playsInline
        aria-hidden="true"
      />
      <div className="login-video-overlay" aria-hidden="true" />
      <LoginPanel
        initialRole="admin"
        onAdminUnlock={() => go('/admin')}
        onDriverLogin={(driver, remember) => {
          setDriverLogin(driver, remember)
          window.dispatchEvent(new Event('ek415:driver-login-change'))
          go('/driver')
        }}
      />
    </section>
  )
}

// Slide-in side menu (drawer) opened from the profile icon. The backdrop
// closes it on tap; it never navigates anywhere on its own.
function SideMenu({ open, onClose, title, subtitle, children }) {
  if (!open) return null
  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="drawer" aria-label={title}>
        <div className="drawer-head">
          <div>
            <strong>{title}</strong>
            {subtitle && <div className="muted small">{subtitle}</div>}
          </div>
          <button type="button" className="btn btn-ghost btn-small" onClick={onClose} aria-label="Close menu">
            ✕
          </button>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </>
  )
}

export default function App() {
  const [path, setPath] = useState(() => resolvePath(currentPath()))
  const [menuOpen, setMenuOpen] = useState(false)
  // The admin's message-sound state — the Admin panel owns it and
  // broadcasts 'ek415:sound-state'; the menu just shows the label.
  const [adminSoundOn, setAdminSoundOn] = useState(true)
  // The logged-in driver (if any) — kept in sync with the driver page
  // through the 'ek415:driver-login-change' event.
  const [driverLogin, setDriverLoginState] = useState(() => getDriverLogin())

  useEffect(() => {
    // Keep the address bar honest if the landing redirected on load.
    if (window.location.pathname !== path) window.history.replaceState(null, '', path)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onPop = () => {
      const resolved = resolvePath(currentPath())
      if (resolved !== currentPath()) window.history.replaceState(null, '', resolved)
      setPath(resolved)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    const sync = () => setDriverLoginState(getDriverLogin())
    window.addEventListener('ek415:driver-login-change', sync)
    return () => window.removeEventListener('ek415:driver-login-change', sync)
  }, [])

  // The avatar button in each page's header opens the side menu.
  useEffect(() => {
    const open = () => setMenuOpen(true)
    window.addEventListener('ek415:open-menu', open)
    return () => window.removeEventListener('ek415:open-menu', open)
  }, [])

  // The Admin panel broadcasts its message-sound state so the profile
  // menu label stays correct.
  useEffect(() => {
    const onSoundState = (e) => setAdminSoundOn(e.detail ? e.detail.soundOn !== false : true)
    window.addEventListener('ek415:sound-state', onSoundState)
    return () => window.removeEventListener('ek415:sound-state', onSoundState)
  }, [])

  // Register the push service worker once, so a notification can arrive
  // even with the portal closed. Silent if the browser cannot do it —
  // the in-app banners still work.
  useEffect(() => {
    registerServiceWorker()
  }, [])

  // Left-edge swipe = back (mobile, Faraz, 7 Dec 2026): a swipe right
  // starting at the very left edge goes back one step, same as the
  // phone back button. Registered once for both portals.
  useEffect(() => {
    initEdgeSwipeBack()
  }, [])

  function go(p) {
    const target = resolvePath(p === '/estimate' ? '/admin' : p)
    // A portal change drops every open overlay layer — the stack belongs
    // to the screen that pushed it, never to the next one.
    clearLayers()
    if (window.location.pathname !== target) {
      window.history.pushState(null, '', target)
    }
    setPath(target)
    setMenuOpen(false)
    scrollMainToTop()
  }

  const route = ROUTES.find((r) => r.path === path)
  const isLanding = !route
  const Page = route ? route.Page : null
  const isDriverPortal = path === '/driver'
  const isAdminPortal = path === '/admin'

  // --- Side-menu actions (role's own options only) ---
  function driverMenuAction(view) {
    // Switch the driver page's section (Find Jobs / Earnings / Contact Us)
    // without leaving the portal.
    window.dispatchEvent(new CustomEvent('ek415:driver-view', { detail: view }))
    setMenuOpen(false)
  }

  function driverLogout() {
    setDriverLogin(null)
    setDriverLoginState(null)
    window.dispatchEvent(new Event('ek415:driver-login-change'))
    go('/')
  }

  function adminLock() {
    // The admin panel listens for this and drops back to the PIN gate;
    // then straight back to the first login screen.
    setPin('')
    window.dispatchEvent(new Event('ek415:admin-lock'))
    go('/')
  }

  function adminToggleSound() {
    // The Admin panel owns the sound state and toggles it.
    window.dispatchEvent(new Event('ek415:toggle-sound'))
  }

  return (
    <div className="app">
      {/* In-app notification banners (top of the screen) + the one-time
          "turn notifications on?" prompt for a logged-in user. The prompt
          asks once per device; the toggle lives in the profile menu. */}
      <NotifyToasts />
      <NotificationPrompt
        role={isAdminPortal ? 'admin' : driverLogin ? 'driver' : null}
        driverId={driverLogin ? driverLogin.id : null}
      />
      <main>
        {isLanding ? <Landing go={go} /> : <Page />}
      </main>

      {/* Driver side menu: the driver's own things only — never anything
          admin-related, and no Admin option anywhere. */}
      {isDriverPortal && (
        <SideMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title={driverLogin ? driverLogin.name : 'Driver'}
          subtitle={driverLogin ? 'Driver · EK415' : 'Log in with your User ID + PIN'}
        >
          <button type="button" className="drawer-item" onClick={() => driverMenuAction('mine')}>
            Find Jobs
          </button>
          <button type="button" className="drawer-item" onClick={() => driverMenuAction('earnings')}>
            My Earnings
          </button>
          <button type="button" className="drawer-item" onClick={() => driverMenuAction('contact')}>
            Contact Us
          </button>
          <NotificationSettings role="driver" driverId={driverLogin ? driverLogin.id : null} />
          {driverLogin && (
            <button type="button" className="drawer-item danger" onClick={driverLogout}>
              Log out
            </button>
          )}
        </SideMenu>
      )}

      {/* Admin side menu: sound toggle + lock / log out. Logging out
          goes straight back to the first login screen. */}
      {isAdminPortal && (
        <SideMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title="Faraz"
          subtitle="Admin · EK415"
        >
          <NotificationSettings role="admin" driverId={null} />
          <button type="button" className="drawer-item" onClick={adminToggleSound}>
            Sound: {adminSoundOn ? 'On' : 'Off'}
          </button>
          <button type="button" className="drawer-item danger" onClick={adminLock}>
            Lock / Log out
          </button>
        </SideMenu>
      )}
    </div>
  )
}
