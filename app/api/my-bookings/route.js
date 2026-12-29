
import { NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import clientPromise from "@/lib/mongodb";
import { ObjectId } from "mongodb";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const INDIA_TIME_ZONE = "Asia/Kolkata";

const ACTIVE_STATUSES = [
  "waiting",
  "serving",
  "in-progress",
  "in_progress",
  "in progress",
];

const DAY_NAMES = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

function normalizeStatus(status) {
  return String(status || "waiting")
    .trim()
    .toLowerCase()
    .replaceAll(" ", "-");
}

function isServing(status) {
  return ["serving", "in-progress", "in_progress"].includes(
    normalizeStatus(status)
  );
}

function isActive(status) {
  return ACTIVE_STATUSES.map(normalizeStatus).includes(
    normalizeStatus(status)
  );
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toDate(value) {
  if (!value) return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "object") {
    if (value.$date) return toDate(value.$date);

    if (typeof value.toDate === "function") {
      return toDate(value.toDate());
    }
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
}

function parseTime(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return value >= 0 && value < 1440 ? Math.floor(value) : null;
  }

  if (value instanceof Date) {
    return getIndiaMinutes(value);
  }

  const text = String(value).trim();

  if (!text) return null;

  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const date = toDate(text);
    return date ? getIndiaMinutes(date) : null;
  }

  const match = text.match(
    /^(\d{1,2})(?::(\d{1,2}))?(?::\d{2})?\s*(AM|PM)?$/i
  );

  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2] || 0);
  const meridiem = match[3]?.toUpperCase();

  if (minutes > 59) return null;

  if (meridiem) {
    if (hours < 1 || hours > 12) return null;

    hours %= 12;

    if (meridiem === "PM") hours += 12;
  } else if (hours > 23) {
    return null;
  }

  return hours * 60 + minutes;
}

function formatMinutesToTimeString(minutes) {
  if (
    minutes === null ||
    minutes === undefined ||
    !Number.isFinite(minutes)
  ) {
    return null;
  }

  const hrs24 = Math.floor(minutes / 60) % 24;
  const mins = Math.floor(minutes % 60);

  const meridiem = hrs24 >= 12 ? "PM" : "AM";
  const hrs12 = hrs24 % 12 === 0 ? 12 : hrs24 % 12;

  const pad = (n) => String(n).padStart(2, "0");

  return `${pad(hrs12)}:${pad(mins)} ${meridiem}`;
}

function getIndiaDateKey(value) {
  if (!value) return null;

  if (typeof value === "string") {
    const text = value.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);

    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);

      const check = new Date(Date.UTC(year, month - 1, day));

      if (
        check.getUTCFullYear() !== year ||
        check.getUTCMonth() !== month - 1 ||
        check.getUTCDate() !== day
      ) {
        return null;
      }

      return text;
    }
  }

  const date = toDate(value);
  if (!date) return null;

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: INDIA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const getPart = (type) =>
    parts.find((part) => part.type === type)?.value;

  const year = getPart("year");
  const month = getPart("month");
  const day = getPart("day");

  return year && month && day
    ? `${year}-${month}-${day}`
    : null;
}

function getIndiaMinutes(value = new Date()) {
  const date = toDate(value);
  if (!date) return null;

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: INDIA_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const hours = Number(
    parts.find((part) => part.type === "hour")?.value
  );

  const minutes = Number(
    parts.find((part) => part.type === "minute")?.value
  );

  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return null;
  }

  return hours * 60 + minutes;
}

function makeIndiaDate(dateKey, minutes) {
  if (
    !dateKey ||
    minutes === null ||
    minutes === undefined ||
    !Number.isFinite(Number(minutes))
  ) {
    return null;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey));

  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  return new Date(
    Date.UTC(year, month - 1, day, 0, Number(minutes)) -
      330 * 60 * 1000
  );
}

// --------------------------------------------------
// BOOKING DATE
// --------------------------------------------------

function getBookingDate(booking) {
  return (
    booking.bookingDate ||
    booking.appointmentDate ||
    booking.date ||
    booking.appointment?.date ||
    booking.booking?.date ||
    booking.createdAt ||
    null
  );
}

// --------------------------------------------------
// BOOKING SLOT
// --------------------------------------------------

