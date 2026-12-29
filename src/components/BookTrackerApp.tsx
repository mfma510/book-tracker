"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Barcode,
  BookMarked,
  BookOpen,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  Heart,
  Home,
  Library,
  Loader2,
  LogOut,
  MapPin,
  Plus,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  Upload,
  UserCheck,
  XCircle,
} from "lucide-react";
import type {
  Book,
  BookLookupResult,
  BookStatus,
  DuplicateMatch,
  ScanMode,
} from "@/types/book";
import { cleanIsbn, findDuplicate, normalizeIsbnPair } from "@/lib/isbn";
import {
  importBooksBulk,
  removeBook,
  saveBook,
  subscribeBooks,
} from "@/lib/bookStore";
import { isFirebaseConfigured } from "@/lib/firebase";
import { playFeedback } from "@/lib/audio";
import { exportBooksToCsv, exportBooksToJson } from "@/lib/exportUtils";
import { BarcodeScanner } from "@/components/BarcodeScanner";
import { BookFormModal } from "@/components/BookFormModal";

type ActiveTab = "scan" | "library" | "wishlist" | "settings";

interface ScanResultState {
  isbn: string;
  duplicate: DuplicateMatch;
  lookup?: BookLookupResult;
  notFound?: boolean;
  error?: string;
}

