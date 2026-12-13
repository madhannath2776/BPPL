import React, { useMemo, useState } from 'react'
import {
  Database,
  Download,
  Edit2,
  FileJson,
  LayoutGrid,
  List,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuctionRoom } from './AuctionRoomShell'
import { useAuth } from '@/contexts/AuthContext'
import { useLoading } from '@/contexts/LoadingContext'
import { useToast } from '@/contexts/ToastContext'
import {
  bulkAssignPlayerCategory,
  createSinglePlayerInAuction,
  importPlayerRecordsIntoAuction,
  importPlayersIntoAuction,
  removePlayerFromAuction,
  updatePlayerDetails,
  type BulkPlayerRecord,
} from '@/services/playerService'
import { nominatePlayer } from '@/services/auctionService'
import { backupOriginalCsv, uploadMediaFile } from '@/services/storageService'
import { CsvImportPanel } from '@/components/auction/CsvImportPanel'
import { BtplLoader } from '@/components/ui/BtplLoader'
import { PlayerVisual } from '@/components/auction/PlayerVisual'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { SelectField } from '@/components/ui/Select'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { formatCurrency } from '@/utils/currency'
import { getCountryBadge } from '@/utils/auctionRules'
import {
  exportPlayersToCsv,
  exportPlayersToJson,
  generatePlayerValidationReport,
} from '@/utils/csv'
import type { CsvParsedRow, PlayerValidationSummary } from '@/types/auction'
import type { Player, PlayerActiveStatus, PlayerRole } from '@/types/database'

