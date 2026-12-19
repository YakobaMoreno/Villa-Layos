"use strict";
const profileData = JSON.parse(document.getElementById("profile-data").textContent);
document.querySelectorAll("section[data-profile]").forEach((section) => {
  const svg = section.querySelector("svg");
  const points = profileData.profiles[Number(section.dataset.profile)].points;
  const update = (clientX, clientY) => {
    const position = new DOMPoint(clientX, clientY).matrixTransform(svg.getScreenCTM().inverse());
    const distance = Math.max(0, Math.min(profileData.xmax, (position.x - 75) / 840 * profileData.xmax));
    const p = points.reduce((best, item) => Math.abs(item.distance - distance) < Math.abs(best.distance - distance) ? item : best);
    const x = 75 + p.distance / profileData.xmax * 840;
    const cursor = svg.querySelector(".cursor");
    cursor.setAttribute("x1", x); cursor.setAttribute("x2", x); cursor.setAttribute("visibility", "visible");
    section.querySelector("output").textContent = `Distancia: ${p.distance.toFixed(2)} m · Cota: ${p.z.toFixed(2)} m · muestra del MDT02`;
  };
  svg.addEventListener("pointermove", (event) => update(event.clientX, event.clientY));
  svg.addEventListener("pointerdown", (event) => update(event.clientX, event.clientY));
});