interface BatchLogItem {
  id: string;
  isbn: string;
  title: string;
  outcome: "saved" | "duplicate" | "not_found";
  timestamp: number;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const STATUS_LABELS: Record<BookStatus, string> = {
  unread: "Unread",
  reading: "Reading",
  finished: "Finished",
  wishlist: "Wishlist",
};

const STATUS_COLORS: Record<BookStatus, string> = {
  unread: "bg-slate-800 text-slate-300 border-slate-700",
  reading: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  finished: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  wishlist: "bg-pink-500/15 text-pink-300 border-pink-500/30",
};

interface BookTrackerAppProps {
  userEmail?: string;
  onSignOut?: () => Promise<void>;
}

export function BookTrackerApp({ userEmail, onSignOut }: BookTrackerAppProps) {
  const [books, setBooks] = useState<Book[]>([]);
  const [storageSource, setStorageSource] = useState<"firebase" | "local">(
    isFirebaseConfigured ? "firebase" : "local"
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>("scan");

  // Scanner state
  const [scanMode, setScanMode] = useState<ScanMode>("store_check");
  const [defaultShelf, setDefaultShelf] = useState("Main Shelf");
  const [manualIsbn, setManualIsbn] = useState("");
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResultState | null>(null);
  const [batchLogs, setBatchLogs] = useState<BatchLogItem[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  // Library filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [locationFilter, setLocationFilter] = useState<string>("all");

  // Modal state
  const [modalBook, setModalBook] = useState<Partial<Book> | null>(null);
  const [isEditingModal, setIsEditingModal] = useState(false);

  // PWA Install Prompt
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const unsub = subscribeBooks(
      (list, src) => {
        setBooks(list);
        setStorageSource(src);
      },
      () => {
        setStorageSource("local");
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const ownedBooks = useMemo(
    () => books.filter((b) => b.status !== "wishlist"),
    [books]
  );

  const wishlistBooks = useMemo(
    () => books.filter((b) => b.status === "wishlist"),
    [books]
  );

  const existingLocations = useMemo(() => {
    const set = new Set<string>(["Main Shelf", "Living Room", "Bedroom"]);
    for (const b of books) {
      if (b.location) set.add(b.location);
    }
    return Array.from(set);
  }, [books]);

  const filteredLibrary = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ownedBooks.filter((b) => {
      if (statusFilter === "loaned") {
        if (!b.loanedTo) return false;
      } else if (statusFilter !== "all" && b.status !== statusFilter) {
        return false;
      }

      if (locationFilter !== "all" && b.location !== locationFilter) {
        return false;
      }

      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.authors.some((a) => a.toLowerCase().includes(q)) ||
        b.isbn13.includes(q) ||
        b.isbn10.toLowerCase().includes(q) ||
        b.location.toLowerCase().includes(q) ||
        b.publisher.toLowerCase().includes(q)
      );
    });
  }, [ownedBooks, searchQuery, statusFilter, locationFilter]);

  const stats = useMemo(() => {
    const totalCopies = ownedBooks.reduce((sum, b) => sum + (b.quantity || 1), 0);
    return {
      totalTitles: ownedBooks.length,
      totalCopies,
      unread: ownedBooks.filter((b) => b.status === "unread").length,
      reading: ownedBooks.filter((b) => b.status === "reading").length,
      finished: ownedBooks.filter((b) => b.status === "finished").length,
      loaned: ownedBooks.filter((b) => Boolean(b.loanedTo)).length,
      wishlist: wishlistBooks.length,
    };
  }, [ownedBooks, wishlistBooks]);

  const buildBookFromLookup = (
    lookup: BookLookupResult,
    status: BookStatus = "unread",
    location: string = defaultShelf
  ): Book => {
    const now = Date.now();
    const id = lookup.isbn13
      ? `isbn_${lookup.isbn13}`
      : `book_${crypto.randomUUID()}`;
    return {
      id,
      isbn13: lookup.isbn13,
      isbn10: lookup.isbn10,
      title: lookup.title,
      authors: lookup.authors,
      publisher: lookup.publisher,
      publishedDate: lookup.publishedDate,
      pageCount: lookup.pageCount,
      language: lookup.language,
      categories: lookup.categories,
      description: lookup.description,
      coverUrl: lookup.coverUrl,
      location: location.trim() || "Main Shelf",
      status,
      quantity: 1,
      loanedTo: "",
      loanedDate: "",
      notes: "",
      source: lookup.source,
      createdAt: now,
      updatedAt: now,
    };
  };

  const handleIsbnLookup = async (rawCode: string) => {
    const cleaned = cleanIsbn(rawCode);
    if (cleaned.length !== 10 && cleaned.length !== 13) {
      playFeedback("error");
      showToast("Invalid ISBN format (must be 10 or 13 digits).");
      return;
    }

    playFeedback("scan");
    setIsLookingUp(true);
    setScanResult(null);

    try {
      const pair = normalizeIsbnPair(cleaned);
      // 1. Instant offline exact-ISBN duplicate check BEFORE hitting network
      const exactMatch = findDuplicate(books, {
        isbn13: pair.isbn13,
        isbn10: pair.isbn10,
      });

      if (exactMatch.type === "exact_isbn" && exactMatch.matchedBook) {
        playFeedback("duplicate");
        setScanResult({
          isbn: pair.isbn13 || cleaned,
          duplicate: exactMatch,
        });

        if (scanMode === "home_batch") {
          setBatchLogs((prev) => [
            {
              id: crypto.randomUUID(),
              isbn: pair.isbn13 || cleaned,
              title: exactMatch.matchedBook!.title,
              outcome: "duplicate",
              timestamp: Date.now(),
            },
            ...prev.slice(0, 29),
          ]);
        }
        return;
      }

      // 2. Not in local DB by ISBN — fetch metadata from Google Books / Open Library
      const res = await fetch(`/api/lookup?isbn=${encodeURIComponent(cleaned)}`);
      const data = (await res.json()) as {
        found: boolean;
        book?: BookLookupResult;
        message?: string;
      };

      if (!data.found || !data.book) {
        playFeedback("error");
        setScanResult({
          isbn: pair.isbn13 || cleaned,
          duplicate: { type: "none", confidence: 0 },
          notFound: true,
          error: data.message,
        });

        if (scanMode === "home_batch") {
          setBatchLogs((prev) => [
            {
              id: crypto.randomUUID(),
              isbn: pair.isbn13 || cleaned,
              title: "Not found in API",
              outcome: "not_found",
              timestamp: Date.now(),
            },
            ...prev.slice(0, 29),
          ]);
        }
        return;
      }

      // 3. Fuzzy duplicate check (different edition / reprint of same Title + Author)
      const fuzzyMatch = findDuplicate(books, {
        isbn13: data.book.isbn13,
        isbn10: data.book.isbn10,
        title: data.book.title,
        authors: data.book.authors,
      });

      if (fuzzyMatch.type === "fuzzy_title_author") {
        playFeedback("duplicate");
        setScanResult({
          isbn: data.book.isbn13 || cleaned,
          duplicate: fuzzyMatch,
          lookup: data.book,
        });
        return;
      }

      // 4. Brand new book!
      if (scanMode === "home_batch") {
        const newBook = buildBookFromLookup(data.book, "unread", defaultShelf);
        await saveBook(newBook);
        playFeedback("success");
        setScanResult({
          isbn: newBook.isbn13 || cleaned,
          duplicate: { type: "none", confidence: 0 },
          lookup: data.book,
        });
        setBatchLogs((prev) => [
          {
            id: crypto.randomUUID(),
            isbn: newBook.isbn13 || cleaned,
            title: newBook.title,
            outcome: "saved",
            timestamp: Date.now(),
          },
          ...prev.slice(0, 29),
        ]);
        showToast(`Auto-saved: ${newBook.title}`);
      } else {
        playFeedback("success");
        setScanResult({
          isbn: data.book.isbn13 || cleaned,
          duplicate: { type: "none", confidence: 0 },
          lookup: data.book,
        });
      }
    } catch {
      playFeedback("error");
      setScanResult({
        isbn: cleaned,
        duplicate: { type: "none", confidence: 0 },
        notFound: true,
        error:
          "Could not reach the lookup server (offline). Offline duplicate check confirms this ISBN is not in your library — you can still add it manually.",
      });
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleQuickSave = async (status: BookStatus) => {
    if (!scanResult?.lookup) return;
    const book = buildBookFromLookup(scanResult.lookup, status, defaultShelf);
    await saveBook(book);
    playFeedback("success");
    showToast(
      status === "wishlist"
        ? `Added to Wishlist: ${book.title}`
        : `Saved to Library (${book.location}): ${book.title}`
    );
    setScanResult(null);
  };

  const handleIncrementQuantity = async (book: Book) => {
    const updated: Book = {
      ...book,
      quantity: (book.quantity || 1) + 1,
      updatedAt: Date.now(),
    };
    await saveBook(updated);
    showToast(`Updated "${book.title}" copies to ${updated.quantity}.`);
    setScanResult(null);
  };

  const handleMoveWishlistToCollection = async (book: Book) => {
    const updated: Book = {
      ...book,
      status: "unread",
      updatedAt: Date.now(),
    };
    await saveBook(updated);
    showToast(`Moved "${book.title}" to your Library!`);
  };

  const handleManualIsbnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualIsbn.trim()) return;
    handleIsbnLookup(manualIsbn);
    setManualIsbn("");
  };

  const handleJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Book[];
      if (!Array.isArray(parsed)) throw new Error("Invalid JSON format");
      const count = await importBooksBulk(parsed);
      showToast(`Successfully imported ${count} books!`);
    } catch {
      showToast("Invalid or corrupted JSON file.");
    } finally {
      e.target.value = "";
    }
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === "accepted") {
      setInstallPrompt(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-24 sm:pb-10">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-slate-950/85 backdrop-blur-md border-b border-slate-800/80">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <BookMarked className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight tracking-tight">
                BookTracker
              </h1>
              <p className="text-[11px] text-slate-400 leading-tight">
                {stats.totalTitles} {stats.totalTitles === 1 ? "book" : "books"} in
                library
              </p>
            </div>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden sm:flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
            {(
              [
                { id: "scan", label: "Scan", icon: Barcode },
                { id: "library", label: "Library", icon: Library },
                { id: "wishlist", label: "Wishlist", icon: Heart },
                { id: "settings", label: "Stats", icon: Settings },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    active
                      ? "bg-sky-500 text-slate-950"
                      : "text-slate-400 hover:text-slate-100"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Storage sync pill + Sign Out */}
          <div className="flex items-center gap-2">
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                storageSource === "firebase"
                  ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/25"
                  : "bg-amber-500/10 text-amber-300 border-amber-500/25"
              }`}
              title={
                storageSource === "firebase"
                  ? "Connected to Firebase Firestore"
                  : "Local Mode (IndexedDB) — configure .env.local for Firebase"
              }
            >
              {storageSource === "firebase" ? (
                <>
                  <Cloud className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline">Cloud</span>
                </>
              ) : (
                <>
                  <CloudOff className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline">Local</span>
                </>
              )}
            </div>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                title={userEmail ? `Sign out (${userEmail})` : "Sign out"}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/25 text-xs font-medium transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 text-xs font-medium shadow-xl flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
          {toast}
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 pt-5 space-y-5">
        {/* ================= SCAN TAB ================= */}
        {activeTab === "scan" && (
          <div className="space-y-4">
            {/* Mode Selector */}
            <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-slate-900 border border-slate-800">
              <button
                type="button"
                onClick={() => setScanMode("store_check")}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  scanMode === "store_check"
                    ? "bg-sky-500 text-slate-950 shadow"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <ShoppingBag className="w-4 h-4" />
                Store Mode (Check)
              </button>
              <button
                type="button"
                onClick={() => setScanMode("home_batch")}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  scanMode === "home_batch"
                    ? "bg-emerald-500 text-slate-950 shadow"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Home className="w-4 h-4" />
                Home Mode (Batch)
              </button>
            </div>

            {/* Shelf selector for quick/batch saving */}
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-slate-900/70 border border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <MapPin className="w-4 h-4 text-sky-400" />
                <span>Default shelf location:</span>
              </div>
              <input
                type="text"
                list="default-shelf-list"
                value={defaultShelf}
                onChange={(e) => setDefaultShelf(e.target.value)}
                className="w-40 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 text-right focus:outline-none focus:border-sky-500"
              />
              <datalist id="default-shelf-list">
                {existingLocations.map((loc) => (
                  <option key={loc} value={loc} />
                ))}
              </datalist>
            </div>

            {/* Camera Scanner */}
            <BarcodeScanner
              onDetected={handleIsbnLookup}
              paused={isLookingUp || Boolean(modalBook)}
            />

            {/* Manual ISBN Input */}
            <form onSubmit={handleManualIsbnSubmit} className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={manualIsbn}
                onChange={(e) => setManualIsbn(e.target.value)}
                placeholder="Or enter ISBN manually (e.g. 9780735211292)..."
                className="flex-1 px-4 py-3 rounded-xl bg-slate-900 border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
              <button
                type="submit"
                disabled={isLookingUp || !manualIsbn.trim()}
                className="px-5 py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm transition cursor-pointer disabled:opacity-50"
              >
                Check
              </button>
            </form>

            {/* Loading indicator */}
            {isLookingUp && (
              <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center gap-3 text-sm text-slate-300">
                <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                Checking your library & looking up book details...
              </div>
            )}

            {/* Scan Result Card */}
            {scanResult && !isLookingUp && (
              <div className="rounded-2xl border overflow-hidden shadow-xl bg-slate-900 border-slate-800">
                {/* 1. EXACT DUPLICATE */}
                {scanResult.duplicate.type === "exact_isbn" &&
                  scanResult.duplicate.matchedBook && (
                    <div>
                      <div className="px-5 py-4 bg-rose-500/20 border-b border-rose-500/30 flex items-center gap-3">
                        <XCircle className="w-7 h-7 text-rose-400 shrink-0" />
                        <div>
                          <p className="text-sm font-bold text-rose-200 uppercase tracking-wide">
                            {scanResult.duplicate.matchedBook.status === "wishlist"
                              ? "ALREADY ON YOUR WISHLIST!"
                              : "ALREADY IN YOUR LIBRARY — SKIP BUYING!"}
                          </p>
                          <p className="text-xs text-rose-300/90">
                            ISBN {scanResult.isbn} is already recorded.
                          </p>
                        </div>
                      </div>

                      <div className="p-5 flex gap-4">
                        <BookCover
                          url={scanResult.duplicate.matchedBook.coverUrl}
                          title={scanResult.duplicate.matchedBook.title}
                        />
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <h3 className="font-bold text-slate-100 leading-snug">
                            {scanResult.duplicate.matchedBook.title}
                          </h3>
                          <p className="text-xs text-slate-400">
                            {scanResult.duplicate.matchedBook.authors.join(", ") ||
                              "Unknown author"}
                          </p>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-800 text-sky-300 border border-slate-700">
                              <MapPin className="w-3 h-3" />
                              {scanResult.duplicate.matchedBook.location}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                                STATUS_COLORS[scanResult.duplicate.matchedBook.status]
                              }`}
                            >
                              {STATUS_LABELS[scanResult.duplicate.matchedBook.status]}
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-800 text-slate-300 border border-slate-700">
                              Copies: {scanResult.duplicate.matchedBook.quantity}
                            </span>
                          </div>
                          {scanResult.duplicate.matchedBook.loanedTo && (
                            <p className="text-xs text-amber-300 pt-1">
                              Loaned to:{" "}
                              <strong>{scanResult.duplicate.matchedBook.loanedTo}</strong>
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="px-5 py-3 bg-slate-950/60 border-t border-slate-800 flex flex-wrap gap-2 justify-end">
                        {scanResult.duplicate.matchedBook.status === "wishlist" ? (
                          <button
                            type="button"
                            onClick={() => {
                              handleMoveWishlistToCollection(
                                scanResult.duplicate.matchedBook!
                              );
                              setScanResult(null);
                            }}
                            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer"
                          >
                            Bought → Move to Library
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              handleIncrementQuantity(
                                scanResult.duplicate.matchedBook!
                              )
                            }
                            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                          >
                            + Add Extra Copy (+1)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setModalBook(scanResult.duplicate.matchedBook!);
                            setIsEditingModal(true);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                        >
                          View / Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setScanResult(null)}
                          className="px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-xs font-semibold cursor-pointer"
                        >
                          Skip & Close
                        </button>
                      </div>
                    </div>
                  )}

                {/* 2. FUZZY DUPLICATE (DIFFERENT EDITION) */}
                {scanResult.duplicate.type === "fuzzy_title_author" &&
                  scanResult.duplicate.matchedBook &&
                  scanResult.lookup && (
                    <div>
                      <div className="px-5 py-4 bg-amber-500/20 border-b border-amber-500/30 flex items-center gap-3">
                        <AlertTriangle className="w-7 h-7 text-amber-400 shrink-0" />
                        <div>
                          <p className="text-sm font-bold text-amber-200">
                            WARNING: SIMILAR EDITION ALREADY OWNED!
                          </p>
                          <p className="text-xs text-amber-300/90">
                            Different ISBN, but title/author matches &quot;
                            {scanResult.duplicate.matchedBook.title}&quot; on{" "}
                            {scanResult.duplicate.matchedBook.location}.
                          </p>
                        </div>
                      </div>

                      <div className="p-5 flex gap-4">
                        <BookCover
                          url={scanResult.lookup.coverUrl}
                          title={scanResult.lookup.title}
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <h3 className="font-bold text-slate-100">
                            {scanResult.lookup.title}
                          </h3>
                          <p className="text-xs text-slate-400">
                            {scanResult.lookup.authors.join(", ")}
                          </p>
                          <p className="text-xs text-slate-500">
                            New ISBN: {scanResult.lookup.isbn13}
                          </p>
                        </div>
                      </div>

                      <div className="px-5 py-3 bg-slate-950/60 border-t border-slate-800 flex flex-wrap gap-2 justify-end">
                        <button
                          type="button"
                          onClick={() => handleQuickSave("unread")}
                          className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
                        >
                          Save This Edition Anyway
                        </button>
                        <button
                          type="button"
                          onClick={() => setScanResult(null)}
                          className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                        >
                          Skip
                        </button>
                      </div>
                    </div>
                  )}

                {/* 3. NEW BOOK FOUND */}
                {scanResult.duplicate.type === "none" && scanResult.lookup && (
                  <div>
                    <div className="px-5 py-4 bg-emerald-500/20 border-b border-emerald-500/30 flex items-center gap-3">
                      <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
                      <div>
                        <p className="text-sm font-bold text-emerald-200">
                          {scanMode === "home_batch"
                            ? "AUTO-SAVED TO YOUR LIBRARY!"
                            : "NOT IN YOUR LIBRARY — SAFE TO BUY!"}
                        </p>
                        <p className="text-xs text-emerald-300/90">
                          Source:{" "}
                          {scanResult.lookup.source === "google_books"
                            ? "Google Books"
                            : "Open Library"}{" "}
                          • ISBN {scanResult.lookup.isbn13}
                        </p>
                      </div>
                    </div>

                    <div className="p-5 flex gap-4">
                      <BookCover
                        url={scanResult.lookup.coverUrl}
                        title={scanResult.lookup.title}
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <h3 className="font-bold text-slate-100 leading-snug">
                          {scanResult.lookup.title}
                        </h3>
                        <p className="text-xs text-slate-400">
                          {scanResult.lookup.authors.join(", ") || "Unknown author"}
                        </p>
                        <p className="text-xs text-slate-500">
                          {[
                            scanResult.lookup.publisher,
                            scanResult.lookup.publishedDate,
                            scanResult.lookup.pageCount
                              ? `${scanResult.lookup.pageCount} pages`
                              : "",
                          ]
                            .filter(Boolean)
                            .join(" • ")}
                        </p>
                      </div>
                    </div>

                    {scanMode === "store_check" && (
                      <div className="px-5 py-3 bg-slate-950/60 border-t border-slate-800 flex flex-wrap gap-2 justify-end">
                        <button
                          type="button"
                          onClick={() => handleQuickSave("wishlist")}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-pink-500/15 hover:bg-pink-500/25 text-pink-300 border border-pink-500/30 text-xs font-semibold cursor-pointer"
                        >
                          <Heart className="w-3.5 h-3.5" />
                          Save to Wishlist
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setModalBook({
                              ...scanResult.lookup,
                              location: defaultShelf,
                              status: "unread",
                            });
                            setIsEditingModal(false);
                            setScanResult(null);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                        >
                          Edit & Save
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickSave("unread")}
                          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer"
                        >
                          Save to Library
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 4. NOT FOUND IN API */}
                {scanResult.notFound && (
                  <div className="p-5 space-y-3">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-bold text-slate-100">
                          ISBN {scanResult.isbn} is not in your library, but no API record
                          was found
                        </p>
                        <p className="text-xs text-slate-400 mt-1">
                          {scanResult.error ||
                            "Local, indie, or older editions are sometimes missing from Google Books and Open Library."}
                        </p>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setScanResult(null)}
                        className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-medium cursor-pointer"
                      >
                        Close
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const pair = normalizeIsbnPair(scanResult.isbn);
                          setModalBook({
                            isbn13: pair.isbn13,
                            isbn10: pair.isbn10,
                            location: defaultShelf,
                            status: "unread",
                            source: "manual",
                          });
                          setIsEditingModal(false);
                          setScanResult(null);
                        }}
                        className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer"
                      >
                        Add Manually
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Batch Scan Session Log */}
            {scanMode === "home_batch" && batchLogs.length > 0 && (
              <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-300">
                    Session Scan Log ({batchLogs.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => setBatchLogs([])}
                    className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
                <div className="divide-y divide-slate-800/80 max-h-60 overflow-y-auto">
                  {batchLogs.map((log) => (
                    <div
                      key={log.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-200 truncate">
                          {log.title}
                        </p>
                        <p className="text-[11px] text-slate-500">{log.isbn}</p>
                      </div>
                      {log.outcome === "saved" && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[11px] font-medium shrink-0">
                          Saved
                        </span>
                      )}
                      {log.outcome === "duplicate" && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 text-[11px] font-medium shrink-0">
                          Duplicate (Skipped)
                        </span>
                      )}
                      {log.outcome === "not_found" && (
                        <button
                          type="button"
                          onClick={() => {
                            const pair = normalizeIsbnPair(log.isbn);
                            setModalBook({
                              isbn13: pair.isbn13,
                              isbn10: pair.isbn10,
                              location: defaultShelf,
                              status: "unread",
                              source: "manual",
                            });
                            setIsEditingModal(false);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-300 text-[11px] font-semibold shrink-0 cursor-pointer"
                        >
                          Add Manually
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= LIBRARY TAB ================= */}
        {activeTab === "library" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search title, author, ISBN, or shelf location..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div className="flex gap-2">
                <select
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                >
                  <option value="all">All Shelves</option>
                  {existingLocations.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setModalBook({ location: defaultShelf, status: "unread" });
                    setIsEditingModal(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Manual
                </button>
              </div>
            </div>

            {/* Status filter chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {[
                { id: "all", label: `All (${ownedBooks.length})` },
                { id: "unread", label: `Unread (${stats.unread})` },
                { id: "reading", label: `Reading (${stats.reading})` },
                { id: "finished", label: `Finished (${stats.finished})` },
                { id: "loaned", label: `Loaned (${stats.loaned})` },
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setStatusFilter(chip.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition cursor-pointer border ${
                    statusFilter === chip.id
                      ? "bg-sky-500 text-slate-950 border-sky-400 font-semibold"
                      : "bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {/* Books Grid */}
            {filteredLibrary.length === 0 ? (
              <div className="py-16 text-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/40">
                <BookOpen className="w-10 h-10 text-slate-600 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-300">
                  No books found
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Scan an ISBN barcode or add a book manually to get started.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredLibrary.map((book) => (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => {
                      setModalBook(book);
                      setIsEditingModal(true);
                    }}
                    className="text-left p-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800/80 border border-slate-800 transition flex gap-3.5 cursor-pointer"
                  >
                    <BookCover url={book.coverUrl} title={book.title} small />
                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-100 line-clamp-2 leading-snug">
                          {book.title}
                        </h3>
                        <p className="text-xs text-slate-400 truncate mt-0.5">
                          {book.authors.join(", ") || "Unknown author"}
                        </p>
                        {book.isbn13 && (
                          <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {book.isbn13}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-950 text-sky-300 border border-slate-800">
                          <MapPin className="w-2.5 h-2.5" />
                          {book.location}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-medium border ${
                            STATUS_COLORS[book.status]
                          }`}
                        >
                          {STATUS_LABELS[book.status]}
                        </span>
                        {book.quantity > 1 && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-800 text-slate-200">
                            ×{book.quantity}
                          </span>
                        )}
                        {book.loanedTo && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            <UserCheck className="w-2.5 h-2.5" />
                            {book.loanedTo}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================= WISHLIST TAB ================= */}
        {activeTab === "wishlist" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-100">
                  Wishlist ({wishlistBooks.length})
                </h2>
                <p className="text-xs text-slate-400">
                  Books scanned at bookstores to consider buying later.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalBook({ location: defaultShelf, status: "wishlist" });
                  setIsEditingModal(false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-pink-500/20 hover:bg-pink-500/30 text-pink-200 border border-pink-500/30 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>

            {wishlistBooks.length === 0 ? (
              <div className="py-16 text-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/40">
                <Heart className="w-10 h-10 text-slate-600 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-300">
                  Your wishlist is empty
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Scan a book at a store and tap &quot;Save to Wishlist&quot; if you
                  want to buy it later.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {wishlistBooks.map((book) => (
                  <div
                    key={book.id}
                    className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 flex gap-3.5"
                  >
                    <BookCover url={book.coverUrl} title={book.title} small />
                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-100 line-clamp-2">
                          {book.title}
                        </h3>
                        <p className="text-xs text-slate-400 truncate">
                          {book.authors.join(", ")}
                        </p>
                        {book.notes && (
                          <p className="text-[11px] text-slate-400 mt-1 line-clamp-1">
                            Note: {book.notes}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleMoveWishlistToCollection(book)}
                          className="flex-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-semibold cursor-pointer"
                        >
                          Bought → Library
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setModalBook(book);
                            setIsEditingModal(true);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================= STATS & SETTINGS TAB ================= */}
        {activeTab === "settings" && (
          <div className="space-y-5">
            {/* Stats Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <StatCard label="Unique Titles" value={stats.totalTitles} accent="text-sky-400" />
              <StatCard label="Total Copies" value={stats.totalCopies} accent="text-indigo-400" />
              <StatCard label="Finished" value={stats.finished} accent="text-emerald-400" />
              <StatCard label="Reading" value={stats.reading} accent="text-cyan-400" />
              <StatCard label="Loaned Out" value={stats.loaned} accent="text-amber-400" />
              <StatCard label="Wishlist" value={stats.wishlist} accent="text-pink-400" />
            </div>

            {/* PWA Install */}
            {installPrompt && (
              <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-sky-200">
                    Install BookTracker as an App (PWA)
                  </p>
                  <p className="text-xs text-sky-300/80">
                    Launch directly from your home screen and check duplicates offline.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleInstallPwa}
                  className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold shrink-0 cursor-pointer"
                >
                  Install
                </button>
              </div>
            )}

            {/* Firebase Connection Status */}
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-100">
                  Database Status
                </h3>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                    storageSource === "firebase"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-amber-500/15 text-amber-300"
                  }`}
                >
                  {storageSource === "firebase"
                    ? "Firebase Firestore Active"
                    : "Local Mode (IndexedDB)"}
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {storageSource === "firebase"
                  ? "Your book library is synced in real time with Firebase Firestore and cached locally on this device for instant offline duplicate checks at bookstores."
                  : "The app is currently storing data locally in your browser (IndexedDB). To enable Firebase Cloud Sync, copy .env.local.example to .env.local and add your Firebase project keys."}
              </p>
              {userEmail && (
                <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs">
                  <span className="text-slate-400">
                    Signed in as:{" "}
                    <strong className="text-slate-200">{userEmail}</strong>
                  </span>
                  {onSignOut && (
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="text-rose-400 hover:text-rose-300 font-semibold cursor-pointer"
                    >
                      Sign Out
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Backup & Export */}
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
              <h3 className="text-sm font-bold text-slate-100">
                Export & Backup Data
              </h3>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => exportBooksToCsv(books)}
                  disabled={books.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-4 h-4 text-emerald-400" />
                  Export CSV (Excel)
                </button>
                <button
                  type="button"
                  onClick={() => exportBooksToJson(books)}
                  disabled={books.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-4 h-4 text-sky-400" />
                  Backup JSON
                </button>
                <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold cursor-pointer">
                  <Upload className="w-4 h-4 text-amber-400" />
                  Import JSON
                  <input
                    type="file"
                    accept="application/json"
                    onChange={handleJsonImport}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-950/95 backdrop-blur-md border-t border-slate-800 px-2 py-2">
        <div className="grid grid-cols-4 gap-1">
          {(
            [
              { id: "scan", label: "Scan", icon: Barcode },
              { id: "library", label: "Library", icon: Library },
              { id: "wishlist", label: "Wishlist", icon: Heart },
              { id: "settings", label: "Stats", icon: Settings },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-medium transition cursor-pointer ${
                  active
                    ? "text-sky-400 bg-sky-500/10"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Add / Edit Book Modal */}
      {modalBook && (
        <BookFormModal
          initialBook={modalBook}
          isEditing={isEditingModal}
          existingLocations={existingLocations}
          onSave={async (book) => {
            await saveBook(book);
            showToast(
              isEditingModal
                ? `Updated "${book.title}".`
                : `Saved "${book.title}"!`
            );
          }}
          onDelete={async (id) => {
            await removeBook(id);
            showToast("Book deleted.");
          }}
          onClose={() => setModalBook(null)}
        />
      )}
    </div>
  );
}

function BookCover({
  url,
  title,
  small = false,
}: {
  url?: string;
  title: string;
  small?: boolean;
}) {
  return (
    <div
      className={`${
        small ? "w-16 h-24" : "w-20 h-28"
      } rounded-xl bg-slate-800 border border-slate-700 overflow-hidden flex items-center justify-center shrink-0`}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={title}
          className="w-full h-full object-cover"
          loading="lazy"
        />
      ) : (
        <BookOpen className="w-6 h-6 text-slate-500" />
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent: string;
}) {
  return (
    <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
      <p className="text-xs text-slate-400">{label}</p>
      <p className={`text-2xl font-bold mt-1 ${accent}`}>{value}</p>
    </div>
  );
}
