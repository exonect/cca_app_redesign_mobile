/**
 * Live preview mirror of the backend calculation engine (cca/calc). The
 * server always recomputes on save and is the source of truth; this exists
 * so numbers update as people type. Keep the two in step: calc.test.ts
 * asserts the same design figures as tests/calc/test_calc.py.
 */

export function n(v: unknown): number | null {
  if (v === null || v === undefined) return null
  const s = String(v).trim().replace(/,/g, '')
  if (s === '') return null
  const x = Number(s)
  return Number.isFinite(x) ? x : null
}

/** Round half up to 2 decimals (matches Python Decimal ROUND_HALF_UP). */
export function r2(x: number): number {
  const sign = x < 0 ? -1 : 1
  return (sign * Math.round(Math.abs(x) * 100 + 1e-9)) / 100
}

export const f2 = (x: number | null | undefined) => (x === null || x === undefined ? '' : r2(x).toFixed(2))

// --- Sieves ---------------------------------------------------------------------
export const SIEVES: [string, string][] = [
  ['40', '40 mm'], ['20', '20 mm'], ['12.5', '12.5 mm'], ['10', '10 mm'], ['4.75', '4.75 mm'], ['2.36', '2.36 mm'],
  ['1.18', '1.18 mm'], ['0.6', '600 µm'], ['0.3', '300 µm'], ['0.15', '150 µm'], ['0.075', '75 µm'], ['pan', 'Pan'],
]
export const SIEVE_LABEL = Object.fromEntries(SIEVES)
const ORDER = Object.fromEntries(SIEVES.map(([k], i) => [k, i]))
export const FM_SIEVES = ['4.75', '2.36', '1.18', '0.6', '0.3', '0.15']
export const GRADING_SIEVES = ['20', '10', '4.75', '2.36', '1.18', '0.6', '0.3', '0.15']

/**
 * Default sieve sets per material, as on the legacy lab sheet: every sieve of
 * the combined all in grading (20 mm down to 150 µm) on every material, so
 * all eight grading points can be computed. Coarse aggregates end in the pan
 * (the legacy last row, shown as Pan); sands have 75 µm and the pan.
 */
const COARSE_SIEVES = ['20', '10', '4.75', '2.36', '1.18', '0.6', '0.3', '0.15', 'pan']
const SAND_SIEVES = ['20', '10', '4.75', '2.36', '1.18', '0.6', '0.3', '0.15', '0.075', 'pan']
export const SIEVE_SETS: Record<string, string[]> = {
  '20mm': COARSE_SIEVES,
  '10mm': COARSE_SIEVES,
  river_sand: SAND_SIEVES,
  crushed_sand: SAND_SIEVES,
}

export type SieveOut = { sieve: string; retained: number | null; cum: number | null; cumPct: number | null; passing: number | null }

export function analyse(rows: { sieve: string; retained: unknown }[]) {
  const parsed = rows.filter((r) => r.sieve in ORDER).map((r) => ({ sieve: r.sieve, retained: n(r.retained) }))
    .sort((a, b) => ORDER[a.sieve] - ORDER[b.sieve])
  const complete = parsed.length > 0 && parsed.every((r) => r.retained !== null && r.retained >= 0)
  const total = parsed.reduce((s, r) => s + (r.retained ?? 0), 0)
  if (!complete) {
    return { rows: parsed.map((r) => ({ ...r, cum: null, cumPct: null, passing: null })) as SieveOut[], total: r2(total), complete: false, fm: null as number | null }
  }
  if (total === 0) {
    // Legacy lab sheet: every weight entered and all 0 shows 0 % retained and 100 % passing on every sieve.
    const zero: SieveOut[] = parsed.map((r) => ({ sieve: r.sieve, retained: r.retained, cum: 0, cumPct: 0, passing: 100 }))
    const keys = new Set(parsed.map((r) => r.sieve))
    return { rows: zero, total: 0, complete: true, fm: FM_SIEVES.every((k) => keys.has(k)) ? 0 : null as number | null }
  }
  let running = 0
  const out: SieveOut[] = parsed.map((r) => {
    running += r.retained!
    const pct = (running / total) * 100
    return { sieve: r.sieve, retained: r.retained, cum: r2(running), cumPct: r2(pct), passing: r2(100 - pct) }
  })
  const by = Object.fromEntries(out.map((r) => [r.sieve, r]))
  const fm = FM_SIEVES.every((k) => k in by) ? r2(FM_SIEVES.reduce((s, k) => s + by[k].cumPct!, 0) / 100) : null
  return { rows: out, total: r2(total), complete: true, fm }
}

