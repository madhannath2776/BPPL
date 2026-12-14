import { getSupabaseClient } from '@/lib/supabase'
import type { LiveAuctionSnapshot } from '@/types/auction'
import type {
  Auction,
  AuctionEvent,
  AuctionMember,
  AuctionPlayer,
  AuctionState,
  AuditLog,
  Bid,
  Player,
  Team,
  TeamSquadEntry,
} from '@/types/database'

export interface CreateAuctionPayload {
  auction_name: string
  tournament_name: string
  season: string
  description: string
  auction_date: string | null
  host_name: string
  visibility: 'public' | 'private'
  currency: string
  max_teams: number
  initial_purse: number
  minimum_increment: number
  min_base_price: number
  max_base_price: number | null
  bid_timer_seconds: number
  timer_extension_seconds: number
  timer_extension_threshold_seconds: number
  squad_minimum: number
  squad_maximum: number
  overseas_limit: number | null
  home_country: string
  retention_enabled: boolean
  max_retained_players: number
  rtm_enabled: boolean
  allow_spectators: boolean
  allow_multiple_owners_per_team: boolean
  open_lobby: boolean
}

export async function fetchServerTimeOffsetMs(): Promise<number> {
  const supabase = getSupabaseClient()
  const t0 = Date.now()
  const { data, error } = await supabase.rpc('get_server_time')
  const t1 = Date.now()
  if (error || !data) return 0
  const serverMs = new Date(data as string).getTime()
  const midpoint = (t0 + t1) / 2
  return serverMs - midpoint
}

export async function fetchDashboardAuctions(userId: string): Promise<{
  myAuctions: Auction[]
  joinedAuctions: Auction[]
  publicAuctions: Auction[]
}> {
  const supabase = getSupabaseClient()

  const [createdRes, memberRes, publicRes] = await Promise.all([
    supabase.from('auctions').select('*').eq('created_by', userId).order('created_at', { ascending: false }),
    supabase
      .from('auction_members')
      .select('auction_id, auctions(*)')
      .eq('user_id', userId)
      .eq('membership_status', 'active'),
    supabase
      .from('auctions')
      .select('*')
      .eq('visibility', 'public')
      .in('status', ['lobby', 'live', 'paused', 'completed'])
      .order('created_at', { ascending: false })
      .limit(20),
  ])

  if (createdRes.error) throw createdRes.error
  if (memberRes.error) throw memberRes.error
  if (publicRes.error) throw publicRes.error

  const myAuctions = (createdRes.data ?? []) as Auction[]
  const myIds = new Set(myAuctions.map((a) => a.id))

  const joinedAuctions: Auction[] = []
  for (const row of memberRes.data ?? []) {
    const auc = (row as unknown as { auctions: Auction | null }).auctions
    if (auc && !myIds.has(auc.id)) {
      joinedAuctions.push(auc)
    }
  }

  return {
    myAuctions,
    joinedAuctions,
    publicAuctions: (publicRes.data ?? []) as Auction[],
  }
}

