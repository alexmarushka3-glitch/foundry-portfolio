// Design fixture, written by hand: see ../README.md.
// The third of five questions in a quiz, as it stands after two earlier answers (one right, one wrong).
const $ = (id) => document.getElementById(id);
let right = 1;
let wrong = 1;
let outcome = null; // null until this question is answered, then "right" or "wrong"
const buttons = [...document.querySelectorAll("#answers .choice")];

function show() {
  $("score").textContent = String(right);
  $("score-word").textContent = right === 1 ? "point" : "points";
  $("right").textContent = String(right);
  $("wrong").textContent = String(wrong);
  $("answered").textContent = `${right + wrong} of 5`;
  // this question's own pill: blue while it is open, then the mood of the answer
  const mark = $("mark");
  mark.className =
    outcome === "right"
      ? "pill face good"
      : outcome === "wrong"
        ? "pill face bad"
        : "pill face info";
  mark.textContent = outcome === "right" ? "3 Right" : outcome === "wrong" ? "3 Wrong" : "3 Now";
}
buttons.forEach((button) => {
  button.addEventListener("click", () => {
    const correct = button.dataset.right === "true";
    outcome = correct ? "right" : "wrong";
    // show which was right, and which was picked if it was wrong; then no more picking
    buttons.forEach((b) => {
      b.classList.toggle("good", b.dataset.right === "true");
      b.disabled = true;
    });
    if (correct) right += 1;
    else {
      wrong += 1;
      button.classList.add("bad");
    }
    $("message").className = correct ? "message good" : "message bad";
    $("message").textContent = correct
      ? "Right. Saturn has more known moons than any other planet."
      : "Not that one. It is Saturn.";
    show();
    $("again").focus(); // the button just pressed is switched off: keep the keyboard on the page
  });
});
$("again").addEventListener("click", () => {
  // take back what this question added
  if (outcome === "right") right -= 1;
  if (outcome === "wrong") wrong -= 1;
  outcome = null;
  buttons.forEach((b) => {
    b.classList.remove("good", "bad");
    b.disabled = false;
  });
  $("message").className = "message";
  $("message").textContent = "";
  show();
  buttons[0].focus();
});
show();
