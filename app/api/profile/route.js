
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { ObjectId } from "mongodb";
import { Readable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";

import clientPromise from "@/lib/mongodb";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";

// ==========================================
// CONFIGURATION
// ==========================================

const DB_NAME = "rahul";
const COLLECTION_NAME = "users";

const MAX_IMAGE_SIZE = 2 * 1024 * 1024;

const ALLOWED_LOCATION_TYPES = [
  "current",
  "search",
  "manual",
];

const MIME_TYPES = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

// ==========================================
// CLOUDINARY CONFIGURATION
// ==========================================

function configureCloudinary() {
  const {
    CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET,
  } = process.env;

  if (
    !CLOUDINARY_CLOUD_NAME ||
    !CLOUDINARY_API_KEY ||
    !CLOUDINARY_API_SECRET
  ) {
    throw new Error("Cloudinary environment variables are missing.");
  }

  cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
    secure: true,
  });
}

// ==========================================
// RESPONSE HELPERS
// ==========================================

function errorResponse(message, status = 400) {
  return NextResponse.json(
    {
      success: false,
      message,
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}

function successResponse(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    },
  });
}

// ==========================================
// AUTHENTICATED USER
// ==========================================

async function getAuthenticatedUser() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.email) {
    return {
      error: "Unauthorized",
      status: 401,
    };
  }

  return {
    email: session.user.email.toLowerCase(),
  };
}

// ==========================================
// DATABASE
// ==========================================

async function getUsersCollection() {
  const client = await clientPromise;
  const db = client.db(DB_NAME);

  return db.collection(COLLECTION_NAME);
}

// ==========================================
// COORDINATE VALIDATION
// ==========================================

function validCoordinates(latitude, longitude) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

// ==========================================
// PROFILE RESPONSE
// ==========================================

function getProfile(user) {
  const latitude =
    user.location?.latitude ??
    user.latitude ??
    null;

  const longitude =
    user.location?.longitude ??
    user.longitude ??
    null;

  return {
    id: user._id?.toString() || "",

    name: user.name || "",
    email: user.email || "",
    phone: user.phone || "",

    // Cloudinary image URL.
    profileImage: user.profileImage || "",

    address: user.address || "",
    locationName: user.locationName || "",
    locationType: user.locationType || "",

    location: {
      name: user.locationName || "",
      type: user.locationType || "",
      latitude,
      longitude,
    },

    latitude,
    longitude,

    city: user.city || "",
    state: user.state || "",
    pinCode: user.pinCode || "",

    webPushEnabled: user.webPushEnabled === true,
    expoPushEnabled: user.expoPushEnabled === true,

    createdAt: user.createdAt || null,
    updatedAt: user.updatedAt || null,
  };
}

// ==========================================
// FIND AUTHENTICATED USER
// ==========================================

async function findUser(email) {
  const users = await getUsersCollection();

  const user = await users.findOne(
    {
      email: email.toLowerCase(),
    },
    {
      projection: {
        password: 0,
        otp: 0,
        resetToken: 0,
      },
    }
  );

  return {
    users,
    user,
  };
}

// ==========================================
// IMAGE SIGNATURE VALIDATION
// ==========================================

function hasValidImageSignature(buffer, mimeType) {
  if (mimeType === "image/jpeg") {
    return (
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    );
  }

  if (mimeType === "image/png") {
    return (
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(
        Buffer.from([
          0x89, 0x50, 0x4e, 0x47,
          0x0d, 0x0a, 0x1a, 0x0a,
        ])
      )
    );
  }

  if (mimeType === "image/webp") {
    return (
      buffer.length >= 12 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP"
    );
  }

  return false;
}

// ==========================================
// VALIDATE IMAGE BUFFER
// ==========================================

