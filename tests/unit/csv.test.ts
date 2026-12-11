import { describe, expect, it } from 'vitest'
import {
  exportPlayersToCsv,
  inferCsvMapping,
  normalizePlayerRole,
  parseCsvText,
  validateAndMapCsvRows,
} from '@/utils/csv'
import type { Player } from '@/types/database'

describe('CSV Import & Validation', () => {
  it('infers column mapping from standard and aliased headers', () => {
    const mapping = inferCsvMapping(['Player ID', 'Full Name', 'Country', 'Role', 'Base Price', 'Matches'])
    expect(mapping.external_player_id).toBe('Player ID')
    expect(mapping.player_name).toBe('Full Name')
    expect(mapping.nationality).toBe('Country')
    expect(mapping.player_role).toBe('Role')
    expect(mapping.base_price).toBe('Base Price')
    expect(mapping.matches).toBe('Matches')
  })

  it('normalizes cricket role variants', () => {
    expect(normalizePlayerRole('Batsman')).toBe('batter')
    expect(normalizePlayerRole('bowl')).toBe('bowler')
    expect(normalizePlayerRole('All Rounder')).toBe('all-rounder')
    expect(normalizePlayerRole('WK')).toBe('wicketkeeper')
    expect(normalizePlayerRole('Coach')).toBeNull()
  })

  it('flags duplicate IDs, missing required fields, and invalid base prices', () => {
    const csv = [
      'external_player_id,player_name,nationality,age,player_role,base_price,runs',
      'P001,Virat Test,India,28,batter,2000000,5000',
      'P001,Duplicate Player,India,25,bowler,1500000,100',
      'P002,,Australia,24,invalid-role,-500,',
      'P003,Existing Player,England,29,all-rounder,1000000,1200',
    ].join('\n')

    const parsed = parseCsvText(csv)
    const mapping = inferCsvMapping(parsed.headers)
    const rows = validateAndMapCsvRows(parsed.rows, mapping, new Set(['p003']), 500000)

    expect(rows).toHaveLength(4)
    expect(rows[0].valid).toBe(true)
    expect(rows[0].isDuplicate).toBe(false)
    expect(rows[0].data.player_statistics.runs).toBe(5000)

    expect(rows[1].valid).toBe(false)
    expect(rows[1].isDuplicate).toBe(true)

    expect(rows[2].valid).toBe(false)
    expect(rows[2].errors.length).toBeGreaterThanOrEqual(3)

    expect(rows[3].valid).toBe(true)
    expect(rows[3].isDuplicate).toBe(true)
  })

  it('exports players cleanly back to CSV', () => {
    const sample: Player[] = [
      {
        id: '1',
        external_player_id: 'BTPL10',
        player_name: 'Test Striker',
        photo_url: null,
        nationality: 'India',
        age: 26,
        player_role: 'batter',
        batting_style: 'Right-hand bat',
        bowling_style: null,
        player_category: 'Marquee',
        base_price: 2000000,
        previous_team: 'Mumbai',
        player_statistics: { matches: 50, runs: 1800 },
        created_by: null,
        created_at: '',
        updated_at: '',
      },
    ]
    const csv = exportPlayersToCsv(sample)
    expect(csv).toContain('BTPL10')
    expect(csv).toContain('Test Striker')
    expect(csv).toContain('1800')
  })
})
