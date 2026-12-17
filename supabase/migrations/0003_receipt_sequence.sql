-- Penomoran nota per tanggal + cabang. branchId 0 = pengeluaran umum tanpa cabang,
-- jadi kolom ini sengaja tanpa foreign key.
CREATE TABLE IF NOT EXISTS "receipt_sequence" (
	"expenseDate" varchar(10) NOT NULL,
	"branchId" integer NOT NULL,
	"lastSeq" integer DEFAULT 0 NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipt_sequence_expenseDate_branchId_pk" PRIMARY KEY("expenseDate","branchId")
);
