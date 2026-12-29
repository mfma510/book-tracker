import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Book } from "@/types/book";

interface BookTrackerDB extends DBSchema {
  books: {
    key: string;
    value: Book;
    indexes: { "by-isbn13": string; "by-updated": number };
  };
}

const DB_NAME = "booktracker-local-db";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<BookTrackerDB>> | null = null;

function getLocalDb() {
  if (typeof window === "undefined") return null;
  if (!dbPromise) {
    dbPromise = openDB<BookTrackerDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("books")) {
          const store = db.createObjectStore("books", { keyPath: "id" });
          store.createIndex("by-isbn13", "isbn13");
          store.createIndex("by-updated", "updatedAt");
        }
      },
    });
  }
  return dbPromise;
}

export async function getAllLocalBooks(): Promise<Book[]> {
  const db = await getLocalDb();
  if (!db) return [];
  const all = await db.getAll("books");
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function putLocalBook(book: Book): Promise<void> {
  const db = await getLocalDb();
  if (!db) return;
  await db.put("books", book);
}

export async function deleteLocalBook(id: string): Promise<void> {
  const db = await getLocalDb();
  if (!db) return;
  await db.delete("books", id);
}

export async function replaceAllLocalBooks(books: Book[]): Promise<void> {
  const db = await getLocalDb();
  if (!db) return;
  const tx = db.transaction("books", "readwrite");
  await tx.store.clear();
  for (const book of books) {
    await tx.store.put(book);
  }
  await tx.done;
}
