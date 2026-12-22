import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from "react";
import { Camera, ZoomIn, ZoomOut } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";

const PALETTE = [
  "#1E5BD8",
  "#14A38B",
  "#E07A1F",
  "#8E44AD",
  "#C0392B",
  "#0F2147",
];

const CROP_SIZE = 264;

function initialsFor(name: string): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = Array.from(parts[0])[0] ?? "";
  if (parts.length === 1) return first.toUpperCase();
  const last = Array.from(parts[parts.length - 1])[0] ?? "";
  return `${first}${last}`.toUpperCase();
}

function colorFor(name: string): string {
  const normalized = (name ?? "").trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash * 31 + normalized.charCodeAt(i)) | 0;
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

export interface AvatarProps {
  name: string;
  src?: string | null;
  size?: number;
  className?: string;
}

export function Avatar({ name, src, size = 40, className = "" }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;

  if (showImage && src) {
    return (
      <img
        src={src}
        alt={name}
        onError={() => setFailedSrc(src)}
        className={`inline-block shrink-0 rounded-full object-cover ${className}`.trim()}
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <span
      aria-label={name}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-bold text-white ${className}`.trim()}
      style={{
        width: size,
        height: size,
        backgroundColor: colorFor(name),
        fontSize: Math.max(11, Math.round(size * 0.38)),
        lineHeight: 1,
      }}
    >
      {initialsFor(name)}
    </span>
  );
}

interface CropSource {
  url: string;
  img: HTMLImageElement;
  width: number;
  height: number;
}

function clampOffset(x: number, y: number, width: number, height: number, zoom: number) {
  const scale = Math.max(CROP_SIZE / width, CROP_SIZE / height) * zoom;
  const maxX = Math.max(0, (width * scale - CROP_SIZE) / 2);
  const maxY = Math.max(0, (height * scale - CROP_SIZE) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, x)),
    y: Math.min(maxY, Math.max(-maxY, y)),
  };
}

export function AvatarEditor() {
  const { me, refresh } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cropUrlRef = useRef<string | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [crop, setCrop] = useState<CropSource | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [cropError, setCropError] = useState("");

  const closeCrop = () => {
    if (cropUrlRef.current) {
      URL.revokeObjectURL(cropUrlRef.current);
      cropUrlRef.current = null;
    }
    dragRef.current = null;
    setCrop(null);
    setCropError("");
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  useEffect(() => {
    return () => {
      if (cropUrlRef.current) URL.revokeObjectURL(cropUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!crop) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) closeCrop();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [crop, saving]);

  if (!me) return null;

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setStatus("");
    setCropError("");

    if (file.type && !file.type.startsWith("image/")) {
      setError("Please choose an image file.");
      return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        URL.revokeObjectURL(url);
        setError("Could not read that image. Try another photo.");
        return;
      }
      if (cropUrlRef.current) URL.revokeObjectURL(cropUrlRef.current);
      cropUrlRef.current = url;
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      setCrop({ url, img, width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError("Could not load that image. Try another photo.");
    };
    img.src = url;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!crop || saving) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!crop || !dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset(clampOffset(dragRef.current.origX + dx, dragRef.current.origY + dy, crop.width, crop.height, zoom));
  };

  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const onZoomChange = (nextZoom: number) => {
    if (!crop) return;
    const ratio = nextZoom / zoom;
    setZoom(nextZoom);
    setOffset((prev) => clampOffset(prev.x * ratio, prev.y * ratio, crop.width, crop.height, nextZoom));
  };

  const saveCropped = async () => {
    if (!crop || saving) return;
    setSaving(true);
    setCropError("");
    setError("");
    setStatus("");
    try {
      const scale = Math.max(CROP_SIZE / crop.width, CROP_SIZE / crop.height) * zoom;
      const dispW = crop.width * scale;
      const dispH = crop.height * scale;
      const left = (CROP_SIZE - dispW) / 2 + offset.x;
      const top = (CROP_SIZE - dispH) / 2 + offset.y;
      const sx = -left / scale;
      const sy = -top / scale;
      const sSize = CROP_SIZE / scale;

      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not prepare image.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, 256, 256);
      ctx.drawImage(crop.img, sx, sy, sSize, sSize, 0, 0, 256, 256);

      let image = canvas.toDataURL("image/jpeg", 0.82);
      if (image.length > 190000) {
        image = canvas.toDataURL("image/jpeg", 0.6);
      }

      await api("/me/avatar", { method: "PUT", body: { image } });
      await refresh();
      closeCrop();
      setStatus("Profile picture updated");
    } catch (err) {
      setCropError((err as Error).message || "Could not save profile picture.");
    } finally {
      setSaving(false);
    }
  };

  const removePhoto = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    setStatus("");
    try {
      await api("/me/avatar", { method: "DELETE" });
      await refresh();
    } catch (err) {
      setError((err as Error).message || "Could not remove profile picture.");
    } finally {
      setSaving(false);
    }
  };

  const previewLayout = crop
    ? (() => {
        const scale = Math.max(CROP_SIZE / crop.width, CROP_SIZE / crop.height) * zoom;
        const dispW = crop.width * scale;
        const dispH = crop.height * scale;
        const left = (CROP_SIZE - dispW) / 2 + offset.x;
        const top = (CROP_SIZE - dispH) / 2 + offset.y;
        return { dispW, dispH, left, top };
      })()
    : null;

  return (
    <div className="flex flex-col items-center gap-2">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onFileChange}
      />

      <button
        type="button"
        disabled={saving}
        onClick={() => fileInputRef.current?.click()}
        aria-label="Change profile picture"
        className="group relative inline-block rounded-full disabled:opacity-60"
      >
        <Avatar name={me.name} src={me.avatarUrl} size={96} className="ring-2 ring-line" />
        <span
          aria-hidden
          className="absolute bottom-0 right-0 grid h-8 w-8 place-items-center rounded-full bg-navy text-white ring-2 ring-white transition group-hover:bg-navy-2"
        >
          <Camera className="h-4 w-4" />
        </span>
      </button>

      {me.avatarUrl && (
        <button
          type="button"
          disabled={saving}
          onClick={removePhoto}
          className="text-sm font-semibold text-bad hover:underline disabled:opacity-50"
        >
          Remove photo
        </button>
      )}

      {status && (
        <p role="status" className="text-center text-sm font-semibold text-good">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="text-center text-sm font-semibold text-bad">
          {error}
        </p>
      )}

      {crop && previewLayout && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Crop profile picture"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) closeCrop();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy/60 p-4 backdrop-blur-xs"
        >
          <div className="sheet grid w-full max-w-sm gap-4 text-ink">
            <div className="text-center">
              <h2 className="condensed text-xl text-navy">Crop profile picture</h2>
              <p className="mt-0.5 text-xs text-slate">Drag to move and use the slider to zoom.</p>
            </div>

            <div
              className="relative mx-auto cursor-grab overflow-hidden rounded-2xl bg-page touch-none select-none active:cursor-grabbing"
              style={{ width: CROP_SIZE, height: CROP_SIZE }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerEnd}
              onPointerCancel={onPointerEnd}
            >
              <img
                src={crop.url}
                alt="Crop preview"
                draggable={false}
                className="pointer-events-none max-w-none select-none"
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: previewLayout.dispW,
                  height: previewLayout.dispH,
                  maxWidth: "none",
                  maxHeight: "none",
                  transform: `translate3d(${previewLayout.left}px, ${previewLayout.top}px, 0)`,
                }}
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-white/90"
                style={{ boxShadow: "0 0 0 9999px rgba(15, 33, 71, 0.55)" }}
              />
            </div>

            <div className="flex items-center gap-3 px-1">
              <ZoomOut className="h-4 w-4 shrink-0 text-slate" aria-hidden />
              <input
                type="range"
                min={1}
                max={3}
                step={0.01}
                value={zoom}
                disabled={saving}
                aria-label="Zoom"
                onChange={(e) => onZoomChange(Number(e.target.value))}
                className="w-full cursor-pointer"
              />
              <ZoomIn className="h-4 w-4 shrink-0 text-slate" aria-hidden />
            </div>

            {cropError && (
              <p role="alert" className="text-center text-sm font-semibold text-bad">
                {cropError}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn-ghost"
                disabled={saving}
                onClick={closeCrop}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={saving}
                onClick={saveCropped}
              >
                {saving ? "Saving…" : "Use photo"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
