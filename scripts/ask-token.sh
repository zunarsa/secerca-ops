#!/usr/bin/env bash
# Minta token Cloudflare lewat dialog, validasi ke API, simpan hanya kalau sah.
set -u
OUT="$HOME/.cloudflare-token"
TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

validate() {
  # $1 = token; returns 0 if Cloudflare says active
  local tok="$1"
  local body code
  body=$(curl -s -m 25 -w '\n%{http_code}' \
      -H "Authorization: Bearer $tok" \
      "https://api.cloudflare.com/client/v4/user/tokens/verify" 2>/dev/null)
  code=$(printf '%s' "$body" | tail -n1)
  if [ "$code" = "200" ] && printf '%s' "$body" | grep -q '"status":"active"'; then
    return 0
  fi
  return 1
}

for attempt in 1 2 3; do
  zenity --password \
    --title="Cloudflare API Token (percobaan $attempt dari 3)" \
    --text="Tempel token 'secerca-ops-domain' (40 karakter, huruf+angka).
Jangan pakai spasi. Klik OK untuk memeriksa." \
    > "$TMP" 2>/dev/null
  rc=$?
  [ $rc -ne 0 ] && { zenity --error --text="Dibatalkan." 2>/dev/null; exit 1; }

  TOK=$(tr -d '[:space:]' < "$TMP")
  LEN=${#TOK}

  if [ "$LEN" -lt 30 ]; then
    zenity --error --text="Yang masuk hanya $LEN karakter, itu bukan token.
Token Cloudflare panjangnya 40 karakter. Coba lagi." 2>/dev/null
    continue
  fi

  if ! validate "$TOK"; then
    zenity --error --text="Token ditolak Cloudflare (tidak aktif atau salah salin).
Pastikan menyalin seluruh nilainya, tanpa spasi di awal/akhir.
Kalau token sudah ditutup, buat token baru." 2>/dev/null
    continue
  fi

  printf '%s' "$TOK" > "$OUT"
  chmod 600 "$OUT"
  zenity --info --title="Berhasil" \
    --text="Token tersimpan dan sudah diverifikasi Cloudflare.
Anda boleh menutup dialog ini." 2>/dev/null
  echo "SAVED_OK len=$LEN"
  exit 0
done

zenity --error --text="Tiga percobaan gagal. Beri tahu saya, nanti kita ulang." 2>/dev/null
echo "FAILED"
exit 1
