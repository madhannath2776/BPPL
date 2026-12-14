import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RotateCcw, Settings, Trash2 } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import {
  cancelAuction,
  deleteAuctionRoom,
  resetAuctionRoom,
  updateFinancialRules,
} from '@/services/auctionService'
import { useLoading } from '@/contexts/LoadingContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input, Textarea } from '@/components/ui/Input'
import { SelectField } from '@/components/ui/Select'
import { formatCurrency } from '@/utils/currency'
import {
  ALLOWED_BID_INCREMENTS,
  normalizeAllowedIncrement,
  type AllowedBidIncrement,
} from '@/utils/auctionRules'

export function AuctionSettingsPage() {
  const { snapshot, isAdmin, resync } = useAuctionRoom()
  const { notify } = useToast()
  const { runWithLoading } = useLoading()
  const navigate = useNavigate()
  const { auction } = snapshot

  const [auctionName, setAuctionName] = useState(auction.auction_name)
  const [description, setDescription] = useState(auction.description ?? '')
  const [visibility, setVisibility] = useState(auction.visibility)
  const [currency, setCurrency] = useState(auction.currency)
  const [initialPurse, setInitialPurse] = useState(auction.initial_purse)
  const [minIncrement, setMinIncrement] = useState<AllowedBidIncrement>(
    normalizeAllowedIncrement(auction.minimum_increment)
  )
  const [minBasePrice, setMinBasePrice] = useState(auction.min_base_price)
  const [maxBasePrice, setMaxBasePrice] = useState(
    auction.max_base_price !== null ? String(auction.max_base_price) : ''
  )
  const [squadMinimum, setSquadMinimum] = useState(auction.squad_minimum)
  const [squadMaximum, setSquadMaximum] = useState(auction.squad_maximum)
  const [overseasLimit, setOverseasLimit] = useState(
    auction.overseas_limit !== null ? String(auction.overseas_limit) : ''
  )
  const [homeCountry, setHomeCountry] = useState(auction.home_country)
  const [bidTimerSeconds, setBidTimerSeconds] = useState(auction.bid_timer_seconds)
  const [extSeconds, setExtSeconds] = useState(auction.timer_extension_seconds)
  const [extThreshold, setExtThreshold] = useState(auction.timer_extension_threshold_seconds)
  const [allowSpectators, setAllowSpectators] = useState(auction.allow_spectators)
  const [allowMultiOwner, setAllowMultiOwner] = useState(auction.allow_multiple_owners_per_team)
  const [retentionEnabled, setRetentionEnabled] = useState(auction.retention_enabled)
  const [maxRetained, setMaxRetained] = useState(auction.max_retained_players)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setAuctionName(auction.auction_name)
    setDescription(auction.description ?? '')
    setVisibility(auction.visibility)
    setCurrency(auction.currency)
    setInitialPurse(auction.initial_purse)
    setMinIncrement(normalizeAllowedIncrement(auction.minimum_increment))
    setMinBasePrice(auction.min_base_price)
    setMaxBasePrice(auction.max_base_price !== null ? String(auction.max_base_price) : '')
    setSquadMinimum(auction.squad_minimum)
    setSquadMaximum(auction.squad_maximum)
    setOverseasLimit(auction.overseas_limit !== null ? String(auction.overseas_limit) : '')
    setHomeCountry(auction.home_country)
    setBidTimerSeconds(auction.bid_timer_seconds)
    setExtSeconds(auction.timer_extension_seconds)
    setExtThreshold(auction.timer_extension_threshold_seconds)
    setAllowSpectators(auction.allow_spectators)
    setAllowMultiOwner(auction.allow_multiple_owners_per_team)
    setRetentionEnabled(auction.retention_enabled)
    setMaxRetained(auction.max_retained_players)
  }, [auction])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await runWithLoading('Updating financial rules & syncing teams...', async () => {
        await updateFinancialRules(auction.id, {
          auction_name: auctionName.trim(),
          description: description.trim(),
          visibility,
          currency,
          initial_purse: initialPurse,
          minimum_increment: minIncrement,
          min_base_price: minBasePrice,
          max_base_price: maxBasePrice.trim() ? Number(maxBasePrice) : null,
          squad_minimum: squadMinimum,
          squad_maximum: squadMaximum,
          overseas_limit: overseasLimit.trim() !== '' ? Number(overseasLimit) : null,
          home_country: homeCountry.trim() || 'India',
          bid_timer_seconds: bidTimerSeconds,
          timer_extension_seconds: extSeconds,
          timer_extension_threshold_seconds: extThreshold,
          allow_spectators: allowSpectators,
          allow_multiple_owners_per_team: allowMultiOwner,
          retention_enabled: retentionEnabled,
          max_retained_players: retentionEnabled ? maxRetained : 0,
        })
        await resync()
      })
      notify({
        title: 'Financial & auction rules updated',
        description: `All teams synced to ${formatCurrency(initialPurse, currency)} purse.`,
        variant: 'success',
      })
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
    <Card className="mx-auto max-w-4xl space-y-6">
      <CardHeader>
        <div>
          <CardTitle>Financial Rules &amp; Auction Settings</CardTitle>
          <CardDescription>
            Changes to purse, bid increment, and squad limits sync immediately to all teams and the live auction.
          </CardDescription>
        </div>
        <Settings className="h-6 w-6 text-gold-400" />
      </CardHeader>

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
              onChange={(e) => setInitialPurse(Number(e.target.value))}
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
                    onClick={() => setInitialPurse(preset.val)}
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
              Minimum Bid Increment (₹10 L / ₹25 L Only)
            </span>
            <div className="grid grid-cols-2 gap-2">
              {ALLOWED_BID_INCREMENTS.map((incVal) => (
                <button
                  key={incVal}
                  type="button"
                  onClick={() => setMinIncrement(incVal)}
                  className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors ${
                    minIncrement === incVal
                      ? 'border-gold-400 bg-gold-500/20 text-gold-300'
                      : 'border-stadium-border bg-stadium-deep text-slate-300 hover:border-gold-400/50'
                  }`}
                >
                  {incVal === 1_000_000 ? '₹10 Lakhs' : '₹25 Lakhs'}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-400">
              Active minimum step: {formatCurrency(minIncrement, currency)}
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
            onChange={(e) => setSquadMaximum(Number(e.target.value))}
          />
          <Input
            label="Max Overseas Players"
            type="number"
            min={0}
            value={overseasLimit}
            onChange={(e) => setOverseasLimit(e.target.value)}
          />
          <Input
            label="Home Country"
            value={homeCountry}
            onChange={(e) => setHomeCountry(e.target.value)}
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
            Save Financial &amp; Room Settings
          </Button>
        </div>
      </form>
    </Card>
  )
}
