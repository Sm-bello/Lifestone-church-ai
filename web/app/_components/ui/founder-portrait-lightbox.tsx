"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  IconRotate2,
  IconX,
  IconZoomIn,
  IconZoomOut,
} from "@tabler/icons-react";
import { DEVELOPER_PROFILE } from "../../_lib/developer-support";
import { cn } from "../../_lib/utils";

const ZOOM_STEPS = [1, 1.75, 2.5] as const;

export function FounderPortraitLightbox({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [zoomStepIdx, setZoomStepIdx] = useState(0);
  const zoomScale = ZOOM_STEPS[zoomStepIdx];

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${DEVELOPER_PROFILE.name} portrait viewer`}
      data-lenis-prevent
      onClick={onClose}
      className="fixed inset-0 z-[120] flex flex-col bg-[#030711]/92 p-4 backdrop-blur-xl sm:p-6"
    >
      {/* Top Toolbar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 rounded-2xl border border-white/14 bg-[#07111F]/90 px-4 py-2.5 shadow-xl"
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">
            {DEVELOPER_PROFILE.name}
          </p>
          <p className="text-xs text-muted-foreground">
            Tap or click portrait to zoom ({Math.round(zoomScale * 100)}%)
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={zoomStepIdx === 0}
            onClick={() => setZoomStepIdx((i) => Math.max(0, i - 1))}
            aria-label="Zoom out"
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-xl border border-white/14 bg-white/[0.05] text-foreground transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <IconZoomOut size={16} />
          </button>
          <button
            type="button"
            disabled={zoomStepIdx === ZOOM_STEPS.length - 1}
            onClick={() =>
              setZoomStepIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))
            }
            aria-label="Zoom in"
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-xl border border-white/14 bg-white/[0.05] text-foreground transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <IconZoomIn size={16} />
          </button>
          {zoomStepIdx > 0 && (
            <button
              type="button"
              onClick={() => setZoomStepIdx(0)}
              aria-label="Reset zoom"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-xl border border-white/14 bg-white/[0.05] text-foreground transition-colors hover:bg-white/10"
            >
              <IconRotate2 size={16} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close portrait viewer"
            className="ml-1 inline-flex size-8 cursor-pointer items-center justify-center rounded-xl border border-white/14 bg-white/[0.08] text-foreground transition-colors hover:border-accent-gold/50 hover:text-accent-gold"
          >
            <IconX size={16} />
          </button>
        </div>
      </div>

      {/* Scrollable Tap-to-Zoom Portrait Stage */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="mx-auto mt-3 flex min-h-0 w-full max-w-4xl flex-1 items-center justify-center overflow-auto rounded-2xl border border-white/12 bg-black p-3 shadow-2xl"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={DEVELOPER_PROFILE.portraitSrc}
          alt={DEVELOPER_PROFILE.portraitAlt}
          onClick={() => setZoomStepIdx((i) => (i + 1) % ZOOM_STEPS.length)}
          style={{
            width: zoomScale === 1 ? "auto" : `${Math.round(zoomScale * 100)}%`,
            maxWidth: zoomScale === 1 ? "100%" : "none",
            maxHeight: zoomScale === 1 ? "78vh" : "none",
          }}
          className={cn(
            "select-none rounded-xl object-contain transition-all duration-200",
            zoomStepIdx < ZOOM_STEPS.length - 1
              ? "cursor-zoom-in"
              : "cursor-zoom-out"
          )}
        />
      </div>
    </div>,
    document.body
  );
}
