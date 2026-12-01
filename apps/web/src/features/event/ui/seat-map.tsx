"use client";

import React, { useState, useRef, useCallback, useEffect } from "react";
import { Plus, Minus, Maximize2 } from "lucide-react";
import { VENUE_SVG, type VenueMapKey } from "@/features/venue";
import { formatVnd } from "@/shared/lib/format-vi";
import { clampPanToMap } from "../domain/seat-map-geometry";

export interface SeatMapProps {
  mapKey: VenueMapKey;
  activeZoneId?: string | null;
  hoveredZoneId?: string | null;
  zoneInfoMap?: Record<
    string,
    { name: string; minPrice: number; count: number }
  >;
  allowUnconfiguredZones?: boolean;
  onSelectZone: (zoneId: string | null) => void;
  onHoverZone: (zoneId: string | null) => void;
}

export function SeatMap(props: SeatMapProps) {
  return <SeatMapView key={props.mapKey} {...props} />;
}

function SeatMapView({
  mapKey,
  activeZoneId,
  hoveredZoneId,
  zoneInfoMap = {},
  allowUnconfiguredZones = false,
  onSelectZone,
  onHoverZone,
}: SeatMapProps) {
  const mapData = VENUE_SVG[mapKey] || VENUE_SVG["arena-t-stage"];

  // Pan, Zoom & Dragging
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const panStartRef = useRef({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [viewportSize, setViewportSize] = useState({
    canvasWidth: 0,
    canvasHeight: 0,
    svgWidth: 0,
    svgHeight: 0,
  });

  // Track the actual canvas/SVG dimensions so minimap geometry matches letterboxed maps.
  useEffect(() => {
    const canvas = canvasRef.current;
    const svg = svgRef.current;
    if (!canvas || !svg) return;

    const observer = new ResizeObserver(() => {
      const nextSize = {
        canvasWidth: canvas.clientWidth,
        canvasHeight: canvas.clientHeight,
        svgWidth: svg.clientWidth,
        svgHeight: svg.clientHeight,
      };
      setViewportSize((current) =>
        current.canvasWidth === nextSize.canvasWidth &&
        current.canvasHeight === nextSize.canvasHeight &&
        current.svgWidth === nextSize.svgWidth &&
        current.svgHeight === nextSize.svgHeight
          ? current
          : nextSize,
      );
    });

    observer.observe(canvas);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  const visiblePan = clampPanToMap({
    pan,
    zoom,
    containerWidth: viewportSize.canvasWidth,
    containerHeight: viewportSize.canvasHeight,
    svgWidth: viewportSize.svgWidth,
    svgHeight: viewportSize.svgHeight,
    viewBox: mapData.viewBox,
  });

  // Tooltip for overview hover: only shows price on white background when zone has available seats
  const [tooltip, setTooltip] = useState<{
    price: number;
    x: number;
    y: number;
  } | null>(null);

  const updateZoom = (nextZoom: number) => {
    setZoom(nextZoom);
    setPan((currentPan) =>
      clampPanToMap({
        pan: currentPan,
        zoom: nextZoom,
        containerWidth: viewportSize.canvasWidth,
        containerHeight: viewportSize.canvasHeight,
        svgWidth: viewportSize.svgWidth,
        svgHeight: viewportSize.svgHeight,
        viewBox: mapData.viewBox,
      }),
    );
  };
  const handleZoomIn = () =>
    updateZoom(Math.min(2.5, Number((zoom + 0.25).toFixed(2))));
  const handleZoomOut = () =>
    updateZoom(Math.max(0.75, Number((zoom - 0.25).toFixed(2))));
  const handleReset = () => {
    // Reset zoom and pan only - do not wipe selected activeZoneId (Gia Khang review #12)
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    panStartRef.current = { ...visiblePan };
  };

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (isDragging) {
        const dx = e.clientX - dragStartRef.current.x;
        const dy = e.clientY - dragStartRef.current.y;
        setPan(
          clampPanToMap({
            pan: {
              x: panStartRef.current.x + dx,
              y: panStartRef.current.y + dy,
            },
            zoom,
            containerWidth: viewportSize.canvasWidth,
            containerHeight: viewportSize.canvasHeight,
            svgWidth: viewportSize.svgWidth,
            svgHeight: viewportSize.svgHeight,
            viewBox: mapData.viewBox,
          }),
        );
        return;
      }

      const target = (e.target as Element).closest("[data-zone]");
      if (target) {
        const zid = target.getAttribute("data-zone");
        if (zid && zid !== "11448" && zid !== "885") {
          if (zoneInfoMap[zid] && zoneInfoMap[zid].count > 0) {
            onHoverZone(zid);
            const rect = canvasRef.current?.getBoundingClientRect();
            if (rect) {
              setTooltip({
                price: zoneInfoMap[zid].minPrice,
                x: e.clientX - rect.left,
                y: e.clientY - rect.top,
              });
            }
            return;
          }
          if (allowUnconfiguredZones) {
            onHoverZone(zid);
            setTooltip(null);
            return;
          }
        }
      }
      onHoverZone(null);
      setTooltip(null);
    },
    [
      isDragging,
      onHoverZone,
      zoneInfoMap,
      allowUnconfiguredZones,
      zoom,
      viewportSize,
      mapData.viewBox,
    ],
  );

  // Mouseup must bubble from the minimap so canvas drags always finish.
  const handleMouseUp = () => setIsDragging(false);

  // Touch (mobile): one finger pans, two fingers pinch-zoom.
  const pinchStartRef = useRef<{ distance: number; zoom: number } | null>(null);
  const touchDistance = (touches: React.TouchList) =>
    Math.hypot(
      touches[0].clientX - touches[1].clientX,
      touches[0].clientY - touches[1].clientY,
    );
  const clampTo = (nextPan: { x: number; y: number }, nextZoom: number) =>
    clampPanToMap({
      pan: nextPan,
      zoom: nextZoom,
      containerWidth: viewportSize.canvasWidth,
      containerHeight: viewportSize.canvasHeight,
      svgWidth: viewportSize.svgWidth,
      svgHeight: viewportSize.svgHeight,
      viewBox: mapData.viewBox,
    });

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      pinchStartRef.current = { distance: touchDistance(e.touches), zoom };
      setIsDragging(false);
      return;
    }
    if (e.touches.length === 1) {
      const t = e.touches[0];
      setIsDragging(true);
      dragStartRef.current = { x: t.clientX, y: t.clientY };
      panStartRef.current = { ...visiblePan };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const ratio = touchDistance(e.touches) / pinchStartRef.current.distance;
      const nextZoom = Math.min(
        2.5,
        Math.max(0.75, Number((pinchStartRef.current.zoom * ratio).toFixed(2))),
      );
      updateZoom(nextZoom);
      return;
    }
    if (e.touches.length === 1 && isDragging) {
      const t = e.touches[0];
      setPan(
        clampTo(
          {
            x: panStartRef.current.x + (t.clientX - dragStartRef.current.x),
            y: panStartRef.current.y + (t.clientY - dragStartRef.current.y),
          },
          zoom,
        ),
      );
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) pinchStartRef.current = null;
    if (e.touches.length === 0) setIsDragging(false);
  };

  // Click on overview zone
  const handleClick = (e: React.MouseEvent) => {
    const dx = Math.abs(e.clientX - dragStartRef.current.x);
    const dy = Math.abs(e.clientY - dragStartRef.current.y);
    if (dx > 5 || dy > 5) return;

    const target = (e.target as Element).closest("[data-zone]");
    if (target) {
      const zid = target.getAttribute("data-zone");
      if (zid && zid !== "11448" && zid !== "885") {
        const info = zoneInfoMap[zid];
        // Do not allow selecting sold out / unavailable zones unless editor mode
        if (!allowUnconfiguredZones && (!info || info.count <= 0)) {
          return;
        }
        onSelectZone(activeZoneId === zid ? null : zid);
        return;
      }
    }
    // Deselect if clicking outside
    onSelectZone(null);
  };

  const safeZoneAttr = (id: string | null | undefined) =>
    id && /^[a-zA-Z0-9_-]+$/.test(id) ? id : null;
  const safeHoveredZoneId = safeZoneAttr(hoveredZoneId);
  const safeActiveZoneId = safeZoneAttr(activeZoneId);

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Sơ đồ khán đài tương tác"
      className="relative w-full h-full bg-checkout-page overflow-hidden select-none flex flex-col font-sans"
    >
      {/* Floating Toolbar: Zoom & Reset */}
      <div className="absolute top-4 right-4 z-20 flex flex-col rounded-md bg-background border border-control-border shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label="Phóng to"
          className="size-8 flex items-center justify-center text-foreground hover:bg-fill transition-colors border-b border-checkout-border"
        >
          <Plus className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label="Thu nhỏ"
          className="size-8 flex items-center justify-center text-foreground hover:bg-fill transition-colors border-b border-checkout-border"
        >
          <Minus className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={handleReset}
          aria-label="Căn giữa toàn cảnh"
          className="size-8 flex items-center justify-center text-foreground hover:bg-fill transition-colors"
        >
          <Maximize2 className="size-3" />
        </button>
      </div>

      {/* SVG Canvas Workspace */}
      <div
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          setIsDragging(false);
          onHoverZone(null);
          setTooltip(null);
        }}
        onClick={handleClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{ touchAction: "none" }}
        className="flex-1 w-full h-full relative cursor-grab active:cursor-grabbing overflow-hidden"
      >
        {/* Floating Hover Tooltip: Positioned directly above cursor and aligned center */}
        {tooltip && (
          <div
            style={{
              left: `${tooltip.x}px`,
              top: `${tooltip.y - 12}px`,
              pointerEvents: "none",
            }}
            className="absolute z-30 transform -translate-x-1/2 -translate-y-full bg-foreground text-background font-bold text-[13px] px-3 py-1 rounded-[6px] shadow-md whitespace-nowrap pointer-events-none select-none"
          >
            {formatVnd(tooltip.price)}
            <div className="absolute left-1/2 top-full -translate-x-1/2 -mt-[1px] w-0 h-0 border-x-4 border-x-transparent border-t-4 border-t-foreground" />
          </div>
        )}

        {/* SVG Canvas with Pan & Zoom */}
        <div
          style={{
            transform: `translate(${visiblePan.x}px, ${visiblePan.y}px) scale(${zoom})`,
            transformOrigin: "center center",
            transition: isDragging ? "none" : "transform 0.15s ease-out",
          }}
          className="w-full h-full flex items-center justify-center p-4 gpu-layer"
        >
          <svg
            ref={svgRef}
            viewBox={mapData.viewBox}
            className="w-full h-full max-h-[82vh] transition-colors duration-150"
            preserveAspectRatio="xMidYMid meet"
            dangerouslySetInnerHTML={{ __html: mapData.markup }}
          />
        </div>

        {/* Dynamic SVG Styles for Zone Highlights */}
        <style
          dangerouslySetInnerHTML={{
            __html: `
          .sec {
            fill: var(--accent);
            stroke: var(--ring);
            stroke-width: 3px;
            transition: all 0.2s ease;
            cursor: pointer;
          }
          g[data-zone="11448"],
          g[data-zone="885"] {
            cursor: not-allowed !important;
          }
          g[data-zone="11448"] .sec,
          g[data-zone="885"] .sec {
            fill: var(--fill-hover) !important;
            stroke: var(--control-border) !important;
            cursor: not-allowed !important;
            opacity: 0.85 !important;
          }
          g[data-zone="11448"] text,
          g[data-zone="885"] text {
            fill: var(--muted-foreground) !important;
            font-weight: 600 !important;
          }
          g[data-zone] {
            cursor: ${allowUnconfiguredZones ? "pointer" : "default"};
          }
          g[data-zone] .sec {
            fill: var(--fill-hover);
            stroke: var(--control-border);
            stroke-width: 2.5px;
            cursor: ${allowUnconfiguredZones ? "pointer" : "not-allowed"};
            transition: all 0.15s ease;
            opacity: 0.85;
          }
          g[data-zone] text {
            fill: var(--muted-foreground);
            font-family: var(--font-sans), system-ui, sans-serif;
            font-weight: 600;
            pointer-events: none;
            user-select: none;
          }
          ${Object.keys(zoneInfoMap)
            .filter((zid) => /^[a-zA-Z0-9_-]+$/.test(zid))
            .map((zid) => {
              const info = zoneInfoMap[zid];
              if (!info || info.count <= 0) {
                return `
          g[data-zone="${zid}"] {
            cursor: not-allowed !important;
          }
          g[data-zone="${zid}"] .sec {
            fill: var(--fill-hover) !important;
            stroke: var(--control-border) !important;
            stroke-width: 2.5px !important;
            cursor: not-allowed !important;
            opacity: 0.85 !important;
          }
          g[data-zone="${zid}"] text {
            fill: var(--muted-foreground) !important;
            font-weight: 600 !important;
          }
                `;
              }
              return `
          g[data-zone="${zid}"] {
            cursor: pointer !important;
          }
          g[data-zone="${zid}"] .sec {
            fill: var(--accent) !important;
            stroke: var(--ring) !important;
            stroke-width: 3px !important;
            cursor: pointer !important;
            opacity: 1 !important;
          }
          g[data-zone="${zid}"] text {
            fill: var(--accent-foreground) !important;
            font-weight: 800 !important;
          }
              `;
            })
            .join("\n")}
          ${
            safeHoveredZoneId &&
            (allowUnconfiguredZones ||
              (zoneInfoMap[safeHoveredZoneId] &&
                zoneInfoMap[safeHoveredZoneId].count > 0))
              ? `
            g[data-zone="${safeHoveredZoneId}"] .sec {
              fill: var(--primary) !important;
              stroke: var(--primary-strong) !important;
              stroke-width: 6px !important;
            }
            g[data-zone="${safeHoveredZoneId}"] text {
              fill: var(--primary-foreground) !important;
              font-weight: 800 !important;
            }
          `
              : ""
          }
          ${
            safeActiveZoneId
              ? `
            g[data-zone]:not([data-zone="${safeActiveZoneId}"]) {
              opacity: 0.4;
            }
            g[data-zone="${safeActiveZoneId}"] .sec {
              fill: var(--foreground) !important;
              stroke: var(--primary-foreground) !important;
              stroke-width: 7px !important;
              opacity: 1 !important;
            }
            g[data-zone="${safeActiveZoneId}"] text {
              fill: var(--primary-foreground) !important;
              font-weight: 800 !important;
            }
          `
              : ""
          }
          .stage {
            fill: var(--surface-dark) !important;
          }
          .stage-label {
            fill: var(--primary-foreground) !important;
            font-weight: 800 !important;
            letter-spacing: 0.08em;
          }
          .prop {
            fill: var(--secondary) !important;
          }
          .prop-box {
            stroke: var(--border) !important;
          }
          /* Football pitch styling */
          .pitch-apron {
            fill: var(--secondary);
            stroke: var(--border);
          }
          .pitch {
            fill: var(--venue-pitch) !important;
            stroke: var(--venue-pitch-stroke) !important;
          }
          .pitch-mark {
            stroke: var(--primary-foreground) !important;
            fill: none !important;
          }
          `,
          }}
        />
      </div>
    </div>
  );
}
