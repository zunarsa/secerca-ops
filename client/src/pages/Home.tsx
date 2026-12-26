import { useEffect, useState, type FormEvent } from "react";
import { emptyDraft, refreshDraft } from "./transactionDraft";
import { skipToken } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Activity, ArrowRight, Banknote, CalendarDays, Check, ChevronDown, CircleDollarSign, Clock3, Coffee, FileImage, FileSpreadsheet, LayoutDashboard, LogOut, Menu, Package, PanelLeftClose, PanelLeftOpen, Pencil, Plus, ReceiptText, RefreshCw, Settings, ShieldCheck, Store, Trash2, Users, WalletCards, X } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import SettingsPage from "@/pages/SettingsPage";
import { downloadGroupedXlsx, downloadRowsXlsx, downloadWorkbookXlsx } from "@/lib/exportXlsx";
import { buildStockOpnameWideSheet, stockOpnameDates } from "@/lib/stockOpnameWideFormat";
import { ExcelRangeExport } from "@/components/ExcelRangeExport";
import { isValidDateRange, monthDateRange, monthLabel } from "@/lib/dashboardDateRange";
import { base64ToBytes, readBlobPartAsBase64 } from "@/lib/receiptTransfer";
import { fileToAvatarDataUrl } from "@/lib/avatar";
import { calculateStockOut, sortStockOpnameItems } from "../../../shared/stockOpname";

const MODULES = [
  { id: "dashboard", label: "Ringkasan", href: "/", icon: LayoutDashboard },
  { id: "attendance", label: "Absensi", href: "/absensi", icon: Clock3 },
  { id: "inventory", label: "Stock Opname", href: "/stok", icon: Package },
  { id: "transactions", label: "Transaksi", href: "/transaksi", icon: WalletCards },
  { id: "expenses", label: "Pengeluaran", href: "/pengeluaran", icon: ReceiptText },
  { id: "branches", label: "Cabang", href: "/cabang", icon: Store },
  { id: "employees", label: "Tim & akses", href: "/tim", icon: Users },
] as const;
const SETTINGS_MODULE = { id: "settings", label: "Pengaturan", href: "/pengaturan", icon: Settings } as const;

const PERMISSION_LABELS: Record<string, string> = {
  dashboard: "Dashboard", attendance: "Absensi", inventory: "Stock opname", transactions: "Transaksi", expenses: "Pengeluaran", branches: "Cabang", employees: "Karyawan & akses", deleteEmployees: "Hapus karyawan",
};
const ROLE_LABELS: Record<string, string> = { admin: "Pemilik", manager: "Manajer", shift_lead: "Kepala shift", barista: "Barista", pending: "Belum terdaftar" };
type AccessProfile = { authorized: boolean; name: string; email: string; role: string; branchId: number | null; branchIds: number[] | null; permissions: string[]; employeeId: number | null; avatarUrl: string | null };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
const readPreference = (key: string, fallback: string) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const writePreference = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* preferences remain usable for this session */ } };
const money = (value: unknown) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(value || 0));
const time = (value: string | Date | null | undefined) => value ? new Date(value).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : "—";
const shortDate = (value: string | Date | null | undefined) => value ? new Date(`${String(value).slice(0, 10)}T12:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "—";
const amountInput = (value: string) => Number(value || 0);
const INVENTORY_UNITS = ["pcs", "gr", "kg", "pack", "karton", "ml", "liter"] as const;
type InventoryUnit = typeof INVENTORY_UNITS[number];
const stockNumberFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const stockWhole = (value: unknown) => Math.round(Number(value ?? 0));
const stockWholeText = (value: unknown) => String(stockWhole(value));
const stockDisplay = (value: unknown) => stockNumberFormat.format(stockWhole(value));

function Panel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`min-w-0 max-w-full rounded-2xl border border-[#EAECEF] bg-[#FFFFFF] shadow-[0_1px_2px_rgba(16,24,40,.04)] ${className}`}>{children}</section>;
}
function SectionTitle({ eyebrow, title, detail, action }: { eyebrow: string; title: string; detail?: string; action?: React.ReactNode }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-4 sm:mb-6"><div><div className="mb-1 text-[11px] font-bold uppercase tracking-[.16em] text-[#1F7A4C]">{eyebrow}</div><h1 className="font-serif text-2xl font-semibold tracking-[-.03em] text-[#111827] sm:text-3xl">{title}</h1>{detail && <p className="mt-1 text-xs text-[#6B7280] sm:text-sm">{detail}</p>}</div>{action}</div>;
}
function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`block ${className}`}><span className="mb-1.5 block text-xs font-semibold text-[#6B7280]">{label}</span>{children}</label>;
}
const inputClass = "w-full rounded-xl border border-[#EAECEF] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#111827] outline-none transition placeholder:text-[#9CA3AF] focus:border-[#1F7A4C] focus:ring-2 focus:ring-[#1F7A4C]/15";
function PrimaryButton({ children, onClick, type = "button", disabled = false, variant = "dark" }: { children: React.ReactNode; onClick?: () => void; type?: "button" | "submit"; disabled?: boolean; variant?: "dark" | "light" }) {
  return <button type={type} onClick={onClick} disabled={disabled} className={`inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${variant === "dark" ? "bg-gradient-to-br from-[#144A30] to-[#1F7A4C] text-white shadow-[0_8px_18px_-8px_rgba(20,74,48,.6)] hover:from-[#123F29] hover:to-[#1B6A42]" : "bg-[#FFFFFF] text-[#1F7A4C] border border-[#1F7A4C] font-medium hover:bg-[#F0FDF4]"}`}>{children}</button>;
}
function Empty({ title, detail }: { title: string; detail: string }) {
  return <div className="rounded-2xl border border-dashed border-[#CFE3D6] bg-[#FBFEFC] px-6 py-10 text-center"><div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-[#ECFAF1] text-[#1F7A4C] ring-1 ring-[#D7EADF]"><Coffee size={19} /></div><p className="font-semibold text-[#111827]">{title}</p><p className="mt-1 text-sm text-[#6B7280]">{detail}</p></div>;
}
function TableWrap({ children }: { children: React.ReactNode }) {
  return <div role="region" aria-label="Tabel operasional" tabIndex={0} className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F7A4C]"><table className="w-full min-w-[680px] text-left text-sm">{children}</table></div>;
}
function ExportButton({ onClick, disabled = false, label = "Ekspor Excel" }: { onClick: () => void; disabled?: boolean; label?: string }) {
  return <PrimaryButton variant="dark" onClick={onClick} disabled={disabled}><FileSpreadsheet size={15} /> {label}</PrimaryButton>;
}
function AvatarBadge({ name, src, className = "h-10 w-10" }: { name: string; src?: string | null; className?: string }) {
  if (src) return <img src={src} alt={name} className={`${className} shrink-0 rounded-full object-cover`} />;
  const initials = (name || "?").trim().split(/\s+/).map(part => part[0]).slice(0, 2).join("").toUpperCase();
  return <div className={`${className} grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#144A30] to-[#1F7A4C] text-xs font-bold text-white`}>{initials}</div>;
}
function PageLoading() { return <div className="grid min-h-64 place-items-center text-sm text-[#6B7280]"><RefreshCw className="mr-2 inline animate-spin" size={16} /> Menyiapkan data…</div>; }