function validateImageBuffer(buffer, mimeType) {
  if (!Object.prototype.hasOwnProperty.call(MIME_TYPES, mimeType)) {
    return {
      valid: false,
      message: "Only JPG, PNG and WEBP images are allowed.",
    };
  }

  if (
    !buffer ||
    buffer.length === 0 ||
    buffer.length > MAX_IMAGE_SIZE
  ) {
    return {
      valid: false,
      message: "Image must be between 1 byte and 2 MB.",
    };
  }

  if (!hasValidImageSignature(buffer, mimeType)) {
    return {
      valid: false,
      message: "Invalid image file.",
    };
  }

  return {
    valid: true,
    buffer,
    mimeType,
  };
}

// ==========================================
// VALIDATE BASE64 IMAGE
// ==========================================

function validateBase64Image(value) {
  if (typeof value !== "string") {
    return {
      valid: false,
      message: "Invalid image format.",
    };
  }

  const match = value.match(
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/
  );

  if (!match) {
    return {
      valid: false,
      message: "Only JPG, PNG and WEBP images are allowed.",
    };
  }

  const mimeType = match[1];
  const base64 = match[2];

  const buffer = Buffer.from(base64, "base64");

  if (buffer.toString("base64") !== base64) {
    return {
      valid: false,
      message: "Invalid image encoding.",
    };
  }

  return validateImageBuffer(buffer, mimeType);
}

// ==========================================
// READ REQUEST BODY
// JSON + FORMDATA SUPPORT
// ==========================================

async function readRequestBody(request) {
  const contentType = request.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const body = await request.json();

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      throw new Error("INVALID_BODY");
    }

    return body;
  }

  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();

    const body = {};

    const fields = [
      "name",
      "phone",
      "address",
      "locationName",
      "locationType",
      "city",
      "state",
      "pinCode",
      "profileImage",
    ];

    for (const field of fields) {
      const value = formData.get(field);

      if (value !== null && typeof value === "string") {
        body[field] = value;
      }
    }

    const image =
      formData.get("image") ||
      formData.get("profileImage");

    if (
      image &&
      typeof image.arrayBuffer === "function"
    ) {
      body.imageFile = image;
    }

    return body;
  }

  throw new Error("UNSUPPORTED_CONTENT_TYPE");
}

// ==========================================
// UPLOAD IMAGE TO CLOUDINARY
// ==========================================

async function uploadProfileImage(buffer, userId) {
  configureCloudinary();

  const publicId = `user-${userId}`;

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: "zeriy/profiles",
        public_id: publicId,

        resource_type: "image",

        overwrite: true,
        invalidate: true,

        allowed_formats: ["jpg", "jpeg", "png", "webp"],

        transformation: [
          {
            quality: "auto",
            fetch_format: "auto",
          },
        ],
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }

        if (!result?.secure_url || !result?.public_id) {
          reject(new Error("Cloudinary did not return an image URL."));
          return;
        }

        resolve({
          url: result.secure_url,
          publicId: result.public_id,
        });
      }
    );

    Readable.from([buffer]).pipe(uploadStream);
  });
}

// ==========================================
// DELETE PROFILE IMAGE FROM CLOUDINARY
// ==========================================

async function deleteProfileImage(publicId) {
  if (!publicId) {
    return;
  }

  try {
    configureCloudinary();

    await cloudinary.uploader.destroy(publicId, {
      resource_type: "image",
      invalidate: true,
    });
  } catch (error) {
    // Database update should not fail because image deletion failed.
    console.error("CLOUDINARY_DELETE_ERROR:", error);
  }
}

// ==========================================
// GET PROFILE
// ==========================================

export async function GET() {
  try {
    const auth = await getAuthenticatedUser();

    if (auth.error) {
      return errorResponse(auth.error, auth.status);
    }

    const { user } = await findUser(auth.email);

    if (!user) {
      return errorResponse("User not found.", 404);
    }

    return successResponse({
      success: true,
      user: getProfile(user),
    });
  } catch (error) {
    console.error("GET_PROFILE_ERROR:", error);

    return errorResponse(
      "Failed to fetch profile.",
      500
    );
  }
}

