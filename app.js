'use strict';

/* =========================================================
   Configuração
   ========================================================= */
const CHAVE_STORAGE = 'controleFinanceiro.v1';

// Cada categoria com sua cor (a mesma na tabela, no resumo e no gráfico)
const CATEGORIAS = {
  'Alimentação':   '#f97316',
  'Presentes':     '#ec4899',
  'Saúde':         '#14b8a6',
  'Empresa':       '#3b82f6',
  'Mimos':         '#a855f7',
  'Aluguel':       '#78350f',
  'Celular':       '#06b6d4',
  'Internet':      '#6366f1',
  'Itens de casa': '#84cc16',
  'Carro':         '#64748b',
  'Unha':          '#f43f5e',
  'Assinaturas':   '#eab308',
  'Viagem':        '#0ea5e9',
};
const NOMES_CATEGORIAS = Object.keys(CATEGORIAS);

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const fmtMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtNumero = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtPct = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/* =========================================================
   Estado
   state = {
     saldosIniciais: { 'AAAA-MM': número },
     lancamentos: [{ id, tipo: 'ganho'|'gasto', descricao, valor, data: 'AAAA-MM-DD', categoria|null }]
   }
   ========================================================= */
let state = carregar();
let mesAtual = chaveDeData(hojeISO()); // 'AAAA-MM'
let editandoId = null;
let grafico = null;

function estadoVazio() {
  return { saldosIniciais: {}, lancamentos: [] };
}

function carregar() {
  try {
    const bruto = localStorage.getItem(CHAVE_STORAGE);
    if (!bruto) return estadoVazio();
    const dados = JSON.parse(bruto);
    return validarEstado(dados).estado;
  } catch (e) {
    console.error('Erro ao carregar dados:', e);
    return estadoVazio();
  }
}

function salvar() {
  try {
    localStorage.setItem(CHAVE_STORAGE, JSON.stringify(state));
  } catch (e) {
    mostrarToast('Não foi possível salvar os dados neste navegador.');
  }
}

/* =========================================================
   Utilitários de data e valor
   ========================================================= */
function doisDigitos(n) { return String(n).padStart(2, '0'); }

function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
}

function chaveDeData(iso) { return iso.slice(0, 7); }

function partesMes(chave) {
  const [a, m] = chave.split('-').map(Number);
  return { ano: a, mes: m }; // mes de 1 a 12
}

function montarChave(ano, mes) { return `${ano}-${doisDigitos(mes)}`; }

function deslocarMes(chave, delta) {
  const { ano, mes } = partesMes(chave);
  const total = ano * 12 + (mes - 1) + delta;
  return montarChave(Math.floor(total / 12), (total % 12) + 1);
}

function nomeMes(chave) {
  const { ano, mes } = partesMes(chave);
  return `${MESES[mes - 1].toLowerCase()}/${ano}`;
}

