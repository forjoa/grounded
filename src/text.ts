const STOPWORDS = new Set(
  (
    "a an and are as at be by can do does for from has have how i if in into is it its of on or so that the their " +
    "then there these this to was what when where which who why will with you your " +
    "el la los las un una unos unas y o de del al en con por para que es son se su sus como cuando donde"
  ).split(" "),
);

/** Lowercase, strip accents, split on non-letters/digits, drop stopwords, light stemming. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map(stem);
}

/** Deliberately tiny suffix stripper: enough to match plurals and -ing/-ed forms. */
export function stem(token: string): string {
  if (token.length <= 4) return token;
  for (const suffix of ["ies", "ing", "ed", "es", "s"]) {
    if (token.endsWith(suffix) && token.length - suffix.length >= 3) {
      return suffix === "ies" ? token.slice(0, -3) + "y" : token.slice(0, -suffix.length);
    }
  }
  return token;
}
