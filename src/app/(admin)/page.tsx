"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useUserRole } from "@/context/UserRoleContext";

export default function HomePage() {
  const router = useRouter();
  const { isCoach } = useUserRole();

  useEffect(() => {
    if (isCoach) {
      router.replace("/coach");
    } else {
      router.replace("/dashboard");
    }
  }, [isCoach, router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-500" />
    </div>
  );
}