function formatarData(iso) {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

function moeda(v) { return fmtMoeda.format(v); }

function arredondar(v) { return Math.round(v * 100) / 100; }

/** Converte "1.234,56", "1234,56", "1234.56" ou "R$ 10" em número. Retorna NaN se inválido. */
function lerValor(texto) {
  let s = String(texto || '').replace(/R\$/g, '').replace(/\s/g, '').trim();
  if (!s) return NaN;
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (!/^-?\d+\.\d{1,2}$/.test(s)) {
    s = s.replace(/\./g, ''); // pontos como separador de milhar
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return arredondar(Number(s));
}

function escaparHTML(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function gerarId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/* =========================================================
   Cálculos
   ========================================================= */
function lancamentosDoMes(chave) {
  return state.lancamentos.filter(l => chaveDeData(l.data) === chave);
}

function totaisDoMes(chave) {
  let ganhos = 0, gastos = 0;
  for (const l of lancamentosDoMes(chave)) {
    if (l.tipo === 'ganho') ganhos += l.valor; else gastos += l.valor;
  }
  return { ganhos: arredondar(ganhos), gastos: arredondar(gastos) };
}

/** Mês mais antigo com algum dado (saldo inicial ou lançamento). */
function primeiroMesConhecido() {
  const chaves = Object.keys(state.saldosIniciais)
    .concat(state.lancamentos.map(l => chaveDeData(l.data)));
  if (!chaves.length) return null;
  return chaves.sort()[0];
}

function saldoInicialDe(chave) {
  if (Object.prototype.hasOwnProperty.call(state.saldosIniciais, chave)) {
    return state.saldosIniciais[chave];
  }
  return sugestaoSaldoInicial(chave);
}

/** Sugestão = saldo final do mês anterior (ou 0 se não houver histórico antes). */
function sugestaoSaldoInicial(chave) {
  const primeiro = primeiroMesConhecido();
  const anterior = deslocarMes(chave, -1);
  if (!primeiro || anterior < primeiro) return 0;
  return saldoFinalDe(anterior);
}

function saldoFinalDe(chave) {
  const { ganhos, gastos } = totaisDoMes(chave);
  return arredondar(saldoInicialDe(chave) + ganhos - gastos);
}

function gastosPorCategoria(chave) {
  const somas = {};
  for (const l of lancamentosDoMes(chave)) {
    if (l.tipo !== 'gasto') continue;
    somas[l.categoria] = (somas[l.categoria] || 0) + l.valor;
  }
  const total = Object.values(somas).reduce((a, b) => a + b, 0);
  return Object.entries(somas)
    .map(([categoria, valor]) => ({
      categoria,
      valor: arredondar(valor),
      pct: total > 0 ? (valor / total) * 100 : 0,
    }))
    .sort((a, b) => b.valor - a.valor);
}

/* =========================================================
   Mês: navegação e criação
   ========================================================= */
/** Garante que o mês tenha saldo inicial; se for novo, sugere o saldo final do mês anterior. */
function garantirMes(chave) {
  if (Object.prototype.hasOwnProperty.call(state.saldosIniciais, chave)) return;
  const primeiro = primeiroMesConhecido();
  const temHistorico = primeiro !== null && deslocarMes(chave, -1) >= primeiro;
  // Sem histórico anterior, o mês fica "aberto" (saldo 0) até o usuário digitar algo,
  // para que possa herdar o saldo se o mês anterior for preenchido depois.
  if (!temHistorico) return;
  const sugestao = sugestaoSaldoInicial(chave);
  state.saldosIniciais[chave] = sugestao;
  salvar();
  mostrarToast(`Mês novo criado. Saldo inicial sugerido: ${moeda(sugestao)} (saldo final de ${nomeMes(deslocarMes(chave, -1))}).`);
}

function irParaMes(chave) {
  mesAtual = chave;
  garantirMes(chave);
  render();
}

/* =========================================================
   Elementos
   ========================================================= */
const $ = id => document.getElementById(id);
const el = {
  selMes: $('selMes'), selAno: $('selAno'),
  mesAnterior: $('mesAnterior'), mesSeguinte: $('mesSeguinte'),
  saldoInicial: $('saldoInicial'), saldoFinal: $('saldoFinal'),
  dicaSaldoInicial: $('dicaSaldoInicial'), usarSaldoAnterior: $('usarSaldoAnterior'),
  totalGanhos: $('totalGanhos'), totalGastos: $('totalGastos'),
  form: $('formLancamento'), tituloForm: $('tituloForm'),
  descricao: $('descricao'), valor: $('valor'), data: $('data'),
  categoria: $('categoria'), campoCategoria: $('campoCategoria'),
  erroDescricao: $('erroDescricao'), erroValor: $('erroValor'), erroData: $('erroData'),
  btnSalvar: $('btnSalvar'), btnCancelar: $('btnCancelar'),
  filtro: $('filtroCategoria'), corpoTabela: $('corpoTabela'), tabelaVazia: $('tabelaVazia'),
  resumo: $('resumoCategorias'), canvas: $('grafico'), graficoVazio: $('graficoVazio'),
  btnCSV: $('btnCSV'), btnBackup: $('btnBackup'), btnRestaurar: $('btnRestaurar'),
  arquivoBackup: $('arquivoBackup'), toast: $('toast'),
};

/* =========================================================
   Renderização
   ========================================================= */
function render() {
  renderSeletorMes();
  renderSaldos();
  renderTabela();
  renderResumo();
  renderGrafico();
}

function renderSeletorMes() {
  const { ano, mes } = partesMes(mesAtual);
  if (!el.selMes.options.length) {
    el.selMes.innerHTML = MESES.map((n, i) => `<option value="${i + 1}">${n}</option>`).join('');
  }
  el.selMes.value = String(mes);

  // Faixa de anos: do mais antigo com dados (ou atual - 2) até atual + 3
  const anoHoje = new Date().getFullYear();
  const primeiro = primeiroMesConhecido();
  const anoMin = Math.min(anoHoje - 2, ano, primeiro ? partesMes(primeiro).ano : anoHoje);
  const anoMax = Math.max(anoHoje + 3, ano);
  let opcoes = '';
  for (let a = anoMin; a <= anoMax; a++) opcoes += `<option value="${a}">${a}</option>`;
  el.selAno.innerHTML = opcoes;
  el.selAno.value = String(ano);
}

function renderSaldos() {
  const inicial = saldoInicialDe(mesAtual);
  const { ganhos, gastos } = totaisDoMes(mesAtual);
  const final = saldoFinalDe(mesAtual);

  if (document.activeElement !== el.saldoInicial) {
    el.saldoInicial.value = fmtNumero.format(inicial);
  }

  el.saldoFinal.textContent = moeda(final);
  el.saldoFinal.classList.toggle('positivo', final >= 0);
  el.saldoFinal.classList.toggle('negativo', final < 0);

  el.totalGanhos.textContent = moeda(ganhos);
  el.totalGastos.textContent = moeda(gastos);

  // Dica sobre o mês anterior
  const anterior = deslocarMes(mesAtual, -1);
  const primeiro = primeiroMesConhecido();
  const temAnterior = primeiro && anterior >= primeiro;
  if (temAnterior) {
    const finalAnterior = saldoFinalDe(anterior);
    el.dicaSaldoInicial.textContent = `Saldo final de ${nomeMes(anterior)}: ${moeda(finalAnterior)}`;
    el.usarSaldoAnterior.hidden = arredondar(finalAnterior) === arredondar(inicial);
  } else {
    el.dicaSaldoInicial.textContent = 'Clique no valor para editar';
    el.usarSaldoAnterior.hidden = true;
  }
}

function etiquetaCategoria(l) {
  if (l.tipo === 'ganho') {
    return '<span class="etiqueta" style="background:var(--verde-claro);color:var(--verde)">Ganho</span>';
  }
  const cor = CATEGORIAS[l.categoria] || '#9ca3af';
  return `<span class="etiqueta" style="background:${cor}22;color:${cor}">
    <span class="bolinha" style="background:${cor}"></span>${escaparHTML(l.categoria)}</span>`;
}

function renderFiltro() {
  const atual = el.filtro.value || 'todas';
  el.filtro.innerHTML =
    '<option value="todas">Todas</option>' +
    '<option value="ganho">Ganhos</option>' +
    '<option value="gasto">Todos os gastos</option>' +
    NOMES_CATEGORIAS.map(c => `<option value="${escaparHTML(c)}">${c}</option>`).join('');
  el.filtro.value = atual;
}

function renderTabela() {
  const filtro = el.filtro.value || 'todas';
  let lista = lancamentosDoMes(mesAtual);
  if (filtro === 'ganho' || filtro === 'gasto') {
    lista = lista.filter(l => l.tipo === filtro);
  } else if (filtro !== 'todas') {
    lista = lista.filter(l => l.tipo === 'gasto' && l.categoria === filtro);
  }
  // Mais recentes primeiro
  lista.sort((a, b) => b.data.localeCompare(a.data));

  el.corpoTabela.innerHTML = lista.map(l => {
    const sinal = l.tipo === 'ganho' ? '+ ' : '− ';
    const classe = l.tipo === 'ganho' ? 'positivo' : 'negativo';
    return `<tr data-id="${l.id}">
      <td class="col-data">${formatarData(l.data)}</td>
      <td class="col-desc">${escaparHTML(l.descricao)}</td>
      <td class="col-cat">${etiquetaCategoria(l)}</td>
      <td class="num ${classe}">${sinal}${moeda(l.valor)}</td>
      <td class="acoes-col">
        <button type="button" class="btn-acao editar" data-acao="editar" title="Editar" aria-label="Editar">✏️</button>
        <button type="button" class="btn-acao excluir" data-acao="excluir" title="Excluir" aria-label="Excluir">🗑️</button>
      </td>
    </tr>`;
  }).join('');

  el.tabelaVazia.hidden = lista.length > 0;
  el.tabelaVazia.textContent = lancamentosDoMes(mesAtual).length
    ? 'Nenhum lançamento nesta categoria.'
    : 'Nenhum lançamento neste mês ainda.';
}

function renderResumo() {
  const dados = gastosPorCategoria(mesAtual);
  if (!dados.length) {
    el.resumo.innerHTML = '';
    return;
  }
  el.resumo.innerHTML = dados.map(d => {
    const cor = CATEGORIAS[d.categoria] || '#9ca3af';
    return `<li>
      <span class="nome"><span class="bolinha" style="background:${cor}"></span>${escaparHTML(d.categoria)}</span>
      <span class="valores">${moeda(d.valor)}<small>${fmtPct.format(d.pct)}%</small></span>
      <span class="barra"><span style="width:${d.pct.toFixed(2)}%;background:${cor}"></span></span>
    </li>`;
  }).join('');
}

function renderGrafico() {
  const dados = gastosPorCategoria(mesAtual);
  const semDados = dados.length === 0;

  if (typeof Chart === 'undefined') {
    el.canvas.hidden = true;
    el.graficoVazio.hidden = false;
    el.graficoVazio.textContent = semDados
      ? 'Nenhum gasto neste mês.'
      : 'Gráfico indisponível (é preciso internet para carregar o Chart.js).';
    return;
  }

  el.canvas.hidden = semDados;
  el.graficoVazio.hidden = !semDados;
  el.graficoVazio.textContent = 'Nenhum gasto neste mês.';

  const labels = dados.map(d => d.categoria);
  const valores = dados.map(d => d.valor);
  const cores = dados.map(d => CATEGORIAS[d.categoria] || '#9ca3af');

  if (!grafico) {
    grafico = new Chart(el.canvas, {
      type: 'doughnut',
      data: { labels, datasets: [{ data: valores, backgroundColor: cores, borderColor: '#fff', borderWidth: 2 }] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label(ctx) {
                const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                const pct = total ? (ctx.parsed / total) * 100 : 0;
                return ` ${ctx.label}: ${moeda(ctx.parsed)} (${fmtPct.format(pct)}%)`;
              },
            },
          },
        },
      },
    });
  } else {
    grafico.data.labels = labels;
    grafico.data.datasets[0].data = valores;
    grafico.data.datasets[0].backgroundColor = cores;
    grafico.update();
  }
}