function getBookingSlot(booking) {
  const raw =
    booking.slot ||
    booking.selectedSlot ||
    booking.appointment?.slot ||
    booking.timeSlot ||
    booking.booking?.slot ||
    {};

  if (typeof raw === "string") {
    const match = raw.match(/(.+?)\s*-\s*(.+)/);

    return {
      open: match ? match[1].trim() : raw.trim(),
      close: match ? match[2].trim() : null,
      checkupStartTime:
        booking.checkupStartTime ||
        booking.appointment?.checkupStartTime ||
        null,
    };
  }

  const slot = raw && typeof raw === "object" ? raw : {};

  return {
    ...slot,

    open:
      slot.open ||
      slot.start ||
      slot.startTime ||
      booking.slotOpen ||
      booking.slotStart ||
      null,

    close:
      slot.close ||
      slot.end ||
      slot.endTime ||
      booking.slotClose ||
      booking.slotEnd ||
      null,

    checkupStartTime:
      slot.checkupStartTime ||
      booking.checkupStartTime ||
      booking.appointment?.checkupStartTime ||
      null,
  };
}

function getBookingTime(booking) {
  const slot = getBookingSlot(booking);

  const values = [
    booking.bookingTime,
    booking.bookTime,
    booking.time,
    booking.appointmentTime,
    booking.appointment?.time,
    booking.booking?.time,
    slot.open,
  ];

  for (const value of values) {
    const minutes = parseTime(value);

    if (minutes !== null) return minutes;
  }

  return null;
}

// --------------------------------------------------
// PROVIDER SCHEDULE
// --------------------------------------------------

function getProviderSchedule(booking, provider) {
  return (
    provider?.schedule ||
    provider?.weeklySchedule ||
    booking?.doctor?.schedule ||
    booking?.staff?.schedule ||
    booking?.provider?.schedule ||
    booking?.doctorSchedule ||
    booking?.providerSchedule ||
    {}
  );
}

function getCheckupStartTime(booking, provider, sessionInfo = null) {
  const slot = getBookingSlot(booking);
  const dateKey = getIndiaDateKey(getBookingDate(booking));

  if (dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);

    const dayKey =
      DAY_NAMES[
        new Date(Date.UTC(year, month - 1, day)).getUTCDay()
      ];

    const schedule = getProviderSchedule(booking, provider);

    const scheduleSlots = Array.isArray(schedule?.[dayKey]?.slots)
      ? schedule[dayKey].slots
      : [];

    const slotOpen = parseTime(
      sessionInfo?.slotOpen || slot.open
    );

    const slotClose = parseTime(
      sessionInfo?.slotClose || slot.close
    );

    const configuredSlot = scheduleSlots.find((item) => {
      const open = parseTime(item.open || item.start || item.startTime);
      const close = parseTime(item.close || item.end || item.endTime);

      return (
        open !== null &&
        close !== null &&
        open === slotOpen &&
        close === slotClose
      );
    });

    const configuredStart = parseTime(
      configuredSlot?.checkupStartTime
    );

    if (configuredStart !== null) {
      return configuredStart;
    }
  }

  const values = [
    booking.checkupStartTime,
    booking.appointment?.checkupStartTime,
    booking.booking?.checkupStartTime,
    slot.checkupStartTime,
    booking.scheduledTime,
    slot.open,
  ];

  for (const value of values) {
    const minutes = parseTime(value);

    if (minutes !== null) return minutes;
  }

  return null;
}

// --------------------------------------------------
// DURATION
// --------------------------------------------------

function getDuration(booking, provider) {
  const values = [
    booking.duration,
    booking.checkupDuration,
    booking.serviceDuration,
    booking.appointment?.duration,
    booking.booking?.duration,
    provider?.duration,
    provider?.checkupDuration,
    provider?.serviceDuration,
    provider?.consultationDuration,
    15,
  ];

  for (const value of values) {
    if (value === null || value === undefined || value === "") {
      continue;
    }

    const duration = Number(value);

    if (Number.isFinite(duration) && duration > 0) {
      return duration;
    }
  }

  return 15;
}

// --------------------------------------------------
// PRIORITY AND SEQUENCE
// --------------------------------------------------

function getPriority(booking) {
  const priority = String(booking.priority || "normal")
    .trim()
    .toLowerCase();

  if (priority === "emergency" || booking.isEmergency === true) {
    return 0;
  }

  if (priority === "elderly" || booking.isElderly === true) {
    return 1;
  }

  return 2;
}

function getSequence(booking) {
  const value = Number(
    booking.sequence ??
      booking.tokenNumber ??
      booking.token?.number
  );

  return Number.isFinite(value) && value > 0
    ? value
    : Number.MAX_SAFE_INTEGER;
}

function getCreatedTime(booking) {
  const date = toDate(booking.createdAt);
  return date ? date.getTime() : 0;
}

function getBookingId(booking) {
  return String(
    booking._id ||
      booking.bookingId ||
      booking.bookingReference ||
      booking.paymentId ||
      ""
  );
}

// --------------------------------------------------
// OWNER AND PROVIDER IDS
// --------------------------------------------------

