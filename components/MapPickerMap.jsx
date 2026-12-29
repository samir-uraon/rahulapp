
"use client";

import { useEffect, useRef, useState } from "react";
import {
  Map,
  Marker,
  NavigationControl,
  setWorkerUrl,
} from "maplibre-gl";

import "maplibre-gl/dist/maplibre-gl.css";

setWorkerUrl(
  new URL(
    "maplibre-gl/dist/maplibre-gl-worker.mjs",
    import.meta.url
  ).toString()
);

const DEFAULT_CENTER = [86.9977, 22.4534];

function validCoordinates(latitude, longitude) {
  return (
    Number.isFinite(Number(latitude)) &&
    Number.isFinite(Number(longitude)) &&
    Number(latitude) >= -90 &&
    Number(latitude) <= 90 &&
    Number(longitude) >= -180 &&
    Number(longitude) <= 180
  );
}

export default function MapPickerMap({
  latitude,
  longitude,
  onSelect,
}) {
  const mapContainer = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onSelectRef = useRef(onSelect);

  const [mapMode, setMapMode] = useState("2D");

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  // Initialize map
  useEffect(() => {
    if (!mapContainer.current || mapRef.current) return;

    const hasCoordinates = validCoordinates(
      latitude,
      longitude
    );

    const center = hasCoordinates
      ? [Number(longitude), Number(latitude)]
      : DEFAULT_CENTER;

    const map = new Map({
      container: mapContainer.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center,
      zoom: hasCoordinates ? 17 : 15,
      pitch: 0,
      bearing: 0,
      maxPitch: 85,
      attributionControl: true,
    });

    mapRef.current = map;

    map.addControl(
      new NavigationControl({
        visualizePitch: true,
      }),
      "top-right"
    );

    // Zeriy custom marker
    const markerElement = document.createElement("div");

    markerElement.innerHTML = `
      <div style="
        position: relative;
        width: 34px;
        height: 34px;
        display: flex;
        align-items: center;
        justify-content: center;
      ">
        <div style="
          width: 30px;
          height: 30px;
          background: #6c3ce9;
          border: 3px solid white;
          border-radius: 50% 50% 50% 0;
          transform: rotate(-45deg);
          box-shadow: 0 2px 8px rgba(0,0,0,0.35);
        "></div>

        <div style="
          position: absolute;
          width: 7px;
          height: 7px;
          background: white;
          border-radius: 50%;
        "></div>
      </div>
    `;

    const marker = new Marker({
      element: markerElement,
      anchor: "bottom",
      draggable: true,
    });

    markerRef.current = marker;

    if (hasCoordinates) {
      marker.setLngLat(center).addTo(map);
    }

    // Map click
    map.on("click", (event) => {
      const { lat, lng } = event.lngLat;

      marker.setLngLat([lng, lat]).addTo(map);

      onSelectRef.current?.(lat, lng);
    });

    // Marker drag
    marker.on("dragend", () => {
      const position = marker.getLngLat();

      onSelectRef.current?.(
        position.lat,
        position.lng
      );
    });

    // Resize observer
    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });

    resizeObserver.observe(mapContainer.current);

    map.on("load", () => {
      map.resize();
    });

    return () => {
      resizeObserver.disconnect();
      marker.remove();
      map.remove();

      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  // Update selected coordinates
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;

    if (
      !map ||
      !marker ||
      !validCoordinates(latitude, longitude)
    ) {
      return;
    }

    const position = [
      Number(longitude),
      Number(latitude),
    ];

    marker.setLngLat(position).addTo(map);

    map.flyTo({
      center: position,
      zoom: 17,
      duration: 800,
      essential: true,
    });
  }, [latitude, longitude]);

  // Switch 2D / 3D
  const changeMapMode = (mode) => {
    const map = mapRef.current;

    if (!map || mapMode === mode) return;

    setMapMode(mode);

    map.easeTo({
      pitch: mode === "3D" ? 60 : 0,
      bearing: mode === "3D" ? -20 : 0,
      duration: 800,
      essential: true,
    });
  };

  return (
    <div className="relative h-full w-full overflow-hidden">

      {/* Map */}
      <div
        ref={mapContainer}
        className="h-full w-full"
        style={{ minHeight: "200px" }}
      />

      {/* 2D / 3D Toggle */}
      <div className="
        absolute top-3 left-3 z-[10]
        flex items-center gap-1
        rounded-xl border border-white/80
        bg-white/95 p-1
        shadow-lg backdrop-blur-md
      ">

        <button
          type="button"
          onClick={() => changeMapMode("2D")}
          className={`
            rounded-lg px-2 py-1
            text-xs font-bold transition-all
            ${
              mapMode === "2D"
                ? "bg-[#6c3ce9] text-white shadow-md"
                : "text-gray-600 hover:bg-gray-100"
            }
          `}
        >
          2D
        </button>

        <button
          type="button"
          onClick={() => changeMapMode("3D")}
          className={`
            rounded-lg px-2 py-1
            text-xs font-bold transition-all
            ${
              mapMode === "3D"
                ? "bg-[#6c3ce9] text-white shadow-md"
                : "text-gray-600 hover:bg-gray-100"
            }
          `}
        >
          3D
        </button>

      </div>
    </div>
  );
}
