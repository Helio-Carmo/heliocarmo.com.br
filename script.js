// heliocarmo.com.br · interações leves (sem bibliotecas)

(function () {
  document.documentElement.classList.remove("no-js");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Ano atual no rodapé
  document.getElementById("year").textContent = new Date().getFullYear();

  // Cabeçalho ganha fundo ao rolar
  const header = document.querySelector(".header");
  const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 10);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  // Menu mobile
  const toggle = document.querySelector(".nav__toggle");
  const menu = document.getElementById("menu");
  const setMenu = (open) => {
    menu.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Fechar menu" : "Abrir menu");
  };
  toggle.addEventListener("click", () => setMenu(!menu.classList.contains("is-open")));
  menu.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => setMenu(false)));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });

  // Revelar elementos ao entrar na tela
  const items = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !reduceMotion) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    items.forEach((el) => io.observe(el));
  } else {
    items.forEach((el) => el.classList.add("is-visible"));
  }

  // Efeito de digitação no hero
  const typed = document.getElementById("typed");
  const words = ["automação de processos", "IA aplicada a documentos", "dashboards em Power BI", "aplicações web", "melhoria contínua"];
  if (typed && !reduceMotion) {
    let w = 0, c = words[0].length, deleting = true;
    const tick = () => {
      const word = words[w];
      c += deleting ? -1 : 1;
      typed.textContent = word.slice(0, c);
      let delay = deleting ? 35 : 70;
      if (!deleting && c === word.length) { deleting = true; delay = 2000; }
      else if (deleting && c === 0) { deleting = false; w = (w + 1) % words.length; delay = 300; }
      setTimeout(tick, delay);
    };
    setTimeout(tick, 2000);
  }

  // Entrada discreta da área privada: 5 toques rápidos no "HC" do logo, ou digitar "painel".
  // Isso só esconde a porta. Quem protege os dados é o login com autenticador.
  const abrirPainel = () => { window.location.href = "painel/"; };
  const marca = document.querySelector(".logo__mark");
  let toques = 0, zerar;
  if (marca) {
    marca.addEventListener("click", () => {
      toques += 1;
      clearTimeout(zerar);
      zerar = setTimeout(() => { toques = 0; }, 1500);
      if (toques >= 5) abrirPainel();
    });
  }
  let digitado = "";
  document.addEventListener("keydown", (e) => {
    if (e.key.length !== 1 || e.target.closest("input, textarea, select")) return;
    digitado = (digitado + e.key.toLowerCase()).slice(-6);
    if (digitado === "painel") abrirPainel();
  });

  // Envio do formulário sem sair da página (Web3Forms)
  const form = document.getElementById("contact-form");
  const status = form.querySelector(".form__status");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    status.className = "form__status";
    status.textContent = "Enviando...";
    try {
      const res = await fetch(form.action, {
        method: "POST",
        headers: { Accept: "application/json" },
        body: new FormData(form),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.message);
      status.classList.add("ok");
      status.textContent = "Mensagem enviada! Respondo em breve.";
      form.reset();
    } catch (err) {
      status.classList.add("err");
      status.textContent = "Não foi possível enviar. Escreva para contato@heliocarmo.com.br.";
    } finally {
      btn.disabled = false;
    }
  });
})();
