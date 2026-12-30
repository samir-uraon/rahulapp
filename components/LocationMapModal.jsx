
"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";

import {
  X,
  MapPin,
  Loader2,
  Check,
  LocateFixed,
  Navigation,
  Search,
} from "lucide-react";

import toast from "react-hot-toast";

const DEFAULT_LOCATION = {
  type: "default",
  placeId: null,
  name: "Jhargram",
  address: "Jhargram, West Bengal, India",
  latitude: 22.4534,
  longitude: 86.9977,
  city: "Jhargram",
  state: "West Bengal",
  pinCode: "",
};

const MapPickerMap = dynamic(() => import("./MapPickerMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-gray-100">
      <Loader2 className="h-7 w-7 animate-spin text-violet-600" />
      <span className="ml-2 text-sm text-gray-600">
        Loading map...
      </span>
    </div>
  ),
});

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

function getInitialLocation(location) {
  if (!location) return DEFAULT_LOCATION;

  const latitude = Number(
    location.latitude ?? location.lat
  );

  const longitude = Number(
    location.longitude ?? location.lng ?? location.lon
  );

  if (!validCoordinates(latitude, longitude)) {
    return DEFAULT_LOCATION;
  }

  return {
    ...DEFAULT_LOCATION,
    ...location,
    latitude,
    longitude,
    name: location.name || location.city || "Selected location",
    address:
      location.address ||
      location.name ||
      "Selected location",
  };
}

function normalizeSuggestion(item, index) {
  const latitude = Number(
    item.latitude ??
      item.lat ??
      item.geometry?.coordinates?.[1] ??
      item.location?.latitude
  );

  const longitude = Number(
    item.longitude ??
      item.lon ??
      item.lng ??
      item.geometry?.coordinates?.[0] ??
      item.location?.longitude
  );

  const address =
    item.address ||
    item.display_name ||
    item.formatted ||
    item.name ||
    item.properties?.formatted ||
    "";

  const name =
    item.name ||
    item.properties?.name ||
    address.split(",")[0] ||
    "Selected location";

  return {
    ...item,
    id: item.id || item.placeId || item.place_id || index,
    placeId: item.placeId || item.place_id || item.id || null,
    name,
    address,
    latitude,
    longitude,
    city:
      item.city ||
      item.addressDetails?.city ||
      (typeof item.address === "object"
        ? item.address.city
        : "") ||
      "",
    state:
      item.state ||
      item.addressDetails?.state ||
      "",
    pinCode:
      item.pinCode ||
      item.pincode ||
      item.postcode ||
      "",
  };
}

