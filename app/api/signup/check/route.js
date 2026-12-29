
import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";

// ==========================================
// HELPERS
// ==========================================

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizePhone(value) {
  return String(value || "").replace(/\D/g, "");
}

// ==========================================
// POST - CHECK SIGNUP AVAILABILITY
// ==========================================

export async function POST(request) {
  try {
    const body = await request.json();

    const email = normalizeEmail(body.email);
    const phone = normalizePhone(body.phone);

    // ==========================================
    // VALIDATION
    // ==========================================

    if (!email || !phone) {
      return NextResponse.json(
        {
          success: false,
          message: "Email and mobile number are required.",
        },
        { status: 400 }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        {
          success: false,
          field: "email",
          message: "Please enter a valid email address.",
        },
        { status: 400 }
      );
    }

    if (!/^[6-9]\d{9}$/.test(phone)) {
      return NextResponse.json(
        {
          success: false,
          field: "phone",
          message: "Please enter a valid Indian mobile number.",
        },
        { status: 400 }
      );
    }

    // ==========================================
    // DATABASE
    // ==========================================

    const client = await clientPromise;
    const db = client.db(process.env.MONGODB);

    const users = db.collection("users");

    // ==========================================
    // CHECK VERIFIED EMAIL
    // ==========================================

    const existingEmail = await users.findOne({
      email,
      isVerified: true,
    });

    if (existingEmail) {
      return NextResponse.json(
        {
          success: false,
          field: "email",
          message:
            "This email address is already registered and verified. Please login.",
        },
        { status: 409 }
      );
    }

    // ==========================================
    // CHECK VERIFIED PHONE
    // ==========================================

    const existingPhone = await users.findOne({
      isVerified: true,
      $or: [
        { phone },
        { mobile: phone },
      ],
    });

    if (existingPhone) {
      return NextResponse.json(
        {
          success: false,
          field: "phone",
          message:
            "This mobile number is already registered and verified. Please use another number.",
        },
        { status: 409 }
      );
    }

    // ==========================================
    // AVAILABLE
    // ==========================================

    return NextResponse.json({
      success: true,
      message: "Email and mobile number are available.",
    });

  } catch (error) {
    console.error("Signup availability check error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to verify your details. Please try again.",
      },
      { status: 500 }
    );
  }
}
