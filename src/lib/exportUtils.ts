import type { Book } from "@/types/book";

function escapeCsv(val: string | number | null | undefined): string {
  const str = String(val ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportBooksToCsv(books: Book[]) {
  const headers = [
    "ISBN-13",
    "ISBN-10",
    "Title",
    "Authors",
    "Publisher",
    "Published Date",
    "Page Count",
    "Language",
    "Shelf Location",
    "Status",
    "Copies",
    "Loaned To",
    "Loaned Date",
    "Notes",
  ];

  const rows = books.map((b) =>
    [
      b.isbn13,
      b.isbn10,
      b.title,
      b.authors.join("; "),
      b.publisher,
      b.publishedDate,
      b.pageCount ?? "",
      b.language,
      b.location,
      b.status,
      b.quantity,
      b.loanedTo,
      b.loanedDate,
      b.notes,
    ]
      .map(escapeCsv)
      .join(",")
  );

  const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
  downloadBlob(
    new Blob([csvContent], { type: "text/csv;charset=utf-8;" }),
    `booktracker-library-${new Date().toISOString().slice(0, 10)}.csv`
  );
}

export function exportBooksToJson(books: Book[]) {
  const jsonContent = JSON.stringify(books, null, 2);
  downloadBlob(
    new Blob([jsonContent], { type: "application/json;charset=utf-8;" }),
    `booktracker-backup-${new Date().toISOString().slice(0, 10)}.json`
  );
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
