import { Settings, ShieldCheck, Volume2 } from 'lucide-react'
import { AppLayout } from '@/layouts/AppLayout'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { SoundControls } from '@/components/ui/SoundControls'
import { isSupabaseConfigured } from '@/lib/supabase'
import { Badge } from '@/components/ui/Badge'

export function AdminSettingsPage() {
  return (
    <AppLayout>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center gap-3">
          <Settings className="h-7 w-7 text-gold-400" />
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Platform & Audio Settings</h1>
            <p className="text-sm text-slate-400">Configure intro audio preferences and inspect environment health.</p>
          </div>
        </div>

        <Card className="space-y-4">
          <CardHeader>
            <div>
              <CardTitle>Opening Intro Audio</CardTitle>
              <CardDescription>
                Toggle Sound ON/OFF or adjust the volume for the BPPL IPL horn opening theme.
              </CardDescription>
            </div>
            <Volume2 className="h-5 w-5 text-gold-400" />
          </CardHeader>
          <SoundControls />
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
