"use strict";

const task = document.querySelector("#task");
const feedback = document.querySelector("#feedback");
const status = document.querySelector("#device-status");
const progress = [...document.querySelectorAll(".progress li")];
const partDetail = document.querySelector("#part-detail");
const parts = {
  processor: ["Arm64 processor", "This device expects a Linux image targeting Arm64."],
  ports: ["Deployment ports", "The monitor reads telemetry from a CSV in this lab. On a physical device, ports connect the board to peripherals or a network."],
  led: ["Status LED", "The indicator starts amber and turns green when you confirm the monitor’s Arm64 runtime."]
};
document.querySelector(".device").addEventListener("click", event => {
  const key = event.target.closest("button")?.dataset.part;
  if (!key) return;
  const [label, detail] = parts[key];
  document.querySelectorAll("[data-part]").forEach(control => {
    control.setAttribute("aria-pressed", String(control.dataset.part === key));
  });
  partDetail.innerHTML = `<strong>${label}.</strong> ${detail}`;
});
const readings = [[0, 22.4], [5, 23.1], [10, 26], [15, 29.2], [20, 28.1]];
let stage = 0;
let inspected = false;
let verified = false;
let threshold = 28;

function button(action, label, variant = "") {
  return `<button type="button" class="${variant}" data-action="${action}">${label}</button>`;
}

function consoleOutput(command, output) {
  return `<pre class="console"><span class="prompt">$ ${command}</span>\n${output}</pre>`;
}

function announce(message, retry = false) {
  feedback.textContent = message;
  feedback.classList.toggle("retry", retry);
}

