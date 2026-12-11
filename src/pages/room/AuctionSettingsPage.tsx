import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RotateCcw, Settings, Trash2 } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import { cancelAuction, deleteAuctionRoom, resetAuctionRoom, updateAuctionSettings } from '@/services/auctionService'
import { useLoading } from '@/contexts/LoadingContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input, Textarea } from '@/components/ui/Input'
import { SelectField } from '@/components/ui/Select'

export function AuctionSettingsPage() {
  const { snapshot, isAdmin, resync } = useAuctionRoom()
  const { notify } = useToast()
  const { runWithLoading } = useLoading()
  const navigate = useNavigate()
  const { auction } = snapshot

  const [auctionName, setAuctionName] = useState(auction.auction_name)
  const [description, setDescription] = useState(auction.description ?? '')
  const [visibility, setVisibility] = useState(auction.visibility)
  const [minIncrement, setMinIncrement] = useState(auction.minimum_increment)
  const [bidTimerSeconds, setBidTimerSeconds] = useState(auction.bid_timer_seconds)
  const [extSeconds, setExtSeconds] = useState(auction.timer_extension_seconds)
  const [extThreshold, setExtThreshold] = useState(auction.timer_extension_threshold_seconds)
  const [allowSpectators, setAllowSpectators] = useState(auction.allow_spectators)
  const [allowMultiOwner, setAllowMultiOwner] = useState(auction.allow_multiple_owners_per_team)
  const [retentionEnabled, setRetentionEnabled] = useState(auction.retention_enabled)
  const [maxRetained, setMaxRetained] = useState(auction.max_retained_players)
  const [saving, setSaving] = useState(false)

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await updateAuctionSettings(auction.id, {
        auction_name: auctionName.trim(),
        description: description.trim(),
        visibility,
        minimum_increment: minIncrement,
        bid_timer_seconds: bidTimerSeconds,
        timer_extension_seconds: extSeconds,
        timer_extension_threshold_seconds: extThreshold,
        allow_spectators: allowSpectators,
        allow_multiple_owners_per_team: allowMultiOwner,
        retention_enabled: retentionEnabled,
        max_retained_players: retentionEnabled ? maxRetained : 0,
        rtm_enabled: false,
      })
      await resync()
      notify({ title: 'Auction settings saved', variant: 'success' })
    } catch (err) {
      notify({
        title: 'Failed to save settings',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleCancelAuction = async () => {
    try {
      await cancelAuction(auction.id)
      await resync()
      notify({ title: 'Auction cancelled', variant: 'info' })
    } catch (err) {
      notify({
        title: 'Failed to cancel auction',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    }
  }

  const handleResetAuction = async () => {
    if (!window.confirm('Reset this auction completely? All previous bids, squads, retention marks, auction history, and team-owner allocations will be wiped, and all team purses & players restored to fresh state.')) {
      return
    }
    try {
      await runWithLoading('Resetting auction room completely...', async () => {
        await resetAuctionRoom(auction.id)
        await resync()
      })
      notify({ title: 'Auction reset to brand new state', variant: 'success' })
      navigate(`/auctions/${auction.id}/lobby`)
    } catch (err) {
      notify({
        title: 'Failed to reset auction',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    }
  }

  const handleDeleteAuction = async () => {
    if (!window.confirm('Delete this auction room permanently? Player master catalogue and logins remain safe.')) {
      return
    }
    try {
      await runWithLoading('Deleting auction room...', async () => {
        await deleteAuctionRoom(auction.id)
      })
      notify({ title: 'Auction room deleted', variant: 'info' })
      navigate('/dashboard')
    } catch (err) {
      notify({
        title: 'Failed to delete auction',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    }
  }

  if (!isAdmin) {
    return (
      <Card>
        <p className="text-sm text-slate-400">Only the auction administrator can modify auction settings.</p>
      </Card>
    )
  }

  return (
    <Card className="mx-auto max-w-3xl space-y-6">
      <CardHeader>
        <div>
          <CardTitle>Auction Rules & Settings</CardTitle>
          <CardDescription>Adjust room configuration, timer behavior, and optional retention/RTM rules.</CardDescription>
        </div>
        <Settings className="h-6 w-6 text-gold-400" />
      </CardHeader>

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Auction Name" value={auctionName} onChange={(e) => setAuctionName(e.target.value)} required />
          <SelectField
            label="Visibility"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
            options={[
              { value: 'private', label: 'Private' },
              { value: 'public', label: 'Public' },
            ]}
          />
          <Input
            label="Minimum Bid Increment"
            type="number"
            min={100}
            value={minIncrement}
            onChange={(e) => setMinIncrement(Number(e.target.value))}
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
            value={extSeconds}
            onChange={(e) => setExtSeconds(Number(e.target.value))}
          />
          <Input
            label="Extension Trigger Window (Seconds)"
            type="number"
            min={0}
            max={60}
            value={extThreshold}
            onChange={(e) => setExtThreshold(Number(e.target.value))}
          />
        </div>

        <Textarea label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex items-center justify-between rounded-xl border border-stadium-border bg-stadium-deep p-3 text-sm">
            <span>Allow Spectators</span>
            <input
              type="checkbox"
              checked={allowSpectators}
              onChange={(e) => setAllowSpectators(e.target.checked)}
              className="h-4 w-4 accent-amber-400"
            />
          </label>
          <label className="flex items-center justify-between rounded-xl border border-stadium-border bg-stadium-deep p-3 text-sm">
            <span>Multiple Owners per Team</span>
            <input
              type="checkbox"
              checked={allowMultiOwner}
              onChange={(e) => setAllowMultiOwner(e.target.checked)}
              className="h-4 w-4 accent-amber-400"
            />
          </label>
          <label className="flex items-center justify-between rounded-xl border border-stadium-border bg-stadium-deep p-3 text-sm">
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
              label="Max Retained Players"
              type="number"
              min={1}
              max={15}
              value={maxRetained}
              onChange={(e) => setMaxRetained(Number(e.target.value))}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={() => void handleResetAuction()}>
              <RotateCcw className="h-4 w-4" />
              Reset Auction
            </Button>
            {auction.status !== 'cancelled' && auction.status !== 'completed' && (
              <Button type="button" variant="danger" onClick={() => void handleCancelAuction()}>
                Cancel Auction
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={() => void handleDeleteAuction()} className="text-crimson-400">
              <Trash2 className="h-4 w-4" />
              Delete Room
            </Button>
          </div>
          <Button type="submit" loading={saving}>
            Save Settings
          </Button>
        </div>
      </form>
    </Card>
  )
}
