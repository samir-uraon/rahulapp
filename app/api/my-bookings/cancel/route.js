 
import { NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import clientPromise from "@/lib/mongodb";
import { ObjectId } from "mongodb";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

const CATEGORY_COLLECTIONS = {
  clinic: "clinics",
  saloon: "saloons",
  "beauty-parlour": "parlour",
  "diagnostic-centre": "diagnostic",
};

const CANCELLABLE_STATUSES = [
  "waiting",
  "confirmed",
  "booked",
  "pending",
];

const BLOCKED_STATUSES = [
  "cancelled",
  "completed",
  "serving",
  "in-progress",
  "skipped",
  "refunded",
  "failed",
  "rejected",
  "cancellation-processing",
];

// --------------------------------------------------
// COMMON HELPERS
// --------------------------------------------------

function jsonError(message, status = 400) {
  return NextResponse.json(
    {
      success: false,
      message,
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}

function escapeRegex(value) {
  return String(value).replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );
}

function normalizeStatus(status) {
  return String(status || "waiting")
    .trim()
    .toLowerCase()
    .replaceAll("_", "-")
    .replaceAll(" ", "-");
}

function normalizeRole(role) {
  const normalized = String(role || "")
    .trim()
    .toLowerCase();

  if (
    ["user", "customer"].includes(normalized)
  ) {
    return "customer";
  }

  if (
    ["doctor", "staff", "owner"].includes(normalized)
  ) {
    return normalized;
  }

  return null;
}

function getCreatedAt(booking) {
  if (!booking?.createdAt) return null;

  const date =
    booking.createdAt instanceof Date
      ? booking.createdAt
      : new Date(booking.createdAt);

  return Number.isNaN(date.getTime())
    ? null
    : date;
}

function getIdentifierValues(identifier) {
  const value = String(identifier || "").trim();

  if (!value) return [];

  const values = [value];

  if (
    value.length === 24 &&
    ObjectId.isValid(value)
  ) {
    values.push(new ObjectId(value));
  }

  return values;
}

function buildFieldClauses(fields, values) {
  const clauses = [];

  for (const field of fields) {
    for (const value of values) {
      clauses.push({
        [field]: value,
      });
    }
  }

  return clauses;
}

function getEmailClauses(fields, email) {
  if (!email) return [];

  const regex = {
    $regex: `^${escapeRegex(email)}$`,
    $options: "i",
  };

  return fields.map((field) => ({
    [field]: regex,
  }));
}

function isCancellable(status) {
  const normalized = normalizeStatus(status);

  return (
    CANCELLABLE_STATUSES.includes(normalized) &&
    !BLOCKED_STATUSES.includes(normalized)
  );
}

function getCancellationInfo(
  createdAt,
  cancelledAt,
  cancelledBy
) {
  const isBusinessCancellation = [
    "doctor",
    "staff",
    "owner",
  ].includes(cancelledBy);

  const elapsedMs =
    cancelledAt.getTime() - createdAt.getTime();

  if (elapsedMs < 0) {
    throw new Error(
      "Invalid booking creation time."
    );
  }

  const elapsedMinutes = Math.floor(
    elapsedMs / 60000
  );

  const cancelledWithinTwoHours =
    isBusinessCancellation ||
    elapsedMs <= TWO_HOURS_MS;

  return {
    cancelledWithinTwoHours,
    elapsedMinutes,

    cancellationWindow: isBusinessCancellation
      ? `${cancelledBy}-cancellation`
      : cancelledWithinTwoHours
      ? "within-2-hours"
      : "after-2-hours",

    refundEligible: cancelledWithinTwoHours,
  };
}

// --------------------------------------------------
// PAYMENT HELPERS
// --------------------------------------------------

function getRazorpayPaymentId(booking) {
  return (
    booking?.paymentId ||
    booking?.razorpayPaymentId ||
    booking?.payment?.paymentId ||
    booking?.payment?.razorpayPaymentId ||
    booking?.razorpay?.paymentId ||
    null
  );
}

function getRazorpayOrderId(booking) {
  return (
    booking?.razorpayOrderId ||
    booking?.orderId ||
    booking?.payment?.razorpayOrderId ||
    booking?.payment?.orderId ||
    null
  );
}

// --------------------------------------------------
// AUTHENTICATED ACCOUNT IDENTITY
// --------------------------------------------------

function getTokenIdentity(token) {
  const id = String(
    token.id ||
    token.sub ||
    token.userId ||
    ""
  ).trim();

  const email = String(token.email || "")
    .trim()
    .toLowerCase();

  return {
    id,
    values: getIdentifierValues(id),
    email,

    role: normalizeRole(
      token.role ||
      token.userRole ||
      token.accountType
    ),
  };
}

async function getTeamAccount(db, identity) {
  const clauses = [];

  if (identity.values.length) {
    clauses.push(
      ...buildFieldClauses(
        ["_id", "id"],
        identity.values
      )
    );
  }

  if (identity.email) {
    clauses.push(
      ...getEmailClauses(
        ["email", "userEmail"],
        identity.email
      )
    );
  }

  if (!clauses.length) return null;

  return db.collection("team").findOne({
    $or: clauses,
  });
}

// --------------------------------------------------
// BOOKING ACCESS
// --------------------------------------------------

async function getBookingAccess({ db, token }) {
  const identity = getTokenIdentity(token);

  if (!identity.id && !identity.email) {
    return {
      error: "Unable to identify your account.",
      status: 401,
    };
  }

  if (!identity.role) {
    return {
      error: "Your account role is not supported.",
      status: 403,
    };
  }

  const values = identity.values;
  const email = identity.email;

  let clauses = [];

  // CUSTOMER
  if (identity.role === "customer") {
    clauses = [
      ...buildFieldClauses(
        [
          "userId",
          "createdBy.id",
        ],
        values
      ),

      ...getEmailClauses(
        [
          "userEmail",
          "email",
          "createdBy.email",
        ],
        email
      ),
    ];
  }

  // DOCTOR / PROVIDER
  if (identity.role === "doctor") {
    clauses = [
      ...buildFieldClauses(
        [
          "providerId",
          "provider.id",
        ],
        values
      ),

      ...getEmailClauses(
        [
          "providerEmail",
        ],
        email
      ),
    ];
  }

  // OWNER
  if (identity.role === "owner") {
    clauses = [
      ...buildFieldClauses(
        [
          "ownerId",
          "ownerUserId",
        ],
        values
      ),

      ...getEmailClauses(
        [
          "ownerEmail",
        ],
        email
      ),
    ];
  }

  // STAFF
  if (identity.role === "staff") {
    const teamAccount = await getTeamAccount(
      db,
      identity
    );

    if (!teamAccount) {
      return {
        error: "Staff account not found.",
        status: 403,
      };
    }

    const assignedOwnerId =
      teamAccount.ownerId ||
      teamAccount.businessOwnerId ||
      teamAccount.assignedOwnerId ||
      null;

    const assignedOwnerValues =
      getIdentifierValues(assignedOwnerId);

    clauses = [
      ...buildFieldClauses(
        [
          "staffId",
          "createdBy.id",
        ],
        values
      ),

      ...buildFieldClauses(
        [
          "ownerId",
          "ownerUserId",
        ],
        assignedOwnerValues
      ),

      ...getEmailClauses(
        ["createdBy.email"],
        email
      ),
    ];
  }

  if (!clauses.length) {
    return {
      error: "Unable to verify booking ownership.",
      status: 403,
    };
  }

  return {
    identity,
    clauses,
    cancelledBy: identity.role,
  };
}

// --------------------------------------------------
// BOOKING IDENTIFIER
// --------------------------------------------------

function getIdentifierQuery(identifier) {
  const values = getIdentifierValues(identifier);

  return [
    { _id: { $in: values } },
    { id: { $in: values } },
    { bookingId: { $in: values } },
    { bookingReference: { $in: values } },
  ];
}

// --------------------------------------------------
// RAZORPAY CREDENTIALS
// --------------------------------------------------

function getRazorpayCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error(
      "Razorpay credentials are not configured."
    );
  }

  return {
    authorization:
      "Basic " +
      Buffer.from(
        `${keyId}:${keySecret}`
      ).toString("base64"),
  };
}

