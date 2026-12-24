import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Moon, PanelLeftClose, PanelLeftOpen, ShieldCheck, Sun, UserRound } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useTheme } from "@/contexts/ThemeContext";
import { fileToAvatarDataUrl } from "@/lib/avatar";

const ROLE_LABELS: Record<string, string> = { admin: "Pemilik", manager: "Manajer", shift_lead: "Kepala shift", barista: "Barista" };
const inputClass = "w-full rounded-xl border border-[#e5e2da] bg-[#fffefa] px-3.5 py-2.5 text-sm text-[#1D4F51] outline-none transition focus:border-[#5C8385] focus:ring-2 focus:ring-[#a7b09f]/20";

type SettingsAccess = { name: string; email: string; role: string; branchIds: number[] | null; avatarUrl?: string | null };
type BranchOption = { id: number; name: string };
type Props = {
  access: SettingsAccess;
  branches: BranchOption[];
  defaultBranch: string;
  onDefaultBranchChange: (value: string) => void;
  sidebarCollapsed: boolean;
  onSidebarCollapsedChange: (value: boolean) => void;
};

function Card({ children, title, detail }: { children: ReactNode; title: string; detail: string }) {
  return <section className="min-w-0 rounded-2xl border border-[#e9e3d8] bg-white p-5 shadow-[0_8px_26px_rgba(35,48,38,0.035)] sm:p-6"><div className="mb-5"><h2 className="font-serif text-lg font-semibold text-[#1D4F51]">{title}</h2><p className="mt-1 text-xs leading-5 text-[#858b81]">{detail}</p></div>{children}</section>;
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="mb-1.5 block text-xs font-semibold text-[#566F70]">{label}</span>{children}</label>;
}
function SaveButton({ children, disabled = false, type = "submit" }: { children: ReactNode; disabled?: boolean; type?: "button" | "submit" }) {
  return <button type={type} disabled={disabled} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#246E71] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1D5B5E] disabled:cursor-not-allowed disabled:opacity-50">{children}</button>;
}

