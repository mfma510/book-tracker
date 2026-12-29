# BookTracker — ISBN Barcode Scanner & Personal Book Catalog (PWA)

A Progressive Web App (PWA) built with **Next.js** and **Firebase Firestore** for scanning book ISBN barcodes, automatically fetching book metadata, and preventing duplicate book purchases at bookstores.

## Key Features
- **Camera ISBN Barcode Scanner:** Scans EAN-13 / ISBN-13 barcodes directly from your phone's rear camera with flashlight (torch) support, audio beep, and haptic vibration feedback.
- **Two Scanning Modes:**
  - **Store Check Mode (Quick Check):** Scan a book at a bookstore to get an instant red warning if it is already in your collection (along with its shelf location and quantity), an amber warning for similar editions, or a green confirmation if it is not yet owned.
  - **Home Batch Mode (Auto-Save):** Rapidly scan your existing home library one by one — new books are automatically saved to your selected default shelf while duplicates are skipped.
- **Smart Duplicate Detection:** Checks exact ISBN-13 / ISBN-10 matches as well as fuzzy Title + Author similarity to catch different editions or reprints of the same book.
- **Automatic Metadata Lookup:** Queries the **Google Books API** with an automatic fallback to the **Open Library API**, plus a **Manual Entry Form with Camera Cover Capture** for local, indie, or older books not listed in public APIs.
- **Private Firebase Authentication Gate:** Email & password sign-in with no public self-registration — only accounts you manually add in Firebase Authentication (and optionally restrict via `NEXT_PUBLIC_ALLOWED_EMAILS`) can access the PWA.
- **PWA & Offline-First:** Syncs in real time with **Firebase Firestore** while mirroring your catalog to **IndexedDB** so duplicate checks remain fast even offline or in bookstores with weak reception.
- **Library Management Tools:** Shelf/location tracking, reading status (`unread`, `reading`, `finished`), Wishlist, Loan Tracker, collection statistics, and CSV/JSON export & import.

## Getting Started

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure Firebase:**
   Copy `.env.local.example` to `.env.local` and populate your Firebase web app credentials:
   ```bash
   cp .env.local.example .env.local
   ```
   > **Note:** Make sure **Cloud Firestore** is enabled in your Firebase Console and that your Firestore Security Rules allow read/write access to the `books` collection. If `.env.local` is left unconfigured, the app runs seamlessly in **Local Mode (IndexedDB)**.

3. **Run the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

## Deploying for Mobile Camera & PWA Use
Mobile browsers require **HTTPS** (or `localhost`) to access the device camera and install a PWA (*Add to Home Screen*). Deploy this app to **Vercel** or **Firebase Hosting** and add the same `NEXT_PUBLIC_FIREBASE_*` environment variables in your hosting dashboard.

## Scripts
- `npm run dev` — Start the local development server
- `npm run build` — Create an optimized production build
- `npm run start` — Serve the production build
- `npm run lint` — Run ESLint checks
