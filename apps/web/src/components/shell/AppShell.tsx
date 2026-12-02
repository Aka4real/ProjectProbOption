"use client";

import type { ReactNode } from "react";
import { useApp } from "../../features/capabilities/AppContext";
import { PositionsDrawer } from "../positions/PositionsDrawer";
import { ToastStack } from "../ui/Primitives";
import { Footer } from "./Footer";
import { MobileBottomNav } from "./MobileBottomNav";
import { SystemBanners } from "./SystemBanners";
import { TopHeader } from "./TopHeader";
import { WalletConnectSheet } from "./WalletConnectSheet";

/**
 * Global Mobile-First Editorial AppShell (Section 3 of Master_Design_Specification.md).
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { toasts, dismissToast } = useApp();

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-clip bg-[#FAF9F6] text-[#141413]">
      <TopHeader />
      <SystemBanners />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 md:px-6 md:py-6 lg:px-8">
        {children}
      </main>
      <Footer />
      <MobileBottomNav />
      <PositionsDrawer />
      <WalletConnectSheet />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
