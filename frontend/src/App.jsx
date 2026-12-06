import { useEffect, useState } from 'react'
import AdminPage from './pages/Admin.jsx'
import DriverPage from './pages/Driver.jsx'
import EstimatePage from './pages/Estimate.jsx'

// Tiny pathname router (no dependency). Routes: /admin, /driver, /estimate.
// Default route is /estimate. A `public/_redirects` file sends deep links to
// index.html on static hosts (Cloudflare Pages) so /admin etc. load directly.
const ROUTES = [
  { path: '/admin', label: 'Admin', Page: AdminPage },
  { path: '/driver', label: 'Drivers', Page: DriverPage },
  { path: '/estimate', label: 'Estimate', Page: EstimatePage },
]

function currentRoute() {
  const p = window.location.pathname.replace(/\/$/, '') || '/estimate'
  return ROUTES.find((r) => r.path === p) || ROUTES[2]
}

export default function App() {
  const [route, setRoute] = useState(currentRoute())

  useEffect(() => {
    const onPop = () => setRoute(currentRoute())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  function go(path) {
    if (window.location.pathname !== path) {
      window.history.pushState(null, '', path)
    }
    setRoute(ROUTES.find((r) => r.path === path) || ROUTES[2])
    window.scrollTo(0, 0)
  }

  const { Page } = route

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">EK415</span>
          <span className="brand-name">Driver Jobs</span>
        </div>
        <nav className="switcher" aria-label="Portals">
          {ROUTES.map((r) => (
            <button
              key={r.path}
              type="button"
              className={r.path === route.path ? 'nav-btn active' : 'nav-btn'}
              aria-current={r.path === route.path ? 'page' : undefined}
              onClick={() => go(r.path)}
            >
              {r.label}
            </button>
          ))}
        </nav>
      </header>
      <main>
        <Page />
      </main>
      <footer className="footer">
        EK415 Driver Jobs · Admin posts jobs, drivers accept them, Estimate shows what is owed.
      </footer>
    </div>
  )
}
