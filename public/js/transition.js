document.addEventListener("DOMContentLoaded", () => {
  const page = document.getElementById("page-transition");
  const loader = document.getElementById("page-loader");

  document.querySelectorAll("a").forEach(link => {
    if (
      link.hostname === window.location.hostname &&
      !link.hasAttribute("target") &&
      !link.href.includes("#")
    ) {
      link.addEventListener("click", e => {
        e.preventDefault();

        page.classList.add("page-exit");
        loader.classList.add("active");

        setTimeout(() => {
          window.location.href = link.href;
        }, 300);
      });
    }
  });
});