function getBusinessId(booking) {
  return String(
    booking.ownerId ||
      booking.businessId ||
      booking.clinicId ||
      booking.storeId ||
      booking.owner?._id ||
      booking.owner?.id ||
      booking.business?._id ||
      booking.business?.id ||
      booking.clinic?._id ||
      booking.clinic?.id ||
      booking.store?._id ||
      booking.store?.id ||
      ""
  );
}

function getProviderId(booking) {
  return String(
    booking.providerId ||
      booking.doctorId ||
      booking.staffId ||
      booking.provider?._id ||
      booking.provider?.id ||
      booking.doctor?._id ||
      booking.doctor?.id ||
      booking.staff?._id ||
      booking.staff?.id ||
      ""
  );
}

function compareBookings(a, b) {
  const aServing = isServing(a.status);
  const bServing = isServing(b.status);

  if (aServing !== bServing) {
    return aServing ? -1 : 1;
  }

  const priorityDifference = getPriority(a) - getPriority(b);

  if (priorityDifference !== 0) {
    return priorityDifference;
  }

  const sequenceDifference = getSequence(a) - getSequence(b);

  if (sequenceDifference !== 0) {
    return sequenceDifference;
  }

  return getCreatedTime(a) - getCreatedTime(b);
}

function sameProvider(a, b) {
  return (
    getProviderId(a) !== "" &&
    getProviderId(a) === getProviderId(b)
  );
}

// --------------------------------------------------
// DEDUPLICATE BOOKINGS
// --------------------------------------------------

function deduplicateBookings(bookings) {
  const unique = new Map();

  for (const booking of bookings) {
    if (!booking || typeof booking !== "object") continue;

    const id = getBookingId(booking);

    const key =
      id ||
      [
        booking.createdBy?.id || booking.userId || "",
        booking.userEmail || booking.createdBy?.email || "",
        getBusinessId(booking),
        getProviderId(booking),
        getIndiaDateKey(getBookingDate(booking)) || "",
        getBookingTime(booking) ?? "",
      ].join("|");

    if (!unique.has(key)) {
      unique.set(key, booking);
      continue;
    }

    const existing = unique.get(key);

    const existingUpdated =
      toDate(existing.updatedAt || existing.createdAt)?.getTime() || 0;

    const incomingUpdated =
      toDate(booking.updatedAt || booking.createdAt)?.getTime() || 0;

    if (incomingUpdated > existingUpdated) {
      unique.set(key, { ...existing, ...booking });
    }
  }

  return [...unique.values()];
}

// --------------------------------------------------
// SCHEDULED TIME
// --------------------------------------------------

function getScheduledBaseMinutes(booking, provider, sessionInfo = null) {
  const slot = getBookingSlot(booking);

  const slotOpen = parseTime(
    sessionInfo?.slotOpen || slot.open
  );

  const checkupStart = getCheckupStartTime(
    booking,
    provider,
    sessionInfo
  );

  const bookingMinutes = getBookingTime(booking);

  const values = [
    slotOpen,
    checkupStart,
    bookingMinutes,
  ].filter((value) => value !== null);

  return values.length > 0 ? Math.max(...values) : null;
}

// --------------------------------------------------
// SESSION START TIMES
// --------------------------------------------------

function getActualSessionStart(booking) {
  const values = [
    booking.sessionStartedAt,
    booking.servingStartedAt,
    booking.startedAt,
    booking.appointment?.sessionStartedAt,
    booking.appointment?.startedAt,
  ];

  for (const value of values) {
    const date = toDate(value);

    if (date) return date;
  }

  return null;
}

function getTeamSessionStartedAt(sessionInfo) {
  return toDate(sessionInfo?.startedAt);
}

function makeSessionKey(providerId, dateKey, slotOpen, sessionId = null) {
  const sessionOpen =
    parseTime(slotOpen) !== null
      ? String(parseTime(slotOpen))
      : String(
          slotOpen ||
            String(sessionId || "").split("-")[0] ||
            ""
        )
          .trim()
          .toLowerCase();

  return [
    String(providerId || ""),
    String(dateKey || ""),
    sessionOpen,
  ].join("|");
}

// --------------------------------------------------
// QUEUE CALCULATION
// --------------------------------------------------

