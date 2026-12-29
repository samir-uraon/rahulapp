
"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { MapPin, X, Map as MapIcon, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { useSession } from "next-auth/react";

const LocationMapModal = dynamic(
  () => import("./LocationMapModal"),
  { ssr: false }
);

const STORAGE_KEY = "Zeriy-location";
const LEGACY_STORAGE_KEY = "queueease-location";

const ALLOWED_LOCATION_TYPES = [
  "current",
  "search",
  "manual",
];

const DEFAULT_LOCATION = {
  type: "manual",
  name: "Jhargram",
  address: "Jhargram, West Bengal, India",
  latitude: 22.4534,
  longitude: 86.9977,
  city: "Jhargram",
  state: "West Bengal",
  pinCode: "",
};

function normalizeLocationType(type) {
  if (type === "gps") return "current";

  return ALLOWED_LOCATION_TYPES.includes(type)
    ? type
    : "search";
}

function getCachedLocation() {
  try {
    const value =
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem(LEGACY_STORAGE_KEY);

    if (!value) return null;

    const parsed = JSON.parse(value);

    if (parsed && typeof parsed === "object") {
      const normalized = {
        ...parsed,
        type: normalizeLocationType(parsed.type),
      };

      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(normalized)
      );

      localStorage.removeItem(LEGACY_STORAGE_KEY);

      return normalized;
    }

    return {
      type: "manual",
      name: String(parsed),
      address: String(parsed),
      latitude: null,
      longitude: null,
    };
  } catch (error) {
    console.error("READ_LOCATION_CACHE_ERROR:", error);
    return null;
  }
}

function validCoordinates(latitude, longitude) {
  return (
    latitude !== null &&
    longitude !== null &&
    latitude !== undefined &&
    longitude !== undefined &&
    Number.isFinite(Number(latitude)) &&
    Number.isFinite(Number(longitude)) &&
    Number(latitude) >= -90 &&
    Number(latitude) <= 90 &&
    Number(longitude) >= -180 &&
    Number(longitude) <= 180
  );
}

