
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import clientPromise from "@/lib/mongodb";

const OTP_EXPIRY_MINUTES = 15;

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizePhone(value) {
  let phone = String(value || "").replace(/\D/g, "");

  if (phone.length === 12 && phone.startsWith("91")) {
    phone = phone.slice(2);
  }

  return phone;
}

export async function POST(request) {
  try {
    const body = await request.json();

    const { identifier, deliveryMethod, otp } = body;

    if (!identifier || !deliveryMethod || !otp) {
      return NextResponse.json(
        {
          success: false,
          message: "Identifier, verification method and OTP are required.",
        },
        { status: 400 }
      );
    }

    if (!["email", "sms"].includes(deliveryMethod)) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid verification method.",
        },
        { status: 400 }
      );
    }

    const normalizedIdentifier =
      deliveryMethod === "email"
        ? normalizeEmail(identifier)
        : normalizePhone(identifier);

    if (
      deliveryMethod === "email" &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedIdentifier)
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid email address." },
        { status: 400 }
      );
    }

    if (
      deliveryMethod === "sms" &&
      !/^[6-9]\d{9}$/.test(normalizedIdentifier)
    ) {
      return NextResponse.json(
        { success: false, message: "Invalid mobile number." },
        { status: 400 }
      );
    }

    if (!/^\d{6}$/.test(String(otp))) {
      return NextResponse.json(
        { success: false, message: "Enter a valid 6-digit OTP." },
        { status: 400 }
      );
    }

    const client = await clientPromise;
    const db = client.db(process.env.MONGODB);
    const users = db.collection("users");

    // Find account using the selected verification method.
    const accountQuery =
      deliveryMethod === "email"
        ? {
            email: normalizedIdentifier,
          }
        : {
            $or: [
              { phone: normalizedIdentifier },
              { mobile: normalizedIdentifier },
              { mobileNumber: normalizedIdentifier },
              { phone: `+91${normalizedIdentifier}` },
              { mobile: `+91${normalizedIdentifier}` },
              { mobileNumber: `+91${normalizedIdentifier}` },
              { phone: `91${normalizedIdentifier}` },
              { mobile: `91${normalizedIdentifier}` },
              { mobileNumber: `91${normalizedIdentifier}` },
            ],
          };

    const user = await users.findOne(accountQuery);

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          message: "User not found or account has expired.",
        },
        { status: 404 }
      );
    }

    // Check whether this particular destination is already verified.
    const alreadyVerified =
      deliveryMethod === "email"
        ? user.emailVerified === true
        : user.phoneVerified === true;

    if (alreadyVerified) {
      return NextResponse.json(
        {
          success: false,
          message:
            deliveryMethod === "email"
              ? "Email is already verified."
              : "Mobile number is already verified.",
        },
        { status: 400 }
      );
    }

    if (!user.otp || !user.otpExpiresAt) {
      return NextResponse.json(
        {
          success: false,
          message: "OTP not found. Please request a new OTP.",
        },
        { status: 400 }
      );
    }

    // Verify OTP delivery method if saved during OTP generation.
    if (
      user.otpDeliveryMethod &&
      user.otpDeliveryMethod !== deliveryMethod
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "OTP was sent using a different verification method.",
        },
        { status: 400 }
      );
    }

    const expiresAt = new Date(user.otpExpiresAt);

    if (
      Number.isNaN(expiresAt.getTime()) ||
      Date.now() > expiresAt.getTime()
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "OTP has expired. Please request a new OTP.",
        },
        { status: 400 }
      );
    }

    const isValidOTP = await bcrypt.compare(
      String(otp),
      user.otp
    );

    if (!isValidOTP) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid OTP.",
        },
        { status: 400 }
      );
    }

    const now = new Date();

    const verificationFields =
      deliveryMethod === "email"
        ? {
            emailVerified: true,
            emailVerifiedAt: now,
          }
        : {
            phoneVerified: true,
            phoneVerifiedAt: now,
          };

    const updateResult = await users.updateOne(
      {
        _id: user._id,
        otp: user.otp,
        otpExpiresAt: user.otpExpiresAt,
        isVerified: { $ne: true },
      },
      {
        $set: {
          ...verificationFields,
          isVerified: true,
          verifiedAt: now,
        },
        $unset: {
          otp: "",
          otpExpiresAt: "",
          otpDeliveryMethod: "",
          deleteAt: "",
        },
      }
    );

    if (updateResult.modifiedCount !== 1) {
      return NextResponse.json(
        {
          success: false,
          message: "OTP verification failed. Please request a new OTP.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message:
          deliveryMethod === "email"
            ? "Email verified successfully."
            : "Mobile number verified successfully.",
        identifier: normalizedIdentifier,
        deliveryMethod,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("OTP verification error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Internal server error. Please try again.",
      },
      { status: 500 }
    );
  }
}