function calculateQueueInfo(
  booking,
  queuePool,
  provider,
  now,
  sessionInfo = null,
  sessionByPair = new Map()
) {
  const status = normalizeStatus(booking.status);

  const dateKey = getIndiaDateKey(getBookingDate(booking));

  const activeBookings = queuePool
    .filter(
      (item) =>
        isActive(item.status) &&
        getIndiaDateKey(getBookingDate(item)) === dateKey &&
        sameProvider(item, booking)
    )
    .sort(compareBookings);

  const timeline = [];

  let previousEndMinutes = null;

  for (const item of activeBookings) {
    const itemDateKey = getIndiaDateKey(getBookingDate(item));

    const itemSlot = getBookingSlot(item);

    const itemSessionKey = makeSessionKey(
      getProviderId(item),
      itemDateKey,
      itemSlot.open,
      `${itemSlot.open || ""}-${itemSlot.close || ""}`
    );

    const itemSessionInfo =
      sessionByPair.get(itemSessionKey) || null;

    const itemProvider =
      item.provider || item.doctor || item.staff || provider;

    const itemBaseMinutes = getScheduledBaseMinutes(
      item,
      itemProvider,
      itemSessionInfo
    );

    let startMinutes =
      itemBaseMinutes ??
      previousEndMinutes ??
      getIndiaMinutes(now) ??
      0;

    if (isServing(item.status)) {
      const actualStart = getActualSessionStart(item);

      if (
        actualStart &&
        getIndiaDateKey(actualStart) === itemDateKey
      ) {
        const actualStartMinutes = getIndiaMinutes(actualStart);

        if (actualStartMinutes !== null) {
          startMinutes = actualStartMinutes;
        }
      }
    }

    if (previousEndMinutes !== null) {
      startMinutes = Math.max(
        startMinutes,
        previousEndMinutes
      );
    }

    const itemDuration = getDuration(item, itemProvider);
    const endMinutes = startMinutes + itemDuration;

    timeline.push({
      booking: item,
      id: getBookingId(item),
      startMinutes,
      endMinutes,
      duration: itemDuration,
    });

    previousEndMinutes = endMinutes;
  }

  const bookingId = getBookingId(booking);

  let ownIndex = timeline.findIndex(
    (item) => bookingId && item.id === bookingId
  );

  if (ownIndex < 0 && booking.bookingReference) {
    ownIndex = timeline.findIndex(
      (item) =>
        String(item.booking.bookingReference || "") ===
        String(booking.bookingReference)
    );
  }

  const ownTimeline =
    ownIndex >= 0 ? timeline[ownIndex] : null;

  const ownBaseMinutes = getScheduledBaseMinutes(
    booking,
    provider,
    sessionInfo
  );

  let peopleAhead = 0;
  let expectedStartMinutes = ownBaseMinutes;
  let estimatedWaitMinutes = 0;

  if (isActive(status)) {
    if (ownTimeline) {
      peopleAhead = ownIndex;
      expectedStartMinutes = ownTimeline.startMinutes;

      estimatedWaitMinutes = Math.max(
        0,
        ownTimeline.startMinutes -
          (ownBaseMinutes ?? ownTimeline.startMinutes)
      );
    } else {
      peopleAhead = timeline.length;

      const lastEnd =
        timeline.length > 0
          ? timeline[timeline.length - 1].endMinutes
          : null;

      if (lastEnd !== null) {
        expectedStartMinutes = Math.max(
          ownBaseMinutes ?? lastEnd,
          lastEnd
        );
      }

      estimatedWaitMinutes =
        expectedStartMinutes !== null &&
        ownBaseMinutes !== null
          ? Math.max(
              0,
              expectedStartMinutes - ownBaseMinutes
            )
          : 0;
    }
  }

  let expectedTurnAt = null;

  if (dateKey && isServing(status)) {
    const actualStart = getActualSessionStart(booking);

    if (actualStart) {
      expectedTurnAt = actualStart.toISOString();
    } else if (expectedStartMinutes !== null) {
      const turnDate = makeIndiaDate(
        dateKey,
        expectedStartMinutes
      );

      expectedTurnAt = turnDate
        ? turnDate.toISOString()
        : null;
    }
  } else if (dateKey && expectedStartMinutes !== null) {
    const turnDate = makeIndiaDate(
      dateKey,
      expectedStartMinutes
    );

    expectedTurnAt = turnDate
      ? turnDate.toISOString()
      : null;
  }

  return {
    peopleAhead,
    estimatedWaitMinutes,
    expectedTurnAt,
    duration: getDuration(booking, provider),
    startMinutes: expectedStartMinutes,
  };
}

// --------------------------------------------------
// CANCELLATION AND REFUND
// --------------------------------------------------

