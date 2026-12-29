import { NextResponse } from "next/server";
import { cleanIsbn, normalizeIsbnPair } from "@/lib/isbn";
import type { BookLookupResult } from "@/types/book";

interface GoogleBooksVolumeInfo {
  title?: string;
  subtitle?: string;
  authors?: string[];
  publisher?: string;
  publishedDate?: string;
  pageCount?: number;
  language?: string;
  categories?: string[];
  description?: string;
  imageLinks?: {
    thumbnail?: string;
    smallThumbnail?: string;
  };
  industryIdentifiers?: Array<{
    type: string;
    identifier: string;
  }>;
}

interface OpenLibraryBookData {
  title?: string;
  subtitle?: string;
  authors?: Array<{ name: string }>;
  publishers?: Array<{ name: string }>;
  publish_date?: string;
  number_of_pages?: number;
  subjects?: Array<{ name: string }>;
  cover?: {
    large?: string;
    medium?: string;
    small?: string;
  };
  excerpts?: Array<{ text: string }>;
}

function toHttps(url?: string): string {
  if (!url) return "";
  return url.replace(/^http:\/\//i, "https://");
}

async function fetchGoogleBooks(isbn: string): Promise<BookLookupResult | null> {
  try {
    const apiKey = process.env.GOOGLE_BOOKS_API_KEY;
    const url = new URL("https://www.googleapis.com/books/v1/volumes");
    url.searchParams.set("q", `isbn:${isbn}`);
    url.searchParams.set("maxResults", "1");
    if (apiKey) url.searchParams.set("key", apiKey);

    const res = await fetch(url.toString(), {
      next: { revalidate: 86400 },
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      items?: Array<{ volumeInfo?: GoogleBooksVolumeInfo }>;
    };
    const info = data.items?.[0]?.volumeInfo;
    if (!info || !info.title) return null;

    const ids = info.industryIdentifiers || [];
    const found13 = ids.find((i) => i.type === "ISBN_13")?.identifier;
    const found10 = ids.find((i) => i.type === "ISBN_10")?.identifier;
    const pair = normalizeIsbnPair(found13 || found10 || isbn);

    const fullTitle = info.subtitle ? `${info.title}: ${info.subtitle}` : info.title;

    return {
      isbn13: found13 ? cleanIsbn(found13) : pair.isbn13,
      isbn10: found10 ? cleanIsbn(found10) : pair.isbn10,
      title: fullTitle,
      authors: info.authors || [],
      publisher: info.publisher || "",
      publishedDate: info.publishedDate || "",
      pageCount: typeof info.pageCount === "number" ? info.pageCount : null,
      language: info.language || "",
      categories: info.categories || [],
      description: info.description || "",
      coverUrl: toHttps(info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail),
      source: "google_books",
    };
  } catch {
    return null;
  }
}

async function fetchOpenLibrary(isbn: string): Promise<BookLookupResult | null> {
  try {
    const url = `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(
      isbn
    )}&format=json&jscmd=data`;
    const res = await fetch(url, {
      next: { revalidate: 86400 },
    });
    if (!res.ok) return null;

    const data = (await res.json()) as Record<string, OpenLibraryBookData>;
    const info = data[`ISBN:${isbn}`];
    if (!info || !info.title) return null;

    const pair = normalizeIsbnPair(isbn);
    const fullTitle = info.subtitle ? `${info.title}: ${info.subtitle}` : info.title;

    return {
      isbn13: pair.isbn13,
      isbn10: pair.isbn10,
      title: fullTitle,
      authors: (info.authors || []).map((a) => a.name).filter(Boolean),
      publisher: info.publishers?.[0]?.name || "",
      publishedDate: info.publish_date || "",
      pageCount: typeof info.number_of_pages === "number" ? info.number_of_pages : null,
      language: "",
      categories: (info.subjects || [])
        .slice(0, 4)
        .map((s) => s.name)
        .filter(Boolean),
      description: info.excerpts?.[0]?.text || "",
      coverUrl: toHttps(info.cover?.large || info.cover?.medium || info.cover?.small),
      source: "open_library",
    };
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawIsbn = searchParams.get("isbn") || "";
  const cleaned = cleanIsbn(rawIsbn);

  if (cleaned.length !== 10 && cleaned.length !== 13) {
    return NextResponse.json(
      {
        found: false,
        message: "Invalid ISBN format. Please enter a 10 or 13 digit ISBN.",
      },
      { status: 400 }
    );
  }

  const pair = normalizeIsbnPair(cleaned);
  const queryIsbn = pair.isbn13 || cleaned;

  // 1. Try Google Books first
  let book = await fetchGoogleBooks(queryIsbn);

  // 2. Fallback to Open Library if not found, or enrich missing cover
  if (!book) {
    book = await fetchOpenLibrary(queryIsbn);
  } else if (!book.coverUrl) {
    const olBook = await fetchOpenLibrary(queryIsbn);
    if (olBook?.coverUrl) {
      book.coverUrl = olBook.coverUrl;
    }
  }

  if (!book) {
    return NextResponse.json({
      found: false,
      isbn13: pair.isbn13,
      isbn10: pair.isbn10,
      message:
        "Book details were not found on Google Books or Open Library. You can add it manually.",
    });
  }

  return NextResponse.json({
    found: true,
    book,
  });
}
