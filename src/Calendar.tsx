import { useEffect, useMemo, useState } from 'react'
import type { jsPDF as JsPdf } from 'jspdf'
import type { MisalEntry } from './router'

interface CalendarProps {
  entries: MisalEntry[]
  onNavigate: (url: string) => void
}

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
]

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

// Mapea el nombre del color litúrgico a clases de Tailwind para la barra de acento.
const COLOR_DOTS: Record<string, string> = {
  verde: 'bg-liturgico-verde',
  rojo: 'bg-liturgico-rojo',
  morado: 'bg-liturgico-morado',
  blanco: 'bg-liturgico-blanco border border-slate-300',
  negro: 'bg-liturgico-negro',
  rosa: 'bg-liturgico-rosa',
  azul: 'bg-liturgico-azul',
}

const DEFAULT_DOT = 'bg-liturgico-verde'

// Estilos por tiempo litúrgico: fondo de la celda (sólido), color de texto y
// muestra para la leyenda. Solo se usan colores litúrgicos; los tiempos que
// comparten color (Adviento/Cuaresma en morado y Navidad/Pascua en blanco) se
// diferencian con un borde.
const SEASON_STYLES: Record<string, { bg: string; text: string; border: string; swatch: string }> = {
  Adviento: { bg: 'bg-liturgico-morado', text: 'text-white', border: 'border-purple-900', swatch: 'bg-liturgico-morado' },
  Navidad: { bg: 'bg-liturgico-blanco', text: 'text-misal-ink', border: 'border-amber-400', swatch: 'bg-liturgico-blanco border-2 border-amber-400' },
  'Tiempo Ordinario': { bg: 'bg-liturgico-verde', text: 'text-white', border: 'border-green-900', swatch: 'bg-liturgico-verde' },
  Cuaresma: { bg: 'bg-liturgico-morado', text: 'text-white', border: 'border-purple-300', swatch: 'bg-liturgico-morado border-2 border-purple-300' },
  'Triduo Pascual': { bg: 'bg-liturgico-rojo', text: 'text-white', border: 'border-red-900', swatch: 'bg-liturgico-rojo' },
  Pascua: { bg: 'bg-liturgico-blanco', text: 'text-misal-ink', border: 'border-sky-300', swatch: 'bg-liturgico-blanco border-2 border-sky-300' },
}

// Colores RGB por tiempo litúrgico, para el degradado de abajo hacia arriba
// que destaca el color litúrgico sobre la imagen.
const SEASON_RGB: Record<string, string> = {
  Adviento: '74, 0, 136',
  Navidad: '255, 255, 255',
  'Tiempo Ordinario': '1, 64, 52',
  Cuaresma: '74, 0, 136',
  'Triduo Pascual': '89, 2, 18',
  Pascua: '255, 255, 255',
}

// Genera un PDF con una captura por mes (una página A4 horizontal por cada mes
// del calendario). Las capturas se hacen a ancho de escritorio para que se vean
// los badges de santos y actividades aunque se esté viendo en pantalla chica.
async function generateCalendarPdf(monthKeys: string[], filename: string): Promise<void> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
  ])

  const sections = monthKeys
    .map((key) => document.getElementById(`mes-${key}`))
    .filter((el): el is HTMLElement => el instanceof HTMLElement)

  if (sections.length === 0) {
    throw new Error('No hay meses para exportar')
  }

  // Ancho fijo tipo A4 horizontal; el alto de cada página se ajusta al
  // contenido del mes para no dejar franjas vacías arriba y abajo.
  const pageWidth = 297
  let pdf: JsPdf | null = null

  for (let i = 0; i < sections.length; i++) {
    const section = sections[i]
    const canvas = await html2canvas(section, {
      scale: 2,
      // Fondo blanco: la hoja no lleva color de fondo, pero sí se conservan
      // los colores litúrgicos de los días y los badges.
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      windowWidth: 1600,
      onclone: (doc) => {
        const cloned = doc.getElementById(section.id)
        if (cloned) {
          cloned.style.backgroundColor = '#ffffff'
          // Márgenes internos más estrechos para aprovechar toda la hoja.
          cloned.style.padding = '6px 10px'
          const heading = cloned.querySelector('h2')
          if (heading instanceof HTMLElement) {
            heading.style.marginBottom = '4px'
            heading.style.lineHeight = '1.1'
          }
          // html2canvas dibuja el texto ~2px más abajo que el navegador.
          // Compensamos moviendo el texto hacia arriba dentro de la etiqueta
          // sin cambiar su altura (menos padding arriba, más abajo).
          cloned.querySelectorAll<HTMLElement>('.calendar-label').forEach((label) => {
            label.style.paddingTop = '0px'
            label.style.paddingBottom = '5px'
          })
        }
      },
    })

    const pageHeight = (pageWidth * canvas.height) / canvas.width
    if (!pdf) {
      pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: [pageWidth, pageHeight],
      })
    } else {
      pdf.addPage([pageWidth, pageHeight], 'landscape')
    }
    pdf.addImage(
      canvas.toDataURL('image/jpeg', 0.95),
      'JPEG',
      0,
      0,
      pageWidth,
      pageHeight,
    )
  }

  pdf?.save(filename)
}

