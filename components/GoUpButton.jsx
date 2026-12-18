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
      className="fixed bottom-7 right-7 z-[99999] flex h-12 w-12 items-center justify-center rounded-full bg-gray-500 text-white shadow-xl transition-all duration-200 hover:bg-gray-700 active:scale-95"
    >
      <ArrowUp size={22} strokeWidth={2.5} />
    </button>
  );
}