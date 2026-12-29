
import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import crypto from "node:crypto";

const hash = (value) =>
  crypto.createHash("sha256").update(value).digest("hex");

function safeEqual(a, b) {
  if (
    typeof a !== "string" ||
    typeof b !== "string" ||
    !/^[a-f0-9]{64}$/i.test(a) ||
    !/^[a-f0-9]{64}$/i.test(b)
  ) {
    return false;
  }

  return crypto.timingSafeEqual(
    Buffer.from(a, "hex"),
    Buffer.from(b, "hex")
  );
}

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

function normalizeIdentifier(value) {
  const input = String(value || "").trim();

  if (input.includes("@")) {
    return normalizeEmail(input);
  }

  return normalizePhone(input);
}

function userQuery(identifier) {
  if (identifier.includes("@")) {
    return { email: identifier };
  }

  return {
    $or: [
      { phone: identifier },
      { mobile: identifier },
      { phone: `+91${identifier}` },
      { mobile: `+91${identifier}` },
      { phone: `91${identifier}` },
      { mobile: `91${identifier}` },
    ],
  };
}

export async function POST(request) {
  try {
    const body = await request.json();

    const identifier = normalizeIdentifier(body?.identifier);
    const otp = String(body?.otp || "").trim();
    const deliveryMethod = String(
      body?.deliveryMethod || ""
    ).toLowerCase();

    if (
      !identifier ||
      !/^\d{6}$/.test(otp) ||
      !["sms", "email"].includes(deliveryMethod)
    ) {
      return NextResponse.json(
        {
          error: "Enter a valid email/mobile number, delivery method and 6-digit OTP.",
        },
        { status: 400 }
      );
    }

    if (
      deliveryMethod === "email" &&
      !identifier.includes("@")
    ) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    if (
      deliveryMethod === "sms" &&
      identifier.includes("@")
    ) {
      return NextResponse.json(
        { error: "Please enter a valid mobile number." },
        { status: 400 }
      );
    }

    const client = await clientPromise;
    const db = client.db(process.env.MONGODB);

    const users = db.collection("users");
    const tokens = db.collection("passwordResetOTPs");

    const user = await users.findOne({
      ...userQuery(identifier),
      isVerified: true,
    });

    if (!user) {
      return NextResponse.json(
        {
          error: "Invalid or expired OTP. Request a new OTP.",
        },
        { status: 400 }
      );
    }

    const record = await tokens.findOne({
      userId: user._id,
    });

    if (!record) {
      return NextResponse.json(
        {
          error: "Invalid or expired OTP. Request a new OTP.",
        },
        { status: 400 }
      );
    }

    // Ensure the OTP belongs to this exact identifier and method.
    const storedIdentifier = normalizeIdentifier(
      record.identifier
    );

    if (
      storedIdentifier !== identifier ||
      record.method !== deliveryMethod
    ) {
      return NextResponse.json(
        {
          error: "Invalid or expired OTP. Request a new OTP.",
        },
        { status: 400 }
      );
    }

    if (
      !record.otpHash ||
      record.verified === true ||
      !record.expiresAt ||
      new Date(record.expiresAt).getTime() <= Date.now()
    ) {
      return NextResponse.json(
        {
          error: "OTP has expired or is invalid. Request a new OTP.",
        },
        { status: 400 }
      );
    }

    const attempts = Number(record.attempts || 0);

    if (attempts >= 5) {
      await tokens.deleteOne({
        _id: record._id,
        verified: { $ne: true },
      });

      return NextResponse.json(
        {
          error: "Too many incorrect attempts. Request a new OTP.",
        },
        { status: 429 }
      );
    }

    // Atomically consume one verification attempt.
    const attemptUpdate = await tokens.updateOne(
      {
        _id: record._id,
        userId: user._id,
        method: deliveryMethod,
        identifier: record.identifier,
        otpHash: record.otpHash,
        verified: { $ne: true },
        attempts: attempts,
        expiresAt: { $gt: new Date() },
      },
      {
        $inc: { attempts: 1 },
      }
    );

    if (attemptUpdate.modifiedCount !== 1) {
      return NextResponse.json(
        {
          error: "OTP request changed. Please request a new OTP.",
        },
        { status: 409 }
      );
    }

    // Verify OTP.
    if (!safeEqual(record.otpHash, hash(otp))) {
      const attemptsLeft = Math.max(
        0,
        5 - (attempts + 1)
      );

      if (attemptsLeft === 0) {
        await tokens.deleteOne({
          _id: record._id,
          verified: { $ne: true },
        });
      }

      return NextResponse.json(
        {
          error:
            attemptsLeft > 0
              ? `Incorrect OTP. ${attemptsLeft} attempt(s) remaining.`
              : "Too many incorrect attempts. Request a new OTP.",
          attemptsLeft,
        },
        { status: attemptsLeft > 0 ? 400 : 429 }
      );
    }

    // Generate a separate password-reset token.
    const resetToken = crypto.randomBytes(32).toString("hex");
    const resetExpiresAt = new Date(
      Date.now() + 10 * 60 * 1000
    );

    // Atomically mark OTP as verified and consume its hash.
    const update = await tokens.updateOne(
      {
        _id: record._id,
        userId: user._id,
        method: deliveryMethod,
        identifier: record.identifier,
        otpHash: record.otpHash,
        verified: { $ne: true },
        attempts: attempts + 1,
        expiresAt: { $gt: new Date() },
      },
      {
        $set: {
          verified: true,
          resetTokenHash: hash(resetToken),
          resetExpiresAt,
          verifiedAt: new Date(),
        },
        $unset: {
          otpHash: "",
        },
      }
    );

    if (update.modifiedCount !== 1) {
      return NextResponse.json(
        {
          error: "OTP could not be verified. Please try again.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "OTP verified successfully.",
      resetToken,
      expiresInSeconds: 600,
    });
  } catch (error) {
    console.error(
      "Verify password reset OTP error:",
      error
    );

    return NextResponse.json(
      {
        error: "Unable to verify OTP right now.",
      },
      { status: 500 }
    );
  }
}
