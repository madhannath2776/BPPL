import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { generatePlayerValidationReport, parseCsvText, validateAndMapCsvRows, inferCsvMapping } from '@/utils/csv'
import { DEFAULT_IPL_TEAMS } from '@/constants/defaultTeams'
import type { BulkPlayerRecord } from '@/services/playerService'

describe('Full 300-Player IPL Catalogue & 15 Default Team Logos', () => {
  const activeJsonPath = path.resolve(process.cwd(), 'public/data/ipl_players_250.json')
  const activeCsvPath = path.resolve(process.cwd(), 'supabase/seed/ipl_players_250.csv')
  const archiveJsonPath = path.resolve(process.cwd(), 'supabase/seed/ipl_players_250.json')

  const activeRecords = JSON.parse(fs.readFileSync(activeJsonPath, 'utf8')) as BulkPlayerRecord[]
  const archiveRecords = JSON.parse(fs.readFileSync(archiveJsonPath, 'utf8')) as BulkPlayerRecord[]

  it('includes all 250+ (300) unique players including no-image players in the active import list', () => {
    expect(activeRecords.length).toBeGreaterThanOrEqual(250)
    expect(activeRecords.length).toBe(archiveRecords.length)

    const idSet = new Set(activeRecords.map((r) => r.external_player_id))
    const nameSet = new Set(activeRecords.map((r) => r.player_name.toLowerCase()))
    expect(idSet.size).toBe(activeRecords.length)
    expect(nameSet.size).toBe(activeRecords.length)

    const withPhotos = activeRecords.filter((r) => Boolean(r.photo_url))
    const withoutPhotos = activeRecords.filter((r) => !r.photo_url)
    expect(withPhotos.length).toBeGreaterThan(0)
    expect(withoutPhotos.length).toBeGreaterThan(0)

    for (const r of withPhotos) {
      expect(r.photo_url).toMatch(/^https:\/\//)
      expect(r.photo_attribution).toBeTruthy()
      expect(r.photo_source_url).toMatch(/^https:\/\//)
    }
  })

  it('passes CSV parsing and duplicate-aware validation report for full 300-player CSV', () => {
    const csvText = fs.readFileSync(activeCsvPath, 'utf8')
    const parsed = parseCsvText(csvText)
    const mapping = inferCsvMapping(parsed.headers)
    const mapped = validateAndMapCsvRows(parsed.rows, mapping)
    expect(mapped.length).toBe(activeRecords.length)
    expect(mapped.every((m) => m.valid && !m.isDuplicate)).toBe(true)

    const existingIds = new Set([activeRecords[0].external_player_id.toLowerCase()])
    const existingNames = new Set([activeRecords[1].player_name.toLowerCase()])
    const report = generatePlayerValidationReport(activeRecords, existingIds, existingNames)
    expect(report.summary.totalPlayers).toBe(activeRecords.length)
    expect(report.summary.duplicateCount).toBe(2)
    expect(report.summary.avatarFallbackCount).toBeGreaterThan(0)
    expect(report.nonDuplicateRecords.length).toBe(activeRecords.length - 2)
  })

  it('provides all 15 default IPL teams with existing local transparent logo files', () => {
    expect(DEFAULT_IPL_TEAMS).toHaveLength(15)
    for (const team of DEFAULT_IPL_TEAMS) {
      const filePath = path.resolve(process.cwd(), 'public', team.logo_url.replace(/^\//, ''))
      expect(fs.existsSync(filePath)).toBe(true)
    }
  })
})
