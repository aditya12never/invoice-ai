"use client";

import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  FileText,
  LayoutDashboard,
  Menu,
  ShieldCheck,
  X,
  type LucideIcon,
} from "lucide-react";

const navigationItems: {
  label: string;
  href: string;
  icon: LucideIcon;
}[] = [
  { label: "Overview", href: "/", icon: LayoutDashboard },
  { label: "Invoices", href: "/invoices", icon: FileText },
  { label: "Verification", href: "/verification", icon: ShieldCheck },
];

function isActiveRoute(pathname: string, href: string) {
  if (href === "/") return pathname === href;
  return pathname === href || pathname.startsWith(href + "/");
}

function pageTitle(pathname: string) {
  if (pathname === "/") return "Invoice Overview";
  if (pathname === "/invoices") return "Invoices";
  if (pathname.startsWith("/invoices/")) return "Invoice details";
  if (pathname === "/verification") return "Verification";
  return "Invoice Overview";
}

function NavigationLinks({
  collapsed,
  mobileOpen,
  onNavigate,
}: {
  collapsed: boolean;
  mobileOpen?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  return (
    <>
      {navigationItems.map(({ label, href, icon: Icon }) => {
        const active = isActiveRoute(pathname, href);

        return (
          <Link
            key={href}
            href={href}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            aria-hidden={mobileOpen === false ? true : undefined}
            tabIndex={mobileOpen === false ? -1 : undefined}
            title={collapsed ? label : undefined}
            onClick={onNavigate}
            className={
              "group relative flex min-h-11 items-center rounded-xl transition-colors " +
              (collapsed
                ? "justify-center px-2"
                : "gap-3 px-3") +
              " " +
              (active
                ? "bg-emerald-50 font-semibold text-emerald-800"
                : "text-gray-600 hover:bg-gray-50 hover:text-gray-900")
            }
          >
            <Icon size={19} aria-hidden="true" />
            <span className={collapsed ? "sr-only" : ""}>{label}</span>
            {collapsed && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-full z-50 ml-3 hidden whitespace-nowrap rounded-md bg-gray-900 px-2.5 py-1.5 text-xs font-medium text-white shadow-lg group-hover:block group-focus-visible:block"
              >
                {label}
              </span>
            )}
          </Link>
        );
      })}
    </>
  );
}

