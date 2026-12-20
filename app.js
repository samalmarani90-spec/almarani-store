const config = window.APP_CONFIG || {};
const money = new Intl.NumberFormat("ar-SA", { maximumFractionDigits: 0 });
const byId = (id) => document.getElementById(id);
const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const safeStorage = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) { console.error(`Unable to save ${key}`, error); } }
};

let supabase = null;
let products = [];
let branches = [];
let brands = [];
let settings = {};
let cart = safeStorage.get("almarani-cart", []);
let favorites = safeStorage.get("almarani-favorites", []);
let selectedBranch = localStorage.getItem("almarani-branch") || "";
let selectedCategory = "all";
let favoriteOnly = false;
let editingId = null;
let adminSection = "products";
let toastTimer;

function showToast(message, isError = false) {
  const toast = byId("toast");
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 3200);
}

function formatPrice(value) {
  return `${money.format(Number(value) || 0)} ر.س`;
}

function getImageUrl(publicId, options = {}) {
  if (!publicId || !config.cloudinaryCloudName) return "";
  const transforms = {
    f: options.f || "auto",
    q: options.q || "auto",
    w: options.w || 800
  };
  const transform = `f_${transforms.f},q_${transforms.q},w_${transforms.w}`;
  const safeId = String(publicId).split("/").map(encodeURIComponent).join("/");
  return `https://res.cloudinary.com/${encodeURIComponent(config.cloudinaryCloudName)}/image/upload/${transform}/${safeId}`;
}

