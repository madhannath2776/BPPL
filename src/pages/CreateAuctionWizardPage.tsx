import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Plus,
  Rocket,
  Save,
  Trash2,
  Upload,
} from 'lucide-react'
import { AppLayout } from '@/layouts/AppLayout'
import { useAuth } from '@/contexts/AuthContext'
import { useLoading } from '@/contexts/LoadingContext'
import { useToast } from '@/contexts/ToastContext'
import { createAuctionRoom, createTeamsBatch } from '@/services/auctionService'
import {
  importPlayerRecordsIntoAuction,
  importPlayersIntoAuction,
  type BulkPlayerRecord,
} from '@/services/playerService'
import { backupOriginalCsv, uploadMediaFile } from '@/services/storageService'
import type { CsvParsedRow } from '@/types/auction'
import type { Auction } from '@/types/database'
import { CsvImportPanel } from '@/components/auction/CsvImportPanel'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input, Textarea } from '@/components/ui/Input'
import { SelectField } from '@/components/ui/Select'
import { Badge } from '@/components/ui/Badge'
import { formatCurrency } from '@/utils/currency'
import { ALLOWED_BID_INCREMENTS, type AllowedBidIncrement } from '@/utils/auctionRules'
import { DEFAULT_IPL_TEAMS } from '@/constants/defaultTeams'

interface DraftTeam {
  localId: string
  team_name: string
  team_code: string
  theme_color: string
  initial_purse: number
  squad_limit: number
  purseOverridden?: boolean
  limitOverridden?: boolean
  logoFile: File | null
  logoPreview: string | null
  logoUrl?: string | null
}

const STEPS = [
  'Basic Details',
  'Financial & Rules',
  'Team Configuration',
  'Player Catalogue',
  'Final Review',
]

