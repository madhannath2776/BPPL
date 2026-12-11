import React, { useMemo, useState } from 'react'
import { Edit2, Plus, Trash2, Upload } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import {
  bulkAssignPlayerCategory,
  createSinglePlayerInAuction,
  importPlayersIntoAuction,
  removePlayerFromAuction,
  updatePlayerDetails,
} from '@/services/playerService'
import { backupOriginalCsv, uploadMediaFile } from '@/services/storageService'
import { CsvImportPanel } from '@/components/auction/CsvImportPanel'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { SelectField } from '@/components/ui/Select'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { formatCurrency } from '@/utils/currency'
import type { CsvParsedRow } from '@/types/auction'
import type { Player, PlayerRole } from '@/types/database'

export function PlayerCataloguePage() {
  const { snapshot, isAdmin, resync } = useAuctionRoom()
  const { user } = useAuth()
  const { notify } = useToast()
  const { auction, auctionPlayers } = snapshot

  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [bulkCategory, setBulkCategory] = useState('Marquee')
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null)

  // Form state for add/edit
  const [extId, setExtId] = useState('')
  const [name, setName] = useState('')
  const [nationality, setNationality] = useState('India')
  const [age, setAge] = useState('25')
  const [role, setRole] = useState<PlayerRole>('batter')
  const [category, setCategory] = useState('Marquee')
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return auctionPlayers.filter((ap) => {
      if (roleFilter !== 'all' && ap.player?.player_role !== roleFilter) return false
      if (statusFilter !== 'all' && ap.auction_status !== statusFilter) return false
      if (!q) return true
      return (
        ap.player?.player_name.toLowerCase().includes(q) ||
        ap.player?.external_player_id.toLowerCase().includes(q) ||
        (ap.player?.player_category ?? '').toLowerCase().includes(q)
      )
    })
  }, [auctionPlayers, search, roleFilter, statusFilter])

  const handleCsvImport = async (rows: CsvParsedRow[], rawFile: File) => {
    if (!user) return
    await backupOriginalCsv({ userId: user.id, auctionId: auction.id, file: rawFile })
    const res = await importPlayersIntoAuction({ auctionId: auction.id, userId: user.id, rows })
    await resync()
    notify({ title: `Imported ${res.importedCount} player(s)`, variant: 'success' })
  }

  const openNewModal = () => {
    setEditingPlayer(null)
    setExtId(`BTPL${auctionPlayers.length + 101}`)
    setName('')
    setNationality('India')
    setAge('25')
    setRole('batter')
    setCategory('Marquee')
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
            previous_team: null,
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

  return (
    <div className="space-y-6">
      {isAdmin && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>CSV Import & Export</CardTitle>
              <CardDescription>Upload player CSVs with validation, mapping, and Storage backup.</CardDescription>
            </div>
            <Button size="sm" onClick={openNewModal}>
              <Plus className="h-4 w-4" />
              Add Player
            </Button>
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
          <h2 className="font-display text-xl font-bold text-white">
            Player Catalogue ({filtered.length}/{auctionPlayers.length})
          </h2>
          {isAdmin && selectedIds.length > 0 && (
            <div className="flex items-center gap-2">
              <Input
                value={bulkCategory}
                onChange={(e) => setBulkCategory(e.target.value)}
                placeholder="Category"
                className="h-9 w-36"
              />
              <Button size="sm" variant="secondary" onClick={() => void handleBulkCategory()}>
                Assign ({selectedIds.length})
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input placeholder="Search name, ID, category..." value={search} onChange={(e) => setSearch(e.target.value)} />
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
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'available', label: 'Available' },
              { value: 'sold', label: 'Sold' },
              { value: 'unsold', label: 'Unsold' },
              { value: 'withdrawn', label: 'Withdrawn' },
            ]}
          />
        </div>

        <div className="overflow-x-auto rounded-2xl border border-stadium-border">
          <table className="w-full text-left text-xs">
            <thead className="bg-stadium-charcoal text-slate-300">
              <tr>
                {isAdmin && <th className="px-3 py-2.5">Sel</th>}
                <th className="px-3 py-2.5">Player</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5">Category</th>
                <th className="px-3 py-2.5">Base Price</th>
                <th className="px-3 py-2.5">Status</th>
                {isAdmin && <th className="px-3 py-2.5">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stadium-border/60">
              {filtered.map((ap) => {
                const p = ap.player
                if (!p) return null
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
                        <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-stadium-surface">
                          {p.photo_url ? (
                            <img src={p.photo_url} alt={p.player_name} className="h-full w-full object-cover" loading="lazy" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center font-display text-xs font-bold text-gold-300">
                              {p.player_name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                        </div>
                        <div>
                          <p className="font-semibold text-white">{p.player_name}</p>
                          <p className="text-[11px] text-slate-400">
                            {p.external_player_id} · {p.nationality}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 capitalize text-slate-200">{p.player_role}</td>
                    <td className="px-3 py-2.5 text-slate-300">{p.player_category || '—'}</td>
                    <td className="px-3 py-2.5 font-mono text-gold-300">
                      {formatCurrency(p.base_price, auction.currency)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge
                        variant={
                          ap.auction_status === 'sold'
                            ? 'pitch'
                            : ap.auction_status === 'unsold'
                            ? 'crimson'
                            : 'gold'
                        }
                      >
                        {ap.auction_status.toUpperCase()}
                      </Badge>
                    </td>
                    {isAdmin && (
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1">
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
      </Card>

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
