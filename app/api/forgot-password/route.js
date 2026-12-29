
import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import transporter from "@/lib/mailer";
import crypto from "node:crypto";

const OTP_EXPIRY_MINUTES = 15;

// ==========================================
// HELPERS
// ==========================================

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizePhone(value) {
  let phone = String(value || "").replace(/\D/g, "");

  if (phone.startsWith("91") && phone.length === 12) {
    phone = phone.slice(2);
  }

  return /^[6-9]\d{9}$/.test(phone) ? phone : "";
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hashOtp(otp) {
  return crypto.createHash("sha256").update(otp).digest("hex");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[char];
  });
}

// ==========================================
// SECUREOTP SMS
// ==========================================

async function sendSecureOtp(phone, otp) {
  const apiKey = process.env.SECUREOTP_API_KEY;

  if (!apiKey) {
    throw new Error("SecureOTP API key is missing.");
  }

  const params = new URLSearchParams({
    API: apiKey,
    PHONE: phone,
    OTP: otp,
    APP: "Zeriy",
  });

  const response = await fetch(
    `https://api.secureotp.cc/?${params.toString()}`,
    {
      method: "GET",
      cache: "no-store",
    }
  );

  const responseText = await response.text();

  let result;

  try {
    result = JSON.parse(responseText);
  } catch {
    result = { message: responseText };
  }

  const status = String(result?.status || "").toUpperCase();

  if (
    !response.ok ||
    result?.success === false ||
    ["FAILED", "FAILURE", "ERROR"].includes(status)
  ) {
    throw new Error(
      result?.message || "SecureOTP failed to send the OTP."
    );
  }

  return result;
}

// ==========================================
// EMAIL OTP
// ==========================================

async function sendEmailOtp(user, otp) {
  if (!user.email) {
    throw new Error("Registered email address is missing.");
  }

  await transporter.sendMail({
    from: process.env.EMAIL_USER
      ? `Zeriy <${process.env.EMAIL_USER}>`
      : undefined,

    to: user.email,

    subject: "Your Zeriy Password Reset OTP",

    text: `Your Zeriy password reset OTP is ${otp}. It expires in ${OTP_EXPIRY_MINUTES} minutes. If you did not request this, ignore this email.`,

    html: `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:28px;color:#334155">

        <h2 style="color:#312e81">
          Reset your Zeriy password
        </h2>

        <p>Hello ${escapeHtml(user.name || "there")},</p>

        <p>Use this one-time password to reset your password:</p>

        <div style="margin:24px 0;padding:18px;background:#eef2ff;border-radius:12px;text-align:center">
          <span style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#4338ca">
            ${otp}
          </span>
        </div>

        <p>
          This OTP expires in
          <strong>${OTP_EXPIRY_MINUTES} minutes</strong>.
        </p>

        <p>
          If you did not request a password reset, you can safely ignore this email.
        </p>

        <hr style="border:0;border-top:1px solid #e2e8f0;margin:24px 0" />

        <p style="font-size:12px;color:#64748b">
          Zeriy — Made Simpler &amp; Much Faster
        </p>

      </div>
    `,
  });
}

// ==========================================
// FIND REGISTERED USER
// ==========================================

async function findRegisteredUser(users, identifier, method) {
  if (method === "email") {
    const user = await users.findOne({
      email: {
        $regex: `^${escapeRegex(identifier)}$`,
        $options: "i",
      },
      isVerified: true,
    });

    if (!user || normalizeEmail(user.email) !== identifier) {
      return null;
    }

    return user;
  }

  const phoneVariants = [
    identifier,
    `91${identifier}`,
    `+91${identifier}`,
  ];

  const user = await users.findOne({
    $or: [
      { phone: { $in: phoneVariants } },
      { mobile: { $in: phoneVariants } },
    ],
    isVerified: true,
  });

  if (!user) {
    return null;
  }

  const registeredPhones = [
    user.phone,
    user.mobile,
  ]
    .filter(Boolean)
    .map(normalizePhone)
    .filter(Boolean);

  if (!registeredPhones.includes(identifier)) {
    return null;
  }

  return user;
}

// ==========================================
// POST
// ==========================================

