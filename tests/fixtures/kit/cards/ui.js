// Design fixture, written by hand: see ../README.md.
const cards = [
  { front: "What does the mitochondrion do?", back: "It makes most of the cell's energy (ATP)." },
  { front: "Capital of Australia", back: "Canberra" },
  { front: "7 x 8", back: "56" },
];
let at = 0;
let flipped = false;
const known = new Set();
const $ = (id) => document.getElementById(id);

function show() {
  const index = at % cards.length;
  $("prompt").textContent = cards[index].front;
  // The answer is written only when the card turns to show it (see the flip button). Writing it here would
  // show the next card's answer for a moment while this card is still turning back.
  $("flip-card").classList.toggle("flipped", flipped);
  $("flip").textContent = flipped ? "Show question" : "Show answer";
  $("position").textContent = `Card ${index + 1} of ${cards.length}`;
  $("known").textContent = `${known.size} known`;
  $("deck").max = cards.length;
  $("deck").value = index + 1;
  $("clear").disabled = known.size === 0 && at === 0;
}
$("flip").addEventListener("click", () => {
  flipped = !flipped;
  if (flipped) $("answer").textContent = cards[at % cards.length].back;
  show();
});
$("again").addEventListener("click", () => {
  at += 1;
  flipped = false;
  show();
});
$("got").addEventListener("click", () => {
  known.add(at % cards.length);
  at += 1;
  flipped = false;
  show();
});
$("clear").addEventListener("click", () => {
  at = 0;
  known.clear();
  flipped = false;
  show();
});

// tabs: one panel at a time; the arrow keys move between the tabs
const tabs = [
  ["tab-study", "panel-study"],
  ["tab-add", "panel-add"],
];
function open(tab) {
  for (const [id, panel] of tabs) {
    $(id).setAttribute("aria-selected", String(id === tab));
    $(id).tabIndex = id === tab ? 0 : -1;
    $(panel).hidden = id !== tab;
  }
}
tabs.forEach(([tab], i) => {
  $(tab).addEventListener("click", () => open(tab));
  $(tab).addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const next = tabs[(i + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length][0];
    open(next);
    $(next).focus();
  });
});
open("tab-study");
show();