/* =========================================================
   Formulário
   ========================================================= */
function tipoSelecionado() {
  return el.form.querySelector('input[name="tipo"]:checked').value;
}

function atualizarCampoCategoria() {
  el.campoCategoria.hidden = tipoSelecionado() !== 'gasto';
}

function limparErros() {
  for (const k of ['Descricao', 'Valor', 'Data']) {
    el['erro' + k].textContent = '';
    el[k.toLowerCase()].classList.remove('invalido');
  }
}

function marcarErro(campo, msg) {
  const nome = campo.charAt(0).toUpperCase() + campo.slice(1);
  el['erro' + nome].textContent = msg;
  el[campo].classList.add('invalido');
}

function resetarForm() {
  editandoId = null;
  el.descricao.value = '';
  el.valor.value = '';
  el.data.value = hojeISO();
  el.tituloForm.textContent = 'Novo lançamento';
  el.btnSalvar.textContent = 'Adicionar';
  el.btnCancelar.hidden = true;
  limparErros();
  atualizarCampoCategoria();
}

function aoEnviar(evento) {
  evento.preventDefault();
  limparErros();

  const tipo = tipoSelecionado();
  const descricao = el.descricao.value.trim();
  const valor = lerValor(el.valor.value);
  const data = el.data.value;
  let ok = true;

  if (!descricao) { marcarErro('descricao', 'Informe uma descrição.'); ok = false; }
  if (isNaN(valor) || valor <= 0) { marcarErro('valor', 'Informe um valor maior que zero.'); ok = false; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) { marcarErro('data', 'Informe uma data válida.'); ok = false; }
  if (!ok) return;

  const dados = {
    tipo, descricao, valor, data,
    categoria: tipo === 'gasto' ? el.categoria.value : null,
  };

  if (editandoId) {
    const l = state.lancamentos.find(x => x.id === editandoId);
    if (l) Object.assign(l, dados);
    mostrarToast('Lançamento atualizado.');
  } else {
    state.lancamentos.push({ id: gerarId(), ...dados });
    mostrarToast(tipo === 'ganho' ? 'Ganho registrado.' : 'Gasto registrado.');
  }

  const chave = chaveDeData(data);
  if (chave !== mesAtual) {
    mostrarToast(`Lançamento salvo em ${nomeMes(chave)}.`);
  }
  // Se o lançamento for de um mês sem saldo inicial, cria o mês com a sugestão
  if (!Object.prototype.hasOwnProperty.call(state.saldosIniciais, chave)) {
    state.saldosIniciais[chave] = sugestaoSaldoInicial(chave);
  }

  salvar();
  resetarForm();
  render();
  el.descricao.focus();
}

