import React, { useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard,
  Phone,
  Settings,
  LogOut,
  ChevronRight,
  Sun,
  Moon,
} from "lucide-react";
import { useAuth } from "../../auth";
import { useUi } from "../../store/ui";
import type { User } from "../../api";

/** Google picture, or the initial when there is none or it fails to load. */
function UserAvatar({ user, size }: { user: User | null | undefined; size: number }) {
  const [imgFailed, setImgFailed] = useState(false);
  const initial = (user?.full_name || user?.email || "U").charAt(0).toUpperCase();

  if (user?.avatar_url && !imgFailed) {
    return (
      <img
        src={user.avatar_url}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="shrink-0 rounded-full object-cover shadow-[var(--shadow-ring)]"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <div
      className="shrink-0 rounded-full bg-[var(--surface-soft)] overflow-hidden flex items-center justify-center shadow-[var(--shadow-ring)]"
      style={{ width: size, height: size }}
    >
      <span className="text-[11px] font-semibold text-t-primary">{initial}</span>
    </div>
  );
}

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactElement;
}

const ITEMS: NavItem[] = [
  { to: "/campaigns", label: "Campaigns", icon: <LayoutDashboard size={15} /> },
  { to: "/leads", label: "Leads", icon: <Phone size={15} /> },
  { to: "/settings", label: "Settings", icon: <Settings size={15} /> },
];

const navContainer = {
  hidden: {},
  show: { transition: { staggerChildren: 0.045 } },
};
const navItemVariant = {
  hidden: { opacity: 0, x: -6 },
  show: { opacity: 1, x: 0, transition: { duration: 0.28, ease: [0.16, 1, 0.3, 1] as const } },
};