// Agrupa las entradas por año y mes (usando el número de mes de la carpeta).
function groupByMonth(entries: MisalEntry[]): Map<string, MisalEntry[]> {
  const groups = new Map<string, MisalEntry[]>()
  for (const e of entries) {
    if (!e.monthNumber) continue
    const key = `${e.year}-${e.monthNumber}`
    const list = groups.get(key) ?? []
    list.push(e)
    groups.set(key, list)
  }
  return groups
}

// Devuelve los años presentes en las entradas, ordenados.
function yearsOf(entries: MisalEntry[]): number[] {
  return [...new Set(entries.map((e) => Number(e.year)).filter((y) => !Number.isNaN(y)))].sort(
    (a, b) => a - b,
  )
}

// Devuelve el día de la semana (0 = domingo ... 6 = sábado) de una fecha YYYY-MM-DD.
function dayOfWeek(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

// Devuelve el número de días de un mes (año, mes 1-12).
function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate()
}

// Fecha de Pascua (Domingo de Resurrección) para un año, usando el algoritmo
// de Meeus/Jones/Butcher (válido para el calendario gregoriano).
function easterDate(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(year, month - 1, day)
}

// Domingo de la Epifanía en México: el domingo entre el 2 y el 8 de enero.
function epiphanyDate(year: number): Date {
  for (let day = 2; day <= 8; day++) {
    const d = new Date(year, 0, day)
    if (d.getDay() === 0) return d
  }
  return new Date(year, 0, 6)
}

// Bautismo del Señor: domingo siguiente a la Epifanía; si la Epifanía cae
// en 7 u 8 de enero, se celebra el lunes inmediato.
function baptismDate(year: number): Date {
  const epiphany = epiphanyDate(year)
  const baptism = new Date(epiphany)
  baptism.setDate(baptism.getDate() + (epiphany.getDate() >= 7 ? 1 : 7))
  return baptism
}

// Devuelve el nombre del tiempo litúrgico para una fecha dada.
function liturgicalSeason(date: Date): string {
  const y = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()

  // Navidad: 25 dic - Bautismo del Señor (incluido).
  const baptism = baptismDate(y)
  if ((month === 12 && day >= 25) || (month === 1 && date <= baptism)) return 'Navidad'

  // Adviento: 4 domingos antes de Navidad hasta el 24 de diciembre.
  const christmas = new Date(y, 11, 25)
  // El 4º domingo de Adviento es el domingo anterior a Navidad; el Adviento
  // comienza 21 días antes. Si Navidad cae en domingo, el domingo previo es 7
  // días antes (por eso el caso especial con getDay() === 0).
  const adventStart = new Date(christmas)
  const adventOffset = christmas.getDay() === 0 ? 28 : 21 + christmas.getDay()
  adventStart.setDate(adventStart.getDate() - adventOffset)
  if (date >= adventStart && date <= new Date(y, 11, 24)) return 'Adviento'

  // Cuaresma: Miércoles de Ceniza (46 días antes de Pascua) hasta el Miércoles
  // Santo (incluye Domingo de Ramos y la Semana Santa).
  const easter = easterDate(y)
  const ashWednesday = new Date(easter)
  ashWednesday.setDate(ashWednesday.getDate() - 46)
  const holyThursday = new Date(easter)
  holyThursday.setDate(holyThursday.getDate() - 3)
  if (date >= ashWednesday && date < holyThursday) return 'Cuaresma'

  // Triduo Pascual: Jueves Santo, Viernes Santo y Sábado Santo.
  if (date >= holyThursday && date < easter) return 'Triduo Pascual'

  // Pascua: desde el Domingo de Resurrección hasta Pentecostés (50 días después).
  const pentecost = new Date(easter)
  pentecost.setDate(pentecost.getDate() + 49)
  if (date >= easter && date <= pentecost) return 'Pascua'

  // Tiempo Ordinario: el resto.
  return 'Tiempo Ordinario'
}

