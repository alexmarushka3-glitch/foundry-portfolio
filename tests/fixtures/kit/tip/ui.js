// Design fixture, written by hand: see ../README.md.
const $ = (id) => document.getElementById(id);
const money = (n) => "$" + n.toFixed(2);
let tipPercent = 18;

function show() {
  const bill = parseFloat($("bill").value) || 0;
  const people = Math.max(1, parseInt($("people").value, 10) || 1);
  const tip = (bill * tipPercent) / 100;
  $("tip").textContent = money(tip);
  $("total").textContent = money(bill + tip);
  $("each").textContent = money((bill + tip) / people);
}

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    tipPercent = Number(chip.dataset.tip);
    document
      .querySelectorAll(".chip")
      .forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
    show();
  });
});
const step = (by) => {
  $("people").value = Math.max(1, (parseInt($("people").value, 10) || 1) + by);
  show();
};
$("fewer").addEventListener("click", () => step(-1));
$("more").addEventListener("click", () => step(1));
$("bill").addEventListener("input", show);
$("people").addEventListener("input", show);
$("reset").addEventListener("click", () => {
  $("bill").value = "";
  $("people").value = "1";
  $("message").textContent = "";
  show();
});
$("copy").addEventListener("click", () => {
  $("message").textContent = `Copied: ${$("people").value} people, ${$("each").textContent} each.`;
});
show();