// --------------------------------------------------
// INITIATE RAZORPAY REFUND
// --------------------------------------------------

async function initiateRazorpayRefund(
  booking,
  now,
  reason
) {
  const paymentId = getRazorpayPaymentId(booking);

  const bookingPaymentStatus = String(
    booking.paymentStatus ||
    booking.payment?.status ||
    ""
  ).toLowerCase();

  const paidStatuses = [
    "paid",
    "captured",
    "success",
    "successful",
  ];

  if (
    !paymentId &&
    !paidStatuses.includes(bookingPaymentStatus)
  ) {
    return {
      refundStatus: "not-applicable",
      refundId: null,
      refundAmount: null,
      paymentStatus:
        bookingPaymentStatus || "unpaid",
    };
  }

  if (!paymentId) {
    throw new Error(
      "Payment was successful, but the Razorpay payment ID is missing."
    );
  }

  const credentials = getRazorpayCredentials();

  // VERIFY PAYMENT
  const paymentResponse = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(
      paymentId
    )}`,
    {
      method: "GET",
      headers: {
        Authorization: credentials.authorization,
      },
      cache: "no-store",
    }
  );

  const paymentData = await paymentResponse.json();

  if (!paymentResponse.ok) {
    console.error(
      "Razorpay payment verification failed:",
      paymentData
    );

    throw new Error(
      paymentData.error?.description ||
      "Unable to verify payment with Razorpay."
    );
  }

  if (paymentData.status !== "captured") {
    return {
      refundStatus: "not-applicable",
      refundId: null,
      refundAmount: null,
      paymentStatus: paymentData.status,
    };
  }

  // CREATE FULL REFUND
  const refundResponse = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(
      paymentId
    )}/refund`,
    {
      method: "POST",
      headers: {
        Authorization: credentials.authorization,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        notes: {
          reason: reason.slice(0, 200),

          bookingReference: String(
            booking.bookingReference ||
            booking.bookingId ||
            booking._id ||
            ""
          ),

          requestedAt: now.toISOString(),
        },
      }),
      cache: "no-store",
    }
  );

  const refundData = await refundResponse.json();

  if (!refundResponse.ok) {
    console.error(
      "Razorpay refund failed:",
      refundData
    );

    throw new Error(
      refundData.error?.description ||
      "Unable to initiate refund."
    );
  }

  if (!refundData.id) {
    throw new Error(
      "Razorpay did not return a refund ID."
    );
  }

  return {
    refundStatus: refundData.status || "pending",
    refundId: refundData.id,

    refundAmount:
      typeof refundData.amount === "number"
        ? refundData.amount
        : paymentData.amount,

    paymentStatus:
      refundData.status === "processed"
        ? "refunded"
        : "refund-pending",

    refundInitiatedAt: now,
    refundExpectedDays: "3-4 working days",
  };
}

// --------------------------------------------------
// CREATE REFUND RECORD
// CUSTOMER + USER + PROVIDER STRUCTURE
// --------------------------------------------------

function createRefundRecord({
  booking,
  refund,
  now,
  cancellationReason,
  cancelledBy,
}) {
  const customer = booking.customer || {};

  const paymentId = getRazorpayPaymentId(booking);
  const orderId = getRazorpayOrderId(booking);

  return {
    refundId: refund.refundId,
    refundStatus: refund.refundStatus,
    refundAmount: refund.refundAmount,
    currency: booking.currency || "INR",

    refundInitiatedAt:
      refund.refundInitiatedAt || now,

    refundExpectedDays:
      refund.refundExpectedDays || null,

    // USER ACCOUNT INFORMATION
    userId: String(booking.userId || ""),

    user: {
      id: String(
        booking.userId ||
        booking.createdBy?.id ||
        ""
      ),

      name:
        booking.userName ||
        booking.createdBy?.name ||
        null,

      email:
        booking.userEmail ||
        booking.createdBy?.email ||
        null,
    },

    userName:
      booking.userName ||
      booking.createdBy?.name ||
      null,

    userEmail:
      booking.userEmail ||
      booking.createdBy?.email ||
      null,

    // CUSTOMER INFORMATION
    customer: {
      name:
        customer.name ||
        booking.customerName ||
        booking.userName ||
        null,

      phone:
        customer.phone ||
        booking.customerPhone ||
        null,

      bookingFor:
        customer.bookingFor ||
        booking.bookingFor ||
        null,

      age:
        customer.age ??
        booking.customerAge ??
        null,

      gender:
        customer.gender ||
        booking.customerGender ||
        null,
    },

    customerName:
      customer.name ||
      booking.customerName ||
      booking.userName ||
      null,

    customerPhone:
      customer.phone ||
      booking.customerPhone ||
      null,

    // BOOKING INFORMATION
    bookingId: String(booking._id || ""),

    bookingReference:
      booking.bookingReference || null,

    token: booking.token || null,

    category: booking.category || null,
    collection: booking.collection || null,

    // BUSINESS INFORMATION
    ownerId: booking.ownerId || null,
    ownerName: booking.ownerName || null,
    ownerEmail: booking.ownerEmail || null,

    businessId: booking.businessId || null,
    businessName: booking.businessName || null,
    address: booking.address || null,

    // PROVIDER INFORMATION
    providerId: booking.providerId || null,
    providerName: booking.providerName || null,

    // SERVICE INFORMATION
    serviceName: booking.serviceName || null,
    duration: booking.duration || null,

    // APPOINTMENT INFORMATION
    appointment: {
      date: booking.date || null,
      time: booking.time || null,
      slot: booking.slot || null,
    },

    priority: booking.priority || "normal",
    bookingType: booking.bookingType || null,

    // PAYMENT INFORMATION
    paymentId,
    razorpayPaymentId: paymentId,
    razorpayOrderId: orderId,

    originalPaymentAmount:
      booking.amount ??
      booking.payment?.amount ??
      null,

    paymentStatus: refund.paymentStatus,

    // CANCELLATION INFORMATION
    cancelledBy,
    cancellationReason,

    createdAt: now,
    updatedAt: now,
  };
}

