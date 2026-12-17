import type { Duck, Variant } from '../src/catalog.ts'

type Amounts = { price: string; quantity: number }

async function request<T>(method: string, duck?: Duck, body?: object): Promise<T> {
  const response = await fetch('/api/ducks' + (duck ? '/' + duck.id : ''), {
    method,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(duck && { 'If-Match': `"${duck.version}"` }),
    },
    body: body && JSON.stringify(body),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new Error(error?.issues?.[0]?.message ?? error?.message ?? 'Request failed. Please try again.')
  }
  if (response.status === 204) return undefined as T
  return response.json()
}

export const warehouse = {
  list: () => request<Duck[]>('GET'),
  add: (input: Variant & Amounts) => request<Duck>('POST', undefined, input),
  edit: (row: Duck, input: Amounts) => request<Duck>('PATCH', row, input),
  remove: (row: Duck) => request<void>('DELETE', row),
}

export const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format
export const count = new Intl.NumberFormat('en-US').format
export const idLabel = (id: number) => '#' + String(id).padStart(3, '0')
