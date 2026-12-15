import { Loader2, MapPin } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { api } from '../lib/api'
import type { Place } from '../lib/types'

interface Props {
  label: string
  value: Place | null
  onChange: (p: Place | null) => void
  placeholder?: string
  error?: string
  icon?: React.ReactNode
}

export default function LocationInput({ label, value, onChange, placeholder, error, icon }: Props) {
  const id = useId()
  const [text, setText] = useState(value?.label ?? '')
  const [results, setResults] = useState<Place[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => { setText(value?.label ?? '') }, [value])

  useEffect(() => {
    const q = text.trim()
    if (q.length < 2 || q === value?.label) { setResults([]); return }
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      setLoading(true)
      setFetchError(null)
      api.geocode(q, ctrl.signal)
        .then((r) => { setResults(r.results); setActive(0); setOpen(true) })
        .catch((e: Error) => { if (e.name !== 'AbortError') setFetchError(e.message) })
        .finally(() => setLoading(false))
    }, 250)
    return () => { clearTimeout(t); ctrl.abort() }
  }, [text, value?.label])

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const choose = (p: Place) => { onChange(p); setText(p.label); setOpen(false) }

  return (
    <div ref={wrap} className="relative">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink">{label}</label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-soft">{icon ?? <MapPin size={17} />}</span>
        <input id={id} className={`input pl-10 ${error ? '!border-[#dc3c3d]' : ''}`} value={text} placeholder={placeholder}
          autoComplete="off" role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-invalid={!!error}
          onChange={(e) => { setText(e.target.value); if (value) onChange(null) }}
          onFocus={() => results.length && setOpen(true)}
          onKeyDown={(e) => {
            if (!open || !results.length) return
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
            if (e.key === 'Enter') { e.preventDefault(); choose(results[active]) }
            if (e.key === 'Escape') setOpen(false)
          }} />
        {loading && <Loader2 size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 animate-spin text-ink-soft" />}
      </div>
      {(error || fetchError) && <p className="mt-1.5 text-[13px] text-[#b02021]">{error ?? fetchError}</p>}
      {open && (
        <ul id={`${id}-list`} role="listbox" className="absolute z-20 mt-1.5 max-h-72 w-full overflow-auto rounded-xl border border-line bg-white p-1 shadow-[var(--shadow-float)]">
          {results.length === 0 && <li className="px-3 py-2.5 text-sm text-ink-soft">No matching places.</li>}
          {results.map((p, i) => (
            <li key={`${p.label}-${i}`} role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); choose(p) }} onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm ${i === active ? 'bg-navy-50' : ''}`}>
              <MapPin size={15} className="shrink-0 text-ink-soft" />
              <span className="truncate">{p.label}</span>
              <span className="ml-auto shrink-0 text-[11px] text-ink-soft tabular">{p.latitude.toFixed(2)}, {p.longitude.toFixed(2)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
