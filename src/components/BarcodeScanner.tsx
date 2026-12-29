"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Flashlight, RefreshCw, ScanBarcode } from "lucide-react";
import { cleanIsbn } from "@/lib/isbn";

interface BarcodeScannerProps {
  onDetected: (isbn: string) => void;
  paused?: boolean;
}

export function BarcodeScanner({ onDetected, paused = false }: BarcodeScannerProps) {
  const containerId = "isbn-barcode-reader";
  const scannerRef = useRef<import("html5-qrcode").Html5Qrcode | null>(null);
  const lastScannedRef = useRef<{ code: string; time: number }>({ code: "", time: 0 });
  const pausedRef = useRef(paused);
  const onDetectedRef = useRef(onDetected);

  const [isScanning, setIsScanning] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  const stopScanner = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // Ignore cleanup errors
      }
      scannerRef.current = null;
    }
    setIsScanning(false);
    setTorchOn(false);
    setTorchSupported(false);
  };

  const startScanner = async () => {
    setError(null);
    setIsStarting(true);

    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import("html5-qrcode");
      await stopScanner();

      const scanner = new Html5Qrcode(containerId, {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.CODE_128,
        ],
        verbose: false,
      });

      scannerRef.current = scanner;

      await scanner.start(
        { facingMode: "environment" },
        {
          fps: 10,
          qrbox: { width: 260, height: 130 },
          aspectRatio: 1.5,
        },
        (decodedText) => {
          if (pausedRef.current) return;
          const cleaned = cleanIsbn(decodedText);
          if (cleaned.length !== 10 && cleaned.length !== 13) return;

          const now = Date.now();
          if (
            lastScannedRef.current.code === cleaned &&
            now - lastScannedRef.current.time < 3000
          ) {
            return;
          }

          lastScannedRef.current = { code: cleaned, time: now };
          onDetectedRef.current(cleaned);
        },
        () => {
          // Ignore per-frame decode misses
        }
      );

      setIsScanning(true);

      try {
        const capabilities = scanner.getRunningTrackCameraCapabilities();
        if (capabilities.torchFeature().isSupported()) {
          setTorchSupported(true);
        }
      } catch {
        setTorchSupported(false);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to open camera.";
      if (message.toLowerCase().includes("permission") || message.toLowerCase().includes("notallowed")) {
        setError("Camera permission was blocked! Allow camera access in your browser settings to scan.");
      } else if (message.toLowerCase().includes("notfound")) {
        setError("No camera found on this device. You can still type the ISBN number below!");
      } else {
        setError(`Could not start camera (${message}). Make sure the app is opened over HTTPS.`);
      }
      await stopScanner();
    } finally {
      setIsStarting(false);
    }
  };

  const toggleTorch = async () => {
    if (!scannerRef.current || !torchSupported) return;
    try {
      const next = !torchOn;
      await scannerRef.current
        .getRunningTrackCameraCapabilities()
        .torchFeature()
        .apply(next);
      setTorchOn(next);
    } catch {
      // Ignore torch toggle failures
    }
  };

  useEffect(() => {
    return () => {
      stopScanner();
    };
  }, []);

  return (
    <div className="game-card rounded-3xl overflow-hidden">
      {/* Handheld Console Top Bar */}
      <div className="bg-[#00a3ff] px-4 py-2.5 border-b-[3px] border-slate-900 flex items-center justify-between">
        <div className="flex items-center gap-2 text-white font-black text-xs uppercase tracking-wider">
          <ScanBarcode className="w-4 h-4 stroke-[2.5]" />
          <span>Book Scanner Cam</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#ffd43b] border border-slate-900" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#22c55e] border border-slate-900" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#e60012] border border-slate-900" />
        </div>
      </div>

      <div className="relative bg-slate-900 min-h-[240px] flex items-center justify-center">
        <div id={containerId} className="w-full" />

        {!isScanning && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-[#1e293b] to-[#0f172a]">
            <div className="w-16 h-16 rounded-2xl bg-[#ffd43b] border-[3px] border-slate-900 shadow-[0_4px_0_#000] flex items-center justify-center mb-3 text-slate-900 animate-game-float">
              <Camera className="w-8 h-8 stroke-[2.5]" />
            </div>
            <p className="text-base font-black text-white mb-1">
              Ready to Scan a Book?
            </p>
            <p className="text-xs font-bold text-sky-200 mb-4 max-w-xs">
              Point your camera at the barcode on the back of the book!
            </p>
            <button
              type="button"
              onClick={startScanner}
              disabled={isStarting}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#ffd43b] text-slate-900 font-black text-sm game-btn cursor-pointer disabled:opacity-60"
            >
              {isStarting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin stroke-[2.5]" />
                  Opening Camera...
                </>
              ) : (
                <>
                  <Camera className="w-5 h-5 stroke-[2.5]" />
                  Turn On Scanner!
                </>
              )}
            </button>
          </div>
        )}

        {isScanning && (
          <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
            {torchSupported && (
              <button
                type="button"
                onClick={toggleTorch}
                className={`p-2.5 rounded-xl game-btn cursor-pointer ${
                  torchOn
                    ? "bg-[#ffd43b] text-slate-900"
                    : "bg-white text-slate-900"
                }`}
                title="Flashlight"
              >
                <Flashlight className="w-4 h-4 stroke-[2.5]" />
              </button>
            )}
            <button
              type="button"
              onClick={stopScanner}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#e60012] text-white text-xs font-black game-btn cursor-pointer"
            >
              <CameraOff className="w-3.5 h-3.5 stroke-[2.5]" />
              Stop
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="px-4 py-3 bg-rose-100 border-t-[3px] border-slate-900 text-xs font-extrabold text-rose-700">
          {error}
        </div>
      )}
    </div>
  );
}
