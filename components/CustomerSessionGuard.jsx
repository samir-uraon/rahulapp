"use client";

import { useEffect } from "react";
import { useSession, signOut } from "next-auth/react";

export default function CustomerSessionGuard() {
  const { data: session } = useSession();

  useEffect(() => {
    if (session?.user?.accountSuspended === true) {
      signOut({ callbackUrl: "/login" });
    }
  }, [session?.user?.accountSuspended]);

  return null;
}