function getCancellationInfo(booking) {
  const rawCancelledBy = String(
    booking.cancelledBy ||
      booking.cancellationBy ||
      booking.canceledBy ||
      booking.cancellationReason ||
      ""
  )
    .trim()
    .toLowerCase();

  let cancelledBy = null;

  if (
    booking.byStaff === true ||
    booking.bystaff === true ||
    rawCancelledBy.includes("staff")
  ) {
    cancelledBy = "staff";
  } else if (
    booking.byDoctor === true ||
    booking.bydoctor === true ||
    rawCancelledBy.includes("doctor")
  ) {
    cancelledBy = "doctor";
  } else if (
    rawCancelledBy.includes("customer") ||
    rawCancelledBy.includes("user")
  ) {
    cancelledBy = "customer";
  }

  const status = normalizeStatus(booking.status);

  return {
    cancelledBy: status === "cancelled" ? cancelledBy : null,

    cancellationReason:
      status === "cancelled"
        ? booking.cancellationReason || null
        : null,

    cancelledAt:
      status === "cancelled"
        ? toDate(booking.cancelledAt || booking.canceledAt)
            ?.toISOString() || null
        : null,

    refundStatus:
      booking.refundStatus ??
      booking.payment?.refundStatus ??
      null,

    refundId:
      booking.refundId ??
      booking.payment?.refundId ??
      null,

    refundAmount:
      booking.refundAmount ??
      booking.payment?.refundAmount ??
      null,

    refundInitiatedAt:
      toDate(booking.refundInitiatedAt)?.toISOString() || null,

    refundExpectedDays:
      booking.refundExpectedDays ?? null,
  };
}

// --------------------------------------------------
// SERIALIZE BOOKING
// --------------------------------------------------