export default function SettingsPage({ access, branches, defaultBranch, onDefaultBranchChange, sidebarCollapsed, onSidebarCollapsedChange }: Props) {
  const { theme, toggleTheme } = useTheme();
  const utils = trpc.useUtils();
  const passwordStatus = trpc.auth.localPasswordStatus.useQuery();
  const [name, setName] = useState(access.name);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const hasLocalPassword = passwordStatus.data?.hasLocalPassword ?? false;
  const passwordPending = passwordStatus.isLoading || passwordStatus.isError;

  useEffect(() => setName(access.name), [access.name]);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const updateAvatar = trpc.ops.account.updateOwnAvatar.useMutation({
    onSuccess: async () => {
      toast.success("Foto profil diperbarui.");
      await Promise.all([utils.ops.access.invalidate(), utils.auth.me.invalidate()]);
    },
    onError: error => toast.error(error.message),
  });
  const onPickAvatar = async (file: File | undefined) => {
    if (!file) return;
    setAvatarBusy(true);
    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      await updateAvatar.mutateAsync({ avatarUrl: dataUrl });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Foto gagal diproses");
    } finally {
      setAvatarBusy(false);
    }
  };
  const updateName = trpc.ops.account.updateOwnName.useMutation({
    onSuccess: async () => {
      toast.success("Nama akun berhasil diperbarui.");
      await Promise.all([utils.ops.access.invalidate(), utils.auth.me.invalidate()]);
    },
    onError: error => toast.error(error.message),
  });
  const resetPasswordFields = () => { setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); void passwordStatus.refetch(); };
  const setInitialPassword = trpc.auth.setOwnLocalPassword.useMutation({
    onSuccess: () => { toast.success("Kata sandi lokal berhasil diaktifkan."); resetPasswordFields(); },
    onError: error => toast.error(error.message),
  });
  const changePassword = trpc.auth.changeOwnLocalPassword.useMutation({
    onSuccess: () => { toast.success("Kata sandi berhasil diperbarui; sesi lokal lain telah dikeluarkan."); resetPasswordFields(); },
    onError: error => toast.error(error.message),
  });

  const submitName = (event: FormEvent) => {
    event.preventDefault();
    const nextName = name.trim();
    if (nextName.length < 2) { toast.error("Nama minimal 2 karakter."); return; }
    if (nextName === access.name) { toast("Nama belum berubah."); return; }
    updateName.mutate({ name: nextName });
  };
  const submitPassword = (event: FormEvent) => {
    event.preventDefault();
    if (newPassword.length < 8) { toast.error("Gunakan minimal 8 karakter."); return; }
    if (newPassword !== confirmPassword) { toast.error("Konfirmasi kata sandi tidak sama."); return; }
    if (hasLocalPassword) {
      if (!currentPassword) { toast.error("Masukkan kata sandi saat ini."); return; }
      changePassword.mutate({ currentPassword, newPassword });
    } else {
      setInitialPassword.mutate({ newPassword });
    }
  };
  const allBranchesAllowed = access.branchIds === null || access.branchIds.length > 1;
  const selectedBranchIsValid = defaultBranch === "all"
    ? allBranchesAllowed
    : branches.some(branch => String(branch.id) === defaultBranch);
  const branchValue = selectedBranchIsValid ? defaultBranch : allBranchesAllowed ? "all" : String(branches[0]?.id ?? "");

  return <div className="space-y-5">
    <div className="mb-5"><div className="mb-1 text-[11px] font-bold uppercase tracking-[.16em] text-[#9b7854]">Preferensi pribadi</div><h1 className="font-serif text-2xl font-semibold tracking-[-.03em] text-[#1D4F51] sm:text-3xl">Pengaturan</h1><p className="mt-1 text-xs text-[#81877f] sm:text-sm">Kelola akun dan tampilan Secerca Ops Anda.</p></div>

    <Card title="Akun" detail="Nama ini digunakan di identitas aplikasi dan daftar tim. Email serta peran dikelola oleh pemilik/manajer.">
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-[#f4f2eb] p-3">{access.avatarUrl ? <img src={access.avatarUrl} alt={access.name} className="h-12 w-12 shrink-0 rounded-full object-cover"/> : <div className="grid h-12 w-12 place-items-center rounded-full bg-[#D4E6E4] text-[#366164]"><UserRound size={20}/></div>}<div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-[#3A6264]">{access.email || "Email tidak tersedia"}</div><div className="text-xs text-[#858b81]">{ROLE_LABELS[access.role] || access.role}</div></div><label className="cursor-pointer rounded-full border border-[#d9d3c7] bg-white px-3 py-2 text-xs font-semibold text-[#3A6264] hover:bg-[#f6f4ee]">{avatarBusy ? "Memproses…" : access.avatarUrl ? "Ganti foto" : "Unggah foto"}<input type="file" accept="image/*" className="hidden" disabled={avatarBusy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void onPickAvatar(file); }}/></label>{access.avatarUrl && <button type="button" disabled={avatarBusy} onClick={() => updateAvatar.mutate({ avatarUrl: null })} className="rounded-full px-3 py-2 text-xs font-semibold text-[#9d5c50] hover:bg-white disabled:opacity-50">Hapus</button>}</div>
      <form onSubmit={submitName} className="flex flex-col gap-3 sm:flex-row sm:items-end"><Field label="Nama tampilan"><input className={inputClass} value={name} onChange={event => setName(event.target.value)} minLength={2} maxLength={160} autoComplete="name" required/></Field><SaveButton disabled={updateName.isPending || name.trim() === access.name}>{updateName.isPending ? "Menyimpan…" : "Simpan nama"}</SaveButton></form>
    </Card>

    <Card title="Keamanan akun" detail={hasLocalPassword ? "Ganti kata sandi login lokal. Kata sandi saat ini wajib diverifikasi." : "Akun ini belum memiliki kata sandi lokal. Aktifkan login email dan kata sandi untuk akun Anda."}>
      <div className="mb-4 flex items-center gap-2 text-xs font-semibold text-[#4C7D7F]"><ShieldCheck size={16}/>{passwordStatus.isLoading ? "Memeriksa status kata sandi…" : hasLocalPassword ? "Kata sandi lokal aktif" : "Kata sandi lokal belum diaktifkan"}</div>
      {passwordStatus.isError ? <p className="text-sm text-[#9d5c50]">Status keamanan tidak dapat dimuat. Muat ulang halaman sebelum mengubah kata sandi.</p> : <form onSubmit={submitPassword} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {hasLocalPassword && <Field label="Kata sandi saat ini"><input type="password" className={inputClass} autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} minLength={1} maxLength={128} required/></Field>}
        <Field label="Kata sandi baru (min. 8 karakter)"><input type="password" className={inputClass} autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} minLength={8} maxLength={128} required/></Field>
        <Field label="Ulangi kata sandi baru"><input type="password" className={inputClass} autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} minLength={8} maxLength={128} required/></Field>
        <div className="flex items-end"><SaveButton disabled={passwordPending || setInitialPassword.isPending || changePassword.isPending || newPassword.length < 8 || newPassword !== confirmPassword}>{setInitialPassword.isPending || changePassword.isPending ? "Menyimpan…" : hasLocalPassword ? "Ganti kata sandi" : "Aktifkan kata sandi"}</SaveButton></div>
      </form>}
      {hasLocalPassword && <p className="mt-3 text-[11px] leading-5 text-[#858b81]">Mengganti kata sandi akan mengeluarkan sesi lokal lain pada perangkat berbeda; sesi ini tetap aktif.</p>}
    </Card>

    <Card title="Tampilan" detail="Preferensi ini diterapkan pada browser/perangkat yang sedang digunakan.">
      <div className="grid gap-5 md:grid-cols-2">
        <div><div className="mb-2 text-xs font-semibold text-[#566F70]">Tema aplikasi</div><div className="flex gap-2"><button type="button" aria-pressed={theme === "light"} onClick={() => theme !== "light" && toggleTheme?.()} className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${theme === "light" ? "border-[#246E71] bg-[#E4F0EF] text-[#246E71]" : "border-[#e8e3d8] bg-white text-[#3A6264] hover:bg-[#f6f4ee]"}`}><Sun size={16}/> Terang</button><button type="button" aria-pressed={theme === "dark"} onClick={() => theme !== "dark" && toggleTheme?.()} className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${theme === "dark" ? "border-[#246E71] bg-[#E4F0EF] text-[#246E71]" : "border-[#e8e3d8] bg-white text-[#3A6264] hover:bg-[#f6f4ee]"}`}><Moon size={16}/> Gelap</button></div></div>
        <div><div className="mb-2 text-xs font-semibold text-[#566F70]">Menu navigasi kiri</div><div className="flex gap-2"><button type="button" aria-pressed={!sidebarCollapsed} onClick={() => onSidebarCollapsedChange(false)} className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${!sidebarCollapsed ? "border-[#246E71] bg-[#E4F0EF] text-[#246E71]" : "border-[#e8e3d8] bg-white text-[#3A6264] hover:bg-[#f6f4ee]"}`}><PanelLeftOpen size={16}/> Lebar</button><button type="button" aria-pressed={sidebarCollapsed} onClick={() => onSidebarCollapsedChange(true)} className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${sidebarCollapsed ? "border-[#246E71] bg-[#E4F0EF] text-[#246E71]" : "border-[#e8e3d8] bg-white text-[#3A6264] hover:bg-[#f6f4ee]"}`}><PanelLeftClose size={16}/> Ringkas</button></div><p className="mt-2 text-[11px] leading-5 text-[#858b81]">Mode ringkas menampilkan ikon navigasi saja; tombol menu di header dapat mengganti mode kapan saja.</p></div>
      </div>
    </Card>

    <Card title="Preferensi cabang" detail="Cabang awal diterapkan saat membuka aplikasi kembali. Pilihan ini disimpan di browser/perangkat ini.">
      <Field label="Cabang awal"><select className={inputClass} value={branchValue} onChange={event => onDefaultBranchChange(event.target.value)} disabled={!branches.length || (branches.length === 1 && !allBranchesAllowed)}>{allBranchesAllowed && <option value="all">Semua cabang yang dapat diakses</option>}{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field>
      {!branches.length && <p className="mt-2 text-xs text-[#9d5c50]">Belum ada cabang yang dapat dipilih.</p>}
    </Card>
  </div>;
}