function render(moveFocus = true) {
  progress.forEach((item, index) => {
    item.classList.toggle("done", index < stage);
    if (index === stage) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
  status.textContent = ["Awaiting image", "Mismatch found", "Arm64 image built", "Monitor running", "Verified", "Complete"][stage];
  status.dataset.stage = stage;
  const screens = [
    () => `<h2 id="step-title" tabindex="-1">Inspect the starting image</h2>
      <p>The target device runs Arm64 Linux. Inspect the local image, then decide what the result means.</p>
      ${inspected ? consoleOutput("docker image inspect …", "linux/amd64") +
        `<div class="options">${button("mismatch", "The image targets x86-64")}${button("same", "The image already targets Arm64")}</div>`
        : button("inspect", "Inspect image", "primary")}`,
    () => `<h2 id="step-title" tabindex="-1">Rebuild for the device</h2>
      <p>An x86-64 image might still start under emulation. Its metadata identifies the mismatch even when it starts.</p>
      <p>Which build target will select the Arm64 Linux base image?</p>
      <div class="options">${button("amd", "--platform linux/amd64")}${button("arm", "--platform linux/arm64")}</div>`,
    () => `<h2 id="step-title" tabindex="-1">Verify the deployment</h2>
      ${consoleOutput("docker buildx build --platform linux/arm64 --load …", "Image loaded") + consoleOutput("docker image inspect …", "linux/arm64")}
      ${verified ? consoleOutput("docker run … --require-arm64 samples/telemetry.csv", "Runtime: Linux/aarch64 (64-bit Python)\nALERT at 15s: 29.2 C\nALERT at 20s: 28.1 C\nReadings: 5 | Alerts: 2 | Threshold: 28 C") +
        `<p class="tip"><strong>Same chip, two names.</strong> Docker says <code>arm64</code>. Linux and Python say <code>aarch64</code>.</p>
        <p>Which output checks the environment Python actually sees?</p><div class="options">${button("metadata", "Image inspection output")}${button("runtime", "Python runtime output")}</div>`
        : `<p>The image target now matches the device. Run the monitor with its architecture guard.</p>${button("run", "Run monitor", "primary")}`}`,
    () => `<h2 id="step-title" tabindex="-1">Test an alert boundary</h2>
      <p>Predict what happens to the 10 s reading at exactly 26 °C. Set the threshold to 26 °C, then check your prediction.</p>
      <label class="slider" for="threshold">Alert threshold <input id="threshold" type="range" min="22" max="30" step="1" value="${threshold}"></label>
      <div id="chart"></div>
      <div class="options">${button("inclusive", "The 10 s reading triggers an alert")}${button("exclusive", "The 10 s reading stays below the alert rule")}</div>`,
    () => `<h2 id="step-title" tabindex="-1">Apply it to a new deployment</h2>
      <p>A teammate runs your Arm64 image on an x86-64 laptop with emulation enabled. The image reports <code>linux/arm64</code> and Python reports <code>Linux/aarch64</code>. What can they conclude?</p>
      <div class="options">${button("native", "The laptop’s processor must be Arm64")}${button("emulated", "The image and runtime report Arm64. Check the host to establish native execution.")}</div>`,
    () => `<h2 id="step-title" tabindex="-1">Deployment exercise complete</h2>
      <ul class="debrief">
        <li><strong>Diagnosis.</strong> Image metadata identified the original x86-64 build.</li>
        <li><strong>Verification.</strong> The rebuilt image and running Python process both reported Arm64. Host configuration distinguishes native execution from emulation.</li>
        <li><strong>Boundary test.</strong> The rule uses <code>temperature ≥ threshold</code>. At 26 °C, three readings trigger alerts, including the one at 10 s. The real Arm64 run shows the same result.</li>
      </ul>
      ${button("evidence", "Compare with the real Arm64 output", "primary")}`
  ];
  task.innerHTML = screens[stage]();
  announce("");
  if (stage === 3) showChart();
  if (moveFocus) task.querySelector("h2").focus({preventScroll: true});
}

function showChart() {
  const x = seconds => 35 + seconds * 16;
  const y = temperature => 118 - (temperature - 22) * 12;
  const count = readings.filter(([, value]) => value >= threshold).length;
  const points = readings.map(([time, value]) => `${x(time)},${y(value)}`).join(" ");
  document.querySelector("#chart").innerHTML = `
    <p class="result" aria-live="polite">${threshold} °C threshold · ${count} of 5 alerts</p>
    <svg class="chart" viewBox="0 0 390 145" aria-hidden="true">
      ${[22, 26, 30].map(value => `<line x1="34" x2="363" y1="${y(value)}" y2="${y(value)}" stroke="#dbded2"/><text x="4" y="${y(value) + 4}">${value}°</text>`).join("")}
      <line x1="34" x2="363" y1="${y(threshold)}" y2="${y(threshold)}" stroke="#a4521d" stroke-width="2" stroke-dasharray="6 4"/>
      <polyline points="${points}" fill="none" stroke="#176451" stroke-width="3"/>
      ${readings.map(([time, value]) => `<circle cx="${x(time)}" cy="${y(value)}" r="5" fill="${value >= threshold ? "#a4521d" : "#176451"}"/><text x="${x(time)}" y="139" text-anchor="middle">${time} s</text>`).join("")}
    </svg>
    <div class="readings">${readings.map(([time, value]) => `<span class="reading ${value >= threshold ? "alert" : ""}">${time}s · ${value}°${value >= threshold ? " · Alert" : ""}</span>`).join("")}</div>`;
  document.querySelector("#threshold").setAttribute("aria-valuetext", `${threshold} degrees Celsius`);
}

function advance() {
  stage += 1;
  render();
}

const actions = {
  inspect() { inspected = true; render(); },
  mismatch: advance,
  same() { announce("Docker calls the x86-64 architecture amd64. Compare it with the device’s Arm64 target.", true); },
  amd() { announce("linux/amd64 selects the same x86-64 target as the starting image. Try the platform listed under Target device.", true); },
  arm: advance,
  run() { verified = true; render(); },
  metadata() { announce("Image inspection reports the build target. Look for the output that reports the OS, machine identifier and Python interpreter width.", true); },
  runtime: advance,
  inclusive() {
    if (threshold === 26) advance();
    else {
      announce("Set the threshold to 26 °C first, then compare the 10 s reading with it.", true);
      document.querySelector("#threshold").focus();
    }
  },
  exclusive() { announce("The monitor compares the reading using greater than or equal to. Check what happens when the values are equal.", true); },
  native() { announce("An emulated process can report Arm64 on an x86-64 host. Check what the two outputs describe, then account for the host separately.", true); },
  emulated: advance,
  evidence() {
    const evidence = document.querySelector("#evidence");
    evidence.scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
    evidence.focus({preventScroll: true});
  }
};

task.addEventListener("click", event => {
  const action = event.target.closest("button")?.dataset.action;
  if (action) actions[action]();
});
task.addEventListener("input", event => {
  if (event.target.id !== "threshold") return;
  threshold = Number(event.target.value);
  announce("");
  showChart();
});
document.querySelector("#reset").addEventListener("click", () => {
  stage = 0;
  inspected = false;
  verified = false;
  threshold = 28;
  render();
});
render(false);
