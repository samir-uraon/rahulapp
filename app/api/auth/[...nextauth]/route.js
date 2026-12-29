
import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { ObjectId } from "mongodb";

import clientPromise from "@/lib/mongodb";

const DATABASE_NAME = process.env.MONGODB || "rahul";

// ==========================================
// ACCOUNT STATUS
// ==========================================

function isCustomerActive(user) {
  if (!user) return false;

  return (
    user.isActive !== false &&
    String(user.status || "active").trim().toLowerCase() !==
      "suspended"
  );
}

// ==========================================
// AUTH OPTIONS
// ==========================================

export const authOptions = {
  providers: [
    // ======================================
    // GOOGLE LOGIN
    // ======================================

    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    }),

    // ======================================
    // EMAIL / PHONE + PASSWORD LOGIN
    // ======================================

    Credentials({
      name: "Credentials",

      credentials: {
        identifier: {
          label: "Email or Phone",
          type: "text",
        },
        password: {
          label: "Password",
          type: "password",
        },
      },

      async authorize(credentials) {
        if (!credentials?.identifier || !credentials?.password) {
          return null;
        }

        try {
          const client = await clientPromise;
          const db = client.db(DATABASE_NAME);
          const users = db.collection("users");

          const identifier = credentials.identifier.trim();

          const user = await users.findOne({
            $or: [
              { email: identifier.toLowerCase() },
              { phone: identifier },
            ],
          });

          if (!user || !user.password) {
            return null;
          }

          // CHECK CUSTOMER ACCOUNT STATUS
          if (!isCustomerActive(user)) {
            return null;
          }

          const passwordMatch = await bcrypt.compare(
            credentials.password,
            user.password
          );

          if (!passwordMatch) {
            return null;
          }

          // EMAIL VERIFICATION
          if (user.isVerified !== true) {
            if (
              user.deleteAt &&
              new Date() >= new Date(user.deleteAt)
            ) {
              await users.deleteOne({
                _id: user._id,
                isVerified: false,
              });

              throw new Error("ACCOUNT_EXPIRED");
            }

            throw new Error("EMAIL_NOT_VERIFIED");
          }

          return {
            id: user._id.toString(),
            name: user.name || "",
            email: user.email || "",
            image: null,
            profileImage: user.profileImage || "",
            phone: user.phone || "",
            role: user.role || "user",

            location: user.address || user.locationName || "",
            locationName: user.locationName || "",
            locationType: user.locationType || "",
            address: user.address || "",

            latitude:
              user.location?.latitude ?? user.latitude ?? null,

            longitude:
              user.location?.longitude ?? user.longitude ?? null,

            city: user.city || "",
            state: user.state || "",
            pinCode: user.pinCode || "",

            webPushEnabled: user.webPushEnabled === true,
            expoPushEnabled: user.expoPushEnabled === true,
          };
        } catch (error) {
          console.error("Authentication error:", error);

          if (
            error.message === "EMAIL_NOT_VERIFIED" ||
            error.message === "ACCOUNT_EXPIRED"
          ) {
            throw error;
          }

          return null;
        }
      },
    }),
  ],

  // ==========================================
  // SESSION CONFIGURATION
  // ==========================================

  session: {
    strategy: "jwt",
  },

  callbacks: {
    // ======================================
    // GOOGLE LOGIN
    // ======================================

    async signIn({ user, account }) {
      if (account?.provider !== "google") {
        return true;
      }

      try {
        const client = await clientPromise;
        const db = client.db(DATABASE_NAME);
        const users = db.collection("users");

        const email = user.email?.trim().toLowerCase();

        if (!email) {
          return false;
        }

        const googleImage = user.image || null;

        const existingUser = await users.findOne({ email });

        // EXISTING GOOGLE USER
        if (existingUser) {
          if (!isCustomerActive(existingUser)) {
            return false;
          }

          user.id = existingUser._id.toString();
          user.name = existingUser.name || user.name;
          user.email = existingUser.email;
          user.image = googleImage;

          user.profileImage = existingUser.profileImage || "";
          user.phone = existingUser.phone || "";
          user.role = existingUser.role || "user";

          user.location =
            existingUser.address ||
            existingUser.locationName ||
            "";

          user.locationName = existingUser.locationName || "";
          user.locationType = existingUser.locationType || "";
          user.address = existingUser.address || "";

          user.latitude =
            existingUser.location?.latitude ??
            existingUser.latitude ??
            null;

          user.longitude =
            existingUser.location?.longitude ??
            existingUser.longitude ??
            null;

          user.city = existingUser.city || "";
          user.state = existingUser.state || "";
          user.pinCode = existingUser.pinCode || "";

          user.webPushEnabled =
            existingUser.webPushEnabled === true;

          user.expoPushEnabled =
            existingUser.expoPushEnabled === true;

          if (!existingUser.role) {
            await users.updateOne(
              { _id: existingUser._id },
              { $set: { role: "user" } }
            );
          }

          return true;
        }

        // CREATE NEW GOOGLE USER
        const result = await users.insertOne({
          name: user.name || "",
          email,
          phone: "",
          password: null,
          profileImage: "",
          role: "user",
          isVerified: true,

          webPushEnabled: false,
          expoPushEnabled: false,

          locationName: "",
          locationType: "",
          address: "",

          location: {
            latitude: null,
            longitude: null,
          },

          city: "",
          state: "",
          pinCode: "",

          createdAt: new Date(),
        });

        user.id = result.insertedId.toString();
        user.email = email;
        user.image = googleImage;
        user.profileImage = "";
        user.phone = "";
        user.role = "user";

        user.webPushEnabled = false;
        user.expoPushEnabled = false;

        user.location = "";
        user.locationName = "";
        user.locationType = "";
        user.address = "";

        user.latitude = null;
        user.longitude = null;

        user.city = "";
        user.state = "";
        user.pinCode = "";

        return true;
      } catch (error) {
        console.error("Google authentication error:", error);
        return false;
      }
    },

    // ======================================
    // JWT CALLBACK
    // ======================================

    async jwt({ token, user, trigger }) {
      // ====================================
      // INITIAL LOGIN
      // ====================================

      if (user) {
        token.id = user.id;
        token.name = user.name || "";
        token.email = user.email || "";

        // Google image stays separate.
        token.image = user.image || null;

        // Cloudinary profile image.
        token.profileImage = user.profileImage || "";

        token.phone = user.phone || "";
        token.role = user.role || "user";

        token.webPushEnabled = user.webPushEnabled === true;
        token.expoPushEnabled = user.expoPushEnabled === true;

        // LOCATION
        token.location = user.location || "";
        token.locationName = user.locationName || "";
        token.locationType = user.locationType || "";
        token.address = user.address || "";

        token.latitude = user.latitude ?? null;
        token.longitude = user.longitude ?? null;

        token.city = user.city || "";
        token.state = user.state || "";
        token.pinCode = user.pinCode || "";

        token.profileImageUpdatedAt = null;
        token.accountSuspended = false;
      }

      // ====================================
      // CUSTOMER ACCOUNT VALIDATION
      // ====================================

      if (String(token.role || "").toLowerCase() === "user") {
        try {
          const userId = String(token.id || "");

          if (!ObjectId.isValid(userId)) {
            token.accountSuspended = true;
          } else {
            const client = await clientPromise;
            const db = client.db(DATABASE_NAME);

            // Fetch account status and profile data together.
            const customer = await db.collection("users").findOne(
              {
                _id: new ObjectId(userId),
              },
              {
                projection: {
                  isActive: 1,
                  status: 1,

                  name: 1,
                  email: 1,
                  phone: 1,
                  profileImage: 1,

                  address: 1,
                  locationName: 1,
                  locationType: 1,
                  location: 1,

                  latitude: 1,
                  longitude: 1,

                  city: 1,
                  state: 1,
                  pinCode: 1,

                  webPushEnabled: 1,
                  expoPushEnabled: 1,
                },
              }
            );

            token.accountSuspended =
              !isCustomerActive(customer);

            // ==================================
            // REFRESH SESSION FROM MONGODB
            // ==================================

            if (trigger === "update" && customer) {
              // Never trust profile data sent by the client.
              // Always use the database values.

              token.name = customer.name || "";
              token.email = customer.email || "";
              token.phone = customer.phone || "";

              // Latest Cloudinary URL.
              token.profileImage =
                customer.profileImage || "";

              // Notifications
              token.webPushEnabled =
                customer.webPushEnabled === true;

              token.expoPushEnabled =
                customer.expoPushEnabled === true;

              // Location
              token.address = customer.address || "";

              token.locationName =
                customer.locationName || "";

              token.locationType =
                customer.locationType || "";

              token.location =
                customer.address ||
                customer.locationName ||
                "";

              token.latitude =
                customer.location?.latitude ??
                customer.latitude ??
                null;

              token.longitude =
                customer.location?.longitude ??
                customer.longitude ??
                null;

              token.city = customer.city || "";
              token.state = customer.state || "";
              token.pinCode = customer.pinCode || "";

              // Refresh timestamp.
              token.profileImageUpdatedAt = Date.now();
            }
          }
        } catch (error) {
          console.error(
            "Customer session validation error:",
            error
          );

          // FAIL CLOSED IF DATABASE CANNOT VERIFY ACCOUNT
          token.accountSuspended = true;
        }
      }

      // ====================================
      // NEVER ACCEPT ROLE OR ACCOUNT STATUS
      // FROM CLIENT SESSION UPDATES.
      // ====================================

      return token;
    },

    // ======================================
    // SESSION CALLBACK
    // ======================================

    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id;

        session.user.name = token.name || "";
        session.user.email = token.email || "";

        // Google account image.
        session.user.image = token.image || null;

        // Cloudinary uploaded profile image.
        session.user.profileImage =
          token.profileImage || "";

        session.user.profileImageUpdatedAt =
          token.profileImageUpdatedAt || null;

        session.user.phone = token.phone || "";

        session.user.role = token.role || "user";

        // CUSTOMER SUSPENSION STATUS
        session.user.accountSuspended =
          token.accountSuspended === true;

        // NOTIFICATIONS
        session.user.webPushEnabled =
          token.webPushEnabled === true;

        session.user.expoPushEnabled =
          token.expoPushEnabled === true;

        // LOCATION
        session.user.location = token.location || "";
        session.user.locationName =
          token.locationName || "";

        session.user.locationType =
          token.locationType || "";

        session.user.address = token.address || "";

        session.user.latitude = token.latitude ?? null;
        session.user.longitude = token.longitude ?? null;

        session.user.city = token.city || "";
        session.user.state = token.state || "";
        session.user.pinCode = token.pinCode || "";
      }

      return session;
    },
  },

  // ==========================================
  // CUSTOM LOGIN PAGE
  // ==========================================

  pages: {
    signIn: "/login",
  },

  secret: process.env.AUTH_SECRET,
};

const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };
