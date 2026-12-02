import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { APP_MENU_OPEN_EVENT, appSelectMenuPosition, findAppSelectOption, nextAppSelectOption, type AppSelectOption } from "./appSelectBehavior";

const OPEN_EVENT = APP_MENU_OPEN_EVENT;
/** A fitted menu stops growing here; longer options end in an ellipsis. */
const MAX_FIT_WIDTH = 360;
const useMenuLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function AppSelect({ value, selectedValues, options, label, placeholder = "请选择", valueLabel, className = "", title, triggerIcon, renderOptionIcon, disabled = false, editable = false, inputId, maxLength, menuWidth, menuAlign = "start", onOpen, onChange }: {
  value: string;
  /** Independent option groups can each show their current selection. */
  selectedValues?: readonly string[];
  options: readonly AppSelectOption[];
  label: string;
  /** Shown on the trigger while nothing is chosen; the menu lists only real choices. */
  placeholder?: string;
  /** Shown on the trigger in place of the chosen option's label, e.g. the group it belongs to. */
  valueLabel?: string;
  className?: string;
  title?: string;
  triggerIcon?: ReactNode;
  /** Decorative icon beside each option's label, also shown on the selected trigger. */
  renderOptionIcon?(option: AppSelectOption): ReactNode;
  disabled?: boolean;
  /** Allows typing arbitrary values directly while keeping the themed dropdown for picking suggestions. */
  editable?: boolean;
  /** Connects an editable combobox input to its row label. */
  inputId?: string;
  maxLength?: number;
  /** At least this wide; "fit" sizes it to its longest option. */
  menuWidth?: number | "fit";
  /** Which edge of the trigger a wider menu lines up with. */
  menuAlign?: "start" | "end";
  onOpen?(): void;
  onChange(value: string): void;
}) {
  const id = useId();
  const rootRef = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLSpanElement>(null);
  const searchRef = useRef({ text: "", time: 0 });
  const [open, setOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const query = value.trim().toLocaleLowerCase();
  const visibleOptions = editable && filtering && query
    ? options.filter(option => option.action
      || option.label.toLocaleLowerCase().includes(query)
      || option.value.toLocaleLowerCase().includes(query))
    : options;
  const selectedIndex = visibleOptions.findIndex(option => option.value === value);
  const triggerUnavailable = disabled || options.every(option => option.disabled);
  const optionKey = JSON.stringify(visibleOptions);
  const isSelected = (option: AppSelectOption) => selectedValues ? selectedValues.includes(option.value) : option.value === value;
  const groups: Array<{ label?: string; indices: number[] }> = [];
  visibleOptions.forEach((option, index) => {
    const previous = groups[groups.length - 1];
    if (previous && previous.label === option.group) previous.indices.push(index);
    else groups.push({ label: option.group, indices: [index] });
  });

  const closeMenu = () => { setOpen(false); setFiltering(false); };
  const show = (index?: number) => {
    if (triggerUnavailable || triggerRef.current?.matches(":disabled")) return;
    setFiltering(false);
    const allSelected = options.findIndex(option => option.value === value);
    setActiveIndex(index ?? (allSelected >= 0 && !options[allSelected].disabled ? allSelected : nextAppSelectOption(options, -1, 1)));
    searchRef.current = { text: "", time: 0 };
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }));
    onOpen?.();
    setOpen(true);
  };
  const commit = (index: number) => {
    const option = visibleOptions[index];
    if (!option || option.disabled) return;
    closeMenu();
    (editable ? inputRef.current : triggerRef.current)?.focus({ preventScroll: true });
    if (option.action || !isSelected(option)) onChange(option.value);
  };

  useMenuLayoutEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    const anchorEl = editable ? rootRef.current : triggerRef.current;
    const controlDisabled = editable ? inputRef.current?.matches(":disabled") : triggerRef.current?.matches(":disabled");
    if (!menu || !anchorEl || controlDisabled) { closeMenu(); return; }
    // The top layer escapes scrolling sidebars while keeping editor-control ancestry.
    menu.popover = "manual";
    menu.showPopover();
    const position = () => {
      const anchor = anchorEl.getBoundingClientRect();
      let minimum = menuWidth === "fit" ? undefined : menuWidth;
      if (menuWidth === "fit") { menu.style.width = "max-content"; minimum = Math.min(Math.ceil(menu.getBoundingClientRect().width), MAX_FIT_WIDTH); }
      const rect = appSelectMenuPosition(anchor, { width: window.innerWidth, height: window.innerHeight }, menu.scrollHeight, minimum, undefined, menuAlign);
      Object.assign(menu.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, maxHeight: `${rect.maxHeight}px` });
    };
    position();
    const onScroll = (event: Event) => { if (!(event.target instanceof Node) || !menu.contains(event.target)) closeMenu(); };
    window.addEventListener("resize", position);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      if (menu.matches(":popover-open")) menu.hidePopover();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, editable, triggerUnavailable, optionKey, menuWidth, menuAlign]);

  useMenuLayoutEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    const option = menu?.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`);
    if (!menu || !option) return;
    if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight) menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight;
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) closeMenu(); };
    const closeOther = (event: Event) => { if ((event as CustomEvent<string>).detail !== id) closeMenu(); };
    document.addEventListener("pointerdown", closeOutside, true);
    window.addEventListener(OPEN_EVENT, closeOther);
    window.addEventListener("blur", closeMenu);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      window.removeEventListener(OPEN_EVENT, closeOther);
      window.removeEventListener("blur", closeMenu);
    };
  }, [id, open]);

  const renderOption = (index: number) => {
    const option = visibleOptions[index];
    // Selectable options align their icons after the check; actions leave out that column.
    const icon = renderOptionIcon?.(option);
    return <button key={option.value} type="button" role="option" id={`${id}-option-${index}`}
      className="app-select-option" aria-selected={isSelected(option)} disabled={option.disabled} tabIndex={-1}
      title={option.title}
      data-option-index={index} data-highlighted={index === activeIndex}
      onPointerMove={() => { if (!option.disabled) setActiveIndex(index); }}
      onClick={event => { event.preventDefault(); event.stopPropagation(); commit(index); }}>
      {option.action ? null : <Check size={12} className="app-select-check" aria-hidden="true" />}
      {icon != null ? <span className="app-select-option-icon" aria-hidden="true">{icon}</span> : null}
      <span style={option.style}>{option.label}</span>
      {option.meta ? <small className="app-select-meta">{option.meta}</small> : null}
    </button>;
  };

  return <span className={`app-select${editable ? " app-select-editable" : ""} ${className}`} ref={rootRef} data-open={open}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) closeMenu(); }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey) return;
      if (event.key === "Escape" && open) {
        event.preventDefault(); event.stopPropagation(); closeMenu(); return;
      }
      if (event.key === "Tab") { closeMenu(); return; }
      if (editable) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); event.stopPropagation();
          if (!open) show();
          else setActiveIndex(nextAppSelectOption(visibleOptions, activeIndex, event.key === "ArrowUp" ? -1 : 1));
          return;
        }
        if (event.key === "Enter" && open) {
          event.preventDefault(); event.stopPropagation();
          if (activeIndex >= 0) commit(activeIndex);
          else closeMenu();
        }
        return;
      }
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault(); event.stopPropagation();
        const direction = event.key === "ArrowUp" || event.key === "End" ? -1 : 1;
        const index = event.key === "Home" ? nextAppSelectOption(visibleOptions, -1, 1)
          : event.key === "End" ? nextAppSelectOption(visibleOptions, 0, -1)
          : open ? nextAppSelectOption(visibleOptions, activeIndex, direction) : undefined;
        if (!open) show(index); else setActiveIndex(index ?? -1);
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault(); event.stopPropagation();
        if (open) commit(activeIndex); else show();
        return;
      }
      if (!event.altKey && event.key.length === 1) {
        const now = Date.now();
        const typed = now - searchRef.current.time < 700 ? searchRef.current.text + event.key : event.key;
        let index = findAppSelectOption(visibleOptions, typed, activeIndex - 1);
        if (index < 0) index = findAppSelectOption(visibleOptions, event.key, activeIndex);
        searchRef.current = { text: typed, time: now };
        if (index >= 0) {
          event.preventDefault(); event.stopPropagation();
          if (!open) show(index); else setActiveIndex(index);
          searchRef.current = { text: typed, time: now };
        }
      }
    }}>
    {editable ? <>
      <input ref={inputRef} id={inputId} type="text" className="app-select-input" role="combobox"
        aria-label={label} aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
        title={title ?? visibleOptions[selectedIndex]?.title ?? label}
        value={value} placeholder={placeholder} maxLength={maxLength} spellCheck={false} autoComplete="off" disabled={disabled}
        onClick={() => { if (!open) show(); }}
        onChange={event => {
          onChange(event.target.value);
          setFiltering(true);
          setActiveIndex(-1);
        }} />
      <button ref={triggerRef} type="button" className="app-select-trigger app-select-combo-toggle" tabIndex={-1}
        aria-label={`${label}选项`} aria-haspopup="listbox" aria-expanded={open}
        title={`${label}选项`} disabled={triggerUnavailable}
        onMouseDown={event => event.preventDefault()}
        onClick={() => { inputRef.current?.focus({ preventScroll: true }); if (open && !filtering) closeMenu(); else show(); }}>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
    </> : <button ref={triggerRef} type="button" className="app-select-trigger" role="combobox"
      aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? `${id}-list` : undefined}
      aria-activedescendant={open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
      title={title ?? visibleOptions[selectedIndex]?.title ?? label} disabled={triggerUnavailable} onClick={() => open ? closeMenu() : show()}>
      {triggerIcon ?? <>{selectedIndex >= 0 || value ? renderOptionIcon && selectedIndex >= 0
        ? <span className="app-select-value"><span className="app-select-option-icon" aria-hidden="true">{renderOptionIcon(visibleOptions[selectedIndex])}</span><span>{valueLabel ?? visibleOptions[selectedIndex].label}</span></span>
        : <span style={visibleOptions[selectedIndex]?.style}>{valueLabel ?? visibleOptions[selectedIndex]?.label ?? value}</span>
        : <span className="app-select-placeholder">{placeholder}</span>}<ChevronDown size={12} aria-hidden="true" /></>}
    </button>}
    {open ? <span ref={menuRef} id={`${id}-list`} className="app-select-menu" role="listbox" aria-label={`${label}选项`} aria-multiselectable={selectedValues ? true : undefined}
      onMouseDown={event => event.preventDefault()}>
      {groups.map(group => group.label !== undefined ? <span key={group.indices[0]} className="app-select-group" role="group" aria-label={group.label || undefined}>
        {group.label ? <span className="app-select-group-label" aria-hidden="true">{group.label}</span> : null}
        {group.indices.map(renderOption)}
      </span> : group.indices.map(renderOption))}
    </span> : null}
  </span>;
}
