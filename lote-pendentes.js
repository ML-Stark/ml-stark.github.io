/* ==========================================================================
   ML Soluções — add-on do card "Ainda não lançado"
   v1.0.0 · 2026-12-07

   O que faz:
   1) "lançar" passa a abrir o formulário 100% preenchido — valor, categoria,
      subcategoria, forma de pagamento, cartão e classificação vêm do último
      lançamento do MESMO item na planilha.
   2) Lançamento em lote: marca vários itens fixos e lança de uma vez.
      Aluguel AP, Prestação Corolla e Cemig ficam de fora (valor varia).

   Não toca no app.js. Só lê o que a tela já tem e conversa com a mesma API.
   ========================================================================== */
(function () {
  "use strict";

  var VERSAO = "1.0.0";

  /* Itens cujo valor muda todo mês: nunca entram no lote */
  var VARIAVEIS = ["aluguel ap", "prestacao corolla", "cemig"];

  var marcados = {};

  /* ------------------------------------------------------------------ */
  /* utilidades                                                          */
  /* ------------------------------------------------------------------ */

  function el(id) { return document.getElementById(id); }

  function norm_(s) {
    return String(s == null ? "" : s).toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ").trim();
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function moeda(v) {
    return "R$ " + (Number(v) || 0).toLocaleString("pt-BR", {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
  }

  function paraCampo(v) {
    return (Number(v) || 0).toLocaleString("pt-BR", {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    });
  }

  function ehVariavel(nome) {
    var k = norm_(nome);
    for (var i = 0; i < VARIAVEIS.length; i++) {
      if (k.indexOf(VARIAVEIS[i]) === 0) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* acesso aos dados que a tela já carregou                              */
  /* ------------------------------------------------------------------ */

  /* A tela guarda tudo em localStorage e nos selects. O que precisamos:
     - a lista de lançamentos: vem do select de histórico ou da API.
     Como o app.js é um IIFE fechado, lemos da própria tela o que dá e
     guardamos uma cópia dos lançamentos quando o app os buscar. */

  var cache = { lancamentos: null, categorias: null, cartoes: null, forms: null };

  function categoriasDoSistema() {
    var m = {};
    var sel = el("l-cat");
    if (sel) {
      for (var i = 0; i < sel.options.length; i++) m[sel.options[i].value] = 1;
    }
    return m;
  }

  function subsDe(cat) {
    var sel = el("l-sub");
    var out = [];
    /* se a categoria já está selecionada no formulário, as subs são as dela */
    if (el("l-cat") && el("l-cat").value === cat && sel) {
      for (var i = 0; i < sel.options.length; i++) out.push(sel.options[i].value);
      return out;
    }
    return out;
  }

  function formasDoSistema() {
    var out = [];
    var sel = el("l-forma");
    if (sel) for (var i = 0; i < sel.options.length; i++) out.push(sel.options[i].value);
    return out;
  }

  function cartoesDoSistema() {
    var out = [];
    var sel = el("l-cartao");
    if (sel) {
      for (var i = 0; i < sel.options.length; i++) {
        if (sel.options[i].value) out.push(sel.options[i].value);
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* lançamentos: buscamos nós mesmos pela API, uma vez por carga        */
  /* ------------------------------------------------------------------ */

  var LS_URL = "mls_url", LS_TOKEN = "mls_token";

  function cfg_() {
    try {
      return {
        url: (localStorage.getItem(LS_URL) || "").trim(),
        token: (localStorage.getItem(LS_TOKEN) || "").trim()
      };
    } catch (e) { return { url: "", token: "" }; }
  }

  var lendo = false;

  function carregarLancamentos() {
    if (cache.lancamentos) return Promise.resolve(cache.lancamentos);
    if (lendo) return Promise.resolve(null);
    var c = cfg_();
    if (!c.url || !c.token) return Promise.resolve(null);
    lendo = true;
    var sep = c.url.indexOf("?") > -1 ? "&" : "?";
    var url = c.url + sep + "acao=ler&token=" + encodeURIComponent(c.token);
    return fetch(url, { method: "GET", redirect: "follow" })
      .then(function (r) { return r.text(); })
      .then(function (t) { return JSON.parse(t); })
      .then(function (j) {
        lendo = false;
        if (!j || !j.ok) return null;
        cache.lancamentos = j.lancamentos || [];
        cache.classificacao = j.classificacao || {};
        cache.categorias = j.categorias || {};
        cache.cartoes = j.cartoes || [];
        return cache.lancamentos;
      })
      .catch(function () { lendo = false; return null; });
  }

  /* último lançamento de um item, por descrição normalizada */
  function ultimoDe(nome) {
    var lista = cache.lancamentos || [];
    var alvo = norm_(nome);
    var achado = null;
    for (var i = 0; i < lista.length; i++) {
      var l = lista[i];
      if (norm_(l.descricao) !== alvo) continue;
      if (!achado || String(l.data || "") > String(achado.data || "")) achado = l;
    }
    return achado;
  }

  function classifDe(nome) {
    var tab = cache.classificacao || {};
    var alvo = norm_(nome);
    var chaves = Object.keys(tab);
    for (var i = 0; i < chaves.length; i++) {
      if (norm_(chaves[i]) === alvo) return tab[chaves[i]] || null;
    }
    return null;
  }

  function perfil(nome, tipo) {
    var l = ultimoDe(nome);
    var c = classifDe(nome);
    /* a classificação real da planilha manda; o data-tipo do botão é só reserva */
    var tipoReal = (c && c.tipo ? c.tipo : "") || tipo || "";
    return {
      nome: nome,
      tipo: tipoReal,
      valor: l ? Number(l.valor) || 0 : 0,
      categoria: l ? l.categoria || "" : "",
      subcategoria: l ? l.subcategoria || "" : "",
      forma: l ? l.forma || "" : "",
      cartao: l ? l.cartao || "" : "",
      data: l ? String(l.data || "") : "",
      parcelas: c && c.parcelas ? Number(c.parcelas) || 0 : 0
    };
  }

  /* dia do último lançamento, dentro do mês de referência */
  function dataNoMes(dataHist, mesRef) {
    if (!mesRef) return hojeISO();
    var dia = dataHist ? (+String(dataHist).slice(8, 10) || 1) : 1;
    var y = +mesRef.slice(0, 4), m = +mesRef.slice(5, 7);
    var ultimo = new Date(y, m, 0).getDate();
    if (dia > ultimo) dia = ultimo;
    return mesRef + "-" + (dia < 10 ? "0" + dia : dia);
  }

  function hojeISO() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }

  function mesRefAtual() {
    var sel = el("dash-mes");
    if (sel && sel.value && sel.value !== "todos") return sel.value;
    return hojeISO().slice(0, 7);
  }

  /* ------------------------------------------------------------------ */
  /* 1) preencher o formulário                                           */
  /* ------------------------------------------------------------------ */

  function setSelect(id, valor) {
    var s = el(id);
    if (!s || !valor) return false;
    s.value = valor;
    if (s.value === valor) {
      s.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    /* tenta casar ignorando acento/caixa */
    var alvo = norm_(valor);
    for (var i = 0; i < s.options.length; i++) {
      if (norm_(s.options[i].value) === alvo) {
        s.selectedIndex = i;
        s.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      }
    }
    return false;
  }

  function preencher(nome, tipo, mesRef) {
    var p = perfil(nome, tipo);
    var mes = mesRef || mesRefAtual();

    var d = el("l-desc"); if (d) d.value = p.nome;

    var v = el("l-valor");
    if (v) v.value = p.valor ? paraCampo(p.valor) : "";

    var data = el("l-data");
    if (data) data.value = dataNoMes(p.data, mes);

    if (p.categoria) {
      var cat = el("l-cat");
      if (cat) {
        cat.value = p.categoria;
        if (cat.value !== p.categoria) {
          var alvoC = norm_(p.categoria);
          for (var i = 0; i < cat.options.length; i++) {
            if (norm_(cat.options[i].value) === alvoC) { cat.selectedIndex = i; break; }
          }
        }
        cat.dispatchEvent(new Event("change", { bubbles: true }));
        if (p.subcategoria) setSelect("l-sub", p.subcategoria);
      }
    }

    if (p.forma) setSelect("l-forma", p.forma);
    if (p.cartao) setSelect("l-cartao", p.cartao);
    if (p.tipo) {
      setSelect("l-classif", p.tipo);
      if (p.tipo === "Parcelado" && p.parcelas) {
        var par = el("l-parcelas");
        if (par) par.value = p.parcelas;
      }
    }

    /* tipo despesa */
    var desp = el("t-desp");
    if (desp && !desp.classList.contains("on-desp")) desp.click();

    var erro = el("lanc-erro"); if (erro) erro.classList.add("hidden");
    var ok = el("lanc-ok"); if (ok) ok.classList.add("hidden");

    var faltando = [];
    if (!p.valor) faltando.push("valor");
    if (!p.categoria) faltando.push("categoria");
    if (p.forma === "Cartão de Crédito" && !p.cartao) faltando.push("cartão");

    if (faltando.length) {
      aviso("Preenchi o que achei do histórico. Falta informar: " + faltando.join(", ") + ".");
    } else {
      aviso("Preenchido com o último lançamento de " + p.nome + " (" + moeda(p.valor) + "). Confira e confirme.");
    }
    return p;
  }

  function aviso(txt, erro) {
    var box = el("addon-aviso");
    if (!box) {
      box = document.createElement("div");
      box.id = "addon-aviso";
      box.style.cssText = "margin-top:10px;padding:10px 12px;border-radius:9px;font-size:.82rem;line-height:1.4";
      var form = el("form-lanc");
      if (form) form.insertBefore(box, form.firstChild);
    }
    box.textContent = txt;
    box.style.background = erro ? "#3f1d1d" : "#0d2d1a";
    box.style.border = "1px solid " + (erro ? "#7f1d1d" : "#166534");
    box.style.color = erro ? "#fca5a5" : "#86efac";
    box.style.display = "block";
  }

  /* ------------------------------------------------------------------ */
  /* 2) lançamento em lote                                               */
  /* ------------------------------------------------------------------ */

  function selecionados() {
    return Object.keys(marcados).filter(function (k) { return marcados[k]; });
  }

  function atualizarBarra() {
    var barra = el("addon-barra");
    if (!barra) return;
    var n = selecionados().length;
    if (!n) { barra.style.display = "none"; return; }
    barra.style.display = "flex";
    var soma = 0;
    selecionados().forEach(function (nome) { soma += perfil(nome, "").valor || 0; });
    var resumo = el("addon-resumo");
    if (resumo) resumo.innerHTML = "<b>" + n + "</b> selecionado(s) · " + moeda(soma);
  }

  function marcar(nome, on) {
    marcados[nome] = !!on;
    atualizarBarra();
  }

  function lancarLote() {
    var nomes = selecionados();
    if (!nomes.length) return;

    var mes = mesRefAtual();
    var itens = [], problemas = [];
    var formas = formasDoSistema();

    nomes.forEach(function (nome) {
      var p = perfil(nome, "");
      var forma = p.forma || (formas.indexOf("Cartão de Débito") > -1 ? "Cartão de Débito" : "");
      if (!p.valor || !p.categoria || !p.subcategoria || !forma ||
          (forma === "Cartão de Crédito" && !p.cartao)) {
        problemas.push(nome);
        return;
      }
      itens.push({
        data: dataNoMes(p.data, mes),
        descricao: p.nome,
        categoria: p.categoria,
        subcategoria: p.subcategoria,
        valor: p.valor,
        tipo: "despesa",
        forma: forma,
        cartao: forma === "Cartão de Crédito" ? p.cartao : ""
      });
    });

    var erroBox = el("addon-erro"), okBox = el("addon-ok");
    if (okBox) okBox.style.display = "none";

    if (problemas.length && erroBox) {
      erroBox.textContent = "Sem dados para lançar em lote: " + problemas.join(", ") +
        ". Lance esses pelo formulário.";
      erroBox.style.display = "block";
    } else if (erroBox) {
      erroBox.style.display = "none";
    }

    if (!itens.length) return;

    var btn = el("addon-btn-lote");
    var original = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Gravando " + itens.length + "…";

    var c = cfg_();
    fetch(c.url, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ token: c.token, acao: "lancar", itens: itens })
    })
      .then(function (r) { return r.text(); })
      .then(function (t) { return JSON.parse(t); })
      .then(function (j) {
        if (!j || !j.ok) throw new Error((j && j.erro) || "Falha ao gravar.");
        var res = j.resultados || [];
        var ok = res.filter(function (r) { return r.status === "ok"; }).length;
        var dup = res.filter(function (r) { return r.status === "duplicado"; }).length;
        var inv = res.filter(function (r) { return r.status === "invalido"; }).length;
        var msg = ok + " lançamento(s) gravado(s).";
        if (dup) msg += " " + dup + " já existia(m) — não dupliquei.";
        if (inv) msg += " " + inv + " recusado(s) pela planilha.";
        if (okBox) {
          okBox.textContent = msg;
          okBox.style.display = "block";
          okBox.style.background = inv ? "#3f2d0d" : "#0d2d1a";
          okBox.style.border = "1px solid " + (inv ? "#78350f" : "#166534");
          okBox.style.color = inv ? "#fcd34d" : "#86efac";
        }
        marcados = {};
        document.querySelectorAll(".addon-chk").forEach(function (c2) { c2.checked = false; });
        atualizarBarra();
        cache.lancamentos = null;
        var fab = document.querySelector('[data-fin-tab="historico"]');
        if (fab) setTimeout(function () { fab.click(); }, 1200);
      })
      .catch(function (err) {
        if (erroBox) {
          erroBox.textContent = err.message;
          erroBox.style.display = "block";
        }
      })
      .then(function () {
        btn.disabled = false;
        btn.textContent = original;
      });
  }

  /* ------------------------------------------------------------------ */
  /* 3) acoplar ao card que o app renderiza                               */
  /* ------------------------------------------------------------------ */

  function acoplar() {
    /* a tabela do card de pendentes tem botões .btn-lancar-pend */
    var botoes = document.querySelectorAll(".btn-lancar-pend");
    if (!botoes.length) return;

    var tabela = botoes[0].closest("table");
    if (!tabela) return;

    /* evita acoplar duas vezes */
    if (tabela.dataset.addon === "ok") {
      /* a tela foi re-renderizada: reaplica estado dos checkboxes */
      aplicarEstado();
      return;
    }

    var card = tabela.closest(".card-box") || tabela.parentNode;

    /* cabeçalho: nova coluna de seleção + coluna de valor */
    var thead = tabela.tHead && tabela.tHead.rows[0];
    if (thead && thead.dataset.addonHead !== "ok") {
      var thVazio = document.createElement("th");
      thVazio.style.width = "34px";
      thead.insertBefore(thVazio, thead.cells[0]);
      var thValor = document.createElement("th");
      thValor.className = "num";
      thValor.textContent = "Valor do mês";
      var thAcao = thead.cells[thead.cells.length - 1];
      thead.insertBefore(thValor, thAcao);
      thead.dataset.addonHead = "ok";
    }

    /* linhas */
    var linhas = tabela.tBodies[0] ? tabela.tBodies[0].rows : [];
    for (var i = 0; i < linhas.length; i++) {
      var tr = linhas[i];
      if (tr.dataset.addon === "ok") continue;
      var botao = tr.querySelector(".btn-lancar-pend");
      if (!botao) continue;
      var nome = botao.getAttribute("data-nome");
      var tipo = botao.getAttribute("data-tipo");

      var tdChk = document.createElement("td");
      if (ehVariavel(nome)) {
        tdChk.innerHTML = '<span class="muted-txt" title="Valor varia todo mês">—</span>';
      } else {
        var chk = document.createElement("input");
        chk.type = "checkbox";
        chk.className = "addon-chk";
        chk.setAttribute("data-nome", nome);
        chk.style.cssText = "width:16px;height:16px;cursor:pointer";
        chk.addEventListener("change", function () {
          marcar(this.getAttribute("data-nome"), this.checked);
        });
        tdChk.appendChild(chk);
      }
      tr.insertBefore(tdChk, tr.cells[0]);

      var tdValor = document.createElement("td");
      tdValor.className = "num addon-valor";
      tdValor.innerHTML = '<span class="muted-txt">…</span>';
      var tdAcao = tr.cells[tr.cells.length - 1];
      tr.insertBefore(tdValor, tdAcao);

      /* o clique no "lançar" passa a preencher tudo */
      (function (nomeItem, tipoItem, botaoEl) {
        var novo = botaoEl.cloneNode(true);
        botaoEl.parentNode.replaceChild(novo, botaoEl);
        novo.addEventListener("click", function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          var aba = document.querySelector('[data-fin-tab="lancamento"]');
          if (aba) aba.click();
          preencher(nomeItem, tipoItem, mesRefAtual());
          var campo = el("l-valor");
          if (campo) campo.focus();
        });
      })(nome, tipo, botao);

      tr.dataset.addon = "ok";
    }

    /* barra do lote */
    if (!el("addon-barra")) {
      var barra = document.createElement("div");
      barra.id = "addon-barra";
      barra.style.cssText = "display:none;margin-top:12px;padding:12px;border-radius:10px;" +
        "background:#0b1220;border:1px solid #1f2a3a;gap:10px;align-items:center;flex-wrap:wrap";
      barra.innerHTML =
        '<span id="addon-resumo" style="font-size:.85rem"></span>' +
        '<button id="addon-btn-lote" class="btn-p" style="padding:9px 16px;font-size:.82rem;margin-left:auto">Lançar selecionados</button>';
      var alvo = tabela.closest(".tbl-wrap") || tabela;
      alvo.parentNode.insertBefore(barra, alvo.nextSibling);
      el("addon-btn-lote").addEventListener("click", lancarLote);
    }
    if (!el("addon-erro")) {
      var e = document.createElement("div");
      e.id = "addon-erro";
      e.style.cssText = "display:none;margin-top:10px;font-size:.82rem;color:#fca5a5";
      if (el("addon-barra")) el("addon-barra").parentNode.insertBefore(e, el("addon-barra").nextSibling);
    }
    if (!el("addon-ok")) {
      var o = document.createElement("div");
      o.id = "addon-ok";
      o.style.cssText = "display:none;margin-top:10px;padding:10px 12px;border-radius:9px;font-size:.82rem";
      if (el("addon-erro")) el("addon-erro").parentNode.insertBefore(o, el("addon-erro").nextSibling);
    }

    var helper = card ? card.querySelector(".helper") : null;
    if (helper) {
      helper.textContent = "Os campos vêm do seu último lançamento do mesmo item. " +
        "Aluguel AP, Prestação Corolla e Cemig variam todo mês e ficam fora do lote. " +
        "Os cards de total somam apenas o que está lançado.";
    }

    tabela.dataset.addon = "ok";
    preencherValores();
  }

  /* busca os lançamentos e mostra o valor de cada linha */
  function preencherValores() {
    carregarLancamentos().then(function (lista) {
      if (!lista) {
        document.querySelectorAll(".addon-valor").forEach(function (td) {
          td.innerHTML = '<span class="muted-txt" title="Não foi possível ler o histórico agora">—</span>';
        });
        var av = el("addon-erro");
        if (av && av.style.display !== "block") {
          av.textContent = "Não consegui ler seu histórico agora. O botão \"lançar\" vai abrir o formulário " +
            "com o que estiver na tela; confira valor, categoria e cartão antes de gravar.";
          av.style.display = "block";
          av.style.color = "#fcd34d";
        }
        return;
      }
      var avOk = el("addon-erro");
      if (avOk && avOk.style.color === "rgb(252, 211, 77)") {
        avOk.style.display = "none";
        avOk.textContent = "";
      }
      document.querySelectorAll(".addon-chk").forEach(function (chk) {
        var nome = chk.getAttribute("data-nome");
        var p = perfil(nome, "");
        var td = chk.closest("tr").querySelector(".addon-valor");
        if (td) {
          td.innerHTML = p.valor
            ? esc(moeda(p.valor))
            : '<span class="muted-txt">sem histórico</span>';
        }
      });
      /* linhas sem checkbox (variáveis) também mostram o valor */
      document.querySelectorAll("tbody tr[data-addon]").forEach(function (tr) {
        var td = tr.querySelector(".addon-valor");
        if (!td || td.textContent.trim() !== "…") return;
        var b = tr.querySelector(".btn-lancar-pend");
        if (!b) return;
        var p = perfil(b.getAttribute("data-nome"), "");
        td.innerHTML = p.valor ? esc(moeda(p.valor)) : '<span class="muted-txt">sem histórico</span>';
      });
    });
  }

  function aplicarEstado() {
    document.querySelectorAll(".addon-chk").forEach(function (chk) {
      var n = chk.getAttribute("data-nome");
      chk.checked = !!marcados[n];
    });
    atualizarBarra();
  }

  /* o card é re-renderizado a cada carga; observamos o DOM */
  var agendado = false;
  function agendar() {
    if (agendado) return;
    agendado = true;
    setTimeout(function () { agendado = false; acoplar(); }, 250);
  }

  function iniciar() {
    if (typeof MutationObserver === "undefined") return;
    var obs = new MutationObserver(agendar);
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(acoplar, 800);
    setTimeout(acoplar, 2000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else {
    iniciar();
  }

  /* exposto para conferência */
  window.__addonLote = { versao: VERSAO, acoplar: acoplar, sel: selecionados };
})();
