import React, { useEffect, useState } from 'react'
import { UserCheck } from 'lucide-react'
import { AppLayout } from '@/layouts/AppLayout'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { getSupabaseClient } from '@/lib/supabase'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'

export function ProfilePage() {
  const { user, profile, refreshProfile } = useAuth()
  const { notify } = useToast()

  const [displayName, setDisplayName] = useState('')
  const [avatarUrl, setAvatarUrl] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name)
      setAvatarUrl(profile.avatar_url ?? '')
    }
  }, [profile])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return
    setSaving(true)
    try {
      const supabase = getSupabaseClient()
      const { error } = await supabase
        .from('profiles')
        .update({
          display_name: displayName.trim() || 'Participant',
          avatar_url: avatarUrl.trim() || null,
        })
        .eq('id', user.id)
      if (error) throw error
      await refreshProfile()
      notify({ title: 'Profile updated', variant: 'success' })
    } catch (err) {
      notify({
        title: 'Failed to update profile',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <AppLayout>
      <div className="mx-auto max-w-xl py-4">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>User Profile</CardTitle>
              <CardDescription>Manage how your name appears to hosts and franchise owners in lobbies.</CardDescription>
            </div>
            <UserCheck className="h-6 w-6 text-gold-400" />
          </CardHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <Input label="Email" value={user?.email ?? ''} disabled />
            <Input
              label="Display Name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
            <Input
              label="Avatar URL (Optional)"
              placeholder="https://..."
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
            />
            <Button type="submit" loading={saving}>
              Save Profile
            </Button>
          </form>
        </Card>
      </div>
    </AppLayout>
  )
}