export async function fetchAuctionSnapshot(auctionId: string): Promise<LiveAuctionSnapshot> {
  const supabase = getSupabaseClient()

  const [
    offsetMs,
    auctionRes,
    stateRes,
    teamsRes,
    membersRes,
    playersRes,
    squadsRes,
    bidsRes,
    eventsRes,
  ] = await Promise.all([
    fetchServerTimeOffsetMs(),
    supabase.from('auctions').select('*').eq('id', auctionId).single(),
    supabase.from('auction_state').select('*').eq('auction_id', auctionId).single(),
    supabase.from('teams').select('*').eq('auction_id', auctionId).order('created_at', { ascending: true }),
    supabase
      .from('auction_members')
      .select('*, profile:profiles(id,display_name,email,avatar_url,created_at,updated_at)')
      .eq('auction_id', auctionId)
      .eq('membership_status', 'active')
      .order('joined_at', { ascending: true }),
    supabase
      .from('auction_players')
      .select(
        'id,auction_id,player_id,auction_status,final_price,winning_team_id,nomination_order,nominated_at,completed_at,player:players(id,external_player_id,player_name,photo_url,nationality,age,player_role,batting_style,bowling_style,player_category,base_price,previous_team,active_status,player_statistics,created_by,created_at,updated_at)'
      )
      .eq('auction_id', auctionId)
      .order('nomination_order', { ascending: true, nullsFirst: false }),
    supabase
      .from('team_squad')
      .select('id,auction_id,team_id,player_id,auction_player_id,purchase_price,purchase_type,purchased_at')
      .eq('auction_id', auctionId)
      .order('purchased_at', { ascending: true }),
    supabase
      .from('bids')
      .select('id,auction_id,auction_player_id,team_id,bidder_user_id,bid_amount,bid_sequence,created_at')
      .eq('auction_id', auctionId)
      .order('created_at', { ascending: false })
      .limit(25),
    supabase
      .from('auction_events')
      .select('*')
      .eq('auction_id', auctionId)
      .order('sequence_number', { ascending: false })
      .limit(30),
  ])

  if (auctionRes.error) throw auctionRes.error
  if (stateRes.error) throw stateRes.error
  if (teamsRes.error) throw teamsRes.error
  if (membersRes.error) throw membersRes.error
  if (playersRes.error) throw playersRes.error
  if (squadsRes.error) throw squadsRes.error
  if (bidsRes.error) throw bidsRes.error
  if (eventsRes.error) throw eventsRes.error

  const teams = (teamsRes.data ?? []) as Team[]
  const teamById = new Map(teams.map((t) => [t.id, t]))

  const rawAuctionPlayers = (playersRes.data ?? []) as unknown as AuctionPlayer[]
  const playerById = new Map<string, Player>()
  const auctionPlayers: AuctionPlayer[] = rawAuctionPlayers.map((ap) => {
    const resolvedPlayer = Array.isArray(ap.player) ? (ap.player[0] as Player | undefined) : ap.player
    if (resolvedPlayer) playerById.set(resolvedPlayer.id, resolvedPlayer)
    return {
      ...ap,
      player: resolvedPlayer,
      winning_team: ap.winning_team_id ? teamById.get(ap.winning_team_id) ?? null : null,
    }
  })

  const members = ((membersRes.data ?? []) as unknown as AuctionMember[]).map((m) => ({
    ...m,
    profile: Array.isArray(m.profile) ? m.profile[0] ?? null : m.profile,
    team: m.team_id ? teamById.get(m.team_id) ?? null : null,
  }))

  const squads = ((squadsRes.data ?? []) as TeamSquadEntry[]).map((s) => ({
    ...s,
    player: playerById.get(s.player_id),
    team: teamById.get(s.team_id),
  }))

  const recentBids = ((bidsRes.data ?? []) as Bid[]).map((b) => ({
    ...b,
    team: teamById.get(b.team_id) ?? null,
  }))

  return {
    auction: auctionRes.data as Auction,
    state: stateRes.data as AuctionState,
    teams,
    members,
    auctionPlayers,
    squads,
    recentBids,
    recentEvents: (eventsRes.data ?? []) as AuctionEvent[],
    serverTimeOffsetMs: offsetMs,
  }
}

export async function fetchLiveDelta(auctionId: string): Promise<{
  auction: Auction
  state: AuctionState
  teams: Team[]
  squads: TeamSquadEntry[]
}> {
  const supabase = getSupabaseClient()
  const [auctionRes, stateRes, teamsRes, squadsRes] = await Promise.all([
    supabase.from('auctions').select('*').eq('id', auctionId).single(),
    supabase.from('auction_state').select('*').eq('auction_id', auctionId).single(),
    supabase.from('teams').select('*').eq('auction_id', auctionId).order('created_at', { ascending: true }),
    supabase
      .from('team_squad')
      .select('id,auction_id,team_id,player_id,auction_player_id,purchase_price,purchase_type,purchased_at')
      .eq('auction_id', auctionId)
      .order('purchased_at', { ascending: true }),
  ])

  if (auctionRes.error) throw auctionRes.error
  if (stateRes.error) throw stateRes.error
  if (teamsRes.error) throw teamsRes.error
  if (squadsRes.error) throw squadsRes.error

  return {
    auction: auctionRes.data as Auction,
    state: stateRes.data as AuctionState,
    teams: (teamsRes.data ?? []) as Team[],
    squads: (squadsRes.data ?? []) as TeamSquadEntry[],
  }
}

