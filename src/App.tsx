import React, { Suspense, lazy, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'
import { LoadingProvider } from '@/contexts/LoadingContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { soundFx } from '@/utils/audio'
import { BtplLoader, GlobalLoadingOverlay } from '@/components/ui/BtplLoader'
import { WebsiteIntroOverlay } from '@/components/ui/WebsiteIntroOverlay'
import { LandingPage } from '@/pages/LandingPage'
import { AuthPage } from '@/pages/AuthPage'
import { JoinAuctionPage } from '@/pages/JoinAuctionPage'
import { ErrorReconnectPage } from '@/pages/ErrorReconnectPage'

const DashboardPage = lazy(() => import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const CreateAuctionWizardPage = lazy(() =>
  import('@/pages/CreateAuctionWizardPage').then((m) => ({ default: m.CreateAuctionWizardPage }))
)
const ProfilePage = lazy(() => import('@/pages/ProfilePage').then((m) => ({ default: m.ProfilePage })))
const AdminSettingsPage = lazy(() =>
  import('@/pages/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage }))
)
const AuctionRoomShell = lazy(() =>
  import('@/pages/room/AuctionRoomShell').then((m) => ({ default: m.AuctionRoomShell }))
)
const LobbyPage = lazy(() => import('@/pages/room/LobbyPage').then((m) => ({ default: m.LobbyPage })))
const LiveAuctionPage = lazy(() =>
  import('@/pages/room/LiveAuctionPage').then((m) => ({ default: m.LiveAuctionPage }))
)
const AuctionSettingsPage = lazy(() =>
  import('@/pages/room/AuctionSettingsPage').then((m) => ({ default: m.AuctionSettingsPage }))
)
const TeamManagementPage = lazy(() =>
  import('@/pages/room/TeamManagementPage').then((m) => ({ default: m.TeamManagementPage }))
)
const PlayerCataloguePage = lazy(() =>
  import('@/pages/room/PlayerCataloguePage').then((m) => ({ default: m.PlayerCataloguePage }))
)
const TeamDashboardPage = lazy(() =>
  import('@/pages/room/TeamDashboardPage').then((m) => ({ default: m.TeamDashboardPage }))
)
const TeamSquadPage = lazy(() =>
  import('@/pages/room/TeamSquadPage').then((m) => ({ default: m.TeamSquadPage }))
)
const TeamPursePage = lazy(() =>
  import('@/pages/room/TeamPursePage').then((m) => ({ default: m.TeamPursePage }))
)
const AuctionHistoryPage = lazy(() =>
  import('@/pages/room/AuctionHistoryPage').then((m) => ({ default: m.AuctionHistoryPage }))
)
const SoldPlayersPage = lazy(() =>
  import('@/pages/room/SoldPlayersPage').then((m) => ({ default: m.SoldPlayersPage }))
)
const UnsoldPlayersPage = lazy(() =>
  import('@/pages/room/UnsoldPlayersPage').then((m) => ({ default: m.UnsoldPlayersPage }))
)
const RetentionRtmPage = lazy(() =>
  import('@/pages/room/RetentionRtmPage').then((m) => ({ default: m.RetentionRtmPage }))
)
const ReportsPage = lazy(() => import('@/pages/room/ReportsPage').then((m) => ({ default: m.ReportsPage })))
const AuditHistoryPage = lazy(() =>
  import('@/pages/room/AuditHistoryPage').then((m) => ({ default: m.AuditHistoryPage }))
)

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) {
    return <BtplLoader mode="fullscreen" label="Verifying BPPL Session..." />
  }
  if (!user) {
    return <Navigate to="/auth" replace />
  }
  return <>{children}</>
}

export function App() {
  const [introComplete, setIntroComplete] = useState(false)

  useEffect(() => {
    return soundFx.attachGlobalListeners()
  }, [])

  return (
    <BrowserRouter>
      <LoadingProvider>
        <ToastProvider>
          <AuthProvider>
            <WebsiteIntroOverlay visible={!introComplete} onComplete={() => setIntroComplete(true)} />
            <GlobalLoadingOverlay suppressed={!introComplete} />

            {introComplete && (
              <Suspense fallback={<BtplLoader mode="fullscreen" label="Loading BPPL Auction..." />}>
                <Routes>
                  <Route path="/" element={<LandingPage />} />
                  <Route path="/auth" element={<AuthPage />} />
                  <Route path="/join" element={<JoinAuctionPage />} />
                  <Route path="/error" element={<ErrorReconnectPage />} />

                  <Route
                    path="/dashboard"
                    element={
                      <ProtectedRoute>
                        <DashboardPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/auctions/new"
                    element={
                      <ProtectedRoute>
                        <CreateAuctionWizardPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/profile"
                    element={
                      <ProtectedRoute>
                        <ProfilePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/settings"
                    element={
                      <ProtectedRoute>
                        <AdminSettingsPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/auctions/:auctionId"
                    element={
                      <ProtectedRoute>
                        <AuctionRoomShell />
                      </ProtectedRoute>
                    }
                  >
                    <Route index element={<Navigate to="lobby" replace />} />
                    <Route path="lobby" element={<LobbyPage />} />
                    <Route path="live" element={<LiveAuctionPage />} />
                    <Route path="settings" element={<AuctionSettingsPage />} />
                    <Route path="teams" element={<TeamManagementPage />} />
                    <Route path="players" element={<PlayerCataloguePage />} />
                    <Route path="team" element={<TeamDashboardPage />} />
                    <Route path="squad" element={<TeamSquadPage />} />
                    <Route path="purse" element={<TeamPursePage />} />
                    <Route path="history" element={<AuctionHistoryPage />} />
                    <Route path="sold" element={<SoldPlayersPage />} />
                    <Route path="unsold" element={<UnsoldPlayersPage />} />
                    <Route path="retention" element={<RetentionRtmPage />} />
                    <Route path="reports" element={<ReportsPage />} />
                    <Route path="audit" element={<AuditHistoryPage />} />
                  </Route>

                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            )}
          </AuthProvider>
        </ToastProvider>
      </LoadingProvider>
    </BrowserRouter>
  )
}

export default App