function iniciarEdicao(id) {
  const l = state.lancamentos.find(x => x.id === id);
  if (!l) return;
  editandoId = id;
  el.form.querySelector(`input[name="tipo"][value="${l.tipo}"]`).checked = true;
  el.descricao.value = l.descricao;
  el.valor.value = fmtNumero.format(l.valor);
  el.data.value = l.data;
  if (l.categoria) el.categoria.value = l.categoria;
  el.tituloForm.textContent = 'Editar lançamento';
  el.btnSalvar.textContent = 'Salvar alterações';
  el.btnCancelar.hidden = false;
  limparErros();
  atualizarCampoCategoria();
  el.form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.descricao.focus({ preventScroll: true });
}

function excluir(id) {
  const l = state.lancamentos.find(x => x.id === id);
  if (!l) return;
  const msg = `Excluir o lançamento "${l.descricao}" de ${moeda(l.valor)} em ${formatarData(l.data)}?\n\nEssa ação não pode ser desfeita.`;
  if (!confirm(msg)) return;
  state.lancamentos = state.lancamentos.filter(x => x.id !== id);
  if (editandoId === id) resetarForm();
  salvar();
  render();
  mostrarToast('Lançamento excluído.');
}

/* =========================================================
   Exportar CSV, backup e restauração
   ========================================================= */
