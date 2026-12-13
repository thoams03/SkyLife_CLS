import React, { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { MotionConfig, motion } from 'framer-motion'
import TopBar from './TopBar'
import ResumeFlightPrompt from './ResumeFlightPrompt'
import { useCareerStore } from '../store/careerStore'
import { useMissionStore } from '../store/missionStore'
import { applyCompanyTheme } from '../utils/theme'
import type { CompanyConfig } from '../types'

const PAGE_TITLES: Record<string, string> = {
  '/app/dashboard': 'Operations',
  '/app/dispatch': 'Dispatch',
  '/app/tracking': 'Live flight',
  '/app/logbook': 'Logbook',
  '/app/fleet': 'Fleet',
  '/app/clients': 'Clients',
  '/app/profile': 'Pilot record',
  '/app/settings': 'Settings'
}

export default function Layout() {
  const location = useLocation()
  const { activeCareer } = useCareerStore()
  const { loadMissions } = useMissionStore()
  const pageTitle = PAGE_TITLES[location.pathname] ?? (location.pathname.startsWith('/app/clients/') ? 'Client' : '')

  useEffect(() => {
    if (activeCareer?.id) loadMissions(activeCareer.id)
  }, [activeCareer?.id])

  useEffect(() => {
    if (!activeCareer) { applyCompanyTheme(null); return }
    const companyApi = window.skylife.company as unknown as { list: () => Promise<CompanyConfig[]> }
    companyApi.list().then(companies => {
      const match = companies.find(
        c => c.id === activeCareer.company_id || c.name.toLowerCase() === activeCareer.company_name.toLowerCase()
      )
      applyCompanyTheme(match?.accentColor)
    }).catch(err => console.error('Failed to load company theme:', err))
  }, [activeCareer?.id, activeCareer?.company_id])

  if (!activeCareer) return <Navigate to="/" replace />

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-surface-base">
      <TopBar />
      <main className="flex-1 min-h-0 overflow-auto">
        <h1 className="sr-only">{pageTitle}</h1>
        <MotionConfig reducedMotion="user">
          <motion.div key={location.pathname} className="h-full"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            transition={{ duration: 0.22, ease: [0.25, 0.46, 0.45, 0.94] }}>
            <Outlet />
          </motion.div>
        </MotionConfig>
      </main>
      <ResumeFlightPrompt />
    </div>
  )
}