// --------------------------------------------------
// SAVE REFUND RECORD
// --------------------------------------------------

async function persistRefundRecords({
  db,
  booking,
  refund,
  now,
  cancellationReason,
  cancelledBy,
}) {
  if (
    refund.refundStatus === "not-applicable" ||
    !refund.refundId
  ) {
    return;
  }

  const refundRecord = createRefundRecord({
    booking,
    refund,
    now,
    cancellationReason,
    cancelledBy,
  });

  const { createdAt, ...refundFields } = refundRecord;

  // REFUNDS COLLECTION
  await db.collection("refunds").updateOne(
    {
      refundId: refund.refundId,
    },
    {
      $set: {
        ...refundFields,
        updatedAt: now,
      },

      $setOnInsert: {
        createdAt,
      },
    },
    {
      upsert: true,
    }
  );

  // PAYMENT RECORD SYNCHRONIZATION
  const paymentConditions = [];

  const paymentId = getRazorpayPaymentId(booking);
  const orderId = getRazorpayOrderId(booking);

  if (paymentId) {
    paymentConditions.push(
      { paymentId },
      { razorpayPaymentId: paymentId }
    );
  }

  if (orderId) {
    paymentConditions.push(
      { orderId },
      { razorpayOrderId: orderId }
    );
  }

  if (booking.bookingReference) {
    paymentConditions.push({
      bookingReference: booking.bookingReference,
    });
  }

  if (!paymentConditions.length) return;

  const paymentQuery = {
    $or: paymentConditions,
  };

  const updatePayment = {
    $set: {
      paymentStatus: refund.paymentStatus,
      status: refund.paymentStatus,

      refundStatus: refund.refundStatus,
      refundId: refund.refundId,
      refundAmount: refund.refundAmount,

      refundInitiatedAt:
        refund.refundInitiatedAt || now,

      refundExpectedDays:
        refund.refundExpectedDays || null,

      updatedAt: now,
    },
  };

  await Promise.all([
    db.collection("paymentOrders").updateMany(
      paymentQuery,
      updatePayment
    ),

    db.collection("paymentRecord").updateMany(
      paymentQuery,
      updatePayment
    ),
  ]);
}

