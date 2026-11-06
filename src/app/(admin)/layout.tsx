"use client";

import { useSidebar } from "@/context/SidebarContext";
import AppHeader from "@/layout/AppHeader";
import AppSidebar from "@/layout/AppSidebar";
import Backdrop from "@/layout/Backdrop";
import AutoLogoutListener from "@/components/auth/AutoLogoutListener";
import React, { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useUserRole } from "@/context/UserRoleContext";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isExpanded, isHovered, isMobileOpen } = useSidebar();
  const { isCoach, userSections } = useUserRole();
  const pathname = usePathname();
  const router = useRouter();

  // Guard: strictly forbid superadmin / sensitive financial pages to coaches
  const isForbiddenForCoach = isCoach && (
    pathname === "/dashboard" ||
    pathname.startsWith("/dashboard/") ||
    (pathname.startsWith("/paiements") && !userSections.includes("Paiements")) ||
    (pathname.startsWith("/payroll") && !userSections.includes("Employés") && !userSections.includes("Paiements")) ||
    (pathname.startsWith("/parametres") && !userSections.includes("Paramètres")) ||
    (pathname.startsWith("/rubriques") && !userSections.includes("Rubriques")) ||
    (pathname.startsWith("/statistiques") && !userSections.includes("Dashboard"))
  );

  useEffect(() => {
    if (isForbiddenForCoach) {
      router.replace("/coach");
    }
  }, [isForbiddenForCoach, router]);

  // Dynamic class for main content margin based on sidebar state
  const mainContentMargin = isMobileOpen
    ? "ml-0"
    : isExpanded || isHovered
    ? "lg:ml-[240px]"
    : "lg:ml-[90px]";

  return (
    <div className="min-h-screen xl:flex">
      {/* Auto-logout after 30 minutes of inactivity */}
      <AutoLogoutListener />
      
      {/* Sidebar and Backdrop */}
      <AppSidebar />
      <Backdrop />
      {/* Main Content Area */}
      <div
        className={`flex-1 min-w-0 max-w-full overflow-x-hidden transition-all duration-300 ease-in-out ${mainContentMargin} print:ml-0 print:w-full`}
      >
        {/* Header */}
        <AppHeader />
        {/* Page Content */}
        <div className="p-4 mx-auto max-w-(--breakpoint-2xl) md:p-6 w-full min-w-0">
          {isForbiddenForCoach ? (
            <div className="flex items-center justify-center min-h-[300px]">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-500" />
            </div>
          ) : (
            children
          )}
        </div>
      </div>
    </div>
  );
}
