import { useEffect, useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { useAuctionRoom } from './AuctionRoomShell'
import { fetchAuditLogs } from '@/services/auctionService'
import type { AuditLog } from '@/types/database'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { BtplLoader } from '@/components/ui/BtplLoader'

export function AuditHistoryPage() {
  const { snapshot, isAdmin } = useAuctionRoom()
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!isAdmin) {
      setLoading(false)
      return
    }
    fetchAuditLogs(snapshot.auction.id)
      .then(setLogs)
      .finally(() => setLoading(false))
  }, [snapshot.auction.id, isAdmin])

  if (!isAdmin) {
    return (
      <Card>
        <p className="text-sm text-slate-400">Audit logs are restricted to the auction administrator.</p>
      </Card>
    )
  }

  return (
    <Card className="space-y-4">
      <CardHeader>
        <div>
          <CardTitle>Security & Administrative Audit Logs</CardTitle>
          <CardDescription>Server-recorded administrative operations and blocked security attempts.</CardDescription>
        </div>
        <ShieldAlert className="h-6 w-6 text-gold-400" />
      </CardHeader>

      {loading ? (
        <BtplLoader mode="inline" label="Loading audit trail..." />
      ) : logs.length === 0 ? (
        <p className="text-sm text-slate-400">No audit logs recorded.</p>
      ) : (
        <div className="space-y-2">
          {logs.map((log) => (
            <div
              key={log.id}
              className="flex flex-col gap-1.5 rounded-xl border border-stadium-border bg-stadium-deep/80 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-2">
                <Badge
                  variant={log.severity === 'security' ? 'crimson' : log.severity === 'warning' ? 'gold' : 'slate'}
                >
                  {log.severity.toUpperCase()}
                </Badge>
                <span className="font-mono font-semibold text-white">{log.action}</span>
              </div>
              <span className="text-slate-400">{new Date(log.created_at).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
