"use strict";
const results = {
  quote:["hf_check_quotes","“Tighten the bolts to 54 Nm.”","1 word differs from the source. The manual says: “Tighten the bolts to 45 Nm”.","Altered. Do not use this quote."],
  call:["hf_check_calls","read_file(path: \"src/app.ts\")","No tool named “read_file” on “files”. Suggestion: get_file.","Refused before the call is made."],
  report:["hf_audit_report","“All 88 tests pass”","The last test run failed: 2 failed, 86 passed. The exit code was hidden by the shell line, but the output shows the failure.","Correct before sending."],
  type:["hf_check_calls","get_file(path: \"src/app.ts\", lines: \"20\")","arguments.lines must be integer, got string.","Refused before the call is made."]
};
const buttons = [...document.querySelectorAll("[data-step]")];
const output = ["demo-label","demo-title","demo-copy","demo-signal"].map(id => document.getElementById(id));
for (const button of buttons) button.addEventListener("click", () => {
  buttons.forEach(el => el.setAttribute("aria-pressed", String(el === button)));
  output.forEach((el, index) => { el.textContent = results[button.dataset.step][index]; });
});
const note = document.getElementById("copy-result");
for (const button of document.querySelectorAll("[data-copy]")) button.addEventListener("click", async () => {
  const code = document.getElementById(button.dataset.copy);
  try {
    await navigator.clipboard.writeText(code.textContent.trim());
    note.textContent = "Copied.";
  } catch {
    const selection = window.getSelection(), range = document.createRange();
    range.selectNodeContents(code); selection.removeAllRanges(); selection.addRange(range);
    note.textContent = "Selected. Use your device's Copy action.";
  }
});
