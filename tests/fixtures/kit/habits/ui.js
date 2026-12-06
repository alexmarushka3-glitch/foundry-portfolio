// Design fixture, written by hand: see ../README.md.
const habits = [
  { name: "Drink water", streak: 12, done: true },
  { name: "Walk 20 minutes", streak: 5, done: true },
  { name: "Read 10 pages", streak: 3, done: true },
  { name: "Stretch", streak: 0, done: false },
  { name: "No phone after 10pm", streak: 1, done: false },
];
const list = document.getElementById("habits");

/** The status pill for a streak: a week or more is going well, a day or two is at risk, nothing yet is new. */
function pill(streak) {
  const el = document.createElement("span");
  if (streak === 0) {
    el.className = "pill face quiet";
    el.textContent = "New";
  } else {
    el.className = streak >= 7 ? "pill face good" : streak <= 1 ? "pill face bad" : "pill face";
    el.textContent = streak + (streak === 1 ? " day" : " days");
  }
  return el;
}

function show() {
  list.textContent = "";
  habits.forEach((habit, i) => {
    const item = document.createElement("li");
    item.className = "item" + (habit.done ? " done" : "");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = "habit-" + i;
    box.checked = habit.done;
    box.addEventListener("change", () => {
      habit.done = box.checked;
      show();
      // the list was drawn again: put the keyboard back on the same box
      document.getElementById(box.id).focus();
    });
    const label = document.createElement("label");
    label.htmlFor = box.id;
    label.className = "grow";
    label.textContent = habit.name;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "quiet small";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", "Remove " + habit.name);
    remove.addEventListener("click", () => {
      habits.splice(i, 1);
      show();
      // the button is gone: move the keyboard to the next habit, or to the box for a new one
      const next = list.querySelectorAll("button")[Math.min(i, habits.length - 1)];
      (next || document.getElementById("new-habit")).focus();
    });
    item.append(box, label, pill(habit.streak), remove);
    list.append(item);
  });
  const done = habits.filter((h) => h.done).length;
  const ring = document.getElementById("ring");
  document.getElementById("count").textContent = done + " of " + habits.length;
  ring.style.setProperty(
    "--value",
    String(habits.length ? Math.round((done / habits.length) * 100) : 0),
  );
  ring.setAttribute("aria-label", `${done} of ${habits.length} habits done today`);
}

document.getElementById("add").addEventListener("click", () => {
  const input = document.getElementById("new-habit");
  const name = input.value.trim();
  const message = document.getElementById("message");
  if (!name) {
    message.className = "message bad";
    message.textContent = "Type a habit first.";
    return;
  }
  habits.push({ name, streak: 0, done: false });
  input.value = "";
  message.className = "message good";
  message.textContent = "Added.";
  show();
});
show();
