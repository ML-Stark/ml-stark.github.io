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

  /* Itens já lançados que o usuário tirou da lista (salvos neste aparelho).
     Reincluir = apagar a marca. */
  var LS_IGN = "mls_ignorados_pend";

  var marcados = {};

  function ignorados() {
    try {
      var j = JSON.parse(localStorage.getItem(LS_IGN) || "{}");
      return j && typeof j === "object" ? j : {};
    } catch (e) { return {}; }
  }

  function gravarIgnorados(obj) {
    try { localStorage.setItem(LS_IGN, JSON.stringify(obj)); } catch (e) {}
  }

  function chaveIgn(nome, mes) {
    return norm_(nome) + "|" + (mes || "");
  }

  function estaIgnorado(nome, mes) {
    return !!ignorados()[chaveIgn(nome, mes)];
  }

  function ignorar(nome, mes) {
    var m = ignorados();
    m[chaveIgn(nome, mes)] = { nome: nome, mes: mes, quando: new Date().toISOString() };
    gravarIgnorados(m);
  }

  function reincluir(nome, mes) {
    var m = ignorados();
    delete m[chaveIgn(nome, mes)];
    gravarIgnorados(m);
  }

  /* mesma família de nome: "shopee" casa com "Shopee natal" */
  function mesmaFamilia(a, b) {
    var x = norm_(a), y = norm_(b);
    if (!x || !y) return false;
    if (x === y) return true;
    var menor = x.length <= y.length ? x : y;
    var maior = x.length <= y.length ? y : x;
    return menor.length >= 4 && maior.indexOf(menor) === 0;
  }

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

  /* Lançamentos que pertencem ao item.
     Primeiro tenta o nome exato; se não houver nenhum, aceita a mesma família
     ("Shopee" reconhece "Shopee natal") — é o caso de quem renomeia ao lançar. */
  function lancamentosDoItem(nome) {
    var lista = cache.lancamentos || [];
    var exatos = [];
    for (var i = 0; i < lista.length; i++) {
      if (norm_(lista[i].descricao) === norm_(nome)) exatos.push(lista[i]);
    }
    if (exatos.length) return exatos;
    var familia = [];
    for (var j = 0; j < lista.length; j++) {
      if (mesmaFamilia(lista[j].descricao, nome)) familia.push(lista[j]);
    }
    return familia;
  }

  /* último lançamento de um item */
  function ultimoDe(nome) {
    var lista = lancamentosDoItem(nome);
    var achado = null;
    for (var i = 0; i < lista.length; i++) {
      if (!achado || String(lista[i].data || "") > String(achado.data || "")) achado = lista[i];
    }
    return achado;
  }

  /* O item já apareceu no mês?

     Casa pelo NOME: exato primeiro; na mesma família depois ("Shopee"
     reconhece "Shopee natal", que é o caso de quem renomeia ao lançar).

     NÃO se casa por valor. Testado: "Condominio" pendente e "Vaga condominio"
     já lançada, ambas R$ 150 — casar por valor esconderia um item que não foi
     lançado. Falso positivo aqui é pior que item sobrando na lista. */
  function jaLancadoNoMes(nome, mes, valorEsperado) {
    if (!mes) return false;
    var doItem = lancamentosDoItem(nome);
    for (var i = 0; i < doItem.length; i++) {
      var l = doItem[i];
      if (!l || !l.mes) continue;
      if (String(l.mes).slice(0, 7) !== String(mes).slice(0, 7)) continue;
      return true;
    }
    return false;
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

  /* Um item sai da lista quando: já foi lançado neste mês, ou o usuário
     mandou tirar. Dos dois jeitos ele vira uma linha recolhida, que pode ser
     reaberta — nada desaparece sem explicação. */
  function porQueSair(nome, mes) {
    if (estaIgnorado(nome, mes)) return "oculto";
    var valor = perfil(nome, "").valor;
    if (jaLancadoNoMes(nome, mes, valor)) return "lancado";
    return "";
  }

  function contarOcultos() {
    return document.querySelectorAll('tr[data-fora="1"]').length;
  }

  function atualizarRodape(lista) {
    var alvo = el("addon-ocultos");
    if (!alvo) return;
    var n = contarOcultos();
    if (!n) { alvo.style.display = "none"; return; }
    alvo.style.display = "block";
    alvo.innerHTML = '<span class="muted-txt" style="font-size:.78rem">' + n +
      ' item(ns) fora da lista · <a href="#" id="addon-mostrar-todos" style="color:#93c5fd">mostrar todos</a></span>';
    var link = el("addon-mostrar-todos");
    if (link) {
      link.addEventListener("click", function (ev) {
        ev.preventDefault();
        document.querySelectorAll('tr[data-fora="1"]').forEach(function (tr) {
          tr.style.opacity = "0.85";
          tr.dataset.forcado = "1";
          tr.style.display = "";
        });
        /* reavalia cada linha forçada para remontar os controles */
        document.querySelectorAll('tr[data-forcado="1"]').forEach(function (tr) {
          if (tr.dataset.restaurado === "1") return;
          tr.dataset.restaurado = "1";
          var b = tr.querySelector(".btn-lancar-pend");
          if (b && b.dataset.addonBtn !== "1") montarControles(tr, b);
        });
        alvo.style.display = "none";
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* 3) acoplar ao card que o app renderiza                               */
  /* ------------------------------------------------------------------ */

  /* monta o "lançar" (preenchido) e o "excluir" de uma linha */
  function montarControles(tr, botao, nomeParam, tipoParam) {
    if (!botao || botao.dataset.addonBtn === "1") return;
    var nome = nomeParam || botao.getAttribute("data-nome");
    var tipo = tipoParam || botao.getAttribute("data-tipo");
    var td = botao.parentNode;

    var novo = botao.cloneNode(true);
    novo.dataset.addonBtn = "1";
    botao.parentNode.replaceChild(novo, botao);
    novo.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      var aba = document.querySelector('[data-fin-tab="lancamento"]');
      if (aba) aba.click();
      preencher(nome, tipo, mesRefAtual());
      var campo = el("l-valor");
      if (campo) campo.focus();
    });

    /* botão de excluir da lista */
    if (!td.querySelector(".addon-excluir")) {
      var x = document.createElement("button");
      x.className = "btn-s addon-excluir";
      x.type = "button";
      x.title = "Tirar este item da lista de pendentes";
      x.setAttribute("aria-label", "Excluir " + nome + " da lista");
      x.style.cssText = "padding:5px 9px;font-size:.75rem;margin-left:6px;color:#fca5a5;border-color:#7f1d1d";
      x.textContent = "×";
      x.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        excluirDaLista(tr, nome);
      });
      td.appendChild(x);
    }
  }

  /* ------------------------ excluir da lista ------------------------ */

  var ultimaAcao = null;

  function excluirDaLista(tr, nome) {
    var mes = mesRefAtual();
    var jaEstava = tr.dataset.motivo === "lancado";
    ignorar(nome, mes);
    tr.dataset.fora = "1";
    tr.dataset.motivo = "oculto";
    tr.style.display = "none";
    atualizarRodape();

    ultimaAcao = { nome: nome, mes: mes };
    avisoRodape('"' + nome + '" saiu da lista de ' + mesLabelCurto(mes) + ".", true);
  }

  function mesLabelCurto(mes) {
    if (!mes) return "pendentes";
    var m = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    var p = String(mes).split("-");
    return (m[+p[1] - 1] || p[1]) + "/" + p[0];
  }

  /* faixa fina no fim do card com "desfazer" */
  function avisoRodape(txt, comDesfazer) {
    var box = el("addon-rodape");
    if (!box) {
      box = document.createElement("div");
      box.id = "addon-rodape";
      var barra = el("addon-barra");
      if (barra && barra.parentNode) barra.parentNode.insertBefore(box, barra);
      else return;
    }
    box.style.cssText = "margin-top:10px;padding:9px 12px;border-radius:9px;font-size:.8rem;" +
      "background:#0b1220;border:1px solid #1f2a3a;color:#cbd5e1;display:flex;gap:10px;align-items:center;flex-wrap:wrap";
    box.innerHTML = "<span>" + esc(txt) + "</span>" +
      (comDesfazer ? '<a href="#" id="addon-desfazer" style="color:#93c5fd">desfazer</a>' : "");
    box.style.display = "flex";
    var link = el("addon-desfazer");
    if (link) {
      link.addEventListener("click", function (ev) {
        ev.preventDefault();
        if (!ultimaAcao) return;
        reincluir(ultimaAcao.nome, ultimaAcao.mes);
        box.style.display = "none";
        ultimaAcao = null;
        recarregarLista();
      });
    }
    clearTimeout(avisoRodape._t);
    avisoRodape._t = setTimeout(function () {
      var b = el("addon-rodape");
      if (b && !ultimaAcao) b.style.display = "none";
    }, 12000);
  }

  /* refaz o card inteiro depois de mexer na lista */
  function recarregarLista() {
    var tabela = document.querySelector("table.tbl[data-addon]") ||
                 document.querySelector("table.tbl");
    if (!tabela) return;
    tabela.dataset.addon = "";
    var thead = tabela.tHead && tabela.tHead.rows[0];
    if (thead) thead.dataset.addonHead = "";
    var tb = tabela.tBodies[0];
    if (tb) {
      for (var i = 0; i < tb.rows.length; i++) {
        var tr = tb.rows[i];
        tr.dataset.addon = "";
        tr.dataset.fora = "";
        tr.dataset.motivo = "";
        tr.dataset.forcado = "";
        tr.dataset.restaurado = "";
        tr.style.display = "";
        tr.style.opacity = "";
        /* tira as colunas que o add-on criou */
        var chk = tr.querySelector("td .addon-chk");
        if (chk && chk.closest("td")) chk.closest("td").remove();
        var va = tr.querySelector(".addon-valor");
        if (va) va.remove();
        var xb = tr.querySelector(".addon-excluir");
        if (xb) xb.remove();
        var lb = tr.querySelector(".btn-lancar-pend");
        if (lb) lb.dataset.addonBtn = "";
      }
    }
    /* recria os cabeçalhos extras */
    if (thead) {
      while (thead.cells.length > 3) thead.removeChild(thead.cells[1]);
    }
    acoplar();
  }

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

      montarControles(tr, botao, nome, tipo);

      /* já lançado neste mês ou ocultado pelo usuário? sai da lista */
      var motivo = porQueSair(nome, mesRefAtual());
      if (motivo) {
        tr.dataset.fora = "1";
        tr.dataset.motivo = motivo;
        tr.style.display = "none";
      }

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

    if (!el("addon-ocultos")) {
      var oc = document.createElement("div");
      oc.id = "addon-ocultos";
      oc.style.cssText = "display:none;margin-top:10px";
      var ref = el("addon-barra") || el("addon-erro");
      if (ref && ref.parentNode) ref.parentNode.insertBefore(oc, ref);
    }

    tabela.dataset.addon = "ok";
    preencherValores();
    atualizarRodape();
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
      /* agora que o histórico chegou, reavalia quem deve sair da lista */
      reavaliarFora();
    });
  }

  /* Reavalia todas as linhas com o histórico já em memória.
     O card é desenhado antes da API responder; sem esta segunda passada,
     um item já lançado continuaria aparecendo. */
  function reavaliarFora() {
    var mes = mesRefAtual();
    document.querySelectorAll("tbody tr[data-addon]").forEach(function (tr) {
      if (tr.dataset.forcado === "1") return;      /* o usuário pediu para ver */
      var b = tr.querySelector(".btn-lancar-pend");
      if (!b) return;
      var nome = b.getAttribute("data-nome");
      var motivo = porQueSair(nome, mes);
      if (motivo) {
        tr.dataset.fora = "1";
        tr.dataset.motivo = motivo;
        tr.style.display = "none";
      } else if (tr.dataset.fora === "1") {
        tr.dataset.fora = "";
        tr.dataset.motivo = "";
        tr.style.display = "";
      }
    });
    atualizarRodape();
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
