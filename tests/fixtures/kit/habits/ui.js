// Design fixture, written by hand: see ../README.md.
const habits = [
  { name: "Drink water", streak: 12, done: true },
  { name: "Walk 20 minutes", streak: 5, done: true },
  { name: "Read 10 pages", streak: 3, done: true },
  { name: "Stretch", streak: 0, done: false },
  { name: "No phone after 10pm", streak: 1, done: false },
];
const list = document.getElementById("habits");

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
    });
    const label = document.createElement("label");
    label.htmlFor = box.id;
    label.className = "grow";
    label.textContent = habit.name;
    item.append(box, label);
    if (habit.streak > 0) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = habit.streak + (habit.streak === 1 ? " day" : " days");
      item.append(badge);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "quiet small";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", "Remove " + habit.name);
    remove.addEventListener("click", () => {
      habits.splice(i, 1);
      show();
    });
    item.append(remove);
    list.append(item);
  });
  const done = habits.filter((h) => h.done).length;
  document.getElementById("count").textContent = done + " of " + habits.length;
  const bar = document.getElementById("today");
  bar.max = Math.max(1, habits.length);
  bar.value = done;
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
