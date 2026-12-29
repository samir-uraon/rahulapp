
"use client";

import { Suspense, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { toast } from "react-hot-toast";
import {
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  Smartphone,
  Mail,
  LoaderCircle,
  CheckCircle2,
  LockKeyhole,
} from "lucide-react";

function VerifyOTPContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const inputRefs = useRef([]);

  // ==========================================
  // URL PARAMETERS
  // ==========================================

  const email = searchParams.get("email") || "";
  const phone = searchParams.get("phone") || "";

  const identifier =
    searchParams.get("identifier") || email || phone;

  const deliveryMethod = (
    searchParams.get("method") ||
    searchParams.get("deliveryMethod") ||
    (phone && !email ? "sms" : "email")
  ).toLowerCase();

  const isSms = deliveryMethod === "sms";
  const isEmail = deliveryMethod === "email";

  const normalizedIdentifier = isSms
    ? identifier.replace(/\D/g, "")
    : identifier.trim().toLowerCase();

  // ==========================================
  // STATE
  // ==========================================

  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [loading, setLoading] = useState(false);

  const otpValue = otp.join("");

  // ==========================================
  // VALIDATION
  // ==========================================

  const isValidIdentifier = () => {
    if (!identifier) return false;

    if (isSms) {
      return /^[6-9]\d{9}$/.test(normalizedIdentifier);
    }

    if (isEmail) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        normalizedIdentifier
      );
    }

    return false;
  };

  // ==========================================
  // OTP INPUT HANDLING
  // ==========================================

  const handleOtpChange = (value, index) => {
    const digit = value.replace(/\D/g, "");

    if (!digit) {
      const updatedOtp = [...otp];
      updatedOtp[index] = "";
      setOtp(updatedOtp);
      return;
    }

    // Support pasting a complete OTP.
    if (digit.length > 1) {
      const pastedOtp = digit.slice(0, 6).split("");
      const updatedOtp = ["", "", "", "", "", ""];

      pastedOtp.forEach((item, i) => {
        updatedOtp[i] = item;
      });

      setOtp(updatedOtp);

      const nextIndex = Math.min(pastedOtp.length, 5);
      inputRefs.current[nextIndex]?.focus();
      return;
    }

    const updatedOtp = [...otp];
    updatedOtp[index] = digit;
    setOtp(updatedOtp);

    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (e, index) => {
    if (e.key === "Backspace" && !otp[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }

    if (e.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }

    if (e.key === "ArrowRight" && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e) => {
    e.preventDefault();

    const pasted = e.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, 6);

    if (!pasted) return;

    const updatedOtp = ["", "", "", "", "", ""];

    pasted.split("").forEach((digit, index) => {
      updatedOtp[index] = digit;
    });

    setOtp(updatedOtp);

    inputRefs.current[Math.min(pasted.length, 5)]?.focus();
  };

  // ==========================================
  // VERIFY OTP
  // ==========================================


const handleVerifyOTP = async (e) => {
  e.preventDefault();

  if (loading) return;

  if (!isValidIdentifier()) {
    toast.error("Invalid email or mobile number.");
    return;
  }

  if (!/^\d{6}$/.test(otpValue)) {
    toast.error("Please enter the complete 6-digit OTP.");
    return;
  }

  setLoading(true);

  try {
    const response = await fetch("/api/verify-otp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        identifier: normalizedIdentifier,
        deliveryMethod,
        otp: otpValue,
      }),
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      toast.error(data.message || "Invalid or expired OTP.");
      return;
    }

    toast.success("Verification successful!");

    // Retrieve password saved during signup.
    const password = sessionStorage.getItem("signupPassword");

    if (!password) {
      toast.error("Verification successful. Please login manually.");
      router.replace("/login");
      return;
    }

    // Automatically login.
    const loginResult = await signIn("credentials", {
      identifier: normalizedIdentifier,
      password,
      redirect: false,
    });

    if (loginResult?.error || !loginResult?.ok) {
      toast.error("Verification successful. Please login manually.");
      router.replace("/login");
      return;
    }

    // Remove temporary password.
    sessionStorage.removeItem("signupPassword");

    toast.success("Welcome to Zeriy!");

    // Redirect after successful authentication.
    router.replace("/");
    router.refresh();

  } catch (error) {
    console.error("OTP verification error:", error);
    toast.error("Something went wrong. Please try again.");
  } finally {
    setLoading(false);
  }
};


  // ==========================================
  // UI
  // ==========================================

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-gradient-to-br from-slate-50 via-indigo-50/60 to-violet-100/70 px-4 py-8 sm:px-6">

      {/* BACKGROUND DECORATION */}

      <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-indigo-300/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-violet-300/25 blur-3xl" />

      <div className="relative w-full max-w-md">

        {/* FLOATING CARD */}

        <div className="overflow-hidden rounded-[28px] border border-white/80 bg-white/95 shadow-[0_25px_80px_-20px_rgba(79,70,229,0.22)] backdrop-blur-xl sm:rounded-[32px]">

          {/* TOP GRADIENT */}

          <div className="h-1.5 w-full bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500" />

          <div className="p-5 sm:p-8 md:p-9">

            {/* BACK BUTTON */}

            <button
              type="button"
              disabled={loading}
              onClick={() => router.push("/signup")}
              className="mb-7 inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-50 sm:text-sm"
            >
              <ArrowLeft size={16} />
              Back to Sign Up
            </button>

            {/* HEADER */}

            <div className="mb-8 text-center">

              <div className="relative mx-auto mb-5 flex h-[76px] w-[76px] items-center justify-center rounded-[26px] bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-200">

                {isSms ? (
                  <Smartphone size={32} strokeWidth={1.8} />
                ) : (
                  <Mail size={32} strokeWidth={1.8} />
                )}

                <div className="absolute -bottom-2 -right-2 flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-white bg-emerald-500 text-white">
                  <CheckCircle2 size={16} />
                </div>

              </div>

              <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-indigo-100 bg-indigo-50 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-indigo-600 sm:text-xs">
                <ShieldCheck size={13} />
                Secure Verification
              </div>

              <h1 className="text-2xl font-black tracking-tight text-slate-900 sm:text-[28px]">
                {isSms
                  ? "Verify Your Mobile"
                  : "Verify Your Email"}
              </h1>

              <p className="mx-auto mt-2 max-w-xs text-xs leading-relaxed text-slate-500 sm:text-sm">
                We've sent a 6-digit verification code to your{" "}
                {isSms ? "mobile number" : "email address"}.
              </p>

            </div>

            {/* DESTINATION CARD */}

            <div className="mb-7 rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-50/80 to-violet-50/80 p-4">

              <div className="flex items-center gap-3">

                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-indigo-600 shadow-sm">
                  {isSms ? (
                    <Smartphone size={19} />
                  ) : (
                    <Mail size={19} />
                  )}
                </div>

                <div className="min-w-0 flex-1">

                  <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Code sent to
                  </p>

                  <p className="break-all text-sm font-bold text-slate-800 sm:text-base">
                    {identifier}
                  </p>

                </div>

                <CheckCircle2
                  size={19}
                  className="shrink-0 text-emerald-500"
                />

              </div>

            </div>

            {/* OTP FORM */}

            <form onSubmit={handleVerifyOTP}>

              <div className="mb-6">

                <div className="mb-3 flex items-center justify-between">

                  <label className="text-sm font-bold text-slate-800">
                    Enter verification code
                  </label>

                  <span className="text-[10px] font-semibold text-slate-400">
                    6 DIGITS
                  </span>

                </div>

                {/* OTP INPUT BOXES */}

                <div className="flex justify-between gap-1.5 sm:gap-2">

                  {otp.map((digit, index) => (
                    <input
                      key={index}
                      ref={(element) => {
                        inputRefs.current[index] = element;
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={index === 0 ? "one-time-code" : "off"}
                      maxLength={6}
                      value={digit}
                      autoFocus={index === 0}
                      disabled={loading}
                      aria-label={`OTP digit ${index + 1}`}
                      onChange={(e) =>
                        handleOtpChange(e.target.value, index)
                      }
                      onKeyDown={(e) =>
                        handleOtpKeyDown(e, index)
                      }
                      onPaste={index === 0 ? handleOtpPaste : undefined}
                      className={`h-12 min-w-0 flex-1 rounded-xl border text-center text-lg font-extrabold text-slate-900 outline-none transition-all sm:h-14 sm:rounded-2xl sm:text-xl ${
                        digit
                          ? "border-indigo-400 bg-indigo-50/70 shadow-sm"
                          : "border-slate-200 bg-slate-50"
                      } focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:opacity-60`}
                    />
                  ))}

                </div>

                <div className="mt-3 flex items-center justify-between">

                  <p className="text-[10px] text-slate-400 sm:text-xs">
                    Enter the code you received.
                  </p>

                  <p className="text-[10px] font-bold text-indigo-600 sm:text-xs">
                    {otpValue.length}/6 entered
                  </p>

                </div>

              </div>

              {/* VERIFY BUTTON */}

              <button
                type="submit"
                disabled={
                  loading ||
                  otpValue.length !== 6 ||
                  !isValidIdentifier()
                }
                className="group flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-200 transition-all hover:-translate-y-0.5 hover:from-indigo-700 hover:to-violet-700 hover:shadow-xl active:translate-y-0 disabled:cursor-not-allowed disabled:from-indigo-400 disabled:to-violet-400 disabled:shadow-none sm:rounded-2xl sm:py-4 sm:text-base"
              >

                {loading ? (
                  <>
                    <LoaderCircle size={19} className="animate-spin" />
                    Verifying...
                  </>
                ) : (
                  <>
                    Verify OTP
                    <ArrowRight
                      size={18}
                      className="transition-transform group-hover:translate-x-1"
                    />
                  </>
                )}

              </button>

            </form>

            {/* SECURITY INFO */}

            <div className="mt-7 border-t border-slate-100 pt-5">

              <div className="flex items-start justify-center gap-2 text-center">

                <LockKeyhole
                  size={14}
                  className="mt-0.5 shrink-0 text-emerald-500"
                />

                <p className="max-w-xs text-[10px] leading-relaxed text-slate-400 sm:text-xs">
                  Your verification code is private. Never share your OTP
                  with anyone, including Zeriy support.
                </p>

              </div>

            </div>

          </div>

        </div>

        {/* BRANDING */}

        <div className="mt-6 text-center">

          <p className="text-sm font-black tracking-[0.2em] text-slate-700">
            ZERIY
          </p>

          <p className="mt-1 text-[10px] font-medium text-slate-400 sm:text-xs">
            Made Simpler & Much Faster
          </p>

        </div>

      </div>

    </main>
  );
}

// ==========================================
// MAIN PAGE - SUSPENSE
// ==========================================

export default function VerifyOTP() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-slate-50 to-indigo-50">
          <div className="flex flex-col items-center gap-3">
            <div className="h-9 w-9 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
            <p className="text-xs font-semibold text-slate-400">
              Loading verification...
            </p>
          </div>
        </main>
      }
    >
      <VerifyOTPContent />
    </Suspense>
  );
}
