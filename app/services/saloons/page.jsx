"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";

import Header from "@/components/Header";
import GoUpButton from "@/components/GoUpButton";
import LoadingScreen from "@/components/LoadingScreen";

import {
  MapPin,
  Search,
  ChevronRight,
  X,
  Clock,
  Scissors,
  Loader2,
  Users,
  Zap,
  Star,
} from "lucide-react";

const saloonsMemoryCache = new Map();

function calculateStraightDistance(lat1, lng1, lat2, lng2) {
  const values = [lat1, lng1, lat2, lng2].map(Number);

  if (
    values.some((value) => !Number.isFinite(value)) ||
    Math.abs(values[0]) > 90 ||
    Math.abs(values[2]) > 90 ||
    Math.abs(values[1]) > 180 ||
    Math.abs(values[3]) > 180
  ) {
    return null;
  }

  const [latitude1, longitude1, latitude2, longitude2] = values;
  const toRadians = (value) => (value * Math.PI) / 180;
  const earthRadius = 6371;

  const dLat = toRadians(latitude2 - latitude1);
  const dLng = toRadians(longitude2 - longitude1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(latitude1)) *
      Math.cos(toRadians(latitude2)) *
      Math.sin(dLng / 2) ** 2;

  const distance =
    earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return {
    distance: Number(distance.toFixed(2)),
    duration: null,
    isRoadDistance: false,
  };
}

