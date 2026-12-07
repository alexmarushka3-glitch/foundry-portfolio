// Design fixture, written by hand: see ../README.md.
const cards = [
  { front: "What does the mitochondrion do?", back: "It makes most of the cell's energy (ATP)." },
  { front: "Capital of Australia", back: "Canberra" },
  { front: "7 x 8", back: "56" },
];
let at = 0; // which card is showing: always inside the deck, so adding a card never changes it
let flipped = false;
let started = false; // true once anything was done that "Start over" can undo
const known = new Set(); // the cards themselves, so the count survives a shuffle
const $ = (id) => document.getElementById(id);

function show() {
  $("prompt").textContent = cards[at].front;
  // The answer is written only while the card shows it (here, or when the flip button turns it). Written at
  // any other time, the next card's answer would show for a moment while this card is still turning back.
  if (flipped) $("answer").textContent = cards[at].back;
  $("flip-card").classList.toggle("flipped", flipped);
  $("flip").textContent = flipped ? "Show question" : "Show answer";
  $("position").textContent = `Card ${at + 1} of ${cards.length}`;
  $("known").textContent = `${known.size} of ${cards.length}`;
  $("gauge").style.setProperty(
    "--ring-value",
    String(Math.round((known.size / cards.length) * 100)),
  );
  $("gauge").setAttribute("aria-label", `${known.size} of ${cards.length} cards known`);
  $("clear").disabled = !started;
}
function next() {
  at = (at + 1) % cards.length;
  flipped = false;
  started = true;
  show();
}
$("flip").addEventListener("click", () => {
  flipped = !flipped;
  show();
});
$("again").addEventListener("click", next);
$("got").addEventListener("click", () => {
  known.add(cards[at]);
  next();
});
$("clear").addEventListener("click", () => {
  at = 0;
  known.clear();
  flipped = false;
  started = false;
  show();
  $("flip").focus(); // this button has just switched itself off: keep the keyboard on the page
});
// "Shuffle" here moves the first card to the end: a fixture has no need of chance, and the pictures stay the same
$("shuffle").addEventListener("click", () => {
  cards.push(cards.shift());
  at = 0;
  flipped = false;
  started = true;
  show();
});
$("add").addEventListener("click", () => {
  const front = $("front").value.trim();
  const back = $("back-text").value.trim();
  const missing = front === "";
  $("front").setAttribute("aria-invalid", String(missing));
  $("front-error").hidden = !missing;
  if (missing) {
    $("message").textContent = "";
    $("front").focus();
    return;
  }
  cards.push({ front, back });
  $("front").value = "";
  $("back-text").value = "";
  $("message").textContent = `Added. ${cards.length} cards in the deck.`;
  show();
});

// tabs: one panel at a time; the arrow keys move between the tabs
const tabs = [
  ["tab-study", "panel-study"],
  ["tab-add", "panel-add"],
];
function openTab(tab) {
  for (const [id, panel] of tabs) {
    $(id).setAttribute("aria-selected", String(id === tab));
    $(id).tabIndex = id === tab ? 0 : -1;
    $(panel).hidden = id !== tab;
  }
}
tabs.forEach(([tab], i) => {
  $(tab).addEventListener("click", () => openTab(tab));
  $(tab).addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const other = tabs[(i + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length][0];
    openTab(other);
    $(other).focus();
  });
});
openTab("tab-study");
show();
