import { createContext, useContext } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select.tsx";

/** `#app`, once it is mounted: where open dropdowns render. */
export const DropdownContainer = createContext<HTMLElement | null>(null);

/**
 * shadcn's Select with its options. The open list renders inside `#app`, so
 * it takes the app's theme and the agent, which reads only `#app`, sees it.
 */
export function Dropdown({
  id,
  value,
  options,
  onChange,
  className,
}: {
  /** The trigger's id, for the `<Label htmlFor>` that names it. */
  id: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  className?: string;
}) {
  const container = useContext(DropdownContainer);
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent container={container}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
