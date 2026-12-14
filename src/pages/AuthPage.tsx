import React, { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { AppLayout } from '@/layouts/AppLayout'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'

export function AuthPage() {
  const { signIn, signUp, configured } = useAuth()
  const { notify } = useToast()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const redirectTo = searchParams.get('redirect') || '/dashboard'

  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      if (mode === 'login') {
        await signIn(email.trim(), password)
        notify({ title: 'Welcome back to BTPL', variant: 'success' })
        navigate(redirectTo)
      } else {
        const res = await signUp(email.trim(), password, displayName.trim() || 'Participant')
        if (res.needsEmailVerification) {
          notify({
            title: 'Check your email',
            description: 'Verify your account link before signing in.',
            variant: 'info',
          })
          setMode('login')
        } else {
          notify({ title: 'Account created', variant: 'success' })
          navigate(redirectTo)
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppLayout>
      <div className="mx-auto max-w-md py-8">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{mode === 'login' ? 'Sign In to BTPL' : 'Create BTPL Account'}</CardTitle>
              <CardDescription>
                Authenticate securely to host auctions, manage franchises, or join as a spectator.
              </CardDescription>
            </div>
            <ShieldCheck className="h-6 w-6 text-gold-400" />
          </CardHeader>

          {!configured && (
            <div className="mb-4 rounded-xl border border-gold-500/40 bg-gold-500/10 p-3 text-xs text-gold-300">
              Supabase environment variables are not configured yet. Set `VITE_SUPABASE_URL` and
              `VITE_SUPABASE_ANON_KEY` in `.env.local`.
            </div>
          )}

          <div className="mb-5 grid grid-cols-2 gap-2 rounded-xl bg-stadium-deep p-1">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                mode === 'login' ? 'bg-gold-500 text-stadium-navy' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                mode === 'register' ? 'bg-gold-500 text-stadium-navy' : 'text-slate-400 hover:text-white'
              }`}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <Input
                label="Display Name"
                placeholder="e.g., Arjun Mehta"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
            )}
            <Input
              label="Email Address"
              type="email"
              placeholder="owner@franchise.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Input
              label="Password"
              type="password"
              placeholder="Minimum 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              required
            />
            {error && <p className="rounded-xl bg-crimson-500/15 p-3 text-xs text-crimson-400">{error}</p>}
            <Button type="submit" soundEffect="confirm" className="w-full" loading={submitting} disabled={!configured}>
              {mode === 'login' ? 'Sign In' : 'Create Account'}
            </Button>
          </form>
        </Card>
      </div>
    </AppLayout>
  )
}
