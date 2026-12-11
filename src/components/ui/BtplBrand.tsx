import { Trophy } from 'lucide-react'
import { Link } from 'react-router-dom'

export function BtplBrand({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2.5 group">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-gold-400 via-gold-500 to-amber-700 text-stadium-navy shadow-gold-glow transition-transform group-hover:scale-105">
        <Trophy className="h-5 w-5" />
      </div>
      <div className="leading-tight">
        <span className="font-display text-lg font-bold tracking-wider text-white">BTPL</span>
        <span className="block text-[10px] font-semibold uppercase tracking-[0.2em] text-gold-400">
          Cricket Auction
        </span>
      </div>
    </Link>
  )
}