export function CreateAuctionWizardPage() {
  const { user, profile } = useAuth()
  const { notify } = useToast()
  const { runWithLoading } = useLoading()
  const navigate = useNavigate()

  const [step, setStep] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [createdAuction, setCreatedAuction] = useState<Auction | null>(null)

  // Step 1
  const [auctionName, setAuctionName] = useState('BTPL Mega Auction')
  const [tournamentName, setTournamentName] = useState('BTPL Premier League')
  const [season, setSeason] = useState('2026')
  const [description, setDescription] = useState('Official synchronized multiplayer cricket player auction.')
  const [auctionDate, setAuctionDate] = useState('')
  const [hostName, setHostName] = useState(profile?.display_name ?? '')
  const [maxTeams, setMaxTeams] = useState(15)
  const [visibility, setVisibility] = useState<'public' | 'private'>('private')

  // Step 2
  const [currency, setCurrency] = useState('INR')
  const [initialPurse, setInitialPurse] = useState(100000000) // 10 Cr
  const [minimumIncrement, setMinimumIncrement] = useState<AllowedBidIncrement>(1_000_000) // ₹10 L
  const [minBasePrice, setMinBasePrice] = useState(200000)
  const [maxBasePrice, setMaxBasePrice] = useState<string>('20000000')
  const [squadMinimum, setSquadMinimum] = useState(11)
  const [squadMaximum, setSquadMaximum] = useState(25)
  const [overseasLimit, setOverseasLimit] = useState<string>('8')
  const [homeCountry, setHomeCountry] = useState('India')
  const [retentionEnabled, setRetentionEnabled] = useState(true)
  const [maxRetainedPlayers, setMaxRetainedPlayers] = useState(4)
  const [bidTimerSeconds, setBidTimerSeconds] = useState(30)
  const [timerExtensionSeconds, setTimerExtensionSeconds] = useState(10)
  const [timerExtensionThresholdSeconds, setTimerExtensionThresholdSeconds] = useState(5)
  const [allowSpectators, setAllowSpectators] = useState(true)
  const [allowMultipleOwners, setAllowMultipleOwners] = useState(false)

  // Step 3 — 15 Default IPL Franchises with logos
  const [draftTeams, setDraftTeams] = useState<DraftTeam[]>(() =>
    DEFAULT_IPL_TEAMS.map((t, i) => ({
      localId: `ipl-${i + 1}`,
      team_name: t.team_name,
      team_code: t.team_code,
      theme_color: t.theme_color,
      initial_purse: 100000000,
      squad_limit: 25,
      logoFile: null,
      logoPreview: t.logo_url,
      logoUrl: t.logo_url,
    }))
  )
  const [newTeamName, setNewTeamName] = useState('')
  const [newTeamCode, setNewTeamCode] = useState('')
  const [newTeamColor, setNewTeamColor] = useState('#10B981')
  const [newTeamPurse, setNewTeamPurse] = useState(initialPurse)
  const [newTeamLimit, setNewTeamLimit] = useState(squadMaximum)
  const [newTeamLogoFile, setNewTeamLogoFile] = useState<File | null>(null)

  // Step 4
  const [queuedCsvRows, setQueuedCsvRows] = useState<CsvParsedRow[]>([])
  const [queuedCsvFile, setQueuedCsvFile] = useState<File | null>(null)
  const [queuedVerifiedPlayers, setQueuedVerifiedPlayers] = useState<BulkPlayerRecord[]>([])
  const [loadingVerifiedPreset, setLoadingVerifiedPreset] = useState(false)

  const existingIds = useMemo(() => new Set<string>(), [])

  useEffect(() => {
    let active = true
    const preloadAllPlayers = async () => {
      try {
        const res = await fetch('/data/ipl_players_250.json')
        if (!res.ok) return
        const records = (await res.json()) as BulkPlayerRecord[]
        if (active && records.length > 0) {
          setQueuedVerifiedPlayers(records)
        }
      } catch {
        // Admin can still load manually or upload CSV on Step 4
      }
    }
    void preloadAllPlayers()
    return () => {
      active = false
    }
  }, [])

  const handleInitialPurseChange = (nextPurse: number) => {
    setInitialPurse(nextPurse)
    setNewTeamPurse(nextPurse)
    setDraftTeams((prev) =>
      prev.map((t) => (t.purseOverridden ? t : { ...t, initial_purse: nextPurse }))
    )
  }

  const handleSquadMaxChange = (nextMax: number) => {
    setSquadMaximum(nextMax)
    setNewTeamLimit(nextMax)
    setDraftTeams((prev) =>
      prev.map((t) => (t.limitOverridden ? t : { ...t, squad_limit: nextMax }))
    )
  }

  const applyGlobalRulesToAllTeams = () => {
    setNewTeamPurse(initialPurse)
    setNewTeamLimit(squadMaximum)
    setDraftTeams((prev) =>
      prev.map((t) => ({
        ...t,
        initial_purse: initialPurse,
        squad_limit: squadMaximum,
        purseOverridden: false,
        limitOverridden: false,
      }))
    )
    notify({
      title: `Updated all teams to ${formatCurrency(initialPurse, currency)}`,
      variant: 'success',
    })
  }

  const handleAddDraftTeam = () => {
    if (!newTeamName.trim() || !newTeamCode.trim()) return
    if (draftTeams.length >= maxTeams) {
      notify({ title: `Maximum ${maxTeams} teams allowed`, variant: 'error' })
      return
    }
    const preview = newTeamLogoFile ? URL.createObjectURL(newTeamLogoFile) : null
    const resolvedPurse = newTeamPurse || initialPurse
    const resolvedLimit = newTeamLimit || squadMaximum
    setDraftTeams((prev) => [
      ...prev,
      {
        localId: `${Date.now()}`,
        team_name: newTeamName.trim(),
        team_code: newTeamCode.trim().toUpperCase().slice(0, 6),
        theme_color: newTeamColor,
        initial_purse: resolvedPurse,
        squad_limit: resolvedLimit,
        purseOverridden: resolvedPurse !== initialPurse,
        limitOverridden: resolvedLimit !== squadMaximum,
        logoFile: newTeamLogoFile,
        logoPreview: preview,
      },
    ])
    setNewTeamName('')
    setNewTeamCode('')
    setNewTeamLogoFile(null)
  }

  const handleQueueCsv = async (rows: CsvParsedRow[], rawFile: File) => {
    setQueuedCsvRows(rows)
    setQueuedCsvFile(rawFile)
    notify({
      title: 'CSV queued for room creation',
      description: `${rows.filter((r) => r.valid && !r.isDuplicate).length} valid players ready.`,
      variant: 'success',
    })
  }

  const handleLoadVerifiedPlayersPreset = async () => {
    setLoadingVerifiedPreset(true)
    try {
      const res = await fetch('/data/ipl_players_250.json')
      if (!res.ok) throw new Error('Unable to load full IPL player list')
      const records = (await res.json()) as BulkPlayerRecord[]
      setQueuedVerifiedPlayers(records)
      notify({
        title: `Loaded ${records.length} IPL Players`,
        description: `${records.filter((r) => Boolean(r.photo_url)).length} with photos + ${records.filter((r) => !r.photo_url).length} with animated avatars ready to import.`,
        variant: 'success',
      })
    } catch (err) {
      notify({
        title: 'Failed to load IPL player list',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setLoadingVerifiedPreset(false)
    }
  }

  const handleCreate = async (openLobby: boolean) => {
    if (!user) return
    if (!auctionName.trim() || !season.trim()) {
      notify({ title: 'Auction name and season are required', variant: 'error' })
      return
    }
    setSubmitting(true)
    try {
      await runWithLoading('Creating BPPL auction room...', async () => {
        const auction = await createAuctionRoom({
        auction_name: auctionName.trim(),
        tournament_name: tournamentName.trim(),
        season: season.trim(),
        description: description.trim(),
        auction_date: auctionDate ? new Date(auctionDate).toISOString() : null,
        host_name: hostName.trim() || profile?.display_name || 'Admin',
        visibility,
        currency,
        max_teams: maxTeams,
        initial_purse: initialPurse,
        minimum_increment: minimumIncrement,
        min_base_price: minBasePrice,
        max_base_price: maxBasePrice ? Number(maxBasePrice) : null,
        bid_timer_seconds: bidTimerSeconds,
        timer_extension_seconds: timerExtensionSeconds,
        timer_extension_threshold_seconds: timerExtensionThresholdSeconds,
        squad_minimum: squadMinimum,
        squad_maximum: squadMaximum,
        overseas_limit: overseasLimit !== '' ? Number(overseasLimit) : null,
        home_country: homeCountry.trim() || 'India',
        retention_enabled: retentionEnabled,
        max_retained_players: retentionEnabled ? maxRetainedPlayers : 0,
        rtm_enabled: false,
        allow_spectators: allowSpectators,
        allow_multiple_owners_per_team: allowMultipleOwners,
        open_lobby: openLobby,
      })

      const teamInputs: Array<{
        auction_id: string
        team_name: string
        team_code: string
        theme_color: string
        logo_url: string | null
        initial_purse: number
        squad_limit: number
      }> = []

      for (const dt of draftTeams) {
        let logoUrl: string | null = dt.logoUrl ?? null
        if (dt.logoFile) {
          logoUrl = await uploadMediaFile({
            bucket: 'team-logos',
            userId: user.id,
            file: dt.logoFile,
            slug: dt.team_code,
          })
        }
        teamInputs.push({
          auction_id: auction.id,
          team_name: dt.team_name,
          team_code: dt.team_code,
          theme_color: dt.theme_color,
          logo_url: logoUrl,
          initial_purse: dt.initial_purse,
          squad_limit: dt.squad_limit,
        })
      }

      if (teamInputs.length > 0) {
        await createTeamsBatch(teamInputs)
      }

      if (queuedVerifiedPlayers.length > 0) {
        await importPlayerRecordsIntoAuction({
          auctionId: auction.id,
          userId: user.id,
          records: queuedVerifiedPlayers,
        })
      }

      if (queuedCsvFile && queuedCsvRows.length > 0) {
        await backupOriginalCsv({ userId: user.id, auctionId: auction.id, file: queuedCsvFile })
        await importPlayersIntoAuction({ auctionId: auction.id, userId: user.id, rows: queuedCsvRows })
      }

        setCreatedAuction(auction)
        notify({
          title: openLobby ? 'Auction Room Created & Lobby Open' : 'Auction Saved as Draft',
          description: `Room Code: ${auction.room_code}`,
          variant: 'success',
        })
      })
    } catch (err) {
      notify({
        title: 'Failed to create auction room',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setSubmitting(false)
    }
  }

  const inviteLink = createdAuction
    ? `${window.location.origin}/join?code=${encodeURIComponent(createdAuction.room_code)}`
    : ''

  const copyText = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text)
    notify({ title: `${label} copied`, variant: 'success' })
  }

  return (
    <AppLayout>
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Create Auction Wizard</h1>
          <p className="text-sm text-slate-400">
            Configure all auction rules, franchises, and player catalogue before opening your multiplayer lobby.
          </p>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {STEPS.map((label, idx) => (
            <button
              key={label}
              type="button"
              disabled={Boolean(createdAuction)}
              onClick={() => setStep(idx)}
              className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                step === idx
                  ? 'border-gold-400 bg-gold-500/15 text-gold-300'
                  : idx < step
                  ? 'border-pitch-500/40 bg-pitch-500/10 text-pitch-400'
                  : 'border-stadium-border bg-stadium-surface/70 text-slate-400'
              }`}
            >
              <span className="block text-[10px] uppercase tracking-wider opacity-75">Step {idx + 1}</span>
              <span className="truncate block">{label}</span>
            </button>
          ))}
        </div>

        {createdAuction ? (
          <Card className="space-y-6 border-pitch-500/40">
            <div className="flex items-center gap-3 text-pitch-400">
              <CheckCircle2 className="h-7 w-7" />
              <div>
                <h2 className="font-display text-2xl font-bold text-white">{createdAuction.auction_name} Ready!</h2>
                <p className="text-sm text-slate-300">
                  Status: <span className="font-semibold uppercase text-gold-300">{createdAuction.status}</span> ·
                  Auction will only start manually when you click Start in the lobby.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-stadium-border bg-stadium-deep p-4">
                <p className="text-xs uppercase tracking-wider text-slate-400">Unique Room Code</p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="font-mono text-3xl font-bold tracking-widest text-gold-300">
                    {createdAuction.room_code}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void copyText(createdAuction.room_code, 'Room code')}
                  >
                    <Copy className="h-4 w-4" />
                    Copy
                  </Button>
                </div>
              </div>

              <div className="rounded-2xl border border-stadium-border bg-stadium-deep p-4">
                <p className="text-xs uppercase tracking-wider text-slate-400">Invitation Link</p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-mono text-slate-200">{inviteLink}</span>
                  <Button size="sm" variant="secondary" onClick={() => void copyText(inviteLink, 'Invite link')}>
                    <Copy className="h-4 w-4" />
                    Copy
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <Button onClick={() => navigate(`/auctions/${createdAuction.id}/lobby`)}>
                <Rocket className="h-4 w-4" />
                Enter Multiplayer Lobby
              </Button>
              <Button variant="secondary" onClick={() => navigate(`/auctions/${createdAuction.id}/players`)}>
                Manage Player Catalogue
              </Button>
            </div>
          </Card>
        ) : (
          <Card className="space-y-6">
            {step === 0 && (
              <div className="space-y-4">
                <CardHeader className="mb-2">
                  <div>
                    <CardTitle>Step 1 · Basic Auction Details</CardTitle>
                    <CardDescription>Tournament identity, schedule, visibility, and room capacity.</CardDescription>
                  </div>
                </CardHeader>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="Auction Name *"
                    value={auctionName}
                    onChange={(e) => setAuctionName(e.target.value)}
                    required
                  />
                  <Input
                    label="Tournament Name"
                    value={tournamentName}
                    onChange={(e) => setTournamentName(e.target.value)}
                  />
                  <Input label="Season / Year *" value={season} onChange={(e) => setSeason(e.target.value)} required />
                  <Input
                    label="Auction Date & Time"
                    type="datetime-local"
                    value={auctionDate}
                    onChange={(e) => setAuctionDate(e.target.value)}
                  />
                  <Input label="Admin / Host Display Name" value={hostName} onChange={(e) => setHostName(e.target.value)} />
                  <Input
                    label="Maximum Teams"
                    type="number"
                    min={2}
                    max={32}
                    value={maxTeams}
                    onChange={(e) => setMaxTeams(Number(e.target.value))}
                  />
                  <SelectField
                    label="Room Visibility"
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
                    options={[
                      { value: 'private', label: 'Private (Invite / Room Code Only)' },
                      { value: 'public', label: 'Public (Listed in Public Rooms)' },
                    ]}
                  />
                </div>
                <Textarea
                  label="Description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
            )}

            {step === 1 && (
              <div className="space-y-4">
                <CardHeader className="mb-2">
                  <div>
                    <CardTitle>Step 2 · Financial, Squad & Timer Rules</CardTitle>
                    <CardDescription>Every rule is stored in PostgreSQL and enforced during live bidding.</CardDescription>
                  </div>
                </CardHeader>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <SelectField
                    label="Currency Display"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    options={[
                      { value: 'INR', label: 'INR (₹ Lakhs / Crores)' },
                      { value: 'USD', label: 'USD ($)' },
                      { value: 'GBP', label: 'GBP (£)' },
                      { value: 'AED', label: 'AED' },
                      { value: 'AUD', label: 'AUD (A$)' },
                    ]}
                  />
                  <div>
                    <Input
                      label="Initial Purse per Team"
                      type="number"
                      min={1000}
                      value={initialPurse}
                      onChange={(e) => handleInitialPurseChange(Number(e.target.value))}
                      hint={formatCurrency(initialPurse, currency)}
                    />
                    {currency === 'INR' && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {[
                          { label: '₹10 Cr', val: 100000000 },
                          { label: '₹50 Cr', val: 500000000 },
                          { label: '₹100 Cr', val: 1000000000 },
                          { label: '₹120 Cr', val: 1200000000 },
                        ].map((preset) => (
                          <button
                            key={preset.val}
                            type="button"
                            onClick={() => handleInitialPurseChange(preset.val)}
                            className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                              initialPurse === preset.val
                                ? 'border-gold-400 bg-gold-500/20 text-gold-300'
                                : 'border-stadium-border bg-stadium-deep text-slate-300 hover:border-gold-400/50'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-slate-300">
                      Bid Increment Options (₹10 L / ₹25 L Only)
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {ALLOWED_BID_INCREMENTS.map((incVal) => (
                        <button
                          key={incVal}
                          type="button"
                          onClick={() => setMinimumIncrement(incVal)}
                          className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors ${
                            minimumIncrement === incVal
                              ? 'border-gold-400 bg-gold-500/20 text-gold-300'
                              : 'border-stadium-border bg-stadium-deep text-slate-300 hover:border-gold-400/50'
                          }`}
                        >
                          {incVal === 1_000_000 ? '₹10 Lakhs' : '₹25 Lakhs'}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Minimum step: {formatCurrency(minimumIncrement, currency)}
                    </p>
                  </div>
                  <Input
                    label="Minimum Base Price"
                    type="number"
                    min={0}
                    value={minBasePrice}
                    onChange={(e) => setMinBasePrice(Number(e.target.value))}
                    hint={formatCurrency(minBasePrice, currency)}
                  />
                  <Input
                    label="Maximum Base Price (Optional)"
                    type="number"
                    value={maxBasePrice}
                    onChange={(e) => setMaxBasePrice(e.target.value)}
                  />
                  <Input
                    label="Home Country (for Overseas Check)"
                    value={homeCountry}
                    onChange={(e) => setHomeCountry(e.target.value)}
                  />
                  <Input
                    label="Minimum Squad Size"
                    type="number"
                    min={0}
                    max={40}
                    value={squadMinimum}
                    onChange={(e) => setSquadMinimum(Number(e.target.value))}
                  />
                  <Input
                    label="Maximum Squad Size"
                    type="number"
                    min={1}
                    max={50}
                    value={squadMaximum}
                    onChange={(e) => handleSquadMaxChange(Number(e.target.value))}
                  />
                  <Input
                    label="Max Overseas Players (Blank = Unlimited)"
                    type="number"
                    min={0}
                    value={overseasLimit}
                    onChange={(e) => setOverseasLimit(e.target.value)}
                  />
                  <Input
                    label="Bid Timer (Seconds)"
                    type="number"
                    min={5}
                    max={300}
                    value={bidTimerSeconds}
                    onChange={(e) => setBidTimerSeconds(Number(e.target.value))}
                  />
                  <Input
                    label="Anti-Snipe Extension (Seconds)"
                    type="number"
                    min={0}
                    max={120}
                    value={timerExtensionSeconds}
                    onChange={(e) => setTimerExtensionSeconds(Number(e.target.value))}
                  />
                  <Input
                    label="Extension Trigger Window (Seconds)"
                    type="number"
                    min={0}
                    max={60}
                    value={timerExtensionThresholdSeconds}
                    onChange={(e) => setTimerExtensionThresholdSeconds(Number(e.target.value))}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex items-center justify-between rounded-xl border border-stadium-border bg-stadium-deep/80 p-3.5 text-sm">
                    <span>Enable Direct Team Retention</span>
                    <input
                      type="checkbox"
                      checked={retentionEnabled}
                      onChange={(e) => setRetentionEnabled(e.target.checked)}
                      className="h-4 w-4 accent-amber-400"
                    />
                  </label>
                  {retentionEnabled && (
                    <Input
                      label="Max Retained Players per Team"
                      type="number"
                      min={1}
                      max={15}
                      value={maxRetainedPlayers}
                      onChange={(e) => setMaxRetainedPlayers(Number(e.target.value))}
                    />
                  )}
                  <label className="flex items-center justify-between rounded-xl border border-stadium-border bg-stadium-deep/80 p-3.5 text-sm">
                    <span>Allow Spectators</span>
                    <input
                      type="checkbox"
                      checked={allowSpectators}
                      onChange={(e) => setAllowSpectators(e.target.checked)}
                      className="h-4 w-4 accent-amber-400"
                    />
                  </label>
                  <label className="flex items-center justify-between rounded-xl border border-stadium-border bg-stadium-deep/80 p-3.5 text-sm">
                    <span>Allow Multiple Owners per Team</span>
                    <input
                      type="checkbox"
                      checked={allowMultipleOwners}
                      onChange={(e) => setAllowMultipleOwners(e.target.checked)}
                      className="h-4 w-4 accent-amber-400"
                    />
                  </label>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-5">
                <CardHeader className="mb-2">
                  <div>
                    <CardTitle>Step 3 · Team Configuration ({draftTeams.length}/{maxTeams})</CardTitle>
                    <CardDescription>
                      All teams default to {formatCurrency(initialPurse, currency)} purse and max {squadMaximum} squad
                      slots. Team owners will be shuffled in the lobby.
                    </CardDescription>
                  </div>
                  <Button type="button" variant="secondary" size="sm" onClick={applyGlobalRulesToAllTeams}>
                    Apply {formatCurrency(initialPurse, currency)} to All
                  </Button>
                </CardHeader>

                <div className="grid grid-cols-1 gap-3 rounded-2xl border border-stadium-border bg-stadium-deep/70 p-4 sm:grid-cols-6">
                  <div className="sm:col-span-2">
                    <Input
                      label="Team Name"
                      placeholder="e.g. Royal Strikers"
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                    />
                  </div>
                  <Input
                    label="Code"
                    placeholder="RS"
                    maxLength={6}
                    value={newTeamCode}
                    onChange={(e) => setNewTeamCode(e.target.value.toUpperCase())}
                  />
                  <Input
                    label="Purse"
                    type="number"
                    value={newTeamPurse}
                    onChange={(e) => setNewTeamPurse(Number(e.target.value))}
                  />
                  <Input
                    label="Squad Limit"
                    type="number"
                    value={newTeamLimit}
                    onChange={(e) => setNewTeamLimit(Number(e.target.value))}
                  />
                  <div className="flex flex-col justify-end gap-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Color & Logo
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={newTeamColor}
                        onChange={(e) => setNewTeamColor(e.target.value)}
                        className="h-10 w-12 cursor-pointer rounded-lg border border-stadium-border bg-transparent"
                      />
                      <label className="flex h-10 flex-1 cursor-pointer items-center justify-center gap-1 rounded-xl border border-stadium-border bg-stadium-surface px-2 text-xs text-slate-200 hover:border-gold-400">
                        <Upload className="h-3.5 w-3.5" />
                        <span>{newTeamLogoFile ? 'Ready' : 'Logo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => setNewTeamLogoFile(e.target.files?.[0] ?? null)}
                        />
                      </label>
                    </div>
                  </div>
                  <div className="sm:col-span-6 flex justify-end">
                    <Button type="button" size="sm" onClick={handleAddDraftTeam}>
                      <Plus className="h-4 w-4" />
                      Add Team
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {draftTeams.map((t) => (
                    <div
                      key={t.localId}
                      className="flex items-center justify-between rounded-2xl border border-stadium-border bg-stadium-deep/80 p-3.5"
                    >
                      <div className="flex items-center gap-3">
                        {t.logoPreview ? (
                          <img src={t.logoPreview} alt={t.team_name} className="h-10 w-10 rounded-xl object-contain" />
                        ) : (
                          <div
                            className="flex h-10 w-10 items-center justify-center rounded-xl font-display text-xs font-bold text-white"
                            style={{ backgroundColor: t.theme_color }}
                          >
                            {t.team_code}
                          </div>
                        )}
                        <div>
                          <p className="font-semibold text-white">{t.team_name}</p>
                          <p className="text-xs text-slate-400">
                            Purse: {formatCurrency(t.initial_purse, currency)} · Limit: {t.squad_limit}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDraftTeams((prev) => prev.filter((x) => x.localId !== t.localId))}
                        className="rounded-lg p-2 text-slate-400 hover:bg-crimson-500/15 hover:text-crimson-400"
                        aria-label={`Remove ${t.team_name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <CardHeader className="mb-2">
                  <div>
                    <CardTitle>Step 4 · Player Catalogue (IPL Player List or CSV)</CardTitle>
                    <CardDescription>
                      All {queuedVerifiedPlayers.length || 423} IPL players (verified photos + animated cricket avatars) are ready to load into your auction, or upload a custom CSV.
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="pitch"
                      size="sm"
                      loading={loadingVerifiedPreset}
                      onClick={() => void handleLoadVerifiedPlayersPreset()}
                    >
                      {queuedVerifiedPlayers.length > 0
                        ? `Loaded ${queuedVerifiedPlayers.length} IPL Players`
                        : 'Load 423 IPL Players'}
                    </Button>
                    {queuedVerifiedPlayers.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setQueuedVerifiedPlayers([])}
                      >
                        Clear
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CsvImportPanel
                  existingExternalIds={existingIds}
                  minBasePrice={minBasePrice}
                  currency={currency}
                  onImport={handleQueueCsv}
                />
              </div>
            )}

            {step === 4 && (
              <div className="space-y-5">
                <CardHeader className="mb-2">
                  <div>
                    <CardTitle>Step 5 · Final Review</CardTitle>
                    <CardDescription>Verify all settings before generating your room code.</CardDescription>
                  </div>
                </CardHeader>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-2xl border border-stadium-border bg-stadium-deep/80 p-4 space-y-2 text-sm">
                    <p className="font-display font-bold text-gold-300">Auction Overview</p>
                    <p>Name: <span className="text-white font-semibold">{auctionName}</span></p>
                    <p>Season: <span className="text-white">{season}</span></p>
                    <p>Visibility: <Badge variant="gold">{visibility}</Badge></p>
                    <p>Teams Configured: <span className="text-white font-semibold">{draftTeams.length}</span></p>
                    <p>
                      Players Queued:{' '}
                      <span className="text-pitch-400 font-semibold">
                        {queuedVerifiedPlayers.length +
                          queuedCsvRows.filter((r) => r.valid && !r.isDuplicate).length}
                      </span>
                    </p>
                  </div>
                  <div className="rounded-2xl border border-stadium-border bg-stadium-deep/80 p-4 space-y-2 text-sm">
                    <p className="font-display font-bold text-gold-300">Financial & Timer Rules</p>
                    <p>Initial Purse: <span className="text-white">{formatCurrency(initialPurse, currency)}</span></p>
                    <p>Min Increment: <span className="text-white">{formatCurrency(minimumIncrement, currency)}</span></p>
                    <p>Squad Size: <span className="text-white">{squadMinimum} – {squadMaximum}</span></p>
                    <p>Timer: <span className="text-white">{bidTimerSeconds}s (+{timerExtensionSeconds}s anti-snipe)</span></p>
                    <p>
                      Team Retention:{' '}
                      <span className="text-white">
                        {retentionEnabled ? `Max ${maxRetainedPlayers} per team (pre-auction stage first)` : 'Off'}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-3 pt-2">
                  <Button
                    type="button"
                    variant="secondary"
                    soundEffect="confirm"
                    loading={submitting}
                    onClick={() => void handleCreate(false)}
                  >
                    <Save className="h-4 w-4" />
                    Save as Draft
                  </Button>
                  <Button
                    type="button"
                    variant="pitch"
                    soundEffect="confirm"
                    loading={submitting}
                    onClick={() => void handleCreate(true)}
                  >
                    <Rocket className="h-4 w-4" />
                    Create Room & Open Lobby
                  </Button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between border-t border-stadium-border pt-4">
              <Button
                type="button"
                variant="ghost"
                soundEffect="nav"
                disabled={step === 0 || submitting}
                onClick={() => setStep((s) => Math.max(0, s - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </Button>
              {step < STEPS.length - 1 && (
                <Button type="button" soundEffect="nav" onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
                  Next
                  <ChevronRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </Card>
        )}
      </div>
    </AppLayout>
  )
}
