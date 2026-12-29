 
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { ObjectId } from "mongodb";

import clientPromise from "@/lib/mongodb";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const TIME_ZONE = "Asia/Kolkata";

const CATEGORY_COLLECTIONS = {
  clinic: "clinics",
  saloon: "saloons",
  "beauty-parlour": "parlour",
  "diagnostic-centre": "diagnostic",
};

const EXCLUDED_STATUSES = [
  "cancelled",
  "canceled",
  "failed",
  "refunded",
  "rejected",
  "skipped",
  "no-show",
  "noshow",
];

const RESCHEDULABLE_STATUSES = [
  "waiting",
  "confirmed",
  "pending",
];

// --------------------------------------------------
// COMMON HELPERS
// --------------------------------------------------

function json(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
    },
  });
}

function normalize(value) {
  return String(value ?? "").trim().toLowerCase();
}

function escapeRegex(value) {
  return String(value).replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );
}

function getIndiaToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const get = (type) =>
    parts.find((part) => part.type === type)?.value;

  return `${get("year")}-${get("month")}-${get("day")}`;
}

function isValidDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);

  const date = new Date(
    Date.UTC(year, month - 1, day)
  );

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function getWeekday(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);

  return new Date(
    Date.UTC(year, month - 1, day)
  ).toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
}

// --------------------------------------------------
// SLOT HELPERS
// --------------------------------------------------

function getSlotOpen(slot) {
  return String(
    slot?.open ||
    slot?.start ||
    ""
  ).trim();
}

function getSlotClose(slot) {
  return String(
    slot?.close ||
    slot?.end ||
    ""
  ).trim();
}

function getSlotTime(slot) {
  return String(
    slot?.checkupStartTime ||
    slot?.open ||
    slot?.start ||
    ""
  ).trim();
}

function getBookingSlot(booking) {
  return booking?.slot || {};
}

function isSameSlot(booking, slot) {
  const existing = getBookingSlot(booking);

  return (
    getSlotOpen(existing) === getSlotOpen(slot) &&
    getSlotClose(existing) === getSlotClose(slot)
  );
}

function isExcluded(booking) {
  return EXCLUDED_STATUSES.includes(
    normalize(booking?.status)
  );
}

// --------------------------------------------------
// PROVIDER HELPERS
// --------------------------------------------------

function getProviderId(booking) {
  const value = booking?.providerId;

  if (!value) return "";

  return String(value).trim();
}

function getProviderIds(id) {
  const value = String(id || "").trim();

  if (!value) return [];

  const ids = [value];

  if (
    ObjectId.isValid(value) &&
    value.length === 24
  ) {
    ids.push(new ObjectId(value));
  }

  return ids;
}

function getProviderQuery(providerIds) {
  return {
    providerId: {
      $in: providerIds,
    },
  };
}

async function findProvider(team, providerId) {
  const ids = getProviderIds(providerId);

  const clauses = [];

  const objectId = ids.find(
    (id) => id instanceof ObjectId
  );

  if (objectId) {
    clauses.push({
      _id: objectId,
    });
  }

  clauses.push(
    {
      providerId: {
        $in: ids,
      },
    },
    {
      id: {
        $in: ids,
      },
    }
  );

  return team.findOne({
    $or: clauses,
  });
}

// --------------------------------------------------
// HOLIDAY AND SCHEDULE HELPERS
// --------------------------------------------------

function isHoliday(provider, dateKey) {
  const holidays = [
    ...(Array.isArray(provider.holidays)
      ? provider.holidays
      : []),

    ...(Array.isArray(provider.holidayDates)
      ? provider.holidayDates
      : []),
  ];

  return holidays.some((item) => {
    const date =
      typeof item === "string"
        ? item
        : item?.date || item?.holidayDate;

    return String(date || "").slice(0, 10) === dateKey;
  });
}

function getScheduleSlot(provider, weekday, requestedSlot) {
  const day = provider.schedule?.[weekday];

  if (!day?.active || !Array.isArray(day.slots)) {
    return null;
  }

  return (
    day.slots.find((slot) => {
      if (slot.active === false) return false;

      return (
        getSlotOpen(slot) === getSlotOpen(requestedSlot) &&
        getSlotClose(slot) === getSlotClose(requestedSlot)
      );
    }) || null
  );
}

// --------------------------------------------------
// CUSTOMER OWNERSHIP
// --------------------------------------------------

