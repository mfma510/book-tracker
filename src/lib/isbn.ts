import type { Book, DuplicateMatch } from "@/types/book";

/**
 * Strip hyphens, spaces, and non-ISBN characters.
 */
export function cleanIsbn(raw: string): string {
  return raw.replace(/[^0-9Xx]/g, "").toUpperCase();
}

export function isValidIsbn10(isbn: string): boolean {
  const cleaned = cleanIsbn(isbn);
  if (!/^\d{9}[\dX]$/.test(cleaned)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(cleaned[i]) * (10 - i);
  }
  const last = cleaned[9] === "X" ? 10 : Number(cleaned[9]);
  sum += last;
  return sum % 11 === 0;
}

export function isValidIsbn13(isbn: string): boolean {
  const cleaned = cleanIsbn(isbn);
  if (!/^\d{13}$/.test(cleaned)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(cleaned[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(cleaned[12]);
}

export function isValidIsbn(raw: string): boolean {
  const cleaned = cleanIsbn(raw);
  return isValidIsbn13(cleaned) || isValidIsbn10(cleaned);
}

export function isbn10To13(isbn10: string): string {
  const cleaned = cleanIsbn(isbn10);
  if (cleaned.length !== 10) return "";
  const core = "978" + cleaned.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(core[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return core + String(check);
}

export function isbn13To10(isbn13: string): string {
  const cleaned = cleanIsbn(isbn13);
  if (cleaned.length !== 13 || !cleaned.startsWith("978")) return "";
  const core = cleaned.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(core[i]) * (10 - i);
  }
  const rem = 11 - (sum % 11);
  const check = rem === 10 ? "X" : rem === 11 ? "0" : String(rem);
  return core + check;
}

export function normalizeIsbnPair(raw: string): { isbn13: string; isbn10: string } {
  const cleaned = cleanIsbn(raw);
  if (cleaned.length === 13) {
    return {
      isbn13: cleaned,
      isbn10: isbn13To10(cleaned),
    };
  }
  if (cleaned.length === 10) {
    return {
      isbn13: isbn10To13(cleaned),
      isbn10: cleaned,
    };
  }
  return { isbn13: cleaned, isbn10: "" };
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenSimilarity(a: string, b: string): number {
  const tokensA = new Set(normalizeText(a).split(" ").filter(Boolean));
  const tokensB = new Set(normalizeText(b).split(" ").filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) intersection++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  return intersection / union;
}

/**
 * Checks exact ISBN match first (across both ISBN-13 and ISBN-10),
 * then falls back to fuzzy Title + Author comparison to catch different editions.
 */
export function findDuplicate(
  books: Book[],
  candidate: {
    isbn13?: string;
    isbn10?: string;
    title?: string;
    authors?: string[];
  },
  excludeId?: string
): DuplicateMatch {
  const cand13 = candidate.isbn13 ? cleanIsbn(candidate.isbn13) : "";
  const cand10 = candidate.isbn10 ? cleanIsbn(candidate.isbn10) : "";
  const derived13 = cand13 || (cand10.length === 10 ? isbn10To13(cand10) : "");
  const derived10 = cand10 || (cand13.length === 13 ? isbn13To10(cand13) : "");

  // 1. Exact ISBN check (ignoring wishlist items only if needed — we check all so user knows it's in DB)
  for (const book of books) {
    if (excludeId && book.id === excludeId) continue;
    const b13 = cleanIsbn(book.isbn13 || "");
    const b10 = cleanIsbn(book.isbn10 || "");

    if (
      (derived13 && b13 && derived13 === b13) ||
      (derived10 && b10 && derived10 === b10)
    ) {
      return {
        type: "exact_isbn",
        matchedBook: book,
        confidence: 1,
      };
    }
  }

  // 2. Fuzzy Title + Author match (for different editions / reprints)
  if (candidate.title && candidate.title.trim().length >= 3) {
    const candTitleNorm = normalizeText(candidate.title);
    const candAuthorsStr = (candidate.authors || []).join(" ");

    let bestMatch: Book | undefined;
    let bestScore = 0;

    for (const book of books) {
      if (excludeId && book.id === excludeId) continue;
      if (!book.title) continue;

      const bookTitleNorm = normalizeText(book.title);
      const titleSim =
        candTitleNorm === bookTitleNorm
          ? 1
          : tokenSimilarity(candTitleNorm, bookTitleNorm);

      if (titleSim < 0.7) continue;

      const bookAuthorsStr = (book.authors || []).join(" ");
      const authorSim =
        candAuthorsStr && bookAuthorsStr
          ? tokenSimilarity(candAuthorsStr, bookAuthorsStr)
          : 0.5;

      const score = titleSim * 0.75 + authorSim * 0.25;
      if (score >= 0.78 && score > bestScore) {
        bestScore = score;
        bestMatch = book;
      }
    }

    if (bestMatch) {
      return {
        type: "fuzzy_title_author",
        matchedBook: bestMatch,
        confidence: Math.round(bestScore * 100) / 100,
      };
    }
  }

  return { type: "none", confidence: 0 };
}