export function Sidebar() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme, sidebarCollapsed, setSidebarCollapsed } = useUi();
  const location = useLocation();

  const themeButtonRef = useRef<HTMLButtonElement>(null);

  // The new theme grows out of the button in a circle; the button itself stays still.
  const handleThemeToggle = () => {
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rect = themeButtonRef.current?.getBoundingClientRect();
    if (!doc.startViewTransition || reduceMotion || !rect) return toggleTheme();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    doc.startViewTransition(toggleTheme).ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 480, easing: "cubic-bezier(0.16, 1, 0.3, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    });
  };

  const inkText = "var(--t-primary)";

  return (
    <aside
      className={[
        "flex h-screen flex-col bg-[var(--surface-sidebar)] border-r border-[var(--b-strong)]",
        "shrink-0 transition-[width] duration-200",
        sidebarCollapsed ? "w-[60px]" : "w-[220px]",
      ].join(" ")}
    >
      <div
        className={[
          "flex shrink-0 items-center border-b border-[var(--b-divider)]",
          sidebarCollapsed ? "flex-col justify-center gap-1 px-2 py-2.5" : "h-14 justify-between px-4",
        ].join(" ")}
      >
        <AnimatePresence mode="wait">
          {sidebarCollapsed ? (
            <motion.span
              key="mark"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="font-bold text-[13px] tracking-[-0.5px] select-none"
              style={{ color: "var(--accent)" }}
            >
              VOS
            </motion.span>
          ) : (
            <motion.div
              key="wordmark"
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -4 }}
              transition={{ duration: 0.18 }}
              className="flex items-baseline gap-1 select-none flex-1"
            >
              <span
                className="font-bold text-[15px] tracking-[-0.5px]"
                style={{ color: "var(--accent)" }}
              >
                VOS
              </span>
              <span className="text-[12px] font-normal tracking-[-0.2px] text-t-muted">
                Connect
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        <motion.button
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          whileHover={{ scale: 1.12 }}
          whileTap={{ scale: 0.92 }}
          transition={{ type: "spring", stiffness: 400, damping: 20 }}
          className="flex h-7 w-7 items-center justify-center rounded text-t-muted hover:text-t-primary hover:bg-[var(--hover-overlay)] transition-colors"
          title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <motion.span
            animate={{ rotate: sidebarCollapsed ? 0 : 180 }}
            transition={{ type: "spring", stiffness: 300, damping: 24 }}
            style={{ display: "flex" }}
          >
            <ChevronRight size={14} />
          </motion.span>
        </motion.button>
      </div>

      <nav className="flex-1 min-h-0 overflow-y-auto custom-scrollbar py-2 px-2">
        <motion.div className="space-y-px" variants={navContainer} initial="hidden" animate="show">
          {ITEMS.map((item) => {
            const isActive = location.pathname.startsWith(item.to);
            return (
              <motion.div key={item.to} variants={navItemVariant}>
                <NavLink
                  to={item.to}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={[
                    "group relative flex w-full items-center gap-2.5 rounded-md px-2.5 py-2",
                    "text-[13px] font-medium transition-colors duration-150",
                    isActive ? "" : "hover:bg-[var(--hover-overlay)]",
                    sidebarCollapsed ? "justify-center" : "",
                  ].join(" ")}
                  style={
                    isActive
                      ? {
                          backgroundColor: "var(--accent-muted)",
                          color: "var(--accent-text)",
                          boxShadow:
                            theme === "dark"
                              ? "0 0 0 1px rgba(96,165,250,0.20), 0 2px 12px rgba(96,165,250,0.18)"
                              : "0 0 0 1px rgba(37,99,235,0.16), 0 2px 8px rgba(37,99,235,0.10)",
                        }
                      : { color: inkText }
                  }
                >
                  {isActive && (
                    <motion.div
                      layoutId="activeNav"
                      className="absolute left-0 top-[20%] bottom-[20%] w-[2px] rounded-r-full"
                      style={{ backgroundColor: "var(--accent)" }}
                      transition={{ type: "spring", stiffness: 400, damping: 35 }}
                    />
                  )}

                  <motion.span
                    className="shrink-0"
                    style={isActive ? { color: "var(--accent)" } : {}}
                    whileHover={{ scale: 1.18, rotate: isActive ? 0 : 8 }}
                    transition={{ type: "spring", stiffness: 500, damping: 18 }}
                  >
                    {item.icon}
                  </motion.span>

                  {!sidebarCollapsed && (
                    <span className="flex-1 text-left font-semibold">{item.label}</span>
                  )}
                </NavLink>
              </motion.div>
            );
          })}
        </motion.div>
      </nav>

      <div className="shrink-0 border-t border-[var(--b-divider)]">
        <div className="p-2 space-y-px">
          {!sidebarCollapsed ? (
            <>
              <div className="flex items-center gap-2.5 px-2 py-2 rounded-md shadow-[var(--shadow-border)] bg-surface-card mb-1">
                <UserAvatar user={user} size={28} />
                <div className="flex flex-col min-w-0 flex-1 gap-0.5">
                  <span
                    className="text-[12px] font-semibold text-t-primary truncate leading-tight"
                    title={user?.full_name || undefined}
                  >
                    {user?.full_name || "Account"}
                  </span>
                  <span
                    className="text-[10.5px] text-t-muted leading-snug break-all"
                    title={user?.email}
                  >
                    {user?.email}
                  </span>
                </div>
              </div>

              <motion.button
                ref={themeButtonRef}
                onClick={handleThemeToggle}
                whileHover={{ x: 2 }}
                whileTap={{ scale: 0.97 }}
                transition={{ type: "spring", stiffness: 400, damping: 22 }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium hover:bg-[var(--hover-overlay)] transition-colors"
                style={{ color: inkText }}
              >
                <motion.span
                  whileHover={{ rotate: 20, scale: 1.15 }}
                  transition={{ type: "spring", stiffness: 400, damping: 15 }}
                  style={{ display: "flex" }}
                >
                  {theme === "light" ? <Moon size={14} /> : <Sun size={14} />}
                </motion.span>
                <span>{theme === "light" ? "Dark mode" : "Light mode"}</span>
              </motion.button>

              <motion.button
                onClick={logout}
                whileHover={{ x: 2 }}
                whileTap={{ scale: 0.97 }}
                transition={{ type: "spring", stiffness: 400, damping: 22 }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium hover:text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/5 transition-colors"
                style={{ color: inkText }}
              >
                <motion.span
                  whileHover={{ x: -3, scale: 1.1 }}
                  transition={{ type: "spring", stiffness: 500, damping: 18 }}
                  style={{ display: "flex" }}
                >
                  <LogOut size={14} />
                </motion.span>
                <span>Sign out</span>
              </motion.button>
            </>
          ) : (
            <div className="flex flex-col items-center gap-2 py-1">
              <UserAvatar user={user} size={28} />

              <motion.button
                ref={themeButtonRef}
                onClick={handleThemeToggle}
                whileHover={{ scale: 1.15, rotate: 20 }}
                whileTap={{ scale: 0.92 }}
                transition={{ type: "spring", stiffness: 400, damping: 15 }}
                title={theme === "light" ? "Dark mode" : "Light mode"}
                className="p-1.5 rounded hover:bg-[var(--hover-overlay)] transition-colors"
                style={{ color: inkText }}
              >
                {theme === "light" ? <Moon size={14} /> : <Sun size={14} />}
              </motion.button>

              <motion.button
                onClick={logout}
                whileHover={{ scale: 1.15, x: -2 }}
                whileTap={{ scale: 0.92 }}
                transition={{ type: "spring", stiffness: 500, damping: 18 }}
                title="Sign out"
                className="p-1.5 rounded hover:text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/5 transition-colors"
                style={{ color: inkText }}
              >
                <LogOut size={14} />
              </motion.button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
