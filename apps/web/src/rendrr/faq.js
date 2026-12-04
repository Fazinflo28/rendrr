// The mock's accordion, shared by every FAQ (Pricing, Billing, Earn, Creator program): an answer slides open with
// its height and fades in, one answer open at a time per list, and slides shut. Put onClick=${faqClick} on the list
// (.faq or .faq2); each <details> holds a <summary> and a <div class="acc-b"> around the answer.
function accOpen(d) {
  const b = d.querySelector(".acc-b"); const grp = d.closest(".faq,.faq2");
  if (grp) grp.querySelectorAll("details.is-open").forEach((x) => x !== d && accClose(x));
  if (d._a) { d._a.onfinish = null; d._a.cancel(); }
  d.open = true; d.classList.add("is-open");
  if (!b) return;
  const h = b.scrollHeight;
  d._a = b.animate([{ height: "0px", opacity: 0, transform: "translateY(-6px)" }, { height: h + "px", opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.16,1,.3,1)" });
  d._a.onfinish = () => { d._a = null; };
}
function accClose(d) {
  const b = d.querySelector(".acc-b");
  if (d._a) { d._a.onfinish = null; d._a.cancel(); }
  d.classList.remove("is-open");
  if (!b) { d.open = false; return; }
  const h = b.scrollHeight;
  d._a = b.animate([{ height: h + "px", opacity: 1 }, { height: "0px", opacity: 0 }], { duration: 300, easing: "cubic-bezier(.4,0,.2,1)" });
  d._a.onfinish = () => { d.open = false; d._a = null; };
}
export function faqClick(e) {
  const s = e.target.closest("summary"); if (!s || !e.currentTarget.contains(s)) return;
  const d = s.parentElement; e.preventDefault();
  if (!d.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) { d.open = !d.open; d.classList.toggle("is-open", d.open); if (d.open) d.closest(".faq,.faq2")?.querySelectorAll("details[open]").forEach((x) => { if (x !== d) { x.open = false; x.classList.remove("is-open"); } }); return; }
  d.classList.contains("is-open") ? accClose(d) : accOpen(d);
}
