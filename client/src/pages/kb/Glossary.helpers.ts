export type GlossaryEntry = {
  term: string;
  cat: string;
  def: string;
};

export const GLOSSARY_CATEGORIES = [
  "All",
  "Claims",
  "External",
  "Internal",
  "Legal",
  "TNC",
] as const;
export type GlossaryCategory = (typeof GLOSSARY_CATEGORIES)[number];
export const GLOSSARY_LETTERS = [
  "#",
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""),
];

/** Treat punctuation and spacing as separators, without altering displayed definitions. */
export function normalizeGlossaryText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function searchGlossary(
  entries: readonly GlossaryEntry[],
  query = "",
  category: GlossaryCategory = "All"
): GlossaryEntry[] {
  const normalizedQuery = normalizeGlossaryText(query);
  const tokens = normalizedQuery.split(" ").filter(Boolean);
  const matches = entries
    .filter(entry => category === "All" || entry.cat === category)
    .map(entry => {
      const term = normalizeGlossaryText(entry.term);
      const searchable = `${term} ${normalizeGlossaryText(entry.def)}`;
      if (!tokens.every(token => searchable.includes(token))) return null;
      const rank =
        !normalizedQuery || term === normalizedQuery
          ? 0
          : term.startsWith(normalizedQuery)
            ? 1
            : tokens.every(token => term.includes(token))
              ? 2
              : 3;
      return { entry, rank };
    })
    .filter(
      (match): match is { entry: GlossaryEntry; rank: number } => match !== null
    );

  return matches
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.entry.term.localeCompare(b.entry.term, "en", { numeric: true })
    )
    .map(match => match.entry);
}

export function glossaryLetter(term: string): string {
  return /^[a-z]/i.test(term) ? term[0].toUpperCase() : "#";
}

export function groupGlossary(
  entries: readonly GlossaryEntry[]
): { letter: string; entries: GlossaryEntry[] }[] {
  return GLOSSARY_LETTERS.flatMap(letter => {
    const group = entries.filter(
      entry => glossaryLetter(entry.term) === letter
    );
    return group.length ? [{ letter, entries: group }] : [];
  });
}

export function glossaryGroupId(letter: string): string {
  return `glossary-letter-${letter === "#" ? "numbers" : letter.toLowerCase()}`;
}
