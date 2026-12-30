import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import clientPromise from "@/lib/mongodb";

export const runtime = "nodejs";
export const revalidate = 0;

const TIME_ZONE = "Asia/Kolkata";

function getStaffId(value) {
  if (value == null) return "";

  if (value instanceof ObjectId) {
    return value.toString();
  }

  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }

  if (typeof value === "object") {
    if (value._id instanceof ObjectId) {
      return value._id.toString();
    }

    return String(value.id || value._id || "");
  }

  return "";
}

function getBusinessId(saloon) {
  return getStaffId(saloon._id || saloon.id);
}

function getIndiaDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function safeISOString(value) {
  if (!value) return null;

  const date = new Date(value);

  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function getBookingDate(booking) {
  if (typeof booking.date === "string") {
    return booking.date;
  }

  if (booking.date instanceof Date) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(booking.date);
  }

  return "";
}

function getCustomer(booking) {
  return {
    name:
      booking.customer?.name ||
      booking.customerName ||
      booking.patient?.name ||
      booking.patientName ||
      booking.name ||
      "",
    type:
      booking.customer?.type ||
      booking.patient?.type ||
      booking.priority ||
      "normal",
  };
}

function isWaitingEmergencyBooking(booking) {
  const status = String(booking.status || "").trim().toLowerCase();

  const priority = String(
    booking.priority || booking.customer?.type || booking.patient?.type || ""
  )
    .trim()
    .toLowerCase();

  const isWaiting = ["waiting", "confirmed"].includes(status);

  return isWaiting && priority === "emergency";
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
  const customer = getCustomer(booking);
  const staffId = getStaffId(
    booking.staffId || booking.stylistId || booking.doctorId
  );
  const saloonId = getStaffId(
    booking.saloonId || booking.salonId || booking.businessId
  );

  return {
    ...booking,
    _id: String(booking._id),
    staffId,
    saloonId,
    bookingReference: booking.bookingReference || "",
    token: booking.token || "",
    sequence: booking.sequence ?? null,
    date: getBookingDate(booking),
    status: booking.status || "waiting",
    priority: booking.priority || "normal",
    createdAt: safeISOString(booking.createdAt),
    customer,
    patient: customer,
    slot: getSlot(booking),
  };
}