function baixarArquivo(conteudo, nome, tipo) {
  const blob = new Blob([conteudo], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function campoCSV(v) {
  const s = String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportarCSV() {
  const lista = lancamentosDoMes(mesAtual).sort((a, b) => a.data.localeCompare(b.data));
  if (!lista.length) {
    mostrarToast('Não há lançamentos neste mês para exportar.');
    return;
  }
  const num = v => fmtNumero.format(v).replace(/\./g, ''); // 1234,56 (sem milhar, bom para o Excel)
  const linhas = [['Data', 'Tipo', 'Descrição', 'Categoria', 'Valor']];
  for (const l of lista) {
    linhas.push([
      formatarData(l.data),
      l.tipo === 'ganho' ? 'Ganho' : 'Gasto',
      l.descricao,
      l.categoria || '',
      num(l.tipo === 'gasto' ? -l.valor : l.valor),
    ]);
  }
  const { ganhos, gastos } = totaisDoMes(mesAtual);
  linhas.push([]);
  linhas.push(['', '', 'Saldo inicial', '', num(saldoInicialDe(mesAtual))]);
  linhas.push(['', '', 'Total de ganhos', '', num(ganhos)]);
  linhas.push(['', '', 'Total de gastos', '', num(-gastos)]);
  linhas.push(['', '', 'Saldo final', '', num(saldoFinalDe(mesAtual))]);

  const csv = '﻿' + linhas.map(l => l.map(campoCSV).join(';')).join('\r\n');
  baixarArquivo(csv, `lancamentos-${mesAtual}.csv`, 'text/csv;charset=utf-8');
}

function fazerBackup() {
  const conteudo = JSON.stringify({ app: 'controle-financeiro', versao: 1, exportadoEm: new Date().toISOString(), ...state }, null, 2);
  baixarArquivo(conteudo, `backup-financeiro-${hojeISO()}.json`, 'application/json');
  mostrarToast('Backup gerado.');
}

/** Valida e limpa um objeto de dados. Retorna { estado, descartados }. */
function validarEstado(dados) {
  if (!dados || typeof dados !== 'object' || !Array.isArray(dados.lancamentos)) {
    throw new Error('Formato inválido');
  }
  const saldosIniciais = {};
  const origemSaldos = dados.saldosIniciais && typeof dados.saldosIniciais === 'object' ? dados.saldosIniciais : {};
  for (const [k, v] of Object.entries(origemSaldos)) {
    if (/^\d{4}-\d{2}$/.test(k) && typeof v === 'number' && isFinite(v)) saldosIniciais[k] = arredondar(v);
  }
  let descartados = 0;
  const lancamentos = [];
  for (const l of dados.lancamentos) {
    const valido = l && (l.tipo === 'ganho' || l.tipo === 'gasto')
      && typeof l.descricao === 'string' && l.descricao.trim()
      && typeof l.valor === 'number' && l.valor > 0
      && typeof l.data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(l.data)
      && (l.tipo === 'ganho' || NOMES_CATEGORIAS.includes(l.categoria));
    if (!valido) { descartados++; continue; }
    lancamentos.push({
      id: typeof l.id === 'string' && l.id ? l.id : gerarId(),
      tipo: l.tipo,
      descricao: l.descricao.trim().slice(0, 60),
      valor: arredondar(l.valor),
      data: l.data,
      categoria: l.tipo === 'gasto' ? l.categoria : null,
    });
  }
  return { estado: { saldosIniciais, lancamentos }, descartados };
}

function restaurarBackup(arquivo) {
  const leitor = new FileReader();
  leitor.onload = () => {
    let resultado;
    try {
      resultado = validarEstado(JSON.parse(leitor.result));
    } catch (e) {
      alert('Não foi possível ler o arquivo. Verifique se é um backup gerado por este site.');
      return;
    }
    const { estado, descartados } = resultado;
    const msg = `Restaurar este backup?\n\n${estado.lancamentos.length} lançamento(s) e ${Object.keys(estado.saldosIniciais).length} mês(es) com saldo inicial.` +
      (descartados ? `\n${descartados} registro(s) inválido(s) serão ignorados.` : '') +
      '\n\nATENÇÃO: os dados atuais serão substituídos.';
    if (!confirm(msg)) return;
    state = estado;
    salvar();
    resetarForm();
    irParaMes(mesAtual);
    mostrarToast('Backup restaurado com sucesso.');
  };
  leitor.readAsText(arquivo);
}

/* =========================================================
   Toast
   ========================================================= */
let timerToast;
function mostrarToast(texto) {
  el.toast.textContent = texto;
  el.toast.classList.add('visivel');
  clearTimeout(timerToast);
  timerToast = setTimeout(() => el.toast.classList.remove('visivel'), 3200);
}

/* =========================================================
   Eventos
   ========================================================= */
function ligarEventos() {
  el.mesAnterior.addEventListener('click', () => irParaMes(deslocarMes(mesAtual, -1)));
  el.mesSeguinte.addEventListener('click', () => irParaMes(deslocarMes(mesAtual, 1)));
  const aoMudarSeletor = () => irParaMes(montarChave(Number(el.selAno.value), Number(el.selMes.value)));
  el.selMes.addEventListener('change', aoMudarSeletor);
  el.selAno.addEventListener('change', aoMudarSeletor);

  // Saldo inicial editável
  el.saldoInicial.addEventListener('focus', () => el.saldoInicial.select());
  el.saldoInicial.addEventListener('change', () => {
    const v = lerValor(el.saldoInicial.value);
    if (isNaN(v)) {
      mostrarToast('Valor inválido para o saldo inicial.');
    } else {
      state.saldosIniciais[mesAtual] = v;
      salvar();
    }
    el.saldoInicial.value = fmtNumero.format(saldoInicialDe(mesAtual));
    renderSaldos();
  });
  el.saldoInicial.addEventListener('keydown', e => {
    if (e.key === 'Enter') el.saldoInicial.blur();
  });
  el.usarSaldoAnterior.addEventListener('click', () => {
    state.saldosIniciais[mesAtual] = saldoFinalDe(deslocarMes(mesAtual, -1));
    salvar();
    renderSaldos();
    mostrarToast('Saldo inicial atualizado.');
  });

  // Formulário
  el.form.addEventListener('submit', aoEnviar);
  el.form.querySelectorAll('input[name="tipo"]').forEach(r => r.addEventListener('change', atualizarCampoCategoria));
  el.btnCancelar.addEventListener('click', resetarForm);
  el.valor.addEventListener('blur', () => {
    const v = lerValor(el.valor.value);
    if (!isNaN(v) && v > 0) el.valor.value = fmtNumero.format(v);
  });

  // Tabela
  el.filtro.addEventListener('change', renderTabela);
  el.corpoTabela.addEventListener('click', e => {
    const botao = e.target.closest('button[data-acao]');
    if (!botao) return;
    const id = botao.closest('tr').dataset.id;
    if (botao.dataset.acao === 'editar') iniciarEdicao(id);
    else excluir(id);
  });

  // Extras
  el.btnCSV.addEventListener('click', exportarCSV);
  el.btnBackup.addEventListener('click', fazerBackup);
  el.btnRestaurar.addEventListener('click', () => el.arquivoBackup.click());
  el.arquivoBackup.addEventListener('change', () => {
    const arquivo = el.arquivoBackup.files[0];
    if (arquivo) restaurarBackup(arquivo);
    el.arquivoBackup.value = '';
  });
}

/* =========================================================
   Início
   ========================================================= */
function iniciar() {
  el.categoria.innerHTML = NOMES_CATEGORIAS.map(c => `<option value="${escaparHTML(c)}">${c}</option>`).join('');
  renderFiltro();
  ligarEventos();
  resetarForm();
  irParaMes(mesAtual);
}

iniciar();
