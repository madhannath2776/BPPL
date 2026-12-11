import { createContext, useContext } from 'react'
import { Outlet, useParams } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useLiveAuction } from '@/hooks/useLiveAuction'
import { AuctionRoomLayout } from '@/layouts/AuctionRoomLayout'
import { ErrorReconnectPage } from '@/pages/ErrorReconnectPage'
import type { ConnectionStatus, LiveAuctionSnapshot, PresenceParticipant } from '@/types/auction'
import type { AuctionMember, MemberRole, Team } from '@/types/database'

interface RoomContextValue {
  snapshot: LiveAuctionSnapshot
  connectionStatus: ConnectionStatus
  presenceUsers: PresenceParticipant[]
  remainingSeconds: number
  myMember: AuctionMember | null
  myRole: MemberRole | null
  myTeam: Team | null
  isAdmin: boolean
  resync: () => Promise<void>
}

const AuctionRoomContext = createContext<RoomContextValue | null>(null)

export function useAuctionRoom() {
  const ctx = useContext(AuctionRoomContext)
  if (!ctx) throw new Error('useAuctionRoom must be used within AuctionRoomShell')
  return ctx
}

export function AuctionRoomShell() {
  const { auctionId } = useParams()
  const { user } = useAuth()
  const { snapshot, loading, error, connectionStatus, presenceUsers, remainingSeconds, resync } =
    useLiveAuction(auctionId)

  if (loading && !snapshot) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stadium-navy text-slate-300">
        <div className="text-center space-y-3">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-gold-400 border-t-transparent" />
          <p className="font-display text-lg text-white">Connecting to BTPL Auction Room...</p>
        </div>
      </div>
    )
  }

  if (error || !snapshot) {
    return (
      <ErrorReconnectPage
        title="Unable to Load Auction Room"
        message={error ?? 'You may not have access to this room or the connection dropped.'}
        onRetry={() => void resync()}
      />
    )
  }

  const myMember = snapshot.members.find((m) => m.user_id === user?.id) ?? null
  const isCreator = snapshot.auction.created_by === user?.id
  const myRole: MemberRole | null = isCreator ? 'admin' : myMember?.role ?? null
  const isAdmin = myRole === 'admin'
  const myTeam = myMember?.team_id ? snapshot.teams.find((t) => t.id === myMember.team_id) ?? null : null

  return (
    <AuctionRoomContext.Provider
      value={{
        snapshot,
        connectionStatus,
        presenceUsers,
        remainingSeconds,
        myMember,
        myRole,
        myTeam,
        isAdmin,
        resync,
      }}
    >
      <AuctionRoomLayout
        auction={snapshot.auction}
        role={myRole}
        connectionStatus={connectionStatus}
        onReconnect={() => void resync()}
      >
        <Outlet />
      </AuctionRoomLayout>
    </AuctionRoomContext.Provider>
  )
}
