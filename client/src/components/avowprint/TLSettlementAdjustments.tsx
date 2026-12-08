import React, { useId } from "react";
import {
  TL_ADJUSTMENT_LABEL_MAX,
  TL_MAX_SETTLEMENT_ADJUSTMENTS,
  type TLSettlementAdjustment,
} from "@shared/avowprint";

const inputClass = "mt-1.5 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:cursor-not-allowed disabled:bg-slate-50";
const buttonClass = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:cursor-not-allowed disabled:opacity-50";

export default function TLSettlementAdjustments({ rows = [], onChange, disabled = false }: {
  rows?: TLSettlementAdjustment[];
  onChange: (rows: TLSettlementAdjustment[]) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const update = (index: number, patch: Partial<TLSettlementAdjustment>) => {
    if (!disabled) onChange(rows.map((row, i) => i === index ? { ...row, ...patch } : row));
  };
  return (
    <fieldset className="mt-5 min-w-0 rounded-lg border border-slate-200 p-4" disabled={disabled}>
      <legend className="px-1 text-sm font-semibold text-slate-800">Post-tax settlement adjustments · outside CCC</legend>
      <p id={`${id}-help`} className="text-xs leading-relaxed text-slate-600">
        Add or deduct amounts after the existing salvage, tax and DMV calculation. These rows never change the CCC adjusted value or tax basis. Do not repeat prior damage or other adjustments already included in the CCC valuation.
      </p>
      <div className="mt-3 space-y-3">
        {rows.map((row, index) => (
          <div key={row.id} className="grid min-w-0 gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2" aria-label={`Settlement adjustment ${index + 1}`}>
            <label htmlFor={`${id}-${row.id}-label`} className="block min-w-0 text-xs font-medium text-slate-700 sm:col-span-2">
              Adjustment {index + 1} description
              <input id={`${id}-${row.id}-label`} name={`settlementAdjustments.${index}.label`} value={row.label} disabled={disabled} required maxLength={TL_ADJUSTMENT_LABEL_MAX} className={inputClass} onChange={event => update(index, { label: event.target.value })} />
            </label>
            <label htmlFor={`${id}-${row.id}-type`} className="block min-w-0 text-xs font-medium text-slate-700">
              Adjustment {index + 1} action
              <select id={`${id}-${row.id}-type`} name={`settlementAdjustments.${index}.type`} value={row.type} disabled={disabled} className={inputClass} onChange={event => update(index, { type: event.target.value as TLSettlementAdjustment["type"] })}>
                <option value="addition">Add</option>
                <option value="deduction">Deduct</option>
              </select>
            </label>
            <label htmlFor={`${id}-${row.id}-amount`} className="block min-w-0 text-xs font-medium text-slate-700">
              Adjustment {index + 1} amount ($)
              <input id={`${id}-${row.id}-amount`} name={`settlementAdjustments.${index}.amount`} type="text" inputMode="decimal" value={row.amount} disabled={disabled} required maxLength={40} aria-describedby={`${id}-help`} className={inputClass} onChange={event => update(index, { amount: event.target.value })} />
            </label>
            <button type="button" disabled={disabled} className={`${buttonClass} justify-self-start sm:col-span-2`} aria-label={`Remove adjustment ${index + 1}`} onClick={() => { if (!disabled) onChange(rows.filter((_, i) => i !== index)); }}>
              Remove
            </button>
          </div>
        ))}
      </div>
      <button type="button" className={`${buttonClass} mt-3`} disabled={disabled || rows.length >= TL_MAX_SETTLEMENT_ADJUSTMENTS} onClick={() => {
        if (!disabled && rows.length < TL_MAX_SETTLEMENT_ADJUSTMENTS) onChange([...rows, { id: crypto.randomUUID(), label: "", type: "addition", amount: "" }]);
      }}>+ Add adjustment</button>
      <p className="mt-2 text-xs leading-relaxed text-slate-500">
        Enter a description and a nonnegative dollar amount with at most two decimals for every row, or remove it. Blank amounts are not zero. Up to {TL_MAX_SETTLEMENT_ADJUSTMENTS} rows, {TL_ADJUSTMENT_LABEL_MAX} characters per description. The packet must still fit its fixed pages: if generation reports overflow, shorten descriptions or wording, or combine related adjustments and regenerate. Font sizes and page order stay unchanged.
      </p>
    </fieldset>
  );
}