function serializeBooking(
  booking,
  sessionInfo,
  provider,
  queueInfo
) {
  const slotRaw = getBookingSlot(booking);

  const dateKey = getIndiaDateKey(getBookingDate(booking));

  const checkupStartMinutes = getCheckupStartTime(
    booking,
    provider,
    sessionInfo
  );

  const actualSlotOpen =
    sessionInfo?.slotOpen || slotRaw.open;

  const actualSlotClose =
    sessionInfo?.slotClose || slotRaw.close;

  const slotOpenMinutes = parseTime(actualSlotOpen);
  const slotCloseMinutes = parseTime(actualSlotClose);

  const slot = {
    open:
      formatMinutesToTimeString(slotOpenMinutes) ||
      actualSlotOpen ||
      null,

    close:
      formatMinutesToTimeString(slotCloseMinutes) ||
      actualSlotClose ||
      null,

    checkupStartTime:
      formatMinutesToTimeString(checkupStartMinutes) ||
      slotRaw.checkupStartTime ||
      null,
  };

  const bookingTimeMinutes = getBookingTime(booking);

  const bookingTime =
    formatMinutesToTimeString(bookingTimeMinutes) ||
    booking.bookingTime ||
    booking.time ||
    slot.open;

  const cancellationInfo = getCancellationInfo(booking);

  // Payment amount.
  const originalPaymentAmount = Number(
    booking.originalPaymentAmount ??
      booking.paymentAmount ??
      booking.amount ??
      booking.payment?.originalAmount ??
      booking.payment?.amount ??
      0
  );

  const paymentAmount = Number(
    booking.paymentAmount ??
      booking.amount ??
      booking.payment?.amount ??
      originalPaymentAmount
  );

  // Sequence.
  const sequence = getSequence(booking);

  const sequenceNum =
    sequence === Number.MAX_SAFE_INTEGER ? 1 : sequence;

  // Token.
  const tokenNumber =
    typeof booking.token === "string"
      ? booking.token
      : booking.tokenNumber ||
        booking.token?.number ||
        `A${String(sequenceNum).padStart(3, "0")}`;

  const actualCustomerStartedAt = getActualSessionStart(booking);

  const teamSessionStartedAt =
    getTeamSessionStartedAt(sessionInfo);

  const latitude =
    booking.lat ??
    booking.latitude ??
    booking.location?.lat ??
    booking.location?.latitude ??
    null;

  const longitude =
    booking.lng ??
    booking.longitude ??
    booking.location?.lng ??
    booking.location?.longitude ??
    null;

  let createdAtDate = toDate(
    booking.createdAt ||
      booking.created_at ||
      booking.bookedAt ||
      booking.bookingCreatedAt
  );

  if (!createdAtDate && booking._id) {
    const idStr = String(booking._id);

    if (/^[0-9a-fA-F]{24}$/.test(idStr)) {
      createdAtDate = new Date(
        parseInt(idStr.substring(0, 8), 16) * 1000
      );
    }
  }

  const createdAt = createdAtDate
    ? createdAtDate.toISOString()
    : null;

  const updatedAt =
    toDate(booking.updatedAt || booking.updated_at)?.toISOString() ||
    createdAt;

  const rescheduledAt =
    toDate(booking.rescheduledAt)?.toISOString() || null;

  const isByDoctor =
    booking.byDoctor === true ||
    booking.bydoctor === true;

  const isByStaff =
    booking.byStaff === true ||
    booking.bystaff === true;

  // --------------------------------------------------
  // OWNER INFORMATION
  // --------------------------------------------------

  const resolvedOwnerId = getBusinessId(booking);

  const resolvedOwnerName =
    booking.ownerName ||
    booking.owner?.name ||
    booking.businessName ||
    booking.clinicName ||
    booking.storeName ||
    booking.business?.name ||
    booking.clinic?.name ||
    booking.store?.name ||
    "Owner";

  // --------------------------------------------------
  // PROVIDER INFORMATION
  // --------------------------------------------------

  const resolvedProviderId =
    getProviderId(booking) ||
    String(provider?._id || provider?.id || "");

  const resolvedProviderName =
    booking.providerName ||
    booking.doctorName ||
    booking.staffName ||
    provider?.name ||
    provider?.fullName ||
    provider?.doctorName ||
    booking.provider?.name ||
    booking.doctor?.name ||
    booking.staff?.name ||
    "Service Provider";

  // --------------------------------------------------
  // CUSTOMER INFORMATION
  // --------------------------------------------------

  const customerObj = {
    name:
      booking.customer?.name ||
      booking.customerName ||
      "",

    phone:
      booking.customer?.phone ||
      booking.customerPhone ||
      booking.phone ||
      "",

    bookingFor:
      booking.customer?.bookingFor ||
      booking.bookingFor ||
      "self",

    age:
      booking.customer?.age ??
      booking.customerAge ??
      booking.age ??
      null,

    gender:
      booking.customer?.gender ||
      booking.customerGender ||
      booking.gender ||
      "",
  };

  // --------------------------------------------------
  // ACCOUNT WHICH CREATED THE BOOKING
  // --------------------------------------------------

  const createdBy = {
    id: String(
      booking.createdBy?.id ||
        booking.userId ||
        booking.user ||
        ""
    ),

    role: String(
      booking.createdBy?.role || "customer"
    ),

    name: String(
      booking.createdBy?.name || ""
    ),

    email: String(
      booking.createdBy?.email ||
        booking.userEmail ||
        booking.email ||
        ""
    ),
  };

  return {
    _id: String(booking._id),

    bookingReference:
      booking.bookingReference ||
      booking.bookingId ||
      `REF-${String(booking._id).slice(-8).toUpperCase()}`,

    token: tokenNumber,

    sequence: sequenceNum,

    // Account information.
    userId: String(booking.userId || createdBy.id),
    userEmail: String(booking.userEmail || createdBy.email),

    createdBy,

    // --------------------------------------------------
    // OWNER INFORMATION
    // --------------------------------------------------

    category: String(
      booking.category || "clinic"
    ).toLowerCase(),

    collection: booking.collection || null,

    ownerId: resolvedOwnerId,

    ownerName: resolvedOwnerName,

    address: booking.address || "",

    // Backward-compatible business aliases.
    businessId: resolvedOwnerId,

    businessName: resolvedOwnerName,

    clinicId: String(
      booking.clinicId ||
        booking.ownerId ||
        booking.businessId ||
        ""
    ),

    clinicName:
      booking.clinicName ||
      booking.ownerName ||
      booking.businessName ||
      "",

    storeId: String(
      booking.storeId ||
        booking.ownerId ||
        booking.businessId ||
        ""
    ),

    storeName:
      booking.storeName ||
      booking.ownerName ||
      booking.businessName ||
      "",

    // --------------------------------------------------
    // PROVIDER INFORMATION
    // --------------------------------------------------

    providerId: resolvedProviderId,

    providerName: resolvedProviderName,

    // Backward-compatible doctor aliases.
    doctorId: String(
      booking.doctorId || booking.providerId || ""
    ),

    doctorName:
      booking.doctorName || booking.providerName || "",

    // --------------------------------------------------
    // CUSTOMER INFORMATION
    // --------------------------------------------------

    customer: {
      name: String(customerObj.name),
      phone: String(customerObj.phone),
      bookingFor: String(customerObj.bookingFor).toLowerCase(),
      age: customerObj.age,
      gender: String(customerObj.gender),
    },

    // Backward-compatible customer aliases.
    customerName: String(customerObj.name),
    customerPhone: String(customerObj.phone),
    bookingFor: String(customerObj.bookingFor).toLowerCase(),
    customerAge: customerObj.age,
    customerGender: String(customerObj.gender),

    // Service information.
    serviceName: booking.serviceName || "",

    duration: queueInfo.duration,

    // Appointment information.
    date: dateKey,

    time: bookingTime,

    slot,

    bookingType: booking.bookingType || "appointment",

    arrivalTime: booking.arrivalTime || null,

    // Status.
    status: normalizeStatus(booking.status),

    priority: String(
      booking.priority || "normal"
    ).toLowerCase(),

    isEmergency:
      booking.isEmergency === true ||
      String(booking.priority || "").toLowerCase() === "emergency",

    byDoctor: isByDoctor,
    bydoctor: isByDoctor,
    byStaff: isByStaff,
    bystaff: isByStaff,

    // Dates.
    createdAt,
    updatedAt,
    rescheduledAt,
    bookedAt: createdAt,

    // Payment.
    amount: paymentAmount,
    paymentAmount,
    originalPaymentAmount,

    paymentStatus: booking.paymentStatus || "paid",

    razorpayOrderId: booking.razorpayOrderId || null,

    paymentId: booking.paymentId || null,

    currency: booking.currency || "INR",

    // Team session information.
    sessionStatus: sessionInfo?.status || null,

    sessionId: sessionInfo?.sessionId || null,

    sessionLabel: sessionInfo?.sessionLabel || null,

    sessionStartedAt: teamSessionStartedAt
      ? teamSessionStartedAt.toISOString()
      : null,

    sessionCreatedAt:
      toDate(sessionInfo?.createdAt)?.toISOString() || null,

    sessionExpiresAt:
      toDate(sessionInfo?.expiresAt)?.toISOString() || null,

    sessionSlot: {
      open: sessionInfo?.slotOpen || null,
      close: sessionInfo?.slotClose || null,
    },

    sessionCancelled: sessionInfo?.cancel === true,

    // Customer-specific serving information.
    customerStartedAt: actualCustomerStartedAt
      ? actualCustomerStartedAt.toISOString()
      : null,

    peopleAhead: queueInfo.peopleAhead,

    estimatedWaitMinutes: queueInfo.estimatedWaitMinutes,

    expectedTurnAt: queueInfo.expectedTurnAt,

    // Location.
    lat: latitude !== null ? Number(latitude) : null,

    lng: longitude !== null ? Number(longitude) : null,

    // Cancellation and refund information.
    cancelledBy: cancellationInfo.cancelledBy,

    cancellationReason:
      cancellationInfo.cancellationReason,

    cancelledAt: cancellationInfo.cancelledAt,

    refundStatus: cancellationInfo.refundStatus,

    refundId: cancellationInfo.refundId,

    refundAmount: cancellationInfo.refundAmount,

    refundInitiatedAt:
      cancellationInfo.refundInitiatedAt,

    refundExpectedDays:
      cancellationInfo.refundExpectedDays,
  };
}