export default function LocationPicker({
  open,
  onClose,
  onLocationSelected,
}) {
  const { data: session, status, update } = useSession();

  const userRole = String(
    session?.user?.role || ""
  ).toLowerCase();

  const isAuthenticated =
    status === "authenticated" &&
    userRole === "user";

  const [previousLocation, setPreviousLocation] =
    useState(null);

  const [saving, setSaving] = useState(false);
  const [showMap, setShowMap] = useState(false);

  const mountedRef = useRef(false);
  const savingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  // =====================================================
  // FETCH SAVED LOCATION
  // =====================================================

  useEffect(() => {
    if (!open || status === "loading") return;

    let cancelled = false;

    async function loadSavedLocation() {
      try {
        if (!isAuthenticated) {
          const cached = getCachedLocation();

          if (cancelled) return;

          setPreviousLocation(cached);
          setShowMap(false);
          return;
        }

        const response = await fetch("/api/profile", {
          method: "GET",
          cache: "no-store",
          headers: {
            Accept: "application/json",
          },
        });

        if (response.status === 401) {
          const cached = getCachedLocation();

          if (cancelled) return;

          setPreviousLocation(cached);
          setShowMap(false);
          return;
        }

        if (!response.ok) {
          throw new Error("Unable to fetch profile");
        }

        const result = await response.json();

        if (cancelled) return;

        const user = result.user || result.profile || {};

        const saved = {
          type: normalizeLocationType(user.locationType),
          name: user.locationName || "",
          address: user.address || "",
          latitude:
            user.location?.latitude != null
              ? Number(user.location.latitude)
              : null,
          longitude:
            user.location?.longitude != null
              ? Number(user.location.longitude)
              : null,
          city: user.city || "",
          state: user.state || "",
          pinCode: user.pinCode || "",
        };

        const hasSavedData =
          Boolean(saved.address) ||
          validCoordinates(
            saved.latitude,
            saved.longitude
          );

        if (hasSavedData) {
          localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify(saved)
          );

          localStorage.removeItem(LEGACY_STORAGE_KEY);

          setPreviousLocation(saved);
        } else {
          setPreviousLocation(getCachedLocation());
        }

        setShowMap(false);
      } catch (error) {
        if (cancelled) return;

        console.error(
          "LOAD_PROFILE_LOCATION_ERROR:",
          error
        );

        setPreviousLocation(getCachedLocation());
      }
    }

    loadSavedLocation();

    return () => {
      cancelled = true;
    };
  }, [open, status, isAuthenticated]);

  // =====================================================
  // UPDATE NEXTAUTH SESSION
  // =====================================================

  const updateSessionLocation = async (data) => {
    if (!isAuthenticated) return;

    try {
      await update({
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        locationName: data.name || "",
        address: data.address || "",
        locationType: data.type || "search",
        city: data.city || "",
        state: data.state || "",
        pinCode: data.pinCode || "",
      });
    } catch (error) {
      console.error(
        "SESSION_LOCATION_UPDATE_ERROR:",
        error
      );
    }
  };

  // =====================================================
  // SAVE LOCATION
  // =====================================================

  const saveLocation = async (data) => {
    if (!data?.address?.trim()) {
      toast.error("Please select a valid location.");
      return false;
    }

    if (savingRef.current) return false;

    savingRef.current = true;
    setSaving(true);

    try {
      const locationType = normalizeLocationType(
        data.type
      );

      const latitude =
        data.latitude != null && data.latitude !== ""
          ? Number(data.latitude)
          : null;

      const longitude =
        data.longitude != null && data.longitude !== ""
          ? Number(data.longitude)
          : null;

      const hasCoordinates = validCoordinates(
        latitude,
        longitude
      );

      const locationData = {
        type: locationType,
        placeId: data.placeId || null,
        name: data.name || "",
        address: data.address.trim(),
        latitude: hasCoordinates ? latitude : null,
        longitude: hasCoordinates ? longitude : null,
        city: data.city || "",
        state: data.state || "",
        pinCode: String(data.pinCode || ""),
        ...(data.accuracy != null
          ? { accuracy: Number(data.accuracy) }
          : {}),
      };

      // Guest: localStorage only
      if (!isAuthenticated) {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(locationData)
        );

        localStorage.removeItem(LEGACY_STORAGE_KEY);

        setPreviousLocation(locationData);
        setShowMap(false);

        onLocationSelected?.(locationData);
        onClose?.();

        toast.success("Location saved successfully.");

        return true;
      }

      // Authenticated user: MongoDB
      const payload = {
        address: locationData.address,
        locationName: locationData.name,
        locationType: locationData.type,
        location: hasCoordinates
          ? {
              latitude: locationData.latitude,
              longitude: locationData.longitude,
            }
          : null,
        city: locationData.city,
        state: locationData.state,
        pinCode: locationData.pinCode,
      };

      const response = await fetch("/api/profile", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      });

      const result = await response
        .json()
        .catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result.message ||
            result.error ||
            `Failed to save location (${response.status})`
        );
      }

      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(locationData)
      );

      localStorage.removeItem(LEGACY_STORAGE_KEY);

      setPreviousLocation(locationData);
      setShowMap(false);

      await updateSessionLocation(locationData);

      onLocationSelected?.(locationData);
      onClose?.();

      toast.success("Location saved successfully.");

      return true;
    } catch (error) {
      console.error("SAVE_LOCATION_ERROR:", error);

      toast.error(
        error.message || "Failed to save location."
      );

      return false;
    } finally {
      savingRef.current = false;

      if (mountedRef.current) {
        setSaving(false);
      }
    }
  };

  // =====================================================
  // REVERSE GEOCODING
  // =====================================================

  async function reverseGeocode(latitude, longitude) {
    try {
      const response = await fetch(
        `/api/location/reverse?lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`,
        {
          method: "GET",
          cache: "no-store",
        }
      );

      const result = await response
        .json()
        .catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result.message || "Reverse geocoding failed"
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
    } catch (error) {
      console.error("REVERSE_GEOCODING_ERROR:", error);
      return null;
    }
  }

  if (!open) return null;

  // =====================================================
  // MAP INITIAL LOCATION
  // =====================================================

  const hasAddress = Boolean(
    previousLocation?.address?.trim()
  );

  const hasCoords = validCoordinates(
    previousLocation?.latitude,
    previousLocation?.longitude
  );

  const mapInitialLocation = hasCoords
    ? previousLocation
    : DEFAULT_LOCATION;

  // =====================================================
  // UI
  // =====================================================

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[1px] sm:items-center sm:p-4">
        <div className="flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[90vh] sm:max-w-md sm:rounded-2xl">

          {/* HEADER */}
          <div className="shrink-0 border-b border-gray-100 bg-white px-4 py-4 sm:px-6">
            <div className="flex items-start justify-between gap-3">

              <div className="flex min-w-0 items-center gap-2">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50">
                  <MapPin
                    size={19}
                    className="text-indigo-600"
                  />
                </div>

                <div className="min-w-0">
                  <h2 className="truncate text-lg font-bold text-gray-900 sm:text-xl">
                    Your location
                  </h2>

                  <p className="text-xs text-gray-500 sm:text-sm">
                    View or select your location on the map
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                aria-label="Close location picker"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50"
              >
                <X size={20} />
              </button>

            </div>
          </div>

          {/* BODY */}
          <div className="overflow-y-auto px-4 py-4 sm:px-6">
            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">

              {hasAddress || hasCoords ? (
                <>
                  <p className="text-sm font-semibold text-gray-800">
                    {previousLocation?.name || "Saved Location"}
                  </p>

                  {hasAddress ? (
                    <p className="mt-1 text-xs leading-5 text-gray-500">
                      {previousLocation.address}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-gray-400">
                      Address is not available for this location.
                    </p>
                  )}

                  {hasCoords ? (
                    <div className="mt-3 rounded-xl bg-gray-50 p-3">
                      <p className="mb-2 text-xs font-semibold text-gray-700">
                        Coordinates
                      </p>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <p className="text-[10px] text-gray-400">
                            Latitude
                          </p>

                          <p className="text-xs font-medium text-gray-800">
                            {Number(
                              previousLocation.latitude
                            ).toFixed(6)}
                          </p>
                        </div>

                        <div>
                          <p className="text-[10px] text-gray-400">
                            Longitude
                          </p>

                          <p className="text-xs font-medium text-gray-800">
                            {Number(
                              previousLocation.longitude
                            ).toFixed(6)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-gray-400">
                      Coordinates are not available yet. Use the map to pin your exact location.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-gray-500">
                  No location saved yet. Tap View Map to choose your location.
                </p>
              )}

              <button
                type="button"
                onClick={() => setShowMap(true)}
                disabled={saving}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <Loader2
                      size={17}
                      className="animate-spin"
                    />
                    Saving...
                  </>
                ) : (
                  <>
                    <MapIcon size={17} />
                    View Map
                  </>
                )}
              </button>

            </div>
          </div>

          {/* FOOTER */}
          <div className="shrink-0 border-t border-gray-100 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
            <p className="text-center text-[11px] leading-4 text-gray-400 sm:text-xs sm:leading-5">
              Your location helps us show nearby services.
            </p>
          </div>

        </div>
      </div>

      {/* FULL-SCREEN MAP MODAL */}
      <LocationMapModal
        open={showMap}
        onClose={() => setShowMap(false)}
        initialLocation={mapInitialLocation}
        reverseGeocode={reverseGeocode}
        onConfirm={async (data) => {
          await saveLocation(data);
        }}
      />
    </>
  );
}