// Devuelve la clave `YYYY-MM` del mes actual (hoy) si está en el índice; si no,
// la primera disponible. Sirve para abrir y resaltar el mes en el que estamos.
// Quita la etiqueta de inicio/fin que se agrega a las ocurrencias de varias
// jornadas (ej. "Semana Santa (inicio)" -> "Semana Santa").
function activityBaseName(name: string): string {
  return name.replace(/\s*\((inicio|fin)\)\s*$/i, '').trim()
}

function dateKeyToDayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86400000
}

interface MultiDayRun {
  name: string
  start: string
  end: string
}

// Detecta actividades que ocurren en días consecutivos (mismo nombre base) y
// las agrupa en una sola corrida para dibujarlas como una línea que abarca
// todos esos días en lugar de un badge por día.
function buildMultiDayRuns(entries: MisalEntry[]): {
  runs: MultiDayRun[]
  memberKeys: Set<string>
} {
  const datesByBase = new Map<string, Map<string, string[]>>()
  for (const entry of entries) {
    for (const activity of entry.featured_activity ?? []) {
      const base = activityBaseName(activity)
      if (!base) continue
      let dates = datesByBase.get(base)
      if (!dates) {
        dates = new Map()
        datesByBase.set(base, dates)
      }
      const list = dates.get(entry.date) ?? []
      list.push(activity)
      dates.set(entry.date, list)
    }
  }

  const runs: MultiDayRun[] = []
  const memberKeys = new Set<string>()
  const markRun = (base: string, dateMap: Map<string, string[]>, start: string, end: string) => {
    const startDn = dateKeyToDayNumber(start)
    const endDn = dateKeyToDayNumber(end)
    if (endDn - startDn < 1) return
    runs.push({ name: base, start, end })
    for (const [date, originals] of dateMap) {
      const dn = dateKeyToDayNumber(date)
      if (dn < startDn || dn > endDn) continue
      for (const original of originals) memberKeys.add(`${date}::${original}`)
    }
  }

  for (const [base, dateMap] of datesByBase) {
    const sorted = [...dateMap.keys()].sort()
    if (sorted.length < 2) continue
    let runStart = sorted[0]
    let prev = sorted[0]
    for (let i = 1; i < sorted.length; i++) {
      const current = sorted[i]
      if (dateKeyToDayNumber(current) - dateKeyToDayNumber(prev) === 1) {
        prev = current
      } else {
        markRun(base, dateMap, runStart, prev)
        runStart = current
        prev = current
      }
    }
    markRun(base, dateMap, runStart, prev)
  }

  return { runs, memberKeys }
}

interface WeekSpan {
  name: string
  startCol: number
  endCol: number
  lane: number
}

