// The trial's admixture product: a Picker with search, over matchProducts (UAT, 21 Dec 2026).
import { fireEvent, render, screen } from '@testing-library/react-native'
import { useState } from 'react'

import { matchProducts, productDetail, type ProductOption } from '@/shared/matchOptions'

import { Picker } from './kit'

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default)

const PRODUCTS: ProductOption[] = [
  { id: 1, label: 'Ecomix 10 V1', product_name: 'Ecomix 10', version: 1, formulation_name: 'E-Lab-471902-E1001-1126-01', family_label: 'Ecomix', location: 'Pune', customer_name: 'Lodha Developers', sfdc_no: '471902' },
  { id: 2, label: 'Neutrol 585 V2', product_name: 'Neutrol 585', version: 2, formulation_name: 'N-Lab-471902-E1005-1226-03', family_label: 'Neutrol', location: 'Thane', customer_name: 'Godrej', sfdc_no: '471902' },
  { id: 3, label: 'Neutrol 585 V1', product_name: 'Neutrol 585', version: 1, formulation_name: 'N-Lab-471902-E1005-1126-02', family_label: 'Neutrol', location: 'Pune', customer_name: 'Lodha Developers', sfdc_no: '471902' },
  { id: 4, label: 'N-Lab-520011-E1005-1226-04', product_name: '', version: null, formulation_name: 'N-Lab-520011-E1005-1226-04', family_label: 'Neutrol', location: 'Nagpur', customer_name: 'Shree RMC', sfdc_no: '520011' },
]
const ids = (q: string) => matchProducts(PRODUCTS, q).map((p) => p.id)
const options = PRODUCTS.map((p) => ({ value: p.id, label: p.label, detail: productDetail(p) }))
const search = (q: string) => { const order = ids(q); return options.filter((o) => order.includes(o.value)).sort((a, b) => order.indexOf(a.value) - order.indexOf(b.value)) }

describe('matchProducts', () => {
  it('finds names without spaces, words in any order across fields, and versions', () => {
    expect(ids('neutrol585')).toEqual([2, 3])
    expect(ids('585 pune')).toEqual([3])
    expect(ids('lodha neutrol')).toEqual([3])
    expect(ids('neutrol 585 v2')).toEqual([2])
    expect(ids('shree')).toEqual([4])
    expect(ids('ecomix thane')).toEqual([])
    expect(ids('lab')).toEqual([4, 1, 2, 3])
  })
})

function Harness({ clear }: { clear?: boolean }) {
  const [value, setValue] = useState<number | null>(null)
  return <Picker label="Product" placeholder="Choose product" value={value} options={options} onChange={setValue} search={search}
    emptyText={(q) => `No active recipe matches "${q}".`} clearLabel={clear ? 'None' : undefined} />
}
const field = () => screen.getByRole('button', { name: /^Product:/ })

describe('Picker with search', () => {
  it('searches, shows each product\'s details, and keeps them on the field once chosen', async () => {
    await render(<Harness />)
    await fireEvent.press(field())
    expect(screen.getByText('4 to choose from')).toBeTruthy()
    await fireEvent.changeText(screen.getByLabelText('Search Product'), '585 pune')
    expect(screen.getByText('1 of 4 match')).toBeTruthy()
    const row = screen.getByRole('button', { name: 'Neutrol 585 V1, N-Lab-471902-E1005-1126-02 · Neutrol · Pune · Lodha Developers' })
    await fireEvent.press(row)
    expect(field().props.accessibilityLabel).toBe('Product: Neutrol 585 V1')
    expect(screen.getByText('N-Lab-471902-E1005-1126-02 · Neutrol · Pune · Lodha Developers')).toBeTruthy()
  })

  it('says when nothing matches, and clears an optional choice', async () => {
    await render(<Harness clear />)
    await fireEvent.press(field())
    await fireEvent.changeText(screen.getByLabelText('Search Product'), 'zzz')
    expect(screen.getByText('No active recipe matches "zzz".')).toBeTruthy()
    await fireEvent.changeText(screen.getByLabelText('Search Product'), 'ecomix')
    await fireEvent.press(screen.getByRole('button', { name: /^Ecomix 10 V1/ }))
    expect(field().props.accessibilityLabel).toBe('Product: Ecomix 10 V1')
    await fireEvent.press(field())
    await fireEvent.press(screen.getByRole('button', { name: 'None' }))
    expect(field().props.accessibilityLabel).toBe('Product: not chosen')
  })
})