function serializeSession(session) {
  const staffId = getStaffId(
    session.staffId || session.stylistId || session.doctorId
  );

  return {
    ...session,
    _id: String(session._id),
    staffId,
    doctorId: staffId,
    sessionId: session.sessionId || "",
    sessionLabel: session.sessionLabel || "",
    date: session.date || "",
    slotOpen: session.slotOpen || "",
    slotClose: session.slotClose || "",
    status: session.status || "",
    cancel: session.cancel === true,
    startedAt: safeISOString(session.startedAt),
    expiresAt: safeISOString(session.expiresAt),
    closedAt: safeISOString(session.closedAt),
    updatedAt: safeISOString(session.updatedAt),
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
    "rejected",
  ];

  if (
    session.cancel === true ||
    session.closedAt ||
    closedStatuses.includes(status)
  ) {
    return {
      isSessionActive: false,
      isSessionClosed: true,
      sessionState: "closed",
    };
  }

  if (
    status === "expired" ||
    (status === "active" &&
      session.expiresAt &&
      new Date(session.expiresAt).getTime() <= Date.now())
  ) {
    return {
      isSessionActive: false,
      isSessionClosed: true,
      sessionState: "expired",
    };
  }

  if (status === "active") {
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

function getSessionKey(staffId, sessionId) {
  return `${staffId}::${sessionId}`;
}

export async function GET() {
  try {
    const client = await clientPromise;
    const db = client.db(process.env.MONGODB);

    if (!process.env.MONGODB) {
      throw new Error("MONGODB environment variable is missing");
    }

    const saloonsCollection = db.collection("saloons");
    const teamCollection = db.collection("team");
    const bookingsCollection = db.collection("bookings");
    const sessionsCollection = db.collection("teamSessions");

    const today = getIndiaDate();

    const saloons = await saloonsCollection
  .find(
    { isVerify: true ,
          isActive: true 
        },
    {
      projection: {
        password: 0,
        ownerId: 0,
      },
    }
  )
  .toArray();

    const saloonCategories = ["saloon", "salon", "saloons", "salons"];

    const filteredSaloons = saloons.filter(
      (saloon) =>
        !saloon.category ||
        saloonCategories.includes(String(saloon.category).toLowerCase()) ||
        String(saloon.category).toLowerCase().includes("men") ||
        String(saloon.category).toLowerCase().includes("women") ||
        String(saloon.category).toLowerCase().includes("unisex")
    );

    const staffIds = [
      ...new Set(
        filteredSaloons
          .flatMap((saloon) =>
            Array.isArray(saloon.staff)
              ? saloon.staff.map(getStaffId)
              : Array.isArray(saloon.team)
              ? saloon.team.map(getStaffId)
              : []
          )
          .filter(Boolean)
      ),
    ];

    const validStaffIds = staffIds.filter((id) => /^[a-f\d]{24}$/i.test(id));
    const staffObjectIds = validStaffIds.map((id) => new ObjectId(id));

    const staffMembers = staffObjectIds.length
      ? await teamCollection
          .find({
            _id: { $in: staffObjectIds },
            category: { $in: ["saloon", "salon"] },
            isActive: { $ne: false },
          })
          .toArray()
      : [];

    const staffById = new Map(
      staffMembers.map((member) => [String(member._id), member])
    );

    const sessions = validStaffIds.length
      ? await sessionsCollection
          .find({
            $or: [
              { staffId: { $in: [...validStaffIds, ...staffObjectIds] } },
              { stylistId: { $in: [...validStaffIds, ...staffObjectIds] } },
              { doctorId: { $in: [...validStaffIds, ...staffObjectIds] } },
            ],
            date: today,
          })
          .sort({
            updatedAt: -1,
            startedAt: -1,
            _id: -1,
          })
          .toArray()
      : [];

    const sessionsByStaffAndSlot = new Map();

    for (const session of sessions) {
      const staffId = getStaffId(
        session.staffId || session.stylistId || session.doctorId
      );
      const sessionId = String(session.sessionId || "");

      if (!staffId || !sessionId) continue;

      const key = getSessionKey(staffId, sessionId);

      if (!sessionsByStaffAndSlot.has(key)) {
        sessionsByStaffAndSlot.set(key, {
          ...serializeSession(session),
          ...getSessionState(session),
        });
      }
    }

    const bookings = await bookingsCollection
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    const bookingsByStaff = new Map();

    for (const booking of bookings) {
      const saloonId = getStaffId(
        booking.saloonId || booking.salonId || booking.businessId
      );
      const staffId = getStaffId(
        booking.staffId || booking.stylistId || booking.doctorId
      );

      if (!saloonId || !staffId) continue;

      const key = `${saloonId}::${staffId}`;

      if (!bookingsByStaff.has(key)) {
        bookingsByStaff.set(key, []);
      }

      bookingsByStaff.get(key).push(serializeBooking(booking));
    }

    const updatedSaloons = filteredSaloons.map((saloon) => {
      const saloonId = getBusinessId(saloon);

      const staffRefs = Array.isArray(saloon.staff)
        ? saloon.staff
        : Array.isArray(saloon.team)
        ? saloon.team
        : [];

      const populatedStaff = staffRefs
        .map(getStaffId)
        .map((staffId) => {
          const member = staffById.get(staffId);

          if (!member) return null;

          const mongoStaffId = String(member._id);
          const bookingKey = `${saloonId}::${mongoStaffId}`;

          const staffSessions = Array.from(
            sessionsByStaffAndSlot.values()
          ).filter((session) => session.staffId === mongoStaffId);

          const hasActiveSession = staffSessions.some(
            (session) => session.isSessionActive
          );

          const hasClosedSession = staffSessions.some(
            (session) => session.isSessionClosed
          );

          const allSessionsClosed =
            staffSessions.length > 0 &&
            staffSessions.every((session) => session.isSessionClosed);

          const latestSession =
            [...staffSessions].sort(
              (a, b) =>
                new Date(b.updatedAt || b.startedAt || 0) -
                new Date(a.updatedAt || a.startedAt || 0)
            )[0] || null;

          const staffBookings = bookingsByStaff.get(bookingKey) || [];

          const hasEmergencyBooking = staffBookings.some(
            isWaitingEmergencyBooking
          );

          return {
            ...member,

            _id: mongoStaffId,
            id: mongoStaffId,

            name: member.fullName || member.name || "",

            specialization:
              member.specialization || member.speciality || member.role || "",

            services: Array.isArray(member.services) ? member.services : [],

            duration: member.duration ?? member.serviceDuration ?? 30,

            capacity: member.capacity ?? 12,
            schedule: member.schedule || {},


            bookings: staffBookings,

            isEmergency: hasEmergencyBooking,

            sessions: staffSessions,

            activeSession:
              staffSessions.find((session) => session.isSessionActive) || null,

            latestSession,

            isSessionActive: hasActiveSession,

            isSessionClosed: allSessionsClosed,

            hasClosedSession,

            sessionState: hasActiveSession
              ? "active"
              : allSessionsClosed
              ? "closed"
              : latestSession?.sessionState || "not-started",
          };
        })
        .filter(Boolean);

      return {
        ...saloon,
        _id: saloonId,
        staff: populatedStaff,
      };
    });

    return NextResponse.json(
      {
        success: true,
        date: today,
        saloons: updatedSaloons,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (error) {
    console.error("GET /api/saloons error:", {
      message: error?.message,
      stack: error?.stack,
    });

    return NextResponse.json(
      {
        success: false,
        message: "Failed to fetch saloons",
        error:
          process.env.NODE_ENV === "development"
            ? error?.message || "Unknown server error"
            : undefined,
      },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }
}