export async function createAuctionRoom(payload: CreateAuctionPayload): Promise<Auction> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('create_auction_room', {
    p_auction_name: payload.auction_name,
    p_tournament_name: payload.tournament_name,
    p_season: payload.season,
    p_description: payload.description,
    p_auction_date: payload.auction_date,
    p_host_name: payload.host_name,
    p_visibility: payload.visibility,
    p_currency: payload.currency,
    p_max_teams: payload.max_teams,
    p_initial_purse: payload.initial_purse,
    p_minimum_increment: payload.minimum_increment,
    p_min_base_price: payload.min_base_price,
    p_max_base_price: payload.max_base_price,
    p_bid_timer_seconds: payload.bid_timer_seconds,
    p_timer_extension_seconds: payload.timer_extension_seconds,
    p_timer_extension_threshold_seconds: payload.timer_extension_threshold_seconds,
    p_squad_minimum: payload.squad_minimum,
    p_squad_maximum: payload.squad_maximum,
    p_overseas_limit: payload.overseas_limit,
    p_home_country: payload.home_country,
    p_retention_enabled: payload.retention_enabled,
    p_max_retained_players: payload.max_retained_players,
    p_rtm_enabled: payload.rtm_enabled,
    p_allow_spectators: payload.allow_spectators,
    p_allow_multiple_owners_per_team: payload.allow_multiple_owners_per_team,
    p_open_lobby: payload.open_lobby,
  })
  if (error) throw error
  return data as Auction
}

export async function joinAuctionByCode(
  roomCode: string,
  asSpectator = false
): Promise<{ auction_id: string; room_code: string; role: string; team_id: string | null; status?: string }> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('join_auction_by_code', {
    p_room_code: roomCode,
    p_as_spectator: asSpectator,
  })
  if (error) throw error
  return data as { auction_id: string; room_code: string; role: string; team_id: string | null; status?: string }
}

export async function updateAuctionSettings(auctionId: string, patch: Partial<Auction>): Promise<Auction> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase
    .from('auctions')
    .update(patch)
    .eq('id', auctionId)
    .select('*')
    .single()
  if (error) throw error
  return data as Auction
}

export async function updateFinancialRules(
  auctionId: string,
  rules: {
    auction_name: string
    description: string
    visibility: 'public' | 'private'
    currency: string
    initial_purse: number
    minimum_increment: number
    min_base_price: number
    max_base_price: number | null
    squad_minimum: number
    squad_maximum: number
    overseas_limit: number | null
    home_country: string
    bid_timer_seconds: number
    timer_extension_seconds: number
    timer_extension_threshold_seconds: number
    allow_spectators: boolean
    allow_multiple_owners_per_team: boolean
    retention_enabled: boolean
    max_retained_players: number
  }
): Promise<Auction> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('update_financial_rules', {
    p_auction_id: auctionId,
    p_auction_name: rules.auction_name,
    p_description: rules.description,
    p_visibility: rules.visibility,
    p_currency: rules.currency,
    p_initial_purse: rules.initial_purse,
    p_minimum_increment: rules.minimum_increment,
    p_min_base_price: rules.min_base_price,
    p_max_base_price: rules.max_base_price,
    p_squad_minimum: rules.squad_minimum,
    p_squad_maximum: rules.squad_maximum,
    p_overseas_limit: rules.overseas_limit,
    p_home_country: rules.home_country,
    p_bid_timer_seconds: rules.bid_timer_seconds,
    p_timer_extension_seconds: rules.timer_extension_seconds,
    p_timer_extension_threshold_seconds: rules.timer_extension_threshold_seconds,
    p_allow_spectators: rules.allow_spectators,
    p_allow_multiple_owners_per_team: rules.allow_multiple_owners_per_team,
    p_retention_enabled: rules.retention_enabled,
    p_max_retained_players: rules.max_retained_players,
  })
  if (error) throw error
  return data as Auction
}

export async function createTeam(input: {
  auction_id: string
  team_name: string
  team_code: string
  theme_color: string
  logo_url?: string | null
  initial_purse: number
  squad_limit: number
}): Promise<Team> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase
    .from('teams')
    .insert({
      auction_id: input.auction_id,
      team_name: input.team_name.trim(),
      team_code: input.team_code.trim().toUpperCase(),
      theme_color: input.theme_color,
      logo_url: input.logo_url ?? null,
      initial_purse: input.initial_purse,
      remaining_purse: input.initial_purse,
      squad_limit: input.squad_limit,
    })
    .select('*')
    .single()
  if (error) throw error
  return data as Team
}

