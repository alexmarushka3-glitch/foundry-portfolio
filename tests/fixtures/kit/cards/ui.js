// Design fixture, written by hand: see ../README.md.
const cards = [
  { front: "What does the mitochondrion do?", back: "It makes most of the cell's energy (ATP)." },
  { front: "Capital of Australia", back: "Canberra" },
  { front: "7 x 8", back: "56" },
];
let at = 0;
let known = 0;
let flipped = false;

function show() {
  const card = cards[at % cards.length];
  document.getElementById("side").textContent = flipped ? "Answer" : "Question";
  document.getElementById("prompt").textContent = flipped ? card.back : card.front;
  document.getElementById("flip").textContent = flipped ? "Show question" : "Show answer";
  const place = (at % cards.length) + 1;
  document.getElementById("position").textContent = `Card ${place} of ${cards.length}`;
  document.getElementById("known").textContent = `${known} known`;
  const bar = document.getElementById("deck");
  bar.max = cards.length;
  bar.value = place;
}
document.getElementById("flip").addEventListener("click", () => {
  flipped = !flipped;
  show();
});
document.getElementById("again").addEventListener("click", () => {
  at += 1;
  flipped = false;
  show();
});
document.getElementById("got").addEventListener("click", () => {
  at += 1;
  known += 1;
  flipped = false;
  show();
});
show();