function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const utils = trpc.useUtils();
  const login = trpc.auth.localLogin.useMutation({
    onSuccess: async () => {
      setPassword("");
      toast.success("Berhasil masuk ke Secerca Ops.");
      await utils.auth.me.invalidate();
    },
    onError: error => toast.error(error.message),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate({ email, password });
  };

  return <div className="min-h-screen bg-[#F5F7F6] text-[#111827]">
    <div className="grid min-h-screen lg:grid-cols-[1.06fr_.94fr]">
      <div className="relative hidden overflow-hidden bg-[#144A30] p-14 text-[#f6f1e5] lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-32 -top-28 h-[30rem] w-[30rem] rounded-full border border-white/10"/>
        <div className="absolute -right-14 -top-10 h-[21rem] w-[21rem] rounded-full border border-white/10"/>
        <div className="relative flex items-center gap-3">
          <img className="h-12 w-12 shrink-0 rounded-2xl object-cover shadow-sm" src="/secerca-logo.png" alt="Logo Secerca.Co"/>
          <div><div className="font-serif text-2xl font-semibold">Secerca Ops</div><div className="text-xs tracking-[.15em] text-[#B8D2D0]">TUMBUH BERSAMA</div></div>
        </div>
        <div className="relative max-w-xl">
          <div className="mb-6 h-px w-14 bg-[#c39a68]"/>
          <h1 className="font-serif text-5xl leading-[1.08]">Tumbuh<br/>Bersama</h1>
          <p className="mt-6 max-w-md text-base leading-7 text-[#D1E0DE]">Satu ruang kerja untuk menjaga cabang, tim, stok, dan arus kas tetap selaras—setiap hari.</p>
        </div>
        <div className="relative flex items-center gap-2 text-xs text-[#B8D2D0]"><ShieldCheck size={15} className="text-[#c39a68]"/> Akses operasional hanya untuk akun aktif yang dibuat pengelola</div>
      </div>
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img className="h-12 w-12 shrink-0 rounded-2xl object-cover shadow-sm" src="/secerca-logo.png" alt="Logo Secerca.Co"/>
            <div><div className="font-serif text-2xl font-semibold">Secerca Ops</div><div className="text-[10px] tracking-[.15em] text-[#8a8d84]">TUMBUH BERSAMA</div></div>
          </div>
          <div className="mb-8">
            <div className="mb-3 text-[11px] font-bold uppercase tracking-[.18em] text-[#1F7A4C]">Ruang kerja internal</div>
            <h2 className="font-serif text-4xl font-semibold tracking-[-.03em]">Masuk ke operasional.</h2>
            <p className="mt-3 text-sm leading-6 text-[#6B7280]">Gunakan email dan kata sandi akun Secerca Ops yang dibuatkan owner atau manajer.</p>
          </div>
          <Panel className="p-6">
            <div className="mb-5 flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#F0FDF4] text-[#1F7A4C]"><ShieldCheck size={19}/></div>
              <div><div className="font-semibold text-[#111827]">Login akun Secerca</div><p className="mt-1 text-xs leading-5 text-[#6B7280]">Setiap akses memerlukan akun aktif dan kata sandi. Data operasional hanya tersedia sesuai hak akses Anda.</p></div>
            </div>
            <form onSubmit={submit} className="space-y-4">
              <Field label="Email akun"><input type="email" className={inputClass} value={email} onChange={event => setEmail(event.target.value)} placeholder="nama@perusahaan.com" autoComplete="username" required/></Field>
              <Field label="Kata sandi"><input type="password" className={inputClass} value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required/></Field>
              <PrimaryButton type="submit" disabled={login.isPending}><span>{login.isPending ? "Memeriksa akun…" : "Masuk"}</span><ArrowRight size={16}/></PrimaryButton>
            </form>
          </Panel>
          <p className="mt-5 text-center text-xs leading-5 text-[#6B7280]">Belum memiliki akun? Minta owner atau manajer membuat akun karyawan dan kata sandi awal.</p>
        </div>
      </div>
    </div>
  </div>;
}
function AccessPending({ email, logout }: { email: string; logout: () => Promise<void> }) {
  return <div className="grid min-h-screen place-items-center bg-[#F5F7F6] px-5"><Panel className="w-full max-w-lg p-8 text-center"><div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-[#FFFFFF] text-[#1F7A4C]"><ShieldCheck size={24}/></div><div className="text-[11px] font-bold uppercase tracking-[.16em] text-[#1F7A4C]">Akses belum diberikan</div><h1 className="mt-2 font-serif text-3xl font-semibold text-[#111827]">Akun Anda terverifikasi.</h1><p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-[#6B7280]">Email <strong className="text-[#374151]">{email}</strong> belum ditambahkan sebagai karyawan aktif. Hubungi pengelola agar akses cabang dan hak fitur dapat diatur.</p><button className="mt-6 rounded-full border border-[#EAECEF] px-4 py-2 text-sm font-semibold text-[#4B5563] hover:bg-[#F9FAFB]" onClick={() => void logout()}>Keluar</button></Panel></div>;
}

export default function Home() {
  const auth = useAuth();
  const [path, setPath] = useLocation();
  const [date, setDate] = useState(today());
  const [branchPreference, setBranchPreference] = useState(() => readPreference("secercaops-default-branch", "all"));
  const [branchChoice, setBranchChoice] = useState(() => readPreference("secercaops-default-branch", "all"));
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => readPreference("secercaops-sidebar-mode", "expanded") === "compact");
  const [mobileNav, setMobileNav] = useState(false);
  const [inventoryDirty, setInventoryDirty] = useState(false);
  const utils = trpc.useUtils();
  const accessQuery = trpc.ops.access.useQuery(undefined, { enabled: auth.isAuthenticated, retry: false, refetchOnWindowFocus: true });
  const access = accessQuery.data;
  const branchQuery = trpc.ops.branches.list.useQuery(undefined, { enabled: auth.isAuthenticated, staleTime: 60_000, refetchInterval: 15_000, retry: false });
  const branchList = branchQuery.data || [];
  const selectedBranchId = branchChoice === "all" ? undefined : Number(branchChoice);
  const currentBranch = branchList.find(branch => branch.id === selectedBranchId);
  const allowed = access?.permissions || [];
  const visibleModules = [...MODULES.filter(module => allowed.includes(module.id)), ...(access?.permissions.length ? [SETTINGS_MODULE] : [])];
  const activeModule = [...MODULES, SETTINGS_MODULE].find(module => module.href === path) || MODULES[0];
  const invalidateOps = async () => { await utils.ops.invalidate(); };
  const confirmLeavingInventory = () => {
    if (!inventoryDirty) return true;
    const proceed = window.confirm("Ada perubahan Stock Opname yang belum disimpan. Buang perubahan dan lanjutkan?");
    if (proceed) setInventoryDirty(false);
    return proceed;
  };
  const navigateTo = (nextPath: string) => { if (nextPath !== path && confirmLeavingInventory()) setPath(nextPath); };
  const changeDate = (nextDate: string) => { if (nextDate !== date && confirmLeavingInventory()) setDate(nextDate); };
  const changeBranch = (nextBranch: string) => { if (nextBranch !== branchChoice && confirmLeavingInventory()) setBranchChoice(nextBranch); };
  const updateBranchPreference = (value: string) => {
    if (!access) return;
    const mayChooseAll = access.branchIds === null || access.branchIds.length > 1;
    const next = value === "all" ? (mayChooseAll ? "all" : String(branchList[0]?.id ?? "")) : branchList.some(branch => String(branch.id) === value) ? value : mayChooseAll ? "all" : String(branchList[0]?.id ?? "");
    setBranchPreference(next); setBranchChoice(next); writePreference("secercaops-default-branch", next);
  };
  const updateSidebarMode = (collapsed: boolean) => { setSidebarCollapsed(collapsed); writePreference("secercaops-sidebar-mode", collapsed ? "compact" : "expanded"); };
  const handleLogout = () => { if (confirmLeavingInventory()) void auth.logout(); };

  useEffect(() => {
    if (!access?.authorized) return;
    let next = "all";
    if (access.branchIds !== null) {
      if (access.branchIds.length === 1) next = String(access.branchIds[0]);
      else if (branchPreference === "all" || access.branchIds.includes(Number(branchPreference))) next = branchPreference;
    } else if (branchPreference === "all" || !branchList.length || branchList.some(branch => String(branch.id) === branchPreference)) {
      next = branchPreference;
    }
    setBranchChoice(next);
    setBranchPreference(next);
    writePreference("secercaops-default-branch", next);
  }, [access?.branchIds === null ? "all" : access?.branchIds?.join(",") ?? "pending", branchList.map(branch => branch.id).join(",")]);
  useEffect(() => {
    if (!access?.authorized || !visibleModules.length) return;
    if (!visibleModules.some(module => module.href === path)) setPath(visibleModules[0].href);
  }, [access?.authorized, path, setPath, visibleModules.map(module => module.href).join("|")]);
  useEffect(() => { setMobileNav(false); }, [path]);
  useEffect(() => {
    if (!inventoryDirty) return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [inventoryDirty]);

  if (auth.loading || (auth.isAuthenticated && accessQuery.isLoading)) return <div className="grid min-h-screen place-items-center bg-[#F5F7F6] text-sm text-[#6B7280]"><RefreshCw size={16} className="mr-2 animate-spin"/> Memeriksa sesi aman…</div>;
  if (!auth.isAuthenticated) return <LoginScreen/>;
  if (accessQuery.isError) return <div className="grid min-h-screen place-items-center bg-[#F5F7F6] px-5"><Panel className="max-w-md p-7 text-center"><p className="font-semibold text-[#111827]">Tidak dapat memuat akses</p><p className="mt-2 text-sm text-[#6B7280]">Coba muat ulang. Jika masalah berlanjut, hubungi pengelola.</p><button className="mt-4 rounded-full bg-gradient-to-br from-[#144A30] via-[#1F7A4C] px-4 py-2 text-sm text-white" onClick={() => void accessQuery.refetch()}>Coba lagi</button></Panel></div>;
  if (!access?.authorized) return <AccessPending email={access?.email || auth.user?.email || "akun ini"} logout={auth.logout}/>;

  const isAllBranches = access.branchIds === null;
  const viewArgs = { date, branchId: selectedBranchId };
  const pageTitle = activeModule.label;

  return <div className="min-h-screen bg-[#F5F7F6] text-[#111827]">
    <div className="flex min-h-screen">
      <aside className={`hidden shrink-0 flex-col border-r border-[#EAECEF] bg-[#FFFFFF] py-6 transition-[width] duration-200 lg:flex ${sidebarCollapsed ? "w-[76px] px-3" : "w-[252px] px-5"}`}>
        <div className={`mb-10 flex items-center gap-3 ${sidebarCollapsed ? "justify-center" : "px-2"}`}><img className="h-10 w-10 shrink-0 rounded-2xl object-cover shadow-sm" src="/secerca-logo.png" alt="Logo Secerca.Co"/>{!sidebarCollapsed && <div><div className="font-serif text-xl font-semibold tracking-[-.02em]">Secerca Ops</div><div className="text-[9px] font-bold tracking-[.18em] text-[#9CA3AF]">TUMBUH BERSAMA</div></div>}</div>
        {!sidebarCollapsed && <div className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-[#9CA3AF]">Workspace</div>}
        <nav aria-label="Navigasi utama" className="space-y-1">{visibleModules.map(item => { const Icon = item.icon; const active = path === item.href; return <button key={item.id} title={sidebarCollapsed ? item.label : undefined} aria-label={item.label} aria-current={active ? "page" : undefined} onClick={() => navigateTo(item.href)} className={`flex w-full items-center gap-3 rounded-full py-2.5 text-left text-sm transition ${sidebarCollapsed ? "justify-center px-2" : "px-3"} ${active ? "relative pl-3 font-semibold text-[#1F7A4C] before:absolute before:left-0 before:top-1/2 before:-translate-y-1/2 before:w-0.5 before:h-2.5 before:bg-[#1F7A4C] before:rounded-full" : "text-[#6B7280] hover:bg-[#F9FAFB] hover:text-[#1F7A4C]"}`}><Icon size={17} strokeWidth={active ? 2.2 : 1.8}/>{!sidebarCollapsed && <span className="truncate">{item.label}</span>}{active && !sidebarCollapsed && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-gradient-to-br from-[#144A30] via-[#1F7A4C]"/>}</button>; })}</nav>
        <div className="mt-auto border-t border-[#EAECEF] pt-5"><div title={sidebarCollapsed ? `${access.name} · ${ROLE_LABELS[access.role] || access.role}` : undefined} className={`flex rounded-2xl border border-[#EAECEF] bg-[#FFFFFF] ${sidebarCollapsed ? "flex-col items-center gap-2 p-2" : "items-center gap-3 p-3"}`}><AvatarBadge name={access.name || "S"} src={access.avatarUrl} className="h-9 w-9"/>{!sidebarCollapsed && <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-[#374151]">{access.name}</div><div className="text-[11px] text-[#6B7280]">{ROLE_LABELS[access.role] || access.role}</div></div>}<button aria-label="Keluar" title="Keluar" className="rounded-full p-2 text-[#6B7280] transition hover:bg-[#F3F4F6] hover:text-[#111827]" onClick={handleLogout}><LogOut size={16}/></button></div></div>
      </aside>
      <main className="min-w-0 flex-1">
        <header className="safe-area-top sticky top-0 z-20 border-b border-[#EAECEF] bg-[#F5F7F6]/95 backdrop-blur"><div className="flex min-h-[72px] min-w-0 items-center justify-between gap-2 px-3 py-2 sm:px-7 lg:px-10"><div className="flex min-w-0 items-center gap-3"><button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[#486C6E] transition hover:bg-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F7A4C] lg:hidden" onClick={() => setMobileNav(value => !value)} aria-label={mobileNav ? "Tutup navigasi" : "Buka navigasi"} aria-expanded={mobileNav} aria-controls="mobile-primary-nav">{mobileNav ? <X size={19}/> : <Menu size={19}/>}</button><button className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[#486C6E] transition hover:bg-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F7A4C] lg:flex" onClick={() => updateSidebarMode(!sidebarCollapsed)} aria-label={sidebarCollapsed ? "Tampilkan menu navigasi lebar" : "Ciutkan menu navigasi"} title={sidebarCollapsed ? "Tampilkan menu navigasi" : "Ciutkan menu navigasi"}>{sidebarCollapsed ? <PanelLeftOpen size={19}/> : <PanelLeftClose size={19}/>}</button><div className="min-w-0"><div className="text-[10px] font-bold uppercase tracking-[.16em] text-[#6B7280]">Selamat bekerja</div><div className="truncate font-serif text-lg font-semibold text-[#111827] sm:text-xl">{pageTitle}</div></div></div><div className="flex items-center gap-2 sm:gap-3">{path !== "/" && path !== "/pengaturan" && <label className="hidden items-center gap-2 rounded-full border border-[#EAECEF] bg-[#FFFFFF] px-3 py-2 lg:flex"><CalendarDays size={15} className="text-[#6B7280]"/><input type="date" value={date} onChange={event => changeDate(event.target.value)} className="w-[118px] bg-transparent text-xs font-medium text-[#486C6E] outline-none"/></label>}{branchList.length > 1 && <label className="flex min-w-0 max-w-[140px] shrink-0 items-center gap-1 rounded-full border border-[#EAECEF] bg-[#FFFFFF] px-2 py-1.5 sm:max-w-[200px] sm:px-3 sm:py-2"><Store size={15} className="shrink-0 text-[#6B7280]"/><select value={branchChoice} onChange={event => changeBranch(event.target.value)} className="w-full min-w-0 truncate bg-transparent text-[11px] font-medium text-[#486C6E] outline-none sm:text-xs"><option value="all">Semua cabang</option>{branchList.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select><ChevronDown size={13} className="shrink-0 text-[#6B7280]"/></label>}<div className="hidden h-8 w-px bg-[#EAECEF] sm:block"/><div className="hidden items-center gap-2.5 sm:flex"><AvatarBadge name={access.name || "?"} src={access.avatarUrl} className="h-9 w-9"/><div className="text-right leading-tight"><div className="text-xs font-semibold text-[#111827]">{access.name}</div><div className="text-[10px] text-[#6B7280]">{ROLE_LABELS[access.role] || access.role}</div></div></div><button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[#6B7280] transition hover:bg-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F7A4C] lg:hidden" aria-label="Keluar" onClick={handleLogout}><LogOut size={17}/></button></div></div>
        {mobileNav && <div id="mobile-primary-nav" className="border-t border-[#EAECEF] px-3 py-3 lg:hidden"><nav aria-label="Navigasi utama" className="grid grid-cols-2 gap-2 sm:grid-cols-3">{visibleModules.map(item => { const Icon=item.icon; const active=path===item.href; return <button key={item.id} aria-current={active ? "page" : undefined} onClick={() => navigateTo(item.href)} className={`flex min-h-11 w-full items-center gap-2 rounded-full px-3 py-2.5 text-left text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F7A4C] ${active?"relative pl-3 font-semibold text-[#1F7A4C] before:absolute before:left-0 before:top-1/2 before:-translate-y-1/2 before:w-0.5 before:h-2.5 before:bg-[#1F7A4C] before:rounded-full":"bg-[#FFFFFF] text-[#6B7280]"}`}><Icon size={16}/>{item.label}</button>; })}</nav><div className="mt-3 flex flex-wrap items-center gap-2">{path !== "/" && path !== "/pengaturan" && <label className="flex min-h-11 items-center gap-2 rounded-full border border-[#EAECEF] bg-[#FFFFFF] px-3"><CalendarDays size={14} className="text-[#6B7280]"/><input type="date" value={date} onChange={event => changeDate(event.target.value)} className="max-w-[150px] bg-transparent text-xs font-medium text-[#486C6E] outline-none"/></label>}{currentBranch && <span className="text-xs text-[#4B5563]">Cabang: {currentBranch.name}</span>}</div></div>}
        </header>
        <div className="mx-auto max-w-[1440px] px-3 py-5 sm:px-7 sm:py-7 lg:px-10 lg:py-9">
          {path === "/" && allowed.includes("dashboard") && <DashboardPage branchId={selectedBranchId} branchName={currentBranch?.name || "Semua cabang"} />}
          {path === "/absensi" && allowed.includes("attendance") && <AttendancePage date={date} branchId={selectedBranchId} branches={branchList} access={access} invalidate={invalidateOps}/>}
          {path === "/stok" && allowed.includes("inventory") && <InventoryPage date={date} branchId={selectedBranchId} branches={branchList} invalidate={invalidateOps} onDirtyChange={setInventoryDirty}/>}
          {path === "/transaksi" && allowed.includes("transactions") && <TransactionsPage date={date} branchId={selectedBranchId} branches={branchList} invalidate={invalidateOps}/>}
          {path === "/pengeluaran" && allowed.includes("expenses") && <ExpensesPage date={date} branchId={selectedBranchId} branches={branchList} allowGeneral={isAllBranches} invalidate={invalidateOps}/>}
          {path === "/cabang" && allowed.includes("branches") && <BranchesPage branches={branchList} invalidate={invalidateOps}/>}
          {path === "/tim" && allowed.includes("employees") && <EmployeesPage branches={branchList} allowAllBranches={isAllBranches} canDeleteEmployees={access.role === "admin" || access.permissions.includes("deleteEmployees")} invalidate={invalidateOps}/>}
          {path === "/pengaturan" && access.permissions.length > 0 && <SettingsPage access={access} branches={branchList} defaultBranch={branchPreference} onDefaultBranchChange={updateBranchPreference} sidebarCollapsed={sidebarCollapsed} onSidebarCollapsedChange={updateSidebarMode}/>}
          {!visibleModules.some(module => module.href === path) && <Panel className="p-8"><p className="font-semibold">Fitur ini belum tersedia untuk hak akses Anda.</p></Panel>}
          <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[#EAECEF] pt-5 text-[11px] text-[#6B7280]"><span>Secerca Ops · Tumbuh Bersama</span><span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gradient-to-br from-[#144A30] via-[#1F7A4C]"/> Data tersinkron otomatis setiap 10–15 detik</span></footer>
        </div>
      </main>
    </div>
  </div>;
}

function DashboardPage({ branchId, branchName }: { branchId?: number; branchName: string }) {
  const [currentMonth, setCurrentMonth] = useState(() => today().slice(0, 7));
  const [mode, setMode] = useState<"month" | "custom">("month");
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [customRange, setCustomRange] = useState(() => {
    const todayDate = today();
    return { startDate: monthDateRange(todayDate.slice(0, 7)).startDate, endDate: todayDate };
  });

  useEffect(() => {
    const syncMonth = () => {
      const nextMonth = today().slice(0, 7);
      setCurrentMonth(previous => previous === nextMonth ? previous : nextMonth);
    };
    const timer = window.setInterval(syncMonth, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => { setSelectedMonth(currentMonth); }, [currentMonth]);

  const monthRange = monthDateRange(selectedMonth);
  const range = mode === "month" ? monthRange : customRange;
  const rangeIsValid = isValidDateRange(range.startDate, range.endDate);
  const query = trpc.ops.dashboard.summary.useQuery({ ...range, branchId }, { enabled: rangeIsValid, staleTime: 15_000, refetchInterval: 30_000, refetchOnWindowFocus: true });
  const data = query.data;
  const periodLabel = mode === "month" ? monthLabel(selectedMonth) : `${shortDate(range.startDate)} – ${shortDate(range.endDate)}`;
  const exportDashboard = async () => {
    if (!data) return;
    const downloaded = await downloadWorkbookXlsx(`secerca-ringkasan-${range.startDate}-${range.endDate}`, [
      { name: "Ringkasan", headers: ["Indikator", "Nilai"], rows: [
        ["Periode", periodLabel],
        ["Cakupan cabang", branchName],
        ["Total penjualan (Rp)", Number(data.totals.total || 0)],
        ["Cash (Rp)", Number(data.totals.cash || 0)],
        ["QRIS (Rp)", Number(data.totals.qris || 0)],
        ["OVO (Rp)", Number(data.totals.ovo || 0)],
        ["ShopeePay (Rp)", Number(data.totals.shopeePay || 0)],
        ["GoPay (Rp)", Number(data.totals.gopay || 0)],
        ["Pengeluaran (Rp)", Number(data.totals.expenses || 0)],
        ["Setelah pengeluaran (Rp)", Number(data.totals.total || 0) - Number(data.totals.expenses || 0)],
        ["Catatan absensi", data.attendanceCount],
        ["Item Stock Opname", data.stockItemCount],
        ["Cabang terpantau", data.branchCount],
        ["Aktivitas periode", data.activityCount],
        ["Catatan aktivitas", "Sheet Aktivitas Terbaru mengikuti catatan yang ditampilkan pada Dashboard."],
      ] },
      { name: "Aktivitas Terbaru", headers: ["Rincian", "Dicatat oleh", "Waktu"], rows: data.recentActivity.map(item => [
        item.detail,
        item.actor,
        new Date(item.createdAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }),
      ]) },
    ]);
    if (!downloaded) { toast.error("Ringkasan belum memiliki data untuk diekspor."); return; }
    toast.success("Excel ringkasan berhasil diunduh.");
  };
  const payments = [
    { label: "Cash", value: data?.totals.cash || 0, color: "#6B7280" }, { label: "QRIS", value: data?.totals.qris || 0, color: "#374151" }, { label: "OVO", value: data?.totals.ovo || 0, color: "#8c79a2" }, { label: "ShopeePay", value: data?.totals.shopeePay || 0, color: "#c77c58" }, { label: "GoPay", value: data?.totals.gopay || 0, color: "#6586a0" },
  ];
  const max = Math.max(...payments.map(row => row.value), 1);
  const periodControls = <Panel className="mb-5 p-4 sm:p-5">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <div className="mb-1 text-[11px] font-bold uppercase tracking-[.13em] text-[#1F7A4C]">Periode ringkasan</div>
        <div role="group" aria-label="Mode periode ringkasan" className="inline-flex rounded-full bg-[#F3F2EC] p-1">
          <button type="button" aria-pressed={mode === "month"} onClick={() => setMode("month")} className={`min-h-10 rounded-2xl px-2 py-1.5 text-xs font-medium transition ${mode === "month" ? "bg-[#FFFFFF] text-[#1F7A4C] shadow-sm" : "text-[#6B7280] hover:text-[#1F7A4C]"}`}>Bulanan</button>
          <button type="button" aria-pressed={mode === "custom"} onClick={() => setMode("custom")} className={`min-h-10 rounded-2xl px-2 py-1.5 text-xs font-medium transition ${mode === "custom" ? "bg-[#FFFFFF] text-[#1F7A4C] shadow-sm" : "text-[#6B7280] hover:text-[#1F7A4C]"}`}>Rentang khusus</button>
        </div>
      </div>
      {mode === "month" ? <label className="block w-full sm:w-56">
        <span className="mb-1.5 block text-xs font-semibold text-[#6B7280]">Pilih bulan</span>
        <input type="month" className={inputClass} value={selectedMonth} onChange={event => { if (/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) setSelectedMonth(event.target.value); }}/>
      </label> : <div className="grid w-full gap-3 sm:w-auto sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-[#6B7280]">Tanggal awal</span>
          <input type="date" className={inputClass} value={customRange.startDate} max={customRange.endDate || undefined} onChange={event => setCustomRange(value => ({ ...value, startDate: event.target.value }))}/>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-[#6B7280]">Tanggal akhir</span>
          <input type="date" className={inputClass} value={customRange.endDate} min={customRange.startDate || undefined} onChange={event => setCustomRange(value => ({ ...value, endDate: event.target.value }))}/>
        </label>
      </div>}
    </div>
    <p className="mt-3 text-[11px] leading-5 text-[#6B7280]">{mode === "month" ? "Ringkasan dimulai dari tanggal 1 sampai hari terakhir bulan terpilih. Bulan tanpa catatan akan menampilkan total nol." : "Pilih tanggal awal dan akhir untuk menghitung data pada rentang tersebut."}</p>
  </Panel>;

  const title = mode === "month" ? "Ringkasan bulanan" : "Ringkasan rentang waktu";
  const titleBlock = <SectionTitle eyebrow="Pantauan operasional" title={title} detail={`${periodLabel} · ${branchName}`} action={<div className="flex flex-wrap items-center gap-2"><ExportButton onClick={() => void exportDashboard()} disabled={!data || query.isFetching || query.isError || !rangeIsValid}/><div className="flex items-center gap-2 rounded-full border border-[#CFE8D9] bg-[#F0FDF4] px-3 py-1.5 text-[11px] font-semibold text-[#1F7A4C]"><span className="h-2 w-2 animate-pulse rounded-full bg-[#1F7A4C] ring-4 ring-[#1F7A4C]/15"/> Live</div></div>}/>;

  if (!rangeIsValid) return <>{titleBlock}{periodControls}<Panel className="p-5 text-sm text-[#6B7280]">Pilih tanggal awal dan akhir yang valid; tanggal awal tidak boleh setelah tanggal akhir.</Panel></>;
  if (query.isLoading) return <>{titleBlock}{periodControls}<PageLoading/></>;
  if (query.isError) return <>{titleBlock}{periodControls}<Panel className="p-5"><p className="text-sm font-semibold text-[#111827]">Ringkasan belum dapat dimuat.</p><button type="button" className="mt-3 rounded-full bg-gradient-to-br from-[#144A30] via-[#1F7A4C] px-3 py-2 text-xs font-semibold text-white" onClick={() => void query.refetch()}>Coba lagi</button></Panel></>;

  return <>{titleBlock}{periodControls}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard label="Penjualan periode" value={money(data?.totals.total)} note="Cash + pembayaran digital pada periode terpilih" icon={<CircleDollarSign size={18}/>} tone="sage"/>
      <KpiCard label="Pengeluaran periode" value={money(data?.totals.expenses)} note="Pengeluaran tercatat pada periode terpilih" icon={<ReceiptText size={18}/>} tone="sand"/>
      <KpiCard label="Kehadiran periode" value={`${data?.attendanceCount || 0}`} note="Catatan absensi pada periode terpilih" icon={<Clock3 size={18}/>} tone="blue"/>
      <KpiCard label="Stock opname periode" value={`${data?.stockItemCount || 0}`} note={`Item terhitung · ${data?.branchCount || 0} cabang`} icon={<Package size={18}/>} tone="plum"/>
    </div>
    <div className="mt-5 grid gap-5 xl:grid-cols-[1.35fr_.9fr]">
      <Panel className="p-5 sm:p-6"><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><div className="text-[11px] font-bold uppercase tracking-[.15em] text-[#1F7A4C]">Penerimaan</div><h2 className="mt-1 font-serif text-xl font-semibold text-[#111827]">Rincian pembayaran</h2></div><span className="rounded-full border border-[#EAECEF] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#6B7280]">{periodLabel}</span></div><div className="space-y-4">{payments.map(row => <div key={row.label}><div className="mb-1.5 flex items-center justify-between"><span className="text-sm text-[#657067]">{row.label}</span><span className="text-sm font-semibold tabular-nums text-[#1F7A4C]">{money(row.value)}</span></div><div className="h-2 overflow-hidden rounded-full bg-[#F1F3F3]"><div className={`h-full rounded-full transition-all duration-700 ${row.value ? "bg-gradient-to-r from-[#144A30] to-[#1F7A4C]" : "bg-transparent"}`} style={{ width: `${Math.max((row.value / max) * 100, row.value ? 5 : 0)}%` }}/></div></div>)}</div><div className="mt-6 rounded-2xl border border-[#D7EADF] bg-[#F0FDF4] p-4"><div className="flex flex-wrap items-end justify-between gap-3"><div><div className="text-xs font-medium text-[#6B7280]">Total penjualan periode</div><div className="mt-1 font-serif text-2xl font-semibold tabular-nums text-[#111827]">{money(data?.totals.total)}</div></div><div className="rounded-2xl bg-gradient-to-br from-[#144A30] to-[#1F7A4C] px-3.5 py-2 text-right shadow-[0_8px_16px_-10px_rgba(20,74,48,.7)]"><div className="text-[10px] font-semibold uppercase tracking-wide text-[#BFE0CD]">Setelah pengeluaran</div><div className="mt-0.5 text-sm font-bold tabular-nums text-white">{money((data?.totals.total || 0) - (data?.totals.expenses || 0))}</div></div></div></div></Panel>
      <Panel className="p-5 sm:p-6"><div className="mb-4 flex items-center justify-between"><div><div className="text-[11px] font-bold uppercase tracking-[.15em] text-[#1F7A4C]">Aktivitas terbaru</div><h2 className="mt-1 font-serif text-xl font-semibold text-[#111827]">Catatan operasional</h2></div><Activity size={18} className="text-[#6B7280]"/></div>{data?.recentActivity.length ? <div className="space-y-0">{data.recentActivity.map((item, index) => <div key={item.id} className="flex gap-3 border-b border-[#F3F4F6] py-3 last:border-0"><div className={`mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full ${index % 3 === 0 ? "bg-[#F0FDF4] text-[#4A7577]" : index % 3 === 1 ? "bg-[#FFFFFF] text-[#1F7A4C]" : "bg-[#edf0f2] text-[#627d8e]"}`}><Check size={14}/></div><div className="min-w-0 flex-1"><div className="text-sm font-semibold text-[#374151]">{item.detail}</div><div className="mt-1 text-[11px] text-[#6B7280]">{item.actor} · {time(item.createdAt)}</div></div></div>)}</div> : <Empty title="Belum ada catatan aktivitas" detail="Aktivitas operasional akan muncul di sini."/>}<div className="mt-4 rounded-2xl bg-[#F5F7F6] p-3 text-xs leading-5 text-[#6B7280]">Catatan pada periode terpilih diperbarui otomatis.</div></Panel>
    </div>
    <div className="mt-5 grid gap-4 sm:grid-cols-2"><div className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-[#EAECEF] bg-[#FFFFFF] p-5 shadow-[0_1px_2px_rgba(16,24,40,.04)]"><div className="min-w-0"><div className="text-xs font-medium text-[#6B7280]">Cabang terpantau</div><div className="mt-1.5 font-serif text-2xl font-semibold tabular-nums text-[#111827]">{data?.branchCount || 0}</div></div><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#EAECEF] text-[#1F7A4C]"><Store size={18}/></span></div><div className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-[#EAECEF] bg-[#FFFFFF] p-5 shadow-[0_1px_2px_rgba(16,24,40,.04)]"><div className="min-w-0"><div className="text-xs font-medium text-[#6B7280]">Aktivitas periode</div><div className="mt-1.5 font-serif text-2xl font-semibold tabular-nums text-[#111827]">{data?.activityCount || 0}<span className="ml-2 text-sm font-normal text-[#6B7280]">catatan</span></div></div><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#EAECEF] text-[#1F7A4C]"><Activity size={18}/></span></div></div>
  </>;
}
function KpiCard({ label, value, note, icon, tone }: { label: string; value: string; note: string; icon: React.ReactNode; tone: string }) {
  const hero = tone === "sage";
  const iconBox: Record<string, string> = { sand: "border border-[#EAECEF] bg-[#FFFFFF] text-[#1F7A4C]", blue: "border border-[#EAECEF] bg-[#FFFFFF] text-[#1F7A4C]", plum: "border border-[#EAECEF] bg-[#FFFFFF] text-[#1F7A4C]" };
  return <section className={`flex min-w-0 max-w-full flex-col justify-between overflow-hidden rounded-2xl p-5 sm:p-6 ${hero ? "border border-[#144A30] bg-gradient-to-br from-[#144A30] via-[#1B6A42] to-[#1F7A4C] text-white shadow-[0_14px_34px_-14px_rgba(20,74,48,.55)]" : "border border-[#EAECEF] bg-[#FFFFFF] shadow-[0_1px_2px_rgba(16,24,40,.04)]"}`}><div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className={`text-xs font-medium ${hero ? "text-[#C9E7D5]" : "text-[#6B7280]"}`}>{label}</div><div className={`mt-2.5 font-serif text-2xl font-semibold tracking-[-.03em] tabular-nums sm:text-[28px] ${hero ? "text-white" : "text-[#111827]"}`}>{value}</div></div><div className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${hero ? "border border-white/25 bg-white/10 text-white" : iconBox[tone] || iconBox.sand}`}>{icon}</div></div><div className={`mt-4 text-[11px] leading-5 ${hero ? "text-[#BFE0CD]" : "text-[#6B7280]"}`}>{note}</div></section>;
}

function AttendancePage({ date, branchId, branches, access, invalidate }: { date: string; branchId?: number; branches: Array<{id:number;name:string}>; access: AccessProfile; invalidate: () => Promise<void> }) {
  const utils = trpc.useUtils();
  const query = trpc.ops.attendance.list.useQuery({ date, branchId }, { refetchInterval: 10_000 });
  const checkIn = trpc.ops.attendance.checkIn.useMutation({ onSuccess: async () => { toast.success("Absensi masuk tercatat"); await invalidate(); }, onError: error => toast.error(error.message) });
  const checkOut = trpc.ops.attendance.checkOut.useMutation({ onSuccess: async () => { toast.success("Absensi pulang tercatat"); await invalidate(); }, onError: error => toast.error(error.message) });
  const exportXlsxRange = async (startDate: string, endDate: string) => {
    const rows = await utils.ops.attendance.exportRange.fetch({ startDate, endDate, branchId });
    if (!rows.length) { toast("Tidak ada data absensi pada rentang tanggal ini."); return; }
    const downloaded = await downloadRowsXlsx(`secerca-absensi-${startDate}-${endDate}`, "Absensi", rows.map(row => ({
      Tanggal: row.attendanceDate,
      Karyawan: row.employeeName,
      Cabang: row.branchName,
      Masuk: time(row.checkIn),
      Pulang: time(row.checkOut),
      Status: row.checkOut ? "Selesai" : "Sedang shift",
      Catatan: row.note || "",
    })));
    if (!downloaded) { toast("Tidak ada data absensi pada rentang tanggal ini."); return; }
    toast.success("Excel absensi berhasil diunduh.");
  };
  const [selfBranch, setSelfBranch] = useState<number | undefined>(branchId || access.branchId || branches[0]?.id);
  const own = query.data?.find(row => row.employeeId === access.employeeId && row.attendanceDate === today() && (!selfBranch || row.branchId === selfBranch));
  useEffect(() => { if (branchId) setSelfBranch(branchId); else if (!selfBranch && branches[0]) setSelfBranch(access.branchId || branches[0].id); }, [branchId, branches, access.branchId, selfBranch]);
  if (query.isLoading) return <PageLoading/>;
  return <><SectionTitle eyebrow="Kehadiran tim" title="Absensi harian" detail="Jam masuk dan pulang tercatat langsung per karyawan dan cabang." action={<ExcelRangeExport defaultDate={date} onExport={exportXlsxRange}/>}/>
    {access.employeeId ? <Panel className="mb-5 flex flex-wrap items-center justify-between gap-4 bg-[#F0FDF4] p-5"><div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-full bg-[#FFFFFF] text-[#1F7A4C]"><Clock3 size={19}/></div><div><div className="font-semibold text-[#374151]">Absensi saya hari ini</div><div className="mt-1 text-xs text-[#6B7280]">{own ? `Masuk ${time(own.checkIn)}${own.checkOut ? ` · Pulang ${time(own.checkOut)}` : ""}` : "Belum ada pencatatan untuk hari ini"}</div></div></div><div className="flex flex-wrap items-center gap-2">{(access.branchIds === null || access.branchIds.length > 1) && branches.length > 1 && <select className={`${inputClass} w-auto min-w-[150px]`} value={selfBranch || ""} onChange={event => setSelfBranch(Number(event.target.value))}>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>}{!own ? <PrimaryButton disabled={!selfBranch || checkIn.isPending} onClick={() => selfBranch && checkIn.mutate({ branchId: selfBranch })}><Check size={15}/> Catat masuk</PrimaryButton> : !own.checkOut ? <PrimaryButton variant="light" disabled={checkOut.isPending} onClick={() => checkOut.mutate({ attendanceId: own.id })}><Clock3 size={15}/> Catat pulang</PrimaryButton> : <span className="rounded-full bg-[#FFFFFF] px-4 py-2.5 text-xs font-semibold text-[#688582]">Hari ini selesai</span>}</div></Panel> : <div className="mb-5 rounded-2xl border border-[#EAECEF] bg-[#FFFFFF] p-4 text-sm text-[#6B7280]">Absensi mandiri aktif untuk akun karyawan yang terhubung ke profil tim.</div>}
    <Panel className="p-5"><div className="mb-4 flex items-center justify-between"><div><h2 className="font-serif text-xl font-semibold">Daftar kehadiran</h2><p className="mt-1 text-xs text-[#6B7280]">{shortDate(date)} · {query.data?.length || 0} catatan</p></div></div>{query.data?.length ? <TableWrap><thead><tr className="border-b border-[#EAECEF] text-[11px] uppercase tracking-wide text-[#6B7280]"><th className="px-3 py-3 font-semibold">Karyawan</th><th className="px-3 py-3 font-semibold">Cabang</th><th className="px-3 py-3 font-semibold">Masuk</th><th className="px-3 py-3 font-semibold">Pulang</th><th className="px-3 py-3 font-semibold">Status</th></tr></thead><tbody>{query.data.map(row => <tr key={row.id} className="border-b border-[#F3F4F6] last:border-0"><td className="px-3 py-3.5 font-semibold text-[#111827]">{row.employeeName}</td><td className="px-3 py-3.5 text-[#4B5563]">{row.branchName}</td><td className="px-3 py-3.5 tabular-nums">{time(row.checkIn)}</td><td className="px-3 py-3.5 tabular-nums">{time(row.checkOut)}</td><td className="px-3 py-3.5"><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${row.checkOut ? "bg-[#F0FDF4] text-[#4B5563]" : "bg-[#F9FAFB] text-[#6B7280]"}`}>{row.checkOut ? "Selesai" : "Sedang shift"}</span></td></tr>)}</tbody></TableWrap> : <Empty title="Belum ada absensi" detail="Catatan kehadiran akan muncul di sini setelah tim mulai shift."/>}</Panel>
  </>;
}

type StockDraft = { openingStock: string; stockIn: string; quantity: string; note: string };
type StockExpectedCurrent = { id: number; openingStock: string; stockIn: string; stockOut: string; quantity: string; note: string | null };
type StockExpectedPrevious = { id: number; countDate: string; quantity: string };
type StockExpected = { current: StockExpectedCurrent | null; previous: StockExpectedPrevious | null };
const blankStockDraft = (): StockDraft => ({ openingStock: "0", stockIn: "0", quantity: "", note: "" });

function InventoryPage({ date, branchId, branches, invalidate, onDirtyChange }: { date: string; branchId?: number; branches: Array<{id:number;name:string}>; invalidate: () => Promise<void>; onDirtyChange: (dirty: boolean) => void }) {
  const utils = trpc.useUtils();
  const [localBranch, setLocalBranch] = useState<number | undefined>(branchId || branches[0]?.id);
  const [itemName, setItemName] = useState("");
  const [itemDescription, setItemDescription] = useState("");
  const [unit, setUnit] = useState<InventoryUnit>("pcs");
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingDescription, setEditingDescription] = useState("");
  const [editingUnit, setEditingUnit] = useState<InventoryUnit>("pcs");
  const [drafts, setDrafts] = useState<Record<number, StockDraft>>({});
  const [dirtyItems, setDirtyItems] = useState<Record<number, boolean>>({});
  const [expectedVersions, setExpectedVersions] = useState<Record<number, StockExpected>>({});
  const [conflictedItems, setConflictedItems] = useState<Record<number, boolean>>({});
  useEffect(() => { onDirtyChange(Object.values(dirtyItems).some(Boolean) || editingItemId !== null); }, [dirtyItems, editingItemId, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => { if (branchId) setLocalBranch(branchId); else if (!localBranch && branches[0]) setLocalBranch(branches[0].id); }, [branchId, branches, localBranch]);
  useEffect(() => { setDrafts({}); setDirtyItems({}); setExpectedVersions({}); setConflictedItems({}); setEditingItemId(null); setEditingName(""); setEditingDescription(""); setEditingUnit("pcs"); }, [date, localBranch]);
  const query = trpc.ops.inventory.list.useQuery(localBranch ? { date, branchId: localBranch } : skipToken, { staleTime: 5_000, refetchInterval: Object.values(dirtyItems).some(Boolean) ? false : 10_000, refetchOnWindowFocus: true });
  useEffect(() => {
    if (!query.data) return;
    setDrafts(current => {
      const next = { ...current };
      for (const row of query.data.counts) {
        if (dirtyItems[row.itemId]) continue;
        next[row.itemId] = { openingStock: stockWholeText(row.openingStock), stockIn: stockWholeText(row.stockIn), quantity: row.quantity == null ? "" : stockWholeText(row.quantity), note: row.note || "" };
      }
      return next;
    });
  }, [query.data, dirtyItems]);
  const addItem = trpc.ops.inventory.addItem.useMutation({ onSuccess: async () => { toast.success("Bahan baku ditambahkan"); setItemName(""); setItemDescription(""); await invalidate(); }, onError: error => toast.error(error.message) });
  const updateItem = trpc.ops.inventory.updateItem.useMutation({ onSuccess: async () => { toast.success("Detail bahan baku diperbarui"); setEditingItemId(null); await invalidate(); }, onError: error => toast.error(error.message) });
  const removeItem = trpc.ops.inventory.removeItem.useMutation({ onSuccess: async () => { toast.success("Bahan baku dihapus dari daftar aktif; riwayat tetap tersimpan"); await invalidate(); }, onError: error => toast.error(error.message) });
  const saveCount = trpc.ops.inventory.saveCount.useMutation({ onSuccess: async (_result, values) => {
    toast.success("Stock opname tersimpan");
    setDrafts(current => ({ ...current, [values.itemId]: { openingStock: String(values.openingStock ?? "0"), stockIn: String(values.stockIn), quantity: String(values.quantity), note: values.note || "" } }));
    await invalidate();
    setDirtyItems(current => ({ ...current, [values.itemId]: false }));
    setExpectedVersions(current => { const next = { ...current }; delete next[values.itemId]; return next; });
    setConflictedItems(current => ({ ...current, [values.itemId]: false }));
  }, onError: (error, values) => {
    if (error.data?.code === "CONFLICT") setConflictedItems(current => ({ ...current, [values.itemId]: true }));
    toast.error(error.message);
  } });
  const reloadConflict = async (itemId: number) => {
    const result = await query.refetch();
    const latest = result.isError ? undefined : result.data?.counts.find(row => row.itemId === itemId);
    if (!latest) { toast.error("Data terbaru belum dapat dimuat. Coba segarkan kembali."); return; }
    setDrafts(current => ({ ...current, [itemId]: { openingStock: stockWholeText(latest.openingStock), stockIn: stockWholeText(latest.stockIn), quantity: latest.quantity == null ? "" : stockWholeText(latest.quantity), note: latest.note || "" } }));
    setDirtyItems(current => ({ ...current, [itemId]: false }));
    setExpectedVersions(current => { const next = { ...current }; delete next[itemId]; return next; });
    setConflictedItems(current => ({ ...current, [itemId]: false }));
    toast.success("Versi terbaru dimuat. Periksa kembali sebelum menyimpan.");
  };
  if (!localBranch) return <><SectionTitle eyebrow="Kendali stok" title="Stock Opname" detail="Pilih cabang dan mulai dengan menambahkan item persediaan."/><Empty title="Belum ada cabang" detail="Tambahkan cabang terlebih dahulu pada menu Cabang."/></>;
  if (query.isLoading) return <PageLoading/>;
  const branchName = branches.find(item => item.id === localBranch)?.name || "Cabang";
  const updateDraft = (itemId: number, patch: Partial<StockDraft>) => {
    const serverRow = query.data?.counts.find(row => row.itemId === itemId);
    const initialVersion: StockExpected = {
      current: !serverRow || serverRow.id == null ? null : { id: serverRow.id, openingStock: String(serverRow.persistedOpeningStock ?? "0"), stockIn: String(serverRow.persistedStockIn ?? "0"), stockOut: String(serverRow.persistedStockOut ?? "0"), quantity: String(serverRow.quantity ?? "0"), note: serverRow.note ?? null },
      previous: serverRow?.previousVersion ?? null,
    };
    setExpectedVersions(current => Object.prototype.hasOwnProperty.call(current, itemId) ? current : { ...current, [itemId]: initialVersion });
    setDrafts(current => ({ ...current, [itemId]: { ...(current[itemId] || blankStockDraft()), ...patch } }));
    setDirtyItems(current => ({ ...current, [itemId]: true }));
  };
  const updateQuantityDraft = (itemId: number, field: "openingStock" | "stockIn" | "quantity", value: string) => {
    if (value === "" || /^\d+$/.test(value)) updateDraft(itemId, { [field]: value });
  };
  const inventoryWriteReady = query.data?.inventoryWriteCapabilitiesVersion === 3;
  const hasUnsavedChanges = Object.values(dirtyItems).some(Boolean) || editingItemId !== null;
  const lastSynced = query.dataUpdatedAt ? new Date(query.dataUpdatedAt).toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";
  const exportExcelRange = async (startDate: string, endDate: string) => {
    const dates = stockOpnameDates(startDate, endDate);
    const records = await utils.ops.inventory.exportRange.fetch({ startDate, endDate, branchId: localBranch });
    const items = (query.data?.items || []).map(item => ({ id: item.id, name: item.name, unit: item.unit }));
    const sheet = buildStockOpnameWideSheet(items, records, dates);
    if (!sheet.rows.length) throw new Error("Belum ada bahan baku atau riwayat stok untuk diekspor.");
    const branchSlug = branchName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || `cabang-${localBranch}`;
    const downloaded = await downloadGroupedXlsx(
      `secerca-stock-${branchSlug}-${startDate}-${endDate}`,
      "Stock Opname",
      sheet.groupHeaders,
      sheet.subHeaders,
      sheet.rows,
      sheet.merges,
    );
    if (!downloaded) throw new Error("Belum ada bahan baku untuk dibuatkan file Excel.");
    toast.success("Excel Stock Opname per tanggal berhasil diunduh.");
  };
  const submitItemEdit = (event: FormEvent) => {
    event.preventDefault();
    if (editingItemId === null) return;
    const currentItem = query.data?.items.find(item => item.id === editingItemId);
    const detailsChanged = currentItem && (currentItem.name !== editingName.trim() || (currentItem.description || "") !== editingDescription.trim() || currentItem.unit !== editingUnit);
    if (detailsChanged && !window.confirm("Perubahan nama, deskripsi, atau satuan akan memperbarui label bahan baku pada riwayat Stock Opname. Lanjutkan?")) return;
    updateItem.mutate({ itemId: editingItemId, name: editingName, description: editingDescription, unit: editingUnit });
  };
  const cancelItemEdit = () => { setEditingItemId(null); setEditingName(""); setEditingDescription(""); setEditingUnit("pcs"); };
  return <>
    <SectionTitle eyebrow="Kendali stok" title="Stock Opname harian" detail={`${shortDate(date)} · ${branchName}`} action={<div className="flex flex-wrap items-center gap-2">
      <div aria-live="polite" className="inline-flex items-center gap-2 rounded-full bg-[#F0FDF4] px-3 py-2 text-[10px] font-semibold text-[#1F7A4C]"><span className={`h-1.5 w-1.5 rounded-full ${query.isError ? "bg-red-500" : "animate-pulse bg-gradient-to-br from-[#144A30] via-[#1F7A4C]"}`}/>{query.isError ? "Gagal sinkron" : query.isFetching ? "Sinkronisasi…" : `Live · ${lastSynced}`}</div>
      <button type="button" aria-label="Segarkan laporan Stock Opname" className="inline-flex items-center gap-1.5 rounded-full border border-[#EAECEF] bg-[#FFFFFF] px-3 py-2.5 text-xs font-semibold text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-50" onClick={() => void query.refetch()} disabled={query.isFetching}><RefreshCw size={14} className={query.isFetching ? "animate-spin" : ""}/>Segarkan</button>
      <ExcelRangeExport defaultDate={date} disabled={hasUnsavedChanges || saveCount.isPending || query.isFetching} onExport={exportExcelRange}/>
    </div>}/>
    <Panel className="mb-5 p-5">
      <form className="grid gap-3 sm:grid-cols-[1.15fr_1.15fr_.65fr_auto] sm:items-end" onSubmit={event => { event.preventDefault(); addItem.mutate({ name: itemName, description: itemDescription, unit }); }}>
        <Field label="Nama bahan baku"><input className={inputClass} value={itemName} maxLength={160} onChange={event => setItemName(event.target.value)} placeholder="Contoh: Biji kopi house blend" required/></Field>
        <Field label="Deskripsi (opsional)"><input className={inputClass} value={itemDescription} maxLength={1000} onChange={event => setItemDescription(event.target.value)} placeholder="Keterangan bahan baku"/></Field>
        <Field label="Satuan"><select className={inputClass} value={unit} onChange={event => setUnit(event.target.value as InventoryUnit)}>{INVENTORY_UNITS.map(option => <option key={option} value={option}>{option}</option>)}</select></Field>
        <PrimaryButton type="submit" disabled={addItem.isPending || !inventoryWriteReady}><Plus size={15}/> Tambah item</PrimaryButton>
      </form>
    </Panel>
    {editingItemId !== null && <Panel className="mb-5 border-[#D1FAE5] bg-[#FFFFFF] p-5">
      <form className="space-y-4" onSubmit={submitItemEdit}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-serif text-lg font-semibold text-[#111827]">Ubah detail bahan baku</h2><p className="mt-1 text-xs text-[#6B7280]">Perubahan nama, deskripsi, atau satuan akan memperbarui label pada riwayat Stock Opname.</p></div><button type="button" className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-semibold text-[#6B7280] hover:bg-[#F9FAFB]" onClick={cancelItemEdit}><X size={14}/> Batal</button></div>
        <div className="grid gap-3 sm:grid-cols-[1.15fr_1.15fr_.65fr_auto] sm:items-end">
          <Field label="Nama bahan baku"><input className={inputClass} value={editingName} maxLength={160} onChange={event => setEditingName(event.target.value)} required/></Field>
          <Field label="Deskripsi (opsional)"><input className={inputClass} value={editingDescription} maxLength={1000} onChange={event => setEditingDescription(event.target.value)} placeholder="Keterangan bahan baku"/></Field>
          <Field label="Satuan"><select className={inputClass} value={editingUnit} onChange={event => setEditingUnit(event.target.value as InventoryUnit)}>{INVENTORY_UNITS.map(option => <option key={option} value={option}>{option}</option>)}</select></Field>
          <PrimaryButton type="submit" disabled={updateItem.isPending}>{updateItem.isPending ? "Menyimpan…" : "Simpan perubahan"}</PrimaryButton>
        </div>
      </form>
    </Panel>}
    <Panel className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-serif text-xl font-semibold">Laporan stok live</h2><p className="mt-1 text-xs text-[#6B7280]">Data tersinkron otomatis setiap 5 detik dan setelah disimpan. Rumus otomatis: Stock Awal + Stock Masuk − Stock Akhir = Stock Keluar. Stock Awal dari hari sebelumnya tetap dapat disesuaikan.</p><p className="mt-1 text-xs text-[#6B7280]">Excel menampilkan satu baris per bahan baku dengan empat kolom untuk setiap tanggal (maksimal 366 hari per file); ekspor hanya tersedia setelah perubahan tersimpan.</p>{query.data && !inventoryWriteReady && <p role="status" className="mt-2 text-xs font-semibold text-amber-700">Versi server sedang diperbarui. Penyimpanan dan pengelolaan bahan baku sementara dinonaktifkan; muat ulang setelah pembaruan selesai.</p>}{hasUnsavedChanges && <p className="mt-2 text-xs font-semibold text-amber-700">Ada perubahan lokal yang belum disimpan.</p>}</div>{branches.length > 1 && !branchId && <select className={`${inputClass} w-auto min-w-[170px]`} value={localBranch} onChange={event => { const nextBranch = Number(event.target.value); if (hasUnsavedChanges && !window.confirm("Perubahan yang belum disimpan akan hilang. Lanjutkan pindah cabang?")) return; setLocalBranch(nextBranch); }}>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>}</div>
      {query.data?.items.length ? <div role="region" aria-label="Tabel Stock Opname" tabIndex={0} className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F7A4C]"><table className="w-full min-w-[1180px] text-left text-sm"><thead><tr className="border-b border-[#EAECEF] text-[10px] uppercase tracking-wide text-[#6B7280]"><th className="px-3 py-3 font-semibold">Nama item</th><th className="px-3 py-3 font-semibold">Satuan</th><th className="px-3 py-3 font-semibold">Stok awal (dapat disesuaikan)</th><th className="px-3 py-3 font-semibold">Stok masuk</th><th className="px-3 py-3 font-semibold">Stok akhir (fisik)</th><th className="px-3 py-3 font-semibold">Stok keluar (otomatis)</th><th className="px-3 py-3 font-semibold">Catatan</th><th className="px-3 py-3"/></tr></thead>
        <tbody>{sortStockOpnameItems(query.data.counts, row => row.itemName).map(row => {
          const draft = drafts[row.itemId] || blankStockDraft();
          const stockOut = draft.quantity === "" ? null : calculateStockOut(draft.openingStock, draft.stockIn, draft.quantity);
          const expectedVersion = Object.prototype.hasOwnProperty.call(expectedVersions, row.itemId) ? expectedVersions[row.itemId] : {
            current: row.id == null ? null : { id: row.id, openingStock: String(row.persistedOpeningStock ?? "0"), stockIn: String(row.persistedStockIn ?? "0"), stockOut: String(row.persistedStockOut ?? "0"), quantity: String(row.quantity ?? "0"), note: row.note ?? null },
            previous: row.previousVersion ?? null,
          };
          return <tr key={row.itemId} className="border-b border-[#F3F4F6] last:border-0 align-top">
            <td className="px-3 py-3 font-semibold text-[#111827]">{row.itemName}{row.description && <div className="mt-1 max-w-[210px] text-[10px] font-normal leading-4 text-[#6B7280]">{row.description}</div>}<div className="mt-1 text-[10px] font-normal text-[#6B7280]">{row.openingDate ? `Awal dari stok akhir ${shortDate(row.openingDate)}` : "Stok awal pertama"}</div><div className="mt-2 flex flex-wrap gap-1.5">{inventoryWriteReady && <><button type="button" aria-label={`Ubah detail ${row.itemName}`} className="inline-flex items-center gap-1 -xl border border-[#D1FAE5] px-2 py-1 text-[10px] font-semibold text-[#1F7A4C] hover:bg-[#F0FDF4] disabled:opacity-40" disabled={hasUnsavedChanges || saveCount.isPending || updateItem.isPending || removeItem.isPending} onClick={() => { const item = query.data?.items.find(candidate => candidate.id === row.itemId); if (!item) return; setEditingItemId(item.id); setEditingName(item.name); setEditingDescription(item.description || ""); setEditingUnit(item.unit as InventoryUnit); }}><Pencil size={11}/> Edit</button><button type="button" aria-label={`Hapus ${row.itemName}`} className="inline-flex items-center gap-1 -xl border border-[#efe0dc] px-2 py-1 text-[10px] font-semibold text-[#9d5c50] hover:bg-[#fbefec] disabled:opacity-40" disabled={hasUnsavedChanges || saveCount.isPending || updateItem.isPending || removeItem.isPending} onClick={() => { if (window.confirm(`Hapus “${row.itemName}” dari daftar aktif? Riwayat Stock Opname lama tetap tersimpan.`)) removeItem.mutate({ itemId: row.itemId }); }}><Trash2 size={11}/> Hapus</button></>}</div></td>
            <td className="px-3 py-3 text-[#6B7280]">{row.unit}</td>
            <td className="px-3 py-3"><input aria-label={`Stok awal ${row.itemName} (dapat disesuaikan)`} type="number" min="0" step="1" inputMode="numeric" className={`${inputClass} max-w-[110px]`} value={draft.openingStock} onChange={event => updateQuantityDraft(row.itemId, "openingStock", event.target.value)}/></td>
            <td className="px-3 py-3"><input aria-label={`Stok masuk ${row.itemName}`} type="number" min="0" step="1" inputMode="numeric" className="w-[110px] rounded-full border border-[#EAECEF] bg-[#FFFFFF] px-3 py-2.5 text-sm outline-none focus:border-[#1F7A4C]" value={draft.stockIn} onChange={event => updateQuantityDraft(row.itemId, "stockIn", event.target.value)}/></td>
            <td className="px-3 py-3"><input aria-label={`Stok akhir fisik ${row.itemName}`} type="number" min="0" step="1" inputMode="numeric" className="w-[130px] rounded-full border border-[#EAECEF] bg-[#FFFFFF] px-3 py-2.5 text-sm outline-none focus:border-[#1F7A4C]" value={draft.quantity} onChange={event => updateQuantityDraft(row.itemId, "quantity", event.target.value)} placeholder="Hitung fisik"/></td>
            <td className="px-3 py-3"><span className={`font-semibold tabular-nums ${stockOut !== null && stockOut < 0 ? "text-amber-700" : "text-[#1F7A4C]"}`}>{stockOut === null ? "—" : `${stockDisplay(stockOut)} ${row.unit}`}</span><div className="mt-1 text-[10px] text-[#6B7280]">{stockOut !== null && stockOut < 0 ? "Hasil negatif; periksa stok awal, masuk, dan akhir." : "Awal + masuk − akhir"}</div></td>
            <td className="px-3 py-3 text-xs text-[#6B7280]">{row.note || "—"}</td>
            <td className="px-3 py-3 text-right"><button className="rounded-full bg-[#F0FDF4] px-3 py-2 text-xs font-semibold text-[#1F7A4C] hover:bg-[#D1FAE5] disabled:opacity-50" disabled={!inventoryWriteReady || saveCount.isPending || draft.quantity === "" || conflictedItems[row.itemId]} onClick={() => saveCount.mutate({ branchId: localBranch!, itemId: row.itemId, countDate: date, openingStock: amountInput(draft.openingStock), stockIn: amountInput(draft.stockIn), quantity: amountInput(draft.quantity), note: draft.note, expected: expectedVersion.current, expectedPrevious: expectedVersion.previous })}>Simpan</button>{conflictedItems[row.itemId] && <div className="mt-2 max-w-[220px] text-left"><p className="mb-1 text-[10px] leading-4 text-red-700">Data server berubah. Draft lokal tetap utuh; catat nilai yang ingin dipertahankan sebelum memuat versi terbaru.</p><button type="button" className="rounded-full border border-red-200 bg-[#FFFFFF] px-2.5 py-1.5 text-[10px] font-semibold text-red-700 hover:bg-red-50" onClick={() => { if (window.confirm("Muat versi terbaru dari server dan buang draft lokal untuk item ini?")) void reloadConflict(row.itemId); }}>Muat versi terbaru</button></div>}</td>
          </tr>;
        })}</tbody></table></div> : <Empty title="Belum ada item persediaan" detail="Tambahkan bahan baku atau perlengkapan yang ingin dihitung."/>}
    </Panel>
  </>;
}

function TransactionsPage({ date, branchId, branches, invalidate }: { date: string; branchId?: number; branches: Array<{id:number;name:string}>; invalidate: () => Promise<void> }) {
  const utils = trpc.useUtils();
  const [localBranch, setLocalBranch] = useState<number | undefined>(branchId || branches[0]?.id);
  const [draft, setDraft] = useState(emptyDraft);
  const [conflict, setConflict] = useState(false);
  const [draftKey, setDraftKey] = useState("");
  const currentKey = `${localBranch ?? ""}:${date}`;
  const form = draft.form;
  const setForm = (update: (value: typeof form) => typeof form) => setDraft(value => ({ ...value, form: update(value.form), dirty: true }));
  useEffect(() => { if (branchId) setLocalBranch(branchId); else if (!localBranch && branches[0]) setLocalBranch(branches[0].id); }, [branchId, branches, localBranch]);
  const query = trpc.ops.transactions.list.useQuery({ date, branchId: localBranch }, { enabled: Boolean(localBranch), refetchInterval: 15_000 });
  const record = query.data?.[0];
  useEffect(() => { setDraft(emptyDraft()); setConflict(false); setDraftKey(currentKey); }, [currentKey]);
  useEffect(() => {
    if (!query.isSuccess) return;
    setDraft(value => refreshDraft(value, record ? { version: record.version, cash: String(record.cash), qris: String(record.qris), ovo: String(record.ovo), shopeePay: String(record.shopeePay), gopay: String(record.gopay), orderCount: String(record.orderCount), note: record.note || "" } : null));
  }, [query.data, query.isSuccess, date, localBranch]);
  const save = trpc.ops.transactions.save.useMutation({ onSuccess: async row => { setDraft(value => ({ ...value, expectedVersion: row.version, dirty: true })); setConflict(false); toast.success("Laporan transaksi harian tersimpan"); await invalidate(); }, onError: error => { if (error.data?.code === "CONFLICT") setConflict(true); toast.error(error.message); } });
  const submitTransaction = (input: { branchId: number; date: string; cash: number; qris: number; ovo: number; shopeePay: number; gopay: number; orderCount: number; note: string }) => { if (!conflict && draftKey === currentKey && query.isSuccess && !save.isPending) save.mutate({ ...input, expectedVersion: draft.expectedVersion }); };
  const saveTransaction = { mutate: submitTransaction };
  const reloadTransaction = async () => {
    if (!window.confirm("Muat data terbaru dan buang draft lokal?")) return;
    const result = await query.refetch();
    if (!result.isSuccess) { toast.error("Gagal memuat data terbaru"); return; }
    const row = result.data?.[0];
    setDraft(refreshDraft(emptyDraft(), row ? { version: row.version, cash: String(row.cash), qris: String(row.qris), ovo: String(row.ovo), shopeePay: String(row.shopeePay), gopay: String(row.gopay), orderCount: String(row.orderCount), note: row.note || "" } : null));
    setConflict(false);
  };
  if (!localBranch) return <><SectionTitle eyebrow="Penutupan kas" title="Transaksi harian" detail="Pilih cabang untuk mencatat total pembayaran."/><Empty title="Belum ada cabang" detail="Tambahkan cabang pada menu Cabang sebelum mencatat transaksi."/></>;
  if (query.isLoading) return <PageLoading/>;
  const total = [form.cash, form.qris, form.ovo, form.shopeePay, form.gopay].reduce((sum, value) => sum + amountInput(value), 0);
  const fields = [{ key: "cash", label: "Cash", icon: <Banknote size={16}/> }, { key: "qris", label: "QRIS", icon: <WalletCards size={16}/> }, { key: "ovo", label: "OVO", icon: <CircleDollarSign size={16}/> }, { key: "shopeePay", label: "ShopeePay", icon: <WalletCards size={16}/> }, { key: "gopay", label: "GoPay", icon: <WalletCards size={16}/> }] as const;
  const exportXlsxRange = async (startDate: string, endDate: string) => {
    if (!localBranch) throw new Error("Pilih cabang sebelum mengekspor transaksi.");
    const rows = await utils.ops.transactions.exportRange.fetch({ startDate, endDate, branchId: localBranch });
    if (!rows.length) { toast("Tidak ada data transaksi pada rentang tanggal ini."); return; }
    const downloaded = await downloadRowsXlsx(`secerca-transaksi-${startDate}-${endDate}`, "Transaksi", rows.map(row => ({
      Tanggal: row.transactionDate,
      Cabang: row.branchName,
      Cash: Number(row.cash || 0),
      QRIS: Number(row.qris || 0),
      OVO: Number(row.ovo || 0),
      ShopeePay: Number(row.shopeePay || 0),
      GoPay: Number(row.gopay || 0),
      Total: [row.cash, row.qris, row.ovo, row.shopeePay, row.gopay].reduce((sum, value) => sum + Number(value || 0), 0),
      "Jumlah pesanan": row.orderCount,
      Catatan: row.note || "",
    })));
    if (!downloaded) { toast("Tidak ada data transaksi pada rentang tanggal ini."); return; }
    toast.success("Excel transaksi berhasil diunduh.");
  };
  return <><SectionTitle eyebrow="Penutupan kas" title="Transaksi harian" detail={`${shortDate(date)} · ${branches.find(item => item.id === localBranch)?.name || "Cabang"}`} action={<ExcelRangeExport defaultDate={date} onExport={exportXlsxRange}/>}/>
    {conflict && <div role="alert" className="mb-4 text-sm text-red-700">Data server berubah. Draft lokal tetap utuh. <button type="button" className="underline" onClick={() => void reloadTransaction()}>Muat versi terbaru</button></div>}
    <div className="grid gap-5 xl:grid-cols-[1.2fr_.8fr]"><Panel className="p-5 sm:p-6"><div className="mb-5 flex items-center justify-between"><div><h2 className="font-serif text-xl font-semibold">Rincian pembayaran</h2><p className="mt-1 text-xs text-[#6B7280]">Masukkan total per metode untuk laporan penutupan.</p></div>{branches.length > 1 && !branchId && <select className={`${inputClass} w-auto min-w-[145px]`} value={localBranch} onChange={event => setLocalBranch(Number(event.target.value))}>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>}</div><form onSubmit={event => { event.preventDefault(); saveTransaction.mutate({ branchId: localBranch!, date, cash: amountInput(form.cash), qris: amountInput(form.qris), ovo: amountInput(form.ovo), shopeePay: amountInput(form.shopeePay), gopay: amountInput(form.gopay), orderCount: amountInput(form.orderCount), note: form.note }); }}><div className="grid gap-4 sm:grid-cols-2">{fields.map(field => <Field key={field.key} label={field.label}><div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7280]">{field.icon}</span><input type="number" min="0" step="1" className={`${inputClass} pl-10`} value={form[field.key]} onChange={event => setForm(value => ({ ...value, [field.key]: event.target.value }))} placeholder="0"/></div></Field>)}<Field label="Jumlah pesanan"><input type="number" min="0" step="1" className={inputClass} value={form.orderCount} onChange={event => setForm(value => ({ ...value, orderCount: event.target.value }))} placeholder="0"/></Field><Field label="Catatan penutupan" className="sm:col-span-2"><textarea className={`${inputClass} min-h-20`} value={form.note} onChange={event => setForm(value => ({ ...value, note: event.target.value }))} placeholder="Catatan untuk shift berikutnya…"/></Field></div><div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#EAECEF] pt-4"><div><div className="text-xs text-[#6B7280]">Total penerimaan</div><div className="font-serif text-2xl font-semibold text-[#111827]">{money(total)}</div></div><PrimaryButton type="submit" disabled={save.isPending}><Check size={15}/> Simpan laporan</PrimaryButton></div></form></Panel><Panel className="p-5 sm:p-6"><div className="mb-4 text-[11px] font-bold uppercase tracking-[.15em] text-[#1F7A4C]">Riwayat harian</div>{query.data?.length ? <div className="space-y-3">{query.data.map(row => <div key={row.id} className="rounded-2xl border border-[#EAECEF] p-4"><div className="flex items-start justify-between gap-3"><div><div className="font-semibold text-[#374151]">{row.branchName}</div><div className="mt-1 text-xs text-[#6B7280]">{shortDate(row.transactionDate)} · {row.orderCount} pesanan</div></div><div className="text-right font-semibold text-[#374151]">{money([row.cash,row.qris,row.ovo,row.shopeePay,row.gopay].reduce((sum,value) => sum + Number(value || 0),0))}</div></div><div className="mt-3 flex flex-wrap gap-2 text-[10px] text-[#6B7280]">{fields.map(field => <span key={field.key} className="rounded-full bg-[#F3F4F6] px-2 py-1">{field.label}: {money(row[field.key])}</span>)}</div></div>)}</div> : <Empty title="Belum ada transaksi hari ini" detail="Laporan akan muncul setelah penutupan kas disimpan."/>}</Panel></div>
  </>;
}

function ExpensesPage({ date, branchId, branches, allowGeneral, invalidate }: { date: string; branchId?: number; branches: Array<{id:number;name:string}>; allowGeneral: boolean; invalidate: () => Promise<void> }) {
  const utils = trpc.useUtils();
  const [form, setForm] = useState({ category: "Bahan baku", description: "", amount: "", vendor: "", branchId: branchId ? String(branchId) : "" });
  const [file, setFile] = useState<File | null>(null);
  const [receiptId, setReceiptId] = useState<number | null>(null);
  const [receiptDownload, setReceiptDownload] = useState<{ id: number; url: string; name: string } | null>(null);
  const [receiptError, setReceiptError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  useEffect(() => { if (branchId) setForm(value => ({ ...value, branchId: String(branchId) })); }, [branchId]);
  const query = trpc.ops.expenses.list.useQuery({ date, branchId }, { refetchInterval: 15_000 });
  const receiptStorage = trpc.ops.expenses.receiptStorageInfo.useQuery(undefined, { retry: false });
  const receiptQuery = trpc.ops.expenses.receiptUrl.useQuery({ id: receiptId || 0 }, { enabled: Boolean(receiptId) });
  const create = trpc.ops.expenses.create.useMutation({ onSuccess: async () => { toast.success("Pengeluaran dan bukti tersimpan"); setForm(value => ({ ...value, description: "", amount: "", vendor: "" })); setFile(null); setUploadProgress(0); await invalidate(); }, onError: error => toast.error(error.message) });
  const uploadStart = trpc.ops.expenses.receiptUploadStart.useMutation();
  const uploadChunk = trpc.ops.expenses.receiptUploadChunk.useMutation();

  // Drive receipts are streamed back in chunks and assembled into a local blob.
  useEffect(() => {
    const descriptor = receiptQuery.data?.drive;
    if (!receiptId || !descriptor) return;
    let active = true;
    setReceiptError("");
    void (async () => {
      const parts: ArrayBuffer[] = [];
      let offset = 0;
      while (offset < descriptor.size) {
        const chunk = await utils.ops.expenses.receiptDownloadChunk.fetch({ id: receiptId, offset });
        if (!active) return;
        if (chunk.offset !== offset || chunk.totalSize !== descriptor.size || !chunk.dataBase64) throw new Error("Urutan bagian nota tidak valid.");
        const bytes = base64ToBytes(chunk.dataBase64);
        if (!bytes.length || bytes.length > descriptor.size) throw new Error("Ukuran bagian nota tidak valid.");
        const copy = new Uint8Array(bytes.length); copy.set(bytes);
        parts.push(copy.buffer);
        offset += bytes.length;
      }
      if (offset !== descriptor.size) throw new Error("Ukuran nota yang diterima tidak cocok.");
      const url = URL.createObjectURL(new Blob(parts, { type: descriptor.mimeType }));
      if (active) setReceiptDownload({ id: receiptId, url, name: descriptor.name });
      else URL.revokeObjectURL(url);
    })().catch(error => { if (active) setReceiptError(error instanceof Error ? error.message : "Nota tidak dapat diunduh."); });
    return () => { active = false; };
  }, [receiptId, receiptQuery.data, utils]);
  useEffect(() => () => { if (receiptDownload?.url) URL.revokeObjectURL(receiptDownload.url); }, [receiptDownload]);

  const uploadToDrive = async (selected: File, mimeType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf", targetBranch?: number, namingContext?: { expenseDate: string; category: string; description: string; amount: number }) => {
    const chunkBytes = receiptStorage.data?.chunkBytes ?? 1024 * 1024;
    // Kirim metadata agar server menyusun nama berkas otomatis.
    let status = await uploadStart.mutateAsync({ name: selected.name, mimeType, size: selected.size, branchId: targetBranch, ...(namingContext ?? {}) });
    const uploadId = status.uploadId;
    while (!status.complete && status.nextOffset < selected.size) {
      const offset = status.nextOffset;
      const dataBase64 = await readBlobPartAsBase64(selected, offset, chunkBytes);
      try {
        status = await uploadChunk.mutateAsync({ uploadId, offset, dataBase64 });
      } catch (error) {
        const recovered = await utils.ops.expenses.receiptUploadStatus.fetch({ uploadId });
        if (recovered.nextOffset === offset && !recovered.complete) throw error;
        status = recovered;
      }
      setUploadProgress(Math.min(100, Math.round((status.nextOffset / selected.size) * 100)));
    }
    if (!status.complete || !status.fileId) status = await utils.ops.expenses.receiptUploadStatus.fetch({ uploadId });
    if (!status.complete || !status.fileId) throw new Error("Upload nota belum selesai. Coba simpan kembali.");
    return { receiptDriveFileId: status.fileId, receiptUploadId: uploadId, receiptSize: selected.size, receiptName: selected.name, receiptMimeType: mimeType };
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const baseInput = {
      branchId: form.branchId ? Number(form.branchId) : branchId,
      expenseDate: date,
      category: form.category,
      description: form.description,
      amount: amountInput(form.amount),
      vendor: form.vendor || null,
    };
    let receiptInput: { receiptBase64?: string; receiptName?: string; receiptMimeType?: "image/jpeg" | "image/png" | "image/webp" | "application/pdf"; receiptDriveFileId?: string; receiptUploadId?: string; receiptSize?: number } = {};

    if (file) {
      const allowedTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
      if (!allowedTypes.includes(file.type as typeof allowedTypes[number])) { toast.error("Lampirkan foto JPG/PNG/WebP atau PDF."); return; }
      const mimeType = file.type as typeof allowedTypes[number];
      if (!receiptStorage.data) { toast.error("Informasi penyimpanan nota belum siap. Coba lagi sebentar."); return; }
      if (receiptStorage.data.mode === "google_drive") {
        setUploading(true); setUploadProgress(0);
        try {
          receiptInput = await uploadToDrive(file, mimeType, baseInput.branchId, {
            expenseDate: baseInput.expenseDate,
            category: baseInput.category,
            description: baseInput.description,
            amount: baseInput.amount,
          });
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Upload nota ke Google Drive gagal.");
          return;
        } finally {
          setUploading(false);
        }
      } else {
        try {
          receiptInput = { receiptBase64: await readBlobPartAsBase64(file, 0, file.size), receiptName: file.name, receiptMimeType: mimeType };
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "File nota tidak dapat dibaca.");
          return;
        }
      }
    }

    await create.mutateAsync({ ...baseInput, ...receiptInput }).catch(() => undefined);
  };

  const exportXlsxRange = async (startDate: string, endDate: string) => {
    const rows = await utils.ops.expenses.exportRange.fetch({ startDate, endDate, branchId });
    if (!rows.length) { toast("Tidak ada data pengeluaran pada rentang tanggal ini."); return; }
    const downloaded = await downloadRowsXlsx(`secerca-pengeluaran-${startDate}-${endDate}`, "Pengeluaran", rows.map(row => ({
      Tanggal: row.expenseDate,
      Cabang: row.branchName || "Umum",
      Kategori: row.category,
      Keterangan: row.description,
      Pemasok: row.vendor || "",
      "Jumlah (Rp)": Number(row.amount || 0),
      "Nama bukti": row.receiptName || "",
      "Dibuat oleh": row.createdBy,
    })));
    if (!downloaded) { toast("Tidak ada data pengeluaran pada rentang tanggal ini."); return; }
    toast.success("Excel pengeluaran berhasil diunduh.");
  };

  const driveMode = receiptStorage.data?.mode === "google_drive";
  const storageLabel = receiptStorage.isLoading ? "Memeriksa penyimpanan nota…" : driveMode ? "Tersimpan aman di Google Drive" : receiptStorage.data ? "Tersimpan di penyimpanan internal" : "Penyimpanan nota belum dikonfigurasi";

  return <>
    <SectionTitle eyebrow="Keuangan" title="Pengeluaran" detail={`${shortDate(date)} · Catat biaya beserta foto nota atau invoice.`} action={<ExcelRangeExport defaultDate={date} onExport={exportXlsxRange}/>}/>
    <div className="grid gap-5 xl:grid-cols-[.9fr_1.1fr]">
      <Panel className="p-5 sm:p-6">
        <div className="mb-5"><h2 className="font-serif text-xl font-semibold">Catat pengeluaran</h2><p className="mt-1 text-xs text-[#6B7280]">Lampirkan bukti pembayaran agar mudah diperiksa. {storageLabel}.</p></div>
        <form onSubmit={event => void submit(event)} className="space-y-4">
          <Field label="Kategori"><select className={inputClass} value={form.category} onChange={event => setForm(value => ({ ...value, category: event.target.value }))}>{["Bahan baku","Gaji & tunjangan","Operasional","Perawatan","Sewa","Utilitas","Lainnya"].map(item => <option key={item}>{item}</option>)}</select></Field>
          {!branchId && branches.length > 1 && <Field label="Cabang"><select required={!allowGeneral} className={inputClass} value={form.branchId} onChange={event => setForm(value => ({ ...value, branchId: event.target.value }))}><option value="">{allowGeneral ? "Semua / umum" : "Pilih cabang"}</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field>}
          <Field label="Keterangan"><input className={inputClass} value={form.description} onChange={event => setForm(value => ({ ...value, description: event.target.value }))} placeholder="Contoh: Susu segar untuk operasional" required/></Field>
          <div className="grid gap-4 sm:grid-cols-2"><Field label="Jumlah (Rp)"><input type="number" min="1" step="1" className={inputClass} value={form.amount} onChange={event => setForm(value => ({ ...value, amount: event.target.value }))} placeholder="0" required/></Field><Field label="Pemasok (opsional)"><input className={inputClass} value={form.vendor} onChange={event => setForm(value => ({ ...value, vendor: event.target.value }))} placeholder="Nama toko / vendor"/></Field></div>
          <label className="block cursor-pointer rounded-2xl border border-dashed border-[#EAECEF] bg-[#FFFFFF] p-4 transition hover:bg-[#F9FAFB]"><div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-2xl bg-[#EAECEF] text-[#6B7280]"><FileImage size={18}/></div><div className="min-w-0 flex-1"><div className="text-sm font-semibold text-[#374151]">{file ? file.name : "Unggah foto nota atau invoice"}</div><div className="mt-1 text-[11px] text-[#6B7280]">JPG, PNG, WebP atau PDF · Maks. 6 MB{file && driveMode ? " · dikirim per bagian ke Drive" : ""}</div></div>{file && <button type="button" className="rounded-2xl p-1 text-[#6B7280] hover:bg-[#FFFFFF]" onClick={event => { event.preventDefault(); setFile(null); setUploadProgress(0); }}><X size={16}/></button>}</div><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={event => { const selected = event.target.files?.[0]; if (!selected) return; if (selected.size > 6 * 1024 * 1024) { toast.error("Ukuran file maksimal 6 MB"); event.target.value = ""; return; } setFile(selected); setUploadProgress(0); }}/></label>
          {uploading && <div className="text-xs text-[#374151]">Mengunggah nota ke Google Drive… {uploadProgress}%</div>}
          <PrimaryButton type="submit" disabled={create.isPending || uploading}><Plus size={15}/>{uploading ? `Mengunggah ${uploadProgress}%…` : create.isPending ? "Menyimpan…" : "Simpan pengeluaran"}</PrimaryButton>
        </form>
      </Panel>
      <Panel className="p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between"><div><h2 className="font-serif text-xl font-semibold">Catatan biaya</h2><p className="mt-1 text-xs text-[#6B7280]">{query.data?.length || 0} item pada {shortDate(date)}</p></div></div>
        {query.isLoading ? <PageLoading/> : query.data?.length ? <div className="space-y-3">{query.data.map(row => <div key={row.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#EAECEF] p-4"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#FFFFFF] text-[#6B7280]"><ReceiptText size={17}/></div><div className="min-w-[150px] flex-1"><div className="font-semibold text-[#111827]">{row.description}</div><div className="mt-1 text-xs text-[#6B7280]">{row.category}{row.vendor ? ` · ${row.vendor}` : ""}{row.branchName ? ` · ${row.branchName}` : ""}</div>{row.receiptName && <button className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#374151] hover:underline" onClick={() => { setReceiptId(row.id); setReceiptDownload(null); setReceiptError(""); }}><FileImage size={12}/>{row.receiptName} <ArrowRight size={11}/></button>}</div><div className="text-right"><div className="font-semibold tabular-nums text-[#374151]">{money(row.amount)}</div><div className="mt-1 text-[10px] text-[#6B7280]">{shortDate(row.expenseDate)}</div></div></div>)}</div> : <Empty title="Belum ada pengeluaran" detail="Biaya dan bukti transaksi akan tercatat di sini."/>}
        {receiptId && <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F0FDF4] p-3 text-xs"><span className="text-[#374151]">{receiptError || (receiptQuery.isLoading || (receiptQuery.data?.drive && !receiptDownload) ? "Memuat bukti secara aman…" : receiptQuery.data?.unavailable ? "Bukti lama ini tidak tersedia di penyimpanan baru." : "Bukti siap dibuka melalui tautan aman.")}</span>{receiptQuery.data?.url && <a className="inline-flex items-center gap-1 font-semibold text-[#374151] underline" href={receiptQuery.data.url} target="_blank" rel="noreferrer">Buka bukti <ArrowRight size={12}/></a>}{receiptDownload?.id === receiptId && <><a className="inline-flex items-center gap-1 font-semibold text-[#374151] underline" href={receiptDownload.url} target="_blank" rel="noreferrer">Lihat bukti <ArrowRight size={12}/></a><a className="inline-flex items-center gap-1 font-semibold text-[#374151] underline" href={receiptDownload.url} download={receiptDownload.name}>Unduh</a></>}<button onClick={() => { setReceiptId(null); setReceiptDownload(null); setReceiptError(""); }} className="rounded-2xl p-1 text-[#6B7280]"><X size={14}/></button></div>}
      </Panel>
    </div>
  </>;
}

function BranchesPage({ branches, invalidate }: { branches: Array<{id:number;name:string;address:string|null;active:boolean;createdAt:Date}>; invalidate: () => Promise<void> }) {
  const [name, setName] = useState(""); const [address, setAddress] = useState("");
  const create = trpc.ops.branches.create.useMutation({ onSuccess: async () => { toast.success("Cabang ditambahkan"); setName(""); setAddress(""); await invalidate(); }, onError: error => toast.error(error.message) });
  const exportBranches = async () => {
    const downloaded = await downloadRowsXlsx("secerca-cabang", "Cabang", branches.map(row => ({
      ID: row.id,
      Nama: row.name,
      Alamat: row.address || "",
      Status: row.active ? "Aktif" : "Nonaktif",
      Dibuat: new Date(row.createdAt).toISOString(),
    })));
    if (downloaded) toast.success("Excel daftar cabang berhasil diunduh.");
    else toast("Belum ada data cabang untuk diekspor.");
  };
  return <><SectionTitle eyebrow="Jaringan kedai" title="Cabang operasional" detail="Kelola lokasi kerja dan pantau operasional per cabang." action={<ExportButton onClick={() => void exportBranches()} disabled={!branches.length}/>}/><div className="grid gap-5 xl:grid-cols-[.78fr_1.22fr]"><Panel className="p-5 sm:p-6"><h2 className="font-serif text-xl font-semibold">Tambah cabang</h2><p className="mb-5 mt-1 text-xs text-[#6B7280]">Lokasi baru langsung tersedia untuk alur operasional.</p><form onSubmit={event => { event.preventDefault(); create.mutate({ name, address: address || null }); }} className="space-y-4"><Field label="Nama cabang"><input className={inputClass} value={name} onChange={event => setName(event.target.value)} placeholder="Contoh: Secerca Kemang" required/></Field><Field label="Alamat (opsional)"><textarea className={`${inputClass} min-h-24`} value={address} onChange={event => setAddress(event.target.value)} placeholder="Alamat lengkap cabang"/></Field><PrimaryButton type="submit" disabled={create.isPending}><Plus size={15}/> Tambah cabang</PrimaryButton></form></Panel><Panel className="p-5 sm:p-6"><div className="mb-4 flex items-center justify-between"><div><h2 className="font-serif text-xl font-semibold">Daftar cabang</h2><p className="mt-1 text-xs text-[#6B7280]">{branches.length} lokasi</p></div><Store size={19} className="text-[#728581]"/></div>{branches.length ? <div className="grid gap-3 sm:grid-cols-2">{branches.map((row,index) => <div key={row.id} className="rounded-2xl border border-[#EAECEF] p-4"><div className="flex items-start justify-between"><div className={`grid h-10 w-10 place-items-center rounded-2xl ${index%2?"bg-[#FFFFFF] text-[#9b7956]":"bg-[#F0FDF4] text-[#374151]"}`}><Store size={17}/></div><span className="rounded-full bg-[#F0FDF4] px-2.5 py-1 text-[10px] font-bold text-[#374151]">Aktif</span></div><div className="mt-4 font-serif text-lg font-semibold text-[#1F7A4C]">{row.name}</div><p className="mt-1 min-h-8 text-xs leading-5 text-[#6B7280]">{row.address || "Alamat belum ditambahkan"}</p><div className="mt-4 border-t border-[#F3F4F6] pt-3 text-[10px] text-[#9CA3AF]">ID cabang · {row.id}</div></div>)}</div> : <Empty title="Belum ada cabang" detail="Tambahkan cabang pertama untuk mulai mencatat operasional."/>}</Panel></div></>;
}

function EmployeesPage({ branches, allowAllBranches, canDeleteEmployees, invalidate }: { branches: Array<{id:number;name:string}>; allowAllBranches: boolean; canDeleteEmployees: boolean; invalidate: () => Promise<void> }) {
  const query = trpc.ops.employees.list.useQuery(undefined, { refetchInterval: 20_000 });
  const ownPasswordStatus = trpc.auth.localPasswordStatus.useQuery();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [initialPassword, setInitialPassword] = useState("");
  const [confirmInitialPassword, setConfirmInitialPassword] = useState("");
  const [ownCurrentPassword, setOwnCurrentPassword] = useState("");
  const [ownNewPassword, setOwnNewPassword] = useState("");
  const [confirmOwnNewPassword, setConfirmOwnNewPassword] = useState("");
  const [selectedBranchIds, setSelectedBranchIds] = useState<number[]>([]);
  const [allBranches, setAllBranches] = useState(false);
  const [role, setRole] = useState<"manager" | "shift_lead" | "barista">("barista");
  const [permissions, setPermissions] = useState<string[]>(["dashboard", "attendance", "inventory", "transactions"]);
  const [branchSelections, setBranchSelections] = useState<Record<number, number[]>>({});
  const [allBranchSelections, setAllBranchSelections] = useState<Record<number, boolean>>({});
  const [resetPasswords, setResetPasswords] = useState<Record<number, string>>({});
  const [confirmResetPasswords, setConfirmResetPasswords] = useState<Record<number, string>>({});
  const [editingEmployeeId, setEditingEmployeeId] = useState<number | null>(null);
  const [detailDraft, setDetailDraft] = useState<{ name: string; email: string; phone: string; role: "manager" | "shift_lead" | "barista"; avatarUrl: string | null }>({ name: "", email: "", phone: "", role: "barista", avatarUrl: null });
  const roleDefaults: Record<string, string[]> = {
    manager: ["dashboard", "attendance", "inventory", "transactions", "expenses", "branches", "employees"],
    shift_lead: ["dashboard", "attendance", "inventory", "transactions", "expenses"],
    barista: ["dashboard", "attendance", "inventory", "transactions"],
  };

  const create = trpc.ops.employees.create.useMutation({
    onSuccess: async () => {
      toast.success("Akun karyawan dibuat. Sampaikan email dan kata sandi awal secara aman.");
      setName(""); setEmail(""); setPhone(""); setInitialPassword(""); setConfirmInitialPassword(""); setAllBranches(false);
      setSelectedBranchIds(branches[0] ? [branches[0].id] : []);
      await invalidate();
    },
    onError: error => toast.error(error.message),
  });
  const update = trpc.ops.employees.update.useMutation({
    onSuccess: async (_result, variables) => {
      if (variables.newPassword) {
        toast.success("Kata sandi diatur ulang; sesi lokal lama karyawan telah dihentikan.");
        setResetPasswords(value => ({ ...value, [variables.id]: "" }));
        setConfirmResetPasswords(value => ({ ...value, [variables.id]: "" }));
      } else if ("name" in variables || "email" in variables || "phone" in variables || "role" in variables || "avatarUrl" in variables) {
        toast.success("Detail karyawan diperbarui.");
      } else {
        toast.success("Hak akses karyawan diperbarui.");
      }
      setBranchSelections({}); setAllBranchSelections({});
      await invalidate();
    },
    onError: error => toast.error(error.message),
  });
  const removeEmployee = trpc.ops.employees.delete.useMutation({
    onSuccess: async () => { toast.success("Karyawan dihapus dari daftar; akses login dicabut dan riwayat operasional dipertahankan."); setEditingEmployeeId(null); await invalidate(); },
    onError: error => toast.error(error.message),
  });
  const setOwnPassword = trpc.auth.setOwnLocalPassword.useMutation({
    onSuccess: async () => {
      toast.success("Kata sandi lokal akun Anda sudah disimpan.");
      setOwnCurrentPassword(""); setOwnNewPassword(""); setConfirmOwnNewPassword("");
      await ownPasswordStatus.refetch();
    },
    onError: error => toast.error(error.message),
  });
  const changeOwnPassword = trpc.auth.changeOwnLocalPassword.useMutation({
    onSuccess: async () => { toast.success("Kata sandi lokal akun Anda sudah disimpan."); setOwnCurrentPassword(""); setOwnNewPassword(""); setConfirmOwnNewPassword(""); await ownPasswordStatus.refetch(); },
    onError: error => toast.error(error.message),
  });
  useEffect(() => {
    if (!allBranches && !selectedBranchIds.length && branches[0]) setSelectedBranchIds([branches[0].id]);
  }, [branches, allBranches, selectedBranchIds]);
  const setRoleValue = (value: "manager" | "shift_lead" | "barista") => { setRole(value); setPermissions(roleDefaults[value]); };
  const rows = query.data || [];
  const exportEmployees = async () => {
    const downloaded = await downloadRowsXlsx("secerca-karyawan", "Karyawan", rows.map(row => ({
      Nama: row.name,
      Email: row.email,
      Telepon: row.phone || "",
      Cabang: row.branchName || "Semua cabang",
      Peran: ROLE_LABELS[row.role] || row.role,
      "Hak akses": JSON.stringify(JSON.parse(row.permissions || "[]")),
      Status: row.active ? "Aktif" : "Nonaktif",
    })));
    if (downloaded) toast.success("Excel daftar karyawan berhasil diunduh.");
    else toast("Belum ada data karyawan untuk diekspor.");
  };
  const toggle = (ids: number[], id: number) => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
  const beginEditing = (row: typeof rows[number]) => {
    setEditingEmployeeId(row.id);
    setDetailDraft({ name: row.name, email: row.email, phone: row.phone || "", role: row.role, avatarUrl: row.avatarUrl ?? null });
  };
  const submitEmployeeDetails = (event: FormEvent, employeeId: number) => {
    event.preventDefault();
    update.mutate({ id: employeeId, name: detailDraft.name, email: detailDraft.email, phone: detailDraft.phone || null, role: detailDraft.role, avatarUrl: detailDraft.avatarUrl ?? null }, { onSuccess: () => setEditingEmployeeId(null) });
  };
  const confirmDelete = (employeeId: number, employeeName: string) => {
    const confirmed = window.confirm(`Hapus ${employeeName} dari daftar karyawan? Akun akan dinonaktifkan, sesi login dicabut, dan riwayat absensi/operasional tetap disimpan.`);
    if (confirmed) removeEmployee.mutate({ id: employeeId });
  };
  const submitOwnPassword = (event: FormEvent) => {
    event.preventDefault();
    if (ownNewPassword !== confirmOwnNewPassword) { toast.error("Konfirmasi kata sandi tidak sama."); return; }
    if (!ownPasswordStatus.data) return;
    if (ownPasswordStatus.data.hasLocalPassword) changeOwnPassword.mutate({ currentPassword: ownCurrentPassword, newPassword: ownNewPassword });
    else setOwnPassword.mutate({ newPassword: ownNewPassword });
  };
  const submitCreate = (event: FormEvent) => {
    event.preventDefault();
    if (initialPassword !== confirmInitialPassword) { toast.error("Konfirmasi kata sandi awal tidak sama."); return; }
    create.mutate({ name, email, password: initialPassword, phone: phone || null, branchIds: allBranches ? [] : selectedBranchIds, allBranches, role, permissions: permissions as never });
  };
  const submitReset = (employeeId: number) => {
    const password = resetPasswords[employeeId] || "";
    if (password !== (confirmResetPasswords[employeeId] || "")) { toast.error("Konfirmasi kata sandi karyawan tidak sama."); return; }
    update.mutate({ id: employeeId, newPassword: password });
  };

  return <>
    <Panel className="mb-5 p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-serif text-xl font-semibold">Kata sandi akun saya</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-[#6B7280]">
            {ownPasswordStatus.data?.hasLocalPassword
              ? "Akun email Anda sudah dapat digunakan untuk login lokal."
              : "Atur kata sandi lokal untuk akun owner lama di aplikasi saat ini sebelum memindahkan akun ke hosting mandiri."}
          </p>
        </div>
        <ShieldCheck size={19} className="text-[#6B7280]"/>
      </div>
      <form onSubmit={submitOwnPassword} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {ownPasswordStatus.data?.hasLocalPassword && <Field label="Kata sandi saat ini"><input type="password" className={inputClass} autoComplete="current-password" value={ownCurrentPassword} onChange={event => setOwnCurrentPassword(event.target.value)} required/></Field>}
        <Field label="Kata sandi baru (min. 8 karakter)"><input type="password" className={inputClass} autoComplete="new-password" minLength={8} maxLength={128} value={ownNewPassword} onChange={event => setOwnNewPassword(event.target.value)} required/></Field>
        <Field label="Ulangi kata sandi baru"><input type="password" className={inputClass} autoComplete="new-password" minLength={8} maxLength={128} value={confirmOwnNewPassword} onChange={event => setConfirmOwnNewPassword(event.target.value)} required/></Field>
        <div className="flex items-end"><PrimaryButton type="submit" disabled={setOwnPassword.isPending || changeOwnPassword.isPending || !ownPasswordStatus.data}><ShieldCheck size={15}/>{setOwnPassword.isPending || changeOwnPassword.isPending ? "Menyimpan…" : "Simpan kata sandi saya"}</PrimaryButton></div>
      </form>
    </Panel>

    <SectionTitle eyebrow="Pengelolaan tim" title="Karyawan & hak akses" detail="Buat akun email/kata sandi untuk karyawan, tentukan cabang, lalu atur fitur yang boleh digunakan." action={<ExportButton onClick={() => void exportEmployees()} disabled={query.isLoading || query.isError || !rows.length}/>}/>
    <div className="grid gap-5 xl:grid-cols-[.92fr_1.08fr]">
      <Panel className="p-5 sm:p-6">
        <h2 className="font-serif text-xl font-semibold">Tambah akun karyawan</h2>
        <p className="mb-5 mt-1 text-xs leading-5 text-[#6B7280]">Buat email login dan kata sandi awal. Sampaikan kata sandi kepada karyawan secara aman.</p>
        <form onSubmit={submitCreate} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nama lengkap"><input className={inputClass} value={name} onChange={event => setName(event.target.value)} placeholder="Nama karyawan" required/></Field>
            <Field label="Email login"><input type="email" className={inputClass} value={email} onChange={event => setEmail(event.target.value)} placeholder="staff@example.invalid" autoComplete="off" required/></Field>
            <Field label="Kata sandi awal (min. 8 karakter)"><input type="password" className={inputClass} value={initialPassword} onChange={event => setInitialPassword(event.target.value)} minLength={8} maxLength={128} autoComplete="new-password" required/></Field>
            <Field label="Ulangi kata sandi awal"><input type="password" className={inputClass} value={confirmInitialPassword} onChange={event => setConfirmInitialPassword(event.target.value)} minLength={8} maxLength={128} autoComplete="new-password" required/></Field>
          </div>
          <Field label="Nomor telepon"><input className={inputClass} value={phone} onChange={event => setPhone(event.target.value)} placeholder="08…"/></Field>
          <div className="rounded-2xl border border-[#EAECEF] bg-[#FFFFFF] p-3">
            <div className="mb-2 text-xs font-semibold text-[#6B7280]">Akses cabang</div>
            {allowAllBranches && <label className="mb-2 flex cursor-pointer items-center gap-2 rounded-full bg-[#F0FDF4] px-3 py-2 text-xs font-semibold text-[#374151]"><input type="checkbox" className="accent-[#1F7A4C]" checked={allBranches} onChange={event => setAllBranches(event.target.checked)}/> Beri akses ke semua cabang</label>}
            {allBranches ? <p className="text-[11px] leading-5 text-[#6B7280]">Karyawan ini dapat membuka data semua cabang yang ada maupun yang ditambahkan nanti.</p> : <div className="grid max-h-40 gap-2 overflow-y-auto sm:grid-cols-2">{branches.map(branch => <label key={branch.id} className="flex cursor-pointer items-center gap-2 rounded-full border border-[#EAECEF] bg-[#FFFFFF] px-3 py-2 text-xs text-[#374151]"><input type="checkbox" className="accent-[#1F7A4C]" checked={selectedBranchIds.includes(branch.id)} onChange={() => setSelectedBranchIds(value => toggle(value, branch.id))}/>{branch.name}</label>)}</div>}
            {!allBranches && !selectedBranchIds.length && <p className="mt-2 text-[11px] text-[#6B7280]">Pilih satu atau lebih cabang.</p>}
          </div>
          <Field label="Peran"><select className={inputClass} value={role} onChange={event => setRoleValue(event.target.value as typeof role)}><option value="barista">Barista</option><option value="shift_lead">Kepala shift</option><option value="manager">Manajer</option></select></Field>
          <div><div className="mb-2 text-xs font-semibold text-[#6B7280]">Hak akses modul</div><div className="grid gap-2 sm:grid-cols-2">{Object.entries(PERMISSION_LABELS).map(([key, label]) => <label key={key} className="flex cursor-pointer items-center gap-2 rounded-full border border-[#EAECEF] px-3 py-2 text-xs text-[#374151]"><input type="checkbox" className="accent-[#1F7A4C]" checked={permissions.includes(key)} onChange={event => setPermissions(value => event.target.checked ? [...value, key] : value.filter(item => item !== key))}/>{label}</label>)}</div></div>
          <PrimaryButton type="submit" disabled={create.isPending || (!allBranches && !selectedBranchIds.length)}><Plus size={15}/>{create.isPending ? "Membuat akun…" : "Tambah akun karyawan"}</PrimaryButton>
        </form>
      </Panel>
      <Panel className="p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between"><div><h2 className="font-serif text-xl font-semibold">Daftar karyawan</h2><p className="mt-1 text-xs text-[#6B7280]">{rows.length} akun terdaftar</p></div><Users size={19} className="text-[#6B7280]"/></div>
        {query.isLoading ? <PageLoading/> : rows.length ? <div className="space-y-3">{rows.map(row => {
          const accessList: string[] = (() => { try { return JSON.parse(row.permissions || "[]"); } catch { return []; } })();
          const rowBranchIds = branchSelections[row.id] ?? row.branchIds;
          const rowAllBranches = allBranchSelections[row.id] ?? row.allBranches;
          return <div key={row.id} className="rounded-2xl border border-[#EAECEF] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3"><AvatarBadge name={row.name} src={row.avatarUrl} className="h-10 w-10"/><div><div className="font-semibold text-[#111827]">{row.name}</div><div className="mt-0.5 text-xs text-[#6B7280]">{row.email} · {row.branchName || "Belum ditempatkan"}</div></div></div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="inline-flex items-center gap-1.5 rounded-full border border-[#EAECEF] bg-[#FFFFFF] px-2.5 py-2 text-[11px] font-semibold text-[#374151] hover:bg-[#F3F4F6]" onClick={() => editingEmployeeId === row.id ? setEditingEmployeeId(null) : beginEditing(row)}><Pencil size={13}/>{editingEmployeeId === row.id ? "Tutup edit" : "Ubah detail"}</button>
                <label className="flex items-center gap-2 text-xs text-[#4B5563]"><input type="checkbox" className="accent-[#1F7A4C]" checked={row.active} disabled={update.isPending} onChange={event => update.mutate({ id: row.id, active: event.target.checked })}/> Aktif</label>
                {canDeleteEmployees && <button type="button" className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-[#FFFFFF] px-2.5 py-2 text-[11px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50" disabled={removeEmployee.isPending} onClick={() => confirmDelete(row.id, row.name)}><Trash2 size={13}/>Hapus</button>}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2"><span className="rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[10px] font-bold text-[#6B7280]">{ROLE_LABELS[row.role] || row.role}</span>{accessList.map(item => <span key={item} className="rounded-full bg-[#F0FDF4] px-2 py-1 text-[9px] font-medium text-[#374151]">{PERMISSION_LABELS[item] || item}</span>)}</div>
            {editingEmployeeId === row.id && <form onSubmit={event => submitEmployeeDetails(event, row.id)} className="mt-4 space-y-3 rounded-2xl bg-[#FFFFFF] p-3">
              <div className="flex items-center gap-3">
                <AvatarBadge name={detailDraft.name || row.name} src={detailDraft.avatarUrl} className="h-14 w-14"/>
                <label className="cursor-pointer rounded-full border border-[#EAECEF] bg-[#FFFFFF] px-3 py-2 text-[11px] font-semibold text-[#374151] hover:bg-[#F3F4F6]">{detailDraft.avatarUrl ? "Ganti foto" : "Unggah foto"}<input type="file" accept="image/*" className="hidden" onChange={async event => { const file = event.target.files?.[0]; event.target.value = ""; if (!file) return; try { const dataUrl = await fileToAvatarDataUrl(file); setDetailDraft(value => ({ ...value, avatarUrl: dataUrl })); } catch (error) { toast.error(error instanceof Error ? error.message : "Foto gagal diproses"); } }}/></label>
                {detailDraft.avatarUrl && <button type="button" className="rounded-full px-3 py-2 text-[11px] font-semibold text-red-700 hover:bg-red-50" onClick={() => setDetailDraft(value => ({ ...value, avatarUrl: null }))}>Hapus foto</button>}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nama lengkap"><input className={inputClass} value={detailDraft.name} onChange={event => setDetailDraft(value => ({ ...value, name: event.target.value }))} required/></Field>
                <Field label="Email login"><input type="email" className={inputClass} value={detailDraft.email} onChange={event => setDetailDraft(value => ({ ...value, email: event.target.value }))} autoComplete="off" required/></Field>
                <Field label="Nomor telepon"><input className={inputClass} value={detailDraft.phone} onChange={event => setDetailDraft(value => ({ ...value, phone: event.target.value }))} placeholder="Opsional"/></Field>
                <Field label="Peran"><select className={inputClass} value={detailDraft.role} onChange={event => setDetailDraft(value => ({ ...value, role: event.target.value as typeof detailDraft.role }))}><option value="barista">Barista</option><option value="shift_lead">Kepala shift</option><option value="manager">Manajer</option></select></Field>
              </div>
              <div className="flex flex-wrap gap-2"><PrimaryButton type="submit" disabled={update.isPending}><Check size={14}/>{update.isPending ? "Menyimpan…" : "Simpan detail"}</PrimaryButton><button type="button" className="rounded-full px-3 py-2 text-xs font-semibold text-[#6B7280] hover:bg-[#FFFFFF]" onClick={() => setEditingEmployeeId(null)}>Batal</button></div>
            </form>}
            <details className="mt-3"><summary className="cursor-pointer text-[11px] font-semibold text-[#374151]">Atur akses cabang</summary><div className="mt-2 space-y-2">{allowAllBranches && <label className="flex cursor-pointer items-center gap-2 rounded-full bg-[#F0FDF4] px-3 py-2 text-xs font-semibold text-[#374151]"><input type="checkbox" className="accent-[#1F7A4C]" checked={rowAllBranches} onChange={event => setAllBranchSelections(value => ({ ...value, [row.id]: event.target.checked }))}/> Semua cabang</label>}{rowAllBranches ? <p className="text-[11px] leading-5 text-[#6B7280]">Akses berlaku untuk semua cabang.</p> : <div className="grid gap-2 sm:grid-cols-2">{branches.map(branch => <label key={branch.id} className="flex cursor-pointer items-center gap-2 rounded-full bg-[#F9FAFB] px-3 py-2 text-xs text-[#374151]"><input type="checkbox" className="accent-[#1F7A4C]" checked={rowBranchIds.includes(branch.id)} onChange={() => setBranchSelections(value => ({ ...value, [row.id]: toggle(rowBranchIds, branch.id) }))}/>{branch.name}</label>)}</div>}<PrimaryButton variant="light" disabled={update.isPending || (!rowAllBranches && !rowBranchIds.length)} onClick={() => update.mutate({ id: row.id, branchIds: rowAllBranches ? [] : rowBranchIds, allBranches: rowAllBranches })}>Simpan akses cabang</PrimaryButton></div></details>
            <details className="mt-2"><summary className="cursor-pointer text-[11px] font-semibold text-[#374151]">Atur hak akses fitur</summary><div className="mt-2 grid gap-2 sm:grid-cols-2">{Object.entries(PERMISSION_LABELS).map(([key, label]) => <label key={key} className="flex cursor-pointer items-center gap-2 rounded-full bg-[#F9FAFB] px-3 py-2 text-xs text-[#374151]"><input type="checkbox" className="accent-[#1F7A4C]" checked={accessList.includes(key)} onChange={event => update.mutate({ id: row.id, permissions: event.target.checked ? [...accessList, key] as never : accessList.filter(item => item !== key) as never })}/>{label}</label>)}</div></details>
            <details className="mt-2"><summary className="cursor-pointer text-[11px] font-semibold text-[#374151]">Atur/reset kata sandi login</summary><div className="mt-2 space-y-3 rounded-2xl bg-[#FFFFFF] p-3"><p className="text-[11px] leading-5 text-[#6B7280]">Gunakan minimal 8 karakter. Mengatur ulang kata sandi akan mengakhiri sesi lokal karyawan.</p><div className="grid gap-3 sm:grid-cols-2"><Field label="Kata sandi baru"><input type="password" className={inputClass} autoComplete="new-password" minLength={8} maxLength={128} value={resetPasswords[row.id] || ""} onChange={event => setResetPasswords(value => ({ ...value, [row.id]: event.target.value }))}/></Field><Field label="Ulangi kata sandi"><input type="password" className={inputClass} autoComplete="new-password" minLength={8} maxLength={128} value={confirmResetPasswords[row.id] || ""} onChange={event => setConfirmResetPasswords(value => ({ ...value, [row.id]: event.target.value }))}/></Field></div><PrimaryButton variant="light" disabled={update.isPending || (resetPasswords[row.id] || "").length < 8 || resetPasswords[row.id] !== confirmResetPasswords[row.id]} onClick={() => submitReset(row.id)}>Atur kata sandi</PrimaryButton></div></details>
          </div>;
        })}</div> : <Empty title="Belum ada karyawan" detail="Tambahkan akun karyawan agar mereka dapat login dengan email dan kata sandi."/>}
      </Panel>
    </div>
  </>;
}
