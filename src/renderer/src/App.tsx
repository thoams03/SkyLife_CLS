import React from 'react'
import { useEffect } from 'react'
import { HashRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { useCareerStore } from './store/careerStore'
import { useSimStore } from './store/simStore'
import { useSettingsStore } from './store/settingsStore'
import Home from './pages/Home'
import SetupWizard from './pages/SetupWizard'
import Layout from './components/Layout'
import Dashboard from './pages/Dashboard'
import Dispatch from './pages/Dispatch'
import LiveTracking from './pages/LiveTracking'
import Logbook from './pages/Logbook'
import Fleet from './pages/Fleet'
import Settings from './pages/Settings'
import ClientProfile from './pages/ClientProfile'
import ClientRoster from './pages/ClientRoster'
import PilotProfile from './pages/PilotProfile'
export default function App() {
  const { loadCareers } = useCareerStore()
  const { init: initSim } = useSimStore()
  const { load: loadSettings, loaded: settingsLoaded, theme } = useSettingsStore()

  useEffect(() => {
    if (settingsLoaded) localStorage.setItem('skylife_theme', theme)
  }, [settingsLoaded, theme])

  useEffect(() => {
    let simCleanup: (() => void) | undefined

    const init = async () => {
      try {
        await loadSettings()
        await loadCareers()
      } finally {
        const boot = document.getElementById('boot')
        boot?.classList.add('done')
        setTimeout(() => boot?.remove(), 300)
      }
      simCleanup = initSim() ?? undefined
    }

    init()
    return () => { simCleanup?.() }
  }, [])

  return (
    <>
      <Router>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/setup" element={<SetupWizard />} />
          <Route path="/app" element={<Layout />}>
            <Route index element={<Navigate to="/app/dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="dispatch" element={<Dispatch />} />
            <Route path="tracking" element={<LiveTracking />} />
            <Route path="logbook" element={<Logbook />} />
            <Route path="fleet" element={<Fleet />} />
            <Route path="clients" element={<ClientRoster />} />
            <Route path="profile" element={<PilotProfile />} />
            <Route path="settings" element={<Settings />} />
            <Route path="clients/:name" element={<ClientProfile />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
    </>
  )
}
