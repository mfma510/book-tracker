import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { getFirebaseDb, isFirebaseConfigured } from "@/lib/firebase";
import {
  deleteLocalBook,
  getAllLocalBooks,
  putLocalBook,
  replaceAllLocalBooks,
} from "@/lib/localDb";
import type { Book } from "@/types/book";

const COLLECTION_NAME = "books";

export function subscribeBooks(
  onUpdate: (books: Book[], source: "firebase" | "local") => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let unsubscribed = false;

  // 1. Immediately hydrate from local IndexedDB cache for instant offline-first UX
  getAllLocalBooks()
    .then((localBooks) => {
      if (!unsubscribed) {
        onUpdate(localBooks, isFirebaseConfigured ? "firebase" : "local");
      }
    })
    .catch(() => {});

  // 2. If Firebase is configured, attach real-time Firestore listener
  const db = getFirebaseDb();
  if (!db) {
    return () => {
      unsubscribed = true;
    };
  }

  const q = query(collection(db, COLLECTION_NAME), orderBy("createdAt", "desc"));
  const unsubFirestore = onSnapshot(
    q,
    (snapshot) => {
      if (unsubscribed) return;
      const books: Book[] = snapshot.docs.map((d) => ({
        ...(d.data() as Book),
        id: d.id,
      }));
      onUpdate(books, "firebase");
      // Mirror to IndexedDB in background for offline duplicate checking
      replaceAllLocalBooks(books).catch(() => {});
    },
    (err) => {
      if (onError) onError(err);
    }
  );

  return () => {
    unsubscribed = true;
    unsubFirestore();
  };
}

export async function saveBook(book: Book): Promise<void> {
  // Always persist locally first for instant availability
  await putLocalBook(book);

  const db = getFirebaseDb();
  if (db) {
    await setDoc(doc(db, COLLECTION_NAME, book.id), book, { merge: true });
  }
}

export async function removeBook(id: string): Promise<void> {
  await deleteLocalBook(id);

  const db = getFirebaseDb();
  if (db) {
    await deleteDoc(doc(db, COLLECTION_NAME, id));
  }
}

export async function importBooksBulk(books: Book[]): Promise<number> {
  let count = 0;
  for (const book of books) {
    await saveBook(book);
    count++;
  }
  return count;
}
