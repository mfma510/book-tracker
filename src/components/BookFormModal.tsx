"use client";

import { useState } from "react";
import { X, Trash2, Upload, BookOpen } from "lucide-react";
import type { Book, BookStatus } from "@/types/book";
import { normalizeIsbnPair } from "@/lib/isbn";

interface BookFormModalProps {
  initialBook?: Partial<Book>;
  isEditing?: boolean;
  existingLocations: string[];
  onSave: (book: Book) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onClose: () => void;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxWidth = 360;
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function BookFormModal({
  initialBook,
  isEditing = false,
  existingLocations,
  onSave,
  onDelete,
  onClose,
}: BookFormModalProps) {
  const [isbn, setIsbn] = useState(initialBook?.isbn13 || initialBook?.isbn10 || "");
  const [title, setTitle] = useState(initialBook?.title || "");
  const [authors, setAuthors] = useState((initialBook?.authors || []).join(", "));
  const [publisher, setPublisher] = useState(initialBook?.publisher || "");
  const [publishedDate, setPublishedDate] = useState(initialBook?.publishedDate || "");
  const [pageCount, setPageCount] = useState(
    initialBook?.pageCount ? String(initialBook.pageCount) : ""
  );
  const [language, setLanguage] = useState(initialBook?.language || "");
  const [location, setLocation] = useState(initialBook?.location || "Main Shelf");
  const [status, setStatus] = useState<BookStatus>(initialBook?.status || "unread");
  const [quantity, setQuantity] = useState(initialBook?.quantity ?? 1);
  const [loanedTo, setLoanedTo] = useState(initialBook?.loanedTo || "");
  const [loanedDate, setLoanedDate] = useState(initialBook?.loanedDate || "");
  const [notes, setNotes] = useState(initialBook?.notes || "");
  const [coverUrl, setCoverUrl] = useState(initialBook?.coverUrl || "");
  const [saving, setSaving] = useState(false);

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setCoverUrl(compressed);
    } catch {
      // Ignore invalid image
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const pair = normalizeIsbnPair(isbn);
      const now = Date.now();
      const id =
        initialBook?.id ||
        (pair.isbn13 ? `isbn_${pair.isbn13}` : `book_${crypto.randomUUID()}`);

      const book: Book = {
        id,
        isbn13: pair.isbn13,
        isbn10: pair.isbn10,
        title: title.trim(),
        authors: authors
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean),
        publisher: publisher.trim(),
        publishedDate: publishedDate.trim(),
        pageCount: pageCount ? Number(pageCount) || null : null,
        language: language.trim(),
        categories: initialBook?.categories || [],
        description: initialBook?.description || "",
        coverUrl: coverUrl.trim(),
        location: location.trim() || "Main Shelf",
        status,
        quantity: Math.max(1, Number(quantity) || 1),
        loanedTo: loanedTo.trim(),
        loanedDate: loanedTo.trim() ? loanedDate || new Date().toISOString().slice(0, 10) : "",
        notes: notes.trim(),
        source: initialBook?.source || "manual",
        createdAt: initialBook?.createdAt || now,
        updatedAt: now,
      };

      await onSave(book);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initialBook?.id || !onDelete) return;
    if (!window.confirm(`Delete "${title}" from your library?`)) return;
    setSaving(true);
    try {
      await onDelete(initialBook.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-slate-900/95 backdrop-blur border-b border-slate-800">
          <h2 className="text-base font-bold text-slate-100">
            {isEditing ? "Edit Book Details" : "Add Book Manually"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Cover preview + camera upload */}
          <div className="flex items-center gap-4">
            <div className="w-20 h-28 rounded-xl bg-slate-800 border border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
              {coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverUrl}
                  alt={title || "Book cover"}
                  className="w-full h-full object-cover"
                />
              ) : (
                <BookOpen className="w-7 h-7 text-slate-500" />
              )}
            </div>
            <div className="flex-1 space-y-2">
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer transition">
                <Upload className="w-3.5 h-3.5" />
                Capture / Upload Cover
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleCoverUpload}
                  className="hidden"
                />
              </label>
              <input
                type="url"
                value={coverUrl.startsWith("data:") ? "" : coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="Or paste cover image URL..."
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                ISBN (10 or 13 digits)
              </label>
              <input
                type="text"
                value={isbn}
                onChange={(e) => setIsbn(e.target.value)}
                placeholder="9780735211292"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as BookStatus)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value="unread">Unread</option>
                <option value="reading">Reading</option>
                <option value="finished">Finished</option>
                <option value="wishlist">Wishlist (To Buy)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">
              Book Title *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Atomic Habits"
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">
              Author(s) (comma-separated if multiple)
            </label>
            <input
              type="text"
              value={authors}
              onChange={(e) => setAuthors(e.target.value)}
              placeholder="e.g. James Clear"
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Shelf / Room Location
              </label>
              <input
                type="text"
                list="shelf-locations"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Living Room Shelf"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              />
              <datalist id="shelf-locations">
                {existingLocations.map((loc) => (
                  <option key={loc} value={loc} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Copies
              </label>
              <input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Publisher
              </label>
              <input
                type="text"
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                placeholder="Publisher"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Year / Date
              </label>
              <input
                type="text"
                value={publishedDate}
                onChange={(e) => setPublishedDate(e.target.value)}
                placeholder="2024"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Page Count
              </label>
              <input
                type="number"
                min={1}
                value={pageCount}
                onChange={(e) => setPageCount(e.target.value)}
                placeholder="320"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Language
              </label>
              <input
                type="text"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                placeholder="en / ms"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* Loan Tracker */}
          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
            <p className="text-xs font-semibold text-slate-300">
              Loan Tracker (Optional)
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={loanedTo}
                onChange={(e) => setLoanedTo(e.target.value)}
                placeholder="Borrower name..."
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
              />
              <input
                type="date"
                value={loanedDate}
                onChange={(e) => setLoanedDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">
              Notes / Store Price
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Personal notes, bookstore price, edition details..."
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div className="flex items-center justify-between pt-2 gap-3">
            {isEditing && onDelete ? (
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-sm font-medium transition cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Delete
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !title.trim()}
                className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-sm font-semibold transition cursor-pointer disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
