const pad2 = (value: number): string => String(value).padStart(2, "0");

export const dateTimeText = (at: string): string | null => {
  const date = new Date(at);
  return Number.isNaN(date.getTime())
    ? null
    : `${date.getFullYear()}/${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};
