// Design fixture, written by hand: see ../README.md.
const cards = [
  { front: "What does the mitochondrion do?", back: "It makes most of the cell's energy (ATP)." },
  { front: "Capital of Australia", back: "Canberra" },
  { front: "7 x 8", back: "56" },
];
let at = 0;
let known = 0;
let flipped = false;
const $ = (id) => document.getElementById(id);

function show() {
  const card = cards[at % cards.length];
  $("prompt").textContent = card.front;
  $("answer").textContent = card.back;
  $("flip-card").classList.toggle("flipped", flipped);
  $("back").setAttribute("aria-hidden", String(!flipped));
  $("flip").textContent = flipped ? "Show question" : "Show answer";
  const place = (at % cards.length) + 1;
  $("position").textContent = `Card ${place} of ${cards.length}`;
  $("known").textContent = `${known} known`;
  $("deck").max = cards.length;
  $("deck").value = place;
  $("clear").disabled = known === 0 && at === 0;
}
$("flip").addEventListener("click", () => {
  flipped = !flipped;
  show();
});
$("again").addEventListener("click", () => {
  at += 1;
  flipped = false;
  show();
});
$("got").addEventListener("click", () => {
  at += 1;
  known += 1;
  flipped = false;
  show();
});
$("clear").addEventListener("click", () => {
  at = 0;
  known = 0;
  flipped = false;
  show();
});

// tabs: one panel at a time
const tabs = [
  ["tab-study", "panel-study"],
  ["tab-add", "panel-add"],
];
for (const [tab] of tabs) {
  $(tab).addEventListener("click", () => {
    for (const [id, panel] of tabs) {
      $(id).setAttribute("aria-selected", String(id === tab));
      $(panel).hidden = id !== tab;
    }
  });
}
show();
