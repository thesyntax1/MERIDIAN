/** Fold accents and the dotless i for keyboard-friendly search in Turkish labels and SKUs. */
export const searchKey = (value: string) => value.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i").replace(/\s+/g, " ").trim();

export function searchRank(needle: string, label: string, context = "") {
  if (!needle) return Infinity;
  const key = searchKey(label);
  if (key === needle) return 0;
  if (key.startsWith(needle)) return 1;
  if (key.includes(needle)) return 2;
  const extra = searchKey(context);
  if (extra === needle) return 0;
  if (extra.includes(needle) || needle.split(" ").every((word) => `${key} ${extra}`.includes(word))) return 3;
  return Infinity;
}
