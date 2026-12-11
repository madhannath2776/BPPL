import { getSupabaseClient } from '@/lib/supabase'
import type { CsvParsedRow } from '@/types/auction'
import type { Player, PlayerActiveStatus, PlayerRole, PlayerStats } from '@/types/database'

export interface BulkPlayerRecord {
  external_player_id: string
  player_name: string
  photo_url: string | null
  nationality: string
  age: number | null
  date_of_birth?: string | null
  player_role: PlayerRole
  batting_style: string | null
  bowling_style: string | null
  player_category: string | null
  base_price: number
  previous_team: string | null
  ipl_debut_year?: number | null
  active_status?: PlayerActiveStatus
  source_url?: string | null
  photo_source_url?: string | null
  photo_attribution?: string | null
  stats_scope?: string | null
  player_statistics: PlayerStats
}

export async function importPlayerRecordsIntoAuction(params: {
  auctionId: string
  userId: string
  records: BulkPlayerRecord[]
}): Promise<{ importedCount: number }> {
  const supabase = getSupabaseClient()
  if (params.records.length === 0) {
    return { importedCount: 0 }
  }

  // Insert in chunks of 100 to stay well within PostgREST payload limits
  let importedCount = 0
  for (let i = 0; i < params.records.length; i += 100) {
    const chunk = params.records.slice(i, i + 100)
    const playerPayloads = chunk.map((r) => ({
      external_player_id: r.external_player_id,
      player_name: r.player_name,
      photo_url: r.photo_url,
      nationality: r.nationality,
      age: r.age,
      date_of_birth: r.date_of_birth ?? null,
      player_role: r.player_role,
      batting_style: r.batting_style,
      bowling_style: r.bowling_style,
      player_category: r.player_category,
      base_price: r.base_price,
      previous_team: r.previous_team,
      ipl_debut_year: r.ipl_debut_year ?? null,
      active_status: r.active_status ?? 'active',
      source_url: r.source_url ?? null,
      photo_source_url: r.photo_source_url ?? null,
      photo_attribution: r.photo_attribution ?? null,
      stats_scope: r.stats_scope ?? null,
      player_statistics: r.player_statistics ?? {},
      created_by: params.userId,
    }))

    const { data: insertedPlayers, error: insertError } = await supabase
      .from('players')
      .insert(playerPayloads)
      .select('id')

    if (insertError) throw insertError

    const apPayloads = (insertedPlayers ?? []).map((p) => ({
      auction_id: params.auctionId,
      player_id: p.id,
      auction_status: 'available',
    }))

    const { error: linkError } = await supabase.from('auction_players').insert(apPayloads)
    if (linkError) throw linkError
    importedCount += insertedPlayers?.length ?? 0
  }

  return { importedCount }
}

export async function importPlayersIntoAuction(params: {
  auctionId: string
  userId: string
  rows: CsvParsedRow[]
}): Promise<{ importedCount: number }> {
  const validRows = params.rows.filter((r) => r.valid && !r.isDuplicate)
  return importPlayerRecordsIntoAuction({
    auctionId: params.auctionId,
    userId: params.userId,
    records: validRows.map((r) => r.data),
  })
}

export async function createSinglePlayerInAuction(params: {
  auctionId: string
  userId: string
  player: Omit<Player, 'id' | 'created_by' | 'created_at' | 'updated_at'>
}): Promise<Player> {
  const supabase = getSupabaseClient()
  const { data: player, error } = await supabase
    .from('players')
    .insert({
      ...params.player,
      created_by: params.userId,
    })
    .select('*')
    .single()

  if (error) throw error

  const { error: linkError } = await supabase.from('auction_players').insert({
    auction_id: params.auctionId,
    player_id: (player as Player).id,
    auction_status: 'available',
  })
  if (linkError) throw linkError

  return player as Player
}

export async function updatePlayerDetails(playerId: string, patch: Partial<Player>): Promise<Player> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.from('players').update(patch).eq('id', playerId).select('*').single()
  if (error) throw error
  return data as Player
}

export async function bulkAssignPlayerCategory(playerIds: string[], category: string): Promise<void> {
  if (playerIds.length === 0) return
  const supabase = getSupabaseClient()
  const { error } = await supabase.from('players').update({ player_category: category }).in('id', playerIds)
  if (error) throw error
}

export async function removePlayerFromAuction(auctionPlayerId: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.from('auction_players').delete().eq('id', auctionPlayerId)
  if (error) throw error
}
