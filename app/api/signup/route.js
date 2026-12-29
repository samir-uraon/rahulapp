
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";

import clientPromise from "@/lib/mongodb";
import transporter from "@/lib/mailer";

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

function escapeHtml(value = "") {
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

function generateOTP() {
  return crypto.randomInt(100000, 1000000).toString();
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

async function sendOTPEmail({ email, name, otp }) {
  if (!email) {
    throw new Error("Email address is missing.");
  }

  const safeName = escapeHtml(name);
  const safeOTP = escapeHtml(otp);

  await transporter.sendMail({
    from: process.env.EMAIL_USER
      ? `Zeriy <${process.env.EMAIL_USER}>`
      : undefined,

    to: email,

    subject: "Verify your ZERIY account",

    text: `Hello ${name}, your ZERIY verification OTP is ${otp}. It expires in ${OTP_EXPIRY_MINUTES} minutes.`,

    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:30px;border:1px solid #e5e7eb;border-radius:12px;">

        <h2 style="color:#4f46e5;">Welcome to ZERIY!</h2>

        <p>Hello ${safeName},</p>

        <p>
          Use the following OTP to verify your ZERIY account.
        </p>

        <div style="background:#eef2ff;padding:20px;text-align:center;border-radius:10px;margin:25px 0;">
          <h1 style="letter-spacing:8px;color:#4338ca;margin:0;">
            ${safeOTP}
          </h1>
        </div>

        <p>
          This OTP expires in
          <strong>${OTP_EXPIRY_MINUTES} minutes</strong>.
        </p>

        <p style="color:#64748b;font-size:13px;">
          If you did not request this verification, you can ignore this email.
        </p>

        <hr style="border:none;border-top:1px solid #e5e7eb;margin:25px 0;" />

        <p style="color:#64748b;font-size:12px;">
          ZERIY – Made Simpler &amp; Much Faster
        </p>

      </div>
    `,
  });
}

// ==========================================
// SEND OTP USING SELECTED METHOD
// ==========================================

async function sendSignupOTP({
  deliveryMethod,
  email,
  phone,
  name,
  otp,
}) {
  if (deliveryMethod === "sms") {
    return await sendSecureOtp(phone, otp);
  }

  if (deliveryMethod === "email") {
    return await sendOTPEmail({
      email,
      name,
      otp,
    });
  }

  throw new Error("Invalid OTP delivery method.");
}

// ==========================================
// POST - SIGNUP
// ==========================================

export async function POST(request) {
  let createdUserId = null;

  try {
    const body = await request.json();

    let {
      name,
      email,
      phone,
      password,
      deliveryMethod,
    } = body || {};

    // ==========================================
    // NORMALIZE INPUTS
    // ==========================================

    name = String(name || "").trim();
    email = normalizeEmail(email);
    phone = normalizePhone(phone);
    password = String(password || "");

    deliveryMethod = String(deliveryMethod || "")
      .trim()
      .toLowerCase();

    // ==========================================
    // VALIDATION
    // ==========================================

    if (!name || !email || !phone || !password) {
      return NextResponse.json(
        {
          success: false,
          message: "All fields are required.",
        },
        { status: 400 }
      );
    }

    if (!["sms", "email"].includes(deliveryMethod)) {
      return NextResponse.json(
        {
          success: false,
          message: "Please select SMS or Email OTP delivery.",
        },
        { status: 400 }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        {
          success: false,
          message: "Please enter a valid email address.",
        },
        { status: 400 }
      );
    }

    if (!phone) {
      return NextResponse.json(
        {
          success: false,
          message: "Please enter a valid Indian mobile number.",
        },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        {
          success: false,
          message: "Password must contain at least 8 characters.",
        },
        { status: 400 }
      );
    }

    // ==========================================
    // DATABASE CONNECTION
    // ==========================================

    const client = await clientPromise;
    const db = client.db("rahul");

    const users = db.collection("users");

    // ==========================================
    // INDEXES
    // ==========================================

    await users.createIndex(
      { email: 1 },
      { unique: true }
    );

    await users.createIndex(
      { phone: 1 },
      { unique: true }
    );

    await users.createIndex(
      { deleteAt: 1 },
      {
        name: "deleteAt_1",
        expireAfterSeconds: 0,
      }
    );

    // ==========================================
    // CHECK EXISTING ACCOUNT
    // ==========================================

    const existingUser = await users.findOne({
      $or: [
        { email },
        { phone },
      ],
    });

    // ==========================================
    // EXISTING USER FOUND
    // ==========================================

    if (existingUser) {
      // Already verified account
      if (existingUser.isVerified === true) {
        return NextResponse.json(
          {
            success: false,
            message:
              "An account with this email or mobile number already exists. Please login.",
          },
          { status: 409 }
        );
      }

      // Make sure both submitted details belong
      // to the same unverified account.
      const existingEmail = normalizeEmail(existingUser.email);
      const existingPhone = normalizePhone(existingUser.phone);

      if (
        existingEmail !== email ||
        existingPhone !== phone
      ) {
        return NextResponse.json(
          {
            success: false,
            message:
              "This email or mobile number is already associated with another account.",
          },
          { status: 409 }
        );
      }

      const now = new Date();

      const otpStillValid =
        existingUser.otpExpiresAt &&
        new Date(existingUser.otpExpiresAt) > now;

      if (otpStillValid) {
        // ==========================================
        // RESEND OTP TO SELECTED METHOD
        // ==========================================

        const otp = generateOTP();
        const hashedOTP = await bcrypt.hash(otp, 10);
        const hashedPassword = await bcrypt.hash(password, 12);

        const otpExpiresAt = new Date(
          Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000
        );

        const oldValues = {
          otp: existingUser.otp,
          otpExpiresAt: existingUser.otpExpiresAt,
          deleteAt: existingUser.deleteAt,
          deliveryMethod: existingUser.deliveryMethod,
          password: existingUser.password,
          name: existingUser.name,
        };

        await users.updateOne(
          {
            _id: existingUser._id,
            isVerified: false,
          },
          {
            $set: {
              name,
              password: hashedPassword,
              otp: hashedOTP,
              otpExpiresAt,
              deleteAt: otpExpiresAt,
              deliveryMethod,
            },
          }
        );

        try {
          await sendSignupOTP({
            deliveryMethod,
            email,
            phone,
            name,
            otp,
          });
        } catch (deliveryError) {
          // Restore previous OTP and account values
          // if delivery fails.

          await users.updateOne(
            {
              _id: existingUser._id,
              isVerified: false,
            },
            {
              $set: oldValues,
            }
          );

          throw deliveryError;
        }

        return NextResponse.json(
          {
            success: true,
            requiresVerification: true,
            userId: existingUser._id.toString(),
            deliveryMethod,
            message:
              deliveryMethod === "sms"
                ? "A new verification OTP has been sent to your mobile number."
                : "A new verification OTP has been sent to your email address.",
            expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
          },
          { status: 200 }
        );
      }

      // ==========================================
      // EXPIRED OTP - DELETE OLD UNVERIFIED ACCOUNT
      // ==========================================

      await users.deleteOne({
        _id: existingUser._id,
        isVerified: false,
      });
    }

    // ==========================================
    // CREATE NEW ACCOUNT
    // ==========================================

    const hashedPassword = await bcrypt.hash(password, 12);

    const otp = generateOTP();
    const hashedOTP = await bcrypt.hash(otp, 10);

    const now = new Date();

    const otpExpiresAt = new Date(
      now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000
    );

    const newUser = {
      name,
      email,
      phone,
      password: hashedPassword,

      role: "user",

      isVerified: false,

      otp: hashedOTP,
      otpExpiresAt,
      deleteAt: otpExpiresAt,

      deliveryMethod,

      createdAt: now,
    };

    const result = await users.insertOne(newUser);

    createdUserId = result.insertedId;

    // ==========================================
    // SEND OTP USING SELECTED METHOD
    // ==========================================

    try {
      await sendSignupOTP({
        deliveryMethod,
        email,
        phone,
        name,
        otp,
      });
    } catch (deliveryError) {
      console.error(
        `${deliveryMethod.toUpperCase()} signup OTP delivery failed:`,
        deliveryError
      );

      // Remove newly created account if delivery fails.
      await users.deleteOne({
        _id: result.insertedId,
        isVerified: false,
      });

      createdUserId = null;

      return NextResponse.json(
        {
          success: false,
          message:
            deliveryMethod === "sms"
              ? "Unable to send SMS OTP. Please try again later."
              : "Unable to send email OTP. Please try again later.",
        },
        { status: 500 }
      );
    }

    createdUserId = null;

    // ==========================================
    // SUCCESS
    // ==========================================

    return NextResponse.json(
      {
        success: true,
        requiresVerification: true,
        userId: result.insertedId.toString(),
        deliveryMethod,
        message:
          deliveryMethod === "sms"
            ? "Registration successful. SMS OTP sent successfully."
            : "Registration successful. Email OTP sent successfully.",
        expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
      },
      { status: 201 }
    );

  } catch (error) {
    console.error("Signup API error:", error);

    // ==========================================
    // CLEANUP
    // ==========================================

    if (createdUserId) {
      try {
        const client = await clientPromise;
        const db = client.db("rahul");

        await db.collection("users").deleteOne({
          _id: createdUserId,
          isVerified: false,
        });
      } catch (cleanupError) {
        console.error("Signup cleanup error:", cleanupError);
      }
    }

    if (error?.code === 11000) {
      return NextResponse.json(
        {
          success: false,
          message:
            "This email or mobile number is already registered.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        message:
          "Something went wrong. Please try again later.",
      },
      { status: 500 }
    );
  }
}
