"use client";

import { useEffect, useRef, useState } from "react";
import { useSession, signOut } from "next-auth/react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CalendarCheck,
  Check,
  ChevronRight,
  LogOut,
  LockKeyhole,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
  UserRound,
  X,
  Loader2,
  Bell,
  LogIn,
} from "lucide-react";
import toast from "react-hot-toast";
import { useRouter } from "next/navigation";

import LocationPicker from "@/components/LocationPicker";
import LoadingScreen from "@/components/LoadingScreen";
import EnableNotifications from "@/components/EnableNotifications";

const MAX_IMAGE_SIZE = 3 * 1024 * 1024;

const EMPTY_PROFILE = {
  name: "",
  email: "",
  phone: "",
  profileImage: "",
  address: "",
  locationName: "",
  locationType: "",
  latitude: null,
  longitude: null,
  city: "",
  state: "",
  pinCode: "",
};

export default function ProfilePage() {
  const { data: session, status, update } = useSession();
  const router = useRouter();

  const user = session?.user;

  const fileInputRef = useRef(null);

  const [profile, setProfile] = useState(EMPTY_PROFILE);

  const [formData, setFormData] = useState({
    name: "",
    phone: "",
  });

  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showLocationPicker, setShowLocationPicker] = useState(false);

  const [selectedImage, setSelectedImage] = useState("");
  const [previewImage, setPreviewImage] = useState("");
  const [imageError, setImageError] = useState(false);

  // ==========================================
  // PROFILE IMAGE
  // Cloudinary URL has priority over Google image.
  // Preview is used only before saving.
  // ==========================================

  const profileImage =
    previewImage ||
    profile.profileImage ||
    user?.profileImage ||
    user?.image ||
    "";

  const initial = (profile.name || user?.name || "U")
    .charAt(0)
    .toUpperCase();

  // ==========================================
  // REFRESH NEXTAUTH SESSION FROM MONGODB
  // ==========================================

  const refreshSession = async () => {
    try {
      const updatedSession = await update();

      if (!updatedSession) {
        throw new Error("Unable to refresh session.");
      }

      return updatedSession;
    } catch (error) {
      console.error("SESSION_REFRESH_ERROR:", error);
      throw error;
    }
  };

  // ==========================================
  // FETCH PROFILE FROM DATABASE
  // ==========================================

  const fetchProfile = async () => {
    try {
      setLoading(true);

      const response = await fetch("/api/profile", {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Failed to fetch profile."
        );
      }

      const dbUser = result.user || {};

      const savedProfile = {
        ...EMPTY_PROFILE,
        ...dbUser,

        name: dbUser.name || "",
        email: dbUser.email || user?.email || "",
        phone: dbUser.phone || "",

        // Cloudinary URL returned by API.
        profileImage: dbUser.profileImage || "",

        address: dbUser.address || "",
        locationName: dbUser.locationName || "",

        locationType:
          dbUser.locationType ||
          dbUser.location?.type ||
          "",

        latitude:
          dbUser.location?.latitude ??
          dbUser.latitude ??
          null,

        longitude:
          dbUser.location?.longitude ??
          dbUser.longitude ??
          null,

        city: dbUser.city || "",
        state: dbUser.state || "",
        pinCode: dbUser.pinCode || "",
      };

      setProfile(savedProfile);

      setFormData({
        name: savedProfile.name,
        phone: savedProfile.phone,
      });

      setImageError(false);
    } catch (error) {
      console.error("PROFILE_FETCH_ERROR:", error);

      toast.error(
        error.message || "Unable to load profile."
      );
    } finally {
      setLoading(false);
    }
  };

  // ==========================================
  // INITIAL LOAD
  // ==========================================

  useEffect(() => {
    if (status === "authenticated") {
      fetchProfile();
    }

    if (status === "unauthenticated") {
      router.replace("/login");
    }
  }, [status]);

  // ==========================================
  // INPUT CHANGE
  // ==========================================

  const handleChange = (e) => {
    const { name, value } = e.target;

    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  // ==========================================
  // SELECT PROFILE IMAGE
  // ==========================================

  const handleImageChange = (e) => {
    const file = e.target.files?.[0];

    if (!file) return;

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
    ];

    if (!allowedTypes.includes(file.type)) {
      toast.error(
        "Only JPG, PNG and WEBP images are allowed."
      );

      e.target.value = "";
      return;
    }

    if (file.size === 0 || file.size > MAX_IMAGE_SIZE) {
      toast.error("Photo must be 3 MB or smaller.");

      e.target.value = "";
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result !== "string") {
        toast.error("Unable to read selected image.");
        return;
      }

      // Base64 is used only for temporary preview
      // and sent to the API for Cloudinary upload.
      setSelectedImage(reader.result);
      setPreviewImage(reader.result);

      setImageError(false);
    };

    reader.onerror = () => {
      toast.error("Unable to read selected image.");
    };

    reader.readAsDataURL(file);
  };

  // ==========================================
  // SAVE PROFILE
  // ==========================================

  const handleSave = async () => {
    if (!formData.name.trim()) {
      toast.error("Please enter your name.");
      return;
    }

    if (formData.name.trim().length > 80) {
      toast.error("Name cannot exceed 80 characters.");
      return;
    }

    if (formData.phone.trim().length > 15) {
      toast.error("Phone number cannot exceed 15 characters.");
      return;
    }

    try {
      setSaving(true);

      const body = {
        name: formData.name.trim(),
        phone: formData.phone.trim(),
      };

      if (selectedImage) {
        body.profileImage = selectedImage;
      }

      const response = await fetch("/api/profile", {
        method: "PUT",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Failed to update profile."
        );
      }

      const updatedUser = result.user || {};

      // Use saved API values.
      const updatedName = updatedUser.name ?? body.name;
      const updatedPhone = updatedUser.phone ?? body.phone;

      const updatedProfileImage =
        updatedUser.profileImage ??
        profile.profileImage ??
        "";

      // Update local profile immediately.
      setProfile((previous) => ({
        ...previous,
        ...updatedUser,
        name: updatedName,
        phone: updatedPhone,
        profileImage: updatedProfileImage,
      }));

      setFormData({
        name: updatedName,
        phone: updatedPhone,
      });

      // Refresh session using MongoDB data.
      const updatedSession = await refreshSession();

      // Synchronize profile image with refreshed session.
      if (updatedSession?.user) {
        setProfile((previous) => ({
          ...previous,
          name: updatedSession.user.name || previous.name,
          email: updatedSession.user.email || previous.email,
          phone: updatedSession.user.phone || previous.phone,
          profileImage:
            updatedSession.user.profileImage ||
            previous.profileImage,
        }));
      }

      // Clear temporary image preview.
      setSelectedImage("");
      setPreviewImage("");
      setImageError(false);

      setEditing(false);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      toast.success("Profile updated successfully.");
    } catch (error) {
      console.error("PROFILE_UPDATE_ERROR:", error);

      toast.error(
        error.message || "Something went wrong."
      );
    } finally {
      setSaving(false);
    }
  };

  // ==========================================
  // CANCEL EDITING
  // ==========================================

  const handleCancel = () => {
    setFormData({
      name: profile.name || "",
      phone: profile.phone || "",
    });

    setSelectedImage("");
    setPreviewImage("");
    setImageError(false);
    setEditing(false);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  // ==========================================
  // SAVE LOCATION
  // ==========================================

  const handleLocationSelected = async (data) => {
    if (!data?.address?.trim()) {
      toast.error("Please select a location.");
      return;
    }

    try {
      setSaving(true);

      const latitude = data.latitude ?? null;
      const longitude = data.longitude ?? null;

      const hasCoordinates =
        latitude !== null &&
        longitude !== null &&
        Number.isFinite(Number(latitude)) &&
        Number.isFinite(Number(longitude));

      const locationData = {
        address: data.address.trim(),

        locationName: data.name || "",

        locationType:
          data.type === "gps"
            ? "current"
            : data.type || "search",

        location: hasCoordinates
          ? {
              latitude: Number(latitude),
              longitude: Number(longitude),
            }
          : null,

        city: data.city || "",
        state: data.state || "",
        pinCode: data.pinCode || "",
      };

      const response = await fetch("/api/profile", {
        method: "PUT",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(locationData),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Failed to save location."
        );
      }

      const updatedUser = result.user || {};

      // Update local profile using saved database data.
      setProfile((previous) => ({
        ...previous,
        ...updatedUser,

        address:
          updatedUser.address ?? locationData.address,

        locationName:
          updatedUser.locationName ??
          locationData.locationName,

        locationType:
          updatedUser.locationType ??
          locationData.locationType,

        latitude:
          updatedUser.location?.latitude ??
          updatedUser.latitude ??
          latitude,

        longitude:
          updatedUser.location?.longitude ??
          updatedUser.longitude ??
          longitude,

        city: updatedUser.city ?? locationData.city,
        state: updatedUser.state ?? locationData.state,
        pinCode: updatedUser.pinCode ?? locationData.pinCode,
      }));

      // Refresh NextAuth session from MongoDB.
      await refreshSession();

      setShowLocationPicker(false);

      toast.success("Location updated successfully.");
    } catch (error) {
      console.error("LOCATION_UPDATE_ERROR:", error);

      toast.error(
        error.message || "Failed to save location."
      );
    } finally {
      setSaving(false);
    }
  };

  // ==========================================
  // LOGOUT
  // ==========================================

  const handleLogout = () => {
    signOut({
      callbackUrl: "/login",
    });
  };

  // ==========================================
  // LOADING / AUTH
  // ==========================================

  if (status === "loading" || loading) {
    return <LoadingScreen />;
  }

  if (status === "unauthenticated") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-5 flex size-16 items-center justify-center rounded-2xl bg-indigo-50">
            <LockKeyhole className="size-8 text-indigo-600" />
          </div>

          <h1 className="text-2xl font-bold text-slate-900">
            Login Required
          </h1>

          <p className="mt-2 text-sm text-slate-500">
            Please log in to view your profile.
          </p>

          <Link
            href="/login"
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
          >
            Go to Login
            <ArrowRight size={17} />
          </Link>
        </div>
      </main>
    );
  }

  // ==========================================
  // MAIN PAGE
  // ==========================================

  return (
    <main className="min-h-screen bg-[#f8fafc] pb-12">

      {/* HEADER */}

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xl">
        <div className="mx-auto flex h-[66px] max-w-3xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              className="flex size-9 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100"
              aria-label="Go back"
            >
              <ArrowLeft size={20} />
            </button>

            <div>
              <h1 className="text-base font-bold text-slate-900">
                My Profile
              </h1>

              <p className="text-[11px] text-slate-400">
                Manage your account
              </p>
            </div>
          </div>

          <Link
            href="/my-bookings"
            className="flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2.5 text-xs font-semibold text-indigo-700 transition hover:text-slate-600 sm:text-sm shadow-md"
          >
            <CalendarCheck size={16} />
            My Bookings
          </Link>
        </div>
      </header>

      <section className="mx-auto max-w-3xl px-4 pt-6 sm:px-6 sm:pt-9">

        {/* PROFILE CARD */}

        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">

            <div className="flex items-center gap-4">

              {/* AVATAR */}

              <div className="relative shrink-0">
                <div className="flex size-[76px] items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100 text-2xl font-bold text-indigo-600 sm:size-24">
                  {profileImage && !imageError ? (
                    <img
                      src={profileImage}
                      alt="Profile"
                      onError={() => setImageError(true)}
                      referrerPolicy="no-referrer"
                      className="size-full object-cover"
                    />
                  ) : (
                    initial
                  )}
                </div>

                {editing && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageChange}
                      className="hidden"
                    />

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={saving}
                      className="absolute bottom-0 right-0 flex size-8 items-center justify-center rounded-full border-2 border-white bg-indigo-600 text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
                      aria-label="Change profile photo"
                    >
                      <Camera size={15} />
                    </button>
                  </>
                )}
              </div>

              {/* NAME / EMAIL */}

              <div className="min-w-0">
                <h2 className="truncate text-xl font-bold text-slate-900 sm:text-2xl">
                  {profile.name || "User"}
                </h2>

                <p className="mt-1 truncate text-sm text-slate-500">
                  {profile.email || "No email available"}
                </p>

                <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                  <ShieldCheck size={13} />
                  Zeriy Member
                </div>
              </div>
            </div>

            {!editing && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
              >
                <Pencil size={15} />
                Edit Profile
              </button>
            )}
          </div>

          

          {editing && (
            <div className="mt-5 rounded-xl bg-indigo-50 px-4 py-3 text-xs text-indigo-700">
              <Camera size={14} className="mr-1.5 inline" />
              Choose a JPG, PNG or WEBP photo. Maximum size 2 MB.
            </div>
          )}
        </div>

          {/* NOTIFICATIONS */}

      

          <div className="pt-4">
            <EnableNotifications
              webPushEnabled={user?.webPushEnabled === true}
              expoPushEnabled={user?.expoPushEnabled === true}
              updateSession={update}
            />
          </div>

        {/* PERSONAL INFORMATION */}

        <div className="mt-5 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">

          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-5 sm:px-7">
            <div>
              <h3 className="font-bold text-slate-900">
                Personal Information
              </h3>

              <p className="mt-1 text-xs text-slate-400">
                Your basic account details
              </p>
            </div>

            <UserRound size={20} className="text-indigo-500" />
          </div>

          <div className="divide-y divide-slate-100 px-5 sm:px-7">

            {/* NAME */}

            <div className="py-5">
              <label className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-500">
                <UserRound size={15} />
                FULL NAME
              </label>

              {editing ? (
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  disabled={saving}
                  maxLength={80}
                  placeholder="Enter your name"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-50"
                />
              ) : (
                <p className="text-sm font-semibold text-slate-900">
                  {profile.name || "Not available"}
                </p>
              )}
            </div>

            {/* EMAIL */}

            <div className="py-5">
              <label className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Mail size={15} />
                EMAIL ADDRESS
              </label>

              <p className="break-all text-sm font-semibold text-slate-900">
                {profile.email || "Not available"}
              </p>

              <p className="mt-1 text-[11px] text-slate-400">
                Your registered email address cannot be changed here.
              </p>
            </div>

            {/* PHONE */}

            <div className="py-5">
              <label className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Phone size={15} />
                PHONE NUMBER
              </label>

              {editing ? (
                <input
                  type="tel"
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  disabled={saving}
                  maxLength={15}
                  placeholder="Enter your phone number"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-50"
                />
              ) : (
                <p className="text-sm font-semibold text-slate-900">
                  {profile.phone || "Not added"}
                </p>
              )}
            </div>
          </div>

          {/* SAVE / CANCEL */}

          {editing && (
            <div className="flex flex-col-reverse gap-3 border-t border-slate-100 bg-slate-50/70 p-5 sm:flex-row sm:justify-end sm:px-7">

              <button
                type="button"
                onClick={handleCancel}
                disabled={saving}
                className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50"
              >
                <X size={16} />
                Cancel
              </button>

              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Check size={17} />
                )}

                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          )}
        </div>

        {/* LOCATION */}

        <div className="mt-5 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">

          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-5 sm:px-7">
            <div>
              <h3 className="font-bold text-slate-900">
                Saved Location
              </h3>

              <p className="mt-1 text-xs text-slate-400">
                Your preferred address
              </p>
            </div>

            <div className="flex size-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <MapPin size={19} />
            </div>
          </div>

          <div className="flex items-start gap-3 p-5 sm:px-7">

            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
              <MapPin size={17} />
            </div>

            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-semibold leading-6 text-slate-800">
                {profile.address || "No location selected"}
              </p>

              {(profile.city || profile.state || profile.pinCode) && (
                <p className="mt-1 text-xs text-slate-500">
                  {[profile.city, profile.state, profile.pinCode]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              )}

              <button
                type="button"
                onClick={() => setShowLocationPicker(true)}
                disabled={saving}
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 transition hover:text-indigo-800 disabled:opacity-50"
              >
                Change location
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>

      
       

        {/* ACCOUNT LINKS */}

        <div className="mt-5 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">

          <Link
            href="/login"
            className="flex items-center gap-3 px-5 py-4 transition hover:bg-slate-100 sm:px-7"
          >
            <div className="flex size-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <LogIn size={19} />
            </div>

            <div className="flex-1">
              <p className="text-sm font-semibold text-slate-800">
                Login
              </p>

              <p className="mt-1 text-xs text-slate-400">
                Switch Accounts
              </p>
            </div>

            <ChevronRight size={18} className="text-slate-400" />
          </Link>

          <div className="border-t border-slate-100" />

          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-3 px-5 py-4 text-left transition hover:bg-rose-50 sm:px-7"
          >
            <div className="flex size-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <LogOut size={19} />
            </div>

            <div className="flex-1">
              <p className="text-sm font-semibold text-rose-600">
                Logout
              </p>

              <p className="mt-1 text-xs text-slate-400">
                Sign out of your account
              </p>
            </div>

            <ChevronRight size={18} className="text-slate-400" />
          </button>
        </div>

        {/* FOOTER */}

        <footer className="py-9 text-center">
          <p className="text-sm font-black tracking-[3px] text-indigo-600">
            ZERIY
          </p>

          <p className="mt-1 text-xs text-slate-400">
            Made Simpler & Much Faster
          </p>
        </footer>
      </section>

      {/* LOCATION PICKER */}

      <LocationPicker
        open={showLocationPicker}
        onClose={() => setShowLocationPicker(false)}
        onLocationSelected={handleLocationSelected}
      />
    </main>
  );
}