export async function createTeamsBatch(
  inputs: Array<{
    auction_id: string
    team_name: string
    team_code: string
    theme_color: string
    logo_url?: string | null
    initial_purse: number
    squad_limit: number
  }>
): Promise<Team[]> {
  if (inputs.length === 0) return []
  const supabase = getSupabaseClient()
  const payload = inputs.map((input) => ({
    auction_id: input.auction_id,
    team_name: input.team_name.trim(),
    team_code: input.team_code.trim().toUpperCase(),
    theme_color: input.theme_color,
    logo_url: input.logo_url ?? null,
    initial_purse: input.initial_purse,
    remaining_purse: input.initial_purse,
    squad_limit: input.squad_limit,
  }))
  const { data, error } = await supabase.from('teams').insert(payload).select('*')
  if (error) throw error
  return (data ?? []) as Team[]
}

export async function updateTeam(teamId: string, patch: Partial<Team>): Promise<Team> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.from('teams').update(patch).eq('id', teamId).select('*').single()
  if (error) throw error
  return data as Team
}

export async function deleteTeam(teamId: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.from('teams').delete().eq('id', teamId)
  if (error) throw error
}

export async function setMemberReady(auctionId: string, isReady: boolean): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('set_member_ready', {
    p_auction_id: auctionId,
    p_is_ready: isReady,
  })
  if (error) throw error
}

export async function assignMemberTeam(auctionId: string, memberId: string, teamId: string | null): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('assign_member_team', {
    p_auction_id: auctionId,
    p_member_id: memberId,
    p_team_id: teamId,
  })
  if (error) throw error
}

export interface ShuffledTeamAllocation {
  order: number
  team_id: string
  team_name: string
  team_code: string
  logo_url: string | null
  theme_color: string
  member_id: string | null
  user_id: string | null
  owner_name: string | null
}

export async function shuffleAssignTeams(auctionId: string): Promise<{
  teams_count: number
  assigned_count: number
  allocations: ShuffledTeamAllocation[]
}> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('shuffle_assign_teams', {
    p_auction_id: auctionId,
  })
  if (error) throw error
  return data as {
    teams_count: number
    assigned_count: number
    allocations: ShuffledTeamAllocation[]
  }
}

export async function confirmLockTeamAllocation(auctionId: string): Promise<Auction> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('confirm_lock_team_allocation', {
    p_auction_id: auctionId,
  })
  if (error) throw error
  return data as Auction
}

export async function removeAuctionMember(auctionId: string, memberId: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('remove_auction_member', {
    p_auction_id: auctionId,
    p_member_id: memberId,
  })
  if (error) throw error
}

export async function openAuctionLobby(auctionId: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('open_auction_lobby', { p_auction_id: auctionId })
  if (error) throw error
}

export async function startAuction(auctionId: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('start_auction', { p_auction_id: auctionId })
  if (error) throw error
}

export async function nominatePlayer(auctionId: string, auctionPlayerId: string): Promise<AuctionState> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('nominate_player', {
    p_auction_id: auctionId,
    p_auction_player_id: auctionPlayerId,
  })
  if (error) throw error
  return data as AuctionState
}

export async function nominateRandomPlayer(auctionId: string): Promise<AuctionState> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('nominate_random_player', {
    p_auction_id: auctionId,
  })
  if (error) throw error
  return data as AuctionState
}

export async function resolveExpiredRound(
  auctionId: string
): Promise<{ resolved: boolean; outcome?: 'sold' | 'unsold'; reason?: string }> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('resolve_expired_round', {
    p_auction_id: auctionId,
  })
  if (error) throw error
  return data as { resolved: boolean; outcome?: 'sold' | 'unsold'; reason?: string }
}

export async function startBidding(auctionId: string): Promise<AuctionState> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('start_bidding', { p_auction_id: auctionId })
  if (error) throw error
  return data as AuctionState
}