function NavigationLinksFallback({
  collapsed,
  mobileOpen,
  onNavigate,
}: {
  collapsed: boolean;
  mobileOpen?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <>
      {navigationItems.map(({ label, href, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-label={label}
          aria-hidden={mobileOpen === false ? true : undefined}
          tabIndex={mobileOpen === false ? -1 : undefined}
          title={collapsed ? label : undefined}
          onClick={onNavigate}
          className={
            "flex min-h-11 items-center rounded-xl text-gray-600 transition-colors hover:bg-gray-50 hover:text-gray-900 " +
            (collapsed ? "justify-center px-2" : "gap-3 px-3")
          }
        >
          <Icon size={19} aria-hidden="true" />
          <span className={collapsed ? "sr-only" : ""}>{label}</span>
        </Link>
      ))}
    </>
  );
}

function PageHeading() {
  const pathname = usePathname();
  return (
    <h1 className="truncate text-lg font-bold sm:text-xl">
      {pageTitle(pathname)}
    </h1>
  );
}

function SidebarContents({
  collapsed,
  mobile = false,
  mobileOpen = true,
  onToggle,
  onClose,
  onNavigate,
  closeButtonRef,
}: {
  collapsed: boolean;
  mobile?: boolean;
  mobileOpen?: boolean;
  onToggle?: () => void;
  onClose?: () => void;
  onNavigate?: () => void;
  closeButtonRef?: RefObject<HTMLButtonElement | null>;
}) {
  const compact = collapsed && !mobile;

  return (
    <>
      <div
        className={
          "flex shrink-0 items-center " +
          (compact ? "justify-center" : "justify-between")
        }
      >
        <Link
          href="/"
          aria-label="SmartDocs Overview"
          title={compact ? "SmartDocs Overview" : undefined}
          onClick={onNavigate}
          className="flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-800 text-base font-bold text-white">
            S
          </span>
          {!compact && (
            <span className="min-w-0">
              <span className="block whitespace-nowrap font-bold tracking-widest">
                SMARTDOCS
              </span>
              <span className="block whitespace-nowrap text-[10px] tracking-wide text-gray-400">
                INVOICE INTELLIGENCE
              </span>
            </span>
          )}
        </Link>

        {mobile ? (
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            tabIndex={mobileOpen ? undefined : -1}
            className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700"
          >
            <X size={20} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={
              "rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 " +
              (compact ? "absolute right-3 top-16" : "")
            }
          >
            {collapsed ? (
              <ChevronRight size={18} aria-hidden="true" />
            ) : (
              <ChevronLeft size={18} aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      <div className="mt-10">
        {!compact && (
          <p className="mb-3 px-3 text-[11px] font-semibold tracking-[0.16em] text-gray-400">
            WORKSPACE
          </p>
        )}
        <nav aria-label="Workspace" className="space-y-2">
          <Suspense
            fallback={
              <NavigationLinksFallback
                collapsed={compact}
                mobileOpen={mobile ? mobileOpen : undefined}
                onNavigate={onNavigate}
              />
            }
          >
            <NavigationLinks
              collapsed={compact}
              mobileOpen={mobile ? mobileOpen : undefined}
              onNavigate={onNavigate}
            />
          </Suspense>
        </nav>
      </div>

      <div className="mt-auto pt-8">
        {!compact && (
          <p className="mt-6 text-xs text-gray-400">
            SMARTDOCS · ASSESSMENT MVP
          </p>
        )}
      </div>
    </>
  );
}

export function DashboardShell({
  children,
  initialCollapsed,
}: {
  children: ReactNode;
  initialCollapsed: boolean;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const wasMobileOpen = useRef(false);

  function toggleSidebar() {
    const nextCollapsed = !collapsed;
    setCollapsed(nextCollapsed);
  }

  useEffect(() => {
    if (mobileOpen) {
      closeButtonRef.current?.focus();
    } else if (wasMobileOpen.current) {
      menuButtonRef.current?.focus();
    }
    wasMobileOpen.current = mobileOpen;
  }, [mobileOpen]);

  useEffect(() => {
    if (!mobileOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileOpen(false);
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = drawerRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]):not([tabindex="-1"])'
      );
      if (!focusable?.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  return (
    <div className="flex h-dvh min-h-0 w-full overflow-hidden bg-[#f6f8f6] text-[#17231f]">
      <aside
        aria-label="Primary navigation"
        className={
          "relative hidden h-full shrink-0 flex-col border-r border-gray-200 bg-white p-5 transition-[width] duration-200 ease-in-out md:flex " +
          (collapsed ? "w-20" : "w-64")
        }
      >
        <SidebarContents
          collapsed={collapsed}
          onToggle={toggleSidebar}
        />
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="sticky top-0 z-30 flex min-h-20 shrink-0 items-center justify-between border-b border-gray-200 bg-white px-4 sm:px-6 md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              aria-controls="mobile-workspace-navigation"
              aria-expanded={mobileOpen}
              className="rounded-lg p-2 text-gray-600 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 md:hidden"
            >
              <Menu size={21} aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="text-xs text-gray-400 sm:text-sm">Accounts Payable</p>
              <Suspense
                fallback={
                  <h1 className="truncate text-lg font-bold sm:text-xl">
                    Invoice Overview
                  </h1>
                }
              >
                <PageHeading />
              </Suspense>
            </div>
          </div>

          <div className="ml-3 flex shrink-0 items-center gap-3 sm:gap-4">
            <button
              type="button"
              aria-label="Notifications"
              className="rounded-full border border-gray-200 p-2 text-gray-600 hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700"
            >
              <Bell size={18} aria-hidden="true" />
            </button>
            <div
              aria-label="Profile"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800"
            >
              A
            </div>
          </div>
        </header>

        <main
          id="dashboard-main-content"
          tabIndex={-1}
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
        >
          {children}
        </main>
      </div>

      <div
        aria-hidden="true"
        onClick={() => setMobileOpen(false)}
        className={
          "fixed inset-0 z-40 bg-gray-950/40 transition-opacity duration-300 md:hidden " +
          (mobileOpen
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0")
        }
      />
      <aside
        id="mobile-workspace-navigation"
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Workspace navigation"
        aria-hidden={!mobileOpen}
        inert={!mobileOpen}
        className={
          "fixed inset-y-0 left-0 z-50 flex w-[min(19rem,85vw)] flex-col border-r border-gray-200 bg-white p-5 shadow-xl transition-transform duration-300 ease-in-out md:hidden " +
          (mobileOpen ? "translate-x-0" : "-translate-x-full")
        }
      >
        <SidebarContents
          collapsed={false}
          mobile
          mobileOpen={mobileOpen}
          onClose={() => setMobileOpen(false)}
          onNavigate={() => setMobileOpen(false)}
          closeButtonRef={closeButtonRef}
        />
      </aside>
    </div>
  );
}
