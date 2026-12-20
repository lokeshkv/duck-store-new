import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Plus, Trash2, X } from 'lucide-react'
import {
  colors,
  sizes,
  maxPriceCents,
  maxQuantity,
  type Duck,
  type Color,
  type Size,
} from '../src/catalog.ts'
import { count, idLabel, usd, warehouse } from './api.ts'

export type Action = { kind: 'add'; row?: never } | { kind: 'edit' | 'delete'; row: Duck }
type Props = {
  action: Action
  rows: Duck[]
  onClose: () => void
  onDone: (message: string) => void
}

export function StockModal({ action, rows, onClose, onDone }: Props) {
  const row = action.row
  const [color, setColor] = useState<Color>(row?.color ?? 'Yellow')
  const [size, setSize] = useState<Size>(row?.size ?? 'Medium')
  const [price, setPrice] = useState(row?.price.toFixed(2) ?? '')
  const [quantity, setQuantity] = useState(row?.quantity.toString() ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const deleting = action.kind === 'delete'
  const title = { add: 'Add duck', edit: 'Edit duck', delete: 'Delete duck?' }[action.kind]
  const matching = rows.find(r => r.color === color && r.size === size && r.price === Number(price))

  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector<HTMLElement>(deleting ? '.cancel' : '#price')?.focus()
    return () => el.close()
  }, [deleting])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      if (action.kind === 'delete') {
        await warehouse.remove(action.row)
        onDone(`Deleted ${color} · ${size} from inventory.`)
      } else {
        const amounts = { price, quantity: Number(quantity) }
        const saved = row
          ? await warehouse.edit(row, amounts)
          : await warehouse.add({ ...amounts, color, size })
        const verb = row ? 'Updated' : saved.version > 1 ? 'Merged stock into' : 'Added'
        onDone(`${verb} ${idLabel(saved.id)}. ${count(saved.quantity)} units in stock.`)
      }
    } catch (cause) {
      setBusy(false)
      setError(cause instanceof Error ? cause.message : 'Unable to save stock.')
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="modal-title"
      onCancel={e => {
        e.preventDefault()
        if (!busy) onClose()
      }}
    >
      <form onSubmit={submit}>
        <header className="dialog-title">
          <h2 id="modal-title">{title}</h2>
          <button type="button" className="icon" aria-label="Close" onClick={onClose} disabled={busy}>
            <X />
          </button>
        </header>
        {row && (
          <div className="summary">
            <img src={`/${row.color}.png`} alt="" width="60" height="60" />
            <div>
              <strong>
                {row.color} · {row.size}
              </strong>
              <p>
                {idLabel(row.id)} · {usd(row.price)} · {count(row.quantity)} units
              </p>
            </div>
          </div>
        )}
        {deleting ? (
          <p className="warning">
            This duck will be removed from the warehouse and will no longer be available for quotes.
          </p>
        ) : (
          <fieldset disabled={busy} className="fields">
            {!row && (
              <>
                <fieldset>
                  <legend>Color</legend>
                  <div className="options">
                    {colors.map(c => (
                      <label key={c}>
                        <input
                          type="radio"
                          name="color"
                          value={c}
                          checked={color === c}
                          onChange={() => setColor(c)}
                        />
                        <img src={`/${c}.png`} alt="" width="46" height="46" />
                        {c}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Size</legend>
                  <div className="options sizes">
                    {sizes.map(s => (
                      <label key={s}>
                        <input
                          type="radio"
                          name="size"
                          value={s}
                          checked={size === s}
                          onChange={() => setSize(s)}
                        />
                        {s}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </>
            )}
            <div className="numbers">
              <label>
                Price (USD)
                <input
                  id="price"
                  inputMode="decimal"
                  type="text"
                  value={price}
                  placeholder="0.00"
                  required
                  pattern="[0-9]{1,6}([.][0-9]{1,2})?"
                  title="Enter a positive price with up to two decimal places"
                  onChange={e => setPrice(e.target.value)}
                />
              </label>
              <label>
                Quantity
                <input
                  type="number"
                  inputMode="numeric"
                  value={quantity}
                  placeholder="0"
                  required
                  min={row ? 0 : 1}
                  max={maxQuantity}
                  step={1}
                  onChange={e => setQuantity(e.target.value)}
                />
              </label>
            </div>
            {price && (Number(price) <= 0 || Number(price) > maxPriceCents / 100) ? (
              <p className="error">Enter a price between $0.01 and {usd(maxPriceCents / 100)}.</p>
            ) : (
              !row &&
              matching && (
                <p className="hint">
                  Matches {idLabel(matching.id)}. These units will be added to the existing{' '}
                  {count(matching.quantity)}.
                </p>
              )
            )}
          </fieldset>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" className="secondary cancel" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="submit"
            className={deleting ? 'danger' : 'primary'}
            disabled={busy || (!deleting && !!price && Number(price) <= 0)}
          >
            {deleting ? <Trash2 /> : row ? <Check /> : <Plus />}
            {busy ? 'Saving…' : deleting ? 'Delete duck' : row ? 'Save changes' : 'Add duck'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
