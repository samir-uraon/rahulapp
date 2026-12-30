"use client";

import { useState, useEffect, useCallback } from "react";
import { useSession } from "next-auth/react";
import { Bell, BellOff, LoaderCircle } from "lucide-react";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);

  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const rawData = window.atob(base64);

  return Uint8Array.from(rawData, (char) => char.charCodeAt(0));
}

function arrayBufferToBase64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";

  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });

  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function isIOSDevice() {
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isInstalledApp() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

function getBrowserSupport() {
  if (!window.isSecureContext) {
    return "Notifications require HTTPS or localhost.";
  }

  if (!("Notification" in window)) {
    return "This browser does not support notifications.";
  }

  if (!("serviceWorker" in navigator)) {
    return "Service workers are not supported.";
  }

  if (!("PushManager" in window)) {
    return "Web Push is not supported.";
  }

  if (isIOSDevice() && !isInstalledApp()) {
    return "Add Zeriy to your Home Screen to enable notifications.";
  }

  return null;
}

function requestNativePushToken() {
  return new Promise((resolve, reject) => {
    const bridge = window.ReactNativeWebView;

    if (typeof bridge?.postMessage !== "function") {
      reject(new Error("Zeriy mobile app not detected."));
      return;
    }

    let timeout;

    const cleanup = () => {
      clearTimeout(timeout);
      window.removeEventListener("ZERIY_PUSH_TOKEN", handleToken);
      window.removeEventListener("ZERIY_PUSH_ERROR", handleError);
    };

    const handleToken = (event) => {
      cleanup();

      if (typeof event.detail !== "string" || !event.detail) {
        reject(new Error("Empty Expo push token."));
        return;
      }

      resolve(event.detail);
    };

    const handleError = (event) => {
      cleanup();
      reject(
        new Error(
          event.detail || "Native notification registration failed."
        )
      );
    };

    timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Mobile notification registration timed out."));
    }, 30000);

    window.addEventListener("ZERIY_PUSH_TOKEN", handleToken);
    window.addEventListener("ZERIY_PUSH_ERROR", handleError);

    bridge.postMessage("ZERIY_REGISTER_PUSH");
  });
}