async function uploadImage(file) {
  if (!config.cloudinaryCloudName || !config.cloudinaryUploadPreset) {
    throw new Error("أضف إعدادات Cloudinary قبل رفع الصور.");
  }
  const body = new FormData();
  body.append("file", file);
  body.append("upload_preset", config.cloudinaryUploadPreset);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudinaryCloudName)}/image/upload`, { method: "POST", body });
  const result = await response.json();
  if (!response.ok || !result.public_id) throw new Error(result.error?.message || "تعذر رفع الصورة إلى Cloudinary.");
  return result.public_id;
}

window.getImageUrl = getImageUrl;
window.uploadImage = uploadImage;

async function fetchFallback() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch("./data.json", { signal: controller.signal, cache: "no-store" });
    if (!response.ok) throw new Error(`تعذر تحميل بيانات المتجر (${response.status}).`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function loadStoreData() {
  const status = byId("dataStatus");
  if (supabase) {
    try {
      const [productResult, branchResult, brandResult, settingsResult] = await Promise.all([
        supabase.from("products").select("*").eq("is_active", true).order("created_at", { ascending: false }),
        supabase.from("branches").select("*").eq("is_active", true).order("name"),
        supabase.from("brands").select("*").order("name_ar"),
        supabase.from("settings").select("*").limit(1).maybeSingle()
      ]);
      const error = productResult.error || branchResult.error || brandResult.error || settingsResult.error;
      if (error) throw error;
      products = productResult.data || [];
      branches = branchResult.data || [];
      brands = brandResult.data || [];
      settings = settingsResult.data || {};
      if (!branches.length || !brands.length) {
        const fallback = await fetchFallback();
        if (!branches.length) branches = fallback.branches || [];
        if (!brands.length) brands = fallback.brands || [];
      }
      if (!Object.keys(settings).length) {
        const fallback = await fetchFallback();
        settings = fallback.settings || {};
      }
      status.textContent = "";
      return;
    } catch (error) {
      console.error("Supabase data could not be loaded; using data.json fallback.", error);
      status.textContent = "تعذر الاتصال بقاعدة البيانات؛ يتم عرض بيانات تجريبية محفوظة.";
    }
  } else {
    status.textContent ||= "وضع المعاينة: أضف بيانات Supabase للاتصال بقاعدة البيانات.";
  }
  try {
    const fallback = await fetchFallback();
    products = fallback.products || [];
    branches = fallback.branches || [];
    brands = fallback.brands || [];
    settings = fallback.settings || {};
  } catch (error) {
    console.error("Could not load data.json fallback.", error);
    status.textContent = "تعذر تحميل بيانات المتجر. تحقق من اتصالك ثم أعد المحاولة.";
    products = [];
    branches = [];
    brands = [];
    settings = {};
  }
}

function renderBranches() {
  const select = byId("branchSelect");
  const previous = selectedBranch;
  select.replaceChildren();
  branches.filter((branch) => branch.is_active !== false).forEach((branch) => {
    const option = document.createElement("option");
    option.value = branch.id;
    option.textContent = branch.name;
    select.append(option);
  });
  if (!branches.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "لا توجد فروع";
    select.append(option);
  }
  selectedBranch = branches.some((branch) => branch.id === previous && branch.is_active !== false)
    ? previous
    : branches.find((branch) => branch.is_active !== false)?.id || "";
  select.value = selectedBranch;
  localStorage.setItem("almarani-branch", selectedBranch);
  select.disabled = branches.filter((branch) => branch.is_active !== false).length < 2;
  renderProducts();
}

function renderCategories() {
  const categories = [...new Set(products.filter((p) => p.is_active !== false).map((p) => p.category).filter(Boolean))];
  const tabs = [{ id: "all", label: "الكل" }, ...categories.map((category) => ({ id: category, label: category }))];
  byId("categoryTabs").innerHTML = tabs.map((tab) =>
    `<button class="${selectedCategory === tab.id ? "active" : ""}" data-category="${escapeHtml(tab.id)}">${escapeHtml(tab.label)}</button>`
  ).join("");
}

function imageMarkup(product) {
  const image = getImageUrl(product.image_public_id);
  const template = '<img src="{{productImage}}" alt="{{productName}}" loading="lazy">';
  return image
    ? template.replace("{{productImage}}", escapeHtml(image)).replace("{{productName}}", escapeHtml(product.name))
    : '<div class="product-placeholder" aria-label="صورة توضيحية للعطر"><div class="placeholder-bottle">AL MARANI</div></div>';
}

function renderProducts() {
  renderCategories();
  const search = byId("searchInput").value.trim().toLocaleLowerCase("ar");
  const sort = byId("sortSelect").value;
  let visible = products.filter((product) => product.is_active !== false);
  if (selectedBranch) visible = visible.filter((product) => product.branch_id === selectedBranch);
  if (favoriteOnly) visible = visible.filter((product) => favorites.includes(product.id));
  if (selectedCategory !== "all") visible = visible.filter((product) => product.category === selectedCategory);
  if (search) visible = visible.filter((product) => `${product.name} ${product.description || ""} ${product.category || ""}`.toLocaleLowerCase("ar").includes(search));
  if (sort === "price-low") visible.sort((a, b) => effectivePrice(a) - effectivePrice(b));
  if (sort === "price-high") visible.sort((a, b) => effectivePrice(b) - effectivePrice(a));
  if (sort === "name") visible.sort((a, b) => a.name.localeCompare(b.name, "ar"));
  const grid = byId("productsGrid");
  grid.innerHTML = visible.map((product) => {
    const price = effectivePrice(product);
    const oldPrice = Number(product.discount) > 0 ? `<span class="old-price">${formatPrice(product.price)}</span>` : "";
    const favorite = favorites.includes(product.id);
    return `<article class="product-card" data-product="${escapeHtml(product.id)}">
      <div class="product-visual">${imageMarkup(product)}
        ${product.category ? `<span class="product-tag">${escapeHtml(product.category)}</span>` : ""}
        <button class="favorite-toggle ${favorite ? "active" : ""}" data-favorite="${escapeHtml(product.id)}" aria-label="${favorite ? "إزالة من" : "إضافة إلى"} المفضلة">${favorite ? "♥" : "♡"}</button>
      </div>
      <div class="product-meta"><div><h3>${escapeHtml(product.name)}</h3><p>${escapeHtml(brandName(product.brand_id))}</p></div><div class="product-price">${oldPrice}${formatPrice(price)}</div></div>
      <button class="add-cart" data-add="${escapeHtml(product.id)}">أضف إلى السلة <span>＋</span></button>
    </article>`;
  }).join("");
  byId("emptyState").classList.toggle("hidden", visible.length > 0);
}

function effectivePrice(product) {
  return Math.max(0, Math.round(Number(product.price) * (100 - (Number(product.discount) || 0)) / 100));
}

function brandName(brandId) {
  return brands.find((brand) => brand.id === brandId)?.name_ar || "المراني";
}

function renderCounts() {
  byId("cartCount").textContent = String(cart.reduce((sum, item) => sum + item.quantity, 0));
  byId("favoriteCount").textContent = String(favorites.length);
}

function saveCart() {
  safeStorage.set("almarani-cart", cart);
  renderCounts();
}

function toggleFavorite(id) {
  favorites = favorites.includes(id) ? favorites.filter((item) => item !== id) : [...favorites, id];
  safeStorage.set("almarani-favorites", favorites);
  renderCounts();
  renderProducts();
}

function addToCart(id) {
  const product = products.find((item) => item.id === id);
  if (!product) return;
  const line = cart.find((item) => item.id === id);
  if (line) line.quantity += 1;
  else cart.push({ id, quantity: 1 });
  saveCart();
  showToast(`أُضيف ${product.name} إلى سلتك`);
}

function productById(id) {
  return products.find((product) => product.id === id);
}

function openProduct(id) {
  const product = productById(id);
  if (!product) return;
  const image = getImageUrl(product.image_public_id);
  const visual = image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(product.name)}">` : '<div class="product-placeholder"><div class="placeholder-bottle">AL MARANI</div></div>';
  byId("productDetails").innerHTML = `<div class="product-detail-layout"><div class="product-visual">${visual}</div><div class="product-detail-copy"><p class="eyebrow"><span></span>${escapeHtml(product.category || "اختيار المراني")}</p><h2>${escapeHtml(product.name)}</h2><p>${escapeHtml(product.description || "")}</p><div class="product-detail-price">${formatPrice(effectivePrice(product))}</div><button class="button button-dark" data-add="${escapeHtml(product.id)}" data-close-after-add="productOverlay">أضف إلى السلة <span>＋</span></button></div></div>`;
  showOverlay("productOverlay");
}