async function calculateDistance(lat1, lng1, lat2, lng2) {
  const fallback = calculateStraightDistance(lat1, lng1, lat2, lng2);
  if (!fallback) return null;

  try {
    const url =
      `https://router.project-osrm.org/route/v1/driving/` +
      `${Number(lng1)},${Number(lat1)};${Number(lng2)},${Number(lat2)}` +
      `?overview=false`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Routing request failed: ${response.status}`);
      }

      const data = await response.json();

      if (data.code !== "Ok" || !data.routes?.length) {
        throw new Error("No valid route found");
      }

      const route = data.routes[0];

      return {
        distance: Number((route.distance / 1000).toFixed(2)),
        duration: Math.ceil(route.duration / 60),
        isRoadDistance: true,
      };
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    console.warn("Using straight-line distance:", error.message);
    return fallback;
  }
}

function formatTime(time) {
  if (!time) return "";

  const value = String(time).trim();

  if (!value.includes("AM") && !value.includes("PM")) {
    const parts = value.split(":");
    let hour = Number(parts[0]);
    const minute = Number(parts[1] || 0);

    const suffix = hour >= 12 ? "PM" : "AM";
    hour = hour % 12 || 12;

    return `${hour}:${String(minute).padStart(2, "0")} ${suffix}`;
  }

  const [timePart, period] = value.split(/\s+/);
  let [hour, minute] = timePart.split(":").map(Number);

  if (period === "AM" && hour === 12) hour = 0;
  if (period === "PM" && hour !== 12) hour += 12;

  const suffix = hour >= 12 ? "PM" : "AM";
  const formattedHour = hour % 12 || 12;

  return `${formattedHour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

function getMinutes(time) {
  if (!time) return null;

  const value = String(time).trim().toUpperCase();
  const match = value.match(/^(\d{1,2})(?::(\d{1,2}))?\s*(AM|PM)?$/);

  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  const period = match[3];

  if (period === "AM" && hour === 12) hour = 0;
  if (period === "PM" && hour !== 12) hour += 12;

  return hour * 60 + minute;
}

function getStaffId(member) {
  return String(member?._id || member?.id || "");
}

function getIndiaDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

function getTodayKey(date = new Date()) {
  return getIndiaDateParts(date).weekday;
}

function getIndiaDateKey(date = new Date()) {
  const parts = getIndiaDateParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function getDateKey(date = new Date()) {
  return getIndiaDateKey(date);
}

function getIndiaMinutes(date = new Date()) {
  const parts = getIndiaDateParts(date);
  return Number(parts.hour) * 60 + Number(parts.minute);
}

function isStaffOnHoliday(member, date = new Date()) {
  const today = getIndiaDateKey(date);
  const holidayDates = Array.isArray(member?.holidayDates)
    ? member.holidayDates
    : [];

  return holidayDates.some(
    (holiday) =>
      typeof holiday === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(holiday) &&
      holiday === today
  );
}

function getDaySchedule(schedule, day) {
  if (!schedule || !day) return null;

  return (
    schedule[day] ||
    schedule[day.toLowerCase()] ||
    schedule[day.charAt(0).toLowerCase() + day.slice(1)] ||
    null
  );
}

function getStaffSlotsFromSchedule(todaySchedule, member) {
  if (Array.isArray(todaySchedule?.slots) && todaySchedule.slots.length > 0) {
    return todaySchedule.slots.filter((slot) => slot?.active !== false);
  }

  if (todaySchedule?.open && todaySchedule?.close) {
    return [
      {
        open: todaySchedule.open,
        close: todaySchedule.close,
        active: true,
        capacity: todaySchedule.capacity ?? member?.capacity ?? 0,
      },
    ];
  }

  if (member?.startTime && member?.endTime) {
    return [
      {
        open: member.startTime,
        close: member.endTime,
        active: true,
        capacity: member?.capacity ?? 0,
      },
    ];
  }

  return [];
}

function getMatchingSession(member, slot) {
  const sessions = Array.isArray(member?.sessions) ? member.sessions : [];
  const slotKey = normalizeSessionSlot(
    `${slot?.open || ""}-${slot?.close || ""}`
  );

  if (!slotKey) return null;

  return (
    sessions.find((session) => {
      const sessionKey =
        normalizeSessionSlot(session.sessionId) ||
        normalizeSessionSlot(
          `${session.slotOpen || ""}-${session.slotClose || ""}`
        );

      return sessionKey === slotKey;
    }) || null
  );
}

function normalizeSessionSlot(value) {
  if (!value) return null;

  const parts = String(value).split("-");
  if (parts.length !== 2) return null;

  const open = getMinutes(parts[0]);
  const close = getMinutes(parts[1]);

  if (open == null || close == null) return null;

  return `${open}-${close}`;
}

function getSlotSessionState(member, slot) {
  const session = getMatchingSession(member, slot);

  if (!session) {
    return {
      session: null,
      isSessionActive: false,
      isSessionClosed: false,
      sessionState: "not-started",
    };
  }

  const status = String(session.status || "").toLowerCase();

  const isClosed =
    session.cancel === true ||
    Boolean(session.closedAt) ||
    session.isSessionClosed === true ||
    [
      "closed",
      "completed",
      "cancelled",
      "canceled",
      "expired",
      "rejected",
    ].includes(status);

  if (isClosed) {
    return {
      session,
      isSessionActive: false,
      isSessionClosed: true,
      sessionState:
        session.sessionState || (status === "expired" ? "expired" : "closed"),
    };
  }

  const expiresAt = session.expiresAt
    ? new Date(session.expiresAt).getTime()
    : null;

  if (
    status === "active" &&
    expiresAt != null &&
    Number.isFinite(expiresAt) &&
    expiresAt <= Date.now()
  ) {
    return {
      session,
      isSessionActive: false,
      isSessionClosed: true,
      sessionState: "expired",
    };
  }

  return {
    session,
    isSessionActive: session.isSessionActive === true || status === "active",
    isSessionClosed: false,
    sessionState: status || "not-started",
  };
}

function getBookingDateKey(booking) {
  if (!booking?.date) return "";

  const value = String(booking.date);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }

  const parsed = new Date(booking.date);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }

  return getDateKey(parsed);
}

function getSlotKey(slot) {
  if (!slot) return "";
  return `${slot.open || ""}-${slot.close || ""}`;
}

function getPriorityRank(booking) {
  return booking?.priority?.toLowerCase() === "emergency" ||
    booking?.customer?.type?.toLowerCase() === "emergency" ||
    booking?.patient?.type?.toLowerCase() === "emergency"
    ? 0
    : 1;
}

function sortQueue(bookings) {
  return [...bookings].sort((a, b) => {
    const priorityDifference = getPriorityRank(a) - getPriorityRank(b);
    if (priorityDifference !== 0) return priorityDifference;

    const sequenceA = Number(a?.sequence);
    const sequenceB = Number(b?.sequence);

    const validA = Number.isFinite(sequenceA);
    const validB = Number.isFinite(sequenceB);

    if (validA && validB && sequenceA !== sequenceB) {
      return sequenceA - sequenceB;
    }

    if (validA !== validB) {
      return validA ? -1 : 1;
    }

    const createdA = new Date(a?.createdAt || 0).getTime();
    const createdB = new Date(b?.createdAt || 0).getTime();

    return createdA - createdB;
  });
}

function getSlotBookings(member, dateKey, slot) {
  if (!member?.bookings?.length) return [];

  const slotKey = getSlotKey(slot);

  return member.bookings.filter((booking) => {
    if (getBookingDateKey(booking) !== dateKey) return false;
    if (booking?.status === "cancelled" || booking?.status === "no-show") {
      return false;
    }
    if (!booking?.slot) return true;
    return getSlotKey(booking.slot) === slotKey;
  });
}

function calculateSlotQueue(member, slot, currentDate) {
  const capacity = Number(slot?.capacity ?? member?.capacity) || 0;
  const dateKey = getIndiaDateKey(currentDate);
  const bookings = getSlotBookings(member, dateKey, slot);

  const activeBookings = bookings.filter(
    (booking) =>
      ![
        "completed",
        "cancelled",
        "canceled",
        "no-show",
        "skipped",
        "rejected",
        "refunded",
        "failed",
      ].includes(String(booking.status || "").toLowerCase())
  );

  const queue = sortQueue(activeBookings);

  const completedBookings = bookings.filter(
    (booking) => String(booking.status || "").toLowerCase() === "completed"
  );

  const checkupStart = getMinutes(slot?.checkupStartTime || slot?.open);
  const closeTime = getMinutes(slot?.close);
  const currentMinutes = getIndiaMinutes(currentDate);
  const duration = Math.max(1, Number(member?.duration) || 30);
  const isToday = dateKey === getIndiaDateKey(new Date());
  const sessionState = getSlotSessionState(member, slot);

  const isFinished =
    sessionState.isSessionClosed ||
    (isToday && closeTime != null && currentMinutes >= closeTime);

  const isStarted =
    isToday &&
    checkupStart != null &&
    currentMinutes >= checkupStart &&
    !isFinished;

  return {
    total: bookings.length,
    capacity,
    peopleAhead: queue.length,
    waiting: queue.length,
    serving: null,
    completed: completedBookings.length,
    queue,
    servingIndex: -1,
    isStarted,
    isFinished,
    isSessionClosed: sessionState.isSessionClosed,
    sessionState: sessionState.sessionState,
    nextCustomer: queue[0] || null,
    estimatedWait: queue.length * duration,
  };
}

function getStaffSlotQueues(member, date = new Date()) {
  const today = getTodayKey(date);

  if (isStaffOnHoliday(member, date)) {
    return [];
  }

  const todaySchedule = getDaySchedule(member?.schedule, today);

  if (todaySchedule && todaySchedule.active === false) {
    return [];
  }

  const rawSlots = getStaffSlotsFromSchedule(todaySchedule, member);

  return rawSlots.map((slot) => {
    const sessionState = getSlotSessionState(member, slot);
    return {
      slot,
      ...sessionState,
      queueInfo: calculateSlotQueue(member, slot, date),
    };
  });
}

function getStaffStatus(member, now = new Date()) {
  const today = getTodayKey(now);

  if (isStaffOnHoliday(member, now)) {
    return {
      isOpen: false,
      status: "On Holiday",
      timeText: "Stylist on holiday today",
      schedule: getDaySchedule(member?.schedule, today),
      currentSlot: null,
      nextSlot: null,
      isHoliday: true,
    };
  }

  const todaySchedule = getDaySchedule(member?.schedule, today);

  if (todaySchedule && todaySchedule.active === false) {
    return {
      isOpen: false,
      status: "Closed Today",
      timeText: "Not available today",
      schedule: todaySchedule,
      currentSlot: null,
      nextSlot: null,
      isHoliday: false,
    };
  }

  const slots = getStaffSlotsFromSchedule(todaySchedule, member)
    .map((slot) => {
      const sessionState = getSlotSessionState(member, slot);
      return {
        ...slot,
        ...sessionState,
        openMinutes: getMinutes(slot.open),
        closeMinutes: getMinutes(slot.close),
      };
    })
    .filter(
      (slot) =>
        slot.openMinutes != null &&
        slot.closeMinutes != null &&
        slot.closeMinutes > slot.openMinutes
    )
    .sort((a, b) => a.openMinutes - b.openMinutes);

  if (slots.length === 0) {
    return {
      isOpen: false,
      status: "Closed Today",
      timeText: "No active sessions today",
      schedule: todaySchedule,
      currentSlot: null,
      nextSlot: null,
      isHoliday: false,
    };
  }

  const currentMinutes = getIndiaMinutes(now);

  const currentSlot = slots.find(
    (slot) =>
      !slot.isSessionClosed &&
      currentMinutes >= slot.openMinutes &&
      currentMinutes < slot.closeMinutes
  );

  if (currentSlot) {
    return {
      isOpen: true,
      status: "Open Now",
      timeText: `Today: ${formatTime(currentSlot.open)} - ${formatTime(
        currentSlot.close
      )}`,
      schedule: todaySchedule,
      currentSlot,
      nextSlot: null,
      isHoliday: false,
    };
  }

  const nextSlot =
    slots.find(
      (slot) => !slot.isSessionClosed && slot.openMinutes > currentMinutes
    ) || null;

  if (nextSlot) {
    return {
      isOpen: false,
      status: "Closed Now",
      timeText: `Opens today at ${formatTime(nextSlot.open)}`,
      schedule: todaySchedule,
      currentSlot: null,
      nextSlot,
      isHoliday: false,
    };
  }

  const currentScheduledSlot = slots.find(
    (slot) =>
      currentMinutes >= slot.openMinutes && currentMinutes < slot.closeMinutes
  );

  return {
    isOpen: false,
    status: "Closed Today",
    timeText: currentScheduledSlot?.isSessionClosed
      ? "Current session has been closed"
      : "All sessions have ended for today",
    schedule: todaySchedule,
    currentSlot: null,
    nextSlot: null,
    isHoliday: false,
  };
}

function getSaloonStatus(saloon, staffList, now = new Date()) {
  const availableStaff = (staffList || []).filter(
    (member) => member?.isActive !== false
  );

  if (availableStaff.length === 0) {
    const todaySchedule = getDaySchedule(saloon?.schedule, getTodayKey(now));
    if (todaySchedule?.active && todaySchedule.open && todaySchedule.close) {
      const openMinutes = getMinutes(todaySchedule.open);
      const closeMinutes = getMinutes(todaySchedule.close);
      const currentMinutes = getIndiaMinutes(now);
      const isOpen =
        openMinutes != null &&
        closeMinutes != null &&
        currentMinutes >= openMinutes &&
        currentMinutes < closeMinutes;

      return {
        isOpen,
        status: isOpen ? "Open Now" : "Closed Now",
        timeText: `Today: ${formatTime(todaySchedule.open)} - ${formatTime(
          todaySchedule.close
        )}`,
        openStaff: [],
        staffStatuses: [],
      };
    }

    return {
      isOpen: false,
      status: "Closed Today",
      timeText: "No stylists available",
      openStaff: [],
      staffStatuses: [],
    };
  }

  const staffStatuses = availableStaff.map((member) => ({
    member,
    status: getStaffStatus(member, now),
  }));

  const openStaff = staffStatuses
    .filter((item) => item.status.isOpen)
    .map((item) => item.member);

  if (openStaff.length > 0) {
    return {
      isOpen: true,
      status: "Open Now",
      timeText: `${openStaff.length} ${
        openStaff.length === 1 ? "stylist" : "stylists"
      } available now`,
      openStaff,
      staffStatuses,
    };
  }

  const hasNonHolidayStaff = staffStatuses.some(
    (item) => !item.status.isHoliday
  );

  const nextSlot = staffStatuses
    .map((item) => item.status.nextSlot)
    .filter(Boolean)
    .sort((a, b) => getMinutes(a.open) - getMinutes(b.open))[0];

  if (nextSlot) {
    return {
      isOpen: false,
      status: "Closed Now",
      timeText: `Opens today at ${formatTime(nextSlot.open)}`,
      openStaff: [],
      staffStatuses,
    };
  }

  const allOnHoliday = staffStatuses.every((item) => item.status.isHoliday);

  return {
    isOpen: false,
    status: "Closed Today",
    timeText: allOnHoliday
      ? "All stylists are on holiday today"
      : hasNonHolidayStaff
      ? "All stylists have closed for today"
      : "No stylist available today",
    openStaff: [],
    staffStatuses,
  };
}

function normalizeSearchText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function matchesSaloonSearch(saloon, search) {
  const query = normalizeSearchText(search);
  if (!query) return true;

  const saloonName = normalizeSearchText(saloon?.name);
  const category = normalizeSearchText(saloon?.category);
  const location = normalizeSearchText(
    `${saloon?.address || ""} ${saloon?.city || ""} ${saloon?.location || ""}`
  );

  const staffList = Array.isArray(saloon?.staff) ? saloon.staff : [];

  const staffMatches = staffList.some((member) => {
    const memberName = normalizeSearchText(member?.name);
    const servicesText = Array.isArray(member?.services)
      ? normalizeSearchText(member.services.join(" "))
      : "";
    const specialization = normalizeSearchText(member?.specialization);

    return (
      memberName.includes(query) ||
      servicesText.includes(query) ||
      specialization.includes(query)
    );
  });

  return (
    saloonName.includes(query) ||
    category.includes(query) ||
    location.includes(query) ||
    staffMatches
  );
}

export default function SalonsPage() {
  const router = useRouter();
  const { data: session, status: sessionStatus } = useSession();

  const [location, setLocation] = useState("Select Location");
  const [search, setSearch] = useState("");
  const [currentTime, setCurrentTime] = useState(new Date());

  const [saloonsData, setSaloonsData] = useState([]);
  const [filteredSaloons, setFilteredSaloons] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [distanceLoading, setDistanceLoading] = useState(false);

  const CACHE_TTL = 20_000;
  const REFRESH_INTERVAL = 20_000;

  const sessionId = session?.user?.id;

  const saloonsCacheKey = sessionId
    ? `zeriy-saloons-cache-${sessionId}`
    : null;

  useEffect(() => {
    if (sessionStatus === "unauthenticated") {
      router.replace("/login");
    }
  }, [sessionStatus, router]);

  useEffect(() => {
    function loadLocation() {
      try {
        const saved = localStorage.getItem("Zeriy-location");

        if (!saved) {
          setLocation("Select Location");
          return;
        }

        const parsed = JSON.parse(saved);

        setLocation(
          parsed.name || parsed.address || parsed.location || "Select Location"
        );
      } catch {
        setLocation("Select Location");
      }
    }

    loadLocation();

    window.addEventListener("storage", loadLocation);
    window.addEventListener("locationUpdated", loadLocation);

    return () => {
      window.removeEventListener("storage", loadLocation);
      window.removeEventListener("locationUpdated", loadLocation);
    };
  }, []);

  function readCache() {
    if (!saloonsCacheKey) return null;

    const memoryCache = saloonsMemoryCache.get(saloonsCacheKey);

    if (memoryCache && Array.isArray(memoryCache.data)) {
      return memoryCache;
    }

    try {
      const saved = sessionStorage.getItem(saloonsCacheKey);
      if (!saved) return null;

      const parsed = JSON.parse(saved);

      if (!Array.isArray(parsed.data) || !Number.isFinite(parsed.cachedAt)) {
        return null;
      }

      saloonsMemoryCache.set(saloonsCacheKey, parsed);
      return parsed;
    } catch (error) {
      console.warn("Cache read error:", error);
      return null;
    }
  }

  function saveCache(data) {
    if (!saloonsCacheKey) return;

    const cache = {
      data,
      cachedAt: Date.now(),
    };

    saloonsMemoryCache.set(saloonsCacheKey, cache);

    try {
      sessionStorage.setItem(saloonsCacheKey, JSON.stringify(cache));
    } catch (error) {
      console.warn("Cache save error:", error);
    }
  }

  useEffect(() => {
    if (sessionStatus === "loading" || sessionStatus === "unauthenticated") {
      return;
    }

    if (!sessionId) {
      setSaloonsData([]);
      setFilteredSaloons([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    let inFlight = false;

    const cached = readCache();

    if (cached) {
      setSaloonsData(cached.data);
      setLoading(false);
      setError(null);
    } else {
      setLoading(true);
    }

    async function fetchSaloons() {
      if (cancelled || inFlight) return;

      inFlight = true;

      try {
        const response = await fetch("/api/saloons", {
          method: "GET",
          cache: "no-store",
        });

        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
          console.error("Saloons API failed:", {
            status: response.status,
            response: result,
          });

          throw new Error(
            result.error ||
              result.message ||
              `Saloons API failed with status ${response.status}`
          );
        }

        const list = Array.isArray(result.saloons)
          ? result.saloons
          : Array.isArray(result.salons)
          ? result.salons
          : null;

        if (!result.success || !list) {
          throw new Error("Invalid saloons response");
        }

        if (cancelled) return;

        saveCache(list);
        setSaloonsData(list);
        setError(null);
      } catch (error) {
        console.error("Saloon fetch error:", error);

        if (!cancelled) {
          if (!cached) {
            const latestCache = readCache();

            if (latestCache) {
              setSaloonsData(latestCache.data);
              setError(null);
            } else {
              setError("Unable to load saloons. Please try again.");
            }
          }
        }
      } finally {
        inFlight = false;

        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    const isFresh = cached && Date.now() - cached.cachedAt < CACHE_TTL;

    if (!isFresh) {
      fetchSaloons();
    }

    const interval = setInterval(fetchSaloons, REFRESH_INTERVAL);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [sessionId, sessionStatus, saloonsCacheKey]);

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(new Date());
    }, 30_000);

    return () => clearInterval(interval);
  }, []);

  const userCoordinates = useMemo(() => {
    const latitude = Number(session?.user?.latitude);
    const longitude = Number(session?.user?.longitude);

    if (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180
    ) {
      return {
        lat: latitude,
        lng: longitude,
      };
    }

    return null;
  }, [session?.user?.latitude, session?.user?.longitude]);

  useEffect(() => {
    let cancelled = false;

    async function loadFilteredSaloons() {
      const matchingSaloons = saloonsData.filter((saloon) =>
        matchesSaloonSearch(saloon, search)
      );

      if (matchingSaloons.length === 0) {
        setFilteredSaloons([]);
        setDistanceLoading(false);
        return;
      }

      setDistanceLoading(Boolean(userCoordinates));

      try {
        const saloonsWithDetails = await Promise.all(
          matchingSaloons.map(async (saloon) => {
            let roadDistance = null;

            if (userCoordinates && saloon.lat != null && saloon.lng != null) {
              roadDistance = await calculateDistance(
                userCoordinates.lat,
                userCoordinates.lng,
                saloon.lat,
                saloon.lng
              );
            }

            const staffList = Array.isArray(saloon.staff)
              ? saloon.staff.filter(
                  (member) => member && member.isActive !== false
                )
              : [];

            const staffWithStatus = staffList.map((member) => {
              const staffStatus = getStaffStatus(member, currentTime);
              const activeSlot = staffStatus.currentSlot;
              const slotQueues = getStaffSlotQueues(member, currentTime);

              const activeQueueInfo = activeSlot
                ? calculateSlotQueue(member, activeSlot, currentTime)
                : {
                    total: 0,
                    capacity: 0,
                    peopleAhead: 0,
                    waiting: 0,
                    serving: null,
                    completed: 0,
                    queue: [],
                    servingIndex: -1,
                    isStarted: false,
                    isFinished: false,
                    isSessionClosed: false,
                    sessionState: "not-started",
                    nextCustomer: null,
                    estimatedWait: 0,
                  };

              return {
                ...member,
                id: getStaffId(member),
                peopleAhead: activeQueueInfo.peopleAhead,
                activeSlot,
                activeQueueInfo,
                slotQueues,
                status: staffStatus,
              };
            });

            const saloonStatus = getSaloonStatus(
              saloon,
              staffList,
              currentTime
            );

            return {
              ...saloon,
              distance: roadDistance?.distance ?? null,
              duration: roadDistance?.duration ?? null,
              isRoadDistance: roadDistance?.isRoadDistance ?? false,
              saloonStatus,
              staff: staffWithStatus,
              staffWithStatus,
            };
          })
        );

        if (cancelled) return;

        saloonsWithDetails.sort((a, b) => {
          if (a.distance == null && b.distance == null) return 0;
          if (a.distance == null) return 1;
          if (b.distance == null) return -1;
          return a.distance - b.distance;
        });

        setFilteredSaloons(saloonsWithDetails);
      } catch (error) {
        console.error("Saloon processing error:", error);
      } finally {
        if (!cancelled) {
          setDistanceLoading(false);
        }
      }
    }

    loadFilteredSaloons();

    return () => {
      cancelled = true;
    };
  }, [saloonsData, search, userCoordinates, currentTime]);

  const shortLocation = location.split(",")[0].trim() || "Select Location";

  if (sessionStatus === "loading" || sessionStatus === "unauthenticated") {
    return <LoadingScreen />;
  }

  return (
    <main className="min-h-screen bg-slate-50 pt-26 sm:pt-30">
      <Header showBack={true} />

      <section className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 sm:py-8 lg:px-8">
        <div className="mb-5 sm:mb-6">
          <div className="flex flex-col gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                  Saloon
                </span>

                <span className="text-xs text-slate-400">
                  {filteredSaloons.length}{" "}
                  {filteredSaloons.length === 1 ? "saloon" : "saloons"} nearby
                </span>
              </div>

              <h2 className="mt-3 text-xl font-bold leading-tight text-slate-900 sm:text-2xl">
                Saloons & Grooming Specialists Near You
              </h2>

              <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">
                Find nearby saloons, compare stylists, check live queues, and
                book your grooming slot.
              </p>
            </div>

            <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1">
                <Search
                  size={18}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />

                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search saloons, stylists or services..."
                  className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-10 text-sm text-slate-800 shadow-sm outline-none transition focus:border-amber-400 focus:ring-4 focus:ring-amber-50"
                />

                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center justify-center rounded-full p-1 text-slate-400 hover:bg-slate-100"
                    aria-label="Clear search"
                  >
                    <X size={17} />
                  </button>
                )}
              </div>

              <Link
                href="/profile"
                className="flex h-12 w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 shadow-sm transition-all duration-150 hover:border-amber-300 active:scale-95 active:border-amber-400 active:bg-amber-50 sm:w-auto sm:min-w-[230px]"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50">
                  <MapPin size={17} className="text-amber-600" />
                </div>

                <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">
                  {shortLocation}
                </p>

                <ChevronRight size={17} className="shrink-0 text-slate-400" />
              </Link>
            </div>
          </div>
        </div>

        {distanceLoading && filteredSaloons.length > 0 && (
          <div className="mb-4 flex items-center gap-2 text-xs text-slate-500">
            <Loader2 size={14} className="animate-spin text-amber-600" />
            Updating saloon distances...
          </div>
        )}

        {error && saloonsData.length === 0 && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-12 text-center">
            <h3 className="text-base font-semibold text-red-900">
              Failed to load saloons
            </h3>

            <p className="mt-1 text-sm text-red-600">{error}</p>

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700"
            >
              Retry
            </button>
          </div>
        )}

        {loading && saloonsData.length === 0 && !error && (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-5 py-16 shadow-sm">
            <Loader2 size={32} className="animate-spin text-amber-600" />

            <h3 className="mt-4 text-base font-semibold text-slate-900">
              Loading saloons...
            </h3>

            <p className="mt-1 text-sm text-slate-500">
              Please wait while we retrieve saloon information.
            </p>
          </div>
        )}

        {!loading && !error && saloonsData.length === 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white px-5 py-12 text-center">
            <Search size={25} className="mx-auto text-slate-400" />

            <h3 className="mt-4 text-base font-semibold text-slate-900">
              No saloons available
            </h3>

            <p className="mt-1 text-sm text-slate-500">
              No saloons have been registered yet.
            </p>
          </div>
        )}

        {!loading && saloonsData.length > 0 && filteredSaloons.length === 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white px-5 py-12 text-center">
            <Search size={25} className="mx-auto text-slate-400" />

            <h3 className="mt-4 text-base font-semibold text-slate-900">
              No saloons found
            </h3>

            <p className="mt-1 text-sm text-slate-500">
              Try another saloon name, stylist or service.
            </p>

            <button
              type="button"
              onClick={() => setSearch("")}
              className="mt-4 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700"
            >
              Clear Search
            </button>
          </div>
        )}

        {filteredSaloons.length > 0 && (
          <div className="space-y-5">
            {filteredSaloons.map((saloon) => (
              <div
                key={saloon._id || saloon.id}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-amber-300 hover:shadow-md"
              >
                <div className="p-4 sm:p-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-bold tracking-tight text-slate-900">
                          {saloon.name}
                        </h3>

                        {saloon.category && (
                          <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            {saloon.category}
                          </span>
                        )}

                        {saloon.rating && (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700">
                            <Star size={12} fill="currentColor" />
                            {saloon.rating}
                          </span>
                        )}

                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                            saloon.saloonStatus?.isOpen
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-red-50 text-red-600"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              saloon.saloonStatus?.isOpen
                                ? "bg-emerald-500"
                                : "bg-red-500"
                            }`}
                          />
                          {saloon.saloonStatus?.status}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                        <div className="flex min-w-0 items-center gap-1.5 text-xs text-slate-500">
                          <MapPin size={14} className="shrink-0 text-red-500" />
                          <span>{saloon.address}</span>
                        </div>

                        {saloon.distance != null && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">
                            <MapPin size={10} />
                            {saloon.distance < 1
                              ? `${Math.round(saloon.distance * 1000)} m away`
                              : `${saloon.distance.toFixed(1)} km away`}
                            {!saloon.isRoadDistance && (
                              <span className="text-slate-400">(approx.)</span>
                            )}
                          </span>
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2">
                        <div className="inline-flex items-center gap-2 rounded-xl border border-amber-100 bg-amber-50/70 px-3 py-2">
                          <Scissors size={15} className="text-amber-600" />
                          <p className="text-xs font-bold text-amber-800">
                            {saloon.staff?.length || 0} Stylists
                          </p>
                        </div>

                        <div
                          className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 ${
                            saloon.saloonStatus?.isOpen
                              ? "border-emerald-100 bg-emerald-50/70"
                              : "border-red-100 bg-red-50/70"
                          }`}
                        >
                          <Clock size={15} />
                          <p className="text-xs font-semibold">
                            {saloon.saloonStatus?.timeText}
                          </p>
                        </div>
                      </div>
                    </div>

                    <Link
                      href={`/services/saloons/${saloon._id || saloon.id}`}
                      className="inline-flex h-10 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 text-xs font-bold text-white transition hover:bg-slate-800 active:scale-95 sm:w-auto"
                    >
                      View Services
                      <ChevronRight size={15} />
                    </Link>
                  </div>
                </div>

                <div className="border-t border-slate-100 bg-slate-50/70 p-4 sm:p-5">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-slate-800">
                        Available Stylists
                      </h4>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        Check live queues and service slots
                      </p>
                    </div>

                    <span className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-500">
                      {saloon.staffWithStatus?.length || 0} Listed
                    </span>
                  </div>

                  {saloon.staffWithStatus?.length > 0 ? (
                    <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                      {saloon.staffWithStatus.map((member) => (
                        <div
                          key={getStaffId(member)}
                          className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <div
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                                  member.status?.isOpen
                                    ? "bg-emerald-50 text-emerald-600"
                                    : "bg-slate-100 text-slate-500"
                                }`}
                              >
                                <Scissors size={17} />
                              </div>

                              <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-slate-900">
                                  {member.name}
                                </p>
                                <p className="truncate text-[11px] text-slate-500">
                                  {Array.isArray(member.services) &&
                                  member.services.length > 0
                                    ? member.services
                                        .slice(0, 3)
                                        .map((s) => s.replace(/-/g, " "))
                                        .join(", ")
                                    : member.specialization || "Hair Stylist"}
                                </p>
                              </div>
                            </div>

                            <span
                              className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-bold ${
                                member.status?.isOpen
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-slate-100 text-slate-500"
                              }`}
                            >
                              {member.status?.status}
                            </span>
                          </div>

                          {member.slotQueues?.length > 0 ? (
                            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {member.slotQueues.map(
                                ({
                                  slot,
                                  queueInfo,
                                  isSessionClosed,
                                  sessionState,
                                }) => {
                                  const isCurrentSlot =
                                    member.activeSlot?.open === slot.open &&
                                    member.activeSlot?.close === slot.close;

                                  const slotUnavailable =
                                    isSessionClosed || queueInfo.isFinished;

                                  return (
                                    <div
                                      key={getSlotKey(slot)}
                                      className={`min-w-0 rounded-xl border p-3 ${
                                        slotUnavailable
                                          ? "border-red-200 bg-red-50/50"
                                          : isCurrentSlot
                                          ? "border-emerald-200 bg-emerald-50/60"
                                          : "border-slate-100 bg-slate-50/70"
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5">
                                          <Clock
                                            size={13}
                                            className="text-slate-400"
                                          />
                                          <span className="text-[11px] font-bold text-slate-700">
                                            {formatTime(slot.open)} -{" "}
                                            {formatTime(slot.close)}
                                          </span>
                                        </div>

                                        {slotUnavailable ? (
                                          <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[8px] font-bold text-red-700">
                                            {sessionState === "expired"
                                              ? "EXPIRED"
                                              : "CLOSED"}
                                          </span>
                                        ) : isCurrentSlot ? (
                                          <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[8px] font-bold text-emerald-700">
                                            NOW
                                          </span>
                                        ) : null}
                                      </div>

                                      <div className="mt-3 flex items-center justify-between gap-2">
                                        <div className="flex min-w-0 items-center gap-2">
                                          <Users
                                            size={15}
                                            className="shrink-0 text-amber-500"
                                          />
                                          <div>
                                            <p className="text-[11px] font-bold text-slate-700">
                                              {queueInfo.peopleAhead === 0
                                                ? "No one ahead"
                                                : `${queueInfo.peopleAhead} people ahead`}
                                            </p>
                                            <p className="text-[9px] text-slate-400">
                                              {queueInfo.capacity > 0
                                                ? `${queueInfo.total}/${queueInfo.capacity} booked`
                                                : `${queueInfo.total} booked`}
                                            </p>
                                          </div>
                                        </div>

                                        {isCurrentSlot &&
                                          !slotUnavailable &&
                                          member.status?.isOpen &&
                                          !member.status?.isHoliday &&
                                          member.isEmergency !== true &&
                                          member.isSessionActive && (
                                            <Link
                                              href={`/services/saloons/${
                                                saloon._id || saloon.id
                                              }/emergency?staff=${encodeURIComponent(
                                                getStaffId(member)
                                              )}`}
                                              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-red-600 px-2.5 py-2 text-[9px] font-bold text-white hover:bg-red-700"
                                            >
                                              <Zap size={11} />
                                              Emergency
                                            </Link>
                                          )}
                                      </div>
                                    </div>
                                  );
                                }
                              )}
                            </div>
                          ) : (
                            <div className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center">
                              <Clock
                                size={17}
                                className="mx-auto text-slate-400"
                              />
                              <p className="mt-1 text-[11px] font-medium text-slate-500">
                                {member.status?.timeText ||
                                  "No active appointment slots"}
                              </p>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-7 text-center">
                      <Scissors size={22} className="mx-auto text-slate-300" />
                      <p className="mt-2 text-xs font-semibold text-slate-600">
                        No stylists listed
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <GoUpButton />
    </main>
  );
}