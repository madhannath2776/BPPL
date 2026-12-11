import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { generatePlayerValidationReport, parseCsvText, validateAndMapCsvRows, inferCsvMapping } from '@/utils/csv'
import { DEFAULT_IPL_TEAMS } from '@/constants/defaultTeams'
import type { BulkPlayerRecord } from '@/services/playerService'

describe('Verified IPL Player Catalogue & 15 Default Team Logos', () => {
  const verifiedJsonPath = path.resolve(process.cwd(), 'public/data/ipl_players_250.json')
  const verifiedCsvPath = path.resolve(process.cwd(), 'supabase/seed/ipl_players_verified.csv')
  const archiveJsonPath = path.resolve(process.cwd(), 'supabase/seed/ipl_players_250.json')

  const verifiedRecords = JSON.parse(fs.readFileSync(verifiedJsonPath, 'utf8')) as BulkPlayerRecord[]
  const archiveRecords = JSON.parse(fs.readFileSync(archiveJsonPath, 'utf8')) as BulkPlayerRecord[]

  it('keeps only unique players with verified HTTPS photo_url in the active import list', () => {
    expect(verifiedRecords.length).toBeGreaterThanOrEqual(100)
    const idSet = new Set(verifiedRecords.map((r) => r.external_player_id))
    const nameSet = new Set(verifiedRecords.map((r) => r.player_name.toLowerCase()))
    expect(idSet.size).toBe(verifiedRecords.length)
    expect(nameSet.size).toBe(verifiedRecords.length)

    for (const r of verifiedRecords) {
      expect(r.photo_url).toMatch(/^https:\/\//)
      expect(r.photo_attribution).toBeTruthy()
      expect(r.photo_source_url).toMatch(/^https:\/\//)
    }
  })

  it('maintains the 300-player full archive CSV/JSON as well', () => {
    expect(archiveRecords.length).toBeGreaterThanOrEqual(250)
  })

  it('passes CSV parsing and duplicate-aware validation report', () => {
    const csvText = fs.readFileSync(verifiedCsvPath, 'utf8')
    const parsed = parseCsvText(csvText)
    const mapping = inferCsvMapping(parsed.headers)
    const mapped = validateAndMapCsvRows(parsed.rows, mapping)
    expect(mapped.length).toBe(verifiedRecords.length)
    expect(mapped.every((m) => m.valid && !m.isDuplicate)).toBe(true)

    const existing = new Set([verifiedRecords[0].external_player_id.toLowerCase()])
    const report = generatePlayerValidationReport(verifiedRecords, existing)
    expect(report.summary.totalPlayers).toBe(verifiedRecords.length)
    expect(report.summary.duplicateCount).toBe(1)
    expect(report.summary.photoCoveragePercent).toBe(100)
    expect(report.nonDuplicateRecords.length).toBe(verifiedRecords.length - 1)
  })

  it('provides all 15 default IPL teams with existing local transparent logo files', () => {
    expect(DEFAULT_IPL_TEAMS).toHaveLength(15)
    for (const team of DEFAULT_IPL_TEAMS) {
      const filePath = path.resolve(process.cwd(), 'public', team.logo_url.replace(/^\//, ''))
      expect(fs.existsSync(filePath)).toBe(true)
    }
  })
})
