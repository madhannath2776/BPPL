import { getSupabaseClient } from '@/lib/supabase'
import type { CsvParsedRow } from '@/types/auction'
import type { Player } from '@/types/database'

export async function importPlayersIntoAuction(params: {
  auctionId: string
  userId: string
  rows: CsvParsedRow[]
}): Promise<{ importedCount: number }> {
  const supabase = getSupabaseClient()
  const validRows = params.rows.filter((r) => r.valid && !r.isDuplicate)
  if (validRows.length === 0) {
    return { importedCount: 0 }
  }

  const playerPayloads = validRows.map((r) => ({
    external_player_id: r.data.external_player_id,
    player_name: r.data.player_name,
    photo_url: r.data.photo_url,
    nationality: r.data.nationality,
    age: r.data.age,
    player_role: r.data.player_role,
    batting_style: r.data.batting_style,
    bowling_style: r.data.bowling_style,
    player_category: r.data.player_category,
    base_price: r.data.base_price,
    previous_team: r.data.previous_team,
    player_statistics: r.data.player_statistics,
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

  return { importedCount: insertedPlayers?.length ?? 0 }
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
