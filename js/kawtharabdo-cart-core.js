// js/kawtharabdo-cart-core.js
// Shared cart/checkout behaviour loaded by index, shop, product and checkout.
// Free shipping threshold confirmed in js/features.js and checkout.html: EGP 800.
(function () {
  "use strict";
  var FREE_SHIPPING_THRESHOLD = 800;
  var SHIPPING_FEE = 50;
  var WHATSAPP_NUMBER = "201034110499";
  var CART_KEY = "kawtharabdo_cart";

  function readCart() {
    try {
      var raw = localStorage.getItem(CART_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }
  function writeCart(cart) {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) {}
    try { window.dispatchEvent(new StorageEvent("storage", { key: CART_KEY })); } catch (e) {}
    window.dispatchEvent(new CustomEvent("kawthar-cart-updated"));
  }
  function itemQty(item) { return Math.max(1, Number(item.qty || item.quantity || 1) || 1); }
  function itemPrice(item) { return Number(item.price || 0) || 0; }
  function cartSubtotal(cart) {
    return cart.reduce(function (sum, item) { return sum + itemPrice(item) * itemQty(item); }, 0);
  }
  function shippingFor(subtotal) {
    if (!subtotal) return 0;
    return subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
  }

  // Cart drawer free-shipping message, kept in sync with the total.
  function updateShippingBar() {
    var subtotal = cartSubtotal(readCart());
    var remaining = Math.max(0, FREE_SHIPPING_THRESHOLD - subtotal);
    var text = subtotal >= FREE_SHIPPING_THRESHOLD
      ? "You unlocked FREE shipping"
      : "EGP " + remaining + " away from FREE shipping";
    document.querySelectorAll("#shippingBarText, .shipping-bar-text, [data-shipping-bar-text]").forEach(function (el) {
      if (el.textContent !== text) el.textContent = text;
    });
    document.querySelectorAll("#shippingBarFill, .shipping-bar-fill").forEach(function (el) {
      el.style.width = Math.min(100, (subtotal / FREE_SHIPPING_THRESHOLD) * 100) + "%";
    });
  }

  // Checkout quantity buttons (no handler existed on checkout.html).
  document.addEventListener("click", function (event) {
    var btn = event.target.closest("[data-action='cart-increase'], [data-action='cart-decrease'], [data-action='cart-remove']");
    if (!btn || !/checkout\.html/.test(location.pathname)) return;
    var id = btn.getAttribute("data-id");
    var cart = readCart();
    var index = cart.findIndex(function (item) { return String(item.id || item.productId) === String(id); });
    if (index < 0) return;
    var action = btn.getAttribute("data-action");
    if (action === "cart-remove") cart.splice(index, 1);
    else if (action === "cart-increase") { cart[index].qty = itemQty(cart[index]) + 1; cart[index].quantity = cart[index].qty; }
    else { cart[index].qty = Math.max(1, itemQty(cart[index]) - 1); cart[index].quantity = cart[index].qty; }
    writeCart(cart);
    try { sessionStorage.setItem("kawthar_cust", JSON.stringify({ n: (document.getElementById("custName") || {}).value || "", p: (document.getElementById("custPhone") || {}).value || "", a: (document.getElementById("custAddress") || {}).value || "", g: (document.getElementById("custGov") || {}).value || "" })); } catch (e) {}
    location.reload();
    updateShippingBar();
  });

  // Checkout customer details + single WhatsApp order message.
  function setupCheckout() {
    var confirmBtn = document.getElementById("confirmBtn") || (document.getElementById("confirmBtnText") || {}).parentElement || document.querySelector(".manual-confirm-btn, #manualConfirmBtn, #kawPayConfirmBtn");
    if (!confirmBtn || document.getElementById("customerDetails")) return;
    var box = document.createElement("div");
    box.id = "customerDetails";
    box.innerHTML =
      '<h3 style="margin:0 0 10px">Your details</h3>' +
      '<label style="display:block;margin:0 0 10px">Full name *<input id="custName" type="text" autocomplete="name" required style="display:block;width:100%;margin-top:4px;padding:10px;border:1px solid #d8c9b8;border-radius:10px"></label>' +
      '<label style="display:block;margin:0 0 10px">Mobile number *<input id="custPhone" type="tel" autocomplete="tel" inputmode="tel" placeholder="01xxxxxxxxx" required style="display:block;width:100%;margin-top:4px;padding:10px;border:1px solid #d8c9b8;border-radius:10px"></label>' +
      '<label style="display:block;margin:0 0 10px">Address *<input id="custAddress" type="text" autocomplete="street-address" required style="display:block;width:100%;margin-top:4px;padding:10px;border:1px solid #d8c9b8;border-radius:10px"></label>' +
      '<label style="display:block;margin:0 0 10px">Governorate *<input id="custGov" type="text" autocomplete="address-level1" required style="display:block;width:100%;margin-top:4px;padding:10px;border:1px solid #d8c9b8;border-radius:10px"></label>' +
      '<p id="custError" role="alert" style="display:none;color:#b00020;margin:0 0 10px"></p>' +
      '<p style="margin:0 0 10px">Please confirm your order and availability with us first. After we confirm, we will ask you for the InstaPay transfer screenshot.</p>';
    confirmBtn.parentNode.insertBefore(box, confirmBtn);
    confirmBtn.textContent = "Confirm order on WhatsApp";
    try { var saved = JSON.parse(sessionStorage.getItem("kawthar_cust") || "{}"); if (saved.n) document.getElementById("custName").value = saved.n; if (saved.p) document.getElementById("custPhone").value = saved.p; if (saved.a) document.getElementById("custAddress").value = saved.a; if (saved.g) document.getElementById("custGov").value = saved.g; } catch (e) {}

    // Capture phase + stopPropagation replaces the duplicated legacy
    // confirm handlers so exactly one WhatsApp message is opened.
    document.addEventListener("click", function (event) {
      if (!confirmBtn.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      var name = document.getElementById("custName").value.trim();
      var phone = document.getElementById("custPhone").value.replace(/[\s-]/g, "");
      var address = document.getElementById("custAddress").value.trim();
      var gov = document.getElementById("custGov").value.trim();
      var error = document.getElementById("custError");
      var cart = readCart();
      var problem = "";
      if (!cart.length) problem = "Your cart is empty.";
      else if (!name) problem = "Please enter your full name.";
      else if (!/^01[0125][0-9]{8}$/.test(phone)) problem = "Please enter a valid Egyptian mobile number (01xxxxxxxxx).";
      else if (!address) problem = "Please enter your address.";
      else if (!gov) problem = "Please enter your governorate.";
      if (problem) {
        error.textContent = problem;
        error.style.display = "block";
        box.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      error.style.display = "none";
      var subtotal = cartSubtotal(cart);
      var shipping = shippingFor(subtotal);
      var lines = cart.map(function (item) {
        return "- " + (item.name || item.nameAr || "Product") + " x" + itemQty(item) + " = EGP " + (itemPrice(item) * itemQty(item));
      });
      var message = "Hi KAWTHAR! I would like to confirm this order and check availability first.\n\n" +
        "Name: " + name + "\nMobile: " + phone + "\nAddress: " + address + "\nGovernorate: " + gov + "\n\n" +
        "Order:\n" + lines.join("\n") + "\n\nSubtotal: EGP " + subtotal +
        "\nShipping: " + (shipping === 0 ? "FREE" : "EGP " + shipping) +
        "\nTotal: EGP " + (subtotal + shipping) +
        "\n\nPlease confirm availability and the total, then I will send the InstaPay transfer screenshot.";
      window.open("https://wa.me/" + WHATSAPP_NUMBER + "?text=" + encodeURIComponent(message), "_blank");
    }, true);
  }

  // Product page WhatsApp link includes name, price and page URL.
  function fixProductWhatsApp() {
    if (!/product\.html/.test(location.pathname)) return;
    var title = Array.from(document.querySelectorAll("h1")).find(function (el) { return el.textContent.trim(); }) || { textContent: document.title.split("|")[0] };
    if (!title || !title.textContent.trim()) return;
    var priceEl = Array.from(document.querySelectorAll("main *")).find(function (el) { return /^EGP\s?[0-9]+$/.test(el.textContent.trim()); });
    var price = priceEl ? priceEl.textContent.trim() : "";
    var message = "Hi KAWTHAR! I am interested in: " + title.textContent.trim() +
      (price ? " (" + price + ")" : "") + "\n" + location.href +
      "\nIs it available?";
    document.querySelectorAll("a[href*='wa.me/'], a[href*='api.whatsapp.com']").forEach(function (link) {
      if (link.closest(".cart-drawer, #cartDrawer")) return;
      var number = (link.href.match(/wa\.me\/(\d+)/) || [])[1] || WHATSAPP_NUMBER;
      link.href = "https://wa.me/" + number + "?text=" + encodeURIComponent(message);
    });
  }

  // Floating WhatsApp button must not cover the drawer Checkout button.
  function injectStyles() {
    if (document.getElementById("cartCoreStyles")) return;
    var style = document.createElement("style");
    style.id = "cartCoreStyles";
    style.textContent =
      "body:has(.cart-drawer.open) .whatsapp-float, body:has(#cartDrawer.open) .whatsapp-float," +
      "body:has(.cart-drawer.active) .whatsapp-float, body:has(.drawer.open) .whatsapp-float { display:none !important; }" +
      ".social-proof-toast, .countdown-timer, .offer-countdown { display:none !important; }";
    document.head.appendChild(style);
  }

  function init() {
    injectStyles();
    updateShippingBar();
    setupCheckout(); setInterval(fixProductWhatsApp, 700); setInterval(function(){var wa=document.querySelector('[aria-label="Chat with us on WhatsApp"]'); if(!wa) return; var open=Array.from(document.querySelectorAll('aside')).some(function(d){var r=d.getBoundingClientRect(); return r.width>200 && r.left<window.innerWidth-100 && r.right>window.innerWidth-50 && getComputedStyle(d).visibility!=='hidden' && getComputedStyle(d).display!=='none';}); wa.style.display=open?'none':'';},400);
    fixProductWhatsApp();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
  window.addEventListener("storage", updateShippingBar);
  window.addEventListener("kawthar-cart-updated", updateShippingBar);
  document.addEventListener("click", function () { setTimeout(function () { updateShippingBar(); fixProductWhatsApp(); }, 350); });
  new MutationObserver(function () { updateShippingBar(); fixProductWhatsApp(); })
    .observe(document.documentElement, { childList: true, subtree: true });
})();