export function PlayerCataloguePage() {
  const { snapshot, isAdmin, resync } = useAuctionRoom()
  const { user } = useAuth()
  const { notify } = useToast()
  const { runWithLoading } = useLoading()
  const navigate = useNavigate()
  const { auction, state, auctionPlayers } = snapshot

  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid')
  const [search, setSearch] = useState('')
  const [teamFilter, setTeamFilter] = useState('all')
  const [countryFilter, setCountryFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [activeFilter, setActiveFilter] = useState('all')
  const [photoFilter, setPhotoFilter] = useState('all')

  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [bulkCategory, setBulkCategory] = useState('Marquee')
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null)
  const [nominatingId, setNominatingId] = useState<string | null>(null)

  // Bulk 300+ IPL catalogue import modal state
  const [iplModalOpen, setIplModalOpen] = useState(false)
  const [loadingIplDataset, setLoadingIplDataset] = useState(false)
  const [importingIplDataset, setImportingIplDataset] = useState(false)
  const [iplRecords, setIplRecords] = useState<BulkPlayerRecord[]>([])
  const [iplValidation, setIplValidation] = useState<PlayerValidationSummary | null>(null)

  // Form state for add/edit
  const [extId, setExtId] = useState('')
  const [name, setName] = useState('')
  const [nationality, setNationality] = useState('India')
  const [age, setAge] = useState('25')
  const [role, setRole] = useState<PlayerRole>('batter')
  const [category, setCategory] = useState('Marquee')
  const [previousTeam, setPreviousTeam] = useState('')
  const [activeStatus, setActiveStatus] = useState<PlayerActiveStatus>('active')
  const [basePrice, setBasePrice] = useState(String(Math.max(100000, auction.min_base_price)))
  const [photoUrl, setPhotoUrl] = useState('')
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)

  const existingExternalIds = useMemo(
    () =>
      new Set(
        auctionPlayers
          .map((ap) => ap.player?.external_player_id.toLowerCase())
          .filter((x): x is string => Boolean(x))
      ),
    [auctionPlayers]
  )

  const existingPlayers = useMemo(
    () => auctionPlayers.map((ap) => ap.player).filter((p): p is Player => Boolean(p)),
    [auctionPlayers]
  )

  const existingPlayerNames = useMemo(
    () =>
      new Set(
        existingPlayers
          .map((p) => p.player_name.trim().toLowerCase())
          .filter(Boolean)
      ),
    [existingPlayers]
  )

  const teamOptions = useMemo(() => {
    const set = new Set<string>()
    for (const p of existingPlayers) {
      if (p.previous_team) set.add(p.previous_team)
    }
    return [{ value: 'all', label: 'All Franchises' }, ...[...set].sort().map((t) => ({ value: t, label: t }))]
  }, [existingPlayers])

  const countryOptions = useMemo(() => {
    const set = new Set<string>()
    for (const p of existingPlayers) {
      if (p.nationality) set.add(p.nationality)
    }
    return [{ value: 'all', label: 'All Countries' }, ...[...set].sort().map((c) => ({ value: c, label: c }))]
  }, [existingPlayers])

  const categoryOptions = useMemo(() => {
    const set = new Set<string>()
    for (const p of existingPlayers) {
      if (p.player_category) set.add(p.player_category)
    }
    return [{ value: 'all', label: 'All Categories' }, ...[...set].sort().map((c) => ({ value: c, label: c }))]
  }, [existingPlayers])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return auctionPlayers.filter((ap) => {
      const p = ap.player
      if (!p) return false
      if (teamFilter !== 'all' && p.previous_team !== teamFilter) return false
      if (countryFilter !== 'all' && p.nationality !== countryFilter) return false
      if (roleFilter !== 'all' && p.player_role !== roleFilter) return false
      if (categoryFilter !== 'all' && p.player_category !== categoryFilter) return false
      if (activeFilter === 'active' && (p.active_status ?? 'active') !== 'active') return false
      if (activeFilter === 'retired' && (p.active_status ?? 'active') === 'active') return false
      if (photoFilter === 'has_photo' && !p.photo_url) return false
      if (photoFilter === 'avatar_only' && Boolean(p.photo_url)) return false
      if (!q) return true
      return (
        p.player_name.toLowerCase().includes(q) ||
        p.external_player_id.toLowerCase().includes(q) ||
        (p.previous_team ?? '').toLowerCase().includes(q) ||
        (p.player_category ?? '').toLowerCase().includes(q)
      )
    })
  }, [auctionPlayers, search, teamFilter, countryFilter, roleFilter, categoryFilter, activeFilter, photoFilter])

  const handleOpenIplBulkModal = async () => {
    setLoadingIplDataset(true)
    setIplModalOpen(true)
    try {
      const res = await fetch('/data/ipl_players_250.json')
      if (!res.ok) throw new Error('Unable to load IPL 300-player dataset')
      const records = (await res.json()) as BulkPlayerRecord[]
      const { summary, nonDuplicateRecords } = generatePlayerValidationReport(
        records,
        existingExternalIds,
        existingPlayerNames
      )
      setIplRecords(nonDuplicateRecords)
      setIplValidation(summary)
    } catch (err) {
      notify({
        title: 'Failed to prepare IPL dataset',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
      setIplModalOpen(false)
    } finally {
      setLoadingIplDataset(false)
    }
  }

  const handleConfirmIplBulkImport = async () => {
    if (!user || iplRecords.length === 0) return
    setImportingIplDataset(true)
    try {
      const res = await runWithLoading(`Importing ${iplRecords.length} IPL players...`, async () => {
        const result = await importPlayerRecordsIntoAuction({
          auctionId: auction.id,
          userId: user.id,
          records: iplRecords,
        })
        await resync()
        return result
      })
      setIplModalOpen(false)
      notify({
        title: `Imported ${res.importedCount} IPL Players`,
        description: 'Photos and animated avatar fallbacks loaded; duplicates skipped.',
        variant: 'success',
      })
    } catch (err) {
      notify({
        title: 'Bulk import failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setImportingIplDataset(false)
    }
  }

  const handleCsvImport = async (rows: CsvParsedRow[], rawFile: File) => {
    if (!user) return
    await backupOriginalCsv({ userId: user.id, auctionId: auction.id, file: rawFile })
    const res = await importPlayersIntoAuction({ auctionId: auction.id, userId: user.id, rows })
    await resync()
    notify({ title: `Imported ${res.importedCount} player(s)`, variant: 'success' })
  }

  const handleExportCsv = () => {
    const csv = exportPlayersToCsv(existingPlayers)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `btpl-players-${auction.room_code}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleExportJson = () => {
    const json = exportPlayersToJson(existingPlayers)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `btpl-players-${auction.room_code}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const openNewModal = () => {
    setEditingPlayer(null)
    setExtId(`BTPL${auctionPlayers.length + 101}`)
    setName('')
    setNationality('India')
    setAge('25')
    setRole('batter')
    setCategory('Marquee')
    setPreviousTeam('')
    setActiveStatus('active')
    setBasePrice(String(Math.max(100000, auction.min_base_price)))
    setPhotoUrl('')
    setPhotoFile(null)
    setAddModalOpen(true)
  }

  const openEditModal = (p: Player) => {
    setEditingPlayer(p)
    setExtId(p.external_player_id)
    setName(p.player_name)
    setNationality(p.nationality)
    setAge(p.age ? String(p.age) : '')
    setRole(p.player_role)
    setCategory(p.player_category ?? '')
    setPreviousTeam(p.previous_team ?? '')
    setActiveStatus(p.active_status ?? 'active')
    setBasePrice(String(p.base_price))
    setPhotoUrl(p.photo_url ?? '')
    setPhotoFile(null)
    setAddModalOpen(true)
  }

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return
    setSaving(true)
    try {
      let resolvedPhoto = photoUrl.trim() || null
      if (photoFile) {
        resolvedPhoto = await uploadMediaFile({
          bucket: 'player-photos',
          userId: user.id,
          file: photoFile,
          slug: extId.trim() || name.trim(),
        })
      }

      if (editingPlayer) {
        await updatePlayerDetails(editingPlayer.id, {
          external_player_id: extId.trim(),
          player_name: name.trim(),
          nationality: nationality.trim(),
          age: age ? Number(age) : null,
          player_role: role,
          player_category: category.trim() || null,
          previous_team: previousTeam.trim() || null,
          active_status: activeStatus,
          base_price: Number(basePrice),
          photo_url: resolvedPhoto,
        })
        notify({ title: 'Player updated', variant: 'success' })
      } else {
        await createSinglePlayerInAuction({
          auctionId: auction.id,
          userId: user.id,
          player: {
            external_player_id: extId.trim(),
            player_name: name.trim(),
            photo_url: resolvedPhoto,
            nationality: nationality.trim(),
            age: age ? Number(age) : null,
            player_role: role,
            batting_style: null,
            bowling_style: null,
            player_category: category.trim() || null,
            base_price: Number(basePrice),
            previous_team: previousTeam.trim() || null,
            active_status: activeStatus,
            player_statistics: {},
          },
        })
        notify({ title: 'Player added to auction', variant: 'success' })
      }
      setAddModalOpen(false)
      await resync()
    } catch (err) {
      notify({
        title: 'Could not save player',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleBulkCategory = async () => {
    if (selectedIds.length === 0 || !bulkCategory.trim()) return
    try {
      await bulkAssignPlayerCategory(selectedIds, bulkCategory.trim())
      setSelectedIds([])
      await resync()
      notify({ title: 'Category updated for selected players', variant: 'success' })
    } catch (err) {
      notify({
        title: 'Bulk update failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    }
  }

  const handleManualNominate = async (apId: string, playerName: string) => {
    setNominatingId(apId)
    try {
      await nominatePlayer(auction.id, apId)
      await resync()
      notify({ title: `Nominated ${playerName}`, variant: 'success' })
      navigate(`/auctions/${auction.id}/live`)
    } catch (err) {
      notify({
        title: 'Nomination failed',
        description: err instanceof Error ? err.message : 'Unable to nominate',
        variant: 'error',
      })
    } finally {
      setNominatingId(null)
    }
  }

  const canNominateNow =
    isAdmin &&
    auction.status === 'live' &&
    !['nominated', 'bidding', 'paused'].includes(state.bidding_status)

  return (
    <div className="space-y-6">
      {isAdmin && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>TATA IPL 2027 Catalogue &amp; Bulk Import</CardTitle>
              <CardDescription>
                Import all 282 TATA IPL 2027 players (verified photos + animated avatars for no-image players), or upload your own CSV.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="pitch" onClick={() => void handleOpenIplBulkModal()}>
                <Database className="h-4 w-4" />
                Import 282 IPL 2027 Players
              </Button>
              <Button size="sm" onClick={openNewModal}>
                <Plus className="h-4 w-4" />
                Add Player
              </Button>
            </div>
          </CardHeader>
          <CsvImportPanel
            existingExternalIds={existingExternalIds}
            minBasePrice={auction.min_base_price}
            currency={auction.currency}
            onImport={handleCsvImport}
            existingPlayers={existingPlayers}
          />
        </Card>
      )}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              Player Catalogue ({filtered.length} shown / {auctionPlayers.length} total)
            </h2>
            <p className="text-xs text-slate-400">
              Verified photos: {existingPlayers.filter((p) => p.photo_url).length} · Animated avatars:{' '}
              {existingPlayers.filter((p) => !p.photo_url).length}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {existingPlayers.length > 0 && (
              <>
                <Button size="sm" variant="secondary" onClick={handleExportCsv}>
                  <Download className="h-4 w-4" />
                  CSV
                </Button>
                <Button size="sm" variant="secondary" onClick={handleExportJson}>
                  <FileJson className="h-4 w-4" />
                  JSON
                </Button>
              </>
            )}
            <div className="inline-flex rounded-xl border border-stadium-border bg-stadium-deep p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                  viewMode === 'grid' ? 'bg-gold-500 text-stadium-navy' : 'text-slate-300'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Grid
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                  viewMode === 'table' ? 'bg-gold-500 text-stadium-navy' : 'text-slate-300'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                Table
              </button>
            </div>
          </div>
        </div>

        {isAdmin && selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gold-400/30 bg-gold-500/10 p-3">
            <span className="text-xs font-semibold text-gold-300">{selectedIds.length} selected</span>
            <Input
              value={bulkCategory}
              onChange={(e) => setBulkCategory(e.target.value)}
              placeholder="Category"
              className="h-9 w-40"
            />
            <Button size="sm" variant="secondary" onClick={() => void handleBulkCategory()}>
              Assign Category
            </Button>
          </div>
        )}

        {/* 7-Filter Bar */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            placeholder="Search name, ID, team, category..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <SelectField value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)} options={teamOptions} />
          <SelectField
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            options={countryOptions}
          />
          <SelectField
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            options={[
              { value: 'all', label: 'All Roles' },
              { value: 'batter', label: 'Batter' },
              { value: 'bowler', label: 'Bowler' },
              { value: 'all-rounder', label: 'All-Rounder' },
              { value: 'wicketkeeper', label: 'Wicketkeeper' },
            ]}
          />
          <SelectField
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            options={categoryOptions}
          />
          <SelectField
            value={activeFilter}
            onChange={(e) => setActiveFilter(e.target.value)}
            options={[
              { value: 'all', label: 'Active + Retired/Historical' },
              { value: 'active', label: 'Active Players Only' },
              { value: 'retired', label: 'Retired & Historical Only' },
            ]}
          />
          <SelectField
            value={photoFilter}
            onChange={(e) => setPhotoFilter(e.target.value)}
            options={[
              { value: 'all', label: 'All Visuals (Photo + Avatar)' },
              { value: 'has_photo', label: 'Verified Photo Available' },
              { value: 'avatar_only', label: 'Animated Avatar Fallback' },
            ]}
          />
        </div>

        {viewMode === 'grid' ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.slice(0, 120).map((ap) => {
              const p = ap.player!
              const stats = p.player_statistics ?? {}
              return (
                <div
                  key={ap.id}
                  className="flex flex-col justify-between overflow-hidden rounded-2xl border border-stadium-border bg-stadium-deep/85 transition-colors hover:border-gold-400/50"
                >
                  <div>
                    <div className="relative h-48 w-full overflow-hidden bg-stadium-surface">
                      <PlayerVisual
                        photoUrl={p.photo_url}
                        playerName={p.player_name}
                        nationality={p.nationality}
                        role={p.player_role}
                      />
                      <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1">
                        {p.player_category && <Badge variant="gold">{p.player_category}</Badge>}
                        <Badge variant={p.active_status === 'active' ? 'pitch' : 'crimson'}>
                          {(p.active_status ?? 'active').toUpperCase()}
                        </Badge>
                      </div>
                    </div>

                    <div className="p-4 space-y-2.5">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="truncate font-display text-lg font-bold text-white">{p.player_name}</h3>
                          <span className="font-mono text-[10px] text-slate-400">{p.external_player_id}</span>
                        </div>
                        <p className="text-xs text-slate-300">
                          {getCountryBadge(p.nationality)} {p.nationality} ·{' '}
                          <span className="capitalize text-pitch-400 font-semibold">{p.player_role}</span>
                        </p>
                      </div>

                      <div className="flex items-center justify-between rounded-xl bg-stadium-surface/80 px-3 py-2 text-xs">
                        <span className="truncate text-slate-400">{p.previous_team || 'Free Agent'}</span>
                        <span className="font-mono font-bold text-gold-300">
                          {formatCurrency(p.base_price, auction.currency)}
                        </span>
                      </div>

                      {(stats.matches || stats.runs || stats.wickets) && (
                        <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                          <div className="rounded-lg bg-stadium-surface/60 py-1">
                            <span className="block text-[9px] text-slate-400">MAT</span>
                            <span className="font-mono font-bold text-white">{stats.matches ?? '—'}</span>
                          </div>
                          <div className="rounded-lg bg-stadium-surface/60 py-1">
                            <span className="block text-[9px] text-slate-400">RUNS</span>
                            <span className="font-mono font-bold text-white">{stats.runs ?? '—'}</span>
                          </div>
                          <div className="rounded-lg bg-stadium-surface/60 py-1">
                            <span className="block text-[9px] text-slate-400">WKTS</span>
                            <span className="font-mono font-bold text-white">{stats.wickets ?? '—'}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-stadium-border/70 px-4 py-2.5">
                    <Badge
                      variant={
                        ap.auction_status === 'sold'
                          ? 'pitch'
                          : ap.auction_status === 'unsold'
                          ? 'crimson'
                          : 'slate'
                      }
                    >
                      {ap.auction_status.toUpperCase()}
                    </Badge>

                    <div className="flex items-center gap-1">
                      {canNominateNow && ap.auction_status === 'available' && (
                        <Button
                          size="sm"
                          variant="pitch"
                          loading={nominatingId === ap.id}
                          onClick={() => void handleManualNominate(ap.id, p.player_name)}
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          Nominate
                        </Button>
                      )}
                      {isAdmin && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          onClick={() => openEditModal(p)}
                          aria-label={`Edit ${p.player_name}`}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-stadium-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-stadium-charcoal text-slate-300">
                <tr>
                  {isAdmin && <th className="px-3 py-2.5">Sel</th>}
                  <th className="px-3 py-2.5">Player</th>
                  <th className="px-3 py-2.5">Team</th>
                  <th className="px-3 py-2.5">Role</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Base Price</th>
                  <th className="px-3 py-2.5">Auction</th>
                  {isAdmin && <th className="px-3 py-2.5">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-stadium-border/60">
                {filtered.slice(0, 150).map((ap) => {
                  const p = ap.player!
                  const checked = selectedIds.includes(p.id)
                  return (
                    <tr key={ap.id} className="bg-stadium-deep/60">
                      {isAdmin && (
                        <td className="px-3 py-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedIds((prev) =>
                                checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                              )
                            }
                          />
                        </td>
                      )}
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-stadium-surface">
                            <PlayerVisual
                              photoUrl={p.photo_url}
                              playerName={p.player_name}
                              nationality={p.nationality}
                              role={p.player_role}
                              compact
                            />
                          </div>
                          <div>
                            <p className="font-semibold text-white">{p.player_name}</p>
                            <p className="text-[11px] text-slate-400">
                              {p.external_player_id} · {p.nationality}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-300">{p.previous_team || '—'}</td>
                      <td className="px-3 py-2.5 capitalize text-slate-200">{p.player_role}</td>
                      <td className="px-3 py-2.5 text-slate-300">{p.player_category || '—'}</td>
                      <td className="px-3 py-2.5">
                        <Badge variant={p.active_status === 'active' ? 'pitch' : 'crimson'}>
                          {(p.active_status ?? 'active').toUpperCase()}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-gold-300">
                        {formatCurrency(p.base_price, auction.currency)}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge variant="slate">{ap.auction_status.toUpperCase()}</Badge>
                      </td>
                      {isAdmin && (
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1">
                            {canNominateNow && ap.auction_status === 'available' && (
                              <Button
                                size="sm"
                                variant="pitch"
                                loading={nominatingId === ap.id}
                                onClick={() => void handleManualNominate(ap.id, p.player_name)}
                              >
                                Nominate
                              </Button>
                            )}
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              onClick={() => openEditModal(p)}
                              aria-label={`Edit ${p.player_name}`}
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </Button>
                            {ap.auction_status === 'available' && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-crimson-400"
                                onClick={async () => {
                                  await removePlayerFromAuction(ap.id)
                                  await resync()
                                }}
                                aria-label={`Remove ${p.player_name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Pre-Import Validation Report Modal */}
      <Modal
        open={iplModalOpen}
        onOpenChange={setIplModalOpen}
        title="TATA IPL 2027 (282 Players) — Pre-Import Validation Report"
        description="Includes all 282 players from TATA IPL 2027 Auction List with verified photos and animated cricket avatars."
      >
        {loadingIplDataset || !iplValidation ? (
          <BtplLoader mode="inline" label="Loading IPL player information..." />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-stadium-border bg-stadium-deep p-3">
                <p className="text-[11px] text-slate-400">Total Players</p>
                <p className="font-display text-2xl font-bold text-white">{iplValidation.totalPlayers}</p>
              </div>
              <div className="rounded-xl border border-stadium-border bg-stadium-deep p-3">
                <p className="text-[11px] text-slate-400">Ready (Non-Duplicate)</p>
                <p className="font-display text-2xl font-bold text-pitch-400">{iplRecords.length}</p>
              </div>
              <div className="rounded-xl border border-stadium-border bg-stadium-deep p-3">
                <p className="text-[11px] text-slate-400">Duplicates Skipped</p>
                <p className="font-display text-2xl font-bold text-gold-300">{iplValidation.duplicateCount}</p>
              </div>
              <div className="rounded-xl border border-stadium-border bg-stadium-deep p-3">
                <p className="text-[11px] text-slate-400">Verified Photos</p>
                <p className="font-display text-xl font-bold text-white">
                  {iplValidation.withVerifiedPhoto} ({iplValidation.photoCoveragePercent}%)
                </p>
              </div>
              <div className="rounded-xl border border-stadium-border bg-stadium-deep p-3">
                <p className="text-[11px] text-slate-400">Avatar Fallbacks</p>
                <p className="font-display text-xl font-bold text-sky-300">{iplValidation.avatarFallbackCount}</p>
              </div>
              <div className="rounded-xl border border-stadium-border bg-stadium-deep p-3">
                <p className="text-[11px] text-slate-400">Active / Retired</p>
                <p className="font-display text-xl font-bold text-white">
                  {iplValidation.activeCount} / {iplValidation.retiredHistoricalCount}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-stadium-border bg-stadium-deep/80 p-3 text-xs space-y-1">
              <p className="font-semibold text-gold-300 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" /> Null-Preserved Missing Fields (Zero Fabricated Data)
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {Object.entries(iplValidation.missingFieldCounts).map(([k, v]) => (
                  <Badge key={k} variant="slate">
                    {k}: {v} null
                  </Badge>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setIplModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="pitch"
                disabled={iplRecords.length === 0}
                loading={importingIplDataset}
                onClick={() => void handleConfirmIplBulkImport()}
              >
                Import {iplRecords.length} Unique Players
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add / Edit Player Modal */}
      <Modal
        open={addModalOpen}
        onOpenChange={setAddModalOpen}
        title={editingPlayer ? `Edit ${editingPlayer.player_name}` : 'Add Player'}
      >
        <form onSubmit={handleSavePlayer} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input label="Player ID" value={extId} onChange={(e) => setExtId(e.target.value)} required />
            <Input label="Player Name" value={name} onChange={(e) => setName(e.target.value)} required />
            <Input label="Nationality" value={nationality} onChange={(e) => setNationality(e.target.value)} required />
            <Input label="Age" type="number" value={age} onChange={(e) => setAge(e.target.value)} />
            <SelectField
              label="Role"
              value={role}
              onChange={(e) => setRole(e.target.value as PlayerRole)}
              options={[
                { value: 'batter', label: 'Batter' },
                { value: 'bowler', label: 'Bowler' },
                { value: 'all-rounder', label: 'All-Rounder' },
                { value: 'wicketkeeper', label: 'Wicketkeeper' },
              ]}
            />
            <Input label="Category" value={category} onChange={(e) => setCategory(e.target.value)} />
            <Input
              label="Previous IPL Team"
              value={previousTeam}
              onChange={(e) => setPreviousTeam(e.target.value)}
            />
            <SelectField
              label="Status"
              value={activeStatus}
              onChange={(e) => setActiveStatus(e.target.value as PlayerActiveStatus)}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'retired', label: 'Retired' },
                { value: 'historical', label: 'Historical' },
              ]}
            />
            <Input
              label="Base Price"
              type="number"
              min={auction.min_base_price}
              value={basePrice}
              onChange={(e) => setBasePrice(e.target.value)}
              required
            />
            <Input label="Photo URL" value={photoUrl} onChange={(e) => setPhotoUrl(e.target.value)} />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-stadium-border bg-stadium-deep px-3.5 py-2 text-xs font-semibold text-slate-200">
            <Upload className="h-4 w-4 text-gold-400" />
            <span>{photoFile ? photoFile.name : 'Upload Player Photograph'}</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
            />
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAddModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save Player
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