// --------------------------------------------------
// SUCCESS RESPONSE
// --------------------------------------------------

function successResponse(
  bookingId,
  refund,
  cancellationInfo,
  now
) {
  let message;

  if (refund.refundId) {
    message =
      "Booking cancelled and refund initiated successfully.";
  } else if (
    !cancellationInfo.cancelledWithinTwoHours
  ) {
    message =
      "Booking cancelled successfully. It was cancelled after 2 hours, so no refund is applicable.";
  } else {
    message =
      "Booking cancelled successfully. No refund was applicable.";
  }

  return NextResponse.json(
    {
      success: true,
      message,

      bookingId,
      status: "cancelled",
      cancelledAt: now,

      cancelledWithinTwoHours:
        cancellationInfo.cancelledWithinTwoHours,

      elapsedMinutes:
        cancellationInfo.elapsedMinutes,

      cancellationWindow:
        cancellationInfo.cancellationWindow,

      refundEligible:
        cancellationInfo.refundEligible,

      refundStatus: refund.refundStatus,
      refundId: refund.refundId,
      refundAmount: refund.refundAmount,

      refundInitiatedAt:
        refund.refundInitiatedAt || null,

      refundExpectedDays:
        refund.refundExpectedDays || null,

      paymentStatus: refund.paymentStatus,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}

// --------------------------------------------------
// CANCEL BOOKING
// --------------------------------------------------

async function cancelDedicatedBooking({
  db,
  bookings,
  booking,
  ownerClauses,
  cancelledBy,
  cancellationReason,
  now,
}) {
  if (!isCancellable(booking.status)) {
    return jsonError(
      "This booking can no longer be cancelled.",
      409
    );
  }

  const createdAt = getCreatedAt(booking);

  if (!createdAt) {
    return jsonError(
      "Booking creation time is missing or invalid.",
      409
    );
  }

  let cancellationInfo;

  try {
    cancellationInfo = getCancellationInfo(
      createdAt,
      now,
      cancelledBy
    );
  } catch (error) {
    return jsonError(error.message, 409);
  }

  const bookingId = String(booking._id);

  // ATOMICALLY CLAIM BOOKING
  const claim = await bookings.updateOne(
    {
      _id: booking._id,

      $and: [
        { $or: ownerClauses },
        { status: booking.status },
        { createdAt: booking.createdAt },
      ],
    },
    {
      $set: {
        status: "cancellation-processing",
        cancellationProcessingAt: now,
      },
    }
  );

  if (claim.modifiedCount !== 1) {
    return jsonError(
      "This booking is already being processed or has changed. Please refresh.",
      409
    );
  }

  let refund = null;

  try {
    // REFUND ELIGIBILITY
    if (cancellationInfo.refundEligible) {
      refund = await initiateRazorpayRefund(
        booking,
        now,
        cancellationReason
      );
    } else {
      refund = {
        refundStatus: "not-eligible",
        refundId: null,
        refundAmount: null,

        paymentStatus:
          booking.paymentStatus ||
          booking.payment?.status ||
          "unknown",
      };
    }

    // SAVE REFUND RECORDS
    await persistRefundRecords({
      db,
      booking,
      refund,
      now,
      cancellationReason,
      cancelledBy,
    });

    // FINALIZE BOOKING
    const result = await bookings.updateOne(
      {
        _id: booking._id,
        status: "cancellation-processing",
      },
      {
        $set: {
          status: "cancelled",

          cancelledBy,
          cancellationReason,
          cancelledAt: now,
          updatedAt: now,

          cancelledWithinTwoHours:
            cancellationInfo.cancelledWithinTwoHours,

          elapsedMinutes:
            cancellationInfo.elapsedMinutes,

          cancellationWindow:
            cancellationInfo.cancellationWindow,

          refundEligible:
            cancellationInfo.refundEligible,

          paymentStatus: refund.paymentStatus,

          refundStatus: refund.refundStatus,
          refundId: refund.refundId,
          refundAmount: refund.refundAmount,

          refundInitiatedAt:
            refund.refundInitiatedAt || null,

          refundExpectedDays:
            refund.refundExpectedDays || null,
        },

        $unset: {
          cancellationProcessingAt: "",
        },
      }
    );

    if (result.modifiedCount !== 1) {
      console.error(
        "Refund initiated but booking finalization failed:",
        bookingId,
        refund.refundId
      );

      return jsonError(
        "Refund was initiated, but booking status could not be updated. Contact support with booking reference " +
          (booking.bookingReference || bookingId),
        500
      );
    }

    return successResponse(
      bookingId,
      refund,
      cancellationInfo,
      now
    );
  } catch (error) {
    // Restore only if no refund was created.
    if (!refund?.refundId) {
      await bookings.updateOne(
        {
          _id: booking._id,
          status: "cancellation-processing",
        },
        {
          $set: {
            status: booking.status,
          },

          $unset: {
            cancellationProcessingAt: "",
          },
        }
      );
    } else {
      // Keep processing state if a refund exists.
      // Manual/webhook reconciliation is required.
      console.error(
        "Refund exists but cancellation needs reconciliation:",
        {
          bookingId,
          refundId: refund.refundId,
          error: error.message,
        }
      );
    }

    throw error;
  }
}

// --------------------------------------------------
// POST /api/my-bookings/cancel
// --------------------------------------------------

export async function POST(request) {
  try {
    // AUTHENTICATION
    const secret =
      process.env.AUTH_SECRET ||
      process.env.NEXTAUTH_SECRET;

    if (!secret) {
      return jsonError(
        "Authentication configuration is missing.",
        500
      );
    }

    const token = await getToken({
      req: request,
      secret,
    });

    if (!token) {
      return jsonError(
        "Please log in to cancel your booking.",
        401
      );
    }

    // REQUEST BODY
    const body = await request.json().catch(() => ({}));

    const bookingId = String(
      body.bookingId ||
      body.id ||
      body._id ||
      ""
    ).trim();

    if (!bookingId || bookingId.length > 200) {
      return jsonError(
        "A valid booking ID is required.",
        400
      );
    }

    // Never trust body.cancelledBy.
    // The authenticated token determines the role.
    const rawReason = String(
      body.cancellationReason || ""
    ).trim();

    const cancellationReason = (
      rawReason ||
      "Cancelled by authenticated account"
    ).slice(0, 500);

    // DATABASE
    const client = await clientPromise;

    const db = client.db(
      process.env.MONGODB || "rahul"
    );

    const bookings = db.collection("bookings");
    const now = new Date();

    // VERIFY ACCOUNT ACCESS
    const access = await getBookingAccess({
      db,
      token,
    });

    if (access.error) {
      return jsonError(
        access.error,
        access.status
      );
    }

    // FIND BOOKING
    const booking = await bookings.findOne({
      $and: [
        {
          $or: access.clauses,
        },

        {
          $or: getIdentifierQuery(bookingId),
        },
      ],
    });

    if (!booking) {
      return jsonError(
        "Booking not found, or you do not have permission to cancel it.",
        404
      );
    }

    // VALIDATE CATEGORY
    const category = normalizeStatus(booking.category);

    if (!CATEGORY_COLLECTIONS[category]) {
      return jsonError(
        "This booking has an unsupported business category.",
        409
      );
    }

    // CANCEL
    return await cancelDedicatedBooking({
      db,
      bookings,
      booking,

      ownerClauses: access.clauses,

      cancelledBy: access.cancelledBy,

      cancellationReason,

      now,
    });
  } catch (error) {
    console.error(
      "POST /api/my-bookings/cancel error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          error?.message ||
          "Failed to cancel booking.",
      },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  }
}