// --------------------------------------------------
// CUSTOMER AUTHENTICATION QUERY
// --------------------------------------------------

function buildUserQuery(token) {
  const clauses = [];

  const tokenId = String(
    token.id || token.sub || ""
  ).trim();

  const subject = String(token.sub || "").trim();

  const email = String(token.email || "")
    .trim()
    .toLowerCase();

  for (const id of new Set(
    [tokenId, subject].filter(Boolean)
  )) {
    clauses.push(
      { userId: id },
      { user: id },
      { "createdBy.id": id }
    );

    if (ObjectId.isValid(id) && id.length === 24) {
      const objectId = new ObjectId(id);

      clauses.push(
        { userId: objectId },
        { user: objectId },
        { "createdBy.id": objectId }
      );
    }
  }

  if (email) {
    const emailRegex = {
      $regex: `^${escapeRegex(email)}$`,
      $options: "i",
    };

    clauses.push(
      { email: emailRegex },
      { userEmail: emailRegex },
      { "createdBy.email": emailRegex }
    );
  }

  return clauses;
}

function addIdCandidates(values, id) {
  if (!id) return;

  const text = String(id);

  values.add(text);

  if (ObjectId.isValid(text) && text.length === 24) {
    values.add(new ObjectId(text));
  }
}

// --------------------------------------------------
// GET API
// --------------------------------------------------