export default function LocationMapModal({
  open,
  onClose,
  onConfirm,
  initialLocation,
  reverseGeocode: reverseGeocodeProp,
}) {
  const [selected, setSelected] = useState(() =>
    getInitialLocation(initialLocation)
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState([]);

  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchRevision, setSearchRevision] = useState(0);
  const [error, setError] = useState("");

  const searchRequestIdRef = useRef(0);
  const locationRequestIdRef = useRef(0);
  const nativeRequestIdRef = useRef(0);
  const initialLocationRef = useRef(initialLocation);

  // Prevent automatic search after selecting a suggestion.
  const suggestionSelectedRef = useRef(false);

  useEffect(() => {
    initialLocationRef.current = initialLocation;
  }, [initialLocation]);

  // Initialize whenever the modal opens.
  useEffect(() => {
    if (!open) return;

    const initial = getInitialLocation(
      initialLocationRef.current
    );

    ++searchRequestIdRef.current;
    ++locationRequestIdRef.current;

    suggestionSelectedRef.current = false;

    setSelected(initial);
    setSearchQuery("");
    setSuggestions([]);
    setShowSuggestions(false);
    setSearching(false);
    setLocating(false);
    setConfirming(false);
    setError("");
  }, [open]);

  // Prevent background scrolling and support Escape.
  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        if (showSuggestions) {
          setShowSuggestions(false);
        } else {
          onClose?.();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose, showSuggestions]);

  // =====================================================
  // SEARCH LOCATIONS
  // =====================================================

  useEffect(() => {
    if (!open) return;

    const query = searchQuery.trim();

    // Do not search again after selecting a suggestion.
    if (suggestionSelectedRef.current) {
      setSearching(false);
      return;
    }

    const requestId = ++searchRequestIdRef.current;

    if (query.length < 2) {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    setSearching(true);
    setError("");

    const timeoutId = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/location/search?q=${encodeURIComponent(query)}`,
          {
            method: "GET",
            cache: "no-store",
            headers: {
              Accept: "application/json",
            },
          }
        );

        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            result.message ||
              result.error ||
              "Unable to search locations."
          );
        }

        if (requestId !== searchRequestIdRef.current) return;

        const rawSuggestions = Array.isArray(result)
          ? result
          : result.suggestions ||
            result.results ||
            result.data ||
            [];

        const normalized = rawSuggestions
          .map(normalizeSuggestion)
          .filter((item) =>
            validCoordinates(item.latitude, item.longitude)
          );

        setSuggestions(normalized);
        setShowSuggestions(true);
      } catch (searchError) {
        if (requestId !== searchRequestIdRef.current) return;

        console.error("LOCATION_SEARCH_ERROR:", searchError);
        setSuggestions([]);
        setError(searchError.message || "Location search failed.");
      } finally {
        if (requestId === searchRequestIdRef.current) {
          setSearching(false);
        }
      }
    }, 400);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [searchQuery, open, searchRevision]);

  // =====================================================
  // REVERSE GEOCODING
  // =====================================================

  async function reverseGeocode(latitude, longitude) {
    if (typeof reverseGeocodeProp === "function") {
      try {
        const result = await reverseGeocodeProp(
          latitude,
          longitude
        );

        if (result) return result;
      } catch (reverseError) {
        console.error(
          "CUSTOM_REVERSE_GEOCODING_ERROR:",
          reverseError
        );
      }
    }

    try {
      const response = await fetch(
        `/api/location/reverse?lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`,
        {
          method: "GET",
          cache: "no-store",
          headers: {
            Accept: "application/json",
          },
        }
      );

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result.message || "Reverse geocoding failed."
        );
      }

      const address = result.address || {};

      return {
        address: result.display_name || "",
        city:
          address.city ||
          address.town ||
          address.village ||
          address.municipality ||
          address.county ||
          "",
        state: address.state || "",
        pinCode: address.postcode || "",
        country: address.country || "",
        latitude: Number(latitude),
        longitude: Number(longitude),
      };
    } catch (reverseError) {
      console.error("REVERSE_GEOCODING_ERROR:", reverseError);
      return null;
    }
  }

  // =====================================================
  // SELECT COORDINATES ON MAP
  // =====================================================

  async function selectCoordinates(latitude, longitude) {
    if (!validCoordinates(latitude, longitude)) return;

    const requestId = ++locationRequestIdRef.current;

    setShowSuggestions(false);
    setSuggestions([]);
    setError("");

    const lat = Number(latitude);
    const lng = Number(longitude);

    setSelected((previous) => ({
      ...previous,
      type: "manual",
      latitude: lat,
      longitude: lng,
      name: "Selected location",
      address: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
    }));

    const addressData = await reverseGeocode(lat, lng);

    if (requestId !== locationRequestIdRef.current) return;

    if (addressData) {
      setSelected((previous) => ({
        ...previous,
        ...addressData,
        type: "manual",
        latitude: lat,
        longitude: lng,
        name:
          addressData.city ||
          addressData.address?.split(",")[0] ||
          "Selected location",
        address:
          addressData.address ||
          `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      }));
    }
  }

  // =====================================================
  // SELECT SEARCH SUGGESTION
  // =====================================================

  async function handleSelectSuggestion(item) {
    if (!item) return;

    // Lock searching before updating the input value.
    suggestionSelectedRef.current = true;

    // Cancel any previous pending search.
    ++searchRequestIdRef.current;

    const requestId = ++locationRequestIdRef.current;

    setSuggestions([]);
    setShowSuggestions(false);
    setSearching(false);
    setError("");

    const latitude = Number(item.latitude);
    const longitude = Number(item.longitude);

    if (!validCoordinates(latitude, longitude)) {
      toast.error("Invalid location selected.");
      return;
    }

    const initialData = {
      type: "search",
      placeId: item.placeId || null,
      name: item.name || "Selected location",
      address: item.address || item.name || "Selected location",
      latitude,
      longitude,
      city: item.city || "",
      state: item.state || "",
      pinCode: item.pinCode || "",
    };

    setSearchQuery(item.name || item.address);
    setSelected(initialData);

    const addressData = await reverseGeocode(
      latitude,
      longitude
    );

    if (requestId !== locationRequestIdRef.current) return;

    if (addressData) {
      setSelected((previous) => ({
        ...previous,
        ...addressData,
        type: "search",
        placeId: item.placeId || null,
        latitude,
        longitude,
        name:
          item.name ||
          addressData.city ||
          "Selected location",
        address:
          addressData.address ||
          item.address ||
          item.name,
      }));
    }
  }

  // =====================================================
  // EXPO NATIVE LOCATION BRIDGE
  // =====================================================

  function requestNativeLocation() {
    if (
      typeof window === "undefined" ||
      typeof window.ReactNativeWebView?.postMessage !== "function"
    ) {
      return Promise.resolve({
        available: false,
      });
    }

    const requestId =
      `${Date.now()}-${++nativeRequestIdRef.current}`;

    return new Promise((resolve) => {
      let timeoutId;

      const cleanup = () => {
        window.removeEventListener(
          "zeriy:native-location",
          handleLocation
        );

        window.clearTimeout(timeoutId);
      };

      const handleLocation = (event) => {
        const result = event.detail;

        if (result?.requestId !== requestId) return;

        cleanup();

        resolve({
          available: true,
          result,
        });
      };

      window.addEventListener(
        "zeriy:native-location",
        handleLocation
      );

      timeoutId = window.setTimeout(() => {
        cleanup();

        resolve({
          available: true,
          result: {
            success: false,
            error:
              "Mobile location request timed out. Please try again.",
          },
        });
      }, 25000);

      try {
        window.ReactNativeWebView.postMessage(
          JSON.stringify({
            type: "ZERIY_GET_CURRENT_LOCATION",
            requestId,
          })
        );
      } catch (nativeError) {
        cleanup();

        resolve({
          available: true,
          result: {
            success: false,
            error: "Unable to communicate with the mobile app.",
          },
        });
      }
    });
  }

  // =====================================================
  // BROWSER GPS FALLBACK
  // =====================================================

  function getBrowserLocation() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(
          new Error("Geolocation is not supported by this browser.")
        );
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (position) => {
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy ?? null,
          });
        },
        (gpsError) => {
          let message = "Unable to get your current location.";

          if (gpsError.code === gpsError.PERMISSION_DENIED) {
            message =
              "Location permission denied. Please allow location access.";
          } else if (
            gpsError.code === gpsError.POSITION_UNAVAILABLE
          ) {
            message =
              "Your location is unavailable. Check your device location settings.";
          } else if (gpsError.code === gpsError.TIMEOUT) {
            message =
              "Location request timed out. Please try again.";
          }

          reject(new Error(message));
        },
        {
          enableHighAccuracy: true,
          timeout: 20000,
          maximumAge: 0,
        }
      );
    });
  }

  // =====================================================
  // CURRENT LOCATION
  // =====================================================

  async function handleLiveLocation() {
    if (locating) return;

    setLocating(true);
    setError("");

    try {
      let coordinates;

      const nativeResponse = await requestNativeLocation();

      if (nativeResponse.available) {
        const result = nativeResponse.result;

        if (!result?.success) {
          throw new Error(
            result?.error || "Unable to get mobile location."
          );
        }

        coordinates = {
          latitude: Number(result.latitude),
          longitude: Number(result.longitude),
        };
      } else {
        coordinates = await getBrowserLocation();
      }

      if (
        !validCoordinates(
          coordinates.latitude,
          coordinates.longitude
        )
      ) {
        throw new Error("Invalid location coordinates received.");
      }

      await selectCoordinates(
        coordinates.latitude,
        coordinates.longitude
      );

      toast.success("Current location detected.");
    } catch (gpsError) {
      console.error("CURRENT_LOCATION_ERROR:", gpsError);

      setError(
        gpsError.message || "Unable to get your current location."
      );

      toast.error(
        gpsError.message || "Unable to get your current location."
      );
    } finally {
      setLocating(false);
    }
  }

  // =====================================================
  // CONFIRM LOCATION
  // =====================================================

  async function handleConfirm() {
    if (
      !validCoordinates(
        selected.latitude,
        selected.longitude
      )
    ) {
      toast.error("Please select a valid location on the map.");
      return;
    }

    setConfirming(true);

    try {
      const locationData = {
        ...selected,
        latitude: Number(selected.latitude),
        longitude: Number(selected.longitude),
        address:
          selected.address ||
          `${selected.latitude}, ${selected.longitude}`,
        name: selected.name || "Selected location",
      };

      await onConfirm?.(locationData);
    } catch (confirmError) {
      console.error("CONFIRM_LOCATION_ERROR:", confirmError);

      toast.error(
        confirmError.message || "Unable to confirm location."
      );
    } finally {
      setConfirming(false);
    }
  }

  // =====================================================
  // SEARCH INPUT HANDLERS
  // =====================================================

  function handleSearchChange(event) {
    // A new user edit allows suggestions again.
    suggestionSelectedRef.current = false;

    ++searchRequestIdRef.current;

    setSearchQuery(event.target.value);
    setSuggestions([]);
    setShowSuggestions(true);
    setSearching(false);
    setError("");
  }

  function handleSearchFocus() {
    const query = searchQuery.trim();

    if (query.length < 2) return;

    // Do not reopen suggestions for the already-selected result.
    if (suggestionSelectedRef.current) return;

    setShowSuggestions(true);

    if (suggestions.length === 0 && !searching) {
      setSearchRevision((revision) => revision + 1);
    }
  }

  function clearSearch() {
    ++searchRequestIdRef.current;

    suggestionSelectedRef.current = false;

    setSearchQuery("");
    setSuggestions([]);
    setShowSuggestions(false);
    setSearching(false);
    setError("");
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col bg-white">
      {/* Header */}
      <header className="relative z-[1000] flex shrink-0 items-center justify-between border-b border-gray-200 bg-white px-3 py-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-100">
            <MapPin className="h-5 w-5 text-violet-700" />
          </div>

          <div className="min-w-0">
            <h2 className="text-sm font-bold text-gray-900 sm:text-base">
              Select Location
            </h2>
            <p className="text-[11px] text-gray-500 sm:text-xs">
              Search or select a point on the map
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close map"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-600 transition hover:bg-gray-200"
        >
          <X size={19} />
        </button>
      </header>

      {/* Search */}
      <section className="relative z-[1000] w-full shrink-0 border-b border-gray-100 bg-white px-3 py-2 sm:px-5">
        <div className="relative flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              size={17}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            />

            <input
              type="text"
              value={searchQuery}
              onChange={handleSearchChange}
              onFocus={handleSearchFocus}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setShowSuggestions(false);
                }
              }}
              placeholder="Search area, street or city..."
              autoComplete="off"
              className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 pl-9 pr-9 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-violet-400 focus:bg-white focus:ring-2 focus:ring-violet-100"
            />

            {searchQuery && (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>

        {/* Search suggestions */}
        {showSuggestions &&
          (searching || suggestions.length > 0 || error) && (
            <div className="absolute left-3 right-3 top-[calc(100%-1px)] z-[1200] max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-xl sm:left-5 sm:right-5">
              {searching && (
                <div className="flex items-center gap-2 px-3 py-3 text-xs text-gray-500">
                  <Loader2
                    size={15}
                    className="animate-spin text-violet-600"
                  />
                  Searching locations...
                </div>
              )}

              {!searching &&
                suggestions.map((item, index) => (
                  <button
                    key={`${item.id}-${index}`}
                    type="button"
                    onClick={() => handleSelectSuggestion(item)}
                    className="flex w-full items-start gap-3 border-b border-gray-100 px-3 py-3 text-left transition last:border-0 hover:bg-violet-50"
                  >
                    <MapPin
                      size={17}
                      className="mt-0.5 shrink-0 text-violet-600"
                    />

                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-gray-800">
                        {item.name}
                      </span>

                      <span className="mt-0.5 block line-clamp-2 text-xs text-gray-500">
                        {item.address}
                      </span>
                    </span>
                  </button>
                ))}

              {!searching &&
                suggestions.length === 0 &&
                !error && (
                  <p className="px-3 py-3 text-xs text-gray-500">
                    No locations found.
                  </p>
                )}

              {error && (
                <p className="px-3 py-3 text-xs text-red-500">
                  {error}
                </p>
              )}
            </div>
          )}
      </section>

      {/* Map */}
      <main className="relative z-0 min-h-0 h-full w-full flex-1 overflow-hidden bg-gray-100">
        <div className="absolute inset-0 h-full w-full">
          <MapPickerMap
            latitude={selected.latitude}
            longitude={selected.longitude}
            onSelect={selectCoordinates}
          />
        </div>

        {/* Floating current-location button */}
        <button
          type="button"
          onClick={handleLiveLocation}
          disabled={locating}
          title="My Location"
          className="absolute sm:right-18 right-15 top-4 z-[500] flex  items-center gap-2 rounded-xl border border-gray-200 bg-white p-2.5 text-xs font-semibold text-gray-800 shadow-lg transition hover:bg-violet-50 disabled:opacity-60 sm:text-sm"
        >
          {locating ? (
            <Loader2
              size={17}
              className="animate-spin text-violet-600"
            />
          ) : (
            <LocateFixed
              size={17}
              className="text-violet-600"
            />
          )}
        </button>
      </main>

      {/* Footer */}
      <footer className="relative z-[1000] w-full shrink-0 border-t border-gray-200 bg-white px-3 py-2 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-5">
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-violet-50 px-3 py-2">
            <Navigation
              size={18}
              className="shrink-0 text-violet-700"
            />

            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-wide text-violet-700">
                Selected Address
              </p>

              <p className="truncate text-xs font-medium text-gray-800 sm:text-xs">
                {selected.address || "Select location"}
              </p>

              <p className="truncate text-[9px] text-gray-500 sm:text-xs">
                {Number(selected.latitude).toFixed(6)},{" "}
                {Number(selected.longitude).toFixed(6)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={
              confirming ||
              !validCoordinates(
                selected.latitude,
                selected.longitude
              )
            }
            className="flex h-9 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:min-w-[170px]"
          >
            {confirming ? (
              <Loader2 size={17} className="animate-spin" />
            ) : (
              <Check size={18} />
            )}

            {confirming ? "Confirming..." : "Confirm Location"}
          </button>
        </div>
      </footer>
    </div>
  );
}
