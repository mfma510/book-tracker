"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  Cloud,
  CloudOff,
  Crown,
  Download,
  Gamepad2,
  Heart,
  Home,
  Library,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Plus,
  ScanBarcode,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Trophy,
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
  unread: "To Read",
  reading: "Reading",
  finished: "Finished!",
  wishlist: "Wish List",
};

const STATUS_COLORS: Record<BookStatus, string> = {
  unread: "bg-[#e0f2fe] text-slate-900",
  reading: "bg-[#ffd43b] text-slate-900",
  finished: "bg-[#4ade80] text-slate-900",
  wishlist: "bg-[#ff94c2] text-slate-900",
};

function getReaderLevel(totalTitles: number, finishedCount: number) {
  const xp = totalTitles * 10 + finishedCount * 25;
  if (xp >= 500) return { level: 5, title: "Grand Book Master", xp, nextXp: 500, pct: 100 };
  if (xp >= 250) return { level: 4, title: "Library Champion", xp, nextXp: 500, pct: Math.round(((xp - 250) / 250) * 100) };
  if (xp >= 120) return { level: 3, title: "Story Hero", xp, nextXp: 250, pct: Math.round(((xp - 120) / 130) * 100) };
  if (xp >= 40) return { level: 2, title: "Page Explorer", xp, nextXp: 120, pct: Math.round(((xp - 40) / 80) * 100) };
  return { level: 1, title: "Book Rookie", xp, nextXp: 40, pct: Math.round((xp / 40) * 100) };
}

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

  const readerLevel = useMemo(
    () => getReaderLevel(stats.totalTitles, stats.finished),
    [stats.totalTitles, stats.finished]
  );

  const achievements = useMemo(
    () => [
      {
        id: "first",
        name: "First Book!",
        desc: "Save your 1st book",
        unlocked: stats.totalTitles >= 1,
        color: "bg-[#ffd43b]",
      },
      {
        id: "five",
        name: "Book Explorer",
        desc: "Collect 5 books",
        unlocked: stats.totalTitles >= 5,
        color: "bg-[#38bdf8]",
      },
      {
        id: "ten",
        name: "10 Books Club",
        desc: "Collect 10 books",
        unlocked: stats.totalTitles >= 10,
        color: "bg-[#4ade80]",
      },
      {
        id: "finisher",
        name: "Story Finisher",
        desc: "Finish reading 1 book",
        unlocked: stats.finished >= 1,
        color: "bg-[#ff94c2]",
      },
      {
        id: "super_reader",
        name: "Super Reader",
        desc: "Finish 5 books!",
        unlocked: stats.finished >= 5,
        color: "bg-[#c084fc]",
      },
      {
        id: "wisher",
        name: "Star Wisher",
        desc: "Add to your Wish List",
        unlocked: stats.wishlist >= 1,
        color: "bg-[#fb923c]",
      },
    ],
    [stats]
  );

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
      showToast("Oops! ISBN needs 10 or 13 numbers.");
      return;
    }

    playFeedback("scan");
    setIsLookingUp(true);
    setScanResult(null);

    try {
      const pair = normalizeIsbnPair(cleaned);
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
              title: "Not found online",
              outcome: "not_found",
              timestamp: Date.now(),
            },
            ...prev.slice(0, 29),
          ]);
        }
        return;
      }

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
        showToast(`1-UP! Auto-saved "${newBook.title}"!`);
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
          "No internet right now, but good news — this ISBN is NOT in your library yet! You can add it manually.",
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
        ? `Added to Wish List: ${book.title}!`
        : `Awesome! Saved "${book.title}" to ${book.location}!`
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
    showToast(`Now you have ${updated.quantity} copies of "${book.title}"!`);
    setScanResult(null);
  };

  const handleMoveWishlistToCollection = async (book: Book) => {
    const updated: Book = {
      ...book,
      status: "unread",
      updatedAt: Date.now(),
    };
    await saveBook(updated);
    playFeedback("success");
    showToast(`1-UP! Moved "${book.title}" to My Books!`);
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
      showToast(`Imported ${count} books!`);
    } catch {
      showToast("Oops! That JSON file could not be read.");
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

  const navItems = [
    { id: "scan", label: "Scan!", icon: ScanBarcode, activeBg: "bg-[#ffd43b] text-slate-900" },
    { id: "library", label: "My Books", icon: Library, activeBg: "bg-[#38bdf8] text-slate-900" },
    { id: "wishlist", label: "Wish List", icon: Star, activeBg: "bg-[#ff94c2] text-slate-900" },
    { id: "settings", label: "Trophies", icon: Trophy, activeBg: "bg-[#4ade80] text-slate-900" },
  ] as const;

  return (
    <div className="min-h-screen pb-28 sm:pb-12">
      {/* Nintendo Red Top Header */}
      <header className="sticky top-0 z-30 bg-[#e60012] border-b-[3px] border-slate-900 shadow-[0_4px_0_#1e293b]">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#ffd43b] border-2 border-slate-900 shadow-[0_2px_0_#1e293b] flex items-center justify-center text-slate-900 shrink-0">
              <Gamepad2 className="w-6 h-6 stroke-[2.5]" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-black leading-none tracking-tight text-white drop-shadow-[0_2px_0_#1e293b] truncate">
                BookTracker
              </h1>
              <div className="flex items-center gap-1.5 mt-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#ffd43b] text-slate-900 text-[10px] font-black border border-slate-900 leading-none">
                  <Crown className="w-2.5 h-2.5" />
                  Lv.{readerLevel.level}
                </span>
                <span className="text-[11px] font-extrabold text-red-100 truncate">
                  {stats.totalTitles} {stats.totalTitles === 1 ? "Book" : "Books"}
                </span>
              </div>
            </div>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden sm:flex items-center gap-1.5 bg-slate-900/20 p-1 rounded-2xl border-2 border-slate-900/30">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${
                    active
                      ? `${item.activeBg} border-2 border-slate-900 shadow-[0_2px_0_#1e293b]`
                      : "text-white hover:bg-white/15"
                  }`}
                >
                  <Icon className="w-4 h-4 stroke-[2.5]" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Storage sync pill + Sign Out */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black game-pill ${
                storageSource === "firebase"
                  ? "bg-[#4ade80] text-slate-900"
                  : "bg-[#ffd43b] text-slate-900"
              }`}
              title={
                storageSource === "firebase"
                  ? "Saved safely in Firebase Cloud"
                  : "Local Mode (IndexedDB)"
              }
            >
              {storageSource === "firebase" ? (
                <>
                  <Cloud className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span className="hidden xs:inline">Cloud</span>
                </>
              ) : (
                <>
                  <CloudOff className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span className="hidden xs:inline">Local</span>
                </>
              )}
            </div>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                title={userEmail ? `Sign out (${userEmail})` : "Sign out"}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white text-slate-900 text-xs font-black game-btn cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 stroke-[2.5]" />
                <span className="hidden md:inline">Exit</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Playful Toast Notification */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl bg-[#ffd43b] border-[3px] border-slate-900 shadow-[0_5px_0_#1e293b] text-slate-900 text-xs sm:text-sm font-black flex items-center gap-2 max-w-[90vw]">
          <Sparkles className="w-4 h-4 shrink-0 stroke-[2.5]" />
          <span>{toast}</span>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 pt-5 space-y-5">
        {/* ================= SCAN TAB ================= */}
        {activeTab === "scan" && (
          <div className="space-y-4">
            {/* Mode Selector (Joy-Con Style) */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setScanMode("store_check")}
                className={`flex items-center justify-center gap-2 py-3 px-3 rounded-2xl text-xs sm:text-sm font-black game-btn cursor-pointer ${
                  scanMode === "store_check"
                    ? "bg-[#00a3ff] text-white"
                    : "bg-white text-slate-700"
                }`}
              >
                <ShoppingBag className="w-4 h-4 stroke-[2.5]" />
                Shop Mode (Check!)
              </button>
              <button
                type="button"
                onClick={() => setScanMode("home_batch")}
                className={`flex items-center justify-center gap-2 py-3 px-3 rounded-2xl text-xs sm:text-sm font-black game-btn cursor-pointer ${
                  scanMode === "home_batch"
                    ? "bg-[#22c55e] text-white"
                    : "bg-white text-slate-700"
                }`}
              >
                <Home className="w-4 h-4 stroke-[2.5]" />
                Home Quest (Fast!)
              </button>
            </div>

            {/* Shelf selector */}
            <div className="game-card rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-slate-800">
                <span className="w-7 h-7 rounded-xl bg-[#ffd43b] border-2 border-slate-900 flex items-center justify-center">
                  <MapPin className="w-4 h-4 stroke-[2.5]" />
                </span>
                <span>Save to Shelf:</span>
              </div>
              <input
                type="text"
                list="default-shelf-list"
                value={defaultShelf}
                onChange={(e) => setDefaultShelf(e.target.value)}
                className="w-40 px-3 py-1.5 rounded-xl bg-[#f0f9ff] border-2 border-slate-900 text-xs sm:text-sm font-black text-slate-900 text-right focus:outline-none focus:bg-white"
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
            <form onSubmit={handleManualIsbnSubmit} className="flex gap-2.5">
              <input
                type="text"
                inputMode="numeric"
                value={manualIsbn}
                onChange={(e) => setManualIsbn(e.target.value)}
                placeholder="Or type ISBN number (e.g. 9780735211292)..."
                className="flex-1 px-4 py-3 rounded-2xl bg-white border-[3px] border-slate-900 shadow-[0_4px_0_#1e293b] text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-[#fffbeb]"
              />
              <button
                type="submit"
                disabled={isLookingUp || !manualIsbn.trim()}
                className="px-5 py-3 rounded-2xl bg-[#ffd43b] text-slate-900 font-black text-sm game-btn cursor-pointer disabled:opacity-50"
              >
                Check!
              </button>
            </form>

            {/* Loading indicator */}
            {isLookingUp && (
              <div className="game-card rounded-3xl p-6 flex items-center justify-center gap-3 text-sm font-black text-slate-800 bg-[#fef9c3]">
                <Loader2 className="w-6 h-6 animate-spin text-[#e60012]" />
                Searching the Book World...
              </div>
            )}

            {/* Scan Result Card */}
            {scanResult && !isLookingUp && (
              <div className="game-card rounded-3xl overflow-hidden">
                {/* 1. EXACT DUPLICATE */}
                {scanResult.duplicate.type === "exact_isbn" &&
                  scanResult.duplicate.matchedBook && (
                    <div>
                      <div className="px-5 py-4 bg-[#e60012] border-b-[3px] border-slate-900 flex items-center gap-3 text-white">
                        <div className="w-10 h-10 rounded-2xl bg-white text-[#e60012] border-2 border-slate-900 flex items-center justify-center shrink-0">
                          <XCircle className="w-6 h-6 stroke-[2.5]" />
                        </div>
                        <div>
                          <p className="text-sm sm:text-base font-black uppercase tracking-wide drop-shadow-[0_1px_0_#1e293b]">
                            {scanResult.duplicate.matchedBook.status === "wishlist"
                              ? "ALREADY ON YOUR WISH LIST!"
                              : "HOLD ON! YOU ALREADY HAVE THIS!"}
                          </p>
                          <p className="text-xs font-bold text-red-100">
                            Skip buying it! ISBN {scanResult.isbn} is already saved.
                          </p>
                        </div>
                      </div>

                      <div className="p-5 flex gap-4 bg-white">
                        <BookCover
                          url={scanResult.duplicate.matchedBook.coverUrl}
                          title={scanResult.duplicate.matchedBook.title}
                        />
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <h3 className="font-black text-slate-900 leading-snug text-base">
                            {scanResult.duplicate.matchedBook.title}
                          </h3>
                          <p className="text-xs font-bold text-slate-600">
                            {scanResult.duplicate.matchedBook.authors.join(", ") ||
                              "Unknown author"}
                          </p>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-[#e0f2fe] text-slate-900 game-pill">
                              <MapPin className="w-3 h-3" />
                              {scanResult.duplicate.matchedBook.location}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-black game-pill ${
                                STATUS_COLORS[scanResult.duplicate.matchedBook.status]
                              }`}
                            >
                              {STATUS_LABELS[scanResult.duplicate.matchedBook.status]}
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-[#ffd43b] text-slate-900 game-pill">
                              ×{scanResult.duplicate.matchedBook.quantity}
                            </span>
                          </div>
                          {scanResult.duplicate.matchedBook.loanedTo && (
                            <p className="text-xs font-black text-amber-700 pt-1">
                              Lent to: {scanResult.duplicate.matchedBook.loanedTo}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="px-5 py-3.5 bg-slate-100 border-t-[3px] border-slate-900 flex flex-wrap gap-2 justify-end">
                        {scanResult.duplicate.matchedBook.status === "wishlist" ? (
                          <button
                            type="button"
                            onClick={() => {
                              handleMoveWishlistToCollection(
                                scanResult.duplicate.matchedBook!
                              );
                              setScanResult(null);
                            }}
                            className="px-4 py-2 rounded-xl bg-[#22c55e] text-white text-xs font-black game-btn cursor-pointer"
                          >
                            Got It! → My Books
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              handleIncrementQuantity(
                                scanResult.duplicate.matchedBook!
                              )
                            }
                            className="px-3.5 py-2 rounded-xl bg-[#ffd43b] text-slate-900 text-xs font-black game-btn cursor-pointer"
                          >
                            + Add Extra Copy
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setModalBook(scanResult.duplicate.matchedBook!);
                            setIsEditingModal(true);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-white text-slate-900 text-xs font-black game-btn cursor-pointer"
                        >
                          Edit Card
                        </button>
                        <button
                          type="button"
                          onClick={() => setScanResult(null)}
                          className="px-4 py-2 rounded-xl bg-[#e60012] text-white text-xs font-black game-btn cursor-pointer"
                        >
                          Skip It!
                        </button>
                      </div>
                    </div>
                  )}

                {/* 2. FUZZY DUPLICATE (DIFFERENT EDITION) */}
                {scanResult.duplicate.type === "fuzzy_title_author" &&
                  scanResult.duplicate.matchedBook &&
                  scanResult.lookup && (
                    <div>
                      <div className="px-5 py-4 bg-[#ffd43b] border-b-[3px] border-slate-900 flex items-center gap-3 text-slate-900">
                        <div className="w-10 h-10 rounded-2xl bg-white border-2 border-slate-900 flex items-center justify-center shrink-0">
                          <AlertTriangle className="w-6 h-6 text-amber-600 stroke-[2.5]" />
                        </div>
                        <div>
                          <p className="text-sm sm:text-base font-black uppercase">
                            WAIT A SEC! SIMILAR BOOK FOUND!
                          </p>
                          <p className="text-xs font-bold text-slate-800">
                            Different barcode, but it looks like &quot;
                            {scanResult.duplicate.matchedBook.title}&quot; on{" "}
                            {scanResult.duplicate.matchedBook.location}!
                          </p>
                        </div>
                      </div>

                      <div className="p-5 flex gap-4 bg-white">
                        <BookCover
                          url={scanResult.lookup.coverUrl}
                          title={scanResult.lookup.title}
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <h3 className="font-black text-slate-900">
                            {scanResult.lookup.title}
                          </h3>
                          <p className="text-xs font-bold text-slate-600">
                            {scanResult.lookup.authors.join(", ")}
                          </p>
                          <p className="text-xs font-mono font-bold text-slate-500">
                            ISBN: {scanResult.lookup.isbn13}
                          </p>
                        </div>
                      </div>

                      <div className="px-5 py-3.5 bg-slate-100 border-t-[3px] border-slate-900 flex flex-wrap gap-2 justify-end">
                        <button
                          type="button"
                          onClick={() => handleQuickSave("unread")}
                          className="px-4 py-2 rounded-xl bg-[#ffd43b] text-slate-900 text-xs font-black game-btn cursor-pointer"
                        >
                          Save This Edition Anyway
                        </button>
                        <button
                          type="button"
                          onClick={() => setScanResult(null)}
                          className="px-4 py-2 rounded-xl bg-white text-slate-900 text-xs font-black game-btn cursor-pointer"
                        >
                          Skip
                        </button>
                      </div>
                    </div>
                  )}

                {/* 3. NEW BOOK FOUND */}
                {scanResult.duplicate.type === "none" && scanResult.lookup && (
                  <div>
                    <div className="px-5 py-4 bg-[#22c55e] border-b-[3px] border-slate-900 flex items-center gap-3 text-white">
                      <div className="w-10 h-10 rounded-2xl bg-white text-[#16a34a] border-2 border-slate-900 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-6 h-6 stroke-[2.5]" />
                      </div>
                      <div>
                        <p className="text-sm sm:text-base font-black uppercase tracking-wide drop-shadow-[0_1px_0_#1e293b]">
                          {scanMode === "home_batch"
                            ? "1-UP! AUTO-SAVED TO MY BOOKS!"
                            : "1-UP! NEW BOOK — SAFE TO GET!"}
                        </p>
                        <p className="text-xs font-bold text-emerald-50">
                          Found on{" "}
                          {scanResult.lookup.source === "google_books"
                            ? "Google Books"
                            : "Open Library"}{" "}
                          • ISBN {scanResult.lookup.isbn13}
                        </p>
                      </div>
                    </div>

                    <div className="p-5 flex gap-4 bg-white">
                      <BookCover
                        url={scanResult.lookup.coverUrl}
                        title={scanResult.lookup.title}
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <h3 className="font-black text-slate-900 leading-snug text-base">
                          {scanResult.lookup.title}
                        </h3>
                        <p className="text-xs font-bold text-slate-600">
                          {scanResult.lookup.authors.join(", ") || "Unknown author"}
                        </p>
                        <p className="text-xs font-bold text-slate-500">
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
                      <div className="px-5 py-3.5 bg-slate-100 border-t-[3px] border-slate-900 flex flex-wrap gap-2 justify-end">
                        <button
                          type="button"
                          onClick={() => handleQuickSave("wishlist")}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#ff94c2] text-slate-900 text-xs font-black game-btn cursor-pointer"
                        >
                          <Star className="w-3.5 h-3.5 stroke-[2.5]" />
                          Add to Wish List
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
                          className="px-3.5 py-2 rounded-xl bg-white text-slate-900 text-xs font-black game-btn cursor-pointer"
                        >
                          Edit First
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickSave("unread")}
                          className="px-4 py-2 rounded-xl bg-[#22c55e] text-white text-xs font-black game-btn cursor-pointer"
                        >
                          Save to My Books!
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 4. NOT FOUND IN API */}
                {scanResult.notFound && (
                  <div className="p-5 space-y-3 bg-white">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-[#ffd43b] border-2 border-slate-900 flex items-center justify-center shrink-0">
                        <AlertTriangle className="w-5 h-5 text-slate-900 stroke-[2.5]" />
                      </div>
                      <div>
                        <p className="text-sm font-black text-slate-900">
                          Mystery Book! ISBN {scanResult.isbn} is NOT in your library yet
                        </p>
                        <p className="text-xs font-bold text-slate-600 mt-1">
                          {scanResult.error ||
                            "We couldn't find this book online, so you can type its title and snap a photo of the cover!"}
                        </p>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setScanResult(null)}
                        className="px-3.5 py-2 rounded-xl bg-slate-200 text-slate-900 text-xs font-black game-btn cursor-pointer"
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
                        className="px-4 py-2 rounded-xl bg-[#00a3ff] text-white text-xs font-black game-btn cursor-pointer"
                      >
                        Add Manually!
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Batch Scan Session Log */}
            {scanMode === "home_batch" && batchLogs.length > 0 && (
              <div className="game-card rounded-3xl overflow-hidden">
                <div className="px-4 py-3 bg-[#ffd43b] border-b-[3px] border-slate-900 flex items-center justify-between">
                  <p className="text-xs font-black uppercase text-slate-900">
                    Quest Scan Log ({batchLogs.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => setBatchLogs([])}
                    className="text-xs font-black text-slate-900 underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
                <div className="divide-y-2 divide-slate-200 max-h-60 overflow-y-auto bg-white">
                  {batchLogs.map((log) => (
                    <div
                      key={log.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-black text-slate-900 truncate">
                          {log.title}
                        </p>
                        <p className="text-[11px] font-mono font-bold text-slate-500">
                          {log.isbn}
                        </p>
                      </div>
                      {log.outcome === "saved" && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#4ade80] text-slate-900 text-[11px] font-black game-pill shrink-0">
                          1-UP Saved!
                        </span>
                      )}
                      {log.outcome === "duplicate" && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#e60012] text-white text-[11px] font-black game-pill shrink-0">
                          Already Own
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
                          className="px-2.5 py-1 rounded-xl bg-[#ffd43b] text-slate-900 text-[11px] font-black game-btn shrink-0 cursor-pointer"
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
                <Search className="w-4 h-4 text-slate-600 absolute left-3.5 top-1/2 -translate-y-1/2 stroke-[2.5]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search book title, author, ISBN, or shelf..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white border-[3px] border-slate-900 shadow-[0_4px_0_#1e293b] text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-[#fffbeb]"
                />
              </div>
              <div className="flex gap-2">
                <select
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                  className="px-3 py-2.5 rounded-2xl bg-white border-[3px] border-slate-900 shadow-[0_4px_0_#1e293b] text-xs font-black text-slate-900 focus:outline-none"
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
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#22c55e] text-white text-xs font-black game-btn shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[3]" />
                  Add Book
                </button>
              </div>
            </div>

            {/* Status filter pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {[
                { id: "all", label: `All (${ownedBooks.length})`, color: "bg-[#ffd43b]" },
                { id: "unread", label: `To Read (${stats.unread})`, color: "bg-[#38bdf8]" },
                { id: "reading", label: `Reading (${stats.reading})`, color: "bg-[#fb923c]" },
                { id: "finished", label: `Finished! (${stats.finished})`, color: "bg-[#4ade80]" },
                { id: "loaned", label: `Lent Out (${stats.loaned})`, color: "bg-[#ff94c2]" },
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setStatusFilter(chip.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-black whitespace-nowrap transition cursor-pointer game-pill ${
                    statusFilter === chip.id
                      ? `${chip.color} text-slate-900`
                      : "bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {/* Books Grid */}
            {filteredLibrary.length === 0 ? (
              <div className="game-card rounded-3xl py-14 px-6 text-center">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-[#e0f2fe] border-[3px] border-slate-900 flex items-center justify-center mb-3 text-[#00a3ff]">
                  <BookOpen className="w-8 h-8 stroke-[2.5]" />
                </div>
                <p className="text-base font-black text-slate-900">
                  No books here yet!
                </p>
                <p className="text-xs font-bold text-slate-600 mt-1">
                  Tap &quot;Scan!&quot; to scan a barcode or press &quot;+ Add Book&quot; to start your collection!
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {filteredLibrary.map((book) => (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => {
                      setModalBook(book);
                      setIsEditingModal(true);
                    }}
                    className="text-left p-3.5 rounded-3xl game-card hover:-translate-y-0.5 active:translate-y-0.5 transition flex gap-3.5 cursor-pointer"
                  >
                    <BookCover url={book.coverUrl} title={book.title} small />
                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div>
                        <h3 className="text-sm font-black text-slate-900 line-clamp-2 leading-snug">
                          {book.title}
                        </h3>
                        <p className="text-xs font-bold text-slate-600 truncate mt-0.5">
                          {book.authors.join(", ") || "Unknown author"}
                        </p>
                        {book.isbn13 && (
                          <p className="text-[11px] text-slate-400 font-mono font-bold mt-0.5">
                            {book.isbn13}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-[#f0f9ff] text-slate-900 border border-slate-900">
                          <MapPin className="w-2.5 h-2.5 text-[#00a3ff]" />
                          {book.location}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black border border-slate-900 ${
                            STATUS_COLORS[book.status]
                          }`}
                        >
                          {STATUS_LABELS[book.status]}
                        </span>
                        {book.quantity > 1 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#ffd43b] text-slate-900 border border-slate-900">
                            ×{book.quantity}
                          </span>
                        )}
                        {book.loanedTo && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-[#fef08a] text-slate-900 border border-slate-900">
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
            <div className="game-card rounded-3xl p-4 bg-[#ff94c2] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <Star className="w-5 h-5 fill-[#ffd43b] text-slate-900 stroke-[2.5]" />
                  My Star Wish List ({wishlistBooks.length})
                </h2>
                <p className="text-xs font-bold text-slate-900/80">
                  Cool books spotted at the store to wish for later!
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalBook({ location: defaultShelf, status: "wishlist" });
                  setIsEditingModal(false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-[#ffd43b] text-slate-900 text-xs font-black game-btn shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                Add Wish
              </button>
            </div>

            {wishlistBooks.length === 0 ? (
              <div className="game-card rounded-3xl py-14 px-6 text-center">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-[#fce7f3] border-[3px] border-slate-900 flex items-center justify-center mb-3 text-[#ec4899]">
                  <Heart className="w-8 h-8 stroke-[2.5]" />
                </div>
                <p className="text-base font-black text-slate-900">
                  Your Wish List is empty!
                </p>
                <p className="text-xs font-bold text-slate-600 mt-1">
                  Scan a book at the bookstore and tap &quot;Add to Wish List&quot; to save it for your birthday or next visit!
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {wishlistBooks.map((book) => (
                  <div
                    key={book.id}
                    className="p-3.5 rounded-3xl game-card flex gap-3.5"
                  >
                    <BookCover url={book.coverUrl} title={book.title} small />
                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-black text-slate-900 line-clamp-2">
                          {book.title}
                        </h3>
                        <p className="text-xs font-bold text-slate-600 truncate">
                          {book.authors.join(", ")}
                        </p>
                        {book.notes && (
                          <p className="text-[11px] font-bold text-slate-500 mt-1 line-clamp-1">
                            Note: {book.notes}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleMoveWishlistToCollection(book)}
                          className="flex-1 px-3 py-1.5 rounded-xl bg-[#22c55e] text-white text-[11px] font-black game-btn cursor-pointer"
                        >
                          Got It! → My Books
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setModalBook(book);
                            setIsEditingModal(true);
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-900 text-[11px] font-black game-btn cursor-pointer"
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

        {/* ================= TROPHIES & SETTINGS TAB ================= */}
        {activeTab === "settings" && (
          <div className="space-y-5">
            {/* Reader Level Banner */}
            <div className="game-card rounded-3xl p-5 bg-gradient-to-r from-[#ffd43b] to-[#fde047]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-2xl bg-white border-[3px] border-slate-900 shadow-[0_3px_0_#1e293b] flex items-center justify-center text-[#e60012]">
                    <Crown className="w-8 h-8 stroke-[2.5]" />
                  </div>
                  <div>
                    <p className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                      Reader Rank • Level {readerLevel.level}
                    </p>
                    <h2 className="text-xl font-black text-slate-900">
                      {readerLevel.title}
                    </h2>
                  </div>
                </div>
                <div className="px-3 py-1.5 rounded-2xl bg-white border-2 border-slate-900 text-xs font-black text-slate-900">
                  {readerLevel.xp} XP
                </div>
              </div>
              <div className="mt-4">
                <div className="flex justify-between text-[11px] font-black text-slate-800 mb-1">
                  <span>Next Level Progress</span>
                  <span>{readerLevel.pct}%</span>
                </div>
                <div className="w-full h-4 rounded-full bg-white border-2 border-slate-900 overflow-hidden p-0.5">
                  <div
                    className="h-full rounded-full bg-[#22c55e] transition-all duration-300"
                    style={{ width: `${Math.max(8, readerLevel.pct)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Stats Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <StatCard label="My Books" value={stats.totalTitles} bg="bg-[#38bdf8]" />
              <StatCard label="Total Copies" value={stats.totalCopies} bg="bg-[#a78bfa]" />
              <StatCard label="Finished!" value={stats.finished} bg="bg-[#4ade80]" />
              <StatCard label="Reading Now" value={stats.reading} bg="bg-[#ffd43b]" />
              <StatCard label="Lent Out" value={stats.loaned} bg="bg-[#fb923c]" />
              <StatCard label="Wish List" value={stats.wishlist} bg="bg-[#ff94c2]" />
            </div>

            {/* Trophy Badges */}
            <div className="game-card rounded-3xl p-5 space-y-3">
              <h3 className="text-sm font-black uppercase tracking-wide text-slate-900 flex items-center gap-2">
                <Trophy className="w-5 h-5 text-[#f59e0b] stroke-[2.5]" />
                Trophy Badges
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {achievements.map((badge) => (
                  <div
                    key={badge.id}
                    className={`p-3 rounded-2xl border-2 border-slate-900 text-center transition ${
                      badge.unlocked
                        ? `${badge.color} shadow-[0_3px_0_#1e293b]`
                        : "bg-slate-100 opacity-60"
                    }`}
                  >
                    <div className="w-9 h-9 mx-auto rounded-xl bg-white border-2 border-slate-900 flex items-center justify-center mb-1.5">
                      {badge.unlocked ? (
                        <Award className="w-5 h-5 text-slate-900 stroke-[2.5]" />
                      ) : (
                        <Lock className="w-4 h-4 text-slate-500 stroke-[2.5]" />
                      )}
                    </div>
                    <p className="text-xs font-black text-slate-900">
                      {badge.name}
                    </p>
                    <p className="text-[10px] font-bold text-slate-800 mt-0.5">
                      {badge.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* PWA Install */}
            {installPrompt && (
              <div className="game-card rounded-3xl p-4 bg-[#e0f2fe] flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-black text-slate-900">
                    Install BookTracker App!
                  </p>
                  <p className="text-xs font-bold text-slate-700">
                    Add to your home screen like a real Nintendo game app!
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleInstallPwa}
                  className="px-4 py-2 rounded-2xl bg-[#00a3ff] text-white text-xs font-black game-btn shrink-0 cursor-pointer"
                >
                  Install!
                </button>
              </div>
            )}

            {/* Firebase Connection Status */}
            <div className="game-card rounded-3xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900">
                  Cloud Save Status
                </h3>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-black game-pill ${
                    storageSource === "firebase"
                      ? "bg-[#4ade80] text-slate-900"
                      : "bg-[#ffd43b] text-slate-900"
                  }`}
                >
                  {storageSource === "firebase"
                    ? "Firebase Cloud Active"
                    : "Local Mode (IndexedDB)"}
                </span>
              </div>
              <p className="text-xs font-bold text-slate-600 leading-relaxed">
                {storageSource === "firebase"
                  ? "Your books are saved in Firebase Cloud and cached on this device so you can check for duplicates even without internet!"
                  : "Saving books locally on this device (IndexedDB). Configure Firebase in .env.local for Cloud Save."}
              </p>
              {userEmail && (
                <div className="pt-2 border-t-2 border-slate-200 flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-600">
                    Player: <strong className="text-slate-900">{userEmail}</strong>
                  </span>
                  {onSignOut && (
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="text-[#e60012] font-black hover:underline cursor-pointer"
                    >
                      Sign Out
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Backup & Export */}
            <div className="game-card rounded-3xl p-4 space-y-3">
              <h3 className="text-sm font-black text-slate-900">
                Save Slot &amp; Backup
              </h3>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => exportBooksToCsv(books)}
                  disabled={books.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#4ade80] text-slate-900 text-xs font-black game-btn cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-4 h-4 stroke-[2.5]" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => exportBooksToJson(books)}
                  disabled={books.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#38bdf8] text-slate-900 text-xs font-black game-btn cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-4 h-4 stroke-[2.5]" />
                  Backup JSON
                </button>
                <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#ffd43b] text-slate-900 text-xs font-black game-btn cursor-pointer">
                  <Upload className="w-4 h-4 stroke-[2.5]" />
                  Load JSON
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

      {/* Mobile Bottom Dock (Nintendo Arcade Style) */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t-[3px] border-slate-900 px-2 py-2 shadow-[0_-4px_0_rgba(30,41,59,0.12)]">
        <div className="grid grid-cols-4 gap-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center py-2 rounded-2xl text-[11px] font-black transition cursor-pointer ${
                  active
                    ? `${item.activeBg} border-2 border-slate-900 shadow-[0_2px_0_#1e293b] -translate-y-0.5`
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5 stroke-[2.5]" />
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
                ? `Updated "${book.title}"!`
                : `1-UP! Saved "${book.title}"!`
            );
          }}
          onDelete={async (id) => {
            await removeBook(id);
            showToast("Book removed from shelf.");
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
      } rounded-2xl bg-[#e0f2fe] border-2 border-slate-900 shadow-[0_3px_0_#1e293b] overflow-hidden flex items-center justify-center shrink-0`}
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
        <BookOpen className="w-6 h-6 text-[#00a3ff] stroke-[2.5]" />
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  bg,
}: {
  label: string;
  value: number;
  bg: string;
}) {
  return (
    <div className={`p-4 rounded-3xl ${bg} border-[3px] border-slate-900 shadow-[0_4px_0_#1e293b]`}>
      <p className="text-xs font-black uppercase text-slate-900/80">{label}</p>
      <p className="text-3xl font-black mt-1 text-slate-900">{value}</p>
    </div>
  );
}
