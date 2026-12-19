// js/data.js - Fetching products directly from Google Sheets CSV
const googleSheetCSVUrl = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQLpLF4cWZN61EezC989XnPbeBIKYx-2PrMiYQX_zBsDALEkcbhtsb0kaC7lIO_CFst8dvCJc_v4o3w/pub?output=csv";

const fallbackProducts = [
  {
    id: 1,
    category: "necklace",
    name: "Dragonfly Gold Necklace",
    nameAr: "سلسلة الفراشة الذهبية",
    price: 450,
    image: "./assets/products/1.webp",
    badge: "Featured",
    badgeAr: "مميز",
    material: "Stainless Steel Anti Rust",
    materialAr: "ستانلس ستيل مقاوم للصدأ",
    description: "Premium anti-rust stainless steel piece with a refined feminine finish.",
    descriptionAr: "قطعة فاخرة من الستانلس ستيل المقاوم للصدأ بلمسة أنثوية راقية.",
    alt: "سلسلة الفراشة الذهبية"
  }
];

let productsCache = [];
let _loadPromise = null;

const sortProducts = (items) => [...items].sort((a, b) => Number(b.id) - Number(a.id));
const notify = () => window.dispatchEvent(new CustomEvent("kawtharabdo-products-updated"));

// CSV parser that respects quoted fields, commas and line breaks inside
// quoted fields, and escaped double quotes ("").
const parseCSV = (csvText) => {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === "") {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && nextChar === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
};

// Numeric sheet IDs are kept as-is. Text IDs (e.g. "KWT-BL-015") are hashed
// into a stable number above the legacy IDs, so the same text ID always
// produces the same numeric ID on every load and new products sort first.
const stableProductId = (rawId, fallbackSeed, usedIds) => {
  const textId = String(rawId ?? "").trim();
  const numericId = Number(textId);

  if (textId && Number.isFinite(numericId) && numericId > 0) {
    let id = numericId;
    while (usedIds.has(id)) id++;
    usedIds.add(id);
    return id;
  }

  const seed = textId || String(fallbackSeed ?? "").trim() || "product";
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  let id = 9000000000000 + ((hash >>> 0) % 900000000000);
  while (usedIds.has(id)) id++;
  usedIds.add(id);
  return id;
};

// Normalize sheet categories so every product matches a filter pill.
const normalizeCategory = (value) => {
  const c = String(value || "").toLowerCase();
  if (c.includes("piercing") || c.includes("titanium") || c.includes("earring")) return "piercing";
  if (c.includes("set")) return "set";
  if (c.includes("bag")) return "handmade_bag";
  if (c.includes("necklace")) return "necklace";
  if (c.includes("bracelet")) return "bracelet";
  if (c.includes("anklet")) return "anklet";
  if (c.includes("ring")) return "ring";
  return c.trim().replace(/\s+/g, "_") || "necklace";
};

// Material/badge come from the sheet; translate the known Arabic values.
const translateMaterial = (value, category) => {
  const m = String(value || "").trim();
  if (m.includes("تيتانيوم")) return "Implant-Grade Titanium";
  if (String(category || "").toLowerCase().includes("bag")) return "Handmade";
  if (m.includes("ستانلس")) return "Stainless Steel Anti Rust";
  if (/[A-Za-z]/.test(m)) return m;
  if (String(category || "").toLowerCase().includes("bag")) return "Handmade";
  return m || "Stainless Steel Anti Rust";
};

const translateBadge = (value) => {
  const b = String(value || "").trim();
  if (b.includes("وصل حديث")) return "New Arrival";
  if (b.includes("الأكثر مبيع") || b.includes("الاكثر مبيع")) return "Best Seller";
  if (b.includes("مميز")) return "Featured";
  return b || "Featured";
};

// The sheet image for the titanium product wrongly repeats the cherry-set
// image while its slug points at assets/products/100.webp (verified nose-
// piercing photo). Use that image until the sheet itself is corrected.
const fixProductImage = (name, image, slug) => {
  if (String(slug || "").includes("assets/products/100.webp")) return "./assets/products/100.webp";
  if (String(name || "").toLowerCase().includes("titanium")) return "./assets/products/100.webp";
  return image;
};

const fetchProductsFromSheet = async () => {
    try {
        const response = await fetch(googleSheetCSVUrl);
        if (!response.ok) throw new Error("Failed to fetch CSV");

        const csvText = await response.text();
        const rows = parseCSV(csvText);
        const parsedProducts = [];
        const usedIds = new Set();

        // تخطي صف العناوين الأول
        for (let i = 1; i < rows.length; i++) {
            const cleanRow = rows[i].map(cell => String(cell ?? "").trim());

            // تخطي الصفوف الفاضية والمنتجات من غير اسم أو بسعر غير صالح
            if (cleanRow.every(cell => !cell)) continue;
            if (cleanRow.length < 10) continue;

            const nameAr = cleanRow[1];
            const name = cleanRow[2];
            const price = Number(String(cleanRow[4]).replace(/,/g, ""));

            if (!nameAr && !name) continue;
            if (!Number.isFinite(price) || price <= 0) continue;

            parsedProducts.push({
                id: stableProductId(cleanRow[0], `${nameAr}|${name}|${cleanRow[10] || ""}`, usedIds),
                nameAr,
                name,
                category: normalizeCategory(cleanRow[3]),
                price,
                badgeAr: cleanRow[5],
                badge: translateBadge(cleanRow[5]),
                descriptionAr: cleanRow[6],
                description: cleanRow[7],
                materialAr: cleanRow[8],
material: translateMaterial(cleanRow[8], cleanRow[3]),
image: fixProductImage(name, cleanRow[9], cleanRow[10]),
                slug: cleanRow[10] || "",
                alt: nameAr || name
            });
        }

        if (parsedProducts.length > 0) {
            productsCache = sortProducts(parsedProducts);
            notify();
            return productsCache;
        }

    } catch (error) {
        console.error("KAWTHAR: Fetching from Google Sheets failed. Using fallback.", error);
    }

    productsCache = [...fallbackProducts];
    notify();
    return productsCache;
};

const _loadProducts = async () => {
    productsCache = [...fallbackProducts];
    await fetchProductsFromSheet();
};

_loadPromise = _loadProducts();

export const waitForProducts = () => _loadPromise;
export const getProducts = () => productsCache.length ? productsCache : [...fallbackProducts];

export const saveProductToDB = async () => console.warn("Saving directly is disabled when using Google Sheets.");
export const removeProductFromDB = async () => console.warn("Removing directly is disabled when using Google Sheets.");
export const saveProducts = async () => console.warn("Bulk save is disabled.");
export const resetProducts = async () => console.warn("Reset is disabled.");
export const saveOrderToDB = async () => { console.warn("Order saving requires a backend."); return null; };
export const getOrdersFromDB = async () => { return []; };
