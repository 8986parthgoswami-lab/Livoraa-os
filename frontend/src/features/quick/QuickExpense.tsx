import { useState } from 'react'
import { ReceiptText, TriangleAlert } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import { api, ApiError, newKey, type ExpenseCategory, type PayMode } from '../../lib/client'
import { useAction } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { Chips } from '../../ui/Chips'
import { Dialog } from '../../ui/Dialog'
import { TextField } from '../../ui/Field'
import { ErrorNote } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { isDay, todayIn } from '../bookings/format'
import { CATEGORY_LABEL, isAmount, MODE_LABEL } from '../money/format'
import { rupees } from '../properties/format'
import { announceMoneyChanged, recall, remember } from './remember'

/**
 * Quick Add Expense: amount, category, Save. The property and payment method are remembered on
 * this device; the date is today unless changed.
 */
export function QuickExpense({ onClose }: { onClose: () => void }) {
  const { me, properties = [] } = useWorkspace()
  const active = properties.filter((p) => p.is_active)
  const [memory] = useState(() => recall(me.id))
  const [key, setKey] = useState(newKey)
  const [propertyId, setPropertyId] = useState(
    [memory.expensePropertyId, memory.propertyId].find((id) => active.some((p) => p.id === id)) ??
      (active.length === 1 ? active[0].id : ''),
  )
  const property = active.find((p) => p.id === propertyId)
  const today = todayIn(property?.timezone ?? active[0]?.timezone ?? 'Asia/Kolkata')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const [mode, setMode] = useState<string>(
    memory.expenseMode && memory.expenseMode in MODE_LABEL ? memory.expenseMode : 'cash',
  )
  const [spentOn, setSpentOn] = useState(today)
  const [note, setNote] = useState('')
  const [twin, setTwin] = useState<string>()
  const { busy, error, run } = useAction()
  const toast = useToast()

  const save = (allowDuplicate = false) =>
    run(async () => {
      const body: Record<string, unknown> = {
        property_id: propertyId,
        category: category as ExpenseCategory,
        amount: amount.trim(),
        mode: mode as PayMode,
        spent_on: spentOn,
        client_key: key,
        allow_duplicate: allowDuplicate,
      }
      if (note.trim()) body.note = note.trim()
      try {
        await api('POST', '/expenses', body)
      } catch (e) {
        if (e instanceof ApiError && e.code === 'possible_duplicate') {
          setTwin(e.message)
          return
        }
        throw e
      }
      remember(me.id, { expenseMode: mode, expensePropertyId: propertyId })
      announceMoneyChanged()
      toast(`Expense of ${rupees(amount)} added.`)
      setKey(newKey())
      onClose()
    })

  return (
    <Dialog title="Add expense" variant="editor" onClose={onClose}>
      <form
        className="editor"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="editor-scroll quick">
          <TextField
            label="Amount in ₹"
            value={amount}
            onChange={setAmount}
            inputMode="decimal"
            enterKeyHint="done"
            autoFocus
            check={(v) => (isAmount(v) ? '' : 'Enter an amount, such as 450.')}
            required
          />
          <Chips
            label="Category"
            value={category}
            required
            onChange={setCategory}
            chips={Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label }))}
          />
          {active.length > 1 && (
            <Chips
              label="Property"
              value={propertyId}
              required
              onChange={setPropertyId}
              chips={active.map((p) => ({ value: p.id, label: p.name }))}
            />
          )}
          <Chips
            label="Method"
            value={mode}
            onChange={setMode}
            chips={Object.entries(MODE_LABEL).map(([value, label]) => ({ value, label }))}
          />
          <TextField
            label="Date"
            type="date"
            value={spentOn}
            onChange={setSpentOn}
            max={today}
            check={(v) =>
              !isDay(v) ? 'Choose a date.' : v > today ? 'The date cannot be in the future.' : ''
            }
            required
          />
          <TextField
            label="Note (optional)"
            value={note}
            onChange={setNote}
            maxLength={200}
            hint="What it was for, such as “Gas cylinder”."
          />
          {active.length === 0 && (
            <p className="note">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>There is no active property to add an expense to.</span>
            </p>
          )}
        </div>
        <div className="editor-foot">
          {twin && (
            <div className="note note-warn" role="alert">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>
                {twin} Is this a second one?
                <Button className="btn-small" busy={busy} onClick={() => void save(true)}>
                  Yes, add it
                </Button>
              </span>
            </div>
          )}
          <ErrorNote text={error} />
          <div className="editor-buttons">
            <Button onClick={onClose}>Cancel</Button>
            <Button
              type="submit"
              variant="primary"
              icon={ReceiptText}
              busy={busy}
              disabled={active.length === 0}
            >
              Save expense
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  )
}
