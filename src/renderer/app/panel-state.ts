type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

type Draft = {
  readonly value: string;
  readonly checked: boolean;
  readonly selection: readonly [number, number] | null;
};

export type PanelState = {
  readonly fields: ReadonlyMap<string, Draft>;
  readonly focused: string | null;
  readonly scrolls: ReadonlyMap<string, number>;
};

const FIELD_SELECTOR = "form input[name], form textarea[name], form select[name]";

const keyedFields = (frame: HTMLElement): readonly (readonly [string, Field])[] => {
  const counts = new Map<string, number>();
  return Array.from(frame.querySelectorAll<Field>(FIELD_SELECTOR), (field) => {
    const name = field.getAttribute("name") ?? "";
    const index = counts.get(name) ?? 0;
    counts.set(name, index + 1);
    return [`${name}#${index}`, field] as const;
  });
};

const keyedElements = (frame: HTMLElement): readonly (readonly [string, HTMLElement])[] => {
  const counts = new Map<string, number>();
  return [frame, ...Array.from(frame.querySelectorAll<HTMLElement>("*"))].map((element) => {
    const base = `${element.tagName}|${element.className}`;
    const index = counts.get(base) ?? 0;
    counts.set(base, index + 1);
    return [`${base}#${index}`, element] as const;
  });
};

const selectionOf = (field: Field): readonly [number, number] | null => {
  if (field instanceof HTMLSelectElement) return null;
  const { selectionStart, selectionEnd } = field;
  return selectionStart === null || selectionEnd === null ? null : [selectionStart, selectionEnd];
};

const draftOf = (field: Field): Draft => ({
  value: field.value,
  checked: field instanceof HTMLInputElement && field.checked,
  selection: selectionOf(field),
});

type Undo = () => void;

const writeDraft = (field: Field, draft: Draft): Undo | null => {
  if (field instanceof HTMLSelectElement) {
    const options = Array.from(field.options);
    if (!options.some((option) => option.value === draft.value)) return null;
    const originals = options.map((option) => [option, option.hasAttribute("selected")] as const);
    for (const option of options) option.toggleAttribute("selected", option.value === draft.value);
    return () => {
      for (const [option, selected] of originals) option.toggleAttribute("selected", selected);
    };
  }
  if (field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio")) {
    const original = field.hasAttribute("checked");
    field.toggleAttribute("checked", draft.checked);
    return () => {
      field.toggleAttribute("checked", original);
    };
  }
  if (field.selectionStart === null) {
    const original = field.getAttribute("value");
    field.setAttribute("value", draft.value);
    return () => {
      if (original === null) {
        field.removeAttribute("value");
        return;
      }
      field.setAttribute("value", original);
    };
  }
  if (field.value === draft.value) return null;
  field.setRangeText(draft.value, 0, field.value.length, "end");
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return null;
};

const undoOnReset = (undos: readonly (readonly [HTMLFormElement, Undo])[]): void => {
  for (const form of new Set(undos.map(([owner]) => owner))) {
    const own = undos.filter(([owner]) => owner === form).map(([, undo]) => undo);
    form.addEventListener(
      "reset",
      () => {
        for (const undo of own) undo();
      },
      { once: true },
    );
  }
};

const focusWith = (field: Field, draft: Draft): void => {
  field.focus({ preventScroll: true });
  if (draft.selection === null || field instanceof HTMLSelectElement) return;
  field.setSelectionRange(draft.selection[0], draft.selection[1]);
};

export const capturePanelState = (frame: HTMLElement): PanelState => {
  const fields = keyedFields(frame);
  const active = frame.ownerDocument.activeElement;
  return {
    fields: new Map(fields.map(([key, field]) => [key, draftOf(field)] as const)),
    focused: fields.find(([, field]) => field === active)?.[0] ?? null,
    scrolls: new Map(
      keyedElements(frame)
        .filter(([, element]) => element.scrollTop > 0)
        .map(([key, element]) => [key, element.scrollTop] as const),
    ),
  };
};

const nameOfKey = (key: string): string => key.slice(0, key.lastIndexOf("#"));

export const withoutDrafts = (state: PanelState, names: ReadonlySet<string>): PanelState =>
  names.size === 0 ? state : { ...state, fields: new Map([...state.fields].filter(([key]) => !names.has(nameOfKey(key)))) };

export const restorePanelState = (frame: HTMLElement, state: PanelState): void => {
  const undos: (readonly [HTMLFormElement, Undo])[] = [];
  for (const [key, field] of keyedFields(frame)) {
    const draft = state.fields.get(key);
    if (draft === undefined) continue;
    const undo = writeDraft(field, draft);
    if (undo !== null && field.form !== null) undos.push([field.form, undo]);
    if (state.focused === key) focusWith(field, draft);
  }
  undoOnReset(undos);
  for (const [key, element] of keyedElements(frame)) {
    const top = state.scrolls.get(key);
    if (top !== undefined) element.scrollTo(0, top);
  }
};
