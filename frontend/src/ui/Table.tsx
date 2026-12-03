import type { ReactNode } from 'react'

export interface Column<T> {
  label: string
  render: (row: T) => ReactNode
  align?: 'right'
  /** The main cell: shown first and without a label on phones. */
  primary?: boolean
}

/** A table on wide screens; the same rows become cards on phones. */
export function Table<T>({
  caption,
  columns,
  rows,
  rowKey,
}: {
  caption: string
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string
}) {
  // Explicit roles keep the table meaning for screen readers when CSS turns rows into cards.
  return (
    <table className="table" role="table">
      <caption className="visually-hidden">{caption}</caption>
      <thead role="rowgroup">
        <tr role="row">
          {columns.map((c) => (
            <th key={c.label} role="columnheader" scope="col" className={c.align && 'right'}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((row) => (
          <tr key={rowKey(row)} role="row">
            {columns.map((c) => (
              <td
                key={c.label}
                role="cell"
                data-label={c.label}
                className={[c.primary && 'cell-primary', c.align && 'right']
                  .filter(Boolean)
                  .join(' ')}
              >
                {c.render(row)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
