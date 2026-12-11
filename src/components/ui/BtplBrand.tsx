import { Link } from 'react-router-dom'

export function BtplBrand({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2.5 group">
      <div className="h-10 w-10 overflow-hidden rounded-xl border border-gold-400/50 bg-black shadow-gold-glow transition-transform group-hover:scale-105">
        <img
          src="/assets/media/bppl_logo.jpg"
          alt="BPPL Cricket Logo"
          className="h-full w-full object-cover"
        />
      </div>
      <div className="leading-tight">
        <span className="font-display text-lg font-bold tracking-wider text-white">BPPL</span>
        <span className="block text-[10px] font-semibold uppercase tracking-[0.2em] text-gold-400">
          Cricket Auction
        </span>
      </div>
    </Link>
  )
}
