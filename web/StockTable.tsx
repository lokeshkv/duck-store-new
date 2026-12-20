import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Palette, Pencil, Ruler, Search, Trash2, X } from 'lucide-react'
import { colors, sizes, type Duck } from '../src/catalog.ts'
import { count, idLabel, usd } from './api.ts'
import type { Action } from './StockModal.tsx'

type FilterProps = {
  label: string
  options: readonly string[]
  value: string
  onChange: (value: string) => void
  icon: ReactNode
}

function Filter({ label, options, value, onChange, icon }: FilterProps) {
  return (
    <label className="filter">
      {icon}
      <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{label}</option>
        {options.map(option => (
          <option key={option}>{option}</option>
        ))}
      </select>
      <ChevronDown />
    </label>
  )
}

export function StockTable({ rows, open }: { rows: Duck[]; open: (action: Action) => void }) {
  const [search, setSearch] = useState('')
  const [color, setColor] = useState('')
  const [size, setSize] = useState('')
  const [descending, setDescending] = useState(true)
  const term = search.trim().toLowerCase()
  const filtered = rows.filter(
    row =>
      (!color || row.color === color) &&
      (!size || row.size === size) &&
      [idLabel(row.id), row.color, row.size].some(field => field.toLowerCase().includes(term)),
  )
  filtered.sort((a, b) => (descending ? b.quantity - a.quantity : a.quantity - b.quantity) || a.id - b.id)
  const hasFilter = !!(term || color || size)
  const reset = () => {
    setColor('')
    setSize('')
    setSearch('')
  }

  return (
    <section className="panel" aria-label="Inventory">
      <div className="toolbar">
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Search inventory"
            placeholder="Search by ID, color or size"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        {hasFilter && (
          <button className="clear" onClick={reset}>
            <X />
            Clear filters
          </button>
        )}
        <Filter label="All colors" value={color} onChange={setColor} options={colors} icon={<Palette />} />
        <Filter label="All sizes" value={size} onChange={setSize} options={sizes} icon={<Ruler />} />
      </div>
      <table aria-label="Warehouse stock">
        <thead>
          <tr>
            <th scope="col">ID</th>
            <th scope="col">Color</th>
            <th scope="col">Size</th>
            <th scope="col">
              Price <span>(USD)</span>
            </th>
            <th scope="col" aria-sort={descending ? 'descending' : 'ascending'}>
              <button onClick={() => setDescending(d => !d)}>
                Quantity {descending ? <ArrowDown /> : <ArrowUp />}
              </button>
            </th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map(row => (
            <tr key={row.id}>
              <td className="identifier">{idLabel(row.id)}</td>
              <td>
                <div className="duck">
                  <img src={`/${row.color}.png`} alt="" width="44" height="44" />
                  <strong>{row.color}</strong>
                </div>
              </td>
              <td>
                <span className="size">{row.size}</span>
              </td>
              <td>{usd(row.price)}</td>
              <td>
                <strong className={row.quantity === 0 ? 'zero' : ''}>{count(row.quantity)}</strong>
              </td>
              <td>
                <div className="actions">
                  <button aria-label={`Edit ${idLabel(row.id)}`} onClick={() => open({ kind: 'edit', row })}>
                    <Pencil />
                    <span>Edit</span>
                  </button>
                  <button
                    aria-label={`Delete ${idLabel(row.id)}`}
                    onClick={() => open({ kind: 'delete', row })}
                  >
                    <Trash2 />
                    <span>Delete</span>
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!filtered.length && (
        <div className="empty">
          <img src="/Yellow.png" width="92" height="92" alt="" />
          <h2>{hasFilter ? 'No matching ducks' : 'Your warehouse is empty'}</h2>
          <button className="secondary" onClick={hasFilter ? reset : () => open({ kind: 'add' })}>
            {hasFilter ? 'Clear filters' : 'Add your first duck'}
          </button>
        </div>
      )}
      {hasFilter && filtered.length > 0 && (
        <p className="results" role="status">
          Showing {filtered.length} of {rows.length} variants
        </p>
      )}
    </section>
  )
}
