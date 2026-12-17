/** Penamaan berkas nota otomatis berdasarkan template yang bisa dikonfigurasi. */

export const DEFAULT_RECEIPT_NAME_TEMPLATE = "{date}_{branch}_{category}_{amount}_{seq}";
export const MAX_RECEIPT_NAME_LENGTH = 200;

export type ReceiptNameTokens = {
  date: string;
  branchName?: string | null;
  category?: string | null;
  description?: string | null;
  amount?: number | null;
  userEmail?: string | null;
  sequence?: number;
  mimeType?: string | null;
};

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** Huruf kecil, tanpa aksen, pemisah tunggal "-". */
export function slugify(value: string | null | undefined, maxLength = 40): string {
  const base = String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base.slice(0, maxLength).replace(/-+$/g, "") || "-";
}

/** Ubah nama berkas buatan pengguna menjadi komponen yang aman dipakai di template. */
export function stripExtension(fileName: string | null | undefined): string {
  const name = String(fileName ?? "").trim();
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export function extensionFor(mimeType: string | null | undefined, fallbackName?: string | null): string {
  const byMime = EXTENSIONS[String(mimeType ?? "")];
  if (byMime) return byMime;
  const fromName = String(fallbackName ?? "").split(".").pop()?.toLowerCase() ?? "";
  return /^[a-z0-9]{2,5}$/.test(fromName) ? fromName : "bin";
}

function pad(value: number, width: number): string {
  return String(value).replace(/[^0-9]/g, "").padStart(width, "0");
}

/** Token yang didukung, semuanya opsional kecuali {date}. */
export function buildTokens(tokens: ReceiptNameTokens): Record<string, string> {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(tokens.date) ? tokens.date : new Date().toISOString().slice(0, 10);
  const [year, month, day] = date.split("-");
  const seq = Number.isFinite(tokens.sequence) && (tokens.sequence as number) > 0 ? Math.floor(tokens.sequence as number) : 1;
  const amount = Number.isFinite(tokens.amount) && (tokens.amount as number) > 0 ? Math.round(tokens.amount as number) : 0;
  return {
    date,
    tanggal: date,
    date8: `${year}${month}${day}`,
    tanggal8: `${year}${month}${day}`,
    tahun: year,
    bulan: month,
    hari: day,
    branch: slugify(tokens.branchName || "umum", 30),
    cabang: slugify(tokens.branchName || "umum", 30),
    category: slugify(tokens.category || "lainnya", 24),
    kategori: slugify(tokens.category || "lainnya", 24),
    description: slugify(tokens.description || "nota", 40),
    keterangan: slugify(tokens.description || "nota", 40),
    amount: String(amount),
    nominal: String(amount),
    user: slugify(String(tokens.userEmail || "sistem").split("@")[0], 20),
    pengguna: slugify(String(tokens.userEmail || "sistem").split("@")[0], 20),
    seq: pad(seq, 3),
    urut: pad(seq, 3),
    ext: extensionFor(tokens.mimeType),
  };
}

/**
 * Terapkan template. Placeholder yang tidak dikenal dibuang supaya nama berkas
 * tidak pernah berisi kurung kurawal sisa.
 */
export function renderReceiptName(template: string | null | undefined, tokens: ReceiptNameTokens, fallbackName?: string | null): string {
  const source = (template ?? "").trim() || DEFAULT_RECEIPT_NAME_TEMPLATE;
  const map = buildTokens(tokens);
  const rendered = source
    .replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) => map[key.toLowerCase()] ?? "")
    .replace(/[{}]+/g, "")
    .replace(/[\\/\u0000-\u001f\u007f:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, MAX_RECEIPT_NAME_LENGTH)
    .replace(/[-._]+$/g, "");

  const name = rendered || `nota-${map.date8}-${map.seq}`;
  // Tambahkan ekstensi hanya bila template belum menyertakannya.
  const ext = map.ext;
  return name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`;
}

/** Nama cadangan bila nama asli pengguna perlu disimpan sebagai keterangan. */
export function describeOriginalName(fileName: string | null | undefined): string {
  return stripExtension(fileName).replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().slice(0, 120);
}