export function passingMap(result: ReturnType<typeof analyse>): Record<string, number> {
  if (!result.complete) return {}
  const out: Record<string, number> = Object.fromEntries(result.rows.map((r) => [r.sieve, r.passing!]))
  const coarsest = Math.min(...result.rows.map((r) => ORDER[r.sieve]))
  SIEVES.slice(0, coarsest).forEach(([k]) => { out[k] = 100 })
  return out
}

export function combine(proportions: Record<string, unknown>, passing: Record<string, Record<string, number>>, limits?: Record<string, [number, number]>) {
  const props = Object.fromEntries(Object.entries(proportions).map(([m, p]) => [m, n(p) ?? 0]))
  const total = Object.values(props).reduce((s, p) => s + p, 0)
  if (r2(total) !== 100) return { points: [], error: `Proportions must total 100%. They total ${f2(total)}%.` }
  const points = GRADING_SIEVES.flatMap((sieve) => {
    let value = 0
    for (const [m, pct] of Object.entries(props)) {
      if (pct === 0) continue
      const p = passing[m]?.[sieve]
      if (p === undefined) return []
      value += (pct * p) / 100
    }
    const lim = limits?.[sieve]
    return [{ sieve, combined: r2(value), lower: lim?.[0] ?? null, upper: lim?.[1] ?? null, within: lim ? r2(value) >= lim[0] && r2(value) <= lim[1] : null }]
  })
  return { points, error: null as string | null }
}

/** Legacy all in grading table: Avg of a sieve's limits = (min + max) / 2. */
export const gradingAverage = ([min, max]: [number, number]) => (min + max) / 2

// --- Mix design -------------------------------------------------------------------
export const AGGREGATES = ['20mm', '10mm', 'river_sand', 'crushed_sand']
export const BINDERS = ['cement', 'fly_ash', 'ggbs', 'alcofine', 'microsilica']
/** Mineral admixtures that are not binders (legacy master value Fiber): no correction, not in W/C. */
export const OTHER_MINERALS = ['fiber']
/** Mineral admixtures as the legacy mix table grouped them (source type mineral_admixture). */
export const MINERAL_ADMIXTURES = ['fly_ash', 'ggbs', 'alcofine', 'microsilica', ...OTHER_MINERALS]
/** Row order on screens and in the PDF, as the legacy app: mineral admixtures first, then cement, 20 mm,
 * 10 mm, river sand, crushed sand, Admixture I, Admixture II and water last (backend cca/calc/mix.py). */
export const MATERIALS = [...MINERAL_ADMIXTURES, 'cement', ...AGGREGATES, 'admixture_1', 'admixture_2', 'water']
export const WC_BINDERS = ['cement', 'fly_ash', 'ggbs', 'alcofine'] // legacy rule, open question Q4
export const MATERIAL_LABEL: Record<string, string> = {
  cement: 'Cement', fly_ash: 'Fly ash', ggbs: 'GGBS', alcofine: 'Alcofine', microsilica: 'Microsilica', fiber: 'Fiber',
  '20mm': '20 mm', '10mm': '10 mm', river_sand: 'River sand', crushed_sand: 'Crushed sand', water: 'Water',
  admixture_1: 'Admixture I', admixture_2: 'Admixture II',
}

/**
 * Mineral admixtures are added to a trial from the Mineral Admixture master list (UAT, 12 Nov 2026; the
 * legacy drop down). A name that is one of the slots above uses that slot, so W/C and cementitious work as
 * before; any other (Metakoalin, Crystalline, Nanofine ...) is its own row, keyed "mineral:<name>", with the
 * master name in the row. Those are like Fiber: no correction, in the totals and batch weights, not in W/C
 * or cementitious. Same rules as the server (cca/calc/mix.py).
 */
