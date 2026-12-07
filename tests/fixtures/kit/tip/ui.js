// Design fixture, written by hand: see ../README.md.
const $ = (id) => document.getElementById(id);
const money = (n) => "$" + n.toFixed(2);
let tipPercent = 18;
let roundUp = false;

/** The bill as a number. "48,60" is 48.60 (a decimal comma); "1,250.00" and "1,250" are 1250 (thousands). */
function readBill() {
  // a currency sign or word before or after the amount is dropped: "$48.60", "48.60 €", "48.60 USD"
  // (a minus sign stays, and the check below then refuses it: a bill is never negative)
  const text = $("bill").value.replace(/^[^\d.,-]+|[^\d.,-]+$/g, "");
  const decimalComma = !text.includes(".") && /,\d{1,2}$/.test(text);
  const plain = decimalComma ? text.replace(",", ".") : text.replace(/,/g, "");
  // digits with at most one dot, and nothing else: "1e999" is not an amount, though parseFloat would take it
  const amount = /^\d*\.?\d*$/.test(plain) ? parseFloat(plain) || 0 : 0;
  // hundreds of digits are no amount either: they would overflow in the sums, or be written as "1e+21"
  return amount < 1e12 ? amount : 0;
}
/** How many people share the bill: a whole number from 1 to 999. */
const readPeople = () => Math.min(999, Math.max(1, parseInt($("people").value, 10) || 1));

function show() {
  const bill = readBill();
  const tip = (bill * tipPercent) / 100;
  const each = (bill + tip) / readPeople();
  $("bill-line").textContent = money(bill);
  $("tip").textContent = money(tip);
  $("total").textContent = money(bill + tip);
  $("each").textContent = money(roundUp ? Math.ceil(each) : each);
}

/** One tip for the chips and the slider: the chip with that number is the picked one, if there is one. */
function setTip(percent) {
  tipPercent = percent;
  document
    .querySelectorAll(".chip")
    .forEach((c) => c.setAttribute("aria-pressed", String(Number(c.dataset.tip) === percent)));
  $("custom").value = String(percent);
  $("custom-value").textContent = percent + "%";
  show();
}
document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => setTip(Number(chip.dataset.tip)));
});
$("custom").addEventListener("input", () => setTip(Number($("custom").value)));
const step = (by) => {
  $("people").value = Math.min(999, Math.max(1, readPeople() + by));
  show();
};
$("fewer").addEventListener("click", () => step(-1));
$("more").addEventListener("click", () => step(1));
const setRound = (on) => {
  roundUp = on;
  $("exact").setAttribute("aria-pressed", String(!on));
  $("round").setAttribute("aria-pressed", String(on));
  show();
};
$("exact").addEventListener("click", () => setRound(false));
$("round").addEventListener("click", () => setRound(true));
$("bill").addEventListener("input", show);
$("people").addEventListener("input", show);
$("reset").addEventListener("click", () => {
  $("bill").value = "";
  $("people").value = "1";
  $("message").textContent = "";
  roundUp = false;
  $("exact").setAttribute("aria-pressed", "true");
  $("round").setAttribute("aria-pressed", "false");
  setTip(18);
});
// (a sealed frame has no clipboard, so this says the split in words instead of claiming to copy it)
$("copy").addEventListener("click", () => {
  const people = readPeople();
  $("people").value = people; // what the sums used, whatever was typed
  const who = people === 1 ? "1 person" : `${people} people`;
  $("message").textContent = `${who}, ${$("each").textContent} each.`;
});
show();