function getBookingOwnershipQuery(userId, userEmail) {
  const clauses = [];

  if (userId) {
    const userIds = [userId];

    if (
      ObjectId.isValid(userId) &&
      userId.length === 24
    ) {
      userIds.push(new ObjectId(userId));
    }

    clauses.push(
      {
        userId: {
          $in: userIds,
        },
      },
      {
        "createdBy.id": {
          $in: userIds,
        },
      }
    );
  }

  if (userEmail) {
    const emailRegex = {
      $regex: `^${escapeRegex(userEmail)}$`,
      $options: "i",
    };

    clauses.push(
      { userEmail: emailRegex },
      { "user.email": emailRegex },
      { email: emailRegex },
      { "createdBy.email": emailRegex }
    );
  }

  return clauses.length
    ? { $or: clauses }
    : null;
}

// --------------------------------------------------
// POST: RESCHEDULE BOOKING
// --------------------------------------------------

export async function POST(request) {
  try {
    // ----------------------------------------------
    // 1. AUTHENTICATION
    // ----------------------------------------------

    const session = await getServerSession(authOptions);

    if (!session?.user) {
      return json(
        {
          success: false,
          message: "Authentication required.",
        },
        401
      );
    }

    const userId = String(
      session.user.id ||
      session.user._id ||
      ""
    ).trim();

    const userEmail = normalize(session.user.email);

    if (!userId && !userEmail) {
      return json(
        {
          success: false,
          message: "Unable to identify your account.",
        },
        401
      );
    }

    // ----------------------------------------------
    // 2. REQUEST BODY
    // ----------------------------------------------

    const body = await request.json().catch(() => ({}));

    const bookingId = String(
      body.bookingId || ""
    ).trim();

    const newDate = String(
      body.newDate || ""
    ).trim();

    const newSlot = body.newSlot;

    if (!bookingId || !newDate || !newSlot) {
      return json(
        {
          success: false,
          message:
            "bookingId, newDate and newSlot are required.",
        },
        400
      );
    }

    if (
      !ObjectId.isValid(bookingId) ||
      bookingId.length !== 24
    ) {
      return json(
        {
          success: false,
          message: "Invalid booking ID.",
        },
        400
      );
    }

    // ----------------------------------------------
    // 3. DATE VALIDATION
    // ----------------------------------------------

    if (!isValidDate(newDate)) {
      return json(
        {
          success: false,
          message: "Invalid appointment date.",
        },
        400
      );
    }

    if (newDate < getIndiaToday()) {
      return json(
        {
          success: false,
          message: "Cannot reschedule to a past date.",
        },
        400
      );
    }

    // ----------------------------------------------
    // 4. SLOT INPUT VALIDATION
    // ----------------------------------------------

    if (
      typeof newSlot !== "object" ||
      Array.isArray(newSlot)
    ) {
      return json(
        {
          success: false,
          message: "Invalid slot information.",
        },
        400
      );
    }

    const requestedOpen = getSlotOpen(newSlot);
    const requestedClose = getSlotClose(newSlot);
    const requestedTime = getSlotTime(newSlot);

    if (
      !requestedOpen ||
      !requestedClose ||
      !requestedTime
    ) {
      return json(
        {
          success: false,
          message: "Invalid slot information.",
        },
        400
      );
    }

    // ----------------------------------------------
    // 5. DATABASE CONNECTION
    // ----------------------------------------------

    const client = await clientPromise;

    const db = client.db(
      process.env.MONGODB || "rahul"
    );

    const bookings = db.collection("bookings");
    const team = db.collection("team");

    // ----------------------------------------------
    // 6. CUSTOMER OWNERSHIP VALIDATION
    // ----------------------------------------------

    const ownershipQuery = getBookingOwnershipQuery(
      userId,
      userEmail
    );

    if (!ownershipQuery) {
      return json(
        {
          success: false,
          message: "Unable to verify booking ownership.",
        },
        403
      );
    }

    const booking = await bookings.findOne({
      _id: new ObjectId(bookingId),
      ...ownershipQuery,
    });

    if (!booking) {
      return json(
        {
          success: false,
          message:
            "Booking not found or access denied.",
        },
        404
      );
    }

    // ----------------------------------------------
    // 7. CATEGORY VALIDATION
    // ----------------------------------------------

    const category = normalize(booking.category);

    const expectedCollection =
      CATEGORY_COLLECTIONS[category];

    if (!expectedCollection) {
      return json(
        {
          success: false,
          message: "Unsupported business category.",
        },
        400
      );
    }

    if (
      booking.collection &&
      normalize(booking.collection) !== expectedCollection
    ) {
      return json(
        {
          success: false,
          message:
            "Booking business information is inconsistent. Please contact support.",
        },
        409
      );
    }

    // ----------------------------------------------
    // 8. BOOKING STATUS VALIDATION
    // ----------------------------------------------

    if (isExcluded(booking)) {
      return json(
        {
          success: false,
          message:
            "This booking cannot be rescheduled.",
        },
        400
      );
    }

    const currentStatus = normalize(booking.status);

    if (!RESCHEDULABLE_STATUSES.includes(currentStatus)) {
      return json(
        {
          success: false,
          message:
            "This booking is not eligible for rescheduling.",
        },
        400
      );
    }

    // ----------------------------------------------
    // 9. GET PROVIDER
    // ----------------------------------------------

    const providerId = getProviderId(booking);

    if (!providerId) {
      return json(
        {
          success: false,
          message:
            "Provider information is missing.",
        },
        400
      );
    }

    const providerIds = getProviderIds(providerId);

    const provider = await findProvider(
      team,
      providerId
    );

    if (!provider) {
      return json(
        {
          success: false,
          message: "Provider not found.",
        },
        404
      );
    }

    // ----------------------------------------------
    // 10. HOLIDAY VALIDATION
    // ----------------------------------------------

    if (isHoliday(provider, newDate)) {
      return json(
        {
          success: false,
          message:
            "Provider is on holiday on this date.",
        },
        400
      );
    }

    // ----------------------------------------------
    // 11. WEEKLY SCHEDULE VALIDATION
    // ----------------------------------------------

    const weekday = getWeekday(newDate);

    const scheduleSlot = getScheduleSlot(
      provider,
      weekday,
      newSlot
    );

    if (!scheduleSlot) {
      return json(
        {
          success: false,
          message:
            "Selected slot is not available in the provider's schedule.",
        },
        400
      );
    }

    // Use trusted schedule data from the database.
    const open = getSlotOpen(scheduleSlot);
    const close = getSlotClose(scheduleSlot);
    const checkupStartTime = getSlotTime(scheduleSlot);

    if (!open || !close || !checkupStartTime) {
      return json(
        {
          success: false,
          message:
            "Provider schedule contains invalid slot information.",
        },
        409
      );
    }

    // ----------------------------------------------
    // 12. CAPACITY VALIDATION
    // ----------------------------------------------

    const capacity = Number(
      scheduleSlot.capacity ??
      provider.capacity ??
      0
    );

    if (
      !Number.isFinite(capacity) ||
      !Number.isInteger(capacity) ||
      capacity <= 0
    ) {
      return json(
        {
          success: false,
          message: "Invalid slot capacity.",
        },
        400
      );
    }

    const existingBookings = await bookings
      .find({
        _id: {
          $ne: booking._id,
        },

        date: newDate,

        ...getProviderQuery(providerIds),
      })
      .toArray();

    const bookedCount = existingBookings.filter(
      (item) =>
        !isExcluded(item) &&
        isSameSlot(item, scheduleSlot)
    ).length;

    if (bookedCount >= capacity) {
      return json(
        {
          success: false,
          message:
            "This slot is full. Please choose another slot.",

          capacity,
          booked: bookedCount,
          remaining: 0,
        },
        409
      );
    }

    // ----------------------------------------------
    // 13. SAME SLOT VALIDATION
    // ----------------------------------------------

    if (
      booking.date === newDate &&
      isSameSlot(booking, scheduleSlot)
    ) {
      return json(
        {
          success: false,
          message:
            "You have already selected this appointment slot.",
        },
        400
      );
    }

    // ----------------------------------------------
    // 14. ATOMIC BOOKING UPDATE
    // ----------------------------------------------

    const now = new Date();

    const updatedSlot = {
      open,
      close,
      checkupStartTime,
    };

    const updateFilter = {
      _id: booking._id,

      // Verify ownership again during the update.
      ...ownershipQuery,

      // Prevent overwriting a changed booking.
      status: booking.status,
      date: booking.date,
    };

    if (booking.updatedAt !== undefined) {
      updateFilter.updatedAt = booking.updatedAt;
    } else {
      updateFilter.updatedAt = {
        $exists: false,
      };
    }

    const result = await bookings.updateOne(
      updateFilter,
      {
        $set: {
          date: newDate,
          time: checkupStartTime,
          slot: updatedSlot,

          // Keep the existing booking status.
          updatedAt: now,
          rescheduledAt: now,
        },
      }
    );

    if (result.modifiedCount !== 1) {
      return json(
        {
          success: false,
          message:
            "Booking was modified. Refresh and try again.",
        },
        409
      );
    }

    // ----------------------------------------------
    // 15. FETCH UPDATED BOOKING
    // ----------------------------------------------

    const updatedBooking = await bookings.findOne({
      _id: booking._id,
    });

    return json({
      success: true,

      message:
        "Appointment successfully rescheduled.",

      booking: updatedBooking,

      availability: {
        capacity,
        booked: bookedCount + 1,
        remaining: Math.max(
          0,
          capacity - bookedCount - 1
        ),
      },
    });
  } catch (error) {
    console.error(
      "Reschedule API error:",
      error
    );

    return json(
      {
        success: false,
        message:
          "Failed to reschedule appointment.",
      },
      500
    );
  }
}
