// Design fixture, written by hand: see ../README.md.
// One question of a quiz, shown as it stands after two earlier answers (one right, one wrong).
const $ = (id) => document.getElementById(id);
let right = 1;
let wrong = 1;
const buttons = [...document.querySelectorAll("#answers .choice")];

function show() {
  $("score").textContent = String(right);
  $("score").setAttribute("aria-label", right === 1 ? "1 point" : `${right} points`);
  $("right").textContent = String(right);
  $("wrong").textContent = String(wrong);
  $("answered").textContent = `${right + wrong} of 5`;
}
buttons.forEach((button) => {
  button.addEventListener("click", () => {
    const correct = button.dataset.right === "true";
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
  });
});
$("again").addEventListener("click", () => {
  const answered = buttons.some((b) => b.disabled);
  if (answered) {
    // take back what this question added
    if (buttons.some((b) => b.classList.contains("bad"))) wrong -= 1;
    else right -= 1;
  }
  buttons.forEach((b) => {
    b.classList.remove("good", "bad");
    b.disabled = false;
  });
  $("message").textContent = "";
  show();
  buttons[0].focus();
});
show();
