/** Same search as the web multi select: case, spaces, hyphens, underscores and brackets
 * do not matter ("m30ssc" finds "M30 ssc"); values that start with the search come first. */
export type Option<T> = { value: T; label: string }

const squash = (s: string) => s.toLowerCase().replace(/[\s\-_()]+/g, '')

export function matchOptions<O extends { label: string }>(options: O[], query: string): O[] {
  const q = squash(query)
  if (!q) return options
  const starts: O[] = []
  const contains: O[] = []
  for (const o of options) {
    const l = squash(o.label)
    if (l.startsWith(q)) starts.push(o)
    else if (l.includes(q)) contains.push(o)
  }
  return [...starts, ...contains]
}

/** An active recipe as the trial's admixture picker lists it (GET /recipes/products/). */
export type ProductOption = {
  id: number; label: string; family?: string; family_label?: string; product_name?: string; version?: number | null
  formulation_name?: string; sfdc_no?: string; location?: string; customer_name?: string; project_name?: string
}

/** What shows under a product's name: its lab formulation (when the name is not it), family, location and customer. */
export const productDetail = (p: ProductOption) =>
  [p.formulation_name && p.formulation_name !== p.label ? p.formulation_name : '', p.family_label, p.location, p.customer_name]
    .filter(Boolean).join(' · ')

/**
 * Same search as the web product picker (UAT, 21 Dec 2026: formulations were hard to find). The name
 * may be typed without spaces or hyphens ("neutrol585"); otherwise every word must match somewhere:
 * name, lab formulation, family, location, customer, project or SFDC number, and "v2" is version 2.
 * Names starting with the query come first, then names containing it, then the rest.
 */
export function matchProducts<P extends ProductOption>(products: P[], query: string): P[] {
  const q = squash(query)
  if (!q) return products
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const ranked: [number, P][] = []
  for (const p of products) {
    const name = squash(p.label)
    const text = [p.label, p.formulation_name, p.family_label, p.location, p.customer_name, p.project_name, p.sfdc_no]
      .filter(Boolean).join(' ').toLowerCase()
    const flat = squash(text)
    const every = words.every((w) => {
      const v = /^v(\d{1,4})$/.exec(w)
      return text.includes(w) || flat.includes(squash(w)) || (v !== null && p.version === Number(v[1]))
    })
    if (name.startsWith(q)) ranked.push([0, p])
    else if (name.includes(q)) ranked.push([1, p])
    else if (every) ranked.push([2, p])
  }
  return ranked.sort((a, b) => a[0] - b[0]).map(([, p]) => p)
}