// Calcula los segmentos de cada corrida multi-día que caen dentro de una semana
// del mes, y les asigna un carril para que no se encimen.
function spansForWeek(
  week: (number | null)[],
  year: number,
  month: number,
  runs: MultiDayRun[],
): WeekSpan[] {
  const dayCols = new Map<number, number>()
  week.forEach((day, col) => {
    if (day !== null) dayCols.set(day, col)
  })
  const days = [...dayCols.keys()].sort((a, b) => a - b)
  if (days.length === 0) return []
  const firstCol = dayCols.get(days[0])!
  const lastCol = dayCols.get(days[days.length - 1])!
  const weekStartDn = Date.UTC(year, month - 1, days[0]) / 86400000
  const weekEndDn = Date.UTC(year, month - 1, days[days.length - 1]) / 86400000

  const overlapping = runs
    .map((run) => ({
      run,
      startDn: dateKeyToDayNumber(run.start),
      endDn: dateKeyToDayNumber(run.end),
    }))
    .filter(({ startDn, endDn }) => startDn <= weekEndDn && endDn >= weekStartDn)
    .sort((a, b) => a.startDn - b.startDn || b.endDn - a.endDn)

  const spans: WeekSpan[] = []
  const laneEnds: number[] = []
  for (const { run, startDn, endDn } of overlapping) {
    const clampedStart = Math.max(startDn, weekStartDn)
    const clampedEnd = Math.min(endDn, weekEndDn)
    const startDay = new Date(clampedStart * 86400000).getUTCDate()
    const endDay = new Date(clampedEnd * 86400000).getUTCDate()
    const startCol = dayCols.get(startDay) ?? firstCol
    const endCol = dayCols.get(endDay) ?? lastCol
    let lane = laneEnds.findIndex((lastEnd) => lastEnd < startCol)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(endCol)
    } else {
      laneEnds[lane] = endCol
    }
    spans.push({ name: run.name, startCol, endCol, lane })
  }
  return spans
}

function currentMonthKey(monthKeys: string[]): string | null {
  if (monthKeys.length === 0) return null
  const now = new Date()
  const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  return monthKeys.includes(key) ? key : monthKeys[0]
}

