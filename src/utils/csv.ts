import Papa from 'papaparse'
import type { CsvMapping, CsvParsedRow } from '@/types/auction'
import type { Player, PlayerRole } from '@/types/database'

export const DEFAULT_CSV_MAPPING: CsvMapping = {
  external_player_id: 'external_player_id',
  player_name: 'player_name',
  nationality: 'nationality',
  age: 'age',
  player_role: 'player_role',
  batting_style: 'batting_style',
  bowling_style: 'bowling_style',
  player_category: 'player_category',
  base_price: 'base_price',
  previous_team: 'previous_team',
  photo_url: 'photo_url',
  matches: 'matches',
  runs: 'runs',
  wickets: 'wickets',
  strike_rate: 'strike_rate',
  economy: 'economy',
}

const HEADER_ALIASES: Record<keyof CsvMapping, string[]> = {
  external_player_id: ['external_player_id', 'player_id', 'id', 'code', 'sku'],
  player_name: ['player_name', 'name', 'full_name', 'player'],
  nationality: ['nationality', 'country', 'nation'],
  age: ['age'],
  player_role: ['player_role', 'role', 'playing_role', 'type'],
  batting_style: ['batting_style', 'batting', 'bat_style'],
  bowling_style: ['bowling_style', 'bowling', 'bowl_style'],
  player_category: ['player_category', 'category', 'tier', 'marquee', 'set'],
  base_price: ['base_price', 'base', 'reserve_price', 'price'],
  previous_team: ['previous_team', 'prev_team', 'last_team', 'franchise'],
  photo_url: ['photo_url', 'image_url', 'photo', 'avatar', 'picture'],
  matches: ['matches', 'mat', 'm'],
  runs: ['runs', 'r'],
  wickets: ['wickets', 'wkts', 'w'],
  strike_rate: ['strike_rate', 'sr'],
  economy: ['economy', 'econ', 'eco'],
}

export function inferCsvMapping(headers: string[]): CsvMapping {
  const normalized = headers.map((h) => ({ raw: h, norm: h.trim().toLowerCase().replace(/\s+/g, '_') }))
  const mapping = { ...DEFAULT_CSV_MAPPING }

  for (const field of Object.keys(HEADER_ALIASES) as Array<keyof CsvMapping>) {
    const aliases = HEADER_ALIASES[field]
    const match = normalized.find((h) => aliases.includes(h.norm))
    mapping[field] = match ? match.raw : ''
  }
  return mapping
}

export function normalizePlayerRole(rawRole: string): PlayerRole | null {
  const val = rawRole.trim().toLowerCase().replace(/[\s_]+/g, '-')
  if (val === 'batter' || val === 'batsman' || val === 'bat') return 'batter'
  if (val === 'bowler' || val === 'bowl') return 'bowler'
  if (val === 'all-rounder' || val === 'allrounder' || val === 'ar') return 'all-rounder'
  if (val === 'wicketkeeper' || val === 'wicket-keeper' || val === 'wk' || val === 'keeper') return 'wicketkeeper'
  return null
}

export function parseCsvText(csvText: string): { headers: string[]; rows: Record<string, string>[] } {
  const result = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  })
  const headers = result.meta.fields ?? []
  return { headers, rows: result.data }
}

export function validateAndMapCsvRows(
  rows: Record<string, string>[],
  mapping: CsvMapping,
  existingExternalIds: Set<string> = new Set(),
  minBasePrice = 0
): CsvParsedRow[] {
  const seenInFile = new Set<string>()

  return rows.map((row, idx) => {
    const errors: string[] = []
    const getVal = (key: keyof CsvMapping) => {
      const header = mapping[key]
      if (!header) return ''
      return (row[header] ?? '').toString().trim()
    }

    const externalId = getVal('external_player_id')
    const playerName = getVal('player_name')
    const nationality = getVal('nationality')
    const rawRole = getVal('player_role')
    const rawBasePrice = getVal('base_price')
    const rawAge = getVal('age')
    const photoUrl = getVal('photo_url') || null

    if (!externalId) errors.push('Missing player ID')
    if (!playerName) errors.push('Missing player name')
    if (!nationality) errors.push('Missing nationality')

    const role = normalizePlayerRole(rawRole)
    if (!role) errors.push(`Invalid role "${rawRole}" (expected batter, bowler, all-rounder, wicketkeeper)`)

    const basePrice = Number(rawBasePrice.replace(/,/g, ''))
    if (!rawBasePrice || !Number.isFinite(basePrice) || basePrice <= 0) {
      errors.push('Base price must be a positive number')
    } else if (basePrice < minBasePrice) {
      errors.push(`Base price (${basePrice}) is below minimum (${minBasePrice})`)
    }

    let age: number | null = null
    if (rawAge) {
      const parsedAge = Number(rawAge)
      if (!Number.isInteger(parsedAge) || parsedAge < 14 || parsedAge > 60) {
        errors.push(`Invalid age "${rawAge}"`)
      } else {
        age = parsedAge
      }
    }

    if (photoUrl && !/^https?:\/\//i.test(photoUrl)) {
      errors.push('Photo URL must start with http:// or https://')
    }

    const isDuplicateInFile = Boolean(externalId && seenInFile.has(externalId.toLowerCase()))
    const isDuplicateInCatalog = Boolean(externalId && existingExternalIds.has(externalId.toLowerCase()))
    if (externalId) seenInFile.add(externalId.toLowerCase())

    if (isDuplicateInFile) {
      errors.push(`Duplicate player ID "${externalId}" inside CSV`)
    }

    const stats: Record<string, number> = {}
    for (const statKey of ['matches', 'runs', 'wickets', 'strike_rate', 'economy'] as const) {
      const rawStat = getVal(statKey)
      if (rawStat !== '') {
        const num = Number(rawStat)
        if (Number.isFinite(num)) {
          stats[statKey] = num
        }
      }
    }

    return {
      rowIndex: idx + 1,
      valid: errors.length === 0,
      errors,
      isDuplicate: isDuplicateInFile || isDuplicateInCatalog,
      data: {
        external_player_id: externalId,
        player_name: playerName,
        nationality,
        age,
        player_role: role ?? 'batter',
        batting_style: getVal('batting_style') || null,
        bowling_style: getVal('bowling_style') || null,
        player_category: getVal('player_category') || null,
        base_price: Number.isFinite(basePrice) ? basePrice : 0,
        previous_team: getVal('previous_team') || null,
        photo_url: photoUrl,
        player_statistics: stats,
      },
    }
  })
}

export function exportPlayersToCsv(players: Player[]): string {
  const records = players.map((p) => ({
    external_player_id: p.external_player_id,
    player_name: p.player_name,
    nationality: p.nationality,
    age: p.age ?? '',
    player_role: p.player_role,
    batting_style: p.batting_style ?? '',
    bowling_style: p.bowling_style ?? '',
    player_category: p.player_category ?? '',
    base_price: p.base_price,
    previous_team: p.previous_team ?? '',
    photo_url: p.photo_url ?? '',
    matches: p.player_statistics?.matches ?? '',
    runs: p.player_statistics?.runs ?? '',
    wickets: p.player_statistics?.wickets ?? '',
    strike_rate: p.player_statistics?.strike_rate ?? '',
    economy: p.player_statistics?.economy ?? '',
  }))
  return Papa.unparse(records)
}
