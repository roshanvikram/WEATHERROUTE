export default function Logo({ light = false, className = '' }: { light?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden>
        <defs>
          <linearGradient id="wr-logo" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#4f6bff" /><stop offset="1" stopColor="#8b5cff" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill="url(#wr-logo)" />
        <path d="M7 22c4-1 5-8 9-9s5 5 9 3" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="7" cy="22" r="2.6" fill="#3fd8c0" />
        <circle cx="25" cy="16" r="2.6" fill="#fff" />
      </svg>
      <span className={`font-display text-[18px] font-extrabold tracking-tight ${light ? 'text-white' : 'text-ink'}`}>
        Weather<span className={light ? 'text-[#a9b4ff]' : 'text-[#4f6bff]'}>Route</span>
      </span>
    </span>
  )
}
