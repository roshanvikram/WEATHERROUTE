import { useEffect, useRef } from 'react'

/**
 * Decorative animated wind field: particles advected through a smooth, time-varying
 * flow field leave fading trails, like a live wind map. Pure decoration (aria-hidden);
 * it never represents real weather data.
 */
type Props = { theme?: 'dark' | 'light'; density?: number; className?: string }

const PALETTE = {
  dark: { fade: 0.06, colors: ['#38bdf8', '#38bdf8', '#3fd8c0', '#67e8f9'], alpha: 0.32 },
  light: { fade: 0.08, colors: ['#257de0', '#0ea5e9', '#00b894'], alpha: 0.22 },
}

export default function WeatherField({ theme = 'dark', density = 1, className = '' }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const pal = PALETTE[theme]
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let w = 0, h = 0, raf = 0, t = 0, running = true
    type P = { x: number; y: number; age: number; life: number; c: string; s: number }
    let ps: P[] = []

    const spawn = (p?: P): P => {
      const n = p ?? ({} as P)
      n.x = Math.random() * w; n.y = Math.random() * h; n.age = 0
      n.life = 80 + Math.random() * 160
      n.c = pal.colors[(Math.random() * pal.colors.length) | 0]
      n.s = 0.6 + Math.random() * 0.9
      return n
    }
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const r = canvas.getBoundingClientRect()
      w = r.width; h = r.height
      canvas.width = Math.max(1, w * dpr); canvas.height = Math.max(1, h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const count = Math.round(Math.min(900, (w * h) / 2600) * density)
      ps = Array.from({ length: count }, () => spawn())
    }
    // Smooth pseudo-noise flow field (sum of sines) -> angle.
    const angle = (x: number, y: number) => {
      const a = Math.sin(x * 0.0021 + t * 0.6) + Math.cos(y * 0.0027 - t * 0.4)
      const b = Math.sin((x + y) * 0.0013 + t * 0.25) * 0.8
      return (a + b) * 0.9 - 0.35
    }
    const step = () => {
      // Fade previous frame towards transparent so layers underneath stay visible.
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = `rgba(0,0,0,${pal.fade})`
      ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'source-over'
      ctx.lineWidth = 1.1
      ctx.lineCap = 'round'
      for (const p of ps) {
        const a = angle(p.x, p.y)
        const nx = p.x + Math.cos(a) * 1.6 * p.s
        const ny = p.y + Math.sin(a) * 1.6 * p.s
        const life = p.age / p.life
        ctx.globalAlpha = pal.alpha * Math.sin(Math.PI * Math.min(1, life))
        ctx.strokeStyle = p.c
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(nx, ny); ctx.stroke()
        p.x = nx; p.y = ny; p.age++
        if (p.age > p.life || p.x < -10 || p.x > w + 10 || p.y < -10 || p.y > h + 10) spawn(p)
      }
      ctx.globalAlpha = 1
      t += 0.0035
    }
    const loop = () => { if (running) step(); raf = requestAnimationFrame(loop) }
    const onVis = () => { running = !document.hidden }

    resize()
    if (reduce) { for (let i = 0; i < 160; i++) step() } else loop()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    document.addEventListener('visibilitychange', onVis)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', onVis) }
  }, [theme, density])

  return <canvas ref={ref} aria-hidden className={`pointer-events-none absolute inset-0 h-full w-full ${className}`} />
}

/** Layered backdrop: drifting colour glows, masked grid, wind field, orbit and markers. */
export function Backdrop({ theme = 'dark' }: { theme?: 'dark' | 'light' }) {
  const dark = theme === 'dark'
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className={`absolute -left-40 top-[-10%] h-[620px] w-[620px] rounded-full blur-[120px] animate-drift-a ${dark ? 'bg-[#0284c7]/30' : 'bg-[#257de0]/12'}`} />
      <div className={`absolute right-[-10%] top-[20%] h-[560px] w-[560px] rounded-full blur-[130px] animate-drift-b ${dark ? 'bg-[#0e7490]/28' : 'bg-[#22d3ee]/10'}`} />
      <div className={`absolute bottom-[-20%] left-[30%] h-[520px] w-[520px] rounded-full blur-[130px] animate-drift-c ${dark ? 'bg-[#00b894]/16' : 'bg-[#00b894]/8'}`} />
      <div className={`absolute inset-0 ${dark ? 'bg-grid-dark' : 'bg-grid-light'} [mask-image:radial-gradient(ellipse_75%_65%_at_50%_40%,black,transparent)]`} />
      <WeatherField theme={theme} density={dark ? 0.7 : 0.5} />
      {dark && (
        <>
          <div className="absolute right-[12%] top-[14%] h-56 w-56 rounded-full border border-dashed border-white/15 animate-spin-slow">
            <span className="absolute -top-1.5 left-1/2 h-3 w-3 rounded-full bg-white/40" />
          </div>
          <span className="absolute left-[46%] top-[22%] text-3xl font-thin text-white/20 animate-float">×</span>
          <span className="absolute bottom-[14%] right-[30%] text-2xl font-thin text-white/20 animate-float [animation-delay:1.5s]">×</span>
          <div className="absolute left-[3%] top-[44%] grid grid-cols-5 gap-4 opacity-30">
            {Array.from({ length: 25 }, (_, i) => <span key={i} className="h-1 w-1 rounded-full bg-white/60" />)}
          </div>
        </>
      )}
    </div>
  )
}
