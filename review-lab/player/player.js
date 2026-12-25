import * as THREE from "./three.module.js";

const byId = id => document.getElementById(id);
const video = new URLSearchParams(location.search).get("video") === "1";
document.body.classList.toggle("video", video);
const sceneSeconds = 16;
const two = n => String(n).padStart(2, "0");
const clock = t => Math.floor(t / 60) + ":" + two(Math.floor(t % 60));

function createDiagram() {
  const canvas = document.querySelector("canvas");
  const renderer = new THREE.WebGLRenderer({canvas, alpha: true, antialias: true});
  renderer.setPixelRatio(video ? 1 : Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  const sun = new THREE.DirectionalLight(0xfff9ed, 2.5);
  sun.position.set(3, 6, 4);
  scene.add(sun, new THREE.HemisphereLight(0xe6f7ff, 0x4176bd, 1.7));
  const grid = new THREE.GridHelper(56, 56, 0x406583, 0x29455f);
  grid.position.y = -1.2;
  grid.material.transparent = true;
  grid.material.opacity = 0.46;
  scene.add(grid);
  scene.fog = new THREE.Fog(0x0e1b2c, 21, 33);

  // Reuse geometry across chapters. Only the highlighted stack opens.
  const tile = new THREE.CylinderGeometry(0.88, 0.88, 0.19, 6);
  const core = new THREE.OctahedronGeometry(0.36);
  const wire = new THREE.CylinderGeometry(0.025, 0.025, 3.6, 8);
  const arrow = new THREE.ConeGeometry(0.115, 0.26, 8);
  const pulse = new THREE.SphereGeometry(0.092, 12, 8);
  const mint = new THREE.MeshBasicMaterial({color: 0x73efd6});
  const blue = new THREE.MeshStandardMaterial({color: 0x649cf4});
  const green = new THREE.MeshStandardMaterial({color: 0x31d8b9});
  const coral = new THREE.MeshStandardMaterial({color: 0xff8058});
  const line = new THREE.MeshBasicMaterial({color: 0x689bc5});
  const labels = byId("labels");
  let nodes = [], yaw = 0, pitch = 0.42, drag, width, heightPx;
  canvas.onpointerdown = event => {
    canvas.setPointerCapture(event.pointerId);
    drag = {x: event.clientX, y: event.clientY, yaw, pitch};
  };
  canvas.onlostpointercapture = () => { drag = null };
  const clamp = THREE.MathUtils.clamp;
  canvas.onpointermove = event => {
    if (!drag) return;
    yaw = clamp(drag.yaw + (drag.x - event.clientX) / 400, -0.4, 0.4);
    pitch = clamp(drag.pitch + (event.clientY - drag.y) / 350, 0.12, 0.9);
    window.renderFrame(Number(byId("seek").value));
  };
  byId("reset").onclick = () => {
    yaw = 0;
    pitch = 0.42;
    window.renderFrame(Number(byId("seek").value));
  };

  function setScene({nodes: names, focus}, stop) {
    for (const node of nodes) scene.remove(node.group);
    labels.replaceChildren();
    labels.setAttribute("aria-label", "注目する処理　" + names[focus]);
    nodes = names.map((name, i) => {
      const active = i === (stop ?? focus);
      const stopped = i === stop;
      const label = document.createElement("li");
      label.textContent = (stopped ? "停止 · " : "") + name;
      if (stopped) label.className = "stopped";
      if (i > stop) label.className = "downstream";
      if (active) label.setAttribute("aria-current", "step");
      labels.append(label);
      const group = new THREE.Group();
      group.position.x = (i - (names.length - 1) / 2) * 3.6;
      const plates = [-1, 0, 1].map(() => new THREE.Mesh(tile, stopped ? coral : active ? green : blue));
      const diamond = new THREE.Mesh(core, stopped ? coral : mint);
      diamond.visible = active;
      group.add(...plates, diamond);
      const dot = new THREE.Mesh(pulse, mint);
      if (i < names.length - 1) {
        const link = new THREE.Mesh(wire, line);
        link.rotation.z = Math.PI / 2;
        link.position.x = 1.8;
        const tip = new THREE.Mesh(arrow, line);
        tip.rotation.z = -Math.PI / 2;
        tip.position.x = 2.33;
        group.add(link, tip);
        if (stop === undefined || i < stop) group.add(dot);
        else link.visible = tip.visible = false;
      }
      if (i > stop) group.scale.setScalar(0.52);
      scene.add(group);
      return {group, plates, diamond, dot, label, active};
    });
  }

  function draw(t) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (width !== w || heightPx !== h) {
      renderer.setSize(w, h, false);
      width = w;
      heightPx = h;
    }
    const span = Math.max(nodes.length * 3.9, 5.6 * w / h);
    const height = span * h / w;
    camera.left = -span / 2;
    camera.right = span / 2;
    camera.top = height * 0.44;
    camera.bottom = -height * 0.56;
    const angle = clamp(yaw, -0.45 * h / w, 0.45 * h / w);
    camera.position.setFromSphericalCoords(22, Math.PI / 2 - pitch, angle);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const spacing = 3.6 * Math.cos(angle) * w / span;
    nodes.forEach(({group, plates, diamond, dot, label, active}, i) => {
      const lift = active ? 0.27 + 0.08 * Math.sin(2.5 * t) : 0;
      plates.forEach((plate, layer) => {
        plate.position.y = (layer - 1) * (0.25 + lift);
        plate.rotation.y = 0.3 + t * 0.16 + layer * lift;
      });
      diamond.position.y = 1.04 + lift;
      diamond.rotation.set(0.3, t * 1.8, 0.15);
      dot.position.x = 3.6 * clamp(t * (nodes.length - 1) / 5 % (nodes.length - 1) - i, 0, 1);
      const pos = group.position.clone().project(camera);
      label.style.left = (1 + pos.x) * w / 2 + "px";
      label.style.top = (1 - pos.y) * h / 2 + 1.14 * w / span + 6 + "px";
      label.style.width = spacing * 0.97 + "px";
    });
    renderer.render(scene, camera);
  }
  return {setScene, draw};
}

