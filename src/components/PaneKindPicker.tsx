import { useId } from 'react'
import { PANE_KIND_LABELS, type PaneKind } from '../state/types'

type Props = { kind: PaneKind; onChange: (kind: PaneKind) => void }

export function PaneKindPicker({ kind, onChange }: Props) {
  const name = useId()

  return (
    <div className="pane-kind-picker" role="radiogroup" aria-label="Terminal type">
      {(Object.keys(PANE_KIND_LABELS) as PaneKind[]).map((option) => (
        <label key={option}>
          <input
            type="radio"
            name={name}
            checked={kind === option}
            onChange={() => onChange(option)}
          />
          {PANE_KIND_LABELS[option]}
        </label>
      ))}
    </div>
  )
}