function showOverlay(id) {
  byId(id).classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function hideOverlay(id) {
  byId(id).classList.add("hidden");
  if (!document.querySelector(".overlay:not(.hidden)")) document.body.style.overflow = "";
}

function renderCart() {
  const lines = cart.map((line) => ({ ...line, product: productById(line.id) })).filter((line) => line.product);
  byId("cartItems").innerHTML = lines.length ? lines.map(({ id, quantity, product }) => `<div class="cart-line">
    <div><b>${escapeHtml(product.name)}</b><small>${formatPrice(effectivePrice(product))} للوحدة</small></div>
    <div class="quantity-controls"><button data-quantity="${escapeHtml(id)}" data-delta="-1" aria-label="إنقاص الكمية">−</button><span>${quantity}</span><button data-quantity="${escapeHtml(id)}" data-delta="1" aria-label="زيادة الكمية">＋</button></div>
    <button class="remove-item" data-remove="${escapeHtml(id)}">حذف</button>
  </div>`).join("") : '<p class="empty-cart">سلتك فارغة حتى الآن.</p>';
  byId("cartTotal").textContent = formatPrice(lines.reduce((sum, line) => sum + effectivePrice(line.product) * line.quantity, 0));
  byId("checkoutButton").disabled = !lines.length;
}

function adjustQuantity(id, delta) {
  const item = cart.find((line) => line.id === id);
  if (!item) return;
  item.quantity += delta;
  if (item.quantity <= 0) cart = cart.filter((line) => line.id !== id);
  saveCart();
  renderCart();
}

function selectedBranchRecord() {
  return branches.find((branch) => branch.id === selectedBranch && branch.is_active !== false) || branches.find((branch) => branch.is_active !== false);
}

async function checkout() {
  const lines = cart.map((line) => ({ ...line, product: productById(line.id) })).filter((line) => line.product);
  const customerName = byId("customerName").value.trim();
  const customerPhone = byId("customerPhone").value.trim();
  if (!customerName || !customerPhone) {
    showToast("أدخل اسمك ورقم هاتفك لإكمال الطلب.", true);
    return;
  }
  const branch = selectedBranchRecord();
  const whatsapp = branch?.whatsapp || settings.whatsapp;
  if (!whatsapp) {
    showToast("رقم واتساب غير متوفر لهذا الفرع.", true);
    return;
  }
  const total = lines.reduce((sum, line) => sum + effectivePrice(line.product) * line.quantity, 0);
  const orderItems = lines.map((line) => ({ product_id: line.product.id, name: line.product.name, quantity: line.quantity, unit_price: effectivePrice(line.product) }));
  const message = [
    `السلام عليكم، أود تأكيد طلبي من ${settings.brand_name || "المراني للعطور"}:`,
    `الاسم: ${customerName}`,
    `الهاتف: ${customerPhone}`,
    `الفرع: ${branch?.name || "غير محدد"}`,
    ...lines.map((line) => `- ${line.product.name} × ${line.quantity} — ${formatPrice(effectivePrice(line.product) * line.quantity)}`),
    `الإجمالي: ${formatPrice(total)}`
  ].join("\n");
  const whatsappUrl = `https://wa.me/${encodeURIComponent(whatsapp.replace(/\D/g, ""))}?text=${encodeURIComponent(message)}`;
  const whatsappWindow = window.open("about:blank", "_blank");
  if (whatsappWindow) whatsappWindow.opener = null;
  if (supabase) {
    const { error } = await supabase.from("orders").insert({
      customer_name: customerName,
      customer_phone: customerPhone,
      branch_id: branch?.id || null,
      items: orderItems,
      total
    });
    if (error) {
      console.error("Could not save order to Supabase.", error);
      showToast("تعذر حفظ الطلب في قاعدة البيانات؛ سيُفتح واتساب لإكماله.", true);
    }
  }
  if (whatsappWindow) whatsappWindow.location = whatsappUrl;
  else window.location.href = whatsappUrl;
  cart = [];
  saveCart();
  hideOverlay("cartOverlay");
}

function showLogin() {
  byId("adminContent").innerHTML = `<form class="login-form" id="loginForm"><p class="eyebrow"><span></span> مساحة الإدارة</p><h2>تسجيل الدخول</h2><input name="email" type="email" autocomplete="username" placeholder="البريد الإلكتروني" required><input name="password" type="password" autocomplete="current-password" placeholder="كلمة المرور" required><button class="button button-dark" type="submit">دخول آمن</button><p class="form-error" id="loginError"></p></form>`;
  showOverlay("adminOverlay");
}

const sectionLabels = { products: "المنتجات", branches: "الفروع", brands: "العلامات", settings: "الإعدادات" };
const fieldDefinitions = {
  products: [
    ["name", "اسم المنتج", "text", true], ["description", "الوصف", "textarea", false], ["price", "السعر", "number", true],
    ["discount", "الخصم (%)", "number", false], ["stock", "المخزون", "number", false], ["category", "التصنيف", "text", false],
    ["brand_id", "العلامة التجارية", "brand", true], ["branch_id", "الفرع", "branch", true], ["image_public_id", "Cloudinary public_id", "text", false]
  ],
  branches: [["id", "معرّف الفرع", "text", true], ["name", "اسم الفرع", "text", true], ["whatsapp", "رقم واتساب", "text", true], ["address", "العنوان", "text", false]],
  brands: [["id", "معرّف العلامة", "text", true], ["name_ar", "الاسم بالعربية", "text", true], ["name_en", "الاسم بالإنجليزية", "text", false], ["logo_url", "رابط الشعار", "url", false]],
  settings: [["brand_name", "اسم المتجر", "text", false], ["whatsapp", "رقم واتساب الاحتياطي", "text", false], ["instagram", "رابط إنستغرام", "url", false]]
};

function adminField([name, label, type, required], record = {}) {
  let input;
  const value = record[name] ?? "";
  if (type === "textarea") input = `<textarea name="${name}">${escapeHtml(value)}</textarea>`;
  else if (type === "brand" || type === "branch") {
    const entries = type === "brand" ? brands : branches;
    input = `<select name="${name}" ${required ? "required" : ""}><option value="">اختر</option>${entries.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === value ? "selected" : ""}>${escapeHtml(item.name_ar || item.name)}</option>`).join("")}</select>`;
  } else input = `<input name="${name}" type="${type}" value="${escapeHtml(value)}" ${required ? "required" : ""} ${type === "number" ? 'min="0"' : ""}>`;
  return `<label>${label}${input}</label>`;
}

function currentRecords() {
  return adminSection === "settings" ? [settings] : ({ products, branches, brands })[adminSection];
}

function recordTitle(record) {
  return record.name || record.name_ar || record.brand_name || "إعدادات المتجر";
}

function recordId(record) {
  return record.id ?? "1";
}

function renderAdmin() {
  const records = currentRecords() || [];
  const fields = fieldDefinitions[adminSection];
  byId("adminContent").innerHTML = `<div class="admin-heading"><p class="eyebrow"><span></span> إدارة المتجر</p><h2>لوحة التحكم</h2></div>
    <div class="admin-tabs">${Object.entries(sectionLabels).map(([key, label]) => `<button class="${adminSection === key ? "active" : ""}" data-admin-section="${key}">${label}</button>`).join("")}</div>
    <div class="admin-layout"><form class="admin-form" id="recordForm">${fields.map((field) => adminField(field, editingId ? records.find((item) => String(recordId(item)) === String(editingId)) || {} : {})).join("")}
      ${adminSection === "products" ? '<label>رفع صورة<input type="file" name="image_file" accept="image/*"></label>' : ""}
      <label class="active-toggle"><input type="checkbox" name="is_active" ${editingId && records.find((item) => String(recordId(item)) === String(editingId))?.is_active === false ? "" : "checked"}> نشط</label>
      <button class="button button-dark" type="submit">${editingId ? "حفظ التعديلات" : `إضافة ${sectionLabels[adminSection]}`}</button>${editingId ? '<button class="admin-secondary" type="button" id="cancelEdit">إلغاء التعديل</button>' : ""}<p class="form-error" id="adminError"></p>
    </form><div class="admin-records">${records.map((record) => `<div class="admin-record"><div><b>${escapeHtml(recordTitle(record))}</b><small>${escapeHtml(record.category || record.whatsapp || recordId(record))}</small></div><div class="admin-record-actions"><button data-edit="${escapeHtml(recordId(record))}">تعديل</button>${adminSection !== "settings" ? `<button data-delete="${escapeHtml(recordId(record))}">حذف</button>` : ""}</div></div>`).join("") || "<p>لا توجد بيانات بعد.</p>"}</div></div>`;
}

function syncAdminVisibility(session) {
  const loggedIn = Boolean(session);
  byId("adminOpen").classList.toggle("hidden", !loggedIn);
  byId("adminLoginOpen").classList.toggle("hidden", loggedIn || !supabase);
  byId("adminLogout").classList.toggle("hidden", !loggedIn);
}

async function refreshAdminData() {
  if (!supabase) throw new Error("اتصال Supabase غير مُعد.");
  const [productResult, branchResult, brandResult, settingsResult] = await Promise.all([
    supabase.from("products").select("*").order("created_at", { ascending: false }),
    supabase.from("branches").select("*").order("name"),
    supabase.from("brands").select("*").order("name_ar"),
    supabase.from("settings").select("*").limit(1).maybeSingle()
  ]);
  const error = productResult.error || branchResult.error || brandResult.error || settingsResult.error;
  if (error) throw error;
  products = productResult.data || [];
  branches = branchResult.data || [];
  brands = brandResult.data || [];
  settings = settingsResult.data || {};
  renderBranches();
  renderProducts();
}

async function saveAdminRecord(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const payload = {};
  for (const [name] of fieldDefinitions[adminSection]) {
    const value = data.get(name);
    if (name === "price" || name === "discount" || name === "stock") payload[name] = value === "" || value == null ? null : Number(value);
    else payload[name] = value === "" ? null : value;
  }
  if (adminSection !== "settings") payload.is_active = data.get("is_active") === "on";
  if (adminSection === "products") {
    const file = data.get("image_file");
    if (file?.size) {
      try { payload.image_public_id = await uploadImage(file); }
      catch (error) { byId("adminError").textContent = error.message; return; }
    }
  }
  const editing = Boolean(editingId);
  if (editing && adminSection !== "settings") {
    const key = adminSection === "products" ? "id" : "id";
    payload[key] = editingId;
  }
  if (adminSection === "settings") payload.id = 1;
  const result = editing && adminSection !== "settings"
    ? await supabase.from(adminSection).update(payload).eq("id", editingId)
    : await supabase.from(adminSection).upsert(payload);
  if (result.error) {
    byId("adminError").textContent = result.error.message;
    return;
  }
  editingId = null;
  await refreshAdminData();
  renderAdmin();
  showToast("تم حفظ التغييرات بنجاح.");
}

async function deleteAdminRecord(id) {
  if (!window.confirm("هل أنت متأكد من حذف هذا السجل؟")) return;
  const { error } = await supabase.from(adminSection).delete().eq("id", id);
  if (error) {
    showToast(`تعذر الحذف: ${error.message}`, true);
    return;
  }
  await refreshAdminData();
  renderAdmin();
  showToast("تم حذف السجل.");
}

function subscribeRealtime() {
  if (!supabase) return;
  supabase.channel("products-changes")
    .on("postgres_changes", { event: "*", schema: "public", table: "products" }, (payload) => {
      if (payload.eventType === "DELETE") products = products.filter((item) => item.id !== payload.old.id);
      else {
        const product = payload.new;
        const index = products.findIndex((item) => item.id === product.id);
        if (index >= 0) products[index] = product;
        else products.unshift(product);
      }
      renderProducts();
    })
    .subscribe();
  supabase.channel("branches-changes")
    .on("postgres_changes", { event: "*", schema: "public", table: "branches" }, (payload) => {
      if (payload.eventType === "DELETE") branches = branches.filter((item) => item.id !== payload.old.id);
      else {
        const branch = payload.new;
        const index = branches.findIndex((item) => item.id === branch.id);
        if (index >= 0) branches[index] = branch;
        else branches.push(branch);
      }
      renderBranches();
    })
    .subscribe();
}

function bindEvents() {
  byId("menuToggle").addEventListener("click", () => { byId("sideMenu").classList.add("open"); byId("sideMenu").setAttribute("aria-hidden", "false"); byId("scrim").classList.add("visible"); });
  const closeMenu = () => { byId("sideMenu").classList.remove("open"); byId("sideMenu").setAttribute("aria-hidden", "true"); byId("scrim").classList.remove("visible"); };
  byId("closeMenu").addEventListener("click", closeMenu);
  byId("scrim").addEventListener("click", closeMenu);
  document.querySelectorAll(".side-link[href]").forEach((link) => link.addEventListener("click", closeMenu));
  byId("themeToggle").addEventListener("click", () => {
    document.body.classList.toggle("dark");
    localStorage.setItem("almarani-theme", document.body.classList.contains("dark") ? "dark" : "light");
  });
  byId("branchSelect").addEventListener("change", (event) => {
    selectedBranch = event.target.value;
    localStorage.setItem("almarani-branch", selectedBranch);
    renderProducts();
  });
  byId("searchInput").addEventListener("input", renderProducts);
  byId("sortSelect").addEventListener("change", renderProducts);
  byId("categoryTabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-category]");
    if (!button) return;
    selectedCategory = button.dataset.category;
    renderProducts();
  });
  byId("productsGrid").addEventListener("click", (event) => {
    const favorite = event.target.closest("[data-favorite]");
    if (favorite) { event.stopPropagation(); toggleFavorite(favorite.dataset.favorite); return; }
    const add = event.target.closest("[data-add]");
    if (add) { event.stopPropagation(); addToCart(add.dataset.add); return; }
    const card = event.target.closest("[data-product]");
    if (card) openProduct(card.dataset.product);
  });
  byId("productDetails").addEventListener("click", (event) => {
    const add = event.target.closest("[data-add]");
    if (!add) return;
    addToCart(add.dataset.add);
    hideOverlay(add.dataset.closeAfterAdd || "productOverlay");
  });
  byId("cartButton").addEventListener("click", () => { renderCart(); showOverlay("cartOverlay"); });
  byId("favoritesButton").addEventListener("click", () => {
    favoriteOnly = !favoriteOnly;
    byId("favoritesButton").classList.toggle("favorite-filter-active", favoriteOnly);
    byId("collection").scrollIntoView({ behavior: "smooth" });
    renderProducts();
    showToast(favoriteOnly ? "عرض عطورك المفضلة" : "عرض جميع العطور");
  });
  byId("cartItems").addEventListener("click", (event) => {
    const quantity = event.target.closest("[data-quantity]");
    const remove = event.target.closest("[data-remove]");
    if (quantity) adjustQuantity(quantity.dataset.quantity, Number(quantity.dataset.delta));
    if (remove) { cart = cart.filter((line) => line.id !== remove.dataset.remove); saveCart(); renderCart(); }
  });
  byId("checkoutButton").addEventListener("click", checkout);
  document.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", () => hideOverlay(button.dataset.close)));
  document.querySelectorAll(".overlay").forEach((overlay) => overlay.addEventListener("click", (event) => {
    if (event.target === overlay) hideOverlay(overlay.id);
  }));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") document.querySelectorAll(".overlay:not(.hidden)").forEach((overlay) => hideOverlay(overlay.id));
  });
  byId("adminOpen").addEventListener("click", () => { closeMenu(); renderAdmin(); showOverlay("adminOverlay"); });
  byId("adminLoginOpen").addEventListener("click", () => { closeMenu(); showLogin(); });
  byId("adminLogout").addEventListener("click", async () => {
    const { error } = await supabase.auth.signOut();
    if (error) { showToast(`تعذر تسجيل الخروج: ${error.message}`, true); return; }
    closeMenu();
    hideOverlay("adminOverlay");
    showToast("تم تسجيل الخروج.");
  });
  byId("adminContent").addEventListener("submit", async (event) => {
    if (event.target.id === "loginForm") {
      event.preventDefault();
      const data = new FormData(event.target);
      const { error } = await supabase.auth.signInWithPassword({ email: data.get("email"), password: data.get("password") });
      if (error) byId("loginError").textContent = error.message;
      else { renderAdmin(); showToast("مرحبًا بعودتك."); }
    } else if (event.target.id === "recordForm") {
      try { await saveAdminRecord(event); }
      catch (error) { byId("adminError").textContent = error.message; }
    }
  });
  byId("adminContent").addEventListener("click", async (event) => {
    const tab = event.target.closest("[data-admin-section]");
    if (tab) { adminSection = tab.dataset.adminSection; editingId = null; renderAdmin(); return; }
    const edit = event.target.closest("[data-edit]");
    if (edit) { editingId = edit.dataset.edit; renderAdmin(); return; }
    const remove = event.target.closest("[data-delete]");
    if (remove) { await deleteAdminRecord(remove.dataset.delete); return; }
    if (event.target.id === "cancelEdit") { editingId = null; renderAdmin(); }
  });
}

function setInstagramLink() {
  const instagram = settings.instagram;
  const link = byId("instagramLink");
  if (instagram) link.href = instagram;
  else link.addEventListener("click", (event) => { event.preventDefault(); showToast("أضف رابط إنستغرام من لوحة التحكم."); });
}

async function init() {
  if (localStorage.getItem("almarani-theme") === "dark") document.body.classList.add("dark");
  byId("year").textContent = String(new Date().getFullYear());
  bindEvents();
  if (config.supabaseUrl && config.supabaseAnonKey) {
    try {
      const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
      supabase = createClient(config.supabaseUrl, config.supabaseAnonKey);
    } catch (error) {
      console.error("Could not load the Supabase client from jsDelivr.", error);
      byId("dataStatus").textContent = "تعذر تحميل مكتبة Supabase؛ يتم عرض بيانات تجريبية محفوظة.";
    }
  }
  await loadStoreData();
  renderBranches();
  renderProducts();
  renderCounts();
  setInstagramLink();
  if (supabase) {
    const { data: { session } } = await supabase.auth.getSession();
    syncAdminVisibility(session);
    supabase.auth.onAuthStateChange((_event, sessionState) => {
      syncAdminVisibility(sessionState);
      if (sessionState && !byId("adminOverlay").classList.contains("hidden")) renderAdmin();
    });
    subscribeRealtime();
  } else {
    syncAdminVisibility(null);
  }
}

init().catch((error) => {
  console.error("Store initialization failed.", error);
  byId("dataStatus").textContent = "حدث خطأ أثناء تحميل المتجر. أعد تحميل الصفحة.";
});
