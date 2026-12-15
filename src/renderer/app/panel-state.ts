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

const writeDraft = (field: Field, draft: Draft): void => {
  if (field instanceof HTMLSelectElement) {
    const options = Array.from(field.options);
    if (!options.some((option) => option.value === draft.value)) return;
    for (const option of options) option.toggleAttribute("selected", option.value === draft.value);
    return;
  }
  if (field instanceof HTMLTextAreaElement) {
    field.replaceChildren(field.ownerDocument.createTextNode(draft.value));
    return;
  }
  if (field.type === "checkbox" || field.type === "radio") {
    field.toggleAttribute("checked", draft.checked);
    return;
  }
  field.setAttribute("value", draft.value);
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

export const omitPanelFields = (state: PanelState, names: readonly string[]): PanelState => {
  const omitted = (key: string): boolean => names.some((name) => key.startsWith(`${name}#`));
  return {
    fields: new Map(Array.from(state.fields).filter(([key]) => !omitted(key))),
    focused: state.focused !== null && omitted(state.focused) ? null : state.focused,
    scrolls: state.scrolls,
  };
};

export const restorePanelState =(frame: HTMLElement, state: PanelState): void => {
  for (const [key, field] of keyedFields(frame)) {
    const draft = state.fields.get(key);
    if (draft === undefined) continue;
    writeDraft(field, draft);
    if (state.focused === key) focusWith(field, draft);
  }
  for (const [key, element] of keyedElements(frame)) {
    const top = state.scrolls.get(key);
    if (top !== undefined) element.scrollTo(0, top);
  }
};
