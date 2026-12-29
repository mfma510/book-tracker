"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Flashlight, RefreshCw } from "lucide-react";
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

      // Check torch capability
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
        setError("Camera access was denied. Please allow camera permissions in your browser settings.");
      } else if (message.toLowerCase().includes("notfound")) {
        setError("No camera was found on this device. Use the manual ISBN input below.");
      } else {
        setError(`Unable to start camera (${message}). Make sure the app is opened over HTTPS or localhost.`);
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
    <div className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden shadow-lg">
      <div className="relative bg-slate-950 min-h-[240px] flex items-center justify-center">
        <div id={containerId} className="w-full" />

        {!isScanning && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-950/90">
            <div className="w-14 h-14 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center mb-3 text-sky-400">
              <Camera className="w-7 h-7" />
            </div>
            <p className="text-sm font-medium text-slate-200 mb-1">
              ISBN Barcode Scanner
            </p>
            <p className="text-xs text-slate-400 mb-4 max-w-xs">
              Point your rear camera at the ISBN-13 barcode on the back of the book.
            </p>
            <button
              type="button"
              onClick={startScanner}
              disabled={isStarting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 active:scale-[0.98] text-slate-950 font-semibold text-sm transition cursor-pointer disabled:opacity-60"
            >
              {isStarting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Opening Camera...
                </>
              ) : (
                <>
                  <Camera className="w-4 h-4" />
                  Start Camera Scan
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
                className={`p-2.5 rounded-xl backdrop-blur-md border transition cursor-pointer ${
                  torchOn
                    ? "bg-amber-400 text-slate-950 border-amber-300"
                    : "bg-slate-900/80 text-slate-200 border-slate-700 hover:bg-slate-800"
                }`}
                title="Flashlight"
              >
                <Flashlight className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={stopScanner}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white text-xs font-semibold backdrop-blur-md transition cursor-pointer"
            >
              <CameraOff className="w-3.5 h-3.5" />
              Stop
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="px-4 py-3 bg-rose-500/10 border-t border-rose-500/20 text-xs text-rose-300">
          {error}
        </div>
      )}
    </div>
  );
}
