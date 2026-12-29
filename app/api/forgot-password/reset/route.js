
import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

function hash(value) {
  return crypto
    .createHash("sha256")
    .update(value)
    .digest("hex");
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
    const body = await request.json().catch(() => null);

    const identifier = normalizeIdentifier(body?.identifier);
    const resetToken = String(body?.resetToken || "").trim();
    const newPassword = String(body?.newPassword || "");
    const deliveryMethod = String(
      body?.deliveryMethod || ""
    ).toLowerCase();

    // Validate required fields.
    if (!identifier || !resetToken || !newPassword) {
      return NextResponse.json(
        {
          error:
            "Identifier, reset token, and new password are required.",
        },
        { status: 400 }
      );
    }

    if (!["sms", "email"].includes(deliveryMethod)) {
      return NextResponse.json(
        {
          error: "Invalid password reset method.",
        },
        { status: 400 }
      );
    }

    if (
      (deliveryMethod === "email" && !identifier.includes("@")) ||
      (deliveryMethod === "sms" && identifier.includes("@"))
    ) {
      return NextResponse.json(
        {
          error: "Identifier does not match the selected method.",
        },
        { status: 400 }
      );
    }

    // Validate reset token format.
    if (!/^[a-f0-9]{64}$/i.test(resetToken)) {
      return NextResponse.json(
        {
          error:
            "Invalid or expired password reset session. Please start again.",
        },
        { status: 400 }
      );
    }

    // Validate password.
    if (
      newPassword.length < MIN_PASSWORD_LENGTH ||
      newPassword.length > MAX_PASSWORD_LENGTH ||
      !/[A-Za-z]/.test(newPassword) ||
      !/\d/.test(newPassword)
    ) {
      return NextResponse.json(
        {
          error:
            "Password must be 8–128 characters and include at least one letter and one number.",
        },
        { status: 400 }
      );
    }

    const client = await clientPromise;
    const db = client.db(process.env.MONGODB);

    const users = db.collection("users");
    const tokens = db.collection("passwordResetOTPs");

    // Only verified accounts can reset their passwords.
    const user = await users.findOne({
      ...userQuery(identifier),
      isVerified: true,
    });

    if (!user) {
      return NextResponse.json(
        {
          error: "Invalid or expired password reset session.",
        },
        { status: 400 }
      );
    }

    const now = new Date();
    const resetTokenHash = hash(resetToken);

    // Prepare password hash before consuming the reset token.
    const passwordHash = await bcrypt.hash(newPassword, 12);

    // Atomically consume the matching reset session.
    // Identifier and delivery method must match the verified OTP.
    const resetRecord = await tokens.findOneAndDelete({
      userId: user._id,
      identifier,
      method: deliveryMethod,
      verified: true,
      resetTokenHash,
      resetExpiresAt: { $gt: now },
    });

    if (!resetRecord) {
      return NextResponse.json(
        {
          error:
            "Your password reset session is invalid or expired. Please start again.",
        },
        { status: 400 }
      );
    }

    // Update password only for a verified account.
    const updateResult = await users.updateOne(
      {
        _id: user._id,
        isVerified: true,
      },
      {
        $set: {
          password: passwordHash,
          passwordUpdatedAt: new Date(),
        },
      }
    );

    if (updateResult.matchedCount !== 1) {
      console.error(
        "Password reset user update failed:",
        user._id.toString()
      );

      return NextResponse.json(
        {
          error:
            "Unable to update your password. Please start the reset process again.",
        },
        { status: 500 }
      );
    }

    // Invalidate all other password reset sessions.
    await tokens.deleteMany({
      userId: user._id,
    });

    return NextResponse.json({
      success: true,
      message: "Password reset successfully. You can now log in.",
    });
  } catch (error) {
    console.error("Reset password error:", error);

    return NextResponse.json(
      {
        error:
          "Unable to reset password right now. Please try again later.",
      },
      { status: 500 }
    );
  }
}
