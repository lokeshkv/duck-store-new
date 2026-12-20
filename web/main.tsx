import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CheckCircle2, Plus, RefreshCw, X } from 'lucide-react'
import '@fontsource-variable/inter'
import type { Duck } from '../src/catalog.ts'
import { count, warehouse } from './api.ts'
import { StockModal, type Action } from './StockModal.tsx'
import { StockTable } from './StockTable.tsx'
import './styles.css'

function Warehouse() {
  const [rows, setRows] = useState<Duck[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [lastSync, setLastSync] = useState('')
  const [action, setAction] = useState<Action | null>(null)
  const sequence = useRef(0)

  async function refresh() {
    const request = ++sequence.current
    setLoading(true)
    setError('')
    try {
      const updated = await warehouse.list()
      if (request !== sequence.current) return
      setRows(updated)
      setLastSync(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
    } catch {
      if (request === sequence.current)
        setError('Unable to refresh stock. Check the connection and try again.')
    } finally {
      if (request === sequence.current) setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 4200)
    return () => window.clearTimeout(timer)
  }, [notice])

  const units = rows?.reduce((sum, row) => sum + row.quantity, 0) ?? 0

  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">
            <img src="/Yellow.png" width="48" height="48" alt="" />
            Duck Store
          </div>
          <div className="sync">
            {lastSync && <span>Last updated {lastSync}</span>}
            <button className="secondary" disabled={loading} onClick={refresh}>
              <RefreshCw className={loading ? 'spin' : ''} />
              Refresh
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="intro">
          <div>
            <h1>Duck Warehouse</h1>
            {rows && (
              <p>
                {count(rows.length)} {rows.length === 1 ? 'variant' : 'variants'}
                <span> · </span>
                {count(units)} {units === 1 ? 'unit' : 'units'} in stock
              </p>
            )}
          </div>
          <button className="primary" onClick={() => setAction({ kind: 'add' })} disabled={!rows}>
            <Plus />
            Add duck
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {rows ? <StockTable rows={rows} open={setAction} /> : loading && <p role="status">Loading stock…</p>}
      </main>
      {action && (
        <StockModal
          action={action}
          rows={rows ?? []}
          onClose={() => setAction(null)}
          onDone={message => {
            setAction(null)
            setNotice(message)
            void refresh()
          }}
        />
      )}
      {notice && (
        <div role="status" className="toast">
          <CheckCircle2 />
          {notice}
          <button aria-label="Dismiss" onClick={() => setNotice('')}>
            <X />
          </button>
        </div>
      )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Warehouse />)
