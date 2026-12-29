
"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { toast } from "react-hot-toast";
import {
  ArrowLeft,
  ArrowRight,
  Mail,
  Smartphone,
  CheckCircle2,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";

export default function Signup() {
  const router = useRouter();

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
  });

  const [loading, setLoading] = useState(false);
  const [showDeliveryOptions, setShowDeliveryOptions] = useState(false);
  const [deliveryMethod, setDeliveryMethod] = useState("email");

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const phoneRegex = /^[6-9]\d{9}$/;

  // ==========================================
  // FORM CHANGE
  // ==========================================

  const handleChange = (e) => {
    const { name, value } = e.target;

    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));

    setShowDeliveryOptions(false);
  };

  // ==========================================
  // GOOGLE LOGIN
  // ==========================================

  const handleGoogleLogin = async () => {
    if (loading) return;

    setLoading(true);

    try {
      await signIn("google", {
        callbackUrl: "/",
      });
    } catch (error) {
      console.error("Google login error:", error);
      toast.error("Google login failed.");
      setLoading(false);
    }
  };

  // ==========================================
  // CHECK SIGNUP DETAILS
  // ==========================================

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (loading) return;

    const name = formData.name.trim();
    const email = formData.email.trim().toLowerCase();
    const phone = formData.phone.trim();

    if (!name) {
      toast.error("Please enter your full name.");
      return;
    }

    if (!emailRegex.test(email)) {
      toast.error("Please enter a valid email address.");
      return;
    }

    if (!phoneRegex.test(phone)) {
      toast.error("Please enter a valid Indian mobile number.");
      return;
    }

    if (formData.password.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch("/api/signup/check", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email,
          phone,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        toast.error(data.message || "Signup details are unavailable.");
        return;
      }

      setFormData((prev) => ({
        ...prev,
        name,
        email,
        phone,
      }));

      setDeliveryMethod("email");
      setShowDeliveryOptions(true);

     } catch (error) {
      console.error("Signup availability error:", error);
      toast.error("Unable to check your details. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // ==========================================
  // SEND REGISTRATION OTP
  // ==========================================


const handleSendOtp = async () => {
  if (loading) return;

  if (!["sms", "email"].includes(deliveryMethod)) {
    toast.error("Please select an OTP delivery method.");
    return;
  }

  setLoading(true);

  try {
    const response = await fetch("/api/signup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: formData.name.trim(),
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone.trim(),
        password: formData.password,
        deliveryMethod,
      }),
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(
        data.message || data.error || "Unable to send OTP."
      );
    }

    toast.success(
      deliveryMethod === "sms"
        ? "SMS OTP sent successfully."
        : "Email OTP sent successfully."
    );

    // Redirect according to selected OTP delivery method
    const identifier =
      deliveryMethod === "sms"
        ? formData.phone.trim().replace(/\D/g, "")
        : formData.email.trim().toLowerCase();

    const params = new URLSearchParams({
      identifier,
      method: deliveryMethod,
    });

    router.push(`/verify-otp?${params.toString()}`);

  } catch (error) {
    console.error("Signup OTP error:", error);
    toast.error(error.message || "Unable to send OTP.");
  } finally {
    setLoading(false);
  }
};


  // ==========================================
  // BACK
  // ==========================================

  const handleBack = () => {
    if (showDeliveryOptions) {
      setShowDeliveryOptions(false);
      return;
    }

    router.back();
  };

  // ==========================================
  // SHARED SELECTION CARD
  // ==========================================

  const isEmail = deliveryMethod === "email";

  // ==========================================
  // UI
  // ==========================================

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-slate-50 via-indigo-50/50 to-violet-50 px-4 py-8 sm:px-6">

      {/* BACKGROUND DECORATIONS */}

      {showDeliveryOptions && (
        <>
          <div className="pointer-events-none absolute -left-32 top-10 h-80 w-80 rounded-full bg-indigo-200/30 blur-3xl" />
          <div className="pointer-events-none absolute -right-32 bottom-10 h-80 w-80 rounded-full bg-violet-200/30 blur-3xl" />
        </>
      )}

      {/* MAIN CONTAINER */}

      <div
        className={`relative mx-auto flex w-full items-center justify-center transition-all duration-300 ${
          showDeliveryOptions ? "max-w-lg" : "max-w-md"
        }`}
      >

        {/* ==========================================
            SIGNUP CARD
        ========================================== */}

        {!showDeliveryOptions ? (
          <div className="w-full rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_15px_50px_-20px_rgba(15,23,42,0.15)] sm:rounded-3xl sm:p-8">

            {/* BACK BUTTON */}

            <button
              type="button"
              onClick={handleBack}
              disabled={loading}
              aria-label="Go back"
              className="mb-5 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-50"
            >
              <ArrowLeft size={20} />
            </button>

            {/* HEADER */}

            <div className="mb-7 text-center">
              <div className="mx-auto mb-4 flex h-[60px] w-[60px] items-center justify-center overflow-hidden rounded-2xl bg-indigo-600 shadow-lg shadow-indigo-600/20">
                <Image
                  src="/logo.png"
                  alt="Zeriy Logo"
                  width={52}
                  height={52}
                  className="h-full w-full object-contain"
                  priority
                />
              </div>

              <h2 className="text-xl font-black text-slate-900 sm:text-2xl">
                Create your Account
              </h2>

              <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-slate-500 sm:text-sm">
                Book tokens for yourself, children, or elderly family members
              </p>
            </div>

            {/* LOGIN / SIGNUP TOGGLE */}

            <div className="mb-5 flex rounded-xl bg-slate-100 p-1 text-xs font-semibold sm:mb-6 sm:text-sm">
              <button
                type="button"
                onClick={() => router.push("/login")}
                className="flex-1 rounded-lg py-2.5 text-slate-600 transition hover:text-indigo-600"
              >
                Login
              </button>

              <button
                type="button"
                className="flex-1 rounded-lg bg-white py-2.5 font-bold text-indigo-600 shadow-sm"
              >
                Create Account
              </button>
            </div>

            {/* SIGNUP FORM */}

            <form onSubmit={handleSubmit} className="space-y-4">

              {/* NAME */}

              <div>
                <label
                  htmlFor="name"
                  className="mb-1.5 block text-xs font-bold text-slate-700 sm:text-sm"
                >
                  Your Full Name
                </label>

                <input
                  id="name"
                  type="text"
                  name="name"
                  placeholder="e.g. Rahul Bera"
                  value={formData.name}
                  onChange={handleChange}
                  autoComplete="name"
                  maxLength={100}
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-900 outline-none transition focus:border-transparent focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* EMAIL */}

              <div>
                <label
                  htmlFor="email"
                  className="mb-1.5 block text-xs font-bold text-slate-700 sm:text-sm"
                >
                  Email Address
                </label>

                <input
                  id="email"
                  type="email"
                  name="email"
                  placeholder="e.g. rahul@example.com"
                  value={formData.email}
                  onChange={handleChange}
                  autoComplete="email"
                  inputMode="email"
                  maxLength={254}
                  required
                  aria-invalid={
                    formData.email.length > 0 &&
                    !emailRegex.test(formData.email.trim())
                  }
                  className={`w-full rounded-xl border bg-slate-50 px-3.5 py-3 text-sm text-slate-900 outline-none transition focus:border-transparent focus:ring-2 ${
                    formData.email.length > 0 &&
                    !emailRegex.test(formData.email.trim())
                      ? "border-red-400 focus:ring-red-500"
                      : "border-slate-200 focus:ring-indigo-500"
                  }`}
                />

                {formData.email.length > 0 &&
                  !emailRegex.test(formData.email.trim()) && (
                    <p className="mt-1.5 text-xs text-red-500">
                      Please enter a valid email address.
                    </p>
                  )}
              </div>

              {/* PHONE */}

              <div>
                <label
                  htmlFor="phone"
                  className="mb-1.5 block text-xs font-bold text-slate-700 sm:text-sm"
                >
                  Mobile Number
                </label>

                <input
                  id="phone"
                  type="tel"
                  name="phone"
                  placeholder="e.g. 983214XXXX"
                  value={formData.phone}
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, "");

                    if (value.length <= 10) {
                      setFormData((prev) => ({
                        ...prev,
                        phone: value,
                      }));

                      setShowDeliveryOptions(false);
                    }
                  }}
                  inputMode="numeric"
                  autoComplete="tel"
                  maxLength={10}
                  pattern="[6-9][0-9]{9}"
                  required
                  className={`w-full rounded-xl border bg-slate-50 px-3.5 py-3 text-sm text-slate-900 outline-none transition focus:border-transparent focus:ring-2 ${
                    formData.phone.length > 0 &&
                    !phoneRegex.test(formData.phone)
                      ? "border-red-400 focus:ring-red-500"
                      : "border-slate-200 focus:ring-indigo-500"
                  }`}
                />

                {formData.phone.length > 0 &&
                  formData.phone.length < 10 && (
                    <p className="mt-1.5 text-xs text-red-500">
                      Mobile number must contain 10 digits.
                    </p>
                  )}

                {formData.phone.length === 10 &&
                  !phoneRegex.test(formData.phone) && (
                    <p className="mt-1.5 text-xs text-red-500">
                      Enter a valid Indian mobile number.
                    </p>
                  )}
              </div>

              {/* PASSWORD */}

              <div>
                <label
                  htmlFor="password"
                  className="mb-1.5 block text-xs font-bold text-slate-700 sm:text-sm"
                >
                  Password
                </label>

                <input
                  id="password"
                  type="password"
                  name="password"
                  placeholder="••••••••"
                  value={formData.password}
                  onChange={handleChange}
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-900 outline-none transition focus:border-transparent focus:ring-2 focus:ring-indigo-500"
                />

                {formData.password.length > 0 &&
                  formData.password.length < 8 && (
                    <p className="mt-1.5 text-xs text-red-500">
                      Password must be at least 8 characters.
                    </p>
                  )}
              </div>

              {/* CONFIRM PASSWORD */}

              <div>
                <label
                  htmlFor="confirmPassword"
                  className="mb-1.5 block text-xs font-bold text-slate-700 sm:text-sm"
                >
                  Confirm Password
                </label>

                <input
                  id="confirmPassword"
                  type="password"
                  name="confirmPassword"
                  placeholder="••••••••"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  autoComplete="new-password"
                  required
                  className={`w-full rounded-xl border bg-slate-50 px-3.5 py-3 text-sm text-slate-900 outline-none transition focus:border-transparent focus:ring-2 ${
                    formData.confirmPassword.length > 0 &&
                    formData.password !== formData.confirmPassword
                      ? "border-red-400 focus:ring-red-500"
                      : "border-slate-200 focus:ring-indigo-500"
                  }`}
                />

                {formData.confirmPassword.length > 0 &&
                  formData.password !== formData.confirmPassword && (
                    <p className="mt-1.5 text-xs text-red-500">
                      Passwords do not match.
                    </p>
                  )}
              </div>

              {/* TERMS */}

              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  required
                  name="agree"
                  id="agree"
                  className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 text-indigo-600"
                />

                <label
                  htmlFor="agree"
                  className="mt-1 text-sm leading-5 text-gray-600"
                >
                  I agree to the{" "}
                  <a
                    href="/terms"
                    className="font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
                  >
                    Terms & Conditions
                  </a>
                  {" "}and{" "}
                  <a
                    href="/privacy"
                    className="font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
                  >
                    Privacy Policy
                  </a>.
                </label>
              </div>

              {/* SIGNUP BUTTON */}

              <button
                type="submit"
                disabled={loading}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-bold text-white shadow-md shadow-indigo-200 transition-all hover:bg-indigo-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-indigo-400"
              >
                {loading ? (
                  <>
                    <LoaderCircle size={18} className="animate-spin" />
                    Checking Details...
                  </>
                ) : (
                  <>
                    Create Account & Continue
                    <ArrowRight size={17} />
                  </>
                )}
              </button>
            </form>

            {/* DIVIDER */}

            <div className="my-5 flex items-center sm:my-6">
              <div className="flex-1 border-t border-slate-200" />
              <span className="px-3 text-xs text-slate-400">OR</span>
              <div className="flex-1 border-t border-slate-200" />
            </div>

            {/* GOOGLE LOGIN */}

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading}
              className="group flex w-full items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <svg
                className="h-5 w-5 transition-transform duration-200 group-hover:scale-110"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  fill="#4285F4"
                  d="M21.35 12.27c0-.71-.06-1.39-.18-2.05H12v3.88h5.24a4.48 4.48 0 0 1-1.94 2.94v2.45h3.14c1.84-1.69 2.91-4.18 2.91-7.22Z"
                />
                <path
                  fill="#34A853"
                  d="M12 21.6c2.63 0 4.84-.87 6.45-2.35l-3.14-2.45c-.87.58-1.98.92-3.31.92-2.54 0-4.7-1.72-5.47-4.03H3.28v2.53A9.75 9.75 0 0 0 12 21.6Z"
                />
                <path
                  fill="#FBBC05"
                  d="M6.53 13.69a5.86 5.86 0 0 1 0-3.38V7.78H3.28a9.75 9.75 0 0 0 0 8.44l3.25-2.53Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 6.28c1.43 0 2.71.49 3.72 1.46l2.79-2.79C16.84 3.43 14.63 2.4 12 2.4a9.75 9.75 0 0 0-8.72 5.38l3.25 2.53C7.3 8 9.46 6.28 12 6.28Z"
                />
              </svg>

              <span>Continue with Google</span>
            </button>

            {/* BOTTOM INFO */}

            <div className="mt-5 border-t border-slate-100 pt-5 text-center sm:mt-6">
              <p className="text-[11px] leading-relaxed text-slate-400 sm:text-xs">
                💡 We'll send an OTP to your selected email or mobile number to verify your account.
              </p>
            </div>
          </div>
        ) : (

          /* ==========================================
              FLOATING OTP SELECTION CARD
          ========================================== */

          <div className="relative w-full">

            {/* FLOATING GLOW */}

            <div className="pointer-events-none absolute -inset-3 rounded-[2.5rem] bg-gradient-to-br from-indigo-200/70 via-violet-100/70 to-blue-200/70 opacity-80 blur-2xl" />

            {/* MAIN FLOATING CARD */}

            <div className="relative overflow-hidden rounded-[28px] border border-white/80 bg-white/95 p-5 shadow-[0_25px_80px_-20px_rgba(79,70,229,0.25)] backdrop-blur-xl sm:rounded-[32px] sm:p-8">

              {/* TOP DECORATIVE LINE */}

              <div className="absolute left-0 top-0 h-1 w-full bg-gradient-to-r from-indigo-500 via-violet-500 to-blue-500" />

              {/* BACK BUTTON */}

              <button
                type="button"
                onClick={handleBack}
                disabled={loading}
                aria-label="Back to signup"
                className="mb-6 flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-50"
              >
                <ArrowLeft size={19} />
              </button>

              {/* STEP INDICATOR */}

              <div className="mb-8 flex items-center justify-center gap-3">

                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-green-100 text-green-600">
                    <CheckCircle2 size={16} />
                  </div>

                  <span className="text-xs font-bold text-green-600">
                    Details
                  </span>
                </div>

                <div className="h-px w-12 bg-gradient-to-r from-green-300 to-indigo-300" />

                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-600 text-white shadow-md shadow-indigo-200">
                    <span className="text-xs font-bold">2</span>
                  </div>

                  <span className="text-xs font-bold text-indigo-600">
                    Verification
                  </span>
                </div>
              </div>

              {/* FLOATING SHIELD ICON */}

              <div className="relative mb-6 flex justify-center">
                <div className="absolute h-24 w-24 animate-pulse rounded-full bg-indigo-200/50 blur-2xl" />

                <div className="relative flex h-[76px] w-[76px] items-center justify-center rounded-[24px] border border-indigo-100 bg-gradient-to-br from-indigo-50 to-violet-100 shadow-lg shadow-indigo-100">
                  <ShieldCheck
                    size={37}
                    strokeWidth={1.7}
                    className="text-indigo-600"
                  />
                </div>
              </div>

              {/* HEADING */}

              <div className="mb-7 text-center">
                <h2 className="text-2xl font-black tracking-tight text-slate-900 sm:text-[28px]">
                  Verify your account
                </h2>

                <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-slate-500">
                  Choose how you would like to receive your one-time password.
                </p>
              </div>

              {/* ACCOUNT DETAILS */}

              <div className="mb-7 rounded-2xl border border-slate-100 bg-gradient-to-r from-slate-50 to-indigo-50/50 p-4">

                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-400">
                    Account details
                  </span>

                  <span className="flex items-center gap-1 rounded-full bg-green-50 px-2 py-1 text-[10px] font-bold text-green-600">
                    <CheckCircle2 size={11} />
                    Available
                  </span>
                </div>

                <p className="text-sm font-bold text-slate-800">
                  {formData.name}
                </p>

                <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                  <Mail size={13} className="shrink-0 text-indigo-500" />
                  <span className="truncate">{formData.email}</span>
                </div>

                <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                  <Smartphone size={13} className="shrink-0 text-indigo-500" />
                  <span>+91 {formData.phone}</span>
                </div>
              </div>

              {/* DELIVERY METHOD */}

              <div className="mb-6 space-y-3">

                <div className="mb-3 flex items-center justify-between">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Choose delivery method
                  </p>

                  <span className="text-[10px] font-medium text-slate-400">
                    Select one
                  </span>
                </div>

                {/* EMAIL OPTION */}

                <button
                  type="button"
                  onClick={() => setDeliveryMethod("email")}
                  disabled={loading}
                  aria-pressed={isEmail}
                  className={`group relative flex w-full items-center gap-4 rounded-2xl border-2 p-4 text-left transition-all duration-200 hover:-translate-y-0.5 disabled:cursor-not-allowed ${
                    isEmail
                      ? "border-indigo-600 bg-indigo-50/80 shadow-lg shadow-indigo-100/80"
                      : "border-slate-200 bg-white hover:border-indigo-300 hover:shadow-md"
                  }`}
                >
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-all ${
                      isEmail
                        ? "bg-indigo-600 text-white shadow-md shadow-indigo-200"
                        : "bg-slate-100 text-slate-500 group-hover:bg-indigo-50 group-hover:text-indigo-600"
                    }`}
                  >
                    <Mail size={23} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-slate-900">
                      Email verification
                    </p>

                    <p className="mt-1 truncate text-xs text-slate-500">
                      {formData.email}
                    </p>

                    <p className="mt-1 text-[11px] font-medium text-slate-400">
                      Receive OTP in your inbox
                    </p>
                  </div>

                  <div
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-all ${
                      isEmail
                        ? "border-indigo-600 bg-indigo-600 text-white"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {isEmail && <CheckCircle2 size={15} />}
                  </div>
                </button>

                {/* SMS OPTION */}

                <button
                  type="button"
                  onClick={() => setDeliveryMethod("sms")}
                  disabled={loading}
                  aria-pressed={!isEmail}
                  className={`group relative flex w-full items-center gap-4 rounded-2xl border-2 p-4 text-left transition-all duration-200 hover:-translate-y-0.5 disabled:cursor-not-allowed ${
                    !isEmail
                      ? "border-indigo-600 bg-indigo-50/80 shadow-lg shadow-indigo-100/80"
                      : "border-slate-200 bg-white hover:border-indigo-300 hover:shadow-md"
                  }`}
                >
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-all ${
                      !isEmail
                        ? "bg-indigo-600 text-white shadow-md shadow-indigo-200"
                        : "bg-slate-100 text-slate-500 group-hover:bg-indigo-50 group-hover:text-indigo-600"
                    }`}
                  >
                    <Smartphone size={23} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-slate-900">
                      SMS verification
                    </p>

                    <p className="mt-1 text-xs text-slate-500">
                      +91 {formData.phone}
                    </p>

                    <p className="mt-1 text-[11px] font-medium text-slate-400">
                      Receive OTP on your mobile
                    </p>
                  </div>

                  <div
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-all ${
                      !isEmail
                        ? "border-indigo-600 bg-indigo-600 text-white"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {!isEmail && <CheckCircle2 size={15} />}
                  </div>
                </button>
              </div>

              {/* CONTINUE BUTTON */}

              <button
                type="button"
                onClick={handleSendOtp}
                disabled={loading}
                className="group flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-indigo-200 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-indigo-200 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <LoaderCircle size={18} className="animate-spin" />
                    Sending OTP...
                  </>
                ) : (
                  <>
                    Continue to verification
                    <ArrowRight
                      size={18}
                      className="transition-transform group-hover:translate-x-1"
                    />
                  </>
                )}
              </button>

              {/* SECURITY FOOTER */}

              <div className="mt-6 flex items-start justify-center gap-2 border-t border-slate-100 pt-5">
                <ShieldCheck
                  size={16}
                  className="mt-0.5 shrink-0 text-green-600"
                />

                <p className="max-w-xs text-center text-[11px] leading-relaxed text-slate-400">
                  Your account will be verified after successful OTP verification. Your information stays protected.
                </p>
              </div>

              {/* BOTTOM BRAND */}

              <div className="mt-5 text-center">
                <p className="text-[10px] font-bold tracking-[0.2em] text-slate-300">
                  ZERIY • MADE SIMPLER & MUCH FASTER
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
