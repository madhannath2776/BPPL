import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react'
import type { CsvMapping, CsvParsedRow } from '@/types/auction'
import {
  exportPlayersToCsv,
  inferCsvMapping,
  parseCsvText,
  validateAndMapCsvRows,
} from '@/utils/csv'
import { Button } from '@/components/ui/Button'
import { SelectField } from '@/components/ui/Select'
import { Badge } from '@/components/ui/Badge'
import { formatCurrency } from '@/utils/currency'
import type { Player } from '@/types/database'

const MAPPABLE_FIELDS: Array<{ key: keyof CsvMapping; label: string; required?: boolean }> = [
  { key: 'external_player_id', label: 'Player ID', required: true },
  { key: 'player_name', label: 'Player Name', required: true },
  { key: 'nationality', label: 'Nationality', required: true },
  { key: 'player_role', label: 'Playing Role', required: true },
  { key: 'base_price', label: 'Base Price', required: true },
  { key: 'age', label: 'Age' },
  { key: 'batting_style', label: 'Batting Style' },
  { key: 'bowling_style', label: 'Bowling Style' },
  { key: 'player_category', label: 'Category / Set' },
  { key: 'previous_team', label: 'Previous Team' },
  { key: 'photo_url', label: 'Photo URL' },
  { key: 'matches', label: 'Matches' },
  { key: 'runs', label: 'Runs' },
  { key: 'wickets', label: 'Wickets' },
  { key: 'strike_rate', label: 'Strike Rate' },
  { key: 'economy', label: 'Economy' },
]

export function CsvImportPanel({
  existingExternalIds,
  minBasePrice = 0,
  currency = 'INR',
  onImport,
  existingPlayers = [],
}: {
  existingExternalIds: Set<string>
  minBasePrice?: number
  currency?: string
  onImport: (rows: CsvParsedRow[], rawFile: File) => Promise<void>
  existingPlayers?: Player[]
}) {
  const [file, setFile] = useState<File | null>(null)
  const [headers, setHeaders] = useState<string[]>([])
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([])
  const [mapping, setMapping] = useState<CsvMapping | null>(null)
  const [importing, setImporting] = useState(false)
  const [importSummary, setImportSummary] = useState<string | null>(null)

  const handleFileChange = async (selected: File | null) => {
    if (!selected) return
    const text = await selected.text()
    const parsed = parseCsvText(text)
    setFile(selected)
    setHeaders(parsed.headers)
    setRawRows(parsed.rows)
    setMapping(inferCsvMapping(parsed.headers))
    setImportSummary(null)
  }

  const mappedRows = useMemo(() => {
    if (!mapping || rawRows.length === 0) return []
    return validateAndMapCsvRows(rawRows, mapping, existingExternalIds, minBasePrice)
  }, [rawRows, mapping, existingExternalIds, minBasePrice])

  const validNewRows = mappedRows.filter((r) => r.valid && !r.isDuplicate)
  const invalidRows = mappedRows.filter((r) => !r.valid)
  const duplicateRows = mappedRows.filter((r) => r.isDuplicate)

  const handleImportClick = async () => {
    if (!file || validNewRows.length === 0) return
    setImporting(true)
    try {
      await onImport(mappedRows, file)
      setImportSummary(
        `Imported ${validNewRows.length} player(s). Skipped ${duplicateRows.length} duplicate(s) and ${invalidRows.length} invalid row(s).`
      )
    } finally {
      setImporting(false)
    }
  }

  const downloadSampleCsv = () => {
    const sample = [
      'external_player_id,player_name,nationality,age,player_role,batting_style,bowling_style,player_category,base_price,previous_team,photo_url,matches,runs,wickets,strike_rate,economy',
      'BTPL001,Aarav Sharma,India,27,batter,Right-hand bat,Right-arm offbreak,Marquee,2000000,Mumbai Mavericks,,82,2845,4,141.6,',
      'BTPL002,Liam Vance,Australia,29,all-rounder,Left-hand bat,Right-arm fast,Marquee,2000000,Sydney Strikers,,95,1980,88,148.2,7.9',
      'BTPL003,Rohan Verma,India,25,bowler,Right-hand bat,Right-arm fast-medium,Set 1,1500000,Delhi Royals,,64,140,86,105.4,7.4',
    ].join('\n')
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'btpl_sample_players.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportExisting = () => {
    if (existingPlayers.length === 0) return
    const csv = exportPlayersToCsv(existingPlayers)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'btpl_player_catalogue.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const headerOptions = [
    { value: '', label: '— Not Mapped —' },
    ...headers.map((h) => ({ value: h, label: h })),
  ]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-gold-400/40 bg-stadium-deep/70 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gold-500/15 text-gold-400">
            <FileSpreadsheet className="h-6 w-6" />
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Upload Player Catalogue CSV</p>
            <p className="text-xs text-slate-400">
              Original CSV is preserved as a backup. Supports dynamic column mapping & duplicate detection.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={downloadSampleCsv}>
            <Download className="h-4 w-4" />
            Sample CSV
          </Button>
          {existingPlayers.length > 0 && (
            <Button type="button" variant="secondary" size="sm" onClick={handleExportExisting}>
              <Download className="h-4 w-4" />
              Export Catalogue
            </Button>
          )}
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-gold-500 to-gold-400 px-4 py-2 text-xs font-semibold text-stadium-navy shadow-gold-glow hover:from-gold-400 hover:to-gold-300">
            <Upload className="h-4 w-4" />
            <span>{file ? 'Change CSV' : 'Select CSV File'}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
      </div>

      {mapping && headers.length > 0 && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-stadium-border bg-stadium-deep/60 p-4">
            <h4 className="font-display text-sm font-bold uppercase tracking-wider text-gold-300">
              Column Mapping
            </h4>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {MAPPABLE_FIELDS.map((f) => (
                <SelectField
                  key={f.key}
                  label={`${f.label}${f.required ? ' *' : ''}`}
                  value={mapping[f.key]}
                  options={headerOptions}
                  onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })}
                />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="slate">Total Rows: {mappedRows.length}</Badge>
            <Badge variant="pitch">Ready to Import: {validNewRows.length}</Badge>
            <Badge variant="gold">Duplicates Skipped: {duplicateRows.length}</Badge>
            <Badge variant="crimson">Invalid Rows: {invalidRows.length}</Badge>
          </div>

          {importSummary && (
            <div className="flex items-center gap-2 rounded-xl border border-pitch-500/40 bg-pitch-500/10 px-4 py-3 text-sm text-pitch-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{importSummary}</span>
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-stadium-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-stadium-charcoal text-slate-300">
                <tr>
                  <th className="px-3 py-2.5">#</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">ID</th>
                  <th className="px-3 py-2.5">Name</th>
                  <th className="px-3 py-2.5">Nationality</th>
                  <th className="px-3 py-2.5">Role</th>
                  <th className="px-3 py-2.5">Base Price</th>
                  <th className="px-3 py-2.5">Issues</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stadium-border/60">
                {mappedRows.slice(0, 50).map((r) => (
                  <tr key={r.rowIndex} className="bg-stadium-deep/50">
                    <td className="px-3 py-2 text-slate-400">{r.rowIndex}</td>
                    <td className="px-3 py-2">
                      {!r.valid ? (
                        <Badge variant="crimson">Invalid</Badge>
                      ) : r.isDuplicate ? (
                        <Badge variant="gold">Duplicate</Badge>
                      ) : (
                        <Badge variant="pitch">Valid</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-200">{r.data.external_player_id || '—'}</td>
                    <td className="px-3 py-2 font-medium text-white">{r.data.player_name || '—'}</td>
                    <td className="px-3 py-2 text-slate-300">{r.data.nationality || '—'}</td>
                    <td className="px-3 py-2 capitalize text-slate-300">{r.data.player_role}</td>
                    <td className="px-3 py-2 text-gold-300">{formatCurrency(r.data.base_price, currency)}</td>
                    <td className="px-3 py-2 text-crimson-400">
                      {r.errors.length > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {r.errors.join('; ')}
                        </span>
                      ) : r.isDuplicate ? (
                        'Already exists in catalogue'
                      ) : (
                        <span className="text-slate-500">None</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              variant="pitch"
              loading={importing}
              disabled={validNewRows.length === 0}
              onClick={() => void handleImportClick()}
            >
              Import {validNewRows.length} Valid Player(s)
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
