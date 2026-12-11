import { Play, Settings, ShieldCheck, Volume2 } from 'lucide-react'
import { AppLayout } from '@/layouts/AppLayout'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { SoundControls } from '@/components/ui/SoundControls'
import { Button } from '@/components/ui/Button'
import { isSupabaseConfigured } from '@/lib/supabase'
import { Badge } from '@/components/ui/Badge'
import { soundEngine, type SoundEffect } from '@/utils/audio'

const SOUND_PREVIEWS: Array<{ effect: SoundEffect; label: string }> = [
  { effect: 'stadium', label: 'Stadium Crowd' },
  { effect: 'playerIntro', label: 'Player Intro' },
  { effect: 'bidAccepted', label: 'Bid Accepted' },
  { effect: 'countdownTick', label: 'Countdown Tick' },
  { effect: 'countdownFinal', label: 'Final 3s Alert' },
  { effect: 'cheer', label: 'Cheer Burst' },
  { effect: 'sold', label: 'SOLD Fanfare' },
  { effect: 'unsold', label: 'UNSOLD Thud' },
  { effect: 'retention', label: 'Team Retention' },
]

export function AdminSettingsPage() {
  return (
    <AppLayout>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center gap-3">
          <Settings className="h-7 w-7 text-gold-400" />
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Platform & Audio Settings</h1>
            <p className="text-sm text-slate-400">Configure client sound preferences and preview stadium effects.</p>
          </div>
        </div>

        <Card className="space-y-4">
          <CardHeader>
            <div>
              <CardTitle>Stadium Audio Effects</CardTitle>
              <CardDescription>
                Toggle mute, volume, continuous stadium crowd ambience, or preview individual cues.
              </CardDescription>
            </div>
            <Volume2 className="h-5 w-5 text-gold-400" />
          </CardHeader>
          <SoundControls />
          <div className="flex flex-wrap gap-2 pt-1">
            {SOUND_PREVIEWS.map((item) => (
              <Button
                key={item.effect}
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (soundEngine.isMuted()) soundEngine.setMuted(false)
                  soundEngine.play(item.effect)
                }}
              >
                <Play className="h-3.5 w-3.5 text-gold-400" />
                {item.label}
              </Button>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Backend & Security Status</CardTitle>
              <CardDescription>
                All bids, purses, and squad mutations are enforced server-side via Supabase PostgreSQL RPCs & RLS.
              </CardDescription>
            </div>
            <ShieldCheck className="h-5 w-5 text-pitch-400" />
          </CardHeader>
          <div className="flex flex-wrap gap-2">
            <Badge variant={isSupabaseConfigured ? 'pitch' : 'crimson'}>
              Supabase Client: {isSupabaseConfigured ? 'Configured' : 'Missing Env Vars'}
            </Badge>
            <Badge variant="gold">Service Role Key in Browser: Never Exposed</Badge>
          </div>
        </Card>
      </div>
    </AppLayout>
  )
}
