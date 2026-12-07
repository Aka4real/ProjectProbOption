"use client";

import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useApp } from "../../features/capabilities/AppContext";
import { PositionsDrawer } from "../positions/PositionsDrawer";
import { AppTour } from "../tour/AppTour";
import { MarketSelectorSheet } from "../trade/MarketSelectorSheet";
import { ToastStack } from "../ui/Primitives";
import { Footer } from "./Footer";
import { MobileBottomNav } from "./MobileBottomNav";
import { SideNavDrawer } from "./SideNavDrawer";
import { SystemBanners } from "./SystemBanners";
import { TopHeader } from "./TopHeader";
import { WalletConnectSheet } from "./WalletConnectSheet";

/** Routes that render their own chrome (marketing landing, auth, onboarding) instead of the trading shell. */
const BARE_ROUTES = ["/login", "/signup", "/forgot-password", "/reset-password", "/onboarding"];
export function isBareRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return pathname === "/" || BARE_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

export function AppShell({ children }: { children: ReactNode }) {
  const { toasts, dismissToast } = useApp();
  const pathname = usePathname();
  const [navDrawerOpen, setNavDrawerOpen] = useState(false);

  if (isBareRoute(pathname)) {
    return (
      <div className="min-h-[100dvh] overflow-x-clip text-ink">
        {children}
        <WalletConnectSheet />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-clip text-ink">
      <TopHeader onOpenNavDrawer={() => setNavDrawerOpen(true)} />
      <SystemBanners />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 md:px-6 md:py-7 lg:px-8">
        {children}
      </main>
      <Footer />
      <MobileBottomNav
        navDrawerOpen={navDrawerOpen}
        onOpenNavDrawer={() => setNavDrawerOpen((v) => !v)}
      />
      <SideNavDrawer open={navDrawerOpen} onClose={() => setNavDrawerOpen(false)} />
      <MarketSelectorSheet />
      <PositionsDrawer />
      <WalletConnectSheet />
      <AppTour />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
