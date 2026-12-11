import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { generatePlayerValidationReport, parseCsvText, validateAndMapCsvRows, inferCsvMapping } from '@/utils/csv'
import type { BulkPlayerRecord } from '@/services/playerService'

describe('IPL 250+ Player Catalogue Dataset', () => {
  const jsonPath = path.resolve(process.cwd(), 'supabase/seed/ipl_players_250.json')
  const csvPath = path.resolve(process.cwd(), 'supabase/seed/ipl_players_250.csv')

  const records = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as BulkPlayerRecord[]

  it('contains at least 250 unique players with zero duplicate IDs or names', () => {
    expect(records.length).toBeGreaterThanOrEqual(250)
    const idSet = new Set(records.map((r) => r.external_player_id))
    const nameSet = new Set(records.map((r) => r.player_name.toLowerCase()))
    expect(idSet.size).toBe(records.length)
    expect(nameSet.size).toBe(records.length)
  })

  it('preserves active vs retired/historical separation and source URLs', () => {
    const active = records.filter((r) => r.active_status === 'active')
    const retired = records.filter((r) => r.active_status !== 'active')
    expect(active.length).toBeGreaterThan(50)
    expect(retired.length).toBeGreaterThan(50)
    expect(retired.every((r) => ['IPL Legend', 'Retired'].includes(r.player_category ?? ''))).toBe(true)
    expect(records.every((r) => Boolean(r.source_url && r.source_url.startsWith('https://')))).toBe(true)
  })

  it('keeps photo URLs strictly HTTPS or null with attribution when present', () => {
    const withPhotos = records.filter((r) => r.photo_url !== null)
    expect(withPhotos.length).toBeGreaterThan(100)
    for (const r of withPhotos) {
      expect(r.photo_url).toMatch(/^https:\/\//)
      expect(r.photo_attribution).toBeTruthy()
      expect(r.photo_source_url).toMatch(/^https:\/\//)
    }
  })

  it('passes CSV parsing and generates accurate duplicate-aware validation report', () => {
    const csvText = fs.readFileSync(csvPath, 'utf8')
    const parsed = parseCsvText(csvText)
    const mapping = inferCsvMapping(parsed.headers)
    const mapped = validateAndMapCsvRows(parsed.rows, mapping)
    expect(mapped.length).toBe(records.length)
    expect(mapped.every((m) => m.valid && !m.isDuplicate)).toBe(true)

    const existing = new Set([records[0].external_player_id.toLowerCase()])
    const report = generatePlayerValidationReport(records, existing)
    expect(report.summary.totalPlayers).toBe(records.length)
    expect(report.summary.duplicateCount).toBe(1)
    expect(report.nonDuplicateRecords.length).toBe(records.length - 1)
  })
})