export async function placeBid(
  auctionId: string,
  auctionPlayerId: string,
  bidAmount: number
): Promise<{ bid: Bid; state: AuctionState; timer_extended: boolean }> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('place_bid', {
    p_auction_id: auctionId,
    p_auction_player_id: auctionPlayerId,
    p_bid_amount: bidAmount,
  })
  if (error) throw error
  return data as { bid: Bid; state: AuctionState; timer_extended: boolean }
}

export async function pauseAuction(auctionId: string): Promise<AuctionState> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('pause_auction', { p_auction_id: auctionId })
  if (error) throw error
  return data as AuctionState
}

export async function resumeAuction(auctionId: string, resetSeconds?: number): Promise<AuctionState> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('resume_auction', {
    p_auction_id: auctionId,
    p_reset_timer_seconds: resetSeconds ?? null,
  })
  if (error) throw error
  return data as AuctionState
}

export async function confirmSold(auctionId: string): Promise<AuctionState> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('confirm_sold', { p_auction_id: auctionId })
  if (error) throw error
  return data as AuctionState
}

export async function confirmUnsold(auctionId: string): Promise<AuctionState> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('confirm_unsold', { p_auction_id: auctionId })
  if (error) throw error
  return data as AuctionState
}

export async function respondRtmOffer(auctionId: string, accept: boolean): Promise<AuctionState> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('respond_rtm_offer', {
    p_auction_id: auctionId,
    p_accept: accept,
  })
  if (error) throw error
  return data as AuctionState
}

export async function submitRtmCounterBid(
  auctionId: string,
  newBid: number | null
): Promise<AuctionState> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('submit_rtm_counter_bid', {
    p_auction_id: auctionId,
    p_new_bid: newBid,
  })
  if (error) throw error
  return data as AuctionState
}

export async function finalizeRtmMatch(auctionId: string, match: boolean): Promise<AuctionState> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('finalize_rtm_match', {
    p_auction_id: auctionId,
    p_match: match,
  })
  if (error) throw error
  return data as AuctionState
}

export async function retainPlayer(
  auctionId: string,
  auctionPlayerId: string,
  retentionPrice?: number
): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('retain_player', {
    p_auction_id: auctionId,
    p_auction_player_id: auctionPlayerId,
    p_retention_price: retentionPrice ?? null,
  })
  if (error) throw error
}

export async function unretainPlayer(auctionId: string, auctionPlayerId: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('unretain_player', {
    p_auction_id: auctionId,
    p_auction_player_id: auctionPlayerId,
  })
  if (error) throw error
}

export async function confirmTeamRetention(auctionId: string): Promise<{
  team: Team
  auction_started: boolean
  completed_teams: number
  required_teams: number
}> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('confirm_team_retention', {
    p_auction_id: auctionId,
  })
  if (error) throw error
  return data as {
    team: Team
    auction_started: boolean
    completed_teams: number
    required_teams: number
  }
}

export async function reauctionUnsoldPlayer(auctionId: string, auctionPlayerId: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('reauction_unsold_player', {
    p_auction_id: auctionId,
    p_auction_player_id: auctionPlayerId,
  })
  if (error) throw error
}

export async function withdrawPlayer(auctionId: string, auctionPlayerId: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('withdraw_player', {
    p_auction_id: auctionId,
    p_auction_player_id: auctionPlayerId,
  })
  if (error) throw error
}

export async function undoLastAction(auctionId: string): Promise<{ undone_event_type: string; state: AuctionState }> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('undo_last_action', { p_auction_id: auctionId })
  if (error) throw error
  return data as { undone_event_type: string; state: AuctionState }
}

export async function completeAuction(auctionId: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('complete_auction', { p_auction_id: auctionId })
  if (error) throw error
}

export async function cancelAuction(auctionId: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('cancel_auction', { p_auction_id: auctionId })
  if (error) throw error
}

export async function resetAuctionRoom(auctionId: string): Promise<Auction> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('reset_auction_room', { p_auction_id: auctionId })
  if (error) throw error
  return data as Auction
}

export async function deleteAuctionRoom(auctionId: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.rpc('delete_auction_room', { p_auction_id: auctionId })
  if (error) throw error
}

export async function fetchAuditLogs(auctionId: string): Promise<AuditLog[]> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .eq('auction_id', auctionId)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw error
  return (data ?? []) as AuditLog[]
}
