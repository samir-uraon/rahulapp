"use client";

import CustomerSessionGuard from "@/components/CustomerSessionGuard";
import { SessionProvider } from "next-auth/react";

export default function Providers({ children }) {
  return (
<SessionProvider
  refetchInterval={30}
  refetchOnWindowFocus={true}
>
      {children}
      <CustomerSessionGuard />
    </SessionProvider>
  );
}