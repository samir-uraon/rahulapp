"use client";

import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";

export default function GoUpButton() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setShow(window.scrollY > 100);
    };

    handleScroll();

    window.addEventListener("scroll", handleScroll, {
      passive: true,
    });

    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  const handleClick = () => {
    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  if (!show) return null;

  return (
    <button
      type="button"
      aria-label="Go to top"
      title="Go to top"
      onClick={handleClick}
      className="fixed bottom-8 right-8 z-[99999] m-0 flex h-11 w-11 appearance-none items-center justify-center rounded-full border-0 bg-gray-500 p-0 text-white shadow-xl transition-all duration-200 hover:bg-gray-700 active:scale-95 sm:bottom-6 sm:right-6 sm:h-10 sm:w-10 lg:bottom-7 lg:right-7 lg:h-11 lg:w-11"
    >
      <ArrowUp className="h-5 w-5 sm:h-5 sm:w-5 lg:h-[22px] lg:w-[22px]" strokeWidth={2.5} />
    </button>
  );
}