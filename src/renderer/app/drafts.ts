type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

type Draft = {
  readonly value: string;
  readonly checked: boolean;
  readonly selection: readonly [number, number] | null;
};

export type Drafts = {
  readonly fields: ReadonlyMap<string, Draft>;
  readonly focused: string | null;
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
  field.focus();
  if (draft.selection === null || field instanceof HTMLSelectElement) return;
  field.setSelectionRange(draft.selection[0], draft.selection[1]);
};

export const captureDrafts = (frame: HTMLElement): Drafts => {
  const fields = keyedFields(frame);
  const active = frame.ownerDocument.activeElement;
  return {
    fields: new Map(fields.map(([key, field]) => [key, draftOf(field)] as const)),
    focused: fields.find(([, field]) => field === active)?.[0] ?? null,
  };
};

export const restoreDrafts = (frame: HTMLElement, drafts: Drafts): void => {
  for (const [key, field] of keyedFields(frame)) {
    const draft = drafts.fields.get(key);
    if (draft === undefined) continue;
    writeDraft(field, draft);
    if (drafts.focused === key) focusWith(field, draft);
  }
};
