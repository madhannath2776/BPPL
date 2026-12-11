import * as React from 'react'
import { cn } from '@/utils/cn'

export interface SelectOption {
  value: string
  label: string
}

export interface SelectFieldProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  options: SelectOption[]
  error?: string
}

export const SelectField = React.forwardRef<HTMLSelectElement, SelectFieldProps>(
  ({ className, label, options, error, id, ...props }, ref) => {
    const generatedId = React.useId()
    const selectId = id ?? generatedId
    return (
      <div className="space-y-1.5">
        {label && (
          <label htmlFor={selectId} className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
            {label}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          className={cn(
            'h-10 w-full rounded-xl border border-stadium-border bg-stadium-deep/90 px-3 text-sm text-slate-100 focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/20',
            error && 'border-crimson-500',
            className
          )}
          {...props}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} className="bg-stadium-surface text-slate-100">
              {opt.label}
            </option>
          ))}
        </select>
        {error && <p className="text-xs text-crimson-400">{error}</p>}
      </div>
    )
  }
)
SelectField.displayName = 'SelectField'
