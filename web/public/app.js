// Fixture behaviour: validates input and renders it as text (ASVS 2.2.1, 3.2.2).
const form = document.getElementById("check");
const input = document.getElementById("name");
const result = document.getElementById("result");

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = input.value.trim();
  if (value.length === 0) {
    input.setAttribute("aria-invalid", "true");
    result.textContent = "Skriv et navn.";
    return;
  }
  input.removeAttribute("aria-invalid");
  result.textContent = `Modtaget: ${value}`;
});