export async function GET(request) {
  try {
    const secret =
      process.env.AUTH_SECRET ||
      process.env.NEXTAUTH_SECRET;

    if (!secret) {
      return NextResponse.json(
        {
          success: false,
          message: "Authentication configuration is missing.",
        },
        { status: 500 }
      );
    }

    // 1. Authenticate customer.
    const token = await getToken({
      req: request,
      secret,
    });

    if (!token) {
      return NextResponse.json(
        {
          success: false,
          message: "Please log in to view your bookings.",
        },
        { status: 401 }
      );
    }

    if (!process.env.MONGODB) {
      return NextResponse.json(
        {
          success: false,
          message: "Database configuration is missing.",
        },
        { status: 500 }
      );
    }

    // 2. Connect MongoDB.
    const client = await clientPromise;
    const db = client.db(process.env.MONGODB);

    const bookingsCollection = db.collection("bookings");

    const teamSessionsCollection = db.collection("teamSessions");

    const userQuery = buildUserQuery(token);

    if (!userQuery.length) {
      return NextResponse.json(
        {
          success: false,
          message: "Unable to identify your account.",
        },
        { status: 400 }
      );
    }

    // 3. Fetch this customer's bookings.
    const bookingDocuments = await bookingsCollection
      .find({
        $or: userQuery,
      })
      .toArray();

    if (!bookingDocuments.length) {
      return NextResponse.json({
        success: true,
        bookings: [],
        total: 0,
      });
    }

    // 4. Fetch matching team sessions.
    const sessionConditions = [];

    for (const booking of bookingDocuments) {
      const providerId = getProviderId(booking);

      const dateKey = getIndiaDateKey(
        getBookingDate(booking)
      );

      if (!providerId || !dateKey) continue;

      const providerCandidates = new Set();

      addIdCandidates(providerCandidates, providerId);

      const idList = [...providerCandidates];

      sessionConditions.push(
        {
          doctorId: { $in: idList },
          date: dateKey,
        },
        {
          providerId: { $in: idList },
          date: dateKey,
        },
        {
          staffId: { $in: idList },
          date: dateKey,
        }
      );
    }

    const teamSessions = sessionConditions.length
      ? await teamSessionsCollection
          .find({
            $or: sessionConditions,
          })
          .sort({
            updatedAt: -1,
            createdAt: -1,
          })
          .toArray()
      : [];

    // 5. Match sessions using providerId + date + slotOpen.
    const sessionByPair = new Map();

    for (const session of teamSessions) {
      const sessionProviderId =
        session?.providerId ||
        session?.doctorId ||
        session?.staffId;

      if (!sessionProviderId || !session?.date) {
        continue;
      }

      const key = makeSessionKey(
        sessionProviderId,
        session.date,
        session.slotOpen,
        session.sessionId
      );

      const existing = sessionByPair.get(key);

      const sessionIsActive =
        String(session.status || "").toLowerCase() === "active" &&
        session.cancel !== true;

      const existingIsActive =
        String(existing?.status || "").toLowerCase() === "active" &&
        existing?.cancel !== true;

      if (
        !existing ||
        (sessionIsActive && !existingIsActive)
      ) {
        sessionByPair.set(key, session);
      }
    }

    // 6. Fetch all active queue bookings.
    const queueConditions = [];

    const activeStatusList = [
      "waiting",
      "serving",
      "in-progress",
      "in_progress",
      "in progress",
      "Waiting",
      "Serving",
      "In Progress",
    ];

    for (const booking of bookingDocuments) {
      const providerId = getProviderId(booking);

      const dateKey = getIndiaDateKey(
        getBookingDate(booking)
      );

      if (!providerId || !dateKey) continue;

      const providerCandidates = new Set();

      addIdCandidates(providerCandidates, providerId);

      const idList = [...providerCandidates];

      // Match the actual MongoDB booking date and provider.
      queueConditions.push(
        {
          doctorId: { $in: idList },
          date: dateKey,
          status: { $in: activeStatusList },
        },
        {
          providerId: { $in: idList },
          date: dateKey,
          status: { $in: activeStatusList },
        },
        {
          staffId: { $in: idList },
          date: dateKey,
          status: { $in: activeStatusList },
        }
      );
    }

    const otherQueueBookings = queueConditions.length
      ? await bookingsCollection
          .find({
            $or: queueConditions,
          })
          .toArray()
      : [];

    const queuePool = deduplicateBookings([
      ...otherQueueBookings,
      ...bookingDocuments,
    ]);

    // 7. Calculate booking and queue information.
    const now = new Date();

    const result = bookingDocuments.map((booking) => {
      const providerId = getProviderId(booking);

      const dateKey = getIndiaDateKey(
        getBookingDate(booking)
      );

      const slot = getBookingSlot(booking);

      const sessionKey = makeSessionKey(
        providerId,
        dateKey,
        slot.open,
        `${slot.open || ""}-${slot.close || ""}`
      );

      const sessionInfo =
        sessionByPair.get(sessionKey) || null;

      const provider =
        booking.provider ||
        booking.doctor ||
        booking.staff ||
        null;

      const queueInfo = calculateQueueInfo(
        booking,
        queuePool,
        provider,
        now,
        sessionInfo,
        sessionByPair
      );

      return serializeBooking(
        booking,
        sessionInfo,
        provider,
        queueInfo
      );
    });

    // 8. Sort bookings by date and sequence.
    result.sort((a, b) => {
      const dateA = a.date || "";
      const dateB = b.date || "";

      if (dateA !== dateB) {
        return dateB.localeCompare(dateA);
      }

      return a.sequence - b.sequence;
    });

    // 9. Return response.
    return NextResponse.json({
      success: true,
      bookings: result,
      total: result.length,
    });

  } catch (error) {
    console.error(
      "GET /api/my-bookings error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message: "Failed to fetch bookings.",
        error:
          process.env.NODE_ENV === "development"
            ? error?.stack ||
              error?.message ||
              String(error)
            : undefined,
      },
      { status: 500 }
    );
  }
}
