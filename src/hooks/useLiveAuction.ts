import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { getSupabaseClient } from '@/lib/supabase'
import { fetchAuctionSnapshot, type ShuffledTeamAllocation } from '@/services/auctionService'
import type { ConnectionStatus, LiveAuctionSnapshot, PresenceParticipant } from '@/types/auction'
import type {
  Auction,
  AuctionEvent,
  AuctionMember,
  AuctionPlayer,
  AuctionState,
  Bid,
  Team,
  TeamSquadEntry,
} from '@/types/database'
import { computeRemainingSeconds } from '@/utils/auctionRules'
import { useAuth } from '@/contexts/AuthContext'

export function useLiveAuction(auctionId: string | undefined) {
  const { user, profile } = useAuth()
  const [snapshot, setSnapshot] = useState<LiveAuctionSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('reconnecting')
  const [presenceUsers, setPresenceUsers] = useState<PresenceParticipant[]>([])
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const [shuffledAllocations, setShuffledAllocations] = useState<ShuffledTeamAllocation[]>([])
  const [shuffledAtVersion, setShuffledAtVersion] = useState(0)

  const stateVersionRef = useRef<number>(0)
  const maxEventSeqRef = useRef<number>(0)
  const hasConnectedOnceRef = useRef<boolean>(false)
  const channelRef = useRef<RealtimeChannel | null>(null)

  const loadSnapshot = useCallback(async () => {
    if (!auctionId) return
    try {
      const data = await fetchAuctionSnapshot(auctionId)
      stateVersionRef.current = data.state.state_version
      maxEventSeqRef.current = data.recentEvents.reduce(
        (max, ev) => Math.max(max, ev.sequence_number),
        0
      )
      setSnapshot(data)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load auction room')
    } finally {
      setLoading(false)
    }
  }, [auctionId])

  useEffect(() => {
    setLoading(true)
    setSnapshot(null)
    setError(null)
    setPresenceUsers([])
    setRemainingSeconds(0)
    setShuffledAllocations([])
    setShuffledAtVersion(0)
    stateVersionRef.current = 0
    maxEventSeqRef.current = 0
    hasConnectedOnceRef.current = false
    void loadSnapshot()
  }, [loadSnapshot])

  // Synchronized countdown timer derived purely from authoritative bid_ends_at + serverTimeOffsetMs
  useEffect(() => {
    const endsAt = snapshot?.state.bid_ends_at ?? null
    const status = snapshot?.state.bidding_status
    const offset = snapshot?.serverTimeOffsetMs ?? 0

    if (!endsAt || status !== 'bidding') {
      setRemainingSeconds(0)
      return
    }

    const updateTimer = () => {
      setRemainingSeconds(computeRemainingSeconds(endsAt, offset))
    }
    updateTimer()
    const timer = window.setInterval(updateTimer, 250)
    return () => window.clearInterval(timer)
  }, [snapshot?.state.bid_ends_at, snapshot?.state.bidding_status, snapshot?.serverTimeOffsetMs])

  // Supabase Realtime subscription + Presence + Reconnect hydration
  useEffect(() => {
    if (!auctionId || !user) return
    const supabase = getSupabaseClient()

    const channel = supabase.channel(`btpl-room-${auctionId}`, {
      config: {
        presence: { key: user.id },
      },
    })
    channelRef.current = channel

    channel
      .on('broadcast', { event: 'teams_shuffled' }, (msg) => {
        const allocations = (msg.payload as { allocations?: ShuffledTeamAllocation[] })?.allocations
        if (Array.isArray(allocations)) {
          setShuffledAllocations(allocations)
          setShuffledAtVersion(Date.now())
          void loadSnapshot()
        }
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'auctions', filter: `id=eq.${auctionId}` },
        (payload) => {
          if (payload.eventType === 'UPDATE' || payload.eventType === 'INSERT') {
            const nextAuction = payload.new as Auction
            setSnapshot((prev) => (prev ? { ...prev, auction: nextAuction } : prev))
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'auction_state', filter: `auction_id=eq.${auctionId}` },
        (payload) => {
          const nextState = payload.new as AuctionState
          if (!nextState || nextState.state_version <= stateVersionRef.current) {
            return
          }
          stateVersionRef.current = nextState.state_version
          setSnapshot((prev) => (prev ? { ...prev, state: nextState } : prev))
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'teams', filter: `auction_id=eq.${auctionId}` },
        (payload) => {
          setSnapshot((prev) => {
            if (!prev) return prev
            if (payload.eventType === 'DELETE') {
              const oldRow = payload.old as { id: string }
              return { ...prev, teams: prev.teams.filter((t) => t.id !== oldRow.id) }
            }
            const row = payload.new as Team
            const idx = prev.teams.findIndex((t) => t.id === row.id)
            const teams = idx >= 0 ? prev.teams.map((t) => (t.id === row.id ? row : t)) : [...prev.teams, row]
            return { ...prev, teams }
          })
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bids', filter: `auction_id=eq.${auctionId}` },
        (payload) => {
          if (payload.eventType !== 'INSERT') return
          const newBid = payload.new as Bid
          setSnapshot((prev) => {
            if (!prev) return prev
            if (prev.recentBids.some((b) => b.id === newBid.id)) return prev
            const team = prev.teams.find((t) => t.id === newBid.team_id) ?? null
            return {
              ...prev,
              recentBids: [{ ...newBid, team }, ...prev.recentBids].slice(0, 40),
            }
          })
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'auction_events', filter: `auction_id=eq.${auctionId}` },
        (payload) => {
          if (payload.eventType !== 'INSERT') return
          const ev = payload.new as AuctionEvent
          if (ev.sequence_number <= maxEventSeqRef.current) return
          maxEventSeqRef.current = ev.sequence_number
          setSnapshot((prev) => {
            if (!prev) return prev
            if (prev.recentEvents.some((e) => e.id === ev.id)) return prev
            return { ...prev, recentEvents: [ev, ...prev.recentEvents].slice(0, 60) }
          })
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'auction_players', filter: `auction_id=eq.${auctionId}` },
        (payload) => {
          const ap = payload.new as AuctionPlayer
          if (!ap?.id) return
          setSnapshot((prev) => {
            if (!prev) return prev
            const existing = prev.auctionPlayers.find((x) => x.id === ap.id)
            if (!existing) {
              void loadSnapshot()
              return prev
            }
            const winTeam = ap.winning_team_id
              ? prev.teams.find((t) => t.id === ap.winning_team_id) ?? null
              : null
            const updated: AuctionPlayer = {
              ...existing,
              ...ap,
              winning_team: winTeam,
            }
            return {
              ...prev,
              auctionPlayers: prev.auctionPlayers.map((x) => (x.id === ap.id ? updated : x)),
            }
          })
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'team_squad', filter: `auction_id=eq.${auctionId}` },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldRow = payload.old as { id: string }
            setSnapshot((prev) =>
              prev ? { ...prev, squads: prev.squads.filter((s) => s.id !== oldRow.id) } : prev
            )
            return
          }
          const entry = payload.new as TeamSquadEntry
          setSnapshot((prev) => {
            if (!prev) return prev
            const playerObj = prev.auctionPlayers.find((ap) => ap.player_id === entry.player_id)?.player
            const teamObj = prev.teams.find((t) => t.id === entry.team_id)
            const hydrated: TeamSquadEntry = { ...entry, player: playerObj, team: teamObj }
            const exists = prev.squads.some((s) => s.id === entry.id)
            const squads = exists
              ? prev.squads.map((s) => (s.id === entry.id ? hydrated : s))
              : [...prev.squads, hydrated]
            return { ...prev, squads }
          })
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'auction_members', filter: `auction_id=eq.${auctionId}` },
        (payload) => {
          const mem = payload.new as AuctionMember
          if (!mem?.id) {
            void loadSnapshot()
            return
          }
          setSnapshot((prev) => {
            if (!prev) return prev
            const idx = prev.members.findIndex((m) => m.id === mem.id)
            if (idx < 0 || mem.membership_status !== 'active') {
              void loadSnapshot()
              return prev
            }
            const existing = prev.members[idx]
            const nextTeam = mem.team_id ? prev.teams.find((t) => t.id === mem.team_id) ?? null : null
            const updated: AuctionMember = { ...existing, ...mem, team: nextTeam }
            return {
              ...prev,
              members: prev.members.map((m) => (m.id === mem.id ? updated : m)),
            }
          })
        }
      )
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<PresenceParticipant>()
        const list: PresenceParticipant[] = []
        for (const entries of Object.values(state)) {
          if (entries.length > 0) {
            list.push(entries[0])
          }
        }
        setPresenceUsers(list)
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          setConnectionStatus('connected')
          if (hasConnectedOnceRef.current) {
            // Reconnect resync: hydrate authoritative PostgreSQL state after network drop
            await loadSnapshot()
          }
          hasConnectedOnceRef.current = true
          await channel.track({
            user_id: user.id,
            display_name: profile?.display_name ?? user.email ?? 'Participant',
            role: 'member',
            team_id: null,
            online_at: new Date().toISOString(),
          })
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setConnectionStatus('reconnecting')
        } else if (status === 'CLOSED') {
          setConnectionStatus('disconnected')
        }
      })

    const handleOnline = () => {
      setConnectionStatus('reconnecting')
      void loadSnapshot()
    }
    const handleOffline = () => {
      setConnectionStatus('disconnected')
    }
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      channelRef.current = null
      void supabase.removeChannel(channel)
    }
  }, [auctionId, user, profile?.display_name, loadSnapshot])

  const broadcastTeamShuffle = useCallback(async (allocations: ShuffledTeamAllocation[]) => {
    setShuffledAllocations(allocations)
    setShuffledAtVersion(Date.now())
    if (channelRef.current) {
      await channelRef.current.send({
        type: 'broadcast',
        event: 'teams_shuffled',
        payload: { allocations },
      })
    }
  }, [])

  return {
    snapshot,
    loading,
    error,
    connectionStatus,
    presenceUsers,
    remainingSeconds,
    shuffledAllocations,
    shuffledAtVersion,
    broadcastTeamShuffle,
    resync: loadSnapshot,
  }
}