export async function POST(request) {
  let createdRecordId = null;

  try {
    const body = await request.json().catch(() => null);

    const identifier = String(body?.identifier || "").trim();

    const deliveryMethod = String(
      body?.deliveryMethod || "email"
    ).trim().toLowerCase();

    // ==========================================
    // VALIDATE INPUT
    // ==========================================

    if (!identifier) {
      return NextResponse.json(
        {
          success: false,
          error: "Email or mobile number is required.",
        },
        { status: 400 }
      );
    }

    if (!["sms", "email"].includes(deliveryMethod)) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid OTP delivery method.",
        },
        { status: 400 }
      );
    }

    let normalizedIdentifier;

    if (deliveryMethod === "email") {
      normalizedIdentifier = normalizeEmail(identifier);

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!emailRegex.test(normalizedIdentifier)) {
        return NextResponse.json(
          {
            success: false,
            error: "Please enter a valid email address.",
          },
          { status: 400 }
        );
      }
    } else {
      normalizedIdentifier = normalizePhone(identifier);

      if (!normalizedIdentifier) {
        return NextResponse.json(
          {
            success: false,
            error: "Please enter a valid 10-digit Indian mobile number.",
          },
          { status: 400 }
        );
      }
    }

    // ==========================================
    // DATABASE
    // ==========================================

    const client = await clientPromise;
    const db = client.db(process.env.MONGODB);

    const users = db.collection("users");
    const resetTokens = db.collection("passwordResetOTPs");

    // ==========================================
    // CHECK REGISTERED AND VERIFIED ACCOUNT
    // ==========================================

    const user = await findRegisteredUser(
      users,
      normalizedIdentifier,
      deliveryMethod
    );

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error:
            deliveryMethod === "sms"
              ? "This mobile number is not registered or verified."
              : "This email address is not registered or verified.",
        },
        { status: 404 }
      );
    }

    // ==========================================
    // GENERATE OTP
    // ==========================================

    const now = new Date();

    const otp = crypto.randomInt(100000, 1000000).toString();

    const otpHash = hashOtp(otp);

    const expiresAt = new Date(
      now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000
    );

    // ==========================================
    // REMOVE PREVIOUS RESET OTP
    // ==========================================

    await resetTokens.deleteMany({
      userId: user._id,
    });

    // ==========================================
    // SAVE NEW OTP HASH
    // ==========================================

    const insertResult = await resetTokens.insertOne({
      userId: user._id,
      method: deliveryMethod,
      identifier: normalizedIdentifier,
      otpHash,
      expiresAt,
      createdAt: now,
      attempts: 0,
      verified: false,
    });

    createdRecordId = insertResult.insertedId;

    // ==========================================
    // SEND OTP
    // ==========================================

    try {
      if (deliveryMethod === "sms") {
        await sendSecureOtp(normalizedIdentifier, otp);
      } else {
        await sendEmailOtp(user, otp);
      }
    } catch (deliveryError) {
      console.error(
        `${deliveryMethod.toUpperCase()} OTP delivery failed:`,
        deliveryError
      );

      await resetTokens.deleteOne({
        _id: createdRecordId,
        userId: user._id,
      });

      createdRecordId = null;

      return NextResponse.json(
        {
          success: false,
          error:
            deliveryMethod === "sms"
              ? "Unable to send SMS OTP. Please try again later."
              : "Unable to send email OTP. Please try again later.",
        },
        { status: 500 }
      );
    }

    // ==========================================
    // SUCCESS
    // ==========================================

    createdRecordId = null;

    return NextResponse.json({
      success: true,
      message:
        deliveryMethod === "sms"
          ? "SMS OTP sent successfully."
          : "Email OTP sent successfully.",
      expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
    });

  } catch (error) {
    console.error("Forgot password error:", error);

    // ==========================================
    // CLEANUP
    // ==========================================

    if (createdRecordId) {
      try {
        const client = await clientPromise;
        const db = client.db(process.env.MONGODB);

        await db.collection("passwordResetOTPs").deleteOne({
          _id: createdRecordId,
        });
      } catch (cleanupError) {
        console.error("OTP cleanup error:", cleanupError);
      }
    }

    return NextResponse.json(
      {
        success: false,
        error: "Failed to process the password reset request.",
      },
      { status: 500 }
    );
  }
}
