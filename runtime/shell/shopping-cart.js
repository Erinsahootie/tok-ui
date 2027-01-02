// Shopping / cart model (tok-ui 0.99.81):
// pure JS, ES5, require()s nothing. Host seam
// only: no network, no payment, no address book.
// The host fetches the catalog, takes payment and
// ships; this model owns the host-fed catalog
// (dedupe, search/filter/sort), the cart and
// wishlist, integer-cent totals (coupon, tax,
// shipping tiers -- never floats for money), the
// checkout plan (payment by vault/method ref
// only; card numbers, CVVs and passwords are
// refused outright), the order state machine fed
// by host reports, returns planning and export.
// Street address lines never snapshot; a pending
// checkout restores naming needsHostCheck, never
// as a placed order.
var ShoppingCart = (function () {
  var MAX_PRODUCTS = 512, MAX_CART = 128;
  var MAX_WISH = 256, MAX_ORDERS = 128;
  var MAX_QTY = 999;
  var CATEGORIES = ["general", "grocery",
    "electronics", "home", "clothing", "media",
    "health", "toys", "other"];
  var ORDER_STATES = ["placed", "paid",
    "shipped", "delivered", "cancelled",
    "returned"];

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return typeof v === "number" && isFinite(v)
      ? v : null;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,
      " ").slice(0, cap);
  }
  // oneLine: collapses text to a single trimmed line.
  function oneLine(v, cap) {
    return cleanText(v, cap).replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(raw) {
    var keys = ["cardNumber", "card_number", "cvv",
      "cvc", "password", "passcode", "token",
      "apiKey", "secret", "authorization",
      "cookie", "pin"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // money: returns the money.
  function money(cents, currency) {
    var sign = cents < 0 ? "-" : "";
    var abs = Math.abs(cents);
    var whole = Math.floor(abs / 100);
    var frac = abs % 100;
    return sign + currency + " " + whole + "." +
      (frac < 10 ? "0" : "") + frac;
  }
  // checkProduct: checks the product.
  function checkProduct(r) {
    if (!isObj(r) || !oneLine(r.sku, 64) ||
        !oneLine(r.title, 200))
      return null;
    var price = num(r.priceCents);
    if (price === null || price < 0 ||
        price > 100000000 ||
        Math.floor(price) !== price)
      return null;
    var stock = num(r.stock);
    return { sku: oneLine(r.sku, 64),
      title: oneLine(r.title, 200),
      category: CATEGORIES.indexOf(r.category) >= 0
        ? r.category : "general",
      priceCents: price,
      listPriceCents: num(r.listPriceCents) !== null
        && r.listPriceCents >= price
        ? Math.floor(r.listPriceCents) : null,
      stock: stock === null ? null
        : clamp(Math.floor(stock), 0, 1000000),
      ratingPermille: num(r.ratingPermille) === null
        ? null : clamp(Math.floor(r.ratingPermille),
          0, 5000),
      seller: oneLine(r.seller, 100) || null,
      tags: Array.isArray(r.tags)
        ? r.tags.slice(0, 16).map(function (t) {
            return oneLine(t, 40).toLowerCase();
          }).filter(Boolean) : [] };
  }

  // createShoppingCart: creates the shopping cart model with validated
  // state and intents.
  function createShoppingCart(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      currency: /^[A-Z]{3}$/.test(opts.currency || "")
        ? opts.currency : "USD",
      taxPermille: clamp(Math.floor(
        num(opts.taxPermille) || 0), 0, 400),
      freeShippingOverCents: clamp(Math.floor(
        num(opts.freeShippingOverCents) === null
          ? 5000 : opts.freeShippingOverCents),
        0, 10000000),
      standardShippingCents: clamp(Math.floor(
        num(opts.standardShippingCents) === null
          ? 499 : opts.standardShippingCents),
        0, 100000),
      expressShippingCents: clamp(Math.floor(
        num(opts.expressShippingCents) === null
          ? 1299 : opts.expressShippingCents),
        0, 100000),
      returnWindowDays: clamp(Math.floor(
        num(opts.returnWindowDays) || 30), 0, 365) };
    var products = [], cart = [], wishlist = [];
    var orders = [], coupon = null;
    var checkout = null, seq = 0;
    var stats = { catalogOps: 0, cartOps: 0,
      checkoutOps: 0, orderOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "shop-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findProduct: finds the product.
    function findProduct(sku) {
      var found = null;
      products.forEach(function (p) {
        if (p.sku === sku) found = p;
      });
      return found;
    }
    // findLine: finds the line.
    function findLine(sku) {
      var found = null;
      cart.forEach(function (l) {
        if (l.sku === sku) found = l;
      });
      return found;
    }
    // totals: returns the totals.
    function totals(shippingMethod, nowMs) {
      var subtotal = 0, items = 0, warnings = [];
      var lines = cart.map(function (l) {
        var p = findProduct(l.sku);
        var unit = p ? p.priceCents : l.priceCents;
        if (p && p.priceCents !== l.priceCents)
          warnings.push("price-changed:" + l.sku);
        if (p && p.stock !== null &&
            p.stock < l.qty)
          warnings.push("low-stock:" + l.sku);
        if (!p) warnings.push("unlisted:" + l.sku);
        subtotal += unit * l.qty;
        items += l.qty;
        return { sku: l.sku,
          title: p ? p.title : l.title,
          qty: l.qty, unitCents: unit,
          lineCents: unit * l.qty,
          savedForLater: !!l.savedForLater };
      });
      var active = lines.filter(function (l) {
        return !l.savedForLater;
      });
      var activeSubtotal = 0, activeItems = 0;
      active.forEach(function (l) {
        activeSubtotal += l.lineCents;
        activeItems += l.qty;
      });
      var discount = 0, couponState = null;
      if (coupon) {
        if (coupon.expiresMs !== null &&
            num(nowMs) !== null &&
            nowMs > coupon.expiresMs)
          couponState = "expired";
        else if (activeSubtotal <
            coupon.minSubtotalCents)
          couponState = "below-minimum";
        else {
          couponState = "applied";
          discount = coupon.kind === "percent"
            ? Math.floor(activeSubtotal *
                coupon.percentPermille / 1000)
            : Math.min(coupon.amountCents,
                activeSubtotal);
        }
      }
      var taxable = activeSubtotal - discount;
      var tax = Math.floor(taxable *
        settings.taxPermille / 1000);
      var method = shippingMethod === "express"
        ? "express" : shippingMethod === "pickup"
        ? "pickup" : "standard";
      var shipping = 0;
      if (activeItems > 0 && method !== "pickup") {
        shipping = method === "express"
          ? settings.expressShippingCents
          : taxable >=
              settings.freeShippingOverCents &&
              settings.freeShippingOverCents > 0
            ? 0 : settings.standardShippingCents;
      }
      return { lines: lines, items: items,
        activeItems: activeItems,
        subtotalCents: subtotal,
        activeSubtotalCents: activeSubtotal,
        discountCents: discount,
        couponState: couponState,
        couponCode: coupon ? coupon.code : null,
        taxCents: tax, taxPermille:
          settings.taxPermille,
        shippingMethod: method,
        shippingCents: shipping,
        freeShippingRemainingCents:
          settings.freeShippingOverCents > 0
            ? Math.max(0,
                settings.freeShippingOverCents -
                taxable) : 0,
        totalCents: taxable + tax + shipping,
        totalDisplay: money(taxable + tax +
          shipping, settings.currency),
        currency: settings.currency,
        warnings: warnings };
    }
    // catalogOp: returns the catalog op.
    function catalogOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "search";
      if (action === "host-report") {
        if (!Array.isArray(raw.products) ||
            raw.products.length > MAX_PRODUCTS)
          return invalid("bad-products", null,
            raw.nowMs);
        var next = [], seen = Object.create(null);
        for (var i = 0; i < raw.products.length; i++) {
          var p = checkProduct(raw.products[i]);
          if (!p)
            return invalid("bad-product:" + i, null,
              raw.nowMs);
          if (seen[p.sku])
            return invalid("duplicate-sku:" + i, null,
              raw.nowMs);
          seen[p.sku] = true;
          next.push(p);
        }
        products = next;
        stats.catalogOps++;
        return { ok: true, action: action,
          products: clone(products),
          intents: [{ type: "shop-catalog",
            action: action, products: products.length,
            shown: products.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "search")
        return invalid("bad-action", action, raw.nowMs);
      var q = oneLine(raw.query, 200).toLowerCase();
      var shown = products.filter(function (p) {
        if (raw.category &&
            p.category !== raw.category) return false;
        if (raw.inStockOnly &&
            (p.stock === null || p.stock <= 0))
          return false;
        if (num(raw.maxPriceCents) !== null &&
            p.priceCents > raw.maxPriceCents)
          return false;
        if (!q) return true;
        return (p.title + " " + p.sku + " " +
          p.tags.join(" ")).toLowerCase()
          .indexOf(q) >= 0;
      });
      var sort = raw.sort || "relevance";
      shown.sort(function (a, b) {
        if (sort === "price-asc")
          return a.priceCents - b.priceCents ||
            (a.sku < b.sku ? -1 : 1);
        if (sort === "price-desc")
          return b.priceCents - a.priceCents ||
            (a.sku < b.sku ? -1 : 1);
        if (sort === "rating")
          return (b.ratingPermille || 0) -
            (a.ratingPermille || 0) ||
            (a.sku < b.sku ? -1 : 1);
        if (sort === "title")
          return a.title < b.title ? -1
            : a.title > b.title ? 1 : 0;
        return a.sku < b.sku ? -1 : 1;
      });
      stats.catalogOps++;
      return { ok: true, action: action,
        products: clone(shown),
        intents: [{ type: "shop-catalog",
          action: action, products: products.length,
          shown: shown.length,
          atMs: num(raw.nowMs) }] };
    }
    // cartOp: returns the cart op.
    function cartOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      var sku = oneLine(raw.sku, 64);
      if (action === "add" || action === "wish-add") {
        var p = findProduct(sku);
        if (!p) return invalid("unknown-sku", sku,
          raw.nowMs);
        if (action === "wish-add") {
          if (wishlist.indexOf(sku) < 0) {
            if (wishlist.length >= MAX_WISH)
              return invalid("wishlist-full", sku,
                raw.nowMs);
            wishlist.push(sku);
          }
        } else {
          var qty = clamp(Math.floor(
            num(raw.qty) || 1), 1, MAX_QTY);
          if (p.stock !== null && p.stock <= 0)
            return invalid("out-of-stock", sku,
              raw.nowMs);
          var line = findLine(sku);
          if (line) {
            line.qty = clamp(line.qty + qty, 1,
              MAX_QTY);
            line.savedForLater = false;
          } else {
            if (cart.length >= MAX_CART)
              return invalid("cart-full", sku,
                raw.nowMs);
            cart.push({ sku: sku, title: p.title,
              qty: qty, priceCents: p.priceCents,
              savedForLater: false });
          }
          wishlist = wishlist.filter(function (w) {
            return w !== sku;
          });
        }
      } else if (action === "set-qty") {
        var target = findLine(sku);
        if (!target)
          return invalid("not-in-cart", sku, raw.nowMs);
        var nextQty = Math.floor(num(raw.qty) || 0);
        if (nextQty <= 0)
          cart = cart.filter(function (l) {
            return l.sku !== sku;
          });
        else target.qty = clamp(nextQty, 1, MAX_QTY);
      } else if (action === "remove" ||
          action === "wish-remove") {
        if (action === "remove")
          cart = cart.filter(function (l) {
            return l.sku !== sku;
          });
        else wishlist = wishlist.filter(function (w) {
          return w !== sku;
        });
      } else if (action === "save-for-later" ||
          action === "move-to-cart") {
        var move = findLine(sku);
        if (!move)
          return invalid("not-in-cart", sku, raw.nowMs);
        move.savedForLater =
          action === "save-for-later";
      } else if (action === "coupon") {
        var code = oneLine(raw.code, 40)
          .toUpperCase();
        if (!code)
          return invalid("bad-coupon", null, raw.nowMs);
        if (raw.kind === "percent") {
          var pct = num(raw.percentPermille);
          if (pct === null || pct <= 0 || pct > 1000)
            return invalid("bad-coupon", code,
              raw.nowMs);
          coupon = { code: code, kind: "percent",
            percentPermille: Math.floor(pct),
            amountCents: 0,
            minSubtotalCents: Math.max(0,
              Math.floor(num(raw.minSubtotalCents)
                || 0)),
            expiresMs: num(raw.expiresMs) };
        } else if (raw.kind === "fixed") {
          var amt = num(raw.amountCents);
          if (amt === null || amt <= 0)
            return invalid("bad-coupon", code,
              raw.nowMs);
          coupon = { code: code, kind: "fixed",
            percentPermille: 0,
            amountCents: Math.floor(amt),
            minSubtotalCents: Math.max(0,
              Math.floor(num(raw.minSubtotalCents)
                || 0)),
            expiresMs: num(raw.expiresMs) };
        } else return invalid("bad-coupon", code,
          raw.nowMs);
      } else if (action === "coupon-clear") {
        coupon = null;
      } else if (action === "clear") {
        cart = []; coupon = null;
      } else if (action !== "view") {
        return invalid("bad-action", action, raw.nowMs);
      }
      var t = totals(raw.shippingMethod, raw.nowMs);
      stats.cartOps++;
      return { ok: true, action: action, totals: t,
        wishlist: wishlist.slice(),
        intents: [{ type: "shop-cart",
          action: action, items: t.activeItems,
          totalCents: t.totalCents,
          wishlist: wishlist.length,
          atMs: num(raw.nowMs) }] };
    }
    // checkoutOp: returns the checkout op.
    function checkoutOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "plan";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var t = totals(raw.shippingMethod, raw.nowMs);
      if (action === "plan" || action === "place") {
        if (!t.activeItems)
          return invalid("empty-cart", null, raw.nowMs);
        if (t.warnings.some(function (w) {
              return w.indexOf("low-stock:") === 0 ||
                w.indexOf("unlisted:") === 0;
            }) && !raw.acceptWarnings)
          return { ok: false,
            error: "warnings-unaccepted",
            warnings: t.warnings,
            intents: [{ type: "shop-invalid",
              code: "warnings-unaccepted",
              input: null, atMs: num(raw.nowMs) }] };
        var city = oneLine(raw.city, 100);
        var postal = oneLine(raw.postalCode, 20);
        var country = oneLine(raw.country, 2)
          .toUpperCase();
        var methodRef = oneLine(raw.paymentMethodRef,
          128) || oneLine(raw.vaultRef, 128);
        if (action === "place") {
          if (!city || !postal ||
              !/^[A-Z]{2}$/.test(country))
            return invalid("bad-address", null,
              raw.nowMs);
          if (!methodRef)
            return invalid("payment-ref-required",
              null, raw.nowMs);
          if (raw.confirm !== true)
            return invalid("confirm-required", null,
              raw.nowMs);
          seq++;
          var order = { id: "order-" + seq,
            state: "placed",
            placedMs: num(raw.nowMs),
            lines: t.lines.filter(function (l) {
              return !l.savedForLater;
            }),
            totals: { subtotalCents:
                t.activeSubtotalCents,
              discountCents: t.discountCents,
              taxCents: t.taxCents,
              shippingCents: t.shippingCents,
              shippingMethod: t.shippingMethod,
              totalCents: t.totalCents,
              currency: t.currency,
              couponCode: t.couponCode },
            shipTo: { city: city,
              postalCode: postal, country: country },
            paymentMethodRef: methodRef,
            trackingRef: null, deliveredMs: null };
          if (orders.length >= MAX_ORDERS)
            return invalid("too-many-orders", null,
              raw.nowMs);
          orders.push(order);
          cart = cart.filter(function (l) {
            return l.savedForLater;
          });
          coupon = null; checkout = null;
          stats.checkoutOps++;
          return { ok: true, action: action,
            order: clone(order),
            // A plan for the host, named as such:
            // the host charges the method ref.
            plan: { orderId: order.id,
              totalCents: t.totalCents,
              currency: t.currency,
              paymentMethodRef: methodRef },
            intents: [{ type: "shop-checkout",
              action: action, orderId: order.id,
              totalCents: t.totalCents,
              items: t.activeItems,
              atMs: num(raw.nowMs) }] };
        }
        checkout = { shippingMethod: t.shippingMethod,
          city: city || null, postalCode: postal ||
            null, country: country || null,
          paymentMethodRef: methodRef || null,
          pending: true };
        stats.checkoutOps++;
        return { ok: true, action: action,
          totals: t, checkout: clone(checkout),
          missing: [!city && "city",
            !postal && "postalCode",
            !/^[A-Z]{2}$/.test(country) && "country",
            !methodRef && "paymentMethodRef"]
            .filter(Boolean),
          intents: [{ type: "shop-checkout",
            action: action, orderId: null,
            totalCents: t.totalCents,
            items: t.activeItems,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "cancel") {
        checkout = null;
        stats.checkoutOps++;
        return { ok: true, action: action,
          intents: [{ type: "shop-checkout",
            action: action, orderId: null,
            totalCents: t.totalCents,
            items: t.activeItems,
            atMs: num(raw.nowMs) }] };
      }
      return invalid("bad-action", action, raw.nowMs);
    }
    // orderOp: orders the op.
    function orderOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "list") {
        stats.orderOps++;
        return { ok: true, action: action,
          orders: clone(orders),
          intents: [{ type: "shop-order",
            action: action, orderId: null,
            state: null, orders: orders.length,
            atMs: num(raw.nowMs) }] };
      }
      var order = null;
      orders.forEach(function (o) {
        if (o.id === raw.orderId) order = o;
      });
      if (!order)
        return invalid("unknown-order", raw.orderId,
          raw.nowMs);
      if (action === "host-report") {
        var next = raw.state;
        var allowed = { placed: ["paid", "cancelled"],
          paid: ["shipped", "cancelled"],
          shipped: ["delivered"],
          delivered: ["returned"],
          cancelled: [], returned: [] };
        if (ORDER_STATES.indexOf(next) < 0 ||
            allowed[order.state].indexOf(next) < 0)
          return invalid("bad-transition",
            order.state + ">" + next, raw.nowMs);
        order.state = next;
        if (oneLine(raw.trackingRef, 128))
          order.trackingRef =
            oneLine(raw.trackingRef, 128);
        if (next === "delivered")
          order.deliveredMs = num(raw.nowMs);
      } else if (action === "cancel") {
        if (order.state !== "placed" &&
            order.state !== "paid")
          return invalid("not-cancellable",
            order.state, raw.nowMs);
        if (raw.confirm !== true)
          return invalid("confirm-required",
            order.id, raw.nowMs);
        order.state = "cancelled";
      } else if (action === "return-plan") {
        if (order.state !== "delivered")
          return invalid("not-delivered",
            order.state, raw.nowMs);
        var deadline = order.deliveredMs === null
          ? null : order.deliveredMs +
            settings.returnWindowDays * 86400000;
        if (deadline !== null &&
            num(raw.nowMs) !== null &&
            raw.nowMs > deadline)
          return invalid("return-window-closed",
            order.id, raw.nowMs);
        stats.orderOps++;
        return { ok: true, action: action,
          order: clone(order),
          plan: { orderId: order.id,
            deadlineMs: deadline,
            refundCents: order.totals.totalCents -
              order.totals.shippingCents,
            currency: order.totals.currency,
            lines: clone(order.lines) },
          intents: [{ type: "shop-order",
            action: action, orderId: order.id,
            state: order.state,
            orders: orders.length,
            atMs: num(raw.nowMs) }] };
      } else if (action === "reorder") {
        var added = 0, skipped = [];
        order.lines.forEach(function (l) {
          var p = findProduct(l.sku);
          if (!p || (p.stock !== null &&
              p.stock <= 0)) {
            skipped.push(l.sku); return;
          }
          var line = findLine(l.sku);
          if (line) line.qty = clamp(line.qty +
            l.qty, 1, MAX_QTY);
          else if (cart.length < MAX_CART)
            cart.push({ sku: l.sku, title: p.title,
              qty: l.qty, priceCents: p.priceCents,
              savedForLater: false });
          else { skipped.push(l.sku); return; }
          added++;
        });
        stats.orderOps++;
        return { ok: true, action: action,
          added: added, skipped: skipped,
          totals: totals(null, raw.nowMs),
          intents: [{ type: "shop-order",
            action: action, orderId: order.id,
            state: order.state,
            orders: orders.length,
            atMs: num(raw.nowMs) }] };
      } else {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.orderOps++;
      return { ok: true, action: action,
        order: clone(order),
        intents: [{ type: "shop-order",
          action: action, orderId: order.id,
          state: order.state, orders: orders.length,
          atMs: num(raw.nowMs) }] };
    }
    // exportShop: exports the shop.
    function exportShop(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "cart-text";
      var t = totals(raw.shippingMethod, raw.nowMs);
      var text;
      // csvCell: returns the csv cell.
      function csvCell(v) {
        v = String(v === null || v === undefined
          ? "" : v);
        return /[",\n]/.test(v)
          ? '"' + v.replace(/"/g, '""') + '"' : v;
      }
      if (format === "cart-text") {
        text = t.lines.map(function (l) {
          return l.qty + " x " + l.title + " (" +
            l.sku + ") " +
            money(l.lineCents, t.currency) +
            (l.savedForLater ? " [saved]" : "");
        }).join("\n") +
          (t.lines.length ? "\n" : "") +
          "Subtotal " + money(t.activeSubtotalCents,
            t.currency) + "\nDiscount -" +
          money(t.discountCents, t.currency) +
          "\nTax " + money(t.taxCents, t.currency) +
          "\nShipping " + money(t.shippingCents,
            t.currency) + "\nTotal " +
          t.totalDisplay + "\n";
      } else if (format === "cart-csv") {
        text = "sku,title,qty,unit_cents," +
          "line_cents,saved\n" + t.lines.map(
          function (l) {
            return [l.sku, l.title, l.qty,
              l.unitCents, l.lineCents,
              l.savedForLater ? 1 : 0]
              .map(csvCell).join(",");
          }).join("\n") + "\n";
      } else if (format === "json") {
        text = JSON.stringify({ totals: t,
          wishlist: wishlist, orders: orders },
          null, 2) + "\n";
      } else if (format === "orders-text") {
        text = orders.map(function (o) {
          return o.id + " " + o.state + " " +
            money(o.totals.totalCents,
              o.totals.currency) + " " +
            o.lines.length + " lines";
        }).join("\n") + (orders.length ? "\n" : "");
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "shop-export",
          format: format, items: t.activeItems,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    return {
      catalogOp: catalogOp, cartOp: cartOp,
      checkoutOp: checkoutOp, orderOp: orderOp,
      exportShop: exportShop,
      // view: builds the read-only view of the current state.
      // UI: shopping cart surface descriptor/view.
      view: function () {
        return { products: products.length,
          totals: totals(null, null),
          wishlist: wishlist.slice(),
          orders: clone(orders),
          checkoutPending: !!checkout,
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: shopping cart surface descriptor/view.
      descriptor: function () {
        var t = totals(null, null);
        return { kind: "panel", id: "shopping-cart",
          children: [{ kind: "col", children: [
            { kind: "label", label: t.activeItems +
              " items, " + t.totalDisplay + ", " +
              orders.length + " orders" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          products: clone(products),
          cart: clone(cart),
          wishlist: wishlist.slice(),
          orders: clone(orders),
          coupon: clone(coupon),
          // Pending checkout is metadata only:
          // no street lines were ever stored, and
          // it never restores as a placed order.
          checkoutPending: !!checkout,
          settings: clone(settings), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.products) ||
            snap.products.length > MAX_PRODUCTS ||
            !Array.isArray(snap.cart) ||
            snap.cart.length > MAX_CART ||
            !Array.isArray(snap.orders) ||
            snap.orders.length > MAX_ORDERS)
          return { ok: false, error: "bad-snapshot" };
        var nextProducts = [];
        for (var i = 0; i < snap.products.length; i++) {
          var p = checkProduct(snap.products[i]);
          if (!p) return { ok: false,
            error: "bad-snapshot" };
          nextProducts.push(p);
        }
        products = nextProducts;
        cart = snap.cart.filter(isObj).map(
          function (l) {
            return { sku: oneLine(l.sku, 64),
              title: oneLine(l.title, 200),
              qty: clamp(Math.floor(num(l.qty) || 1),
                1, MAX_QTY),
              priceCents: Math.max(0, Math.floor(
                num(l.priceCents) || 0)),
              savedForLater: !!l.savedForLater };
          }).filter(function (l) { return l.sku; });
        wishlist = Array.isArray(snap.wishlist)
          ? snap.wishlist.slice(0, MAX_WISH)
              .map(function (w) {
                return oneLine(w, 64);
              }).filter(Boolean) : [];
        orders = snap.orders.filter(isObj).map(
          function (o) {
            return { id: oneLine(o.id, 32) || "order",
              state: ORDER_STATES.indexOf(o.state) >= 0
                ? o.state : "placed",
              placedMs: num(o.placedMs),
              lines: Array.isArray(o.lines)
                ? clone(o.lines.slice(0, MAX_CART))
                : [],
              totals: isObj(o.totals)
                ? clone(o.totals) : {
                    totalCents: 0, shippingCents: 0,
                    currency: settings.currency },
              shipTo: isObj(o.shipTo) ? {
                city: oneLine(o.shipTo.city, 100),
                postalCode: oneLine(
                  o.shipTo.postalCode, 20),
                country: oneLine(o.shipTo.country,
                  2) } : null,
              paymentMethodRef: oneLine(
                o.paymentMethodRef, 128) || null,
              trackingRef: oneLine(o.trackingRef,
                128) || null,
              deliveredMs: num(o.deliveredMs) };
          });
        coupon = isObj(snap.coupon) &&
          oneLine(snap.coupon.code, 40)
          ? clone(snap.coupon) : null;
        checkout = null;
        if (isObj(snap.settings)) {
          settings.currency =
            /^[A-Z]{3}$/.test(snap.settings.currency
              || "") ? snap.settings.currency : "USD";
          settings.taxPermille = clamp(Math.floor(
            num(snap.settings.taxPermille) || 0),
            0, 400);
        }
        seq = Math.max(0, Math.floor(num(snap.seq)
          || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, products: products.length,
          cartLines: cart.length,
          orders: orders.length,
          needsHostCheck: !!snap.checkoutPending };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        if (typeof fn !== "function")
          return function () {};
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      }
    };
  }
  return { createShoppingCart: createShoppingCart };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ShoppingCart;
if (typeof globalThis !== "undefined")
  globalThis.ShoppingCart = ShoppingCart;
