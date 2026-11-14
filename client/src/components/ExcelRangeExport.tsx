import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";

type ExcelRangeExportProps = {
  defaultDate: string;
  disabled?: boolean;
  onExport: (startDate: string, endDate: string) => Promise<void>;
};

export function ExcelRangeExport({ defaultDate, disabled = false, onExport }: ExcelRangeExportProps) {
  const [startDate, setStartDate] = useState(defaultDate);
  const [endDate, setEndDate] = useState(defaultDate);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const exportRange = async () => {
    if (!startDate || !endDate) {
      setError("Pilih tanggal awal dan tanggal akhir.");
      return;
    }
    if (startDate > endDate) {
      setError("Tanggal awal tidak boleh setelah tanggal akhir.");
      return;
    }
    setError("");
    setPending(true);
    try {
      await onExport(startDate, endDate);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Ekspor Excel gagal. Coba lagi.");
    } finally {
      setPending(false);
    }
  };

  const inputClass = "w-[138px] rounded-lg border border-[#e5e2da] bg-[#fffefa] px-2.5 py-2 text-xs text-[#1D4F51] outline-none focus:border-[#5C8385] focus:ring-2 focus:ring-[#a7b09f]/20";
  const buttonClass = "inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="flex max-w-full flex-wrap items-end gap-2 rounded-xl border border-[#e9e3d8] bg-white p-2">
      <label className="block">
        <span className="mb-1 block text-[10px] font-semibold text-[#566F70]">Tanggal awal</span>
        <input type="date" className={inputClass} value={startDate} max={endDate || undefined} disabled={disabled || pending} onChange={event => { setStartDate(event.target.value); setError(""); }}/>
      </label>
      <label className="block">
        <span className="mb-1 block text-[10px] font-semibold text-[#566F70]">Tanggal akhir</span>
        <input type="date" className={inputClass} value={endDate} min={startDate || undefined} disabled={disabled || pending} onChange={event => { setEndDate(event.target.value); setError(""); }}/>
      </label>
      <button type="button" aria-label="Ekspor Excel sesuai rentang tanggal" onClick={() => void exportRange()} disabled={disabled || pending} className={`${buttonClass} border-[#246E71] bg-[#246E71] text-white hover:bg-[#1D5D60]`}>
        <FileSpreadsheet size={15}/>{pending ? "Menyiapkan Excel…" : "Ekspor Excel"}
      </button>
      {error && <p role="alert" className="w-full text-xs font-medium text-red-700">{error}</p>}
    </div>
  );
}
