import { useId } from "react";
import type { AcquisitionChoices } from "../../application/ports/acquisition-choices";

export function ProviderChoiceFieldset({
  choices,
  value,
  onChange,
  disabled = false,
}: {
  choices: AcquisitionChoices;
  value: string;
  onChange: (choiceId: string) => void;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <fieldset disabled={disabled}>
      <legend className="text-sm font-medium text-gray-700">
        {choices.label}
      </legend>
      <div className="flex flex-wrap gap-x-4">
        {choices.options.map((option) => (
          <label
            key={option.id}
            className="ui-hit-target inline-flex items-center gap-2 text-sm text-gray-700"
          >
            <input
              type="radio"
              className="ui-focus"
              name={name}
              checked={value === option.id}
              onChange={() => onChange(option.id)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