function setupQuiz(quiz) {
  const dialog = document.querySelector("dialog");
  const advance = byId("advance");
  function show(i) {
    const item = quiz[i];
    byId("number").textContent = "QUIZ  " + two(i + 1) + " / " + two(quiz.length);
    byId("question").textContent = item.question;
    byId("feedback").textContent = "";
    advance.hidden = true;
    const buttons = item.choices.map((choice, j) => {
      const button = document.createElement("button");
      button.textContent = choice;
      button.onclick = () => {
        buttons.forEach(b => { b.disabled = true });
        buttons[item.answer].className = "correct";
        if (j !== item.answer) button.className = "wrong";
        byId("feedback").textContent = (j === item.answer ? "正解。" :
          "正解は「" + item.choices[item.answer] + "」。") + item.explanation;
        advance.hidden = false;
        advance.focus();
      };
      return button;
    });
    byId("choices").replaceChildren(...buttons);
    advance.textContent = i + 1 === quiz.length ? "解説に戻る" : "次の問題";
    advance.onclick = () => i + 1 === quiz.length ? dialog.close() : show(i + 1);
    dialog.scrollTop = 0;
  }
  return () => {
    show(0);
    dialog.showModal();
  };
}

async function init() {
  const {title, scenes, quiz} = lesson;
  const diagram = createDiagram();
  const test = setupQuiz(quiz);
  byId("title").textContent = document.title = title;
  const seek = byId("seek"), play = byId("play");
  const duration = window.durationSeconds = scenes.length * sceneSeconds;
  seek.max = duration;
  let index = -1, time = 0, frame, alternate = false, displayed;
  const toggle = byId("case");
  toggle.onclick = () => {
    pause();
    alternate = !alternate;
    renderFrame(time);
  };
  function pause() {
    cancelAnimationFrame(frame);
    frame = undefined;
    play.textContent = "再生";
  }
  function renderFrame(seconds) {
    time = THREE.MathUtils.clamp(seconds, 0, duration);
    const i = Math.min(Math.floor(time / sceneSeconds), scenes.length - 1);
    if (index !== i) alternate = false;
    if (video) alternate = time - i * sceneSeconds >= sceneSeconds / 2;
    if (index !== i || alternate !== displayed) {
      displayed = alternate;
      index = i;
      const chapter = scenes[i];
      byId("chapter").textContent = two(i + 1) + " / " + two(scenes.length);
      for (const key of ["file", "explanation"]) byId(key).textContent = chapter[key];
      byId("heading").textContent = chapter.title;
      toggle.textContent = alternate ? "通常の経路に戻る" : "反例を試す　" + chapter.condition;
      toggle.setAttribute("aria-pressed", String(alternate));
      if (alternate) {
        byId("heading").textContent = chapter.condition;
        byId("explanation").textContent = chapter.counterexample;
      }
      diagram.setScene(chapter, alternate ? chapter.stop : undefined);
      byId("prev").disabled = !index;
      byId("next").disabled = index === scenes.length - 1;
    }
    seek.value = time;
    byId("time").textContent = clock(time) + " / " + clock(duration);
    diagram.draw(time - i * sceneSeconds);
  }
  play.onclick = () => {
    if (frame !== undefined) return pause();
    const start = performance.now() - (time === duration ? 0 : time * 1000);
    play.textContent = "一時停止";
    function tick(now) {
      renderFrame((now - start) / 1000);
      if (time < duration) frame = requestAnimationFrame(tick);
      else pause();
    }
    frame = requestAnimationFrame(tick);
  };
  function jump(t) { pause(); renderFrame(t) }
  seek.oninput = () => jump(Number(seek.value));
  byId("prev").onclick = () => jump((index - 1) * sceneSeconds);
  byId("next").onclick = () => jump((index + 1) * sceneSeconds);
  byId("test").onclick = () => { pause(); test() };
  window.renderFrame = renderFrame;
  renderFrame(0);
  await document.fonts.ready;
  new ResizeObserver(() => renderFrame(time)).observe(byId("stage"));
  window.ready = true;
}

init().catch(error => {
  byId("title").textContent = "教材を表示できません。配信ファイルと WebGL 2 の設定をご確認ください。";
  console.error(error);
});
