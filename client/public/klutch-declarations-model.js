/* Klutch declarations model. Browser-only, dependency-free, and safe to inline.
 * Source: owner-supplied two-page Klutch December model and rebuild notes.
 * Geometry: Letter 612 x 792 pt = 816 x 1056 CSS px (4/3 px per pt).
 * Horizontal insets: 54 pt = 72 px; content: 504 pt = 672 px.
 * Identity columns: 258/246 pt = 344/328 px, with NO gap.
 * Coverage columns: 252/252 pt = 336/336 px, with NO gap.
 * Top inset remains 36 pt = 48 px. Logo left: 385.5 pt = 514 px.
 * Footer rule remains 759 pt = 1012 px; footer uses 7.5 pt = 10 px.
 * The host already embeds Source Sans 3 under the font-family name "SS".
 * Data is text, never HTML. footer also accepts the legacy <div class="foot">
 * wrapper; only that outer wrapper is removed and its contents remain escaped.
 * Optional helpers: ld(date), money(number), vehicleLabel(vehicle, index).
 * Money/date helper output is escaped too. No DOM, database, issuance, or I/O.
 * Empty fields remain printable and are described in miss. Unsupported inputs
 * return empty html plus an actionable miss instead of silently dropping data.
 */
(function (root) {
  "use strict";

  var DEFAULT_FOOTER = "Klutch Risk Retention Group  |  424 Church Street, Suite 800, Nashville, Tennessee 37219";
  // Owner-requested Florida wording, not a blanket statement for other states.
  // Compliance confirmation is handled by the caller, not printed on the DEC.
  var FL_FRAUD = "Any person who knowingly and with intent to injure, defraud, or deceive any insurer files a statement of claim or an application containing any false, incomplete, or misleading information is guilty of a felony of the third degree. Section 817.234, Florida Statutes.";
  var FL_LAW = "Liability limits are stated under the Florida Financial Responsibility Law, Chapter 324, Florida Statutes. Personal injury protection is provided under the Florida Motor Vehicle No-Fault Law, sections 627.730 through 627.7405, Florida Statutes. Uninsured motorist coverage is governed by section 627.727, Florida Statutes.";
  var FL_FORMS = "Klutch Risk Retention Group Florida personal auto policy, with endorsements as issued.";
  var DOCUMENTS = "These declarations summarize your coverage. Refer to your policy for complete terms, conditions, limits, and exclusions. For policy documents or to report a claim, email claims@klutchinsurance.com.";
  var CANCELLATION = "This policy may be cancelled or nonrenewed as provided in the policy and by applicable law.";
  var FINE_PRINT = "Coverage applies to the vehicle(s) listed in these declarations during the applicable policy period, subject to the terms of the lessor’s agreement and the policy’s terms and conditions.";
  var ORDER = ["bodily injury liability", "property damage liability", "personal injury protection", "uninsured motorist bodily injury", "underinsured motorist bodily injury", "uninsured motorist property damage", "comprehensive", "collision"];
  var CSS = [
    ".dec-model-sheet{width:816px;height:1056px;position:relative;background:#fff;box-sizing:border-box;overflow:hidden;margin:0 auto 18px}",
    ".dec-model,.dec-model *{box-sizing:border-box;margin:0;padding:0}",
    ".dec-model{font-family:\"SS\",\"Source Sans 3\",Arial,sans-serif;color:#1a1a1a;font-size:12.5px;line-height:1.4;padding:48px 72px 0;overflow-wrap:anywhere}",
    ".dec-model .model-top{display:flex;justify-content:space-between;align-items:flex-start}",
    ".dec-model .model-company{font-size:12px;line-height:1.5;width:230px;flex:0 0 230px}",
    ".dec-model .model-company img{height:54px;display:block;margin-bottom:10px;max-width:230px;object-fit:contain;object-position:left center}",
    ".dec-model .model-logo-space{height:64px}",
    ".dec-model .model-policy-number{font-size:12px;font-weight:700;margin-top:24px}",
    ".dec-model h1{font-size:23px;line-height:1.4;font-weight:600;margin-top:2px;letter-spacing:-.2px;color:#1a1a1a}",
    ".dec-model .model-term{margin-top:12px}",
    ".dec-model .model-two{display:flex;margin-top:18px;gap:0}",
    ".dec-model .model-two>div:first-child{width:344px;flex:0 0 344px;min-width:0}",
    ".dec-model .model-two>div:last-child{width:328px;flex:0 0 328px;min-width:0}",
    ".dec-model h2{font-size:15px;line-height:1.4;font-weight:700;margin-bottom:6px;color:#1a1a1a}",
    ".dec-model h3{font-size:12.5px;line-height:1.4;font-weight:700}",
    ".dec-model .model-garaging,.dec-model .model-vehicle+.model-vehicle{margin-top:8px}",
    ".dec-model .model-section{margin-top:16px}",
    ".dec-model .model-subtitle{margin-bottom:8px}",
    ".dec-model .model-row{display:flex;gap:0;padding:5px 0;border-bottom:1px solid #dcdcdc}",
    ".dec-model .model-row>div{width:336px;flex:0 0 336px;min-width:0}",
    ".dec-model .model-label{font-weight:700;display:block}",
    ".dec-model .model-total{border-bottom:1.5px solid #bdbdbd}",
    ".dec-model .model-total-amount{font-size:16px;line-height:1.2;font-weight:700}",
    ".dec-model-sheet.model-multiple .model-page1 .model-row,.dec-model-sheet.model-dense .model-page1 .model-row{padding:1px 0;line-height:1.2}",
    ".dec-model .model-p2-header{margin-left:auto;max-width:672px;width:max-content;font-size:12px;line-height:1.4;font-weight:700}",
    ".dec-model .model-p2-header .model-insured{font-weight:400}",
    ".dec-model .model-p2-section{margin-top:17.333333px}",
    ".dec-model .model-lessor{margin-top:24px}",
    ".dec-model .model-lessor .model-two{margin-top:4px}",
    ".dec-model .model-fine{font-size:11.5px;line-height:1.4}",
    ".dec-model .model-fine-print{margin-top:24px;font-size:9px;line-height:1.5;color:#777}",
    ".dec-model-sheet.model-multiple .model-page2 .model-fine-print{margin-top:12px}",
    ".dec-model .model-continuation{font-size:11px;line-height:1.4;margin-top:4px}",
    ".dec-model>.model-footer{position:absolute;left:72px;right:72px;top:1012px;border-top:1px solid #d8d8d8;padding-top:7px;font-size:10px;line-height:14px;color:#666;text-align:center;font-family:\"SS\",\"Source Sans 3\",Arial,sans-serif}",
    "@media print{.dec-model-sheet{box-shadow:none;margin:0;page-break-after:always;break-after:page}.dec-model-sheet:last-child{page-break-after:auto;break-after:auto}}"
  ].join("\n");

  function text(value) { return value == null ? "" : String(value).trim(); }
  function escape(value) {
    return text(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function lines(value) {
    return (Array.isArray(value) ? value.map(text).join("\n") : text(value)).split(/\r?\n/).map(escape).join("<br>");
  }
  function key(value) { return text(value).replace(/\s*\*\s*$/, "").toLowerCase(); }
  function cents(value) {
    if (value === "" || value == null || typeof value === "boolean") return null;
    var s = typeof value === "number" ? String(value) : text(value).replace(/^\$/, "").replace(/,/g, "");
    if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return null;
    var n = Number(s);
    return Number.isFinite(n) && n <= 1000000000 ? Math.round(n * 100) : null;
  }
  function address(value) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return [text(value.address || value.street), text(value.city)].filter(Boolean).join("\n");
    }
    return Array.isArray(value) ? value.map(text).filter(Boolean).join("\n") : text(value);
  }
  function isInactive(value) { return /^(rejected|not included|waived|not applicable)$/i.test(text(value)); }
  function render(input, helpers) {
    var d = input || {}, h = helpers || {}, miss = [], vehicles = d.vehicles;
    function need(value, label) { if (!text(value)) miss.push(label); return text(value); }
    function money(value, decimals) {
      if (value == null) return "";
      var n = value / 100;
      if (typeof h.money === "function") return escape(h.money(n));
      return "$" + n.toLocaleString("en-US", { minimumFractionDigits: decimals == null ? 2 : decimals, maximumFractionDigits: decimals == null ? 2 : decimals });
    }
    function date(value) {
      var s = text(value);
      if (!s) return "";
      if (typeof h.ld === "function") return escape(h.ld(s));
      var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
      if (!match) return escape(s);
      var yy = Number(match[1]), mm = Number(match[2]), dd = Number(match[3]);
      var dt = new Date(Date.UTC(yy, mm - 1, dd));
      if (dt.getUTCFullYear() !== yy || dt.getUTCMonth() !== mm - 1 || dt.getUTCDate() !== dd) {
        miss.push("valid date: " + s); return escape(s);
      }
      return dt.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
    }
    function vehicleLabel(v, index) {
      if (typeof h.vehicleLabel === "function") return text(h.vehicleLabel(v, index));
      return text(v.vehicle).replace(/^\d{4}\s+\S+\s+/, "") || "Vehicle " + (index + 1);
    }
    function unsupported(reason) { return { html: "", miss: [reason] }; }
    if (!Array.isArray(vehicles) || vehicles.length < 1 || vehicles.length > 10) {
      return unsupported("Declarations model supports one to ten vehicles; no vehicle was omitted. Supply a supported vehicle schedule.");
    }
    if (vehicles.some(function (v) { return !v || typeof v !== "object" || !Array.isArray(v.coverages); })) {
      return unsupported("Each vehicle must supply a coverages array; no vehicle was omitted.");
    }
    // Fixed-page safety limits are deliberate, not CSS clipping. The source has
    // seven rows; extra or unusually long schedules need a separate layout.
    var scheduleLimit = vehicles.length > 1 ? 8 : 11;
    var union = [];
    vehicles.forEach(function (v) {
      v.coverages.forEach(function (c) { if (union.indexOf(key(c && c.label)) < 0) union.push(key(c && c.label)); });
    });
    if (union.length > scheduleLimit) return unsupported("Coverage schedule exceeds the fixed-page model capacity; use a separate continuation layout. No coverage was omitted.");
    var strings = [d.member, d.address, d.city, d.policyNumber, d.dateIssued, d.effectiveOn, d.expiresOn, d.transactionType, d.termMonths];
    vehicles.forEach(function (v) {
      strings.push(v.vehicle, v.vin, v.bodyStyle);
      v.coverages.forEach(function (c) { strings.push(c && c.label); });
    });
    if (strings.some(function (s) { return text(s).length > 100 || /\r?\n/.test(text(s)); })) return unsupported("An identity or coverage label exceeds the fixed-page model capacity; shorten the field or use a separate continuation layout. No vehicle was omitted.");
    if (vehicles.some(function (v) { return v.coverages.some(function (c) { return !c || typeof c !== "object"; }); })) return unsupported("Every coverage must be a coverage object; no coverage was omitted.");
    if (vehicles.some(function (v) { return v.coverages.some(function (c) {
      var limitLines = Array.isArray(c.limit) ? c.limit.map(text) : text(c.limit).replace(/\s+\/\s+/g, "\n").split(/\r?\n/);
      return limitLines.length > 2 || limitLines.join(" ").length > 140 || text(c.deductible).length > 35;
    }); })) return unsupported("A coverage limit exceeds the fixed-page model capacity; use a separate continuation layout. No coverage was omitted.");
    if (vehicles.some(function (v) {
      var seen = [];
      return v.coverages.some(function (c) { var k = key(c.label), duplicate = seen.indexOf(k) >= 0; seen.push(k); return duplicate; });
    })) return unsupported("Duplicate coverage labels cannot be merged safely; supply one row per vehicle coverage. No coverage was omitted.");

    need(d.policyNumber, "policy number"); need(d.member, "named insured"); need(d.address, "street address"); need(d.city, "city / state / ZIP");
    need(d.dateIssued, "date issued"); need(d.effectiveOn, "effective date"); need(d.expiresOn, "expiration date");
    need(d.transactionType, "transaction"); need(d.termMonths, "policy term");
    var garage = address(d.garagingAddress); need(garage, "garaging address");
    var lessor = d.lessor && typeof d.lessor === "object" ? d.lessor : { name: d.lessor };
    var lessorAddress = address(lessor); need(lessor.name, "vehicle lessor"); need(lessorAddress, "lessor address");
    var operators = "";
    if (typeof d.operators === "string") operators = text(d.operators);
    else if (Array.isArray(d.operators)) {
      var named = text(d.member), additional = [], namedEntry = "";
      d.operators.forEach(function (op) {
        var name = typeof op === "string" ? text(op) : text(op && op.name);
        var role = typeof op === "object" && op ? text(op.role) : "";
        if (name === named) namedEntry = name + ", " + (role || "named insured");
        else if (name) additional.push(name + (role ? ", " + role : ""));
        else miss.push("listed operator name");
      });
      operators = namedEntry ? namedEntry + (additional.length ? ". " + additional.join(". ") + "." : ". No additional operators.") : additional.join(". ") + (additional.length ? "." : "");
    }
    need(operators, "listed operators");
    var state = text(d.state || d.garagingState).toUpperCase();
    if (!state) state = (/^([A-Z]{2})[-\s]/.exec(text(d.policyNumber)) || [])[1] || "";
    var isFlorida = state === "FL";
    var forms = d.policyForms == null ? (isFlorida ? FL_FORMS : "") : (Array.isArray(d.policyForms) ? d.policyForms.map(text).join("\n") : text(d.policyForms));
    need(forms, "policy forms");
    var other = d.otherCoverages;
    if (other == null) other = isFlorida ? [
      { label: "PIP death benefit", limit: d.pipDeathBenefit == null ? "See policy" : text(d.pipDeathBenefit) },
      { label: "Medical payments", limit: "Not included" },
      { label: "Rental reimbursement", limit: "Not included" },
      { label: "Towing and labor", limit: "Not included" }
    ] : [];
    if (!Array.isArray(other) && other && typeof other === "object") other = Object.keys(other).map(function (label) { return { label: label, limit: other[label] }; });
    if (!Array.isArray(other)) return unsupported("Other coverages must be rows or a label/value object; no coverage was omitted.");
    if (other.length > 4) return unsupported("Other coverages exceed the fixed-page model capacity; use a separate continuation layout. No coverage was omitted.");
    if (other.some(function (c) { return !c || text(c.label).length > 70 || text(c.limit == null ? c.value : c.limit).length > 150; })) return unsupported("An other-coverage row exceeds the fixed-page model capacity; use a separate continuation layout. No coverage was omitted.");
    var fraud = d.fraudWarning == null ? (isFlorida ? FL_FRAUD : "") : text(d.fraudWarning);
    var cancellation = d.cancellation == null ? (isFlorida ? "This policy may be cancelled or nonrenewed as provided in the policy and in section 627.728, Florida Statutes." : CANCELLATION) : text(d.cancellation);
    var floridaLaw = isFlorida ? (d.floridaLaw == null ? FL_LAW : text(d.floridaLaw)) : "";
    var documents = d.policyDocuments == null ? DOCUMENTS : text(d.policyDocuments);
    var premiumText = d.premiumStatement == null ? (vehicles.length > 2 ? "The total premium is the sum of the coverage premiums shown on the coverage pages. No policy fees, taxes, surcharges or discounts apply." : "The total premium is the sum of the coverage premiums shown on the first page. No policy fees, taxes, surcharges or discounts apply.") : text(d.premiumStatement);
    if (!isFlorida && d.fraudWarning == null) miss.push("state-specific fraud warning, if applicable");
    var prose = [garage, lessorAddress, operators, forms, fraud, cancellation, documents, premiumText, floridaLaw];
    if (prose.some(function (s) { return text(s).length > 400 || text(s).split(/\r?\n/).length > 3; }) || text(forms).length > 200 || text(operators).length > 200 || garage.length > 150 || lessorAddress.length > 150 || garage.split(/\n/).length > 3 || lessorAddress.split(/\n/).length > 3) return unsupported("Policy information exceeds the fixed-page model capacity; use a separate continuation layout. No text was omitted.");

    var totals = vehicles.map(function (v, index) {
      var prefix = "Vehicle " + (index + 1) + ": ";
      need(v.vehicle, prefix + "year, make, model"); need(v.vin, prefix + "VIN");
      if (!v.coverages.length) miss.push(prefix + "coverages");
      var sum = 0, found = false, complete = true;
      v.coverages.forEach(function (c) {
        var label = need(c.label, prefix + "coverage label"), amount = cents(c.premium);
        if (!text(c.limit) && !Array.isArray(c.limit)) miss.push(prefix + label + " limit");
        if (/^(comprehensive|collision)$/.test(key(label)) && !isInactive(c.limit)) need(c.deductible, prefix + label + " deductible");
        if (amount != null) { sum += amount; found = true; }
        else if (text(c.premium) || !isInactive(Array.isArray(c.limit) ? c.limit.join(" ") : c.limit)) { miss.push(prefix + label + " premium"); complete = false; }
      });
      var supplied = cents(v.totalPremium);
      if (text(v.totalPremium) && supplied == null) miss.push(prefix + "valid total premium");
      if (found && complete && supplied != null && supplied !== sum) miss.push(prefix + "total premium does not match coverage premiums");
      if (found && complete) return sum;
      if (supplied != null) return supplied;
      if (!found || !complete) { miss.push(prefix + "total premium"); return null; }
      return sum;
    });
    var overall = totals.every(function (n) { return n != null; }) ? totals.reduce(function (sum, n) { return sum + n; }, 0) : null;
    if (overall == null) miss.push("combined total premium");
    var footer = text(d.footer) || DEFAULT_FOOTER;
    var legacyFooter = /^<div\s+class=["']foot["']\s*>([\s\S]*)<\/div>$/i.exec(footer);
    if (legacyFooter) footer = legacyFooter[1];
    if (footer.length > 180 || /\r?\n/.test(footer)) return unsupported("Footer exceeds the fixed-page model capacity; shorten the footer. No text was omitted.");
    var differingLimits = vehicles.length === 2 && union.some(function (k) {
      var values = vehicles.map(function (v) { var c = v.coverages.filter(function (row) { return key(row.label) === k; })[0]; return c ? JSON.stringify([c.limit, c.deductible]) : ""; });
      return values[0] !== values[1];
    });
    function foot() { return '<div class="model-footer">' + escape(footer) + "</div>"; }
    function sheet(body, page, group) { return '<div class="sheet dec-model-sheet' + (vehicles.length > 2 ? ' model-multiple' : vehicles.length === 2 && (union.length > 7 || differingLimits) ? ' model-dense' : '') + '" data-model-page="' + page + '" data-vehicle-group="' + group + '">' + body + "</div>"; }
    function section(title, content, extra) { return '<div class="model-p2-section ' + (extra || "") + '"><h2>' + escape(title) + "</h2>" + content + "</div>"; }
    function row(label, value, extra) { return '<div class="model-row ' + (extra || "") + '"><div><b class="model-label">' + escape(label) + "</b></div><div>" + value + "</div></div>"; }
    function vehicleIdentity(v, index) {
      // Latest owner direction omits use / stated-value metadata. Stored
      // coverage limits remain authoritative and are never rewritten here.
      var details = [text(v.bodyStyle)].filter(Boolean).map(escape);
      return '<div class="model-vehicle" data-vehicle-index="' + index + '" data-vehicle-id="' + escape(v.id) + '">' + escape(v.vehicle) + "<br>" + escape(v.vin) + (details.length ? "<br>" + details.join(" | ") : "") + "</div>";
    }
    function coverageLimit(c) {
      var value = Array.isArray(c.limit) ? lines(c.limit) : lines(text(c.limit).replace(/\s+\/\s+/g, "\n"));
      if (text(c.deductible) && !isInactive(c.limit)) {
        var dd = cents(c.deductible), deductible = dd == null ? escape(c.deductible) : money(dd, dd % 100 === 0 ? 0 : 2);
        value = deductible + " deductible." + (value ? " " + value : "");
      }
      return value;
    }
    function printPremium(c) {
      return !!c && cents(c.premium) != null && !(cents(c.premium) === 0 && isInactive(c.limit));
    }
    var pages = [], groupCount = Math.ceil(vehicles.length / 2);
    for (var g = 0; g < groupCount; g++) {
      var start = g * 2, group = vehicles.slice(start, start + 2), multi = vehicles.length > 2, pair = group.length > 1;
      var continuation = multi ? '<div class="model-continuation">Vehicle schedule ' + (g + 1) + " of " + groupCount + " — vehicles " + (start + 1) + (pair ? "–" + (start + 2) : "") + " of " + vehicles.length + "</div>" : "";
      var groupKeys = [];
      group.forEach(function (v) { v.coverages.forEach(function (c) { if (groupKeys.indexOf(key(c.label)) < 0) groupKeys.push(key(c.label)); }); });
      groupKeys.sort(function (a, b) { var ai = ORDER.indexOf(a), bi = ORDER.indexOf(b); return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi); });
      var coverageHtml = groupKeys.map(function (k) {
        var cs = group.map(function (v) { return v.coverages.filter(function (c) { return key(c.label) === k; })[0]; });
        var first = cs.filter(Boolean)[0], anyPremium = cs.some(printPremium);
        var label = text(first.label).replace(/\s*\*\s*$/, "") + (anyPremium ? " *" : "");
        var premiums = cs.map(function (c, i) {
          if (!printPremium(c)) return "";
          return '<div class="model-coverage-premium">' + (pair ? escape(vehicleLabel(group[i], start + i)) + " premium: " : "Premium: ") + money(cents(c.premium)) + "</div>";
        }).join("");
        var limits = cs.map(function (c) { return c ? coverageLimit(c) : ""; });
        var same = limits.every(function (lim) { return lim === limits[0]; });
        var right = same ? limits[0] : limits.map(function (lim, i) { return '<div class="model-vehicle-limit">' + escape(vehicleLabel(group[i], start + i)) + ": " + (lim || "Not shown") + "</div>"; }).join("");
        return '<div class="model-row"><div><b class="model-label">' + escape(label) + "</b>" + premiums + "</div><div>" + right + "</div></div>";
      }).join("");
      var groupTotals = totals.slice(start, start + group.length);
      var subtotal = groupTotals.every(function (n) { return n != null; }) ? groupTotals.reduce(function (sum, n) { return sum + n; }, 0) : null;
      var totalDetails = pair ? group.map(function (v, i) { return "<div>" + escape(vehicleLabel(v, start + i)) + ": " + money(groupTotals[i]) + "</div>"; }).join("") : "";
      var totalRight = '<b class="model-total-amount">' + money(subtotal) + "</b>";
      var totalLabel = multi ? "Subtotal for vehicles on this page" : pair ? "Total premium for policy period, all vehicles" : "Total premium for policy period";
      var totalHtml = '<div class="model-row model-total"><div><b class="model-label">' + escape(totalLabel) + "</b>" + totalDetails + "</div><div>" + totalRight + "</div></div>";
      if (multi && g === groupCount - 1) totalHtml += row("Total premium for policy period, all vehicles", '<b class="model-total-amount">' + money(overall) + "</b>", "model-total model-policy-total");
      var premiumSummary = (multi && g < groupCount - 1 ? "Premium for vehicles on this page: " : "Total premium for policy period: ") + money(multi && g < groupCount - 1 ? subtotal : overall);
      if (pair) premiumSummary += " (" + group.map(function (v, i) { return escape(vehicleLabel(v, start + i)) + " " + money(groupTotals[i]); }).join("; ") + ")";
      premiumSummary += ".";
      var p1 = '<div class="dec-model model-page1"><div class="model-top"><div></div><div class="model-company">' + (text(d.logo) ? '<img src="' + escape(/^(?:https?:\/\/|data:image\/(?:png|jpeg|jpg|gif|webp|svg\+xml);|\/|\.\/)/i.test(text(d.logo)) ? d.logo : "") + '" alt="Klutch Risk Retention Group">' : '<div class="model-logo-space"></div>') + '<b>Klutch Risk Retention Group</b><br>NAIC 17966<br>424 Church Street, Suite 800<br>Nashville, Tennessee 37219<br>claims@klutchinsurance.com</div></div><div class="model-policy-number">Policy number ' + escape(d.policyNumber) + " | Date issued " + date(d.dateIssued) + '</div><h1>Auto insurance policy declarations</h1><div class="model-term">Your coverage begins on ' + date(d.effectiveOn) + " at 12:01am. It expires on " + date(d.expiresOn) + " at 12:01am.</div>" + continuation + '<div class="model-two"><div><h2>Named insured</h2>' + escape(d.member) + "<br>" + escape(d.address) + "<br>" + escape(d.city) + '<div class="model-garaging"><h3>Garaging address</h3>' + lines(garage) + '</div></div><div><h2>Vehicles</h2>' + group.map(function (v, i) { return vehicleIdentity(v, start + i); }).join("") + '</div></div><div class="model-section"><h2>Coverage premiums, limits and deductibles</h2><div class="model-subtitle">The following coverages apply to the ' + (pair ? "vehicles" : "vehicle") + " shown unless otherwise noted.</div>" + coverageHtml + totalHtml + "</div>" + foot() + "</div>";
      var lessorVehicles = group.map(function (v) { return '<div class="model-vehicle">' + escape(v.vehicle) + "<br>" + escape(v.vin) + "</div>"; }).join("");
      var p2 = '<div class="dec-model model-page2"><div class="model-top"><div></div><div class="model-p2-header">Policy number ' + escape(d.policyNumber) + '<br><span class="model-insured">' + escape(d.member) + "</span></div></div>" + section("Vehicle lessor", continuation + '<div class="model-two"><div>' + lessorVehicles + "</div><div>" + escape(lessor.name) + "<br>" + lines(lessorAddress) + "</div></div>", "model-lessor") + section("Policy information", row("Transaction", escape(d.transactionType)) + row("Policy term", escape(d.termMonths) + (text(d.termMonths) ? " months" : "")) + row("Listed operators", lines(operators))) + (other.length ? section("Other coverages", other.map(function (c) { need(c && c.label, "other coverage label"); var value = c && (c.limit == null ? c.value : c.limit); need(value, text(c && c.label) + " other coverage limit"); return row(c && c.label, lines(value)); }).join("")) : "") + section("Policy forms", '<div class="model-fine">' + lines(forms) + "</div>") + section("Premium", '<div class="model-fine"><b>' + premiumSummary + "</b> " + lines(premiumText) + "</div>") + (floridaLaw ? section("Florida law", '<div class="model-fine">' + lines(floridaLaw) + "</div>") : "") + section("Cancellation", '<div class="model-fine">' + lines(cancellation) + "</div>") + (fraud ? section("Fraud warning", '<div class="model-fine">' + lines(fraud) + "</div>") : "") + section("Policy Documents", '<div class="model-fine">' + lines(documents) + "</div>") + '<div class="model-fine-print">' + escape(FINE_PRINT) + "</div>" + foot() + "</div>";
      pages.push(sheet(p1, g * 2 + 1, g + 1), sheet(p2, g * 2 + 2, g + 1));
    }
    return { html: '<style data-klutch-declarations-model="true">' + CSS + "</style>" + pages.join(""), miss: miss.filter(function (label, index) { return miss.indexOf(label) === index; }) };
  }
  root.KlutchDeclarationModel = Object.freeze({ render: render, css: CSS });
})(window);
