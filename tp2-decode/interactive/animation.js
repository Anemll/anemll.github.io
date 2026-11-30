(() => {
  const stage = document.getElementById("stage");
  const canvas = document.getElementById("motion");
  const pen = canvas.getContext("2d");
  const play = document.getElementById("play");
  const scrubber = document.getElementById("scrubber");
  const score = document.getElementById("score");
  const timeLabel = document.getElementById("time");
  const title = document.getElementById("chapter-title");
  const detail = document.getElementById("chapter-detail");
  const payload = document.getElementById("payload");
  const chapterBar = document.getElementById("chapters");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const colors = { gpu: "#77bbff", ane: "#ffbf77", link: "#7ff6da", b: "#c1a3ff", edge: "#4a697c" };
  const units = [...stage.querySelectorAll(".mac")].map(mac => ({
    gpu: mac.querySelector('[data-unit="gpu"]'),
    ane: mac.querySelector('[data-unit="ane"]'),
    sum: mac.querySelector('[data-unit="sum"]'),
  }));

  const duration = 30;
  const benchmarkAt = 25;
  const tokenLabel = document.getElementById("token-label");
  const flow = document.getElementById("flow");
  const flowSteps = [...document.getElementById("flow-steps").children];
  const tokenList = document.getElementById("tokens");
  const tokens = [...tokenList.children];
  const tokenNames = ["Anchor", "A", "B", "C", "D", "E", "F", "G"];
  const scenes = [
    { at: 0, jump: 2, step: "Draft", cable: "Draft model runs across both Macs",
      gpu: "Draft model shard", ane: "Draft vocabulary shard", cpu: "Residual and selection",
      title: "Draft seven tokens from one anchor",
      detail: "The GPUs run the small draft model. The ANEs score its vocabulary. The anchor plus seven proposals form an eight-row verify." },
    { at: 4, jump: 4.35, step: "Attention / DeltaNet", cable: "GPU exchange 1 · 80 KiB each way",
      gpu: "Attention / DeltaNet", ane: "Vocabulary shard", cpu: "Add + normalize",
      title: "Run attention or DeltaNet, then exchange",
      detail: "Both GPUs take the same eight rows and run their own shard. Both Macs add the partial results, then the CPU handles the residual and normalization." },
    { at: 10, jump: 13.15, step: "Feed-forward", cable: "GPU exchange 2 · 80 KiB each way",
      gpu: "Feed-forward shard", ane: "Vocabulary shard", cpu: "Add partials",
      title: "Both GPUs also split feed-forward",
      detail: "The GPUs run feed-forward for their shards. A second sum completes the layer. Across 64 layers, an eight-row verify uses 128 exchanges." },
    { at: 16, jump: 18.6, step: "ANE scoring", cable: "Compare best candidates · 64–128 B, greedy",
      gpu: "Prepare next draft", ane: "124,160 vocabulary entries", cpu: "Select candidates",
      title: "Each ANE scores half the possible next tokens",
      detail: "Both ANEs score the current batch. Each handles 124,160 vocabulary entries while the GPUs prepare inputs for the next draft." },
    { at: 21, jump: 23.6, step: "Accept", cable: "Target results reach the API",
      gpu: "Prepare next draft", ane: "Vocabulary shard", cpu: "Accept and emit",
      title: "Keep the matching prefix",
      detail: "In this greedy example, Mac 1 keeps A–D, emits the target’s E′ at the first mismatch, and drops the rest of the draft." },
    { at: benchmarkAt, jump: benchmarkAt, step: "Benchmark", cable: "",
      gpu: "", ane: "", cpu: "",
      title: "117.6 tok/s on two Macs",
      detail: "One matched HumanEval task at 8K context. The verify took 59.8 ms on two Macs versus 101.8 ms on one." },
  ];

  let width = 0;
  let height = 0;
  let nodes = [];
  let ports = [];
  let cableY = 0;
  let runway;
  let position = 0;
  let currentScene = -1;
  let activeSignature = "";
  let frameId = 0;
  let playing = false;
  let lastFrame = null;
  let displayedSecond = -1;
  let tokenSignature = "";

  const chapters = scenes.map((scene, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = scene.step;
    button.addEventListener("click", () => {
      pause();
      seek(index === scenes.length - 1 ? duration : scene.jump);
    });
    chapterBar.append(button);
    return button;
  });

  function resize() {
    const bounds = stage.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    width = bounds.width;
    height = bounds.height;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);

    const rect = element => element.getBoundingClientRect();
    const anchor = element => {
      const point = rect(element.querySelector("[data-anchor]"));
      return { x: point.left - bounds.left, y: point.top - bounds.top };
    };
    nodes = units.map(mac => ({ gpu: anchor(mac.gpu), ane: anchor(mac.ane), sum: anchor(mac.sum) }));
    ports = units.map((mac, rank) => {
      const box = rect(mac.sum.closest(".mac"));
      return (rank ? box.left : box.right) - bounds.left;
    });
    cableY = nodes[0].sum.y;
    const track = rect(tokenList.parentElement);
    runway = { x: track.left - bounds.left, y: track.top - bounds.top + 17, width: track.width };
    draw();
  }

  function path(points, color, weight, alpha = 1) {
    pen.save();
    pen.strokeStyle = color;
    pen.lineWidth = weight;
    pen.globalAlpha = alpha;
    pen.lineCap = "round";
    pen.beginPath();
    pen.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) pen.lineTo(point.x, point.y);
    pen.stroke();
    pen.restore();
  }

  function marker(point, label, color, energy = 1) {
    const compact = width < 610;
    const size = compact ? 11 : 14;
    pen.save();
    pen.font = "700 " + size + "px ui-monospace, monospace";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    const w = pen.measureText(label).width + (compact ? 11 : 20);
    const h = compact ? 19 : 26;
    pen.globalAlpha = Math.max(0, energy);
    pen.shadowColor = color;
    pen.shadowBlur = compact ? 7 : 14;
    pen.fillStyle = "#101a2b";
    pen.strokeStyle = color;
    pen.lineWidth = 1.3;
    pen.beginPath();
    pen.roundRect(point.x - w / 2, point.y - h / 2, w, h, 6);
    pen.fill();
    pen.stroke();
    pen.shadowBlur = 0;
    pen.fillStyle = color;
    pen.fillText(label, point.x, point.y + .5);
    pen.restore();
  }

  function travel(from, to, progress, label, color) {
    const p = Math.max(0, Math.min(progress, 1));
    const eased = p * p * (3 - 2 * p);
    const x = from.x + (to.x - from.x) * eased;
    const y = from.y + (to.y - from.y) * eased;
    if (!reduceMotion.matches) path([from, { x, y }], color, 2, .54);
    marker(reduceMotion.matches ? to : { x, y }, label, color);
  }

  function mergeFlash(point, elapsed) {
    if (reduceMotion.matches || elapsed >= .55) return;
    const phase = elapsed / .55;
    pen.save();
    pen.strokeStyle = colors.link;
    pen.globalAlpha = (1 - phase) * .68;
    pen.lineWidth = 1.5;
    pen.beginPath();
    pen.arc(point.x, point.y, 15 + phase * 22, 0, Math.PI * 2);
    pen.stroke();
    pen.restore();
  }

  function batchPoint(step) {
    const inset = width < 610 ? 91 : 121;
    const offset = Math.max(inset, Math.min(runway.width * (.125 + .25 * step), runway.width - inset));
    return { x: runway.x + offset, y: runway.y };
  }

  function exchange(elapsed, labels) {
    const partialColors = [colors.gpu, colors.b];
    const offset = width < 610 ? 11 : 16;
    if (elapsed >= 3.75) {
      for (const mac of nodes) {
        mergeFlash(mac.sum, elapsed - 3.75);
        marker(mac.sum, "Σ", colors.link);
      }
      return;
    }

    for (const [rank, mac] of nodes.entries()) {
      const y = cableY + (rank ? offset : -offset);
      const from = { x: ports[rank], y };
      const to = { x: ports[1 - rank], y };
      const color = partialColors[rank];
      const label = labels[rank];
      if (elapsed < 1) {
        travel(mac.gpu, from, elapsed, label, color);
      } else if (elapsed < 3.05) {
        path([from, to], colors.link, 1.5, .35);
        travel(from, to, (elapsed - 1) / 2.05, label, color);
      } else {
        travel(to, nodes[1 - rank].sum, (elapsed - 3.05) / .7, label, color);
      }
    }
  }

  function draw() {
    if (!nodes.length) return;
    pen.clearRect(0, 0, width, height);
    if (position >= benchmarkAt) return;

    const west = { x: ports[0], y: cableY };
    const east = { x: ports[1], y: cableY };
    path([west, east], "#091523", 12);
    path([west, east], colors.edge, 2, .75);
    for (const point of [west, east]) {
      pen.fillStyle = colors.edge;
      pen.beginPath();
      pen.roundRect(point.x - 4, point.y - 7, 8, 14, 2);
      pen.fill();
    }

    if (position < 4) {
      for (const mac of nodes) {
        if (position < 2.45) marker(mac.gpu, "Draft", colors.gpu);
        else travel(mac.gpu, mac.ane, (position - 2.45) / .6, "Score", colors.ane);
      }
    } else if (position < 16) {
      const isMixer = position < 10;
      const elapsed = position - (isMixer ? 4 : 10);
      if (elapsed < 1.6) {
        for (const mac of nodes) {
          const from = isMixer ? batchPoint(0) : mac.sum;
          travel(from, mac.gpu, elapsed / .95, "A–G", colors.gpu);
        }
      } else {
        exchange(elapsed - 1.6, isMixer ? ["M₁", "M₂"] : ["F₁", "F₂"]);
      }
    } else if (position < 21) {
      const t = position - 16;
      for (const mac of nodes) {
        if (t < 3.75) travel(mac.sum, mac.ane, t / .8, "A–G", colors.ane);
        else travel(mac.ane, mac.sum, (t - 3.75) / .7, "Top", colors.ane);
        if (t > .5) marker(mac.gpu, "Next", colors.gpu);
      }
      if (t >= 4.45) path([west, east], colors.link, 2.5, .8);
    } else if (position >= 22.3 && position < 23) {
      const output = batchPoint(3);
      travel(nodes[0].sum, { x: output.x, y: output.y - 14 }, (position - 22.3) / .7, "A–D + E′", colors.link);
    } else {
      marker(nodes[0].sum, position < 22.3 ? "Check" : "Emit", colors.link);
    }
  }

  function updateTokens() {
    const transfers = [4, 16, 21];
    const step = transfers.filter(start => position >= start).length;
    const progress = step === 0 || reduceMotion.matches ? 1
      : Math.min((position - transfers[step - 1]) / .7, 1);
    const center = 12.5 + 25 * (Math.max(0, step - 1) + (step ? progress : 0));
    flow.style.setProperty("--flow-position", center + "%");
    const proposed = position >= 4 ? 7 : Math.min(7, Math.floor(Math.max(0, position - 2.4) / .2));
    const accepted = position >= 21.2 ? Math.min(4, Math.floor((position - 21.2) / .25) + 1) : 0;
    const corrected = position >= 22.3;
    const signature = [step, proposed, accepted, corrected].join(":");
    if (tokenSignature === signature) return;
    tokenSignature = signature;
    flowSteps.forEach((label, index) => {
      if (index === step) label.setAttribute("aria-current", "step");
      else label.removeAttribute("aria-current");
    });
    tokenLabel.textContent = corrected ? "Example · A–D accepted · E′ from target" : "1 anchor + 7 proposals";
    tokenList.setAttribute("aria-label", corrected
      ? "Example outcome: A through D accepted, E replaced by the target, F and G discarded"
      : "One anchor and seven proposed tokens, A through G");
    for (let index = 1; index <= 7; index++) {
      const token = tokens[index];
      token.textContent = corrected && index === 5 ? "E′" : tokenNames[index];
      token.dataset.state = index <= accepted ? "accepted"
        : corrected && index === 5 ? "corrected"
        : corrected && index > 5 ? "discarded"
        : index <= proposed ? "proposed" : "pending";
    }
  }

  function seek(value) {
    position = Math.max(0, Math.min(value, duration));
    const index = scenes.findLastIndex(scene => position >= scene.at);
    if (currentScene !== index) {
      currentScene = index;
      const scene = scenes[index];
      title.textContent = scene.title;
      detail.textContent = scene.detail;
      payload.textContent = scene.cable;
      score.hidden = index !== scenes.length - 1;
      for (const [rank, mac] of units.entries()) {
        mac.gpu.querySelector("[data-job]").textContent = scene.gpu;
        mac.ane.querySelector("[data-job]").textContent = scene.ane.includes("shard")
          ? scene.ane + " " + (rank + 1) : scene.ane;
        mac.sum.querySelector("[data-job]").textContent = rank === 1 && index === 4 ? "Local state" : scene.cpu;
      }
      chapters.forEach((button, i) => {
        if (i === index) button.setAttribute("aria-current", "step");
        else button.removeAttribute("aria-current");
      });
    }
    const overlap = position >= 16.8 && position < 21;
    const draft = position < 2.7;
    const verify = (position >= 4 && position < 5.6) || (position >= 10 && position < 11.6);
    const gpu = draft || verify || (position >= 16.5 && position < 21);
    const ane = (position >= 2.45 && position < 4) || (position >= 16 && position < 21);
    const sum = (position >= 9.35 && position < 10) || (position >= 15.35 && position < 16);
    const emit = position >= 21 && position < benchmarkAt;
    const signature = [overlap, gpu, ane, sum, emit].join(":");
    if (signature !== activeSignature) {
      activeSignature = signature;
      stage.toggleAttribute("data-overlap", overlap);
      for (const [rank, mac] of units.entries()) {
        mac.gpu.classList.toggle("active", gpu);
        mac.ane.classList.toggle("active", ane);
        mac.sum.classList.toggle("active", sum || (emit && rank === 0));
      }
    }
    updateTokens();
    scrubber.value = String(position);
    const second = Math.floor(position);
    if (displayedSecond !== second) {
      displayedSecond = second;
      timeLabel.textContent = "0:" + String(second).padStart(2, "0") + " / 0:30";
      scrubber.setAttribute("aria-valuetext", second + " seconds of 30, " + scenes[index].step);
    }
    draw();
  }

  function updatePlay() {
    stage.toggleAttribute("data-playing", playing);
    play.textContent = playing ? "❚❚ Pause" : position >= benchmarkAt ? "↻ Replay" : "▶ Play";
  }

  function pause() {
    playing = false;
    cancelAnimationFrame(frameId);
    lastFrame = null;
    updatePlay();
  }

  function advance(now) {
    if (!playing) return;
    if (lastFrame !== null) seek(position + Math.min((now - lastFrame) / 1000, .12));
    lastFrame = now;
    if (position === duration) pause();
    else frameId = requestAnimationFrame(advance);
  }

  play.addEventListener("click", () => {
    if (playing) {
      pause();
      return;
    }
    if (position >= benchmarkAt) seek(0);
    playing = true;
    updatePlay();
    frameId = requestAnimationFrame(advance);
  });
  scrubber.addEventListener("input", () => {
    pause();
    seek(Number(scrubber.value));
    updatePlay();
  });

  seek(0);
  resize();
  new ResizeObserver(resize).observe(stage);
})();
