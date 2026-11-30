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
  const tileBatches = [...stage.querySelectorAll("[data-tile-batch]")];
  const tileJobs = [...stage.querySelectorAll("[data-tile-job]")];
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const colors = { gpu: "#77bbff", ane: "#ffbf77", link: "#7ff6da", b: "#c1a3ff", edge: "#4a697c" };
  const units = [...stage.querySelectorAll(".mac")].map(mac => ({
    gpu: mac.querySelector('[data-unit="gpu"]'),
    ane: mac.querySelector('[data-unit="ane"]'),
    sum: mac.querySelector('[data-unit="sum"]'),
  }));

  const duration = 30;
  const scenes = [
    { at: 0, jump: 1.5, step: "Token IDs", cable: "Token IDs",
      jobs: ["Token IDs shared", "Waiting to start"],
      title: "One prompt reaches both Macs", detail: "Mac 1 sends the token IDs. Each Mac looks up its own embeddings." },
    { at: 4, jump: 6.6, step: "GPU", cable: "Idle",
      jobs: ["Attention or DeltaNet on both GPUs", "Waiting to start"],
      title: "Tile A enters both GPUs", detail: "Each GPU runs its own attention or DeltaNet shard across Tile A’s 512 tokens." },
    { at: 8, jump: 10.2, step: "Exchange 1", cable: "Tile A partials · 5 MiB each way",
      jobs: ["RDMA exchange and sum", "Waiting to start"],
      title: "The Macs swap and add Tile A’s partials", detail: "Each sends its partial over Thunderbolt, then adds the one it receives. Both end up with the same sum." },
    { at: 13, jump: 16, step: "Overlap", cable: "Between exchanges",
      jobs: ["Feed-forward on both ANEs", "Attention or DeltaNet on both GPUs"],
      title: "Tile A enters the ANEs as Tile B enters the GPUs", detail: "On each Mac, the GPU processes the new tile while the dual-cluster ANE runs feed-forward for the previous tile." },
    { at: 18, jump: 20.2, step: "Exchange 2", cable: "Feed-forward partials · 5 MiB each way",
      jobs: ["Second RDMA sum, then next layer", "Pipeline continues"],
      title: "The Macs swap and add the feed-forward partials", detail: "The second exchange completes Tile A’s layer output. It advances to the next layer and the pattern repeats across all 64 layers." },
    { at: 25, jump: 25, step: "Benchmark", cable: "",
      jobs: ["", ""],
      title: "The same 32K prefill takes half the time", detail: "Measured in the Nov. 27 matched cold-prefill run." },
  ];

  let width = 0;
  let height = 0;
  let nodes = [];
  let ports = [];
  let tileOrigins = [];
  let cableY = 0;
  let position = 0;
  let currentScene = -1;
  let activeSignature = "";
  let frameId = 0;
  let playing = false;
  let lastFrame = null;
  let displayedSecond = -1;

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
    tileOrigins = tileBatches.map(batch => {
      const box = rect(batch);
      return { x: box.left + box.width / 2 - bounds.left, y: box.top + box.height / 2 - bounds.top };
    });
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

  function exchange(elapsed, source, isFeedForward) {
    const label = ["A₁", "A₂"];
    const partialColor = [colors.gpu, colors.b];
    const offset = width < 610 ? 11 : 16;
    const west = { x: ports[0], y: cableY };
    const east = { x: ports[1], y: cableY };

    if (elapsed >= 3.75) {
      for (const mac of nodes) {
        if (isFeedForward && elapsed >= 5.25) {
          const p = (elapsed - 5.25) / 1.15;
          travel(mac.sum, mac.gpu, p, "A", colors.link);
        } else {
          mergeFlash(mac.sum, elapsed - 3.75);
          marker(mac.sum, "A", colors.link);
        }
      }
      return;
    }

    for (const [rank, mac] of nodes.entries()) {
      const origin = rank ? east : west;
      const destination = rank ? west : east;
      const rise = rank ? offset : -offset;
      const from = { x: origin.x, y: origin.y + rise };
      const to = { x: destination.x, y: destination.y + rise };
      if (elapsed < 1) {
        travel(mac[source], from, elapsed, label[rank], partialColor[rank]);
      } else if (elapsed < 3.05) {
        path([from, to], colors.link, 1.5, .35);
        travel(from, to, (elapsed - 1) / 2.05, label[rank], partialColor[rank]);
      } else {
        travel(to, nodes[1 - rank].sum, (elapsed - 3.05) / .7, label[rank], partialColor[rank]);
      }
    }
  }

  function draw() {
    if (!nodes.length) return;
    pen.clearRect(0, 0, width, height);
    if (position >= 25) return;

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
      if (position < 2.7) travel(west, east, position / 2.65, "IDs", colors.link);
    } else if (position < 8) {
      const t = position - 4;
      for (const [rank, mac] of nodes.entries()) {
        if (t < 2.15) travel(tileOrigins[0], mac.gpu, t / .9, "A–C", colors.gpu);
        else marker(mac.gpu, rank ? "A₂" : "A₁", rank ? colors.b : colors.gpu);
      }
    } else if (position < 13) {
      exchange(position - 8, "gpu", false);
    } else if (position < 18) {
      const t = position - 13;
      for (const [rank, mac] of nodes.entries()) {
        travel(mac.sum, mac.ane, t / 1.25, t > 3.7 ? (rank ? "A₂" : "A₁") : "A–C", colors.ane);
        if (t > .35) travel(tileOrigins[1], mac.gpu, (t - .35) / .9, "D–F", colors.b);
      }
    } else {
      exchange(position - 18, "ane", true);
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
      tileJobs.forEach((label, rank) => { label.textContent = scene.jobs[rank]; });
      score.hidden = index !== scenes.length - 1;
      chapters.forEach((button, i) => {
        if (i === index) button.setAttribute("aria-current", "step");
        else button.removeAttribute("aria-current");
      });
    }
    const overlap = position >= 14.15 && position < 18;
    const gpu = (position >= 4 && position < 8) || (position >= 13.55 && position < 18) || (position >= 24.4 && position < 25);
    const ane = overlap;
    const sum = (position >= 11.75 && position < 13) || (position >= 21.75 && position < 23.25);
    const signature = [gpu, ane, sum].join(":");
    if (signature !== activeSignature) {
      activeSignature = signature;
      stage.toggleAttribute("data-overlap", overlap);
      for (const mac of units) {
        mac.gpu.classList.toggle("active", gpu);
        mac.ane.classList.toggle("active", ane);
        mac.sum.classList.toggle("active", sum);
      }
    }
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
    play.textContent = playing ? "❚❚ Pause" : position >= 25 ? "↻ Replay" : "▶ Play";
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
    if (position >= 25) seek(0);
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
