(function (root) {
  "use strict";

  var API_ENDPOINT = "https://precoremedio.com/v1/medicamentos";
  var SOURCE_ORIGIN = "https://precoremedio.com";
  var MAX_RESULTS = 20;
  var MIN_QUERY_LENGTH = 2;
  var MAX_QUERY_LENGTH = 120;
  var TIMEOUT_MS = 12000;

  function makeUrl(query, mode) {
    var field = mode === "substancia" ? "substancia" : "nome";
    return API_ENDPOINT + "?" + field + "=" + encodeURIComponent(String(query || "").trim());
  }

  function parsePayload(payload) {
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.resultados)) {
      throw new Error("Formato de resposta inesperado.");
    }
    return {
      items: payload.resultados.slice(0, MAX_RESULTS),
      total: Number.isFinite(Number(payload.total)) && Number(payload.total) >= 0 ? Number(payload.total) : null,
      limit: Number.isFinite(Number(payload.limite)) && Number(payload.limite) > 0 ? Number(payload.limite) : MAX_RESULTS
    };
  }

  function safeProductUrl(value) {
    if (typeof value !== "string" || !value) return "";
    try {
      var url = new URL(value);
      if (url.protocol !== "https:" || url.origin !== SOURCE_ORIGIN || url.username || url.password) return "";
      return url.href;
    } catch (error) {
      return "";
    }
  }

  function formatPrice(value) {
    if (value === null || value === undefined || value === "") return "";
    var number = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(number) || number < 0) return "";
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(number);
  }

  function element(doc, tag, className, text) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function renderMessage(doc, target, text, className) {
    clear(target);
    target.appendChild(element(doc, "p", className || "mut", text));
  }

  function addMeta(doc, card, label, value) {
    if (value === null || value === undefined || String(value).trim() === "") return;
    var row = element(doc, "p", "public-med-meta");
    row.appendChild(element(doc, "strong", "", label + ": "));
    row.appendChild(doc.createTextNode(String(value)));
    card.appendChild(row);
  }

  function renderResults(doc, target, parsed) {
    clear(target);
    if (!parsed.items.length) {
      target.appendChild(element(doc, "p", "med-empty", "Nenhum resultado encontrado. Tente outro nome ou princípio ativo."));
      return;
    }

    var summary = parsed.total !== null && parsed.total > parsed.items.length
      ? "Exibindo " + parsed.items.length + " de " + parsed.total + " resultados. A API limita cada busca a até " + parsed.limit + "."
      : "Encontrados " + parsed.items.length + " resultado(s). A API limita cada busca a até " + parsed.limit + ".";
    target.appendChild(element(doc, "p", "public-med-summary", summary));

    parsed.items.forEach(function (item) {
      item = item && typeof item === "object" ? item : {};
      var card = element(doc, "article", "public-med-result");
      card.appendChild(element(doc, "h3", "", item.produto || "Produto sem nome informado"));
      addMeta(doc, card, "Princípio(s) ativo(s)", item.substancia);
      addMeta(doc, card, "Laboratório", item.laboratorio);
      addMeta(doc, card, "Apresentação", item.apresentacao);
      addMeta(doc, card, "Tarja informada pela fonte", item.tarja);
      addMeta(doc, card, "EAN", item.ean);

      var prices = item.precos && typeof item.precos === "object" ? item.precos : {};
      var priceParts = [
        ["PF (0%)", formatPrice(prices.pf_0)],
        ["PMC (0%)", formatPrice(prices.pmc_0)],
        ["PMC (ICMS 18%)", formatPrice(prices.pmc_18)]
      ].filter(function (entry) { return Boolean(entry[1]); });
      if (priceParts.length) addMeta(doc, card, "Preços listados", priceParts.map(function (entry) { return entry[0] + " " + entry[1]; }).join(" · "));

      var productUrl = safeProductUrl(item.url);
      if (productUrl) {
        var link = element(doc, "a", "lnk", "Ver este item no Preço Remédio");
        link.href = productUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        card.appendChild(link);
      } else {
        card.appendChild(element(doc, "p", "registry-meta", "A fonte não forneceu um link válido para este item."));
      }
      target.appendChild(card);
    });
  }

  function bind(doc, fetcher) {
    doc = doc || root.document;
    if (!doc) return function () {};
    var input = doc.getElementById("publicMedicineQuery");
    var button = doc.getElementById("publicMedicineSearch");
    var target = doc.getElementById("publicMedicineResults");
    if (!input || !button || !target) return function () {};

    var requestFn = fetcher || (root.fetch && root.fetch.bind(root));
    var requestId = 0;
    var activeController = null;

    async function search() {
      var query = String(input.value || "").trim();
      var id = ++requestId;
      button.disabled = false;
      if (activeController) activeController.abort();
      activeController = null;

      if (query.length < MIN_QUERY_LENGTH) {
        renderMessage(doc, target, "Digite pelo menos 2 caracteres para pesquisar.", "warn");
        return;
      }
      if (query.length > MAX_QUERY_LENGTH) {
        renderMessage(doc, target, "A busca pode ter no máximo 120 caracteres.", "warn");
        return;
      }
      if (!requestFn) {
        renderMessage(doc, target, "A pesquisa não está disponível neste navegador.", "warn");
        return;
      }

      var controller = typeof root.AbortController === "function" ? new root.AbortController() : null;
      activeController = controller;
      var timedOut = false;
      var timer = root.setTimeout(function () {
        timedOut = true;
        if (controller) controller.abort();
      }, TIMEOUT_MS);
      button.disabled = true;
      renderMessage(doc, target, "Consultando o catálogo público…", "mut");

      try {
        var mode = doc.getElementById("publicMedicineMode");
        var response = await requestFn(makeUrl(query, mode && mode.value), {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller ? controller.signal : undefined,
          cache: "no-store"
        });
        if (id !== requestId) return;
        if (!response || !response.ok) {
          if (response && response.status === 429) throw new Error("A fonte limitou temporariamente as consultas. Aguarde um pouco e tente novamente.");
          if (response && response.status >= 500) throw new Error("A fonte está temporariamente indisponível. Tente novamente mais tarde.");
          throw new Error("A consulta falhou (HTTP " + (response && response.status ? response.status : "sem resposta") + ").");
        }
        var payload;
        try {
          payload = await response.json();
        } catch (error) {
          throw new Error("A fonte retornou uma resposta que não pôde ser lida.");
        }
        if (id !== requestId) return;
        renderResults(doc, target, parsePayload(payload));
      } catch (error) {
        if (id !== requestId) return;
        var message = timedOut
          ? "A consulta demorou demais. Verifique a conexão e tente novamente."
          : (error && error.message ? error.message : "Não foi possível consultar a fonte. Verifique a conexão e tente novamente.");
        renderMessage(doc, target, message, "warn");
      } finally {
        root.clearTimeout(timer);
        if (id === requestId) {
          activeController = null;
          button.disabled = false;
        }
      }
    }

    button.addEventListener("click", search);
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        search();
      }
    });
    return search;
  }

  var api = {
    endpoint: API_ENDPOINT,
    makeUrl: makeUrl,
    parsePayload: parsePayload,
    safeProductUrl: safeProductUrl,
    formatPrice: formatPrice,
    renderResults: renderResults,
    bind: bind
  };
  root.PublicMedicineSearch = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
