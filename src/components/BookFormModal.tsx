"use client";

import { useState } from "react";
import { X, Trash2, Upload, BookOpen, Save } from "lucide-react";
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
    if (!window.confirm(`Remove "${title}" from your books?`)) return;
    setSaving(true);
    try {
      await onDelete(initialBook.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    "w-full px-3.5 py-2.5 rounded-2xl bg-[#f0f9ff] border-2 border-slate-900 text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#00a3ff]";

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-[2rem] sm:rounded-3xl bg-white border-[3px] border-slate-900 shadow-[0_8px_0_#1e293b]">
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-[#ffd43b] border-b-[3px] border-slate-900">
          <h2 className="text-base font-black text-slate-900">
            {isEditing ? "Edit Book Card" : "Add a New Book!"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white border-2 border-slate-900 text-slate-900 hover:bg-rose-100 transition cursor-pointer"
          >
            <X className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Cover preview + camera upload */}
          <div className="flex items-center gap-4">
            <div className="w-20 h-28 rounded-2xl bg-[#e0f2fe] border-2 border-slate-900 shadow-[0_3px_0_#1e293b] overflow-hidden flex items-center justify-center shrink-0">
              {coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverUrl}
                  alt={title || "Book cover"}
                  className="w-full h-full object-cover"
                />
              ) : (
                <BookOpen className="w-7 h-7 text-[#00a3ff]" />
              )}
            </div>
            <div className="flex-1 space-y-2">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#00a3ff] text-white text-xs font-black game-btn cursor-pointer">
                <Upload className="w-3.5 h-3.5 stroke-[2.5]" />
                Take / Pick Cover Photo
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
                placeholder="Or paste cover picture link..."
                className="w-full px-3 py-2 rounded-xl bg-[#f0f9ff] border-2 border-slate-900 text-xs font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-black uppercase text-slate-700 mb-1">
                ISBN Number
              </label>
              <input
                type="text"
                value={isbn}
                onChange={(e) => setIsbn(e.target.value)}
                placeholder="9780735211292"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-black uppercase text-slate-700 mb-1">
                Reading Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as BookStatus)}
                className={inputClass}
              >
                <option value="unread">To Read</option>
                <option value="reading">Reading Now</option>
                <option value="finished">Finished!</option>
                <option value="wishlist">Wish List</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-black uppercase text-slate-700 mb-1">
              Book Title *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Dog Man or Harry Potter"
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-black uppercase text-slate-700 mb-1">
              Author(s)
            </label>
            <input
              type="text"
              value={authors}
              onChange={(e) => setAuthors(e.target.value)}
              placeholder="e.g. Dav Pilkey"
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-black uppercase text-slate-700 mb-1">
                Where Is It Kept?
              </label>
              <input
                type="text"
                list="shelf-locations"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Bedroom Shelf"
                className={inputClass}
              />
              <datalist id="shelf-locations">
                {existingLocations.map((loc) => (
                  <option key={loc} value={loc} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-black uppercase text-slate-700 mb-1">
                How Many Copies?
              </label>
              <input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-black uppercase text-slate-700 mb-1">
                Publisher
              </label>
              <input
                type="text"
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                placeholder="Publisher"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-black uppercase text-slate-700 mb-1">
                Year
              </label>
              <input
                type="text"
                value={publishedDate}
                onChange={(e) => setPublishedDate(e.target.value)}
                placeholder="2025"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-black uppercase text-slate-700 mb-1">
                Pages
              </label>
              <input
                type="number"
                min={1}
                value={pageCount}
                onChange={(e) => setPageCount(e.target.value)}
                placeholder="240"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-black uppercase text-slate-700 mb-1">
                Language
              </label>
              <input
                type="text"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                placeholder="en / ms"
                className={inputClass}
              />
            </div>
          </div>

          {/* Loan Tracker */}
          <div className="p-3.5 rounded-2xl bg-[#fef9c3] border-2 border-slate-900 space-y-2.5">
            <p className="text-xs font-black uppercase text-slate-800">
              Lent to a Friend? (Optional)
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={loanedTo}
                onChange={(e) => setLoanedTo(e.target.value)}
                placeholder="Friend's name..."
                className="w-full px-3 py-2 rounded-xl bg-white border-2 border-slate-900 text-xs font-bold text-slate-900 focus:outline-none"
              />
              <input
                type="date"
                value={loanedDate}
                onChange={(e) => setLoanedDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border-2 border-slate-900 text-xs font-bold text-slate-900 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-black uppercase text-slate-700 mb-1">
              Fun Notes / Store Price
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Favorite part, bookstore price, or gift note..."
              className={inputClass}
            />
          </div>

          <div className="flex items-center justify-between pt-2 gap-3">
            {isEditing && onDelete ? (
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-[#e60012] text-white text-xs font-black game-btn cursor-pointer"
              >
                <Trash2 className="w-4 h-4 stroke-[2.5]" />
                Delete
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-2xl bg-slate-200 text-slate-900 text-xs font-black game-btn cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !title.trim()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl bg-[#22c55e] text-white text-sm font-black game-btn cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4 stroke-[2.5]" />
                {saving ? "Saving..." : "Save Book!"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
