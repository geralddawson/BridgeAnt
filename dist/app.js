const navButtons = document.querySelectorAll(".nav-button");

for (const button of navButtons) {
  button.addEventListener("click", () => {
    for (const item of navButtons) {
      item.classList.remove("is-active");
    }
    button.classList.add("is-active");
  });
}