export default function EnableNotifications({
  webPushEnabled = false,
  expoPushEnabled = false,
  updateSession,
  compact = false,
}) {
  const { data: session, status, update } = useSession();

  const [isNativeApp, setIsNativeApp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [webEnabled, setWebEnabled] = useState(Boolean(webPushEnabled));
  const [expoEnabled, setExpoEnabled] = useState(Boolean(expoPushEnabled));
  const [message, setMessage] = useState("");

  const syncSession = updateSession || update;

  useEffect(() => {
    setIsNativeApp(
      typeof window.ReactNativeWebView?.postMessage === "function"
    );
  }, []);

  const enabled = isNativeApp ? expoEnabled : webEnabled;

  useEffect(() => {
    if (isNativeApp) {
      setExpoEnabled(Boolean(expoPushEnabled));
      return;
    }

    let cancelled = false;

    async function syncWebDeviceStatus() {
      if (getBrowserSupport()) {
        if (!cancelled) setWebEnabled(false);
        return;
      }

      if (Notification.permission !== "granted") {
        if (!cancelled) setWebEnabled(false);
        return;
      }

      try {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const subscription = await registration?.pushManager.getSubscription();
        if (!cancelled) setWebEnabled(Boolean(subscription));
      } catch {
        if (!cancelled) setWebEnabled(false);
      }
    }

    syncWebDeviceStatus();

    return () => {
      cancelled = true;
    };
  }, [isNativeApp, expoPushEnabled, webPushEnabled]);

  const updateServerSession = useCallback(
    async (field, value) => {
      if (session?.user?.[field] === value) {
        return;
      }

      try {
        await syncSession({
          trigger: "update",
          [field]: value,
        });
      } catch (error) {
        console.error("Session update error:", error);
      }
    },
    [session?.user, syncSession]
  );

  async function enableNativeNotifications() {
    const token = await requestNativePushToken();

    const response = await fetch("/api/notifications/native-subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ token }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.success) {
      throw new Error(data.message || "Unable to save Expo push token.");
    }

    setExpoEnabled(true);
    await updateServerSession("expoPushEnabled", true);
    setMessage("Mobile notifications enabled successfully!");
  }

  async function disableNativeNotifications() {
    const token = await requestNativePushToken();

    const response = await fetch("/api/notifications/native-subscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ token }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.success) {
      throw new Error(
        data.message || "Unable to disable mobile notifications."
      );
    }

    setExpoEnabled(false);
    await updateServerSession("expoPushEnabled", false);
    setMessage("Mobile notifications disabled successfully!");
  }

  async function enableWebNotifications() {
    const unsupported = getBrowserSupport();

    if (unsupported) {
      throw new Error(unsupported);
    }

    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();

    if (!publicKey) {
      throw new Error("VAPID public key is missing.");
    }

    const applicationServerKey = urlBase64ToUint8Array(publicKey);

    let permission = Notification.permission;

    if (permission === "default") {
      permission = await Notification.requestPermission();
    }

    if (permission !== "granted") {
      throw new Error(
        permission === "denied"
          ? "Notifications are blocked. Allow them in browser settings."
          : "Notification permission was not granted."
      );
    }

    const registration = await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
    });

    await navigator.serviceWorker.ready;

    let subscription = await registration.pushManager.getSubscription();

    if (subscription) {
      const existingKey = subscription.options?.applicationServerKey;

      const existingPublicKey = existingKey
        ? arrayBufferToBase64Url(existingKey)
        : "";

      const normalizedPublicKey =
        arrayBufferToBase64Url(applicationServerKey);

      if (existingPublicKey && existingPublicKey !== normalizedPublicKey) {
        await subscription.unsubscribe();
        subscription = null;
      }
    }

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }

    const response = await fetch("/api/notifications/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify(subscription.toJSON()),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.success) {
      throw new Error(
        data.message || "Unable to save web push subscription."
      );
    }

    setWebEnabled(true);
    await updateServerSession("webPushEnabled", true);
    setMessage("Website notifications enabled successfully!");
  }

  async function disableWebNotifications() {
    let registration = null;
    let subscription = null;

    if ("serviceWorker" in navigator) {
      registration = await navigator.serviceWorker.getRegistration("/");
      subscription = await registration?.pushManager.getSubscription();
    }

    const response = await fetch("/api/notifications/subscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify(subscription ? subscription.toJSON() : {}),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.success) {
      throw new Error(
        data.message || "Unable to disable web notifications."
      );
    }

    if (subscription) {
      await subscription.unsubscribe();
    }

    setWebEnabled(false);
    await updateServerSession("webPushEnabled", false);
    setMessage("Website notifications disabled successfully!");
  }

  async function handleToggle() {
    if (loading) return;

    try {
      setLoading(true);
      setMessage("");

      if (status !== "authenticated" || !session?.user) {
        throw new Error("Please login first.");
      }

      if (session.user.role === "owner") {
        throw new Error("Notification settings are unavailable.");
      }

      if (isNativeApp) {
        if (enabled) {
          await disableNativeNotifications();
        } else {
          await enableNativeNotifications();
        }
      } else {
        if (enabled) {
          await disableWebNotifications();
        } else {
          await enableWebNotifications();
        }
      }
    } catch (error) {
      console.error("Notification error:", error);
      setMessage(error.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  if (
    status !== "authenticated" ||
    !session?.user ||
    session.user.role === "owner"
  ) {
    return null;
  }

  if (compact) {
    return (
      <div className="relative flex w-full min-w-0 items-center sm:w-auto">
        <div
          className={`flex min-h-[40px] w-full min-w-0 items-center justify-between gap-3 rounded-xl border px-3 py-2 shadow-sm sm:w-auto sm:gap-3 sm:px-3.5 ${
            enabled
              ? "border-indigo-200 bg-indigo-50 text-indigo-700"
              : "border-slate-200 bg-white text-slate-600"
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {loading ? (
              <LoaderCircle
                size={16}
                className="shrink-0 animate-spin text-indigo-600"
              />
            ) : enabled ? (
              <Bell
                size={16}
                className="shrink-0 text-indigo-600"
              />
            ) : (
              <BellOff
                size={16}
                className="shrink-0 text-slate-400"
              />
            )}

            <span className="truncate whitespace-nowrap text-[13px] font-semibold leading-5 sm:text-sm">
              {loading
                ? "Saving..."
                : enabled
                  ? "Alerts On"
                  : "Alerts Off"}
            </span>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={
              enabled
                ? "Disable push notifications"
                : "Enable push notifications"
            }
            onClick={handleToggle}
            disabled={loading}
            className={`relative inline-flex h-[22px] w-[40px] shrink-0 cursor-pointer appearance-none items-center rounded-full border-0 p-0 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${
              enabled ? "bg-indigo-600" : "bg-slate-300"
            }`}
          >
            <span
              className={`pointer-events-none absolute left-[3px] h-[16px] w-[16px] rounded-full bg-white shadow-sm transition-transform duration-200 ${
                enabled ? "translate-x-[18px]" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {message && (
          <p
            role="status"
            aria-live="polite"
            className={`pointer-events-none absolute right-0 top-full z-50 mt-2 w-max max-w-[calc(100vw-32px)] break-words rounded-lg border px-3 py-2 text-[11px] font-medium leading-4 shadow-lg ${
              message.includes("successfully")
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-red-200 bg-red-50 text-red-600"
            }`}
          >
            {message}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
              enabled
                ? "bg-violet-100 text-violet-700"
                : "bg-gray-100 text-gray-500"
            }`}
          >
            {loading ? (
              <LoaderCircle size={19} className="animate-spin" />
            ) : enabled ? (
              <Bell size={19} />
            ) : (
              <BellOff size={19} />
            )}
          </div>

          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900">
              Notifications
            </p>

            <p className="mt-0.5 text-xs text-gray-500">
              {loading
                ? "Updating notification settings..."
                : enabled
                  ? "You will receive notifications"
                  : "Notifications are currently turned off"}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Toggle push notifications"
          onClick={handleToggle}
          disabled={loading}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-all duration-200 focus:outline-none focus:ring-4 focus:ring-violet-100 disabled:cursor-not-allowed disabled:opacity-60 ${
            enabled ? "bg-violet-600" : "bg-gray-300"
          }`}
        >
          <span
            className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
              enabled ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      </div>

      {message && (
        <p
          role="status"
          aria-live="polite"
          className={`px-1 text-xs ${
            message.includes("successfully")
              ? "text-emerald-600"
              : "text-red-500"
          }`}
        >
          {message}
        </p>
      )}
    </div>
  );
}