import React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash2 } from "lucide-react";
import {
  parsePipMoney,
  type PipBillLine,
  type PipProviderType,
} from "@/lib/pipBillReviewRules";

export default function PipBillLineEditor({
  lines,
  disabled,
  onChange,
  onRemove,
  onAdd,
}: {
  lines: PipBillLine[];
  disabled: boolean;
  onChange: (id: string, patch: Partial<PipBillLine>) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm leading-6 text-muted-foreground">
        Correct source details before using a determination. Add line carries
        forward provider, type, service date and place of service—not a second
        charge.
      </p>
      {lines.map((line, index) => (
        <fieldset
          key={line.id}
          disabled={disabled}
          className="min-w-0 rounded-lg border border-border bg-background p-3 text-foreground"
        >
          <legend className="px-1 text-sm font-semibold">
            Bill line {index + 1}
          </legend>
          <div className="grid min-w-0 grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <div className="col-span-2">
              <Label htmlFor={`pip-provider-${line.id}`}>Provider</Label>
              <Input
                id={`pip-provider-${line.id}`}
                value={line.provider}
                onChange={event =>
                  onChange(line.id, { provider: event.target.value })
                }
              />
            </div>
            <div>
              <Label htmlFor={`pip-type-${line.id}`}>Provider type</Label>
              <select
                id={`pip-type-${line.id}`}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={line.providerType}
                onChange={event =>
                  onChange(line.id, {
                    providerType: event.target.value as PipProviderType,
                  })
                }
              >
                {(
                  [
                    "medical",
                    "chiro",
                    "therapy",
                    "imaging",
                    "hospital",
                    "other",
                  ] as PipProviderType[]
                ).map(type => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor={`pip-dos-${line.id}`}>Service date</Label>
              <Input
                id={`pip-dos-${line.id}`}
                type="date"
                className="min-w-0"
                value={line.dos}
                onChange={event =>
                  onChange(line.id, { dos: event.target.value })
                }
              />
            </div>
            <div>
              <Label htmlFor={`pip-pos-${line.id}`}>Place of service</Label>
              <Input
                id={`pip-pos-${line.id}`}
                value={line.pos}
                onChange={event =>
                  onChange(line.id, { pos: event.target.value })
                }
              />
            </div>
            <div>
              <Label htmlFor={`pip-cpt-${line.id}`}>CPT / HCPCS</Label>
              <Input
                id={`pip-cpt-${line.id}`}
                value={line.cpt}
                onChange={event =>
                  onChange(line.id, { cpt: event.target.value })
                }
              />
            </div>
            <div>
              <Label htmlFor={`pip-mod-${line.id}`}>Modifier</Label>
              <Input
                id={`pip-mod-${line.id}`}
                value={line.modifier}
                onChange={event =>
                  onChange(line.id, { modifier: event.target.value })
                }
              />
            </div>
            <div>
              <Label htmlFor={`pip-units-${line.id}`}>Units</Label>
              <Input
                id={`pip-units-${line.id}`}
                type="number"
                min="1"
                value={line.units}
                onChange={event =>
                  onChange(line.id, { units: Number(event.target.value) || 1 })
                }
              />
            </div>
            <div>
              <Label htmlFor={`pip-billed-${line.id}`}>Billed amount</Label>
              <Input
                id={`pip-billed-${line.id}`}
                inputMode="decimal"
                value={line.billed || ""}
                onChange={event =>
                  onChange(line.id, {
                    billed: parsePipMoney(event.target.value),
                  })
                }
              />
            </div>
            <div>
              <Label htmlFor={`pip-dx-${line.id}`}>Diagnosis pointer</Label>
              <Input
                id={`pip-dx-${line.id}`}
                value={line.dxPointer}
                onChange={event =>
                  onChange(line.id, { dxPointer: event.target.value })
                }
              />
            </div>
          </div>
          <div className="mt-3">
            <Label htmlFor={`pip-description-${line.id}`}>Service description from bill (optional)</Label>
            <Input id={`pip-description-${line.id}`} value={line.description || ""} onChange={event => onChange(line.id, { description: event.target.value })} placeholder="Preserve the printed billed service wording; do not infer a description." />
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="mt-3"
            aria-label={`Remove bill line ${index + 1}`}
            onClick={() => onRemove(line.id)}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Remove line
          </Button>
        </fieldset>
      ))}
      <Button variant="outline" disabled={disabled} onClick={onAdd}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        Add line
      </Button>
    </div>
  );
}
