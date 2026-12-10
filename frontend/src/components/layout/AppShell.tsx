import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Sidebar } from "./Sidebar";
import { Footer } from "./Footer";

interface Props {
  children: React.ReactNode;
  /** Changing this key re-runs the page transition. */
  pageKey?: string;
  /** Tables that need the full window width. */
  wide?: boolean;
}

export function AppShell({ children, pageKey, wide = false }: Props) {
  return (
    <div className="flex h-screen overflow-hidden bg-surface-page text-t-primary transition-colors duration-150">
      <Sidebar />

      <main className="flex-1 overflow-y-auto">
        <div className={`flex flex-col min-h-full p-8 pb-2 mx-auto ${wide ? "max-w-[1700px]" : "max-w-7xl"}`}>
          <div className="flex-1">
            {/* No lingering `filter`/`transform`: they crop fixed pop-ups to page height. */}
            <AnimatePresence mode="wait">
              <motion.div
                key={pageKey ?? "page"}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </div>

          <Footer />
        </div>
      </main>
    </div>
  );
}
