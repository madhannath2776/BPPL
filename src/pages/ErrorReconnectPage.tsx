import { Link } from 'react-router-dom'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { AppLayout } from '@/layouts/AppLayout'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'

export function ErrorReconnectPage({
  title = 'Connection Interrupted',
  message = 'We lost connection to the auction room or could not verify access.',
  onRetry,
}: {
  title?: string
  message?: string
  onRetry?: () => void
}) {
  return (
    <AppLayout>
      <div className="mx-auto max-w-lg py-12">
        <Card className="text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-crimson-500/15 text-crimson-400">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white">{title}</h1>
          <p className="text-sm text-slate-400">{message}</p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {onRetry && (
              <Button onClick={onRetry}>
                <RefreshCw className="h-4 w-4" />
                Reconnect & Resync
              </Button>
            )}
            <Link to="/dashboard">
              <Button variant="secondary">Return to Dashboard</Button>
            </Link>
          </div>
        </Card>
      </div>
    </AppLayout>
  )
}
