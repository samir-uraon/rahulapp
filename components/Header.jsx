"use client";

import Image from "next/image";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowLeft, ChevronRight } from "lucide-react";

export default function Header({ showBack = false, onBack }) {
  const { data: session } = useSession();

  const userName = session?.user?.name || "User";
  const initial = userName.charAt(0).toUpperCase();

  const avatar = (
    <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 via-indigo-500 to-blue-500 p-[2px] shadow-md shadow-indigo-500/20 transition-all duration-300 group-hover:scale-105 group-hover:shadow-lg group-hover:shadow-indigo-500/30">
      <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-white text-sm font-bold text-indigo-600">
        {session?.user?.image ? (
          <img
            src={session.user.image}
            alt={userName}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        ) : (
          initial
        )}
      </div>
    </div>
  );

  return (
    <header className="sticky top-0 z-50 w-full border-b border-indigo-100/70 bg-white/85 shadow-[0_4px_24px_rgba(79,70,229,0.04)] backdrop-blur-xl">
      <div className="mx-auto flex h-[68px] w-full max-w-7xl items-center justify-between gap-3 px-3 sm:h-[76px] sm:px-6 lg:px-8">

        {/* LEFT SIDE */}
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">

          {showBack && (
            <button
              onClick={onBack || (() => window.history.back())}
              aria-label="Go back"
              className="group flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-600 shadow-sm transition-all duration-200 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-600 active:scale-95"
            >
              <ArrowLeft
                size={19}
                className="transition-transform duration-200 group-hover:-translate-x-0.5"
              />
            </button>
          )}

          {/* LOGO */}
          <Link
            href="/"
            className="group flex min-w-0 items-center gap-2.5"
          >
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl transition-transform duration-300 group-hover:scale-105 sm:h-10 sm:w-10">
              <Image
                src="/logo.png"
                alt="Zeriy"
                fill
                priority
                sizes="44px"
                className="object-contain"
              />
            </div>

            <div className="min-w-0">
              <h1 className="bg-gradient-to-r from-indigo-700 via-violet-600 to-indigo-500 bg-clip-text text-[21px] font-extrabold leading-tight tracking-tight text-transparent sm:text-2xl">
                Zeriy
              </h1>

              <p className="truncate text-[10px] font-medium tracking-wide text-gray-400 sm:block">
                Made Simpler & Much Faster
              </p>
            </div>
          </Link>
        </div>

        {/* RIGHT SIDE */}
        <div className="flex shrink-0 items-center gap-2">

          {/* DESKTOP PROFILE */}
          <Link
            href="/profile"
            className="group hidden items-center gap-3 rounded-2xl border border-gray-100 bg-white/80 py-1.5 pl-2 pr-3 shadow-sm transition-all duration-300 hover:border-indigo-200 hover:bg-indigo-50/70 hover:shadow-md hover:shadow-indigo-100/50 sm:flex"
          >
            {avatar}

            <div className="max-w-[130px]">
              <p className="truncate text-sm font-semibold text-gray-800 transition-colors group-hover:text-indigo-700">
                {userName}
              </p>
              <p className="text-[10px] font-medium text-gray-400">
                View profile
              </p>
            </div>

            <ChevronRight
              size={17}
              className="text-gray-400 transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-indigo-600"
            />
          </Link>

          {/* MOBILE PROFILE */}
          <Link
            href="/profile"
            aria-label="Open profile"
            className="group flex rounded-full p-[2px] transition-transform duration-200 hover:scale-105 active:scale-95 sm:hidden"
          >
            {avatar}
          </Link>
        </div>
      </div>
    </header>
  );
}