// Design fixture, written by hand: see ../README.md.
const $ = (id) => document.getElementById(id);
const money = (n) => "$" + n.toFixed(2);
let tipPercent = 18;
let roundUp = false;

function show() {
  const bill = parseFloat($("bill").value.replace(",", ".")) || 0; // "48,60" is a number too
  const people = Math.max(1, parseInt($("people").value, 10) || 1);
  const tip = (bill * tipPercent) / 100;
  const each = (bill + tip) / people;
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
  $("people").value = Math.max(1, (parseInt($("people").value, 10) || 1) + by);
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
  $("message").textContent = `${$("people").value} people, ${$("each").textContent} each.`;
});
show();
