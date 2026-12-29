export type BookStatus = "unread" | "reading" | "finished" | "wishlist";

export type BookSource = "google_books" | "open_library" | "manual";

export interface Book {
  id: string;
  isbn13: string;
  isbn10: string;
  title: string;
  authors: string[];
  publisher: string;
  publishedDate: string;
  pageCount: number | null;
  language: string;
  categories: string[];
  description: string;
  coverUrl: string;
  location: string;
  status: BookStatus;
  quantity: number;
  loanedTo: string;
  loanedDate: string;
  notes: string;
  source: BookSource;
  createdAt: number;
  updatedAt: number;
}

export interface BookLookupResult {
  isbn13: string;
  isbn10: string;
  title: string;
  authors: string[];
  publisher: string;
  publishedDate: string;
  pageCount: number | null;
  language: string;
  categories: string[];
  description: string;
  coverUrl: string;
  source: BookSource;
}

export interface DuplicateMatch {
  type: "exact_isbn" | "fuzzy_title_author" | "none";
  matchedBook?: Book;
  confidence: number;
}

export type ScanMode = "store_check" | "home_batch";
