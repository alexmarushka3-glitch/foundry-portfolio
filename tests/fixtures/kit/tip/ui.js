// Design fixture, written by hand: see ../README.md.
const $ = (id) => document.getElementById(id);
const money = (n) => "$" + n.toFixed(2);
let tipPercent = 18;
let roundUp = false;

function show() {
  const bill = parseFloat($("bill").value) || 0;
  const people = Math.max(1, parseInt($("people").value, 10) || 1);
  const tip = (bill * tipPercent) / 100;
  const each = (bill + tip) / people;
  $("tip").textContent = money(tip);
  $("total").textContent = money(bill + tip);
  $("each").textContent = money(roundUp ? Math.ceil(each) : each);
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
  setRound(false);
});
$("copy").addEventListener("click", () => {
  $("message").textContent = `Copied: ${$("people").value} people, ${$("each").textContent} each.`;
});
show();
