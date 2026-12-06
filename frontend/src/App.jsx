import { useEffect, useState } from 'react'
import AdminPage from './pages/Admin.jsx'
import DriverPage from './pages/Driver.jsx'
import { getDriverLogin, setDriverLogin, hasPin, setPin } from './api.js'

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
// driver option. Each portal has a PROFILE icon in the top corner instead:
// it opens a side menu with that role's own options only (driver: name,
// My Jobs, Contact Us, Log out; admin: Lock / Log out). The driver menu
// never contains anything admin-related. The only place both options
// appear together is the landing page — and a logged-in driver is sent
// straight to /driver from there, so they never even see the Admin card.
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

// A logged-in driver never sees the landing page's Admin card: send them
// straight to the driver portal. An unlocked admin goes straight to the
// admin panel. Anyone else sees the landing choice.
function resolvePath(p) {
  if (p === '/') {
    if (hasPin()) return '/admin'
    if (getDriverLogin()) return '/driver'
  }
  return p
}

// Clean landing page: two big options and nothing else. Driver goes to the
// driver login (name + the personal PIN Faraz gave them); Admin goes to the
// admin panel (ADMIN_PIN gate).
function Landing({ go }) {
  return (
    <section className="landing">
      <p className="eyebrow">EK415 · Driver Jobs</p>
      <h1 className="landing-title">Who are you?</h1>
      <div className="landing-choices">
        <button type="button" className="landing-card" onClick={() => go('/admin')}>
          <span className="landing-card-title">Admin</span>
          <span className="landing-card-sub">Post jobs, manage drivers &amp; pay</span>
        </button>
        <button type="button" className="landing-card" onClick={() => go('/driver')}>
          <span className="landing-card-title">Driver</span>
          <span className="landing-card-sub">Log in with the PIN Faraz gave you</span>
        </button>
      </div>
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

  function go(p) {
    const target = resolvePath(p === '/estimate' ? '/admin' : p)
    if (window.location.pathname !== target) {
      window.history.pushState(null, '', target)
    }
    setPath(target)
    setMenuOpen(false)
    window.scrollTo(0, 0)
  }

  const route = ROUTES.find((r) => r.path === path)
  const isLanding = !route
  const Page = route ? route.Page : null
  const isDriverPortal = path === '/driver'
  const isAdminPortal = path === '/admin'

  // --- Side-menu actions (role's own options only) ---
  function driverMenuAction(view) {
    // Switch the driver page's section (Open Jobs / My Jobs / Contact Us)
    // without leaving the portal.
    window.dispatchEvent(new CustomEvent('ek415:driver-view', { detail: view }))
    setMenuOpen(false)
  }

  function driverLogout() {
    setDriverLogin(null)
    setDriverLoginState(null)
    window.dispatchEvent(new Event('ek415:driver-login-change'))
    setMenuOpen(false)
    go('/driver')
  }

  function adminLock() {
    // The admin panel listens for this and drops back to the PIN gate.
    setPin('')
    window.dispatchEvent(new Event('ek415:admin-lock'))
    setMenuOpen(false)
  }

  return (
    <div className="app">
      <header className="topbar">
        <button type="button" className="brand brand-btn" onClick={() => go('/')} aria-label="EK415 Driver Jobs — home">
          <span className="brand-mark">EK415</span>
          <span className="brand-name">Driver Jobs</span>
        </button>
        {!isLanding && (
          <button
            type="button"
            className="profile-btn"
            onClick={() => setMenuOpen(true)}
            aria-label={isDriverPortal ? 'Driver profile menu' : 'Admin profile menu'}
            title="Profile"
          >
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <circle cx="12" cy="8" r="4" fill="currentColor" />
              <path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        )}
      </header>
      <main>
        {isLanding ? <Landing go={go} /> : <Page />}
      </main>
      {!isLanding && (
        <footer className="footer">
          EK415 Driver Jobs · Admin posts jobs, drivers accept them, Estimate shows what is owed.
        </footer>
      )}

      {/* Driver side menu: the driver's own things only — never anything
          admin-related, and no Admin option anywhere. */}
      {isDriverPortal && (
        <SideMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title={driverLogin ? driverLogin.name : 'Driver'}
          subtitle={driverLogin ? 'Driver · EK415' : 'Log in with your name + PIN'}
        >
          <button type="button" className="drawer-item" onClick={() => driverMenuAction('mine')}>
            My Jobs
          </button>
          <button type="button" className="drawer-item" onClick={() => driverMenuAction('contact')}>
            Contact Us
          </button>
          {driverLogin && (
            <button type="button" className="drawer-item danger" onClick={driverLogout}>
              Log out
            </button>
          )}
        </SideMenu>
      )}

      {/* Admin side menu: lock / log out only. */}
      {isAdminPortal && (
        <SideMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title="Faraz"
          subtitle="Admin · EK415"
        >
          <button type="button" className="drawer-item danger" onClick={adminLock}>
            Lock / Log out
          </button>
        </SideMenu>
      )}
    </div>
  )
}
