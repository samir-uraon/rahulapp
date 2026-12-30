// saloons/[id]/route.js

import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import clientPromise from "@/lib/mongodb";

export const runtime = "nodejs";
export const revalidate = 0;

const TIME_ZONE = "Asia/Kolkata";

// ---------------------------------------------
// ID HELPERS
// ---------------------------------------------

function getStaffId(value) {
  if (value == null) return "";

  if (
    typeof value === "string" ||
    typeof value === "number"
  ) {
    return String(value);
  }

  // Handle MongoDB ObjectId directly.
  if (typeof value.toHexString === "function") {
    return value.toHexString();
  }

  if (typeof value === "object") {
    const id = value.id || value._id;

    if (id == null) return "";

    if (typeof id.toHexString === "function") {
      return id.toHexString();
    }

    return String(id);
  }

  return "";
}

function getBusinessId(saloon) {
  return getStaffId(saloon.id || saloon._id);
}

function toObjectId(value) {
  const id = String(value || "");

  return /^[a-f\d]{24}$/i.test(id) && ObjectId.isValid(id)
    ? new ObjectId(id)
    : null;
}

// ---------------------------------------------
// DATE HELPERS
// ---------------------------------------------

function getIndiaDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function isValidCalendarDate(date) {
  const [year, month, day] = date.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function getActiveHolidayDates(
  holidayDates,
  today = getIndiaDateKey()
) {
  if (!Array.isArray(holidayDates)) return [];

  return [
    ...new Set(
      holidayDates.filter(
        (date) =>
          typeof date === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          date >= today &&
          isValidCalendarDate(date)
      )
    ),
  ].sort();
}

function getBookingDate(booking) {
  if (typeof booking.date === "string") {
    return booking.date;
  }

  if (booking.date instanceof Date) {
    return getIndiaDateKey(booking.date);
  }

  return "";
}

function serializeDate(value) {
  if (!value) return null;

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? null
    : date.toISOString();
}

// ---------------------------------------------
// BOOKING HELPERS
// ---------------------------------------------

function getCustomer(booking) {
  return {
    name:
      booking.customer?.name ||
      booking.customerName ||
      booking.name ||
      "",
    type:
      booking.customer?.type ||
      booking.priority ||
      "normal",
  };
}

function isWaitingEmergencyBooking(booking) {
  const status = String(booking.status || "")
    .trim()
    .toLowerCase();

  const priority = String(
    booking.priority ||
    booking.customer?.type ||
    ""
  )
    .trim()
    .toLowerCase();

  return (
    ["waiting", "confirmed"].includes(status) &&
    priority === "emergency"
  );
}

function getSlot(booking) {
  const slot = booking.slot || {};

  return {
    ...slot,
    open: slot.open || booking.slotOpen || "",
    close: slot.close || booking.slotClose || "",
  };
}

function serializeBooking(booking) {
  return {
    ...booking,
    _id: String(booking._id),
    staffId: getStaffId(booking.staffId),
    saloonId: getStaffId(booking.saloonId),
    bookingReference: booking.bookingReference || "",
    token: booking.token || "",
    sequence: booking.sequence ?? null,
    date: getBookingDate(booking),
    status: booking.status || "waiting",
    priority: booking.priority || "normal",
    createdAt: serializeDate(booking.createdAt),
    customer: getCustomer(booking),
    slot: getSlot(booking),
  };
}

// ---------------------------------------------
// SESSION HELPERS
// ---------------------------------------------

function getSessionSlotId(session) {
  if (session.sessionId) {
    return String(session.sessionId).trim();
  }

  const open = session.slotOpen || "";
  const close = session.slotClose || "";

  if (open && close) {
    return `${open}-${close}`;
  }

  return "";
}

function getSessionGroupKey(session) {
  const staffId = getStaffId(session.staffId);
  const sessionId = getSessionSlotId(session);
  const date = session.date || "";

  if (!staffId || !sessionId || !date) return "";

  return `${staffId}::${sessionId}::${date}`;
}

function serializeSession(session) {
  return {
    ...session,
    _id: String(session._id),
    staffId: getStaffId(session.staffId),
    sessionId: getSessionSlotId(session),
    sessionLabel:
      session.sessionLabel ||
      getSessionSlotId(session),
    date: session.date || "",
    slotOpen: session.slotOpen || "",
    slotClose: session.slotClose || "",
    status: session.status || "",
    cancel: session.cancel === true,
    startedAt: serializeDate(session.startedAt),
    expiresAt: serializeDate(session.expiresAt),
    closedAt: serializeDate(session.closedAt),
    updatedAt: serializeDate(session.updatedAt),
  };
}

function getSessionState(session) {
  if (!session) {
    return {
      isSessionActive: false,
      isSessionClosed: false,
      sessionState: "not-started",
    };
  }

  const status = String(session.status || "").toLowerCase();

  const closedStatuses = [
    "closed",
    "completed",
    "cancelled",
    "canceled",
    "expired",
    "rejected",
  ];

  if (
    session.cancel === true ||
    Boolean(session.closedAt) ||
    closedStatuses.includes(status)
  ) {
    return {
      isSessionActive: false,
      isSessionClosed: true,
      sessionState:
        status === "expired" ? "expired" : "closed",
    };
  }

  if (status === "active") {
    const expiresAt = session.expiresAt
      ? new Date(session.expiresAt).getTime()
      : null;

    if (
      expiresAt !== null &&
      Number.isFinite(expiresAt) &&
      expiresAt <= Date.now()
    ) {
      return {
        isSessionActive: false,
        isSessionClosed: true,
        sessionState: "expired",
      };
    }

    return {
      isSessionActive: true,
      isSessionClosed: false,
      sessionState: "active",
    };
  }

  return {
    isSessionActive: false,
    isSessionClosed: false,
    sessionState: status || "not-started",
  };
}

function getSessionSortTime(session) {
  const updatedAt = session.updatedAt
    ? new Date(session.updatedAt).getTime()
    : 0;

  const startedAt = session.startedAt
    ? new Date(session.startedAt).getTime()
    : 0;

  return Math.max(
    Number.isFinite(updatedAt) ? updatedAt : 0,
    Number.isFinite(startedAt) ? startedAt : 0
  );
}

// ---------------------------------------------
// RESPONSE HELPER
// ---------------------------------------------

function json(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}

// ---------------------------------------------
// GET SALOON DETAILS
// ---------------------------------------------

export async function GET(request, { params }) {
  try {
    const { id } = await params;

    if (!id || typeof id !== "string") {
      return json(
        {
          success: false,
          message: "Saloon ID is required",
        },
        400
      );
    }

    const { searchParams } = new URL(request.url);
    const staffQueryParam = searchParams.get("staff")?.trim() || "";

    const client = await clientPromise;
    const db = client.db(process.env.MONGODB);

    const saloonsCollection = db.collection("saloons");
    const teamCollection = db.collection("team");
    const bookingsCollection = db.collection("bookings");
    const sessionsCollection = db.collection("teamSessions");

    // 1. Find saloon.
    const saloonQuery = [
      { id },
      { _id: id },
						  { isVerify: true ,
          isActive: true 
        },
    ];

    const saloonObjectId = toObjectId(id);

    if (saloonObjectId) {
      saloonQuery.push({ _id: saloonObjectId });
    }

    const saloon = await saloonsCollection.findOne(
      {
        $or: saloonQuery,
      },
      {
        projection: {
          password: 0,
          ownerId: 0,
        },
      }
    );

    if (!saloon) {
      return json(
        {
          success: false,
          message: "Saloon not found",
        },
        404
      );
    }

    if (
      saloon.category &&
      String(saloon.category).toLowerCase() !== "saloon"
    ) {
      return json(
        {
          success: false,
          message: "This business is not a saloon",
        },
        404
      );
    }

    const saloonId = getBusinessId(saloon);
    const today = getIndiaDateKey();

    // 2. Extract staff IDs from saloon.
    let staffIds = [
      ...new Set(
        (Array.isArray(saloon.staff) ? saloon.staff : [])
          .map(getStaffId)
          .filter((staffId) => toObjectId(staffId))
      ),
    ];

    // Optionally return one selected staff member.
    if (staffQueryParam) {
      staffIds = staffIds.filter(
        (staffId) => staffId === staffQueryParam
      );
    }

    const staffObjectIds = staffIds
      .map(toObjectId)
      .filter(Boolean);

    // 3. Fetch staff profiles.
    const staffMembers = staffObjectIds.length
      ? await teamCollection
          .find({
            _id: { $in: staffObjectIds },
            role: {
              $in: ["stylist", "Stylist", "STYLIST", "staff", "Staff", "STAFF", "barber", "Barber", "BARBER"],
            },
            category: "saloon",
            isActive: { $ne: false },
          })
          .toArray()
      : [];

    const staffById = new Map(
      staffMembers.map((member) => [
        getStaffId(member._id),
        member,
      ])
    );

    // 4. Fetch ALL sessions for today's date.
    // Do not filter by active/closed status.
    const sessions = staffIds.length
      ? await sessionsCollection
          .find({
            staffId: {
              $in: [
                ...staffIds,
                ...staffObjectIds,
              ],
            },
            date: today,
          })
          .sort({
            updatedAt: -1,
            startedAt: -1,
            _id: -1,
          })
          .toArray()
      : [];

    // 5. Keep the latest session PER STAFF MEMBER AND PER SLOT.
    // A staff member may have multiple sessions on the same day.
    const sessionsByStaffAndSlot = new Map();

    for (const session of sessions) {
      const groupKey = getSessionGroupKey(session);

      if (!groupKey) continue;

      const existing = sessionsByStaffAndSlot.get(groupKey);

      if (
        !existing ||
        getSessionSortTime(session) > getSessionSortTime(existing)
      ) {
        sessionsByStaffAndSlot.set(groupKey, session);
      }
    }

    // Build session arrays for each staff member.
    const sessionsByStaff = new Map();

    for (const session of sessionsByStaffAndSlot.values()) {
      const staffId = getStaffId(session.staffId);

      if (!sessionsByStaff.has(staffId)) {
        sessionsByStaff.set(staffId, []);
      }

      const serializedSession = serializeSession(session);

      sessionsByStaff.get(staffId).push({
        ...serializedSession,
        ...getSessionState(session),
      });
    }

    // Sort each staff member's sessions by slot opening time when possible.
    for (const staffSessions of sessionsByStaff.values()) {
      staffSessions.sort((a, b) => {
        const aTime = a.slotOpen || "";
        const bTime = b.slotOpen || "";

        return aTime.localeCompare(bTime);
      });
    }

    // Latest session overall for compatibility with older frontend code.
    const latestSessionByStaff = new Map();

    for (const staffSessions of sessionsByStaff.values()) {
      for (const session of staffSessions) {
        const existing = latestSessionByStaff.get(session.staffId);

        if (
          !existing ||
          getSessionSortTime(session) > getSessionSortTime(existing)
        ) {
          latestSessionByStaff.set(session.staffId, session);
        }
      }
    }

    // 6. Fetch bookings for this saloon and selected staff.
    const saloonObjectIdForBookings = toObjectId(saloonId);

    const bookingSaloonIds = [
      saloonId,
      ...(saloonObjectIdForBookings
        ? [saloonObjectIdForBookings]
        : []),
    ];

    const bookingStaffIds = [
      ...staffIds,
      ...staffObjectIds,
    ];

    const bookings = staffIds.length
      ? await bookingsCollection
          .find({
            saloonId: { $in: bookingSaloonIds },
            staffId: { $in: bookingStaffIds },
          })
          .sort({ createdAt: -1 })
          .toArray()
      : [];

    // 7. Group bookings by saloon and staff member.
    const bookingsByStaff = new Map();

    for (const booking of bookings) {
      const bookingSaloonId = getStaffId(booking.saloonId);
      const bookingStaffId = getStaffId(booking.staffId);

      if (
        bookingSaloonId !== saloonId ||
        !bookingStaffId
      ) {
        continue;
      }

      const key = `${bookingSaloonId}::${bookingStaffId}`;

      if (!bookingsByStaff.has(key)) {
        bookingsByStaff.set(key, []);
      }

      bookingsByStaff.get(key).push(
        serializeBooking(booking)
      );
    }

    // 8. Populate staff with bookings, holidays and per-slot sessions.
    const staffRefs = Array.isArray(saloon.staff)
      ? saloon.staff
      : [];

    const populatedStaff = staffRefs
      .map(getStaffId)
      .filter(
        (staffId) =>
          !staffQueryParam ||
          staffId === staffQueryParam
      )
      .map((staffId) => {
        const member = staffById.get(staffId);

        if (!member) return null;

        const mongoStaffId = getStaffId(member._id);
        const key = `${saloonId}::${mongoStaffId}`;

        const holidayDates = getActiveHolidayDates(
          member.holidayDates,
          today
        );

        const staffSessions =
          sessionsByStaff.get(mongoStaffId) || [];

        const latestSession =
          latestSessionByStaff.get(mongoStaffId) || null;

        const activeSessions = staffSessions.filter(
          (session) => session.isSessionActive
        );

        const closedSessions = staffSessions.filter(
          (session) => session.isSessionClosed
        );

        const allSessionsClosed =
          staffSessions.length > 0 &&
          closedSessions.length === staffSessions.length;

        const staffBookings =
          bookingsByStaff.get(key) || [];

        const hasEmergencyBooking = staffBookings.some(
          isWaitingEmergencyBooking
        );

        return {
          ...member,
          _id: mongoStaffId,
          id: mongoStaffId,

          name: member.fullName || member.name || "",

          specialization:
            member.specialization ||
            member.speciality ||
            member.service ||
            "",

          duration:
            member.duration ??
            member.serviceDuration ??
            20,

          capacity: member.capacity ?? 12,
          schedule: member.schedule || {},

          // Holiday information.
          holidayDates,
          isOnHolidayToday: holidayDates.includes(today),

          // All today's sessions, one per slot.
          sessions: staffSessions,

          // Compatibility fields for existing frontend code.
          activeSession: activeSessions[0] || null,
          latestSession,

          isSessionActive: activeSessions.length > 0,

          // True only when every recorded session/slot is closed.
          isSessionClosed: allSessionsClosed,

          hasClosedSession: closedSessions.length > 0,

          sessionState: allSessionsClosed
            ? "closed"
            : activeSessions.length > 0
              ? "active"
              : latestSession?.sessionState || "not-started",

          // Booking information.
          bookings: staffBookings,

          // Emergency indicator.
          isEmergency: hasEmergencyBooking,
        };
      })
      .filter(Boolean);

    // 9. Return saloon.
    const updatedSaloon = {
      ...saloon,
      _id: saloonId,
      staff: populatedStaff,
    };

    return json({
      success: true,
      saloon: updatedSaloon,
      today,
    });
  } catch (error) {
    console.error("GET /api/saloons/[id] error:", error);

    return json(
      {
        success: false,
        message: "Failed to fetch saloon",
        ...(process.env.NODE_ENV === "development"
          ? { error: error.message }
          : {}),
      },
      500
    );
  }
}