import { motion } from "framer-motion";

export function Footer() {
  return (
    <footer className="mt-auto py-1 border-t border-[var(--b-divider)] opacity-90 transition-opacity duration-300">
      <div className="flex flex-col md:flex-row items-center justify-between gap-2 text-[7.5px] font-bold uppercase tracking-[0.3em] text-t-muted">
        <div className="flex items-center gap-1.5">
          <motion.div
            animate={{ opacity: [0.6, 1, 0.6] }}
            transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
            className="h-1 w-1 rounded-full bg-accent shadow-[0_0_4px_var(--accent)]"
          />
          <span className="text-accent/80">Call Routing &amp; Attribution</span>
        </div>

        <div className="select-none opacity-80">
          &copy; {new Date().getFullYear()} VOS Connect
        </div>

        <div className="flex items-center gap-1.5">
          <span className="opacity-80">Lead tracking</span>
        </div>
      </div>
    </footer>
  );
}