// ==========================================
// PUT PROFILE
// ==========================================

export async function PUT(request) {
  try {
    // ======================================
    // AUTHENTICATION
    // ======================================

    const auth = await getAuthenticatedUser();

    if (auth.error) {
      return errorResponse(auth.error, auth.status);
    }

    // ======================================
    // READ BODY
    // ======================================

    let body;

    try {
      body = await readRequestBody(request);
    } catch (error) {
      if (error.message === "UNSUPPORTED_CONTENT_TYPE") {
        return errorResponse(
          "Unsupported request format.",
          415
        );
      }

      return errorResponse(
        "Invalid request body.",
        400
      );
    }

    // ======================================
    // FIND USER
    // ======================================

    const { users, user } = await findUser(auth.email);

    if (!user) {
      return errorResponse("User not found.", 404);
    }

    const updateData = {};

    let imageToUpload = null;
    let removeProfileImage = false;

    // ======================================
    // NAME
    // ======================================

    if (body.name !== undefined) {
      if (
        typeof body.name !== "string" ||
        !body.name.trim() ||
        body.name.trim().length > 80
      ) {
        return errorResponse("Please enter a valid name.");
      }

      updateData.name = body.name.trim();
    }

    // ======================================
    // PHONE
    // ======================================

    if (body.phone !== undefined) {
      if (
        typeof body.phone !== "string" ||
        body.phone.trim().length > 15
      ) {
        return errorResponse("Invalid phone number.");
      }

      updateData.phone = body.phone.trim();
    }

    // ======================================
    // PROFILE IMAGE - FILE UPLOAD
    // ======================================

    if (body.imageFile !== undefined) {
      const file = body.imageFile;

      if (
        !file ||
        typeof file.arrayBuffer !== "function" ||
        file.size === 0 ||
        file.size > MAX_IMAGE_SIZE
      ) {
        return errorResponse(
          "Profile photo must not exceed 2 MB."
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());

      const result = validateImageBuffer(
        buffer,
        file.type
      );

      if (!result.valid) {
        return errorResponse(result.message);
      }

      imageToUpload = result;
    }

    // ======================================
    // PROFILE IMAGE - BASE64 UPLOAD
    // ======================================

    if (body.profileImage !== undefined) {
      if (
        body.profileImage === null ||
        body.profileImage === ""
      ) {
        removeProfileImage = true;
      } else {
        const result = validateBase64Image(
          body.profileImage
        );

        if (!result.valid) {
          return errorResponse(result.message);
        }

        imageToUpload = result;
        removeProfileImage = false;
      }
    }

    // ======================================
    // ADDRESS
    // ======================================

    if (body.address !== undefined) {
      if (
        typeof body.address !== "string" ||
        !body.address.trim()
      ) {
        return errorResponse("Invalid location address.");
      }

      updateData.address = body.address.trim();
    }

    // ======================================
    // LOCATION NAME
    // ======================================

    if (body.locationName !== undefined) {
      if (typeof body.locationName !== "string") {
        return errorResponse("Invalid location name.");
      }

      updateData.locationName = body.locationName.trim();
    }

    // ======================================
    // LOCATION TYPE
    // ======================================

    if (body.locationType !== undefined) {
      const locationType =
        body.locationType === "gps"
          ? "current"
          : body.locationType;

      if (!ALLOWED_LOCATION_TYPES.includes(locationType)) {
        return errorResponse("Invalid location type.");
      }

      updateData.locationType = locationType;
    }

    // ======================================
    // COORDINATES
    // ======================================

    if (body.location !== undefined) {
      if (body.location === null) {
        updateData.location = null;
      } else {
        if (
          typeof body.location !== "object" ||
          Array.isArray(body.location)
        ) {
          return errorResponse("Invalid location data.");
        }

        const latitude = Number(body.location.latitude);
        const longitude = Number(body.location.longitude);

        if (!validCoordinates(latitude, longitude)) {
          return errorResponse("Invalid location coordinates.");
        }

        updateData.location = {
          latitude,
          longitude,
        };
      }
    }

    // ======================================
    // CURRENT LOCATION VALIDATION
    // ======================================

    const finalLocationType =
      updateData.locationType ?? user.locationType;

    const finalLocation =
      updateData.location !== undefined
        ? updateData.location
        : user.location;

    if (finalLocationType === "current") {
      if (
        !finalLocation ||
        !validCoordinates(
          Number(finalLocation.latitude),
          Number(finalLocation.longitude)
        )
      ) {
        return errorResponse(
          "Current location requires valid GPS coordinates."
        );
      }
    }

    // ======================================
    // CITY
    // ======================================

    if (body.city !== undefined) {
      if (typeof body.city !== "string") {
        return errorResponse("Invalid city.");
      }

      updateData.city = body.city.trim();
    }

    // ======================================
    // STATE
    // ======================================

    if (body.state !== undefined) {
      if (typeof body.state !== "string") {
        return errorResponse("Invalid state.");
      }

      updateData.state = body.state.trim();
    }

    // ======================================
    // PIN CODE
    // ======================================

    if (body.pinCode !== undefined) {
      if (
        typeof body.pinCode !== "string" &&
        typeof body.pinCode !== "number"
      ) {
        return errorResponse("Invalid pin code.");
      }

      updateData.pinCode = String(body.pinCode).trim();
    }

    // ======================================
    // CHECK UPDATE
    // ======================================

    const hasProfileChanges =
      Object.keys(updateData).length > 0 ||
      imageToUpload !== null ||
      removeProfileImage;

    if (!hasProfileChanges) {
      return errorResponse("No valid fields provided.");
    }

    // ======================================
    // UPLOAD TO CLOUDINARY
    // ======================================

    if (imageToUpload) {
      try {
        const uploadedImage = await uploadProfileImage(
          imageToUpload.buffer,
          user._id.toString()
        );

        updateData.profileImage = uploadedImage.url;
        updateData.profileImagePublicId = uploadedImage.publicId;
      } catch (error) {
        console.error("CLOUDINARY_UPLOAD_ERROR:", error);

        return errorResponse(
          "Failed to upload profile photo. Please try again.",
          500
        );
      }
    }

    // ======================================
    // REMOVE PROFILE IMAGE
    // ======================================

    if (removeProfileImage && !imageToUpload) {
      updateData.profileImage = "";
      updateData.profileImagePublicId = "";
    }

    updateData.updatedAt = new Date();

    // ======================================
    // SAVE TO MONGODB
    // ======================================

    const updateResult = await users.updateOne(
      {
        _id: user._id,
      },
      {
        $set: updateData,
      }
    );

    if (updateResult.matchedCount === 0) {
      return errorResponse("User not found.", 404);
    }

    // ======================================
    // DELETE OLD IMAGE IF REMOVED
    // ======================================

    if (removeProfileImage && !imageToUpload) {
      const oldPublicId =
        user.profileImagePublicId ||
        `zeriy/profiles/user-${user._id.toString()}`;

      await deleteProfileImage(oldPublicId);
    }

    // ======================================
    // FETCH UPDATED USER
    // ======================================

    const updatedUser = await users.findOne(
      {
        _id: user._id,
      },
      {
        projection: {
          password: 0,
          otp: 0,
          resetToken: 0,
        },
      }
    );

    if (!updatedUser) {
      return errorResponse(
        "Could not retrieve updated profile.",
        500
      );
    }

    // ======================================
    // RESPONSE
    // ======================================

    return successResponse({
      success: true,
      message: "Profile updated successfully.",
      user: getProfile(updatedUser),
    });
  } catch (error) {
    console.error("UPDATE_PROFILE_ERROR:", error);

    return errorResponse(
      "Failed to update profile.",
      500
    );
  }
}