export default function Calendar({ entries, onNavigate }: CalendarProps) {
  const byMonth = groupByMonth(entries)
  const years = yearsOf(entries)
  const multiDay = useMemo(() => buildMultiDayRuns(entries), [entries])

  // Genera los meses de cada año según los archivos disponibles: desde el
  // primer hasta el último mes con contenido (un año completo muestra enero–diciembre).
  const monthKeys: string[] = []
  years.forEach((year) => {
    const monthsOfYear = [...byMonth.keys()]
      .filter((k) => k.startsWith(`${year}-`))
      .map((k) => Number(k.split('-')[1]))
    const startMonth = monthsOfYear.length ? Math.min(...monthsOfYear) : 1
    const endMonth = monthsOfYear.length ? Math.max(...monthsOfYear) : 12
    for (let m = startMonth; m <= endMonth; m++) {
      monthKeys.push(`${year}-${String(m).padStart(2, '0')}`)
    }
  })

  // Mes de "hoy" si está en el índice (si no, el primero) y año abierto por
  // defecto en el índice lateral.
  const initialMonth = currentMonthKey(monthKeys)
  const [openYear, setOpenYear] = useState<number | null>(() =>
    initialMonth ? Number(initialMonth.split('-')[0]) : (years[0] ?? null),
  )
  // Mes visible actualmente según el scroll, para resaltarlo en el índice.
  const [activeMonth, setActiveMonth] = useState<string | null>(initialMonth)
  // Estado de la exportación a PDF del calendario.
  const [pdfLoading, setPdfLoading] = useState(false)
  const [pdfError, setPdfError] = useState<string | null>(null)

  // Scroll spy: marca como "mes actual" el último mes cuya parte superior ya
  // cruzó por debajo del header sticky.
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const headerHeight = document.querySelector('header')?.getBoundingClientRect().height ?? 0
      const offset = headerHeight + 16
      const sections = document.querySelectorAll<HTMLElement>('[data-month-key]')
      let current: string | null = null
      for (const section of sections) {
        if (section.getBoundingClientRect().top - offset <= 0) {
          current = section.dataset.monthKey ?? null
        } else {
          break
        }
      }
      if (current) setActiveMonth((prev) => (prev === current ? prev : current))
    }
    const onScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])

  // Mantén abierto en el índice el año del mes que se está viendo.
  useEffect(() => {
    if (!activeMonth) return
    const year = Number(activeMonth.split('-')[0])
    setOpenYear((prev) => (prev === year ? prev : year))
  }, [activeMonth])

  // Al entrar, coloca el scroll en el mes actual.
  useEffect(() => {
    if (!initialMonth) return
    document.getElementById(`mes-${initialMonth}`)?.scrollIntoView({ block: 'start' })
  }, [])

  const handleDownloadPdf = async () => {
    if (pdfLoading) return
    setPdfLoading(true)
    setPdfError(null)
    try {
      const yearsLabel = years.length ? years.join('-') : ''
      await generateCalendarPdf(monthKeys, `calendario-${yearsLabel || 'misal'}.pdf`)
    } catch (error) {
      console.error('No se pudo generar el PDF del calendario', error)
      setPdfError('No se pudo generar el PDF. Intenta de nuevo.')
    } finally {
      setPdfLoading(false)
    }
  }

  return (
    <div className="calendar-layout lg:grid lg:grid-cols-[14rem_1fr] lg:gap-6 items-start">
      {/* Índice lateral: dropdown por años de los próximos meses. Solo visible en pantallas grandes. */}
      <aside className="no-print hidden lg:block bg-misal-cream border border-[#e4ddcf] rounded-xl p-5 lg:sticky lg:top-[var(--header-offset)] lg:transition-[top] lg:duration-300 lg:ease-out">
        <h2 className="text-lg font-bold tracking-[0.1em] uppercase text-misal-red mb-4">
          Índice
        </h2>
        <div className="space-y-1">
          {years.map((year) => {
            const yearMonths = monthKeys.filter((k) => k.startsWith(`${year}-`))
            const isOpen = openYear === year
            return (
              <div key={year}>
                <button
                  type="button"
                  onClick={() => setOpenYear(isOpen ? null : year)}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 transition hover:bg-misal-red hover:text-white ${
                    activeMonth?.startsWith(`${year}-`) ? 'font-semibold text-misal-red' : 'text-misal-ink'
                  }`}
                  aria-expanded={isOpen}
                >
                  <span className="font-semibold">{year}</span>
                  <span className={`text-misal-ink/60 transition-transform ${isOpen ? 'rotate-180' : ''}`}>
                    ▾
                  </span>
                </button>
                {isOpen && (
                  <ul className="ml-3 space-y-1">
                    {yearMonths.map((key) => {
                      const month = Number(key.split('-')[1])
                      return (
                        <li key={key}>
                          <a
                            href={`#mes-${key}`}
                            aria-current={activeMonth === key ? 'true' : undefined}
                            className={`block py-1 px-2 rounded-md transition ${
                              activeMonth === key
                                ? 'bg-misal-red font-semibold text-white'
                                : 'text-misal-ink hover:bg-misal-red hover:text-white'
                            }`}
                          >
                            {MONTH_NAMES[month - 1]}
                          </a>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      </aside>

      {/* Calendarios por mes */}
      <div className="space-y-8">
        {/* Acciones de impresión. En pantalla se ocultan al imprimir (no-print). */}
        <div className="no-print flex flex-wrap items-center justify-end gap-2">
          <div className="flex flex-col items-end gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={pdfLoading}
                className="inline-flex items-center gap-2 rounded-full border border-misal-gold bg-misal-gold px-4 py-2 text-sm font-semibold text-white transition hover:bg-misal-red hover:border-misal-red disabled:cursor-wait disabled:opacity-60"
              >
                {pdfLoading ? 'Generando PDF…' : 'Descargar PDF (12 páginas)'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-full border border-misal-gold bg-misal-cream px-4 py-2 text-sm font-semibold text-misal-red transition hover:bg-misal-gold hover:text-white"
              >
                Imprimir
              </button>
            </div>
            <span className="text-xs text-misal-ink/60">
              Un mes por página (A4 horizontal) · 12 páginas
            </span>
            {pdfError && <span className="text-xs text-misal-red">{pdfError}</span>}
          </div>
        </div>
        {monthKeys.map((key) => {
          const [yearStr, monthStr] = key.split('-')
          const year = Number(yearStr)
          const month = Number(monthStr)
          const monthEntries = byMonth.get(key) ?? []
          const byDay = new Map(monthEntries.map((e) => [Number(e.day), e]))
          const totalDays = daysInMonth(year, month)
          const firstWeekday = dayOfWeek(`${key}-01`)
          // offset para que la semana empiece en lunes (getDay: 0=domingo).
          const leadingBlanks = (firstWeekday + 6) % 7
          // Agrupa los días del mes en semanas (lunes a domingo).
          const weeks: (number | null)[][] = []
          let currentWeek: (number | null)[] = Array.from({ length: leadingBlanks }, () => null)
          for (let day = 1; day <= totalDays; day++) {
            currentWeek.push(day)
            if (currentWeek.length === 7) {
              weeks.push(currentWeek)
              currentWeek = []
            }
          }
          if (currentWeek.length > 0) {
            while (currentWeek.length < 7) currentWeek.push(null)
            weeks.push(currentWeek)
          }

          return (
            <section
              key={key}
              id={`mes-${key}`}
              data-month-key={key}
              className="calendar-month scroll-mt-44 bg-misal-cream border border-[#e4ddcf] rounded-xl p-6"
            >
              <h2 className="mb-4 text-center text-2xl font-semibold tracking-wide text-misal-red">
                {MONTH_NAMES[month - 1]} {year}
              </h2>

              <div className="grid grid-cols-7 gap-1.5 mb-2">
                {WEEKDAYS.map((wd) => (
                  <div key={wd} className="text-center text-sm font-semibold text-misal-ink/60">
                    {wd}
                  </div>
                ))}
              </div>

              <div className="space-y-1 sm:space-y-1.5">
                {weeks.map((week, weekIndex) => {
                  const spans = spansForWeek(week, year, month, multiDay.runs)
                  const laneCount = spans.reduce((max, span) => Math.max(max, span.lane + 1), 0)
                  return (
                    <div key={`week-${weekIndex}`}>
                      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                        {week.map((day, col) => {
                          if (day === null) {
                            return (
                              <div
                                key={`blank-${col}`}
                                className="calendar-blank min-h-[2.75rem] sm:min-h-[6.5rem]"
                              />
                            )
                          }
                          const entry = byDay.get(day)
                          const season = liturgicalSeason(new Date(year, month - 1, day))
                          const seasonStyle = SEASON_STYLES[season] ?? SEASON_STYLES['Tiempo Ordinario']
                          const accent = entry?.color
                            ? COLOR_DOTS[entry.color.toLowerCase()] ?? DEFAULT_DOT
                            : undefined
                          // Imagen de fondo: usa featured_image si existe (ruta del proxy o URL),
                          // si no usa el color sólido del tiempo litúrgico.
                          const saints = entry?.featured_saint ?? []
                          const allActivities = entry?.featured_activity ?? []
                          // Las actividades de varios días se dibujan como una línea
                          // aparte; aquí solo quedan las de un solo día.
                          const activities = entry
                            ? allActivities.filter(
                                (activity) =>
                                  !multiDay.memberKeys.has(`${entry.date}::${activity}`),
                              )
                            : []
                          const featuredImage = entry?.featured_image
                  const bgUrl = featuredImage
                    ? featuredImage.startsWith('/') || featuredImage.startsWith('http')
                      ? featuredImage
                      : `/api/images/${featuredImage}`
                    : undefined
                  const seasonRgb = SEASON_RGB[season] ?? SEASON_RGB['Tiempo Ordinario']
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => entry && onNavigate(entry.url)}
                      disabled={!entry}
                      title={
                        saints.length || allActivities.length
                          ? `${[...saints, ...allActivities].join(' — ')} — ${season}`
                          : season
                      }
                      className={`calendar-day group relative isolate flex min-h-[2.75rem] flex-col items-center overflow-hidden rounded border border-[#e4ddcf] p-0.5 transition disabled:opacity-60 disabled:cursor-default sm:min-h-[6.5rem] sm:p-1 ${seasonStyle.text} ${seasonStyle.border}`}
                    >
                      {entry && bgUrl ? (
                        <>
                          {/* Capa de fondo con la imagen; hace zoom al pasar el cursor.
                              Solo visible en pantallas medianas en adelante. */}
                          <span
                            aria-hidden
                            className="absolute inset-0 hidden bg-cover bg-center transition-transform duration-500 ease-out group-hover:scale-110 sm:block"
                            style={{ backgroundImage: `url(${bgUrl})` }}
                          />
                          {/* Degradado de abajo hacia arriba con el color litúrgico.
                              Solo visible en pantallas medianas en adelante. */}
                          <span
                            aria-hidden
                            className="absolute inset-0 hidden sm:block"
                            style={{
                              background: `linear-gradient(to top, rgba(${seasonRgb}, 0.95) 0%, rgba(${seasonRgb}, 0.6) 40%, rgba(${seasonRgb}, 0) 100%)`,
                            }}
                          />
                        </>
                      ) : (
                        /* Sin imagen: color sólido del tiempo litúrgico. */
                        <span aria-hidden className={`absolute inset-0 ${seasonStyle.bg}`} />
                      )}
                      <span className="relative z-10 text-sm font-bold drop-shadow sm:text-lg">{day}</span>
                      {/* Badges y barra de acento anclados abajo. Los badges se ocultan en
                          pantallas muy pequeñas para que no se sobrepongan. */}
                      <span className="relative z-10 mt-auto flex w-full flex-col items-center gap-0.5">
                        {saints.length > 0 && (
                          <span className="hidden flex-col items-center gap-0.5 sm:flex">
                            {saints.map((s) => (
                              <span
                                key={s}
                                className="calendar-label rounded bg-misal-red px-1.5 py-0.5 text-center text-xs font-semibold leading-tight text-white shadow-sm sm:text-sm sm:leading-tight"
                              >
                                {s}
                              </span>
                            ))}
                          </span>
                        )}
                        {activities.length > 0 && (
                          <span className="hidden w-full flex-col items-center gap-0.5 sm:flex">
                            {activities.map((activity, idx) => (
                              <span
                                key={`${activity}-${idx}`}
                                title={activity}
                                className="calendar-label block w-full whitespace-normal break-words rounded bg-misal-gold px-1.5 py-0.5 text-center text-xs font-semibold leading-tight text-white shadow-sm sm:text-sm sm:leading-tight"
                              >
                                {activity}
                              </span>
                            ))}
                          </span>
                        )}
                        {accent && <span className={`block h-1 w-full rounded sm:h-1.5 ${accent}`} />}
                      </span>
                    </button>
                          )
                        })}
                      </div>
                      {spans.length > 0 && (
                        <div
                          className="mt-1 grid grid-cols-7 gap-1 sm:gap-1.5"
                          style={{ gridTemplateRows: `repeat(${laneCount}, minmax(1.75rem, auto))` }}
                        >
                          {spans.map((span, idx) => (
                            <span
                              key={`${span.name}-${idx}`}
                              style={{
                                gridColumn: `${span.startCol + 1} / ${span.endCol + 2}`,
                                gridRow: span.lane + 1,
                              }}
                              title={span.name}
                              className="calendar-label flex items-center justify-center whitespace-normal break-words rounded bg-misal-gold px-2 py-0.5 text-center text-xs font-semibold leading-tight text-white shadow-sm sm:text-sm sm:leading-tight"
                            >
                              {span.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>

      {/* Leyenda de tiempos litúrgicos, al final de la página */}
      <div className="calendar-legend lg:col-span-2 mt-10 border-t border-[#e4ddcf] pt-6">
        <h3 className="mb-4 text-lg font-bold tracking-[0.1em] uppercase text-misal-red">
          Tiempos Litúrgicos
        </h3>
        <div className="flex flex-wrap gap-3">
          {Object.entries(SEASON_STYLES).map(([season, style]) => (
            <span
              key={season}
              className="inline-flex items-center gap-2 rounded-full border border-[#e4ddcf] bg-misal-cream px-3 py-1.5 text-sm font-medium text-misal-ink"
            >
              <span className={`h-3.5 w-3.5 rounded-full ${style.swatch}`} />
              {season}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}