"use client";
/** Add, then − n +. It always sends the quantity wanted, never a step. */
export function Quantity({ name, quantity, disabled, onSet, addLabel = "Add" }: {
  name: string; quantity: number; disabled: boolean; onSet: (quantity: number) => void; addLabel?: string;
}) {
  if (quantity === 0) {
    return <button type="button" className="button ghost add" disabled={disabled} onClick={() => onSet(1)} aria-label={`Add ${name}`}>{addLabel}</button>;
  }
  return (
    <span className="stepper" role="group" aria-label={`Quantity of ${name}`}>
      <button type="button" disabled={disabled} onClick={() => onSet(quantity - 1)} aria-label={quantity === 1 ? `Remove ${name}` : `One less ${name}`}>−</button>
      <output aria-live="polite">{quantity}</output>
      <button type="button" disabled={disabled || quantity >= 50} onClick={() => onSet(quantity + 1)} aria-label={`One more ${name}`}>+</button>
    </span>
  );
}