export const EXTRA_MINERAL = /^mineral:[a-z0-9_]{1,40}$/
export const isExtraMineral = (k: string) => EXTRA_MINERAL.test(k)
export const isMineral = (k: string) => MINERAL_ADMIXTURES.includes(k) || isExtraMineral(k)
const SLOT: Record<string, string> = {
  flyash: 'fly_ash', fly: 'fly_ash', ggbs: 'ggbs', ggbfs: 'ggbs', alcofine: 'alcofine', alkophine: 'alcofine',
  microsilica: 'microsilica', silicafume: 'microsilica', silicafumes: 'microsilica',
  fiber: 'fiber', fibre: 'fiber', fibers: 'fiber', fibres: 'fiber',
}
const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
// "NA" is an answer on a project (no mineral admixture), never a material (UAT, 1 Dec 2026).
const NOT_A_MINERAL = new Set(['na', 'nil', 'none', 'null', 'notapplicable'])
/** Master name -> material key: its slot ("FLYASH" -> fly_ash), else "mineral:<name>"; null for NA. */
export function mineralKey(name: string): string | null {
  if (NOT_A_MINERAL.has(fold(name))) return null
  const slot = SLOT[fold(name)]
  if (slot) return slot
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40).replace(/_+$/, '')
  return slug ? `mineral:${slug}` : null
}
type Named = Record<string, { name?: unknown } | undefined>
/** Plain label: "Fly ash"; a slot added under another master name ("ALKOPHINE") or an added mineral shows that name. */
export function materialLabel(m: string, materials?: Named): string {
  const raw = materials?.[m]?.name
  const name = typeof raw === 'string' ? raw.trim() : ''
  if (MATERIAL_LABEL[m]) return name && MINERAL_ADMIXTURES.includes(m) && fold(name) !== fold(MATERIAL_LABEL[m]) ? name : MATERIAL_LABEL[m]
  if (name) return name
  return isExtraMineral(m) ? m.slice('mineral:'.length).replace(/_/g, ' ').toUpperCase() : m
}
/** Row order: the mineral slots, added minerals (by name), cement, aggregates, admixtures, water. */
export function materialOrder(materials: Named = {}): string[] {
  const extras = Object.keys(materials).filter(isExtraMineral)
    .sort((a, b) => materialLabel(a, materials).toLowerCase().localeCompare(materialLabel(b, materials).toLowerCase()))
  return [...MINERAL_ADMIXTURES, ...extras, 'cement', ...AGGREGATES, 'admixture_1', 'admixture_2', 'water']
}

type MixIn = Record<string, { ssd?: unknown; absorption?: unknown; moisture?: unknown; name?: unknown } | undefined>
export type MixLine = { material: string; ssd: number | null; difference: number | null; correction: number | null; adjusted: number | null; batch: number | null }

export function mix(materials: MixIn, batchSize: unknown) {
  const batch = n(batchSize)
  const lines: Record<string, MixLine> = {}
  const raw: number[] = []
  const order = materialOrder(materials)
  for (const m of order) {
    const d = materials[m] ?? {}
    const ssd = n(d.ssd)
    const line: MixLine = { material: m, ssd, difference: null, correction: null, adjusted: null, batch: null }
    if (AGGREGATES.includes(m)) {
      const abs = n(d.absorption), moi = n(d.moisture)
      if (ssd !== null && abs !== null && moi !== null) {
        const corr = (ssd * (moi - abs)) / 100
        line.difference = r2(moi - abs); line.correction = r2(corr); line.adjusted = r2(ssd + corr); raw.push(corr)
      } else if (ssd !== null) line.adjusted = r2(ssd)
    } else if (m !== 'water' && ssd !== null) line.adjusted = r2(ssd)
    lines[m] = line
  }
  const water = lines.water
  if (water.ssd !== null) {
    const corr = -raw.reduce((s, x) => s + x, 0)
    water.correction = r2(corr); water.adjusted = r2(water.ssd + corr)
  }
  for (const l of Object.values(lines)) if (batch && batch > 0 && l.adjusted !== null) l.batch = r2(l.adjusted * batch)
  const sum = (k: keyof MixLine) => {
    const v = Object.values(lines).map((l) => l[k] as number | null).filter((x): x is number => x !== null)
    return v.length ? r2(v.reduce((s, x) => s + x, 0)) : null
  }
  const binderSsd = WC_BINDERS.reduce((s, b) => s + (lines[b].ssd ?? 0), 0)
  const binderAdj = WC_BINDERS.reduce((s, b) => s + (lines[b].adjusted ?? 0), 0)
  return {
    lines: order.map((m) => lines[m]), totalSsd: sum('ssd'), totalAdjusted: sum('adjusted'), totalBatch: sum('batch'),
    freeWc: water.ssd !== null && binderSsd ? r2(water.ssd / binderSsd) : null,
    totalWc: water.adjusted !== null && binderAdj ? r2(water.adjusted / binderAdj) : null,
  }
}

