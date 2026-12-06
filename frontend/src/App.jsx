import { useEffect, useState } from 'react'
import AdminPage from './pages/Admin.jsx'
import DriverPage from './pages/Driver.jsx'

// Tiny pathname router (no dependency). TWO portals only: /admin and
// /driver, from the landing page (/). Estimate lives ONLY as a tab inside
// the Admin panel — there is no standalone /estimate route; an old
// /estimate link redirects to /admin. A `public/_redirects` file sends deep
// links to index.html on static hosts (Cloudflare Pages) so /admin etc.
// load directly.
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

export default function App() {
  const [path, setPath] = useState(currentPath())

  useEffect(() => {
    const onPop = () => setPath(currentPath())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  function go(p) {
    const target = p === '/estimate' ? '/admin' : p
    if (window.location.pathname !== target) {
      window.history.pushState(null, '', target)
    }
    setPath(target)
    window.scrollTo(0, 0)
  }

  const route = ROUTES.find((r) => r.path === path)
  const isLanding = !route
  const Page = route ? route.Page : null

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">EK415</span>
          <span className="brand-name">Driver Jobs</span>
        </div>
        {!isLanding && (
          <nav className="switcher" aria-label="Portals">
            {ROUTES.map((r) => (
              <button
                key={r.path}
                type="button"
                className={r.path === path ? 'nav-btn active' : 'nav-btn'}
                aria-current={r.path === path ? 'page' : undefined}
                onClick={() => go(r.path)}
              >
                {r.label}
              </button>
            ))}
          </nav>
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
    </div>
  )
}
