import type { ComponentPropsWithoutRef } from "react";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";

import "./ui-controls.css";

export interface SelectProps extends Omit<
  ComponentPropsWithoutRef<"select">,
  "children" | "onChange" | "onSelect"
> {
  options: Array<{ value: string; label: string; disabled?: boolean }>;
  placeholder?: string;
  /** Native-select-shaped event so existing callers keep working unchanged. */
  onChange?: (event: { target: { value: string }; currentTarget: { value: string } }) => void;
}

export function Select({
  options,
  placeholder,
  className,
  value,
  defaultValue,
  onChange,
  disabled,
  name,
  title,
  id,
  "aria-label": ariaLabel,
  ...props
}: SelectProps) {
  const dataProps = Object.fromEntries(
    Object.entries(props).filter(([key]) => key.startsWith("data-")),
  );

  return (
    <span className={`ui-select${className ? ` ${className}` : ""}`} data-slot="select">
      <SelectPrimitive.Root
        value={typeof value === "string" ? value : undefined}
        defaultValue={typeof defaultValue === "string" ? defaultValue : undefined}
        disabled={disabled}
        name={name}
        onValueChange={(next) =>
          onChange?.({ target: { value: next }, currentTarget: { value: next } })
        }
      >
        <SelectPrimitive.Trigger
          className="ui-select-trigger"
          data-slot="select-trigger"
          id={id}
          title={title}
          aria-label={ariaLabel}
          {...dataProps}
        >
          {/* Radix drops className on Value, so ui-controls.css targets this span via the trigger. */}
          <SelectPrimitive.Value placeholder={placeholder} />
          <SelectPrimitive.Icon asChild>
            <ChevronDown className="ui-select-chevron" size={13} aria-hidden="true" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            className="ui-select-content"
            data-slot="select-content"
            position="popper"
            sideOffset={4}
            collisionPadding={8}
          >
            <SelectPrimitive.ScrollUpButton className="ui-select-scroll-button">
              <ChevronUp size={13} aria-hidden="true" />
            </SelectPrimitive.ScrollUpButton>
            <SelectPrimitive.Viewport className="ui-select-viewport">
              {options.map((option) => (
                <SelectPrimitive.Item
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  className="ui-select-item"
                >
                  <SelectPrimitive.ItemIndicator className="ui-select-indicator">
                    <Check size={13} aria-hidden="true" />
                  </SelectPrimitive.ItemIndicator>
                  <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
            <SelectPrimitive.ScrollDownButton className="ui-select-scroll-button">
              <ChevronDown size={13} aria-hidden="true" />
            </SelectPrimitive.ScrollDownButton>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </span>
  );
}