export const cementitious = (materials: MixIn) => r2(BINDERS.reduce((s, b) => s + (n(materials[b]?.ssd) ?? 0), 0))
/** Dosage % of binder as kg/m³: a suggestion only; the admixture quantity is the one typed (legacy rule). */
export const admixtureQty = (binder: number, dosage: unknown) => (n(dosage) === null ? null : r2((binder * n(dosage)!) / 100))

// --- Cubes ------------------------------------------------------------------------
export const AGES: Record<string, [string, number]> = {
  '12h': ['12 h', 12], '16h': ['16 h', 16], '18h': ['18 h', 18], '20h': ['20 h', 20], '1d': ['1 day', 24],
  '3d': ['3 days', 72], '5d': ['5 days', 120], '7d': ['7 days', 168], '28d': ['28 days', 672],
}
export const STANDARD_AGES = ['1d', '3d', '7d', '28d']

export function strength(load: unknown, side = 150) {
  const l = n(load)
  return l === null || l <= 0 ? null : r2((l * 1000) / (side * side))
}

export function cubeAverage(cubes: { load?: unknown }[]) {
  const s = cubes.map((c) => strength(c.load)).filter((x): x is number => x !== null)
  return s.length ? r2(s.reduce((a, b) => a + b, 0) / s.length) : null
}

export function testDue(castAt: string | Date, age: string) {
  return new Date(new Date(castAt).getTime() + AGES[age][1] * 3_600_000)
}

// --- Recipes --------------------------------------------------------------------------
/** Significant decimal places of a typed number ("28.50" has 1, as Decimal compares it). */
function decimalPlaces(v: unknown): number {
  const frac = String(v).trim().replace(/,/g, '').split('.')[1] ?? ''
  return frac.replace(/0+$/, '').length
}

/** Raw material percentages: 2 decimals, or 3 when the third is used (legacy trace amounts such as 0.005 %). */
export const RECIPE_PLACES = 3
export function rp(x: number): number {
  const sign = x < 0 ? -1 : 1
  return (sign * Math.round(Math.abs(x) * 1000 + 1e-9)) / 1000
}
/** A recipe percentage as text: "20.50", "0.005". */
export const fp = (x: number | null | undefined) => (x === null || x === undefined ? '' : rp(x) === r2(x) ? r2(x).toFixed(2) : rp(x).toFixed(3))

export function withBalance(components: Record<string, unknown>) {
  const parts: Record<string, number> = {}
  const errors: string[] = []
  if (Object.keys(components).some((code) => code.trim() === '' || code.trim().length > 20)) {
    errors.push('Raw material codes are 1 to 20 characters.')
  }
  for (const [code, v] of Object.entries(components)) {
    const c = code.trim().toUpperCase()
    if (c === 'J000') continue
    const x = n(v)
    if (x === null) { errors.push(`Enter a percentage for ${c}.`); continue }
    if (x < 0) { errors.push(`${c} cannot be negative.`); continue }
    if (x > 100) { errors.push(`${c} cannot be more than 100%.`); continue }
    if (c in parts) { errors.push(`${c} is listed twice.`); continue }
    if (decimalPlaces(v) > RECIPE_PLACES) { errors.push(`${c} can have up to ${RECIPE_PLACES} decimal places.`); continue }
    parts[c] = rp(x)
  }
  const others = Object.values(parts).reduce((s, x) => s + x, 0)
  let balance = 100 - others
  if (rp(balance) < 0) { errors.push(`Raw materials total ${f2(others)}%, which is over 100%. Reduce them so J000 is 0 or more.`); balance = 0 }
  parts.J000 = rp(balance)
  return { parts, errors, total: rp(Object.values(parts).reduce((s, x) => s + x, 0)) }
}
