export const STOCK_OPNAME_PDF_ITEM_ORDER = [
  "Kopi Beans Blend",
  "UHT Ultra Milk",
  "Frisian Flag UHT",
  "Milk Life UHT",
  "Milk Life Fresh Milk",
  "DIamond UHT",
  "Diamond Fresh Milk",
  "Ellenka Krimer ND08",
  "Gula Aren HTI",
  "Dairy Champ",
  "Delifru Sirup Caramel",
  "Delifru Sirup Hazelnut",
  "Delifru Sirup Rum/Raisin",
  "Delifru Sirup Vanilla",
  "Delifru Sirup Butterscoth",
  "Delifru Sirup Tiramisu",
  "Delifru Peach",
  "Delifru Saus Strawberry",
  "Delifru Saus Caramel",
  "Arnav Dark Chocolate",
  "Arnav Red Velvet",
  "Arnav Matcha",
  "Marie Regal",
  "Double Fresh Orange",
  "Verlin Thai Tea",
  "Galon Cleo Besar",
  "Cleo hijau",
  "Butter Croissants",
  "Plain au Chocolate",
  "Cookies",
  "Donat",
  "Toast",
  "Goldenfill",
  "Waffle",
  "Cup Plastik 12oz Logo",
  "Cup Plastik PET",
  "Cup Plastik PET Logo",
  "Cup Kertas",
  "Cup Sealer",
  "Sedotan",
  "Paper Bag Secerca",
  "Tumblr",
  "Plastik 1 Cup",
  "Plastik 2 Cup",
  "Plastik Besar",
  "Tissue",
  "Trashbag",
] as const;

function wholeNumber(value: string | number | null | undefined): number {
  const parsed = typeof value === "number" ? value : value == null || value.trim() === "" ? 0 : Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

export function calculateStockOut(
  openingStock: string | number | null | undefined,
  stockIn: string | number | null | undefined,
  endingStock: string | number | null | undefined,
): number {
  return wholeNumber(openingStock) + wholeNumber(stockIn) - wholeNumber(endingStock);
}

function normalizedName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("id-ID");
}

const orderByName = new Map<string, number>(
  STOCK_OPNAME_PDF_ITEM_ORDER.map((name, index) => [normalizedName(name), index]),
);
const butterscotchIndex = orderByName.get(normalizedName("Delifru Sirup Butterscoth"));
if (butterscotchIndex !== undefined) orderByName.set(normalizedName("Delifru Sirup Butterscotch"), butterscotchIndex);

export function sortStockOpnameItems<T>(items: readonly T[], getName: (item: T) => string): T[] {
  return [...items].sort((left, right) => {
    const leftName = getName(left);
    const rightName = getName(right);
    const leftOrder = orderByName.get(normalizedName(leftName));
    const rightOrder = orderByName.get(normalizedName(rightName));
    if (leftOrder !== undefined && rightOrder !== undefined) return leftOrder - rightOrder || leftName.localeCompare(rightName, "id");
    if (leftOrder !== undefined) return -1;
    if (rightOrder !== undefined) return 1;
    return leftName.localeCompare(rightName, "id", { sensitivity: "base" });
  });